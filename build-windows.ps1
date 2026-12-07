# FlowNote Windows 一键构建脚本（编译 MCP Server + Tauri Windows .exe / .msi 安装包）
$ErrorActionPreference = "Stop"

Write-Host "==> [1/3] 安装依赖..." -ForegroundColor Green
npm install

Write-Host "==> [2/3] 编译 Codex MCP Server 并运行测试..." -ForegroundColor Green
npm run test:mcp

Write-Host "==> [3/3] 编译 Windows 桌面置顶便签安装包 (NSIS .exe & .msi)..." -ForegroundColor Green
npm run tauri:build

Write-Host "`n构建完成！安装包位于：" -ForegroundColor Cyan
Write-Host "  apps\desktop\src-tauri\target\release\bundle\nsis\FlowNote_2.7.1_x64-setup.exe"
Write-Host "  apps\desktop\src-tauri\target\release\bundle\msi\FlowNote_2.7.1_x64_en-US.msi"
Write-Host "  apps\desktop\src-tauri\target\release\flownote-desktop.exe (绿色单文件可直接运行，可重命名为 FlowNote.exe)"
