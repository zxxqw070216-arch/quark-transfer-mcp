# 贡献指南

感谢愿意改进本项目。请先阅读以下约定，可以让评审与合并更快。

---

## 开发环境

- Node.js ≥ 16（无第三方依赖，仅使用标准库）
- 已按 README 完成 `scripts/install.*` 与一次 `login`，具备可用授权

运行前自检：

```bash
node mcp/send.cjs prepare
```

---

## 提交前检查

1. **语法检查**

   ```bash
   node -c mcp/mcp.cjs
   node -c mcp/send.cjs
   ```

2. **MCP 层自检**

   ```bash
   echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | node mcp/mcp.cjs
   ```

   应返回 4 个工具，且 `inputSchema` 中**不含** `anyOf` / `oneOf`。

3. **端到端验证**：用一次真实的 `send_text_to_phone` 调用确认返回 `ok: true`。

4. **确认无凭据入库**：`git status` 中不应出现 `vendor/`、`收到的手机文件/`、`发出的电脑文件/`、
   `夸克出站/` 以及任何 `config.json`、token、日志。

---

## 代码约定

- 语言：CommonJS（`require`），与现有文件保持一致。
- 不引入第三方 npm 依赖；如确有必要，请先在 Issue 中讨论。
- 保持模块依赖单向：`mcp.cjs` → `send.cjs` → 官方 CLI。
- 面向用户的错误信息要**可行动**：说明原因 + 下一步怎么做。
- 工具 `inputSchema` 只使用简单类型（`string`、`object`），不要使用联合类型。
- 面向模型的文案（`description`、`instructions`）保持简短、命令式、可执行。
- 注释使用中文，风格与现有代码一致。

---

## 提交信息

采用 Conventional Commits 风格：

```text
feat: 新增 xxx 工具
fix: 修复 xxx 路径解析
docs: 更新 README 安装说明
refactor: 重命名 xxx 函数
chore: 调整 .gitignore
```

一行说明改动意图，必要时在正文补充原因与影响。

---

## 提交 Pull Request

1. 从 `main` 建分支，命名如 `feat/xxx`、`fix/xxx`。
2. 说明**问题背景 → 方案 → 验证方式**三部分。
3. 涉及行为的改动请附实测结果（调用次数、耗时或返回样例）。
4. 只做与议题相关的改动，避免混入格式化等无关差异。

---

## 报告问题

Issue 中请提供：

- 现象与期望
- 错误原文
- 客户端名称与版本、Node.js 版本、操作系统
- 复现步骤（可省略个人文件路径与账号信息）

安全相关问题请勿公开提交，见 [SECURITY.md](SECURITY.md)。
