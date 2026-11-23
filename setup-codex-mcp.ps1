# FlowNote Codex MCP 一键接入脚本（自动写入 ~/.codex/config.toml）
param(
    [string]$FlowNoteDir = "$env:USERPROFILE\FlowNote"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$McpEntry = (Join-Path $RepoRoot "packages\mcp-server\dist\index.js") -replace "\\", "/"
$DataDir = $FlowNoteDir -replace "\\", "/"

if (-not (Test-Path (Join-Path $RepoRoot "packages\mcp-server\dist\index.js"))) {
    Write-Host "正在先编译 MCP Server..." -ForegroundColor Yellow
    Push-Location $RepoRoot
    npm run build:mcp
    Pop-Location
}

$CodexDir = Join-Path $env:USERPROFILE ".codex"
$ConfigPath = Join-Path $CodexDir "config.toml"
New-Item -ItemType Directory -Force -Path $CodexDir | Out-Null
New-Item -ItemType Directory -Force -Path $FlowNoteDir | Out-Null

$Block = @"

[mcp_servers.flownote]
command = "node"
args = ["$McpEntry"]

[mcp_servers.flownote.env]
FLOWNOTE_DIR = "$DataDir"
"@

if (Test-Path $ConfigPath) {
    $Existing = Get-Content $ConfigPath -Raw
    if ($Existing -match "\[mcp_servers\.flownote\]") {
        Write-Host "检测到 ~/.codex/config.toml 中已存在 [mcp_servers.flownote]，请手动检查更新：" -ForegroundColor Yellow
        Write-Host $Block
        exit 0
    }
    Add-Content -Path $ConfigPath -Value $Block -Encoding UTF8
} else {
    Set-Content -Path $ConfigPath -Value $Block.TrimStart() -Encoding UTF8
}

Write-Host "已将 FlowNote MCP 写入 $ConfigPath ✓" -ForegroundColor Green
Write-Host "重启 Codex CLI 后即可直接读写你的桌面周便签！" -ForegroundColor Cyan
