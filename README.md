# Quark Transfer MCP

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%E2%89%A516-339933.svg)](https://nodejs.org)
[![MCP](https://img.shields.io/badge/MCP-stdio-6f42c1.svg)](https://modelcontextprotocol.io)
[![Release](https://img.shields.io/github/v/release/zxxqw070216-arch/quark-transfer-mcp)](https://github.com/zxxqw070216-arch/quark-transfer-mcp/releases)

**让本地 AI Agent 用一次工具调用，把文件从电脑送到手机（或从手机取回）。**

本仓库实现了一个基于 [Model Context Protocol](https://modelcontextprotocol.io)（MCP）的 stdio 服务器，
把「写文件 → 找路径 → 上传 → 通知」这条链路收敛为单个工具调用，文件通过 **夸克网盘** 的
「手机电脑互传文件」目录完成交换。不生成公开分享链接，不保存、不索要账号密码。

> English: [README.en.md](README.en.md)

---

## 目录

- [设计目标](#设计目标)
- [工作原理](#工作原理)
- [环境要求](#环境要求)
- [安装](#安装)
- [在客户端注册 MCP](#在客户端注册-mcp)
- [工具参考](#工具参考)
- [命令行用法](#命令行用法)
- [给 Agent 的使用约定](#给-agent-的使用约定)
- [配置项](#配置项)
- [文件位置](#文件位置)
- [安全说明](#安全说明)
- [故障排查](#故障排查)
- [文档索引](#文档索引)
- [版本与兼容性](#版本与兼容性)
- [贡献与许可](#贡献与许可)

---

## 设计目标

让「AI 把文件发到我手机」这件事在真实环境里稳定跑通，而不是每一步都靠模型试探。
实现遵循四条原则：

| 原则 | 具体做法 |
|---|---|
| **一次调用** | `send_text_to_phone(filename, content)` 在服务端完成写入与上传，模型无需先写文件再发送 |
| **不做预检** | 服务端自行解析路径、定位文件、按需创建网盘目录，模型不需要列目录或查文件信息 |
| **不绑定宿主** | 自动识别本机已授权的夸克身份，任何 MCP 客户端启动都能复用同一份授权 |
| **失败信息可行动** | 所有错误都直接给出下一步该做什么（改文件名 / 放到出站目录 / 重新授权） |

实测同一任务（写一篇约 1000 字文档并发送到手机）在优化前后的差异：

| 指标 | 优化前 | 优化后 |
|---|---|---|
| 工具调用次数 | 最多 30 次 | **1 次** |
| 会话耗时 | 338 s | **约 6–8 s** |
| 单次上传物理耗时 | 4.1 s | **1.2 s** |
| 输入 token | 约 21 万 | 约 8 千 |

完整测试数据与设计取舍见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

---

## 工作原理

```text
本地 AI Agent ──(MCP stdio)──> mcp/mcp.cjs ──> mcp/send.cjs ──> 夸克官方 quark-drive CLI
                    │                │                               │
                    │                ├─ 固定出站目录（写入/定位文件）    └─ 夸克网盘
                    │                └─ 路径容错解析                     └─ 手机电脑互传文件
                    └──────────────────────────────────────────────────────┬── 电脑文件 / 手机文件
```

网盘目录结构（首次使用自动创建，幂等）：

```text
夸克网盘
└── 手机电脑互传文件
    ├── 电脑文件    电脑 / Agent 上传，手机查收
    └── 手机文件    手机上传，电脑 / Agent 查找、下载
```

上传凭据完全由夸克官方 CLI 自己维护，本仓库不读写任何 token。

---

## 环境要求

| 项目 | 要求 |
|---|---|
| Node.js | ≥ 16（推荐 18 / 20 / 22） |
| 操作系统 | Windows 10+、macOS、Linux |
| 依赖 | 夸克官方 `quark-drive` CLI（由 `scripts/install.*` 从官方接口安装） |
| 账号 | 已登录的夸克网盘账号（仅需一次浏览器授权） |
| 客户端 | 任何支持 stdio MCP 的宿主：Claude Code、Codex、Operit2、OpenClaw、Cherry Studio、Cursor 等 |

---

## 安装

### 1. 获取仓库

```bash
git clone https://github.com/zxxqw070216-arch/quark-transfer-mcp.git
cd quark-transfer-mcp
```

### 2. 安装夸克官方 CLI

本仓库调用夸克官方 CLI 完成上传与下载，需要先把它放到 `vendor/scripts/`。

**Windows（PowerShell）**

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```

**macOS / Linux**

```bash
bash scripts/install.sh
```

脚本会向夸克官方配置接口 `https://open-api-drive.quark.cn/agent/v1/skill_config`
查询当前版本、下载官方包并解出 `vendor/scripts/quark-drive.cjs`。

> 若本机已通过夸克官方 Skill 安装过 CLI（`~/.openclaw/skills/quarkclouddrive`、
> `~/.claude/skills/quarkclouddrive`、`~/.codex/skills/quarkclouddrive`），
> 会被自动复用，可跳过本步；也可以用环境变量 `QUARK_DRIVE_CLI` 显式指定路径。

### 3. 授权（只需一次）

```bash
node vendor/scripts/quark-drive.cjs login
```

在浏览器中完成官方授权即可。授权过期后重复执行该命令。

### 4. 自检（可选）

```bash
node mcp/send.cjs prepare      # 检查授权并确保网盘目录存在
```

返回 `{"ok":true,...,"message":"已就绪。..."}` 即表示链路可用。

---

## 在客户端注册 MCP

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

常用客户端位置：

| 客户端 | 配置方式 |
|---|---|
| Claude Code | `claude mcp add quark-transfer -- node <仓库>/mcp/mcp.cjs`，或写入 `~/.claude.json` |
| Codex | `~/.codex/config.toml` 的 `[mcp_servers.quark-transfer]` |
| Operit2 | `operit2 mcp local-set quark-transfer -- node <仓库>/mcp/mcp.cjs`，随后启用该服务 |
| Cursor | 项目内 `.cursor/mcp.json` |
| OpenClaw / 其它 | 对应客户端的 MCP JSON 配置 |

注册后重载或重启客户端，确认可见 4 个工具：
`send_text_to_phone`、`send_to_phone`、`find_phone_files`、`download_phone_file`。

> 说明：客户端「列出了工具」不代表已注册成功，请以「实际能否调用成功」为准。

---

## 工具参考

### `send_text_to_phone`

把**新写的内容**写入出站目录并上传。适合报告、文档、笔记等由模型生成的内容。

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `filename` | string | 是 | 仅文件名，必须带扩展名，不得包含 `/` `\`；同名文件自动另存为 `名称 (1).md` |
| `content` | string | 是 | 文件全文（UTF-8） |

返回示例：

```json
{
  "ok": true,
  "folder": "夸克网盘/手机电脑互传文件/电脑文件",
  "files": ["周报.md"],
  "message": "已上传 1 个文件到「夸克网盘/手机电脑互传文件/电脑文件」。",
  "path": "C:\\Users\\me\\夸克出站\\周报.md",
  "name": "周报.md"
}
```

### `send_to_phone`

上传电脑上**已有的文件**。`paths` 支持数组或单个字符串，并做路径容错解析：

- 真实绝对路径（`D:\夸克出站\报告.pdf`、`/home/me/a.pdf`）
- 虚拟 / 挂载路径（`/virtual/windows/d/...`、`/mnt/c/...`、`/c/...`）
- `~/` 开头、相对路径
- 仅文件名（在出站目录、工作区、下载 / 桌面 / 文档目录中查找）

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `paths` | string \| string[] | 是 | 一个或多个文件路径 |

返回同 `send_text_to_phone`（含 `files` 与 `folder`）。

### `find_phone_files`

在「手机电脑互传文件 / 手机文件」的**直接子文件**中按关键词搜索。

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `keyword` | string | 是 | 1–50 字的文件名或关键词 |

返回示例：

```json
{
  "folder": "夸克网盘/手机电脑互传文件/手机文件",
  "files": [
    { "match_id": "8f1c…", "name": "会议记录.docx", "size": 20480, "updated_at": 1790000000 }
  ],
  "search_may_be_truncated": false
}
```

`match_id` 为临时编号，仅供紧接着的 `download_phone_file` 使用。
结果为空即表示没有匹配文件，不需更换关键词重复搜索。

### `download_phone_file`

把搜索结果中的文件下载到电脑。

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `match_id` | string | 是 | 来自最近一次 `find_phone_files` |
| `output_dir` | string | 否 | 电脑上的绝对目录；默认 `mcp/收到的手机文件/` |

返回示例：

```json
{ "name": "会议记录.docx", "path": "D:\\work\\received\\会议记录.docx", "message": "已下载到电脑。" }
```

> 所有工具的错误都以可行动的文本消息返回（MCP `isError: true`），例如
> 「找不到普通文件：xxx。请把文件写到 … 再传这个绝对路径」。

---

## 命令行用法

不接入 MCP 的 Agent 或脚本也可以直接使用命令行：

```bash
node mcp/mcp.cjs send "/path/to/报告.pdf"          # 发送已有文件
cat draft.md | node mcp/mcp.cjs text "草稿.md"     # 发送一段新文本（正文来自标准输入）
node mcp/mcp.cjs find "会议记录"                    # 搜索手机文件
node mcp/mcp.cjs receive "会议记录.docx" ./download  # 下载手机文件（可选保存目录）
```

底层入口（JSON Lines 输出，便于脚本消费）：

```bash
node mcp/send.cjs send "/path/to/报告.pdf"   # 上传
node mcp/send.cjs prepare                    # 校验授权并创建网盘目录
node mcp/send.cjs login                      # 重新授权
```

---

## 给 Agent 的使用约定

以下文本可整段粘贴到系统提示词或用户级长期指令中，直接约束模型行为：

```text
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

同样的约定同时写在工具的 `description` 与 MCP `instructions` 中，客户端无需额外注入也能生效；
上述提示词作为第三重保障，覆盖「同一会话内多次追问」等场景。

---

## 配置项

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `QUARK_OUTBOUND_DIR` | `%USERPROFILE%\夸克出站`（Windows）/ `~/夸克出站` | 固定出站目录：文件工具与服务端都能访问的真实磁盘路径 |
| `QUARK_DRIVE_CLI` | 自动查找 | 指定夸克官方 `quark-drive.cjs` 的路径 |

出站目录未设置且主目录不可写时，回退到仓库内 `mcp/发出的电脑文件`。

---

## 文件位置

| 用途 | 位置 |
|---|---|
| 发送新内容 / 定位已有文件 | 出站目录（见上表） |
| 下载手机文件 | `mcp/收到的手机文件/`（可用 `output_dir` 覆盖） |
| 夸克官方 CLI 与授权凭据 | `vendor/`（已在 `.gitignore` 中排除，**不要提交**） |
| 上传目标 | `夸克网盘/手机电脑互传文件/电脑文件` |
| 搜索 / 下载来源 | `夸克网盘/手机电脑互传文件/手机文件` |

---

## 安全说明

- 本仓库不读取、不存储、不上传任何账号密码或 token，授权由夸克官方 CLI 在浏览器流程中完成。
- 不生成公开分享链接；文件仅存在于你的网盘私人目录中。
- 工具不会执行任意路径的读写：上传路径经解析后必须是已存在的普通文件；`filename` 拒绝路径分隔符与保留设备名。
- 详见 [SECURITY.md](SECURITY.md)。

---

## 故障排查

| 现象 | 处理 |
|---|---|
| `-104 无法识别当前 Agent 环境` | 本机没有任何已授权的身份。执行 `node vendor/scripts/quark-drive.cjs login` |
| `未找到夸克官方 CLI` | 运行 `scripts/install.ps1` / `scripts/install.sh`，或设置 `QUARK_DRIVE_CLI` |
| `夸克授权已过期或未授权` | 重新执行 `login` |
| `找不到普通文件：…` | 把文件写入出站目录后重试，或传入真实绝对路径 |
| `filename 只能写文件名` | 文件名不得含路径；正文请放在 `content` |
| `找到多个同名文件` | 传入完整绝对路径 |
| 工具列表为空 / 调用报 `-32603` | 客户端未真正注册服务；检查进程是否可启动，或输入 schema 是否含联合类型（本项目只用简单类型） |

完整排查步骤见 [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)。

---

## 文档索引

| 文档 | 内容 |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 架构、关键设计决策、实测数据、兼容性说明 |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | 逐项故障排查手册 |
| [docs/upstream.md](docs/upstream.md) | 上游「夸克互传」桌面小工具说明（存档） |
| [CHANGELOG.md](CHANGELOG.md) | 版本记录 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 贡献指南 |
| [SECURITY.md](SECURITY.md) | 安全策略与凭据处理 |

---

## 版本与兼容性

- 当前版本：**v1.0.0**（见 [Releases](https://github.com/zxxqw070216-arch/quark-transfer-mcp/releases)）
- MCP 协议版本：兼容 `2024-11-05` / `2025-03-26` / `2025-06-18` / `2025-11-25`
- 实测环境：Windows 11 + Node.js 24 + 夸克官方 CLI 1.0.9，客户端包括 Operit2、Claude Code、Codex
- 仓库不含任何凭据；`vendor/`、出站目录、下载目录均通过 `.gitignore` 排除

---

## 贡献与许可

欢迎提交 Issue 与 Pull Request，请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

本仓库以 [MIT License](LICENSE) 发布。
夸克网盘服务与夸克官方 CLI 归夸克所有，本仓库仅作为调用方，与夸克官方无隶属关系。
