# Timeflow `v2.1.1` 面向 Codex / 知识库管理员的改动与验收说明

> **受众**：Codex CLI / 知识库管理员（负责 Timeflow ↔ Obsidian 每日归档与长任务对账的 Agent）及项目作者 CJS。
> **发布形态**：用户后续主要使用便携版 ZIP（解压即用、配合本机自动选版启动脚本），无需覆盖自定义启动入口。

---

## 一、对 Codex 上轮（`v2.1.0`）源码审查意见的逐条回应与落盘改动

| 原审查条目 | 结论 | 本版（`v2.1.1`）具体实现 | 涉及文件 |
| :--- | :--- | :--- | :--- |
| **P1-1：打开旧日自动写入随记，触发虚假增量与 mtime 污染** | **已彻底修复** | 移除 `DailyNotesView` 中打开日期即调用 `onUpdateDailyNote` 的自动写盘 `useEffect`。现在打开任意有活动且随记为空的日期时，自动提炼草稿**仅在内存中呈现并可编辑（零磁盘写入、零 `mtime` 变更）**，顶部标注 `自动草稿 · 未写盘`。只有在用户实际编辑、点击「✓ 保存草稿」、或点击「↻ 重新提炼 / ↙ 追加融入」时才落盘。 | `apps/desktop/src/components/DailyNotesView.tsx` |
| **P1-2：`setup-codex-mcp.ps1` 可能覆盖本机自动选版启动脚本 + MCP 版本核验** | **已彻底修复** | ① `setup-codex-mcp.ps1` 新增 `-Force` 参数；检测到 `~/.codex/config.toml` 已有 `[mcp_servers.flownote]` 且 `args` 指向其他脚本时，先打印当前与目标 `args` 并询问确认（默认 `N`，绝不静默覆盖自定义选版入口）；② MCP Server 自报版本同步升级至 `2.1.1`；③ 新增只读工具 `get_server_info`，直接返回 `version`、`entryPath`、`flowNoteDir`、`dailyDir`、`projectsDir`、`readOnly`。 | `setup-codex-mcp.ps1`<br>`packages/mcp-server/src/index.ts` |
| **P1-3：增量接口缺少结构化清单/去重指纹与附件清单** | **已实现核心部分（克制不过度设计）** | `get_changes_since` 新增可选参数 `summary_only?: boolean`（默认 `false` 保持完全向后兼容）。设为 `true` 时返回紧凑 JSON 清单，每条包含 `kind`、`id`、`title`、`lastModified`、`sha256`（64 位完整文件哈希）、`outlineCount`、`dailyNoteChars`、`assetPaths`（正则提取文中全部 `assets/...` 引用路径），方便管理员先去重、再按需用 `get_day_full` / `get_project` 拉取正文。非 `summary_only` 模式也在每段标题中附带 `sha256` 前 12 位与附件列表。*(暂不引入删除 tombstone 表和分页，保持纯 Markdown 轻量定位；附件打包待跑完一次真实迁移后再按需扩展。)* | `packages/mcp-server/src/store.ts`<br>`packages/mcp-server/src/index.ts`<br>`packages/mcp-server/src/test.ts` |
| **长任务摘要 `list_projects`「手记 0 条」误判** | **已修复** | `ProjectSummary` 新增 `hasNotes` 与 `notesChars`（基于 `## 任务笔记` 正文字数统计）。`list_projects` 输出改为：`进展日志 X 条 · 项目笔记 Y字`（或 `项目笔记 空`），彻底区分独立进展日志与长任务正文笔记。 | `packages/mcp-server/src/store.ts`<br>`packages/mcp-server/src/index.ts` |
| **视觉统一：当日随记与时间线预览去掉删除线，统一使用印章** | **已修复** | 移除 `DailyNotesView` 当天待办摘要与 `TimelineOverviewView` 悬浮预览中的 `line-through` 横线，已办条目统一保持正文可读并附带用户当前主题配置的 `<DoneStamp>` 已完成印章。 | `apps/desktop/src/components/DailyNotesView.tsx`<br>`apps/desktop/src/components/TimelineOverviewView.tsx`<br>`apps/desktop/src/App.tsx` |
| **S3「作业已结束、产物待验」新状态 & README 措辞** | **明确不改** | 沿用三态复选框（`[ ] / [-] / [x]`）+ 长任务正文记录证据与待验项，不增加复杂状态机。 | — |

---

## 二、MCP 工具接口变更速查（供 Codex 管理员直接对接）

### 1. 新增只读工具：`get_server_info`
- **参数**：无
- **返回示例（JSON）**：
```json
{
  "name": "flownote-mcp",
  "version": "2.1.1",
  "entryPath": "C:/.../CJStodo/Timeflow-Portable-win-x64-v2.1.1/flownote-mcp.mjs",
  "flowNoteDir": "C:\\Users\\Lenovo\\FlowNote",
  "dailyDir": "C:\\Users\\Lenovo\\FlowNote\\daily",
  "projectsDir": "C:\\Users\\Lenovo\\FlowNote\\projects",
  "readOnly": false
}
```
> **建议管理员审批策略**：设为 `approve`（纯只读）。

### 2. 增强只读工具：`get_changes_since`
- **参数**：
  - `since_iso: string`（必填，例如 `"2026-11-25T00:00:00+08:00"`）
  - `summary_only?: boolean`（可选，默认 `false`；建议归档流水线先传 `true` 拉清单、按 `(kind, id, sha256)` 去重，再对新增/变更项按需调用 `get_day_full` 或 `get_project`）
- **`summary_only: true` 返回结构**：
```json
{
  "since": "2026-11-25T00:00:00+08:00",
  "count": 2,
  "items": [
    {
      "kind": "daily",
      "id": "2026-11-25",
      "lastModified": "2026-11-25T13:45:10.123Z",
      "sha256": "...",
      "outlineCount": 12,
      "dailyNoteChars": 486,
      "assetPaths": ["assets/img_1764072000000.png"]
    }
  ]
}
```

### 3. 优化只读工具：`list_projects`
- 输出格式已更新为：
  `- [<id>] <title>（立项 <createdAt>）| 已完成 <done>/<total> · 运行中 <doing> · 进展日志 <logCount> 条 · 项目笔记 <notesChars>字`（无正文笔记时显示 `项目笔记 空`）。

---

## 三、给 Codex 管理员的推荐验收清单

1. **版本与入口核验**：解压 `Timeflow-Portable-win-x64-v2.1.1.zip` 至便携目录（**无需**运行 `setup-codex-mcp.ps1`），重启 Codex 后调用 `get_server_info`，确认 `version === "2.1.1"` 且 `entryPath` 指向 `v2.1.1` 目录。
2. **浏览旧日零写入验收**：记录任意有待办但无随记的历史日期文件 `daily/YYYY-MM-DD.md` 的 `mtime` 与 `SHA256` → 在桌面端「每日笔记」点开该历史日期（此时可见 `自动草稿 · 未写盘`）再切走 → 复核磁盘 `mtime` 与 `SHA256` 完全不变，且 `get_changes_since` 不将其列为更新。
3. **补写归回原日期验收**：在某历史日期真正编辑一条内容或点击「✓ 保存草稿」→ 调用 `get_changes_since(since_iso, summary_only=true)`，确认命中该原日期 `id` 并返回新 `sha256`，再调 `get_day_full` 可完整读回。
4. **重复归档幂等去重验收**：连续两次调用 `get_changes_since(..., summary_only=true)`，用 `(kind, id, sha256)` 作为幂等键确认不产生重复归档副本。
5. **长任务摘要验收**：调用 `list_projects`，确认无独立进展日志但有正文笔记的长任务明确显示 `进展日志 0 条 · 项目笔记 XXX字`。
6. **带附件实测验收**：用一条含 `assets/img_*.png` 截图的记录调用 `get_changes_since(..., summary_only=true)`，确认 `assetPaths` 准确列出相对路径，供后续验证 Obsidian 附件迁移。
