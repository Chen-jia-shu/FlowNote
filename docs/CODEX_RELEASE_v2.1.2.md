# Timeflow v2.1.2 发布与 Agent 交接

v2.1.2 修复了 MCP 在通过自动选版脚本启动时的路径回报。反重力、Codex 或其他支持 stdio MCP 的客户端可以调用同一个工具，确认当前进程实际加载了哪个便携包。

## 从 v2.1.1 更新了什么

- `get_server_info.entryPath` 由 `process.argv[1]` 改为通过 `fileURLToPath(import.meta.url)` 返回实际加载的 MCP 模块文件。经动态导入启动时，它指向便携包里的 `flownote-mcp.mjs`。
- 新增 `launcherPath`，返回 Node 命令行启动脚本路径。直接运行 MCP 时，两项指向同一个文件。经自动选版启动器运行时，两项分别指向便携包模块和启动器。
- MCP 自报版本、Tauri 应用版本与桌面 Cargo 元数据同步到 `2.1.2`。便携包内入口仍叫 `flownote-mcp.mjs`，现有 Markdown 和 MCP 工具名可继续使用。

## 便携包与反重力接入

1. 从 GitHub Release 下载 Windows x64 便携 ZIP，解压到版本目录 `Timeflow-Portable-win-x64-v2.1.2`。运行同目录的 `Timeflow.exe`。
2. 如果反重力已有 stdio MCP 配置，沿用该配置对应的自动选版入口和数据目录。若直接启动，使用 `node <完整路径>/flownote-mcp.mjs`。在 MCP 配置中按需设置 `FLOWNOTE_DIR`，并和桌面端核对是否使用同一数据目录。做只读归档时可给 MCP 进程设置 `FLOWNOTE_READONLY=true`。
3. 重连 MCP 或重启客户端。调用 `get_server_info`，检查 `version` 为 `2.1.2`，`entryPath` 指向预期版本目录，`flowNoteDir` 指向预期的数据目录。使用自动选版脚本时，`launcherPath` 会指向该脚本。
4. Windows 的 `setup-codex-mcp.ps1` 管理的是 Codex 配置。现有自动选版接入可直接解压新版并重连。反重力中的连接以该客户端自己的 MCP 设置为准。

## 知识库归档流程

- 调用 `get_changes_since`，传入带时区的 `since_iso` 以及 `summary_only: true`。JSON 清单位于 MCP 的文本内容中。
- 同一归档窗口内按 `(kind, id, sha256)` 去重。每日日记按记录 ID 中的日期归档，修改时间用于发现后补。用 `get_day_full` 和 `get_project` 获取正文；长任务列表的进展日志数与项目笔记字数有各自含义。
- 根据 `assetPaths` 从源目录复制附件，校验文件内容，并处理目标 Markdown 的相对链接。源数据写操作需遵守当前协作约定。

## 验收记录与边界

| 项目 | 验收结果 |
| --- | --- |
| 路径回归 | 在当前 Windows 的隔离目录用原 v2.1.1 便携 MCP 复现错误。将同一处源码修复应用到临时便携 bundle 后，直接启动和使用本机自动选版启动器两种模式均通过 stdio 检查。 |
| 桌面浏览旧日 | 用现有 v2.1.1 Windows 桌面程序打开有待办且无随记的临时历史日期，显示「自动草稿 · 未写盘」。离开后确认该文件的 mtime 和 SHA-256 一致，增量清单未列出它。 |
| 补写与重跑 | 向临时历史日期补写后，增量命中原日期 ID，并返回与磁盘一致的新 SHA-256。样例归档第一次创建 2 份 Markdown，第二次创建 0 份。 |
| 附件 | 长任务清单返回 PNG 引用。复制到临时 Obsidian 库后，副本 SHA-256 与源文件一致。 |
| 存储测试 | 对固定提交的存储实现运行现有 Node 测试，通过。 |

上述旧日、补写和附件场景使用隔离样例。归档去重由消费侧实现；服务端继续按修改时间扫描，暂无分页和删除事件。新发布的 Windows 安装包与便携 ZIP 由 GitHub Actions 从发布提交构建。
