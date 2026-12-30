#!/usr/bin/env bash
# 把夸克官方 CLI 装到本仓库的 vendor/ 下，供 mcp/send.cjs 调用。
# 只从夸克官方接口取包：skill_config -> zip -> 解出 scripts/quark-drive.cjs
# 需要：curl、unzip、node >= 16
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(dirname "$HERE")"
VENDOR="$ROOT/vendor"
CONFIG_URL="https://open-api-drive.quark.cn/agent/v1/skill_config"

command -v node >/dev/null || { echo "需要 Node.js >= 16"; exit 1; }

echo "[quark-transfer] 查询官方最新版本..."
REQ_ID="$(date +%s)$$"
RESP="$(curl -fsSL --connect-timeout 30 --max-time 60 "${CONFIG_URL}?req_id=${REQ_ID}")"

INFO="$(printf '%s' "$RESP" | node -e '
  let raw = ""; process.stdin.on("data", d => raw += d).on("end", () => {
    let j; try { j = JSON.parse(raw); } catch { process.exit(1); }
    const cfg = (j && j.data && j.data.config) || (j && j.config) || (j && j.data) || j || {};
    const url = String(cfg.qkPan || "").trim();
    if (!url) process.exit(2);
    process.stdout.write((cfg.qkPanVersion || "") + "\n" + url);
  });')"

VERSION="$(printf '%s' "$INFO" | sed -n '1p')"
ZIP_URL="$(printf '%s' "$INFO" | sed -n '2p')"
echo "[quark-transfer] 官方版本: ${VERSION:-未知}"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "[quark-transfer] 下载 ${ZIP_URL}"
curl -fsSL --connect-timeout 30 --max-time 180 -o "$TMP/skill.zip" "$ZIP_URL"

if command -v unzip >/dev/null; then
  unzip -qo "$TMP/skill.zip" -d "$TMP/unpacked"
else
  node -e '
    const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
    execFileSync("tar", ["-xf", process.argv[1], "-C", process.argv[2]]);
  ' "$TMP/skill.zip" "$TMP/unpacked"
fi

mkdir -p "$VENDOR/scripts"
cp -f "$(find "$TMP/unpacked" -type f -name 'quark-drive.cjs' | head -1)" "$VENDOR/scripts/quark-drive.cjs"
for extra in hash-worker.cjs; do
  found="$(find "$TMP/unpacked" -type f -name "$extra" | head -1 || true)"
  [ -n "$found" ] && cp -f "$found" "$VENDOR/scripts/$extra"
done
for doc in SKILL.md; do
  found="$(find "$TMP/unpacked" -maxdepth 2 -type f -name "$doc" | head -1 || true)"
  [ -n "$found" ] && cp -f "$found" "$VENDOR/$doc"
done
if [ -d "$TMP/unpacked/references" ]; then
  cp -rf "$TMP/unpacked/references" "$VENDOR/" 2>/dev/null || true
fi

node "$VENDOR/scripts/quark-drive.cjs" --version >/dev/null
echo "[quark-transfer] 已安装 vendor/scripts/quark-drive.cjs"
echo
echo "下一步："
echo "  1) 授权（浏览器里完成）：node $VENDOR/scripts/quark-drive.cjs login"
echo "  2) 试发一个文件：       node $ROOT/mcp/send.cjs send \"\$HOME/夸克出站/测试.txt\""
