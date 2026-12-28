# FlowNote v2.11.1 发布与验收记录

- **正式标签**：[`v2.11.1`](https://github.com/Chen-jia-shu/FlowNote/releases/tag/v2.11.1)（`prerelease: false`、`draft: false`，GitHub `releases/latest` 已确认指向本版本）
- **标签提交**：`49c1c5c`
- **正式 CI 构建**：[Build Windows Desktop App #52302423102](https://github.com/Chen-jia-shu/FlowNote/actions/runs/52302423102)（成功，耗时 `4m25s`，含 `cargo test --lib` 10 项全绿）
- **发布日期**：`2026-12-28`

---

## 一、核心变更

### 1. P0 空白日保存冲突根治与跨日迁移安全事务
- **统一空日与换行规范**：Rust `save_day_note` 返回 `Result<Option<String>, String>`（空内容不建文件并返回 `None`，非空写入统一 LF + 末尾单换行）；`save_project_file` 统一 LF 规范化并返回 `Result<String, String>`；前端 `persistGuarded` 按实际落盘结果更新 `ref.raw`（仅在未包含三方外部合并时更新为 `committedRaw`，三方合并时保留 `desiredNorm` 以防覆盖未采纳外部变更）。
- **完整保留真实并发与外部删除保护**：外部删除已有日文件（`remote === null && base` 非空）仍坚决抛冲突不静默复活；空白日并发创建不同行 ID 自动安全合并，同 ID 竞争修改弹冲突保护；外部文件监听仅在无待写本地保存时采纳基线。
- **冲突副本去重与可操作恢复横幅**：同一未解决冲突（`root, kind, id, base, reason`）的重复自动保存合并计数并复用单个待处理副本（后端 `resolve_reusable_conflict_path` 严格校验位于 `.flownote/conflicts/` 目录防穿越），横幅补齐「复制修改 / 查看差异 / 安全重试」。
- **跨日迁移目标优先事务**：新增 `apps/desktop/src/crossDateMove.ts`，`moveLineToDate`、跨日拖拽、`handleBatchSendToDate` 均先完成目标日落盘确认，再移除源记录并写入迁移审计；任一步失败保留原记录且不虚报成功。

### 2. 白板笔记管理与细节完善（用户确认 1A / 2A / 3A / 4A）
- **1A 底栏分离**：课题/长任务底部的「归档收起此课题 / 删除此课题」仅在 `tasks` / `split`（且未打开单篇笔记编辑）时显示；白板编辑单篇笔记时替换为克制的笔记级底栏（`收起此笔记到归档` / `删除此笔记`）。
- **2A 右键菜单、归档管理与撤销**：复用 `ContextMenu` 为卡片补齐右键菜单与悬停 `⋯` 按钮（打开编辑、原地/F2 重命名、新建子笔记、复制副本、复制 Markdown、导出 `.md`、设为独立笔记、归档、删除）；归档区新增单条「彻底删除」与「清空归档」二次确认；删除/归档父笔记可选保留子笔记并移至上层或连同处理；操作后提供一键「撤销」并留在白板直观看到恢复卡片。
- **3A 稳定哈希配色**：新增 `stableCardToneIndex(id)`，增删卡片绝不串色，零 `boardV1` schema 改动，100% 兼容现有 MCP。
- **4A 主/总结笔记删除**：总结笔记支持归档与删除（可随时重建）；主笔记归档保留旧正文，删除时明确警示并清空 `project.notes` 防止复活。
- **其余细节**：单篇导出新增 `exportTitle` 使用 `课题名 - 笔记标题`；按卡片类型区分占位提示；连读视图补齐编辑/归档/删除与空态占位；收紧 `.nb-edit` 头部高度并保留画布缩放视角；支持焦点卡片 `F2` / `Delete` 与编辑页安全 `Escape`。

---

## 二、自动化与实测核验

| 验证项目 | 结果 |
|---|---|
| `npm run test:all`（本地 Linux VM） | ✅ 通过 — MCP **40/40** + `tsc && vite build` 零报错 + 桌面端 **116/116**（含 12 项 `v2111-persistence-conflict.test.mjs` 与 `note-board.test.mjs` 新用例及独立窗守卫） |
| Windows CI `cargo test --lib` | ✅ 通过 — **10/10**（含新增 `day_note_canonical_empty_and_eol_roundtrip` 与 `reusable_conflict_path_guard_restricts_to_conflicts_dir`） |
| Chromium 无头交互与截图核验（`1280×840`） | ✅ 通过 — 右键菜单、稳定多色卡片、归档彻底删除/清空、编辑态无「删除此课题」、删除后撤销留在白板恢复、切回任务看板保留课题删除入口（仅 VM 外网地理接口 429，零应用报错） |

---

## 三、发布资产与 SHA-256 逐字节校验

以下 4 项正式资产均已从 GitHub Release 下载，并与 GitHub API `digest` 及 `SHA256SUMS.txt` 逐字节核对一致：

| 文件名 | 大小（Bytes） | SHA-256 |
|---|---|---|
| `FlowNote-Portable-win-x64-v2.11.1.zip` | `7647169` | `8d3d7e9b65f36437deda790e069ba27f3bb964cc20c3fdf1d1030edb51c28446` |
| `FlowNote_2.11.1_x64-setup.exe` | `6279010` | `2e70ab0f3bc5adbdaca2a280dc7f6b9e6b8ef61e49c04c63da8e9aa6225513e8` |
| `FlowNote_2.11.1_x64_en-US.msi` | `7540736` | `eb2dae3a200e0315308e132c38590feba2fd28e39a2417fa6651854297e3b93b` |
| `SHA256SUMS.txt` | `299` | `4400d8be6899bfd03e42d095653e22cb98e8ceb57f49853b450001e2b6f10135` |

- 便携包内置 `flownote-mcp.mjs`：`1046107` 字节，`MCP_VERSION = "2.11.1"`，SHA-256 `24c98afbfd7c7452b6ab862aa77dd06c1b7893f5eb81685a6b1012411f7b048d`。

---

## 四、未验证项与升级提示

- 本次会话运行于 Linux VM，未在 Windows 真机手工点测 GUI、WebView2 空白日实盘输入与 Setup/MSI 覆盖安装升级。
- 升级前若本地 `.flownote/conflicts/` 仍有旧版 `v2.10.1` 遗留的冲突副本，程序不会自动删除或覆盖它们；请按需手动检查并备份保留重要文字。
