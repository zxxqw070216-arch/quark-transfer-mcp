# Quark Transfer MCP

让任何本地 AI Agent 通过**夸克网盘**把文件传到你的手机（或反向取回手机上的文件）。
只用一个 MCP 工具调用完成「写文件 → 上传」，不生成分享链接，不索要账号密码。

> 适用于：Windows / macOS / Linux 上运行的本地 Agent（Claude Code、Codex、Operit2、OpenClaw、Cherry Studio、Cursor 等任何支持 stdio MCP 的客户端）。

```
夸克网盘
└── 手机电脑互传文件
    ├── 手机文件    手机上传 → 电脑/Agent 搜索、下载
    └── 电脑文件    电脑/Agent 上传 → 手机查收
```

---

## 为什么需要它

把文件从电脑丢到手机，多数人卡在「怎么让 AI 自己拿到一个能读的本地路径再上传」。
这个仓库把踩过的坑都封装掉了：

| 常见坑 | 这里怎么解决 |
|---|---|
| 模型会先写文件、再发一遍，浪费一整轮 | 提供 `send_text_to_phone(filename, content)`，**一次调用**完成写入 + 上传 |
| 沙盒/VFS 路径传给 MCP 报「找不到普通文件」 | `send_to_phone` 自动解析真实路径（含 `/virtual/...`、`/mnt/c/...`、相对路径、只给文件名） |
| 夸克官方 CLI 报 `-104 无法识别当前 Agent 环境` | 自动按本机已有授权选择合适的身份标记，任何宿主启动都能直接复用授权 |
| 每次上传都重新查目录，白花 ~2 秒 | 目录 fid 进程内缓存 10 分钟；一级嵌套目录一次请求解析 |
| 同名文件被覆盖 | `send_text_to_phone` 自动另存为 `名字 (1).md` |
| 工具 schema 用了联合类型导致注册失败 | 只用简单类型 schema，且在服务端容错（字符串 / 数组都接受） |

---

## 安装

### 1. 取回仓库

```bash
git clone https://github.com/zxxqw070216-arch/quark-transfer-mcp.git
cd quark-transfer-mcp
```

### 2. 安装夸克官方 CLI（必须）

本仓库调用夸克官方 `quark-drive` CLI 上传；授权和数据都在官方侧，本仓库不保存任何凭据。

**Windows（PowerShell）**
```powershell
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```

**macOS / Linux（bash）**
```bash
bash scripts/install.sh
```

脚本会向 `https://open-api-drive.quark.cn/agent/v1/skill_config` 查询最新版本、下载官方 zip 并解出 `vendor/scripts/quark-drive.cjs`。

> 如果你已经安装过夸克网盘官方 Skill（`~/.openclaw/skills/quarkclouddrive`、`~/.claude/skills/quarkclouddrive` 等），
> `send.cjs` 会自动复用那一份，**可以跳过这一步**，也可以用环境变量 `QUARK_DRIVE_CLI` 指定路径。

### 3. 授权（只需一次）

```bash
node vendor/scripts/quark-drive.cjs login
```

浏览器里完成即可。授权过期时重复这条命令。
无需向任何 Agent 提供账号密码、授权码或浏览器登录信息。

### 4. 在客户端里注册 MCP

通用配置（stdio）：

```json
{
  "mcpServers": {
    "quark-transfer": {
      "command": "node",
      "args": ["<仓库绝对路径>/mcp/mcp.cjs"]
    }
  }
}
```

各客户端位置：

| 客户端 | 配置位置 |
|---|---|
| Claude Code | `~/.claude.json` 的 `mcpServers`，或 `claude mcp add` |
| Codex / CC Switch | `~/.codex/config.toml` 的 `[mcp_servers.quark-transfer]` |
| Operit2 | `operit2 mcp local-set quark-transfer -- node <仓库>/mcp/mcp.cjs` |
| Cursor | `.cursor/mcp.json` |
| OpenClaw / WorkBuddy | 各自的 MCP 配置 JSON |

注册后**重载或重启客户端**，确认能看到 4 个工具：
`send_text_to_phone`、`send_to_phone`、`find_phone_files`、`download_phone_file`。

---

## 用法（给 Agent 的协议）

### 发送新写的内容

```
send_text_to_phone(filename="报告.md", content="<全文>")
```

一次调用完成：写入出站目录 → 上传到「夸克网盘/手机电脑互传文件/电脑文件」。
`filename` 只能是文件名（带扩展名，不能含 `/`），同名文件自动另存 `报告 (1).md`。

### 发送电脑上已有的文件

```
send_to_phone(paths=["D:\\夸克出站\\报告.pdf"])
```

- `paths` 传数组；也接受单个字符串。
- 也接受 `/virtual/windows/d/...`、`/mnt/c/...`、`~/...`、相对路径，或**只给文件名**（自动在出站目录、工作区、下载/桌面/文档目录里查找）。
- 找不到时会报错并告诉你把文件放到出站目录。

**固定出站目录**（可用环境变量 `QUARK_OUTBOUND_DIR` 覆盖）：

| 平台 | 默认值 |
|---|---|
| Windows | `%USERPROFILE%\夸克出站` |
| macOS / Linux | `~/夸克出站` |
| 兜底 | 仓库内 `mcp/发出的电脑文件` |

### 取回手机上的文件

```
find_phone_files(keyword="会议记录")      → 返回 files: [{match_id, name, size, ...}]
download_phone_file(match_id="<uuid>")   → 返回本地绝对路径
```

- 搜索范围是「手机电脑互传文件/手机文件」的**直接子文件**，不支持列目录或搜子目录。
- `files: []` 就是没有，不要换更短的关键词反复搜。
- 多个候选先问用户。
- 默认下载到仓库内 `收到的手机文件/`，不覆盖同名文件。

### 首次使用时的文件夹

首次上传会自动创建 `手机电脑互传文件/电脑文件` 和 `手机电脑互传文件/手机文件`（幂等）。
也支持手动：`node mcp/send.cjs prepare`。

---

## 命令行入口（没有 MCP 的 Agent 也能用）

```bash
node mcp/mcp.cjs send "/path/to/报告.pdf"      # 发送已有文件
cat 稿子.txt | node mcp/mcp.cjs text "稿子.md"  # 发送一段新文本
node mcp/mcp.cjs find "关键词"                  # 搜索手机文件
node mcp/mcp.cjs receive "手机文件.txt" [目录]   # 下载手机文件
node mcp/send.cjs send "/path/to/报告.pdf"      # 底层上传（JSON 行输出）
```

---

## 工具清单

| 工具 | 参数 | 作用 |
|---|---|---|
| `send_text_to_phone` | `filename`, `content` | 写入出站目录并上传（**推荐给新写的内容**） |
| `send_to_phone` | `paths`（数组或字符串） | 上传已有文件，自动解析路径 |
| `find_phone_files` | `keyword`（1–50 字） | 搜索手机上传的文件 |
| `download_phone_file` | `match_id`，可选 `output_dir` | 下载到本地 |

---

## 给 Agent 的长期指令（建议粘进系统提示词）

```
【夸克互传】用户要求通过夸克网盘收发文件时，一次调用完成，不要探查、不要用终端。
发送新写的内容：直接调用 send_text_to_phone(filename 带扩展名, content 全文)。不要先写文件，
不要先激活包，不要列举目录或查文件信息做预检。
发送已有文件：调用 send_to_phone(paths=["<出站目录>\<文件名>"]，数组；写成字符串也可)。
只给文件名会自动在出站目录等候选目录定位；虚拟路径也会尝试转换。
返回 ok:true 后，只回复真实文件名和位置「夸克网盘/手机电脑互传文件/电脑文件」。
禁止：传沙盒路径、用终端查路径、翻目录、读脚本源码、翻日志、反复重试同一个工具、
生成分享链接、索要账号密码。
取用对方上传的文件：find_phone_files(keyword) → download_phone_file(match_id) → 用返回的本地路径；
结果为空就是没有，不要换更短关键词重搜；多个候选先问用户。
```

---

## 环境变量

| 变量 | 作用 |
|---|---|
| `QUARK_OUTBOUND_DIR` | 固定出站目录，默认 `~/夸克出站` |
| `QUARK_DRIVE_CLI` | 指定夸克官方 `quark-drive.cjs` 的路径 |

---

## 排障

**`-104 无法识别当前 Agent 环境`**
官方 CLI 按环境变量判断调用方身份。本仓库的 `send.cjs` 会自动清除身份变量并选用本机已有授权的身份。
如果你看到这个错误，说明 `vendor/` 里完全没有已授权凭证 —— 运行一次 `node vendor/scripts/quark-drive.cjs login`。

**`未找到夸克官方 CLI`**
先跑 `scripts/install.ps1` / `scripts/install.sh`，或用 `QUARK_DRIVE_CLI` 指定路径。

**`找不到普通文件：...`**
把文件写到出站目录再传；或直接传真实绝对路径。

**`授权已过期`**
`node vendor/scripts/quark-drive.cjs login` 重新授权。

---

## 目录结构

```
quark-transfer-mcp/
├─ mcp/
│  ├─ mcp.cjs          MCP 服务（4 个工具）+ 命令行入口
│  └─ send.cjs         上传/下载底层：调官方 CLI、身份兼容、目录缓存
├─ scripts/
│  ├─ install.ps1      Windows 安装官方 CLI 到 vendor/
│  └─ install.sh       macOS/Linux 同款
├─ docs/
│  ├─ DESIGN.md        设计说明与踩坑记录
│  └─ upstream-README.md  上游小工具原版说明（夸克互传）
├─ desktop.ps1         上游 Windows 桌面小工具（可选，无 UI 需求可忽略）
├─ .gitignore          vendor/ 与本地文件不入库
├─ LICENSE             MIT
└─ README.md
```

> `vendor/` 不入库：里面是夸克官方 CLI 与你的授权凭据，请用 `scripts/install.*` 自行安装。
> 也**不要**把 `config.json` / `accessToken` 提交到任何仓库。

---

## 许可

MIT。夸克官方 CLI 与网盘服务归夸克所有，本仓库只是调用方。
