# FlowNote Codex MCP 一键接入 / 升级脚本
# 1. 自动按 FlowNote 四级规则解析实际数据目录（显式参数 > FLOWNOTE_DIR > ~/.timeflow-config.json > 已有 ~/FlowNote 否则 ~/Timeflow）
# 2. 同时识别 [mcp_servers.flownote] 与旧版 [mcp_servers.timeflow]，修改前对照展示 args 与 FLOWNOTE_DIR，确认后再复制并双项同步更新
# 3. 固定落盘到 <DataDir>/mcp/flownote-mcp.mjs（若移动便携包目录，桌面端启动时也会自动同步该文件，Codex 永不断连）
# 4. 本脚本使用 UTF-8 with BOM 保存，完全兼容 Windows PowerShell 5.1 与 PowerShell 7+
param(
    [string]$FlowNoteDir = "",
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

function Resolve-FlowNoteDataDir {
    param([string]$ExplicitDir)

    if ($ExplicitDir -and $ExplicitDir.Trim().Length -gt 0) {
        return $ExplicitDir.Trim()
    }
    if ($env:FLOWNOTE_DIR -and $env:FLOWNOTE_DIR.Trim().Length -gt 0) {
        return $env:FLOWNOTE_DIR.Trim()
    }

    $CfgPath = Join-Path $env:USERPROFILE ".timeflow-config.json"
    if (Test-Path $CfgPath) {
        try {
            $Cfg = Get-Content $CfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($Cfg.dataDir -and $Cfg.dataDir.Trim().Length -gt 0) {
                return $Cfg.dataDir.Trim()
            }
        } catch {
            # ignore malformed config and fall through
        }
    }

    $NewDefault = Join-Path $env:USERPROFILE "Timeflow"
    $LegacyDefault = Join-Path $env:USERPROFILE "FlowNote"
    if ((-not (Test-Path $NewDefault)) -and (Test-Path $LegacyDefault)) {
        return $LegacyDefault
    }
    return $NewDefault
}

function Get-TomlSectionSpan {
    param(
        [string]$Content,
        [string]$SectionHeader
    )

    $EscHeader = [regex]::Escape($SectionHeader)
    $HdrMatch = [regex]::Match($Content, "(?m)^$EscHeader[ \t]*\r?$")
    if (-not $HdrMatch.Success) {
        return $null
    }
    $StartIdx = $HdrMatch.Index
    $HeaderEndIdx = $HdrMatch.Index + $HdrMatch.Length
    $NextHdrMatch = [regex]::Match($Content.Substring($HeaderEndIdx), "(?m)^\[[^\r\n]+\][ \t]*\r?$")
    $EndIdx = if ($NextHdrMatch.Success) { $HeaderEndIdx + $NextHdrMatch.Index } else { $Content.Length }
    return @{
        Start      = $StartIdx
        HeaderEnd  = $HeaderEndIdx
        End        = $EndIdx
        Body       = $Content.Substring($HeaderEndIdx, $EndIdx - $HeaderEndIdx)
        Full       = $Content.Substring($StartIdx, $EndIdx - $StartIdx)
    }
}

function Set-TomlSectionKey {
    param(
        [string]$Content,
        [string]$SectionHeader,
        [string]$KeyName,
        [string]$KeyAssignmentLine
    )

    $Span = Get-TomlSectionSpan -Content $Content -SectionHeader $SectionHeader
    if (-not $Span) {
        return $Content.TrimEnd() + "`n`n$SectionHeader`n$KeyAssignmentLine`n"
    }

    $EscKey = [regex]::Escape($KeyName)
    $Body = $Span.Body
    $KeyMatch = [regex]::Match($Body, "(?m)^([ \t]*$EscKey[ \t]*=[ \t]*)([^\r\n]*)")
    if ($KeyMatch.Success) {
        $NewBody = $Body.Substring(0, $KeyMatch.Index) + $KeyAssignmentLine + $Body.Substring($KeyMatch.Index + $KeyMatch.Length)
        return $Content.Substring(0, $Span.HeaderEnd) + $NewBody + $Content.Substring($Span.End)
    }

    # Section exists but lacks the key: insert directly after section header line (never duplicate header)
    $Inserted = "`n$KeyAssignmentLine"
    return $Content.Substring(0, $Span.HeaderEnd) + $Inserted + $Body + $Content.Substring($Span.End)
}

$ResolvedDataDir = Resolve-FlowNoteDataDir -ExplicitDir $FlowNoteDir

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
    throw "未找到 flownote-mcp.mjs 或 packages\mcp-server\dist\index.js，请在 FlowNote 解压目录或仓库根目录运行本脚本。"
}

# 2. 计算目标固定路径：<DataDir>/mcp/flownote-mcp.mjs（先核验 config.toml 再落盘，避免误建旧目录）
$McpTargetDir = Join-Path $ResolvedDataDir "mcp"
$StableMcpWin = Join-Path $McpTargetDir "flownote-mcp.mjs"
$LegacyMcpWin = Join-Path $McpTargetDir "timeflow-mcp.mjs"
$McpEntry = $StableMcpWin -replace "\\", "/"
$DataDir = $ResolvedDataDir -replace "\\", "/"

# 3. 检查并安全更新 ~/.codex/config.toml（同时兼容 flownote 与旧版 timeflow 表名）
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

function Copy-StableMcp {
    New-Item -ItemType Directory -Force -Path $McpTargetDir | Out-Null
    Copy-Item -Path $SourceMcp -Destination $StableMcpWin -Force
    if (Test-Path $LegacyMcpWin) {
        Copy-Item -Path $SourceMcp -Destination $LegacyMcpWin -Force
    }
}

if (Test-Path $ConfigPath) {
    $Existing = Get-Content $ConfigPath -Raw -Encoding UTF8
    $ServerName = $null
    if ($Existing -match "(?m)^\[mcp_servers\.flownote\][ \t]*\r?$") {
        $ServerName = "flownote"
    } elseif ($Existing -match "(?m)^\[mcp_servers\.timeflow\][ \t]*\r?$") {
        $ServerName = "timeflow"
    }

    if ($ServerName) {
        $MainHeader = "[mcp_servers.$ServerName]"
        $EnvHeader = "[mcp_servers.$ServerName.env]"

        $MainSpan = Get-TomlSectionSpan -Content $Existing -SectionHeader $MainHeader
        $CurArgsMatch = if ($MainSpan) { [regex]::Match($MainSpan.Body, "(?m)^[ \t]*args[ \t]*=[ \t]*\[([^\]]*)\]") } else { $null }
        $CurArgs = if ($CurArgsMatch -and $CurArgsMatch.Success) { $CurArgsMatch.Groups[1].Value.Trim() } else { "（未解析到 args）" }

        $EnvSpan = Get-TomlSectionSpan -Content $Existing -SectionHeader $EnvHeader
        $CurDirMatch = if ($EnvSpan) { [regex]::Match($EnvSpan.Body, "(?m)^[ \t]*FLOWNOTE_DIR[ \t]*=[ \t]*[`"']([^`"']*)[`"']") } else { $null }
        $CurDataDir = if ($CurDirMatch -and $CurDirMatch.Success) { $CurDirMatch.Groups[1].Value.Trim() } else { "（未配置 FLOWNOTE_DIR）" }

        Write-Host "检测到 ~/.codex/config.toml 中已有 $MainHeader 入口:" -ForegroundColor Yellow
        Write-Host "  当前 args         = [$CurArgs]" -ForegroundColor Yellow
        Write-Host "  目标 args         = [`"$McpEntry`"]" -ForegroundColor Cyan
        Write-Host "  当前 FLOWNOTE_DIR = $CurDataDir" -ForegroundColor Yellow
        Write-Host "  目标 FLOWNOTE_DIR = $DataDir" -ForegroundColor Cyan

        if (($CurArgs -eq "`"$McpEntry`"") -and ($CurDataDir -eq $DataDir)) {
            Copy-StableMcp
            Write-Host "已将最新版 MCP 文件同步到: $McpEntry" -ForegroundColor Cyan
            Write-Host "配置入口与数据目录均已是最新，无需修改 config.toml ✓" -ForegroundColor Green
            exit 0
        }

        if (-not $Force) {
            $Answer = Read-Host "是否同时更新入口 args 与 FLOWNOTE_DIR 为以上目标值？若你使用自定义自动选版启动脚本请选 N (y/N)"
            if ($Answer -notmatch '^(y|yes)$') {
                Write-Host "已保留原有 ~/.codex/config.toml 入口（未覆盖，也未额外创建目录）。" -ForegroundColor Green
                if ($CurDataDir -ne $DataDir) {
                    Write-Host "提示：当前应用解析到的数据目录为 $DataDir，请确认你的配置一致。" -ForegroundColor Yellow
                }
                exit 0
            }
        }

        $Updated = Set-TomlSectionKey -Content $Existing -SectionHeader $MainHeader -KeyName "args" -KeyAssignmentLine "args = [`"$McpEntry`"]"
        $Updated = Set-TomlSectionKey -Content $Updated -SectionHeader $EnvHeader -KeyName "FLOWNOTE_DIR" -KeyAssignmentLine "FLOWNOTE_DIR = `"$DataDir`""

        # 自检：确保目标主表与 .env 表均只出现 1 次，杜绝生成重复表头导致 TOML 失效
        $EscMain = [regex]::Escape($MainHeader)
        $EscEnv = [regex]::Escape($EnvHeader)
        $MainCount = ([regex]::Matches($Updated, "(?m)^$EscMain[ \t]*\r?$")).Count
        $EnvCount = ([regex]::Matches($Updated, "(?m)^$EscEnv[ \t]*\r?$")).Count
        if (($MainCount -ne 1) -or ($EnvCount -ne 1)) {
            throw "配置自检未通过：$MainHeader 出现 $MainCount 次、$EnvHeader 出现 $EnvCount 次，已中止写入以保护 ~/.codex/config.toml。"
        }

        Copy-StableMcp
        $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($ConfigPath, $Updated, $Utf8NoBom)
        Write-Host "已同步最新版 MCP 并更新 ~/.codex/config.toml（args + FLOWNOTE_DIR）✓" -ForegroundColor Green
        Write-Host "固定入口: $McpEntry" -ForegroundColor Cyan
        Write-Host "数据目录: $DataDir" -ForegroundColor Cyan
        exit 0
    }

    Copy-StableMcp
    $Merged = $Existing.TrimEnd() + "`n`n" + $Block + "`n"
    $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($ConfigPath, $Merged, $Utf8NoBom)
} else {
    Copy-StableMcp
    $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($ConfigPath, $Block + "`n", $Utf8NoBom)
}

Write-Host "已成功配置 FlowNote Codex MCP 固定路径入口！" -ForegroundColor Green
Write-Host "固定入口: $McpEntry" -ForegroundColor Cyan
Write-Host "数据目录: $DataDir" -ForegroundColor Cyan
Write-Host "重启 Codex 后即可直接读取与整理你的 FlowNote 笔记。" -ForegroundColor Cyan
