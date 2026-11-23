# Codex CLI 接入 FlowNote 指南

FlowNote 通过本地 **stdio MCP Server**（`packages/mcp-server/dist/index.js`）让 Codex CLI 直接读取和修改你的桌面便签，全程离线、零云端上传。

## 方式 A：Windows 本机 PowerShell 使用 Codex

在项目根目录运行一键配置脚本：

```powershell
.\setup-codex-mcp.ps1
```

或手动编辑 `C:\Users\<你的用户名>\.codex\config.toml`，追加：

```toml
[mcp_servers.flownote]
command = "node"
args = ["C:/Users/<你的用户名>/flownote/packages/mcp-server/dist/index.js"]

[mcp_servers.flownote.env]
FLOWNOTE_DIR = "C:/Users/<你的用户名>/FlowNote"
```

## 方式 B：WSL2 中使用 Codex（与 Windows 桌面便签实时共享）

编辑 WSL2 里的 `~/.codex/config.toml`：

```toml
[mcp_servers.flownote]
command = "node"
args = ["/mnt/c/Users/<你的用户名>/flownote/packages/mcp-server/dist/index.js"]

[mcp_servers.flownote.env]
FLOWNOTE_DIR = "/mnt/c/Users/<你的用户名>/FlowNote"
```

> 只需指向同一个 Windows 用户的 `FlowNote` 目录，你在 WSL2 里让 Codex 追加记录或勾选待办，Windows 桌面上的置顶便签就会在毫秒内自动热刷新！

## 常用对话示例

- **读取本周**：`看看我这周便签里记了哪些任务和安排`
- **查询历史归档**：`查一下我往周零碎记录里有没有关于编译环境或工作手册的内容`
- **追加进展**：`帮我在明天的便签里加一条待办：验证 chen 账号的编译产物`
- **勾选完成**：`把今天便签里 chen 账号验证那条勾选完成`
- **追加子待办**：`在今天便签“准备论文汇报”下面加一条子待办：核对实验表格数据`
- **补充结果**：`在今天便签第 1 行后面补上“已完成回归测试”`
