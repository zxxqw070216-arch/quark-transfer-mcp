# 安装夸克官方 CLI 到本仓库 vendor/ 下（Windows）
# 用法：powershell -ExecutionPolicy Bypass -File scripts\install.ps1
# 需要：Node.js >= 16（Windows 10+ 自带 curl / tar）
$ErrorActionPreference = 'Stop'

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
$vendor = Join-Path $root 'vendor'
$configUrl = 'https://open-api-drive.quark.cn/agent/v1/skill_config'

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw '需要 Node.js >= 16：https://nodejs.org' }

Write-Host '[quark-transfer] 查询官方最新版本...'
$reqId = "$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())$PID"
$resp = Invoke-RestMethod -Uri "$configUrl`?req_id=$reqId" -TimeoutSec 60
$cfg = if ($resp.data.config) { $resp.data.config } elseif ($resp.config) { $resp.config } elseif ($resp.data) { $resp.data } else { $resp }
$version = $cfg.qkPanVersion
$zipUrl = "$($cfg.qkPan)".Trim()
if (-not $zipUrl) { throw '官方接口未返回下载地址' }
Write-Host "[quark-transfer] 官方版本: $version"

$tmp = Join-Path ([IO.Path]::GetTempPath()) ("quark-cli-" + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  $zip = Join-Path $tmp 'skill.zip'
  Write-Host "[quark-transfer] 下载 $zipUrl"
  Invoke-WebRequest -Uri $zipUrl -OutFile $zip -TimeoutSec 300

  Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $tmp 'unpacked') -Force
  $unpacked = Join-Path $tmp 'unpacked'

  $scripts = Join-Path $vendor 'scripts'
  New-Item -ItemType Directory -Path $scripts -Force | Out-Null

  $cli = Get-ChildItem -Path $unpacked -Recurse -Filter 'quark-drive.cjs' | Select-Object -First 1
  if (-not $cli) { throw 'zip 包里没找到 quark-drive.cjs' }
  Copy-Item $cli.FullName (Join-Path $scripts 'quark-drive.cjs') -Force

  Get-ChildItem -Path $unpacked -Recurse -Filter 'hash-worker.cjs' | Select-Object -First 1 |
    ForEach-Object { Copy-Item $_.FullName (Join-Path $scripts 'hash-worker.cjs') -Force }

  $skillMd = Get-ChildItem -Path $unpacked -Recurse -Filter 'SKILL.md' | Select-Object -First 1
  if ($skillMd) { Copy-Item $skillMd.FullName (Join-Path $vendor 'SKILL.md') -Force }
  $refs = Get-ChildItem -Path $unpacked -Recurse -Directory -Filter 'references' | Select-Object -First 1
  if ($refs) { Copy-Item $refs.FullName (Join-Path $vendor 'references') -Recurse -Force }

  node (Join-Path $scripts 'quark-drive.cjs') --version | Out-Null
  Write-Host '[quark-transfer] 已安装 vendor\scripts\quark-drive.cjs'
  Write-Host ''
  Write-Host '下一步：'
  Write-Host "  1) 授权：node `"$scripts\quark-drive.cjs`" login"
  Write-Host "  2) 试发：node `"$root\mcp\send.cjs`" send `"$env:USERPROFILE\夸克出站\测试.txt`""
}
finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
