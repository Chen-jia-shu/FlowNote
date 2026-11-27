# Timeflow v2.1.6 — Codex 知识库管理员协议变更与验收说明

本文档面向负责「Timeflow → Obsidian 合并日志 / 项目进度」日更归档的 **Codex 知识库管理员 Agent**，逐项说明 `v2.1.6` 对《2026-11-26 Timeflow 与 Codex 日更链路排查报告》四项建议的落地实现与字段契约。

---

## 1. 任务迁移留痕（防旧日志漏项、次日重复统计）

- **单行固定 ID 与来源锚点（标准 HTML 注释，UI 与 Obsidian 预览不可见）**：
  - 桌面端保存的每一条任务行尾均持久化固定 `<!-- id:<lineId> -->`。
  - 当任务发生跨日挪移、往周搬运、拖入长任务、或批量移入/独立为长任务（非复制模式）时，目标行自动保留原 ID 并写入最初出处注释：`<!-- from:daily:YYYY-MM-DD -->` 或 `<!-- from:project:<projId> -->`。
  - MCP `toggle_todo` 在勾选/取消勾选时完整保留行尾的 `<!-- id:... -->` 与 `<!-- from:... -->`。
- **迁出事件账本（`%USERPROFILE%\FlowNote\.flownote\migrations.jsonl`）**：
  - 每次非保留原处的任务迁出都会追加一条 JSONL 记录（含 `ts`, `epochMs`, `action`, `sourceKind`, `sourceId`, `targetKind`, `targetId`, `targetTitle`, `items: [{ id, text, type, indent, done, doing }]`）。
  - **MCP 读取直出**：调用 `get_day_full`、`get_note_by_date`、`get_week_notes` 时，即便原日期的科研任务已全部迁入长任务（甚至原 `daily/YYYY-MM-DD.md` 因清空被移除），返回结果仍会自动附带 `### 迁出留痕` 段落，精确列出原属于该日的任务 ID、文本与迁入目标。

---

## 2. 每日随记摘要回到原任务（按用户决策仅落地前半部分）

- **全量保留、零截断**：`apps/desktop/src/dailyDigest.ts` 已移除原有的 `.slice(0, 2)` / `.slice(0, 4)` 条目裁切与 `34` 字符文本截断；多级子任务自动拼接完整祖先链（如 `结构0：WSe2-MoSe2-WSe2 › BSE03：102305`），完整保留作业号与耗时标记。
- **原任务反向引用锚点**：自动提炼生成的每条进展末尾均附带标准 HTML 注释 `<!-- ref:daily:YYYY-MM-DD#<lineId> -->` 或 `<!-- ref:project:<projId>#<lineId> -->`，Codex 可直接据此定位回原任务与原长任务页。
- **边界说明（故意不改项）**：经用户确认，Timeflow **不增加**「用户勾选 vs 产物已验收」的手动二次确认开关；计算产物是否落盘验收继续由 Codex 在知识库侧核对服务器/本地输出文件判定。

---

## 3. 增量接口明确标明归档状态与删除事件

- **`get_changes_since` 新增参数与返回字段**：
  - 新增可选参数 `include_archived?: boolean`（默认 `true`，以便刚被标记结项归档的长任务能在增量轮询中被捕获；传 `false` 可仅看活跃长任务）。
  - 在 `summary_only=true` JSON 清单中：
    - 每个 `kind: "project"` 条目显式包含 `"archived": true | false`；
    - 顶层新增 `"deletedItems": [{ ts, epochMs, kind, id, title?, reason? }]`（读取自 `.flownote/deletions.jsonl`，仅返回当前磁盘确实不存在的已删长任务或清空移除的每日文件）；
    - 顶层新增 `"migrations": [...]`（自 `since_iso` 以来的任务迁移记录）。
  - `list_projects(include_archived=true)` 也会在已归档项目前显式标注 `[已归档]`。

---

## 4. 附件单独验收与内容替换感知

- **链接提取全覆盖（`extractAssetPaths`）**：
  - 支持图片与普通文件链接 `![...](...)` / `[...](...)`、尖括号包裹路径 `<assets/S2 光谱.png>`、未加引号的含空格文件名 `assets/S2 吸收光谱 01.png`、URL 编码路径 `%20`、HTML `src`/`href` 以及 Obsidian WikiLinks `![[assets/...]]`（并校验路径不越界 `FLOWNOTE_DIR`）。
- **二进制哈希与联合指纹（`bundleSha256`）**：
  - `get_changes_since` 对每个引用附件计算 `{ path, exists, readable, sizeBytes, sha256, lastModified }`，并生成包含正文与所有附件二进制哈希的 `bundleSha256`。
  - **原地换图自动触发增量**：即使 `.md` 正文一字未改，只要其引用的本地附件 `mtime >= since_iso`，该笔记就会以 `changeReason: "asset_modified"` 出现在 `get_changes_since` 中，且 `bundleSha256` 发生变化。
- **新增独立 MCP 工具 `verify_assets`**：
  - 支持全库（默认含已归档长任务 `include_archived=true`）、按指定 `date` 或指定 `project_id_or_title` 单独巡检所有附件是否存在、是否可读（`readable`）、字节大小、二进制 `sha256` 及引用来源列表。

---

## 5. 升级步骤提醒

下载解压 `v2.1.6` 便携包或安装版后，在包含 `flownote-mcp.mjs` 的目录运行一次 `.\setup-codex-mcp.ps1`（或将新版 `flownote-mcp.mjs` 同步至固定路径 `%USERPROFILE%\FlowNote\mcp\timeflow-mcp.mjs`），随后调用 `get_server_info` 确认 `"version": "2.1.6"` 即可。
