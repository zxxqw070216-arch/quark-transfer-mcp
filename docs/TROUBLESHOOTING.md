# 故障排查

按报错信息或现象定位。如仍未解决，请附上错误原文、客户端名称与版本、Node.js 版本提 Issue。

---

## 1. 启动与注册

### 工具列表里看不到 4 个工具

- 确认 MCP 配置里的路径是 `mcp/mcp.cjs` 的**绝对路径**，且文件存在。
- 手动启动确认可运行：

  ```bash
  echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | node mcp/mcp.cjs
  ```

  应返回包含 4 个工具的 JSON。
- 修改配置后需重载或重启客户端。

### 工具列表有名字，调用报 `-32603`

多数是「配置导入成功但服务未真正注册」。排查顺序：

1. 重启客户端的 MCP 服务（先停止，再启动）。
2. 检查进程能否启动、标准错误输出有什么。
3. 确认工具的 `inputSchema` 不含 `anyOf` / `oneOf` 等联合类型——部分客户端的注册器无法解析。
   本仓库只使用简单类型。

> 判断标准是「能否成功调用」，而不是「列表里有没有名字」。

---

## 2. 授权与 CLI

### `-104 无法识别当前 Agent 环境，禁止继续使用`

官方 CLI 依据环境变量判断调用方身份。`mcp/send.cjs` 已自动清理身份变量并复用本机已有授权。

出现此错误意味着**本机没有任何已授权身份**：

```bash
node vendor/scripts/quark-drive.cjs login
```

完成后无需重启客户端即可重试。

### `未找到夸克官方 CLI：...`

按平台执行安装脚本：

```bash
powershell -ExecutionPolicy Bypass -File scripts\install.ps1   # Windows
bash scripts/install.sh                                        # macOS / Linux
```

或用环境变量显式指定：

```bash
export QUARK_DRIVE_CLI=/path/to/quark-drive.cjs
```

若本机已安装夸克官方 Skill，可确认下列路径之一存在：`~/.openclaw/skills/quarkclouddrive/scripts/quark-drive.cjs`、
`~/.claude/skills/quarkclouddrive/scripts/quark-drive.cjs`、`~/.codex/skills/quarkclouddrive/scripts/quark-drive.cjs`。

### `夸克授权已过期或未授权`

```bash
node vendor/scripts/quark-drive.cjs login
```

### 更新官方 CLI

重新执行 `scripts/install.ps1` / `scripts/install.sh` 即可覆盖 `vendor/scripts/quark-drive.cjs`。
授权凭据在 `vendor/<身份>/config.json` 与 `~/.quarkclouddrive/`，通常不会因更新丢失；若丢失重新 `login`。

---

## 3. 路径与文件

### `找不到普通文件：...`

按提示处理：把文件写入出站目录后重试，或传入真实绝对路径。出站目录由 `QUARK_OUTBOUND_DIR` 指定，
默认 `%USERPROFILE%\夸克出站`（Windows）/ `~/夸克出站`。

常见原因：传入的是**虚拟路径或沙盒路径**，服务端按平台规则拼接后不存在。
只给文件名时，服务端会在出站目录、工作区、下载 / 桌面 / 文档目录内查找。

### `找到多个同名文件，无法确定要发哪一个`

传入完整绝对路径。

### `filename 只能写文件名，不能包含路径`

`filename` 只接受文件名，正文放在 `content`。例如：

```json
{ "filename": "周报.md", "content": "# 周报\n..." }
```

### `filename 必须带扩展名` / `文件名含有 Windows 不允许的字符`

补上扩展名；去掉 `<>:"|?*` 与控制字符；不要以点或空格结尾；不要使用 `CON`、`PRN`、`NUL` 等保留名。

---

## 4. 搜索与下载

### `find_phone_files` 返回空数组

- 搜索范围仅限「手机电脑互传文件 / 手机文件」的**直接子文件**，不含子目录。
- 刚上传的文件可能有短暂延迟，先在手机端确认文件位置与名称。
- 结果为空即表示没有匹配；不要换更短关键词反复搜索。

### `无法唯一识别「手机电脑互传文件/手机文件」`

网盘中存在多个同名目录（例如在其它位置也建了 `手机电脑互传文件`）。请在网盘里只保留一个，
或让该目录结构唯一。

### `文件编号不存在或已失效，请先重新搜索`

`match_id` 仅在当前服务进程有效。服务重启后重新调用 `find_phone_files`。

### `夸克未返回完整搜索结果，请用更具体的文件名`

命中条目过多。使用更精确的关键词或完整文件名。

---

## 5. 性能与行为

### 上传慢 / 首次调用明显变慢

首次调用需要解析并缓存网盘目录 fid（约 3.6 s 冷启动），之后同进程内复用缓存，约 1.2 s。
缓存 TTL 10 分钟，过期后重新解析一次属正常。

### 模型仍然先写文件、先列目录

- 确认工具 `description` 与 MCP `instructions` 已随服务下发（重新加载服务即可）。
- 再把 README 中「给 Agent 的使用约定」整块加入系统提示词或用户级长期指令。
- 只对新对话生效；旧对话仍带旧上下文。

### 同名文件被改名

设计如此：`send_text_to_phone` 不覆盖已有文件，依次另存为 `名称 (1).md`、`名称 (2).md`。

---

## 6. 排查用命令

```bash
# 服务能否启动并列出工具
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | node mcp/mcp.cjs

# 校验授权并要求创建网盘目录
node mcp/send.cjs prepare

# 直接上传一个文件（JSON Lines 输出）
node mcp/send.cjs send "/path/to/file"

# 视图层
node mcp/mcp.cjs find "关键词"
```
