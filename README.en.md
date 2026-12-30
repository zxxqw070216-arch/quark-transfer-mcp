# Quark Transfer MCP

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%E2%89%A516-339933.svg)](https://nodejs.org)
[![MCP](https://img.shields.io/badge/MCP-stdio-6f42c1.svg)](https://modelcontextprotocol.io)
[![Release](https://img.shields.io/github/v/release/zxxqw070216-arch/quark-transfer-mcp)](https://github.com/zxxqw070216-arch/quark-transfer-mcp/releases)

**Hand a file from your computer to your phone — or fetch one back — in a single AI agent tool call.**

This repository provides a [Model Context Protocol](https://modelcontextprotocol.io) (MCP) stdio server
that collapses the whole "write file → resolve path → upload → report" chain into one tool call.
Files travel through the **手机电脑互传文件** folder of your Quark Drive account.
No public share links are created, and no credentials are ever read, stored or requested.

> 中文文档：[README.md](README.md)

---

## Why this exists

Most attempts at "let the AI send this file to my phone" fail on plumbing rather than on the model:
the model writes to a sandbox path the uploader cannot read, guesses parameter shapes, spends an extra
turn verifying the file exists, or the upstream CLI refuses to run because it cannot tell which agent
launched it. This project removes each of those failure modes.

Measured on the same machine, each run in a brand-new conversation:

| Metric | Before | After |
|---|---|---|
| Tool calls per task | up to 30 | **1** |
| Session duration | 338 s | **~6–8 s** |
| Upload-only time | 4.1 s | **1.2 s** |
| Input tokens | ~210 K | ~8 K |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design decisions behind these numbers.

---

## How it works

```text
Local AI agent ──(MCP stdio)──> mcp/mcp.cjs ──> mcp/send.cjs ──> Quark official quark-drive CLI
                                       │             │                    │
                                       │             ├─ outbound dir      └─ Quark Drive
                                       │             └─ path resolution       └─ 手机电脑互传文件
                                       └───────────────────────────────────────┬── 电脑文件 / 手机文件
```

Drive layout (created on first use, idempotent):

```text
夸克网盘
└── 手机电脑互传文件
    ├── 电脑文件    uploaded by the computer / agent, read on the phone
    └── 手机文件    uploaded on the phone, searched and downloaded by the computer / agent
```

Authorization is owned entirely by the official Quark CLI; this repository never touches tokens.

---

## Requirements

| Item | Requirement |
|---|---|
| Node.js | ≥ 16 (18 / 20 / 22 recommended) |
| OS | Windows 10+, macOS, Linux |
| Dependency | Quark official `quark-drive` CLI (installed by `scripts/install.*`) |
| Account | A logged-in Quark Drive account (one browser authorization) |
| Client | Any stdio MCP host: Claude Code, Codex, Operit2, OpenClaw, Cherry Studio, Cursor, … |

---

## Installation

### 1. Clone

```bash
git clone https://github.com/zxxqw070216-arch/quark-transfer-mcp.git
cd quark-transfer-mcp
```

### 2. Install the official Quark CLI

**Windows (PowerShell)**

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```

**macOS / Linux**

```bash
bash scripts/install.sh
```

The script queries `https://open-api-drive.quark.cn/agent/v1/skill_config`, downloads the official
package and extracts `vendor/scripts/quark-drive.cjs`.

> If the official Quark skill is already installed on your machine
> (`~/.openclaw/skills/quarkclouddrive`, `~/.claude/skills/quarkclouddrive`,
> `~/.codex/skills/quarkclouddrive`), it is reused automatically — skip this step.
> You can also point at it explicitly with `QUARK_DRIVE_CLI`.

### 3. Authorize (once)

```bash
node vendor/scripts/quark-drive.cjs login
```

Complete the flow in your browser. Re-run this command when authorization expires.

### 4. Verify (optional)

```bash
node mcp/send.cjs prepare
```

`{"ok":true,...,"message":"已就绪。..."}` means the chain is working.

---

## Register the MCP server

Generic stdio configuration:

```json
{
  "mcpServers": {
    "quark-transfer": {
      "command": "node",
      "args": ["<absolute path to repo>/mcp/mcp.cjs"]
    }
  }
}
```

Where to put it:

| Client | How |
|---|---|
| Claude Code | `claude mcp add quark-transfer -- node <repo>/mcp/mcp.cjs`, or `~/.claude.json` |
| Codex | `[mcp_servers.quark-transfer]` in `~/.codex/config.toml` |
| Operit2 | `operit2 mcp local-set quark-transfer -- node <repo>/mcp/mcp.cjs`, then enable the server |
| Cursor | `.cursor/mcp.json` in your project |
| OpenClaw / others | The client's MCP JSON configuration |

Reload or restart the client, then confirm four tools are visible:
`send_text_to_phone`, `send_to_phone`, `find_phone_files`, `download_phone_file`.

> A client listing the tool names does not prove registration succeeded — validate with a real call.

---

## Tool reference

### `send_text_to_phone`

Writes **newly generated content** to the outbound directory and uploads it.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `filename` | string | yes | Bare file name with extension; no `/` or `\`; duplicates are saved as `name (1).md` |
| `content` | string | yes | Full file content (UTF-8) |

```json
{
  "ok": true,
  "folder": "夸克网盘/手机电脑互传文件/电脑文件",
  "files": ["weekly.md"],
  "message": "已上传 1 个文件到「夸克网盘/手机电脑互传文件/电脑文件」。",
  "path": "C:\\Users\\me\\夸克出站\\weekly.md",
  "name": "weekly.md"
}
```

### `send_to_phone`

Uploads files already on disk. `paths` accepts an array or a single string and tolerates real
absolute paths, virtual/mounted paths (`/virtual/windows/d/...`, `/mnt/c/...`, `/c/...`), `~/…`,
relative paths, or a bare file name (looked up in the outbound directory, workspace, Downloads,
Desktop and Documents).

| Parameter | Type | Required | Description |
|---|---|---|---|
| `paths` | string \| string[] | yes | One or more file paths |

### `find_phone_files`

Searches the **direct children** of `手机电脑互传文件 / 手机文件`.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `keyword` | string | yes | 1–50 character file name or keyword |

```json
{
  "folder": "夸克网盘/手机电脑互传文件/手机文件",
  "files": [
    { "match_id": "8f1c…", "name": "notes.docx", "size": 20480, "updated_at": 1790000000 }
  ],
  "search_may_be_truncated": false
}
```

An empty list means there is no such file; do not retry with shorter keywords.

### `download_phone_file`

| Parameter | Type | Required | Description |
|---|---|---|---|
| `match_id` | string | yes | From the most recent `find_phone_files` result |
| `output_dir` | string | no | Absolute directory on this machine; defaults to `mcp/收到的手机文件/` |

```json
{ "name": "notes.docx", "path": "D:\\work\\received\\notes.docx", "message": "已下载到电脑。" }
```

All failures return an actionable message with MCP `isError: true`, e.g.
`找不到普通文件：xxx。请把文件写到 … 再传这个绝对路径`.

---

## Command line

Works without MCP:

```bash
node mcp/mcp.cjs send "/path/to/report.pdf"          # upload an existing file
cat draft.md | node mcp/mcp.cjs text "draft.md"      # upload text from stdin
node mcp/mcp.cjs find "notes"                         # search phone files
node mcp/mcp.cjs receive "notes.docx" ./download      # download a phone file
```

Lower-level entry point (JSON Lines output):

```bash
node mcp/send.cjs send "/path/to/report.pdf"
node mcp/send.cjs prepare
node mcp/send.cjs login
```

---

## Agent usage contract

Paste the block below into your system prompt or long-term user instructions:

```text
【Quark Transfer】When the user asks to transfer files via Quark Drive, finish in one tool call —
do not probe, do not use a terminal.
New content: call send_text_to_phone(filename with extension, full content). Do not write the file
first, do not pre-check the directory or file info.
Existing file: call send_to_phone(paths=["<outbound dir>\\<file>"], array; a plain string also works).
A bare file name is resolved in the outbound directory and other candidate directories.
After ok:true, reply only with the real file name and location
「夸克网盘/手机电脑互传文件/电脑文件」.
Never: pass sandbox paths, inspect paths with a terminal, browse directories, read the script source,
tail logs, retry the same tool repeatedly, create share links, or ask for account credentials.
Fetching files from the phone: find_phone_files(keyword) → download_phone_file(match_id) → use the
returned local path; an empty result means no match, do not re-search with shorter keywords;
ask the user when several candidates match.
```

The same contract is embedded in each tool `description` and in the MCP `instructions` field, so it
takes effect without any extra prompt injection.

---

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `QUARK_OUTBOUND_DIR` | `%USERPROFILE%\夸克出站` (Windows) / `~/夸克出站` | Fixed outbound directory reachable by both the file tool and the server |
| `QUARK_DRIVE_CLI` | auto-detected | Path to the official `quark-drive.cjs` |

---

## Security

- No account password, token or cookie is read, stored or transmitted by this repository.
- No public share links are generated; files stay in your private drive folder.
- Paths are validated: uploads must resolve to an existing regular file; `filename` rejects path
  separators and Windows reserved device names.
- See [SECURITY.md](SECURITY.md).

---

## Troubleshooting

| Symptom | Action |
|---|---|
| `-104 无法识别当前 Agent 环境` | No authorized identity on this machine. Run `node vendor/scripts/quark-drive.cjs login` |
| `未找到夸克官方 CLI` | Run `scripts/install.*`, or set `QUARK_DRIVE_CLI` |
| `夸克授权已过期或未授权` | Run `login` again |
| `找不到普通文件：…` | Write the file into the outbound directory, or pass a real absolute path |
| `filename 只能写文件名` | `filename` must not contain a path; put the body in `content` |
| `找到多个同名文件` | Pass the full absolute path |
| Tool list empty / `-32603` on call | The client did not really register the server; check the process starts, and check the schema for union types |

Full guide: [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

---

## Documentation

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture, design decisions, measurements |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Step-by-step troubleshooting |
| [docs/upstream.md](docs/upstream.md) | Archived notes from the upstream desktop gadget |
| [CHANGELOG.md](CHANGELOG.md) | Version history |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Contribution guide |
| [SECURITY.md](SECURITY.md) | Security policy |

---

## Compatibility

- Current version: **v1.0.0**
- MCP protocol: `2024-11-05`, `2025-03-26`, `2025-06-18`, `2025-11-25`
- Verified on: Windows 11, Node.js 24, Quark official CLI 1.0.9, with Operit2 / Claude Code / Codex
- `vendor/`, outbound and download directories are excluded by `.gitignore`

---

## License

[MIT](LICENSE). Quark Drive and the official Quark CLI are owned by Quark; this project is an
independent client and is not affiliated with or endorsed by Quark.
