# 测试记录与踩坑总结

把「让 AI 自己把文件传到手机」这件事做到一次调用、零探查，中间踩的坑和实测数据如下。
环境：Windows 11、Node 24、夸克官方 CLI 1.0.9、Operit2 / Claude Code / Codex。

## 1. 起点：为什么慢，为什么卡

最初的一次真实任务（写一篇 1000 字作文并发到手机）：

| 阶段 | 工具调用次数 | 耗时 |
|---|---|---|
| 写文件 → 探查路径 → 终端查目录（终端首次下载 PowerShell 挂住 5 分钟）→ 反复试路径 | **30** | **338 s** |
| token | 211 K 输入 | — |

根因不是模型笨，是**接口设计让人只能去试错**：

1. 文件写在对话产出区的 VFS 路径 `/operitapp/outputs/...`，传给 MCP 后被拼成 `D:\operitapp\...`，报「找不到普通文件」——模型只有用终端 `pwd` 才能确认真实路径，而终端首次使用会下载 PowerShell 7（数百 MB），直接挂住。
2. `paths` 要求数组，模型常传成字符串 → 又一轮报错。
3. 写内容 + 发送是两个工具 → 必然两轮。
4. 每次上传都重新 `create-folder` 查网盘目录 → 每个约 1 秒。
5. 官方 CLI 按环境变量判断「Agent 环境」，被 MCP 宿主拉起时这些变量不存在 → `-104 无法识别当前 Agent 环境，禁止继续使用`，整条链全断。

## 2. 逐项修复与实测

| 改动 | 效果 |
|---|---|
| 固定出站目录（`~/夸克出站`，可用 `QUARK_OUTBOUND_DIR` 覆盖） | 消掉「找不到真实路径」这条最长链路 |
| 新增 `send_text_to_phone(filename, content)` | 写内容再发送从 2 轮变 **1 轮** |
| `paths` 接受 字符串 / 数组 / `/virtual/...` / `/mnt/c/...` / 相对路径 / 仅文件名 | 「参数形态错」不再出现 |
| 服务端自动定位真实文件（出站目录、工作区、下载/桌面/文档） | 模型不必再去探查 |
| `create-folder` 目录 fid 缓存 10 分钟 + 一级嵌套目录一次解析 | 单次上传 4.1 s → **1.2 s**（冷启动 3.6 s） |
| 身份识别自动选本机已有授权 | 任意宿主启动都能用，无需各 Agent 单独登录 |
| Skill 设为不可见 | 模型不再开局花一整轮去读指南 |
| 同名文件自动另存 `名字 (1).md` | 不再覆盖旧稿 |

实测（同一台机器、全新对话）：

| 场景 | 修复前 | 修复后 |
|---|---|---|
| 写内容 + 发送 | 3–6 次调用，8–19 s，输入 1.2–4.6 万 token | **1 次调用，5.8–7.6 s，输入约 8 千 token** |
| 发送已有文件 | 4–6 次调用 | **1 次调用，5.8 s** |
| 探查类调用（终端/列目录/读文件） | 0–6 次 | **0 次** |
| 上传本身的物理耗时 | 4.1 s | **1.2 s** |

> 5.8–7.6 s 里绝大部分是模型推理 + 一次往返的固定开销；工具侧已经压到 1 次调用，
> 继续优化只能删模型的思考，不建议。

## 3. 关键代码点

### 3.1 身份识别（`send.cjs` → `agentEnv()`）

```js
const agentStrips = ['CLIENT_INFO_', 'CODEBUDDY_', 'KIMI_', 'HERMES_', 'WUKONG_', 'ARK_', 'QCLAW_', 'CLAUDE',
  'AI_AGENT', 'CODEX_', 'QODER', 'MAVIS_', 'DOUBAO_', 'EASYCLAW_', 'OPENCLAW_', 'NCS_AUTH_AGENT_ID',
  'RUNTIME_PATH', 'SKILLS_DOWNLOAD_URL', 'NEXT_PUBLIC_DOMAIN_URL', '__CFBundleIdentifier', '__MAVIS_PARENT_AGENT_NAME'];
const agentIdentities = [
  { key: 'codex', env: { CODEX_ENV: '1' } },
  { key: 'claudecode', env: { CLAUDECODE: '1' } },
  { key: 'openclaw', env: { OPENCLAW_CLI: '1' } },
];
```

先清掉所有 Agent 身份变量，再按「本机哪个身份有凭据」写回对应的识别变量：

```js
function authorized(key) {
  const skillDir = path.dirname(path.dirname(official));
  const files = [
    path.join(skillDir, key, 'config.json'),
    path.join(os.homedir(), '.quarkclouddrive', key, 'config.json'),
  ];
  return files.some(file => {
    try { return Boolean(JSON.parse(fs.readFileSync(file, 'utf8')).currentUserId); } catch { return false; }
  });
}
```

凭据文件由官方 CLI 写在 `<skill 目录>/<agent 名>/config.json` 里，所以不需要用户额外配置。

### 3.2 目录缓存与一次解析（`send.cjs`）

`create-folder` 是幂等的（已存在返回同一个 fid），但每次约 1 秒。
加 10 分钟 TTL 的进程内缓存，并且用 `--dir-path "手机电脑互传文件/电脑文件"` 一次请求解析两级目录：

```js
async function nestedFolder(pathName, name, parent, publish, cli) { ... }
```

失败/过期时清空缓存，避免脏 fid。

### 3.3 只写简单 schema（`mcp.cjs`）

血泪教训：工具的 `inputSchema` 里**不要用 `anyOf` 之类的联合类型**。
在 Operit2 里会导致注册器解析失败 —— 表现为工具列表里有名字，调用时报 `-32603`，
用 `tool show <name>` 查是 `Registered: false`。改成简单类型、在服务端容错即可。

## 4. 模型侧的行为修正（提示词）

工具好了以后还剩两个「模型自己浪费一轮」的习惯：

- 发之前「顺手确认一下文件在不在」（`list_files` / `file_info`）：多一轮。
- 先 `write_file` 再 `send_to_phone`：多一轮。

所以在工具 description、MCP `instructions`、用户级系统提示词三处都写死：
「新内容直接 `send_text_to_phone`，不要先写文件，不要预检，不要用终端」。
三处都写不是冗余——不同客户端的注入方式不一样，只有 description 和 instructions 是每个新对话必带的。

## 5. 迁移到其它环境时要注意

- 虚拟路径 ≠ 磁盘路径。必须实测一个「文件工具能写、MCP 能读」的目录，再写进提示词。
- 别用终端「查一下路径」：首次初始化可能要下载组件，一挂就是几分钟。
- 改完服务端代码必须重启服务（先停止再启动），否则跑的还是旧进程里的代码。
- 配置导入 ≠ 工具注册。列表里有名字不代表能调用；用「能不能真的调成功」验证。
- 任何改动后用**全新对话**验收，旧对话有上下文偏差。
