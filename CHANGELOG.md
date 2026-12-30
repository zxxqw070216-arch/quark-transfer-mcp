# 更新日志

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [Unreleased]

（暂无）

## [1.0.0] — 2025-12-30

首个公开版本。

### 新增

- MCP stdio 服务器 `mcp/mcp.cjs`，提供 4 个工具：
  - `send_text_to_phone(filename, content)` —— 写入出站目录并上传，一次调用完成
  - `send_to_phone(paths)` —— 上传已有文件，支持字符串 / 数组及多种路径形态
  - `find_phone_files(keyword)` —— 搜索「手机电脑互传文件 / 手机文件」
  - `download_phone_file(match_id, output_dir?)` —— 下载手机文件到本地
- 传输层 `mcp/send.cjs`：定位并调用夸克官方 `quark-drive` CLI，归一化结果与错误
- 身份兼容机制：自动清理 Agent 身份变量并复用本机已授权身份，解决 `-104 无法识别当前 Agent 环境`
- 目录 fid 进程内缓存（TTL 10 分钟）与两级目录一次解析
- 命令行入口：`send` / `text` / `find` / `receive`（`mcp.cjs`）与 `send` / `prepare` / `login`（`send.cjs`）
- 安装脚本：`scripts/install.ps1`（Windows）、`scripts/install.sh`（macOS / Linux）
- 可选的上游 Windows 桌面小工具 `desktop.ps1`
- 文档：`README.md`、`README.en.md`、`docs/ARCHITECTURE.md`、`docs/TROUBLESHOOTING.md`、`docs/upstream.md`

### 设计要点

- 固定出站目录（`QUARK_OUTBOUND_DIR`，默认 `~/夸克出站`），消除沙盒路径不可读问题
- 工具 `inputSchema` 仅使用简单类型，避免联合类型导致部分客户端注册失败
- 同名文件自动另存，不覆盖旧稿
- 错误消息均给出可执行的下一步

[Unreleased]: https://github.com/zxxqw070216-arch/quark-transfer-mcp/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/zxxqw070216-arch/quark-transfer-mcp/releases/tag/v1.0.0
