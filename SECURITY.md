# 安全策略

## 支持的版本

| 版本 | 是否接收安全更新 |
|---|---|
| 1.x | 是 |

## 报告漏洞

请**不要**公开提交 Issue。请通过 GitHub 仓库的 Security → Report a vulnerability 私密报告，
或联系维护者（见仓库主页）。报告中请包含：影响范围、复现步骤与可能的修复建议。

## 凭据处理

本项目在设计上不接触账号凭据：

- 授权由**夸克官方 CLI** 在浏览器流程中完成，凭据保存在 `vendor/<身份>/config.json`
  与 `~/.quarkclouddrive/`，由官方工具自行读写。
- 本仓库的任何脚本都不读取、不打印、不上传上述文件。
- `.gitignore` 已排除 `vendor/`、出站目录、下载目录、`*.log`、`*.bak`。
- 贡献代码时请确保不把任何 token、cookie、`config.json` 或个人路径提交进仓库。

## 数据与隐私

- 不生成公开分享链接；文件仅存放于你的夸克网盘私人目录「手机电脑互传文件」中。
- 本仓库不向任何第三方服务器上报数据；唯一的网络访问是：
  1. 安装脚本向 `https://open-api-drive.quark.cn/agent/v1/skill_config` 查询官方 CLI 版本；
  2. 夸克官方 CLI 自身的上传、下载与搜索请求。

## 输入校验

- `send_to_phone` 的路径在解析后必须是**已存在的普通文件**；拒绝 Windows 设备路径
  （`\\?\`、`\\.\`）、含换行或超长路径。
- `send_text_to_phone` 的 `filename` 只接受纯文件名：拒绝路径分隔符、Windows 保留字符与保留设备名，
  且必须以 `.` 加扩展名结尾；写入采用排他方式，不覆盖已有文件。
- `download_phone_file` 的 `output_dir` 若提供，必须是绝对路径。
- `find_phone_files` 的 `keyword` 限制为 1–50 字。

## 依赖与上游

- 仓库不含第三方 npm 依赖，仅使用 Node.js 标准库。
- 夸克官方 CLI 由官方接口下载得到，其安全边界由夸克负责；本项目不修改其代码。
