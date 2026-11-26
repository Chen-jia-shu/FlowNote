# Timeflow (FlowNote) Codex MCP 一键接入 / 升级脚本
# 自动将 MCP 同步到固定路径 %USERPROFILE%\FlowNote\mcp\timeflow-mcp.mjs，以后每次更新便携版都不会让 Codex 断连！
# 如本机已配置自定义选版启动脚本，脚本会先展示当前入口并在确认后才替换（传 -Force 可静默覆盖）。
param(
    [string]$FlowNoteDir = "$env:USERPROFILE\FlowNote",
    [switch]$Force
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

# 3. 检查并安全更新 ~/.codex/config.toml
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
        $CurMatch = [regex]::Match($Existing, '\[mcp_servers\.flownote\][\s\S]*?args\s*=\s*\[([^\]]*)\]')
        $CurArgs = if ($CurMatch.Success) { $CurMatch.Groups[1].Value.Trim() } else { "（未解析到 args）" }
        Write-Host "已将最新版 MCP 文件同步到: $McpEntry" -ForegroundColor Cyan
        Write-Host "检测到 ~/.codex/config.toml 中已有 [mcp_servers.flownote] 入口:" -ForegroundColor Yellow
        Write-Host "  当前 args = [$CurArgs]" -ForegroundColor Yellow
        Write-Host "  目标 args = [`"$McpEntry`"]" -ForegroundColor Cyan

        if ($CurArgs -eq "`"$McpEntry`"") {
            Write-Host "配置已指向固定入口，无需修改 config.toml ✓" -ForegroundColor Green
            exit 0
        }

        if (-not $Force) {
            $Answer = Read-Host "是否将现有入口替换为固定入口？若你使用自定义自动选版启动脚本请选 N (y/N)"
            if ($Answer -notmatch '^(y|yes)$') {
                Write-Host "已保留原有 ~/.codex/config.toml 入口（未覆盖）。如需强制替换请加 -Force 参数。" -ForegroundColor Green
                exit 0
            }
        }

        $Updated = [regex]::Replace(
            $Existing,
            '(\[mcp_servers\.flownote\][\s\S]*?args\s*=\s*\[")[^"]+("\])',
            "`${1}$McpEntry`${2}"
        )
        Set-Content -Path $ConfigPath -Value $Updated -Encoding UTF8
        Write-Host "已更新 ~/.codex/config.toml 为固定入口 ✓" -ForegroundColor Green
        Write-Host "固定入口: $McpEntry" -ForegroundColor Cyan
        exit 0
    }
    Add-Content -Path $ConfigPath -Value ("`n" + $Block) -Encoding UTF8
} else {
    Set-Content -Path $ConfigPath -Value $Block -Encoding UTF8
}

Write-Host "已将 Timeflow MCP 写入 $ConfigPath ✓" -ForegroundColor Green
Write-Host "固定入口: $McpEntry（后续升级覆盖运行即可，不再失效）" -ForegroundColor Cyan
Write-Host "重启 Codex CLI 后可调用 get_server_info 核验当前运行版本与路径！" -ForegroundColor Cyan
