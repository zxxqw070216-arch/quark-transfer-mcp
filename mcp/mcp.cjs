const fs = require('node:fs/promises');
const fsNative = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { createInterface } = require('node:readline');
const { run, command, root, phone } = require('./send.cjs');

const silent = () => {};
const inbox = '电脑文件';
const saved = new Map();
const defaultDir = path.join(__dirname, '收到的手机文件');
// 固定出站目录：文件工具可写、MCP 进程可读的「真实磁盘路径」。
// 可用 QUARK_OUTBOUND_DIR 指定；否则用用户主目录下的「夸克出站」，
// 再退回到本工具目录下的「发出的电脑文件」。
const outboundCandidates = [
  process.env.QUARK_OUTBOUND_DIR,
  path.join(os.homedir(), '夸克出站'),
  path.join(__dirname, '发出的电脑文件'),
].filter(Boolean);
function writableDir(dir) {
  try { fsNative.mkdirSync(dir, { recursive: true }); fsNative.accessSync(dir, fsNative.constants.W_OK); return true; }
  catch { return false; }
}
const outboundDir = path.resolve(outboundCandidates.find(writableDir) || outboundCandidates[outboundCandidates.length - 1]);
// 出站目录的上一级默认为工作区根，用于只给文件名/相对路径时的定位。
const workspaceDir = path.resolve(outboundDir, '..');
const candidateDirs = [...new Set([
  ...outboundCandidates,
  outboundDir,
  workspaceDir,
  __dirname,
  path.join(os.homedir(), 'Downloads'),
  path.join(os.homedir(), 'Desktop'),
  path.join(os.homedir(), 'Documents'),
].filter(dir => { try { return fsNative.statSync(dir).isDirectory(); } catch { return false; } }))];
const str = { type: 'string', minLength: 1 };
const schema = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });

const tools = [
  {
    name: 'send_text_to_phone',
    description: `用户明确要求通过夸克发送新写的内容时调用：一次调用把 filename（仅文件名、必须带扩展名、不能含路径）和 content 全文写入固定出站目录 ${outboundDir} 并上传到「夸克网盘/${root}/${inbox}」。不要先写文件，不要预检，不要用终端，不要读脚本。返回 ok、files、folder。`,
    inputSchema: schema({
      filename: { ...str, maxLength: 200, description: '仅文件名，必须带扩展名，例如 报告.md；不能包含斜杠或反斜杠。' },
      content: { type: 'string', description: '文件全文内容。' },
    }, ['filename', 'content']),
  },
  {
    name: 'send_to_phone',
    description: `用户明确要求通过夸克发送电脑上已有的文件时调用：把已有文件上传到「夸克网盘/${root}/${inbox}」。paths 传本地文件绝对路径数组；也可直接传单个字符串，或只给文件名/虚拟路径（自动在固定出站目录 ${outboundDir}、工作区等候选目录定位真实文件）。不要预检，不要用终端。不会生成分享链接。`,
    inputSchema: schema({
      paths: { description: '本地文件路径数组（如 ["C:/.../报告.pdf"]）；也可直接传单个字符串，或只给文件名。优先传固定出站目录下的真实绝对路径。' },
    }, ['paths']),
  },
  {
    name: 'find_phone_files',
    description: '按文件名或关键词搜索「夸克网盘/手机电脑互传文件/手机文件」的直接子文件，返回名称、大小和可供 download_phone_file 使用的临时编号 match_id。只用于取用对方上传的文件，不要用来探查目录；结果为空就是没有，不要换更短关键词反复重搜。',
    inputSchema: schema({ keyword: { ...str, maxLength: 50 } }, ['keyword']),
  },
  {
    name: 'download_phone_file',
    description: '把 find_phone_files 找到的手机文件下载到电脑，返回本地绝对路径。match_id 来自最近的搜索结果；默认保存到小工具的「收到的手机文件」，不会覆盖同名文件；可用 output_dir 指定电脑上的绝对目录。',
    inputSchema: schema({ match_id: str, output_dir: str }, ['match_id']),
  },
];

const instructions = [
  '【夸克互传】用户明确要求通过夸克网盘收发文件时，一次调用完成，不要探查、不要用终端。',
  '发送新写的内容：直接调用 send_text_to_phone(filename 带扩展名, content 全文)。不要先写文件，不要先激活包，不要列举目录或查文件信息做预检。',
  `固定出站目录：${outboundDir}。`,
  '发送已有文件：调用 send_to_phone(paths=["<出站目录真实绝对路径>\\<文件名>"]，数组；写成字符串也可)。只给文件名会自动在出站目录、工作区等候选目录定位；虚拟路径也会尝试转换。',
  '返回 ok:true 后，只回复真实文件名和位置「夸克网盘/' + root + '/' + inbox + '」。',
  '禁止：传沙盒路径（可能被拼成不存在的路径）、用终端查路径、翻目录、读脚本源码、翻日志、反复重试同一个工具、生成分享链接、索要账号密码。',
  '取用对方上传的文件：find_phone_files(keyword) → download_phone_file(match_id) → 使用它返回的本地路径；结果为空就是没有，不要换更短关键词重搜；多个候选先问用户。',
  '工具不可用才去检查 MCP 连接或激活包；授权过期请用户在桌面工具点「授权夸克」，仍失败才允许试一次脚本兜底。',
].join('\n');

// The official search CLI does not offer a parent filter. Search returns
// opaque IDs whose suffix is stable across responses, including parent IDs.
// Fail closed if that representation or the folder hierarchy changes.
function tag(value) {
  return typeof value === 'string' ? /^~[^|]+\|([\w-]+)$/.exec(value)?.[1] : undefined;
}
async function search(keyword, category) {
  const result = await command(['search', '--keyword', keyword, '--size', '100',
    '--stdout-only', ...(category === undefined ? [] : ['--category', String(category)])], silent);
  if (!result.artifact && Number(result.total) > (result.file_list?.length ?? 0)) {
    throw new Error('夸克未返回完整搜索结果，请用更具体的文件名。');
  }
  const rows = result.artifact
    ? (await fs.readFile(result.artifact, 'utf8')).split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
    : result.file_list || [];
  return { rows, truncated: Number(result.total) > rows.length || rows.length === 100 };
}
async function phoneTag() {
  const { rows } = await search(phone, 0);
  const roots = new Set(rows.filter(x => x.filename === root && x.category === 0).map(x => tag(x.fid)).filter(Boolean));
  const candidates = [...new Set(rows.filter(x => x.filename === phone && x.category === 0 &&
    roots.has(tag(x.parent_fid))).map(x => tag(x.fid)).filter(Boolean))];
  if (candidates.length !== 1) throw new Error('无法唯一识别「手机电脑互传文件/手机文件」。请检查网盘中的文件夹名称，避免在其他位置创建同名目录。');
  return candidates[0];
}
async function find(keyword) {
  if (typeof keyword !== 'string' || !keyword.trim() || keyword.trim().length > 50) throw new Error('请输入 1 到 50 字的文件名或关键词。');
  const parent = await phoneTag();
  const { rows, truncated } = await search(keyword.trim());
  const matches = rows.filter(x => x.category !== 0 && typeof x.fid === 'string' &&
    typeof x.filename === 'string' && tag(x.parent_fid) === parent);
  const files = matches.map(row => {
    if (saved.size >= 400) saved.delete(saved.keys().next().value);
    const id = randomUUID();
    saved.set(id, row);
    return { match_id: id, name: row.filename, size: row.size, updated_at: row.updated_at };
  });
  return { folder: `夸克网盘/${root}/${phone}`, files, search_may_be_truncated: truncated };
}
async function download(row, dir) {
  if (dir !== undefined && (typeof dir !== 'string' || !path.isAbsolute(dir))) throw new Error('保存目录须是电脑上的绝对路径。');
  const output = dir ?? defaultDir;
  await fs.mkdir(output, { recursive: true });
  const result = await command(['download', '--fid', row.fid, '--output-dir', output], silent);
  const target = result.filePath;
  if (!target || !path.isAbsolute(target) || !(await fs.stat(target)).isFile()) throw new Error('夸克未返回可用的本地文件。');
  return { name: result.fileName || row.filename, path: target, message: '已下载到电脑。' };
}

// ---------- 发送路径容错与目录定位 ----------
const pathGuidance = `请把文件写到 ${outboundDir} 再传这个绝对路径（也可以只传文件名，会自动在该目录和 ${workspaceDir} 查找）。`;

function fileIfExists(candidate) {
  try {
    const real = fsNative.realpathSync(candidate);
    return fsNative.statSync(real).isFile() ? real : null;
  } catch { return null; }
}

function unique(list) { return [...new Set(list)]; }

function directMatches(base) {
  const hits = [];
  for (const dir of candidateDirs) {
    const found = fileIfExists(path.join(dir, base));
    if (found) hits.push(found);
  }
  return unique(hits);
}

const skippedDirs = new Set(['node_modules', '.git', '.pnpm-store', '.research', '$RECYCLE.BIN', 'System Volume Information']);
function recursiveMatches(base) {
  const hits = [];
  const queue = [{ dir: outboundDir, depth: 0 }, { dir: workspaceDir, depth: 0 }];
  let seen = 0;
  while (queue.length && seen < 4000) {
    const { dir, depth } = queue.shift();
    let entries;
    try { entries = fsNative.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      seen += 1;
      const full = path.join(dir, entry.name);
      if (entry.isFile() && entry.name === base) { const real = fileIfExists(full); if (real) hits.push(real); }
      else if (entry.isDirectory() && depth < 4 && !skippedDirs.has(entry.name) && !entry.name.startsWith('.')) queue.push({ dir: full, depth: depth + 1 });
      if (seen >= 4000) break;
    }
  }
  return unique(hits);
}

function resolveOneFile(raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('文件路径必须是非空字符串。');
  const input = raw.trim();
  if (/^(?:\\\\[.?]\\)/.test(input)) throw new Error(`不支持 Windows 设备路径：${input}。${pathGuidance}`);
  if (input.length > 1000 || /[\r\n]/.test(input)) throw new Error(`文件路径不合法：${input}。${pathGuidance}`);

  const variants = [input];
  if (/^\/[A-Za-z]:[\\/]/.test(input)) variants.push(input.slice(1));
  let m = /^\/mnt\/([A-Za-z])\/(.*)$/.exec(input);
  if (m) variants.push(`${m[1].toUpperCase()}:/${m[2]}`);
  m = /^\/([A-Za-z])\/(.*)$/.exec(input);
  if (m) variants.push(`${m[1].toUpperCase()}:/${m[2]}`);
  if (/^\/workspace(\/|$)/.test(input)) variants.push(path.join(workspaceDir, input.replace(/^\/workspace\/?/, '')));
  if (/^~\//.test(input)) variants.push(path.join(os.homedir(), input.slice(2)));

  for (const variant of variants) {
    if (path.isAbsolute(variant)) {
      const found = fileIfExists(variant);
      if (found) return found;
    }
    for (const base of [outboundDir, workspaceDir, __dirname]) {
      const found = fileIfExists(path.resolve(base, variant));
      if (found) return found;
    }
  }

  const normalized = input.replace(/\\/g, '/');
  const base = path.basename(normalized);
  if (!base || base === '/' || base === '.') throw new Error(`找不到普通文件：${input}。${pathGuidance}`);
  const bareName = !normalized.includes('/');
  if (bareName) {
    const outHit = fileIfExists(path.join(outboundDir, base));
    if (outHit) return outHit;
  }
  let hits = directMatches(base);
  if (!hits.length) hits = recursiveMatches(base);
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) throw new Error(`找到多个同名文件，无法确定要发哪一个：${hits.join('；')}。请传完整绝对路径。`);
  throw new Error(`找不到普通文件：${input}。${pathGuidance}`);
}

function normalizePaths(input) {
  let list;
  if (typeof input === 'string') list = [input];
  else if (Array.isArray(input) && input.length > 0 && input.every(x => typeof x === 'string')) list = input;
  else throw new Error(`paths 需为本地文件路径数组（至少一个，单个字符串也可）。${pathGuidance}`);
  return unique(list.map(resolveOneFile));
}

function validFilename(raw) {
  if (typeof raw !== 'string') throw new Error('filename 必须是字符串。');
  const name = raw.trim();
  if (!name) throw new Error('filename 不能为空，请给出带扩展名的文件名，例如 报告.md。');
  if (/[\\/]/.test(name) || name.includes('..') && /(^|[\\/])\.\.([\\/]|$)/.test(name)) throw new Error('filename 只能写文件名，不能包含路径；例如 报告.md。');
  if (/[<>:"|?*\x00-\x1f]/.test(name)) throw new Error('filename 含有 Windows 不允许的字符，请改名后重试。');
  if (/[. ]$/.test(name)) throw new Error('filename 不能以点或空格结尾。');
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(name)) throw new Error('filename 不能使用 Windows 保留设备名，请换一个名字。');
  if (!path.extname(name) || path.extname(name) === '.') throw new Error('filename 必须带扩展名，例如 报告.md 或 文档.pdf。');
  return name;
}

async function sendText(filename, content) {
  const name = validFilename(filename);
  if (typeof content !== 'string') throw new Error('content 必须是字符串，请传文件全文。');
  if (!content) throw new Error('请传非空正文。');
  await fs.mkdir(outboundDir, { recursive: true });
  const ext = path.extname(name);
  // 不覆盖已有文件：同名时另存为 名字 (1).md。
  let target = path.join(outboundDir, name);
  for (let i = 1; i < 1000; i++) {
    try { await fs.writeFile(target, content, { encoding: 'utf8', flag: 'wx' }); break; }
    catch (err) {
      if (err.code !== 'EEXIST') throw err;
      if (i === 999) throw new Error('同名文件过多，无法另存，请换个文件名。');
      target = path.join(outboundDir, `${path.basename(name, ext)} (${i})${ext}`);
    }
  }
  const result = await run(['send', target], silent);
  return { ...result, path: target, name: result.files?.[0] || path.basename(target) };
}

async function call(name, args) {
  if (name === 'send_text_to_phone') return sendText(args?.filename, args?.content);
  if (name === 'send_to_phone') return run(['send', ...normalizePaths(args?.paths)], silent);
  if (name === 'find_phone_files') return find(args.keyword);
  if (name === 'download_phone_file') {
    const row = saved.get(args.match_id);
    if (!row) throw new Error('文件编号不存在或已失效，请先重新搜索。');
    return download(row, args.output_dir);
  }
  throw new Error('未知工具。');
}
async function rpc(msg) {
  const { id, method, params } = msg;
  if (id === undefined) return;
  let result;
  if (method === 'initialize') {
    const versions = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'];
    const requested = params?.protocolVersion;
    result = { protocolVersion: versions.includes(requested) ? requested : '2025-11-25',
      capabilities: { tools: {} }, serverInfo: { name: 'quark-transfer', version: '2.0.0' },
      instructions };
  } else if (method === 'ping') result = {};
  else if (method === 'tools/list') result = { tools };
  else if (method === 'tools/call') {
    try {
      const data = await call(params?.name, params?.arguments ?? {});
      result = { content: [{ type: 'text', text: JSON.stringify(data) }], isError: data.ok === false };
    } catch (error) {
      result = { content: [{ type: 'text', text: error.message }], isError: true };
    }
  } else return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
  return { jsonrpc: '2.0', id, result };
}
function main(argv = process.argv.slice(2)) {
  if (!argv.length) {
    createInterface({ input: process.stdin }).on('line', async line => {
      try {
        const reply = await rpc(JSON.parse(line));
        if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
      } catch {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid request' } }) + '\n');
      }
    });
    return;
  }
  (async () => {
    if (argv[0] === 'find' && argv.length === 2) return find(argv[1]);
    if (argv[0] === 'receive' && [2, 3].includes(argv.length)) {
      const { files } = await find(argv[1]);
      const exact = files.filter(x => x.name === argv[1]);
      const candidates = exact.length ? exact : files;
      if (candidates.length !== 1) throw new Error(candidates.length ? '有多个匹配结果，请提供完整文件名。' : '「手机文件」里没有找到匹配文件。');
      return call('download_phone_file', { match_id: candidates[0].match_id, output_dir: argv[2] });
    }
    if (argv[0] === 'send' && argv.length >= 2) return call('send_to_phone', { paths: argv.slice(1) });
    if (argv[0] === 'text' && argv.length === 2) return sendText(argv[1], fsNative.readFileSync(0, 'utf8'));
    throw new Error('可用命令：send "文件路径" ["另一个"]、text "文件名"（正文从标准输入读）、find "关键词"、receive "文件名" ["本地绝对目录"]。');
  })().then(result => console.log(JSON.stringify(result)), error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
if (require.main === module) main();
module.exports = { rpc, main };
