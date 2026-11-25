# Timeflow (FlowNote) Codex MCP 一键接入 / 升级脚本
# 自动将 MCP 同步到固定路径 %USERPROFILE%\FlowNote\mcp\timeflow-mcp.mjs，以后每次更新便携版都不会让 Codex 断连！
param(
    [string]$FlowNoteDir = "$env:USERPROFILE\FlowNote"
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# 1. 定位当前目录下的 MCP 入口文件（兼容便携版 flownote-mcp.mjs 与源码仓库 packages/mcp-server/dist/index.js）
$PortableMcp = Join-Path $ScriptDir "flownote-mcp.mjs"
$RepoMcp = Join-Path $ScriptDir "packages\mcp-server\dist\index.js"
$SourceMcp = $null

if (Test-Path $PortableMcp) {
    $SourceMcp = $PortableMcp
} elseif (Test-Path $RepoMcp) {
    $SourceMcp = $RepoMcp
} elseif (Test-Path (Join-Path $ScriptDir "package.json")) {
    Write-Host "正在先编译 MCP Server..." -ForegroundColor Yellow
    Push-Location $ScriptDir
    npm run build:mcp
    Pop-Location
    if (Test-Path $RepoMcp) { $SourceMcp = $RepoMcp }
}

if (-not $SourceMcp) {
    throw "未找到 flownote-mcp.mjs 或 packages\mcp-server\dist\index.js，请在 Timeflow 解压目录或仓库根目录运行本脚本。"
}

# 2. 同步到固定不随版本变化的路径：%USERPROFILE%\FlowNote\mcp\timeflow-mcp.mjs
$McpTargetDir = Join-Path $FlowNoteDir "mcp"
$StableMcpWin = Join-Path $McpTargetDir "timeflow-mcp.mjs"
New-Item -ItemType Directory -Force -Path $McpTargetDir | Out-Null
Copy-Item -Path $SourceMcp -Destination $StableMcpWin -Force

$McpEntry = $StableMcpWin -replace "\\", "/"
$DataDir = $FlowNoteDir -replace "\\", "/"

# 3. 自动写入或更新 ~/.codex/config.toml
$CodexDir = Join-Path $env:USERPROFILE ".codex"
$ConfigPath = Join-Path $CodexDir "config.toml"
New-Item -ItemType Directory -Force -Path $CodexDir | Out-Null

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
        # 自动将旧版本目录中的 flownote-mcp.mjs 路径更新为固定路径
        $Updated = [regex]::Replace(
            $Existing,
            '(\[mcp_servers\.flownote\][\s\S]*?args\s*=\s*\[")[^"]+("\])',
            "`${1}$McpEntry`${2}"
        )
        Set-Content -Path $ConfigPath -Value $Updated -Encoding UTF8
        Write-Host "已将 MCP 同步到固定路径并自动更新 ~/.codex/config.toml ✓" -ForegroundColor Green
        Write-Host "固定入口: $McpEntry" -ForegroundColor Cyan
        exit 0
    }
    Add-Content -Path $ConfigPath -Value ("`n" + $Block) -Encoding UTF8
} else {
    Set-Content -Path $ConfigPath -Value $Block -Encoding UTF8
}

Write-Host "已将 Timeflow MCP 写入 $ConfigPath ✓" -ForegroundColor Green
Write-Host "固定入口: $McpEntry（后续升级覆盖运行即可，不再失效）" -ForegroundColor Cyan
Write-Host "重启 Codex CLI 后即可使用 get_day_full / get_changes_since / append_daily_note 等全部工具！" -ForegroundColor Cyan
