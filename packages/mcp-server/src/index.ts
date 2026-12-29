#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { lockedStore } from "./dataLock.js";
import {
  presentProject,
  stripReviewPrefix,
  FlowNoteStore,
  formatYMD,
  type ProjectDayFootprintSummary,
  type TaskMigrationRecord
} from "./store.js";

const store = lockedStore(new FlowNoteStore());
const readOnly = process.env.FLOWNOTE_READONLY === "true";

const MCP_VERSION = "2.11.5";

const server = new McpServer({
  name: "flownote-mcp",
  version: MCP_VERSION
});

server.tool(
  "get_server_info",
  "Report the FlowNote MCP version, loaded module path, Node launcher path, and active FLOWNOTE_DIR.",
  {},
  async () => {
    const info = {
      name: "flownote-mcp",
      version: MCP_VERSION,
      entryPath: fileURLToPath(import.meta.url),
      launcherPath: process.argv[1] ?? null,
      flowNoteDir: store.baseDir,
      dailyDir: store.dailyDir,
      projectsDir: store.projectsDir,
      assetsDir: store.assetsDir,
      footprintsPath: store.footprintsPath,
      assetIndexPath: store.assetIndexPath,
      migrationsLogPath: store.migrationsLogPath,
      deletionsLogPath: store.deletionsLogPath,
      readOnly
    };
    return {
      content: [{ type: "text", text: JSON.stringify(info, null, 2) }]
    };
  }
);

function formatMigratedOutBlock(migratedOut?: TaskMigrationRecord[]): string {
  if (!migratedOut || migratedOut.length === 0) return "";
  const lines: string[] = ["### 迁出留痕（防止旧日志漏项 / 次日重复统计）"];
  for (const rec of migratedOut) {
    const destLabel =
      rec.targetKind === "project"
        ? `长任务「${rec.targetTitle || rec.targetId}」(${rec.targetId})`
        : `日期 ${rec.targetId}`;
    lines.push(`- 迁往 ${destLabel}（于 ${rec.ts} · action=${rec.action}）：`);
    for (const item of rec.items) {
      const indent = "  ".repeat(Math.max(0, item.indent) + 1);
      const status =
        item.type === "todo"
          ? item.done
            ? "[x] "
            : item.doing
              ? "[-] "
              : "[ ] "
          : "";
      lines.push(`${indent}- ${status}${item.text} <!-- id:${item.id} -->`);
    }
  }
  return `\n${lines.join("\n")}`;
}

function formatProjectFootprintsBlock(footprints?: ProjectDayFootprintSummary[]): string {
  if (!footprints || footprints.length === 0) return "";
  const lines: string[] = [
    "### 当日长任务推进足迹（自动归集，原件见对应长任务页，请勿与上方日常短待办重复计数）"
  ];
  for (const fp of footprints) {
    const archTag = fp.archived ? " [已归档]" : "";
    lines.push(`- 长任务「${fp.projectTitle}」(${fp.projectId})${archTag}：`);
    for (const item of fp.items) {
      const stateTag =
        item.state === "done"
          ? "[x] 已完成"
          : item.state === "doing"
            ? "[-] 进行中"
            : item.isNewlyAdded
              ? "[+] 当日新增"
              : "[ ] 待办";
      const tsMeta = item.isFallbackTs
        ? `${item.ts} · 源=${item.tsSource === "updated" ? "行更新时间" : "行创建时间"}`
        : item.ts;
      const idSuffix = item.lineId ? ` <!-- ref:project:${fp.projectId}#${item.lineId} -->` : "";
      lines.push(`  - ${stateTag} ${item.label} (${tsMeta})${idSuffix}`);
      if (item.jobStatus) {
        const source=item.hasIndependentReceipt?"有独立回执":"无独立回执";
        lines.push("    - 大纲状态="+item.state+" · 作业最后登记="+item.jobStatus+" · "+source+
          (item.priorJobStatusDate ? "（沿用 "+item.priorJobStatusDate+" 的记录，本日无新作业事件）" : ""));
      }
      if (item.reviewHint) lines.push(`    - 待核 · ${stripReviewPrefix(item.reviewHint)}`);
      if (item.runs && item.runs.length > 0) {
        const statusZh: Record<string, string> = {
          queued: "排队中",
          running: "进行中",
          succeeded: "已完成",
          failed: "失败/阻塞",
          canceled: "已取消",
          unknown: "未知"
        };
        for (const r of item.runs) {
          const jobPart = r.jobId ? `作业 ${r.jobId}` : r.attemptId;
          const statusLabel = statusZh[r.status] ? `${r.status}(${statusZh[r.status]})` : r.status;
          const reasonPart = r.failureReason ? ` · 原因=${r.failureReason}` : "";
          const artPart = r.artifactStatus && r.artifactStatus !== "unknown" ? ` · 产物=${r.artifactStatus}` : "";
          const contPart = r.continuedFromAttemptId ? ` · 接续自=${r.continuedFromAttemptId}` : "";
          const summaryPart = r.summary ? ` · ${r.summary}` : "";
          lines.push(`    - [状态 ${r.attemptId}] ${jobPart} · 状态=${statusLabel}${artPart}${reasonPart}${contPart}${summaryPart}`);
        }
      }
    }
    for (const lg of fp.logsToday) {
      lines.push(`  - [进展手记] ${lg}`);
    }
    if (fp.noteUpdate) {
      const h = fp.noteUpdate.heading ? `：${fp.noteUpdate.heading}` : "";
      lines.push(`  - [任务笔记更新] ${fp.noteUpdate.ts}${h}`);
    }
  }
  return lines.join("\n");
}

function formatDailyText(
  date: string,
  weekday: string,
  lines: string[],
  migratedOut?: TaskMigrationRecord[]
): string {
  const migSuffix = formatMigratedOutBlock(migratedOut);
  if (lines.length === 0) {
    return `## ${date} (${weekday})\n（无日常短待办记录）${migSuffix}`;
  }
  const numbered = lines.map((l, i) => `L${i + 1}: ${l}`).join("\n");
  return `## ${date} (${weekday})\n${numbered}${migSuffix}`;
}

server.tool(
  "get_week_notes",
  "Read a full 7-day week of FlowNote sticky notes with line numbers and task migration provenance (supports rolling 7 days or Monday-Sunday natural week).",
  {
    anchor_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Reference date YYYY-MM-DD (defaults to today)"),
    mode: z.enum(["rolling", "natural"]).optional().describe("'rolling' (anchor + 6 days) or 'natural' (Mon-Sun)"),
    week_offset: z.number().int().optional().describe("0 = current week, -1 = previous week, 1 = next week")
  },
  async ({ anchor_date, mode, week_offset }) => {
    const anchor = anchor_date ?? formatYMD(new Date());
    const notes = store.getWeekNotes(anchor, mode ?? "rolling", week_offset ?? 0);
    const body = notes
      .map((n) => formatDailyText(n.date, n.weekday, n.lines, n.migratedOut))
      .join("\n\n");
    return {
      content: [{ type: "text", text: `FlowNote 目录: ${store.dailyDir}\n\n${body}` }]
    };
  }
);

server.tool(
  "list_archived_weeks",
  "List past weeks automatically archived as 'xxx-xxx 一周零碎记录' with item counts and open todo counts.",
  {
    anchor_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Reference today date YYYY-MM-DD"),
    mode: z.enum(["rolling", "natural"]).optional()
  },
  async ({ anchor_date, mode }) => {
    const anchor = anchor_date ?? formatYMD(new Date());
    const groups = store.listArchivedWeeks(anchor, mode ?? "rolling");
    if (groups.length === 0) {
      return { content: [{ type: "text", text: "暂无历史周归档记录。" }] };
    }
    const text = groups
      .map(g => `- ${g.label} | 日期: ${g.days.join(", ")} | 共 ${g.itemCount} 条（未完成待办 ${g.openTodos} 条）`)
      .join("\n");
    return { content: [{ type: "text", text }] };
  }
);

server.tool(
  "get_note_by_date",
  "Read all sticky note outline lines for a specific date (YYYY-MM-DD) with line numbers and any tasks migrated out of that date.",
  {
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Target date in YYYY-MM-DD format")
  },
  async ({ date }) => {
    const note = store.getNoteByDate(date);
    return {
      content: [
        { type: "text", text: formatDailyText(note.date, note.weekday, note.lines, note.migratedOut) }
      ]
    };
  }
);

server.tool(
  "get_day_full",
  "Read BOTH the Time Flow daily short-task outline (plus migrated-out task provenance and auto-aggregated Long-Term Task footprints on that day) AND the free-form '## 当日随记' Markdown daily note for a specific date (YYYY-MM-DD), along with file lastModified timestamp.",
  {
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Target date in YYYY-MM-DD format")
  },
  async ({ date }) => {
    const full = store.getDayFull(date);
    const parts = [formatDailyText(full.date, full.weekday, full.lines, full.migratedOut)];
    const fpBlock = formatProjectFootprintsBlock(full.projectFootprints);
    if (fpBlock) {
      parts.push(fpBlock);
    }
    if (full.dailyNote && full.dailyNote.trim()) {
      const cutoffNote = full.dailyNoteUpdatedAt
        ? `（快照截止: ${full.dailyNoteUpdatedAt}${
            full.hasFootprintsAfterDailyNote ? " · 截止后仍有当日长任务进展" : ""
          }）`
        : "";
      parts.push(`### 当日随记${cutoffNote}\n${full.dailyNote}`);
    } else {
      parts.push("### 当日随记\n（暂无随记）");
    }
    if (full.lastModified) {
      parts.push(`_最近修改: ${full.lastModified}_`);
    }
    return {
      content: [{ type: "text", text: parts.join("\n\n") }]
    };
  }
);

server.tool(
  "get_changes_since",
  "Return every FlowNote daily entry and Long-Term Task modified (content, Long-Term Task daily footprints, referenced attachments modified/deleted, or task migrations) on or after a given ISO timestamp or resumable cursor, with date-scoped eventInstanceId, occurredDate/recordedAt/detectedAt timestamps, changeReason, affectedProjectRefs, editedLines, and nextCursor.",
  {
    since_iso: z.string().min(10).describe("ISO-8601 timestamp, e.g. '2026-11-25T00:00:00+08:00'"),
    cursor: z
      .string()
      .optional()
      .describe("Optional opaque resumable cursor returned as nextCursor by a prior get_changes_since call (e.g. 'v1:1766130000000:12'); guarantees zero missed writes even within the same second"),
    summary_only: z
      .boolean()
      .optional()
      .describe("If true, return compact structured JSON manifest (items with archived/sha256/bundleSha256/projectFootprintCount/datedFootprintDates/dailyNoteUpdatedAt/assets/events/affectedProjectRefs/editedLines, nextCursor, deletedItems, migrations) without full body text"),
    include_archived: z
      .boolean()
      .optional()
      .describe("Include archived Long-Term Task files (defaults to true so newly archived projects are visible with archived=true; pass false to exclude archived projects)")
  },
  async ({ since_iso, cursor, summary_only, include_archived }) => {
    const report = store.getChangesReportSince(since_iso, {
      includeArchived: include_archived ?? true,
      ...(cursor ? { cursor } : {})
    });
    if (summary_only) {
      const manifest = report.items.map((c) => {
        const missingAssetCount = c.assets.filter((a) => !a.exists || !a.readable).length;
        return {
          kind: c.kind,
          id: c.id,
          title: c.title,
            ...(c.kind === "project"
              ? {
                  archived: Boolean(c.archived),
                  ...(c.datedFootprintDates && c.datedFootprintDates.length > 0
                    ? { datedFootprintDates: c.datedFootprintDates }
                    : {}),
                  ...(c.editedLines && c.editedLines.length > 0
                    ? { editedLines: c.editedLines }
                    : {}),
                  ...(c.changedCards && c.changedCards.length > 0
                    ? { changedCards: c.changedCards }
                    : {}),
                  ...(c.boardLayoutChanged ? { boardLayoutChanged: true } : {}),
                  ...(c.boardLayoutOnly ? { boardLayoutOnly: true } : {}),
                  ...(c.boardWarning ? { boardWarning: c.boardWarning } : {})
                }
              : {}),
          changeReason: c.changeReason,
          lastModified: c.lastModified,
          ...(c.detectedAt ? { detectedAt: c.detectedAt } : {}),
          ...(c.kind === "daily"
            ? {
                ...(c.eventDate ? { eventDate: c.eventDate } : {}),
                ...(c.occurredAt ? { occurredAt: c.occurredAt } : {}),
                ...(c.events && c.events.length > 0 ? { events: c.events } : {}),
                ...(c.affectedProjectRefs && c.affectedProjectRefs.length > 0
                  ? { affectedProjectRefs: c.affectedProjectRefs }
                  : {})
              }
            : {}),
          sha256: c.sha256,
          bundleSha256: c.bundleSha256,
          outlineCount: c.outlineCount,
          dailyNoteChars: c.dailyNoteChars,
          ...(c.kind === "daily"
            ? {
                ...(c.dailyNoteUpdatedAt ? { dailyNoteUpdatedAt: c.dailyNoteUpdatedAt } : {}),
                ...(c.hasFootprintsAfterDailyNote !== undefined
                  ? { hasFootprintsAfterDailyNote: c.hasFootprintsAfterDailyNote }
                  : {}),
                projectFootprintCount: c.projectFootprintCount ?? 0,
                ...(c.footprintCleared ? { footprintCleared: true } : {})
              }
            : {}),
          ...(missingAssetCount > 0 ? { missingAssetCount } : {}),
          assetPaths: c.assetPaths,
          assets: c.assets.map((a) => ({
            path: a.path,
            exists: a.exists,
            readable: a.readable,
            sizeBytes: a.sizeBytes ?? null,
            sha256: a.sha256 ?? null,
            lastModified: a.lastModified ?? null
          })),
          ...(c.migratedOut && c.migratedOut.length > 0 ? { migratedOutCount: c.migratedOut.length } : {})
        };
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                since: report.since,
                ...(report.cursor ? { cursor: report.cursor } : {}),
                nextCursor: report.nextCursor,
                includeArchived: report.includeArchived,
                count: manifest.length,
                deletedCount: report.deletedItems.length,
                migrationCount: report.migrations.length,
                items: manifest,
                deletedItems: report.deletedItems,
                migrations: report.migrations
              },
              null,
              2
            )
          }
        ]
      };
    }

    if (
      report.items.length === 0 &&
      report.deletedItems.length === 0 &&
      report.migrations.length === 0
    ) {
      return { content: [{ type: "text", text: `自 ${since_iso} 以来暂无文件、足迹、附件、迁移或删除变动。` }] };
    }

    const sections: string[] = [];
    for (const c of report.items) {
      const assetSummary =
        c.assets.length > 0
          ? ` · 附件=${c.assets
              .map((a) =>
                !a.exists
                  ? `${a.path}[缺失!]`
                  : !a.readable
                    ? `${a.path}[不可读!]`
                    : `${a.path}[sha256=${(a.sha256 || "").slice(0, 8)}]`
              )
              .join(", ")}`
          : "";
      const metaSuffix = `reason=${c.changeReason} · sha256=${c.sha256.slice(0, 12)} · bundle=${c.bundleSha256.slice(0, 12)}${assetSummary}`;
      if (c.kind === "daily") {
        const outline = c.outlineLines?.length ? c.outlineLines.join("\n") : "（无日常短待办行）";
        const fp = c.projectFootprints?.length
          ? `\n\n${formatProjectFootprintsBlock(c.projectFootprints)}`
          : "";
        const mig = formatMigratedOutBlock(c.migratedOut);
        const cutoffTag = c.dailyNoteUpdatedAt
          ? `（快照截止 ${c.dailyNoteUpdatedAt}${c.hasFootprintsAfterDailyNote ? " · 截止后仍有进展" : ""}）`
          : "";
        const note = c.dailyNote ? `\n\n[当日随记${cutoffTag}]\n${c.dailyNote}` : "";
        sections.push(
          `## [每日] ${c.id}（更新于 ${c.lastModified} · ${metaSuffix}）\n${outline}${fp}${mig}${note}`
        );
      } else {
        const archTag = c.archived ? "[已归档 archived=true]" : "[进行中 archived=false]";
        const datesHint =
          c.datedFootprintDates && c.datedFootprintDates.length > 0
            ? ` · 涉及日期=${c.datedFootprintDates.join(",")}`
            : "";
        const presentedBody = presentProject(c.content || "", {
          projectId: c.id,
          linkResolver: store.createBoardLinkResolver()
        }).trim();
        sections.push(
          `## [长任务] ${archTag} ${c.title || c.id} (${c.id}，更新于 ${c.lastModified} · ${metaSuffix}${datesHint})\n${presentedBody}`
        );
      }
    }

    if (report.deletedItems.length > 0) {
      const delLines = report.deletedItems.map(
        (d) =>
          `- [${d.kind}] ${d.title ? `${d.title} (${d.id})` : d.id} | 删除时间: ${d.ts}${
            d.reason ? ` | 原因: ${d.reason}` : ""
          }`
      );
      sections.push(`## [已删除文件记录] (${report.deletedItems.length})\n${delLines.join("\n")}`);
    }

    if (report.migrations.length > 0) {
      const migLines = report.migrations.map((m) => {
        const src =
          m.sourceKind === "project"
            ? `长任务「${m.sourceTitle || m.sourceId}」(${m.sourceId})`
            : `日期 ${m.sourceId}`;
        const dst =
          m.targetKind === "project"
            ? `长任务「${m.targetTitle || m.targetId}」(${m.targetId})`
            : `日期 ${m.targetId}`;
        return `- [${m.ts}] ${src} → ${dst} (${m.action}，共 ${m.items.length} 条): ${m.items
          .map((it) => `${it.text} [id:${it.id}]`)
          .join("；")}`;
      });
      sections.push(`## [任务迁移事件] (${report.migrations.length})\n${migLines.join("\n")}`);
    }

    return {
      content: [
        {
          type: "text",
          text: `自 ${since_iso} 起共 ${report.items.length} 处文件/附件更新、${report.deletedItems.length} 处删除、${report.migrations.length} 次任务迁移：\n\n${sections.join("\n\n---\n\n")}`
        }
      ]
    };
  }
);

server.tool(
  "verify_assets",
  "Standalone attachment verification: inspect all local attachments (images, CSV/PDF/files, filenames with spaces, archived project attachments) for existence, readability, byte size, binary sha256, and referencing notes.",
  {
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Optional YYYY-MM-DD date to verify only that day's attachments"),
    project_id_or_title: z
      .string()
      .min(1)
      .optional()
      .describe("Optional project ID or title keyword to verify only that project's attachments"),
    include_archived: z
      .boolean()
      .optional()
      .describe("Include archived projects when scanning all notes (default true)")
  },
  async ({ date, project_id_or_title, include_archived }) => {
    const result = store.verifyAssets({
      date,
      projectIdOrTitle: project_id_or_title,
      includeArchived: include_archived ?? true
    });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }]
    };
  }
);

server.tool(
  "search_notes",
  "Full-text keyword search across all FlowNote daily notes, daily journals, and archived weeks.",
  {
    query: z.string().min(1).describe("Keyword to search"),
    limit: z.number().int().min(1).max(100).optional().describe("Max hits to return (default 30)")
  },
  async ({ query, limit }) => {
    const hits = store.searchNotes(query, limit ?? 30);
    if (hits.length === 0) {
      return { content: [{ type: "text", text: `未找到包含 "${query}" 的便签记录。` }] };
    }
    const text = hits.map(h => `[${h.date} L${h.lineNumber}] ${h.text}`).join("\n");
    return { content: [{ type: "text", text: `共命中 ${hits.length} 条：\n${text}` }] };
  }
);

server.tool(
  "list_note_dates",
  "List all dates that have recorded FlowNote entries or daily notes, optionally filtered by YYYY-MM month prefix.",
  {
    month: z.string().regex(/^\d{4}-\d{2}$/).optional().describe("Optional month filter like 2026-11")
  },
  async ({ month }) => {
    const list = store.listNoteDates(month);
    if (list.length === 0) {
      return { content: [{ type: "text", text: "暂无已记录的日期。" }] };
    }
    const text = list.map(i => `${i.date} (${i.lineCount} 行${i.hasDailyNote ? " · 含随记" : ""})`).join("\n");
    return { content: [{ type: "text", text }] };
  }
);

if (!readOnly) {
  server.tool(
    "append_note",
    "Append a new bullet note or checkbox todo to a specific date (atomically saved; desktop sticky note hot-reloads immediately).",
    {
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Target date YYYY-MM-DD"),
      content: z.string().min(1).describe("Note text to append"),
      as_todo: z.boolean().optional().describe("If true, format as markdown checkbox '- [ ] ...'")
    },
    async ({ date, content, as_todo }) => {
      const updated = store.appendNote(date, content, as_todo ?? false);
      return {
        content: [{
          type: "text",
          text: `已追加到 ${date}：\n\n${formatDailyText(updated.date, updated.weekday, updated.lines, updated.migratedOut)}`
        }]
      };
    }
  );

  server.tool(
    "append_daily_note",
    "Append free-form Markdown (synthesis, insights, tables, callouts, formulas) to a date's '## 当日随记' section without modifying its Time Flow todo outline.",
    {
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Target date YYYY-MM-DD"),
      markdown: z.string().min(1).describe("Markdown content to append to the daily note")
    },
    async ({ date, markdown }) => {
      const res = store.appendDailyNote(date, markdown);
      return {
        content: [{ type: "text", text: `已追加到 ${res.date} 当日随记：\n\n${res.appended}` }]
      };
    }
  );

  server.tool(
    "toggle_todo",
    "Update a daily todo line's tri-state status (todo [ ] / doing [-] / done [x]) by line number or keyword (skips attached memo lines).",
    {
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Target date YYYY-MM-DD"),
      line_number: z.number().int().min(1).optional().describe("1-based line number from get_note_by_date / get_week_notes"),
      keyword: z.string().optional().describe("Keyword substring to locate the line if line_number is omitted"),
      done: z.boolean().optional().describe("Set true to check [x], false to uncheck [ ]; omit to toggle"),
      status: z.enum(["todo", "doing", "done"]).optional().describe("Explicit tri-state status (overrides `done` if provided)")
    },
    async ({ date, line_number, keyword, done, status }) => {
      const res = store.toggleTodo(date, { lineNumber: line_number, keyword, done, status });
      return {
        content: [{
          type: "text",
          text: `已更新 ${date} 第 ${res.updatedLine} 行：\n${res.lineText}`
        }]
      };
    }
  );

  server.tool(
    "append_subtask",
    "Append an indented subtask under any parent todo/note on a specific date (2 spaces per level, up to 10 levels deep; desktop sticky note hot-reloads immediately).",
    {
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Target date YYYY-MM-DD"),
      parent_line_number: z.number().int().min(1).optional().describe("1-based line number of the parent item (any level 1..9)"),
      parent_keyword: z.string().optional().describe("Keyword substring to locate the parent item if parent_line_number is omitted"),
      content: z.string().min(1).describe("Subtask text to insert under the parent"),
      as_todo: z.boolean().optional().describe("Format as '- [ ] ...' checkbox (default true)")
    },
    async ({ date, parent_line_number, parent_keyword, content, as_todo }) => {
      const res = store.appendSubtask(date, {
        parentLineNumber: parent_line_number,
        parentKeyword: parent_keyword,
        content,
        asTodo: as_todo ?? true
      });
      return {
        content: [{
          type: "text",
          text: `已在 ${date} 第 ${res.insertedLine} 行插入子待办：\n${res.lineText}\n\n${formatDailyText(res.note.date, res.note.weekday, res.note.lines, res.note.migratedOut)}`
        }]
      };
    }
  );

  server.tool(
    "update_note_line",
    "Replace a specific 1-based line in a daily note (e.g. append execution results or edit text).",
    {
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Target date YYYY-MM-DD"),
      line_number: z.number().int().min(1).describe("1-based line number"),
      new_content: z.string().min(1).describe("Replacement line content"),
      expected_line: z.string().describe("Exact old line from a fresh get_note_by_date; stale line replacement is refused.")
    },
    async ({ date, line_number, new_content, expected_line }) => {
      const updated = store.updateNoteLine(date, line_number, new_content,expected_line);
      return {
        content: [{
          type: "text",
          text: `已更新 ${date} 第 ${line_number} 行：\n\n${formatDailyText(updated.date, updated.weekday, updated.lines, updated.migratedOut)}`
        }]
      };
    }
  );

  server.tool(
    "add_project_item",
    "Add a root or nested hierarchical outline item (up to 10 levels deep) inside a FlowNote Long-Term Task page, with optional initial status and item-level memo ('随记'). Atomically saved; desktop app hot-reloads immediately.",
    {
      project_id_or_title: z.string().min(1).describe("Project ID or title keyword (e.g. 'rebuild')"),
      content: z.string().min(1).describe("Text of the new outline item"),
      parent_id: z.string().optional().describe("Preferred: stable <!-- id:l_xxx --> of the parent item from get_project"),
      parent_keyword: z.string().optional().describe("Keyword substring to locate the parent item if parent_id is omitted"),
      item_type: z.enum(["todo", "numbered", "bullet", "plain"]).optional().describe("Item format (default 'todo')"),
      status: z.enum(["todo", "doing", "done"]).optional().describe("Initial tri-state status when item_type is 'todo' (default 'todo')"),
      memo: z.string().optional().describe("Optional Markdown memo ('随记') attached beneath the new item")
    },
    async ({ project_id_or_title, content, parent_id, parent_keyword, item_type, status, memo }) => {
      const res = store.addProjectItem(project_id_or_title, {
        content,
        parentId: parent_id,
        parentKeyword: parent_keyword,
        itemType: item_type,
        status,
        memo
      });
      return {
        content: [{
          type: "text",
          text: `已在长任务「${res.projectTitle}」(${res.id}) 第 ${res.indent + 1} 级插入条目 [${res.lineId}]：\n${res.lineText}`
        }]
      };
    }
  );

  server.tool(
    "update_project_item",
    "Edit the text and/or tri-state status (todo / doing / done) of an existing hierarchical outline item in a FlowNote Long-Term Task page while preserving its indentation, stable ID, children, and attached memo.",
    {
      project_id_or_title: z.string().min(1).describe("Project ID or title keyword"),
      line_id: z.string().optional().describe("Preferred: stable <!-- id:l_xxx --> of the target item from get_project"),
      keyword: z.string().optional().describe("Keyword substring to locate the item if line_id is omitted"),
      parent_keyword: z.string().optional().describe("Optional parent branch keyword to disambiguate duplicate item names across branches"),
      new_text: z.string().min(1).optional().describe("Updated item text"),
      expected_text: z.string().optional().describe("Current item text WITHOUT outline marker or hidden metadata, required for new_text"),
      expected_status: z.enum(["todo","doing","done"]).optional().describe("Current tri-state, required when changing status"),
      status: z.enum(["todo", "doing", "done"]).optional().describe("Updated tri-state status (todo [ ] / doing [-] / done [x])")
    },
    async ({ project_id_or_title, line_id, keyword, parent_keyword, new_text, status,expected_text,expected_status }) => {
      if(new_text!==undefined&&expected_text===undefined)throw new Error("Read the latest item and supply expected_text before replacing it.");
      if(status!==undefined&&expected_status===undefined)throw new Error("Read the latest item and supply expected_status before changing state.");
      const res = store.updateProjectItem(project_id_or_title, {
        lineId: line_id,
        keyword,
        parentKeyword: parent_keyword,
        newText: new_text,
        expectedText:expected_text,
        expectedStatus:expected_status,
        status
      });
      return {
        content: [{
          type: "text",
          text: `已更新长任务「${res.projectTitle}」(${res.id}) 条目 [${res.lineId}]：\n${res.lineText}`
        }]
      };
    }
  );

  server.tool(
    "set_project_item_memo",
    "Attach, append to, or replace the Markdown memo ('随记') of an existing outline item in a FlowNote Long-Term Task page (automatically maintains hidden created/updated timestamps).",
    {
      project_id_or_title: z.string().min(1).describe("Project ID or title keyword"),
      line_id: z.string().optional().describe("Preferred: stable <!-- id:l_xxx --> of the target item"),
      keyword: z.string().optional().describe("Keyword substring to locate the item if line_id is omitted"),
      parent_keyword: z.string().optional().describe("Optional parent branch keyword to disambiguate duplicate item names"),
      memo: z.string().describe("Markdown memo text (pass empty string with mode='replace' to clear)"),
      expected_memo:z.string().optional().describe("Current complete memo required for mode=replace, empty string if no memo"),
      mode: z.enum(["append", "replace"]).optional().describe("'append' (default) preserves existing memo; 'replace' overwrites it")
    },
    async ({ project_id_or_title, line_id, keyword, parent_keyword, memo, mode,expected_memo }) => {
      if(mode==="replace"&&expected_memo===undefined)throw new Error("Supply expected_memo from a fresh read before replacing memo.");
      const res = store.setProjectItemMemo(project_id_or_title, {
        lineId: line_id,
        keyword,
        parentKeyword: parent_keyword,
        memo,
        expectedMemo:expected_memo,
        mode
      });
      return {
        content: [{
          type: "text",
          text: `已更新长任务「${res.projectTitle}」(${res.id}) 条目 [${res.lineId || "matched"}] 的随记：\n${res.memo || "（已清空）"}`
        }]
      };
    }
  );

  server.tool(
    "set_daily_item_memo",
    "Attach, append to, or replace the Markdown item-level memo ('随记') of an existing outline item in a FlowNote Time Flow daily note (YYYY-MM-DD).",
    {
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Target date in YYYY-MM-DD format"),
      line_id: z.string().optional().describe("Preferred: stable <!-- id:l_xxx --> of the target daily item"),
      line_number: z.number().int().min(1).optional().describe("1-based non-memo outline line number in that day's note"),
      keyword: z.string().optional().describe("Keyword substring to locate the item if line_id/line_number are omitted"),
      memo: z.string().describe("Markdown memo text (pass empty string with mode='replace' to clear)"),
      expected_memo:z.string().optional().describe("Current complete memo required for mode=replace, empty string if no memo"),
      mode: z.enum(["append", "replace"]).optional().describe("'append' (default) preserves existing memo; 'replace' overwrites it")
    },
    async ({ date, line_id, line_number, keyword, memo, mode,expected_memo }) => {
      if(mode==="replace"&&expected_memo===undefined)throw new Error("Supply expected_memo from a fresh read before replacing memo.");
      const res = store.setDailyItemMemo(date, {
        lineId: line_id,
        lineNumber: line_number,
        keyword,
        memo,
        expectedMemo:expected_memo,
        mode
      });
      return {
        content: [{
          type: "text",
          text: `已更新 ${res.date} 第 ${res.lineIndex} 行 [${res.lineId || "matched"}] 的行级随记：\n${res.memo || "（已清空）"}`
        }]
      };
    }
  );

  server.tool(
    "delete_project_item",
    "Safely delete an outline item (and its attached memo) from a FlowNote Long-Term Task page. Refuses to delete items with nested children unless include_children=true.",
    {
      project_id_or_title: z.string().min(1).describe("Project ID or title keyword"),
      line_id: z.string().optional().describe("Preferred: stable <!-- id:l_xxx --> of the target item"),
      keyword: z.string().optional().describe("Keyword substring to locate the item if line_id is omitted"),
      parent_keyword: z.string().optional().describe("Optional parent branch keyword to disambiguate duplicate item names"),
      include_children: z.boolean().optional().describe("Set true to delete nested child items along with the target (default false)")
    },
    async ({ project_id_or_title, line_id, keyword, parent_keyword, include_children }) => {
      const res = store.deleteProjectItem(project_id_or_title, {
        lineId: line_id,
        keyword,
        parentKeyword: parent_keyword,
        includeChildren: include_children
      });
      return {
        content: [{
          type: "text",
          text: `已从长任务「${res.projectTitle}」(${res.id}) 删除 ${res.removedCount} 项（含「${res.removedText}」）。`
        }]
      };
    }
  );

  server.tool(
    "append_project_log",
    "Append a timestamped progress journal entry to a FlowNote Long-Term Task page.",
    {
      project_id_or_title: z.string().min(1).describe("Project ID or title keyword (e.g. 'rebuild')"),
      log_text: z.string().min(1).describe("Progress note to record")
    },
    async ({ project_id_or_title, log_text }) => {
      const res = store.appendProjectLog(project_id_or_title, log_text);
      return {
        content: [{ type: "text", text: `已写入长任务 (${res.id}) 进展手记：\n${res.entry}` }]
      };
    }
  );

  server.tool(
    "append_project_note",
    "Append Markdown notes (formulas, code snippets, tables, analysis) to the '## 任务笔记' section of a Long-Term Task page.",
    {
      project_id_or_title: z.string().min(1).describe("Project ID or title keyword"),
      markdown: z.string().min(1).describe("Markdown content to append to the project's notes")
    },
    async ({ project_id_or_title, markdown }) => {
      const res = store.appendProjectNote(project_id_or_title, markdown);
      return {
        content: [{ type: "text", text: `已追加到长任务 (${res.id}) 任务笔记：\n${res.appended}` }]
      };
    }
  );

  server.tool(
    "create_topic",
    "Create a new FlowNote Topic (课题, kind=topic) container to organize related Long-Term Tasks with an accent color stripe and overview notes.",
    {
      title: z.string().min(1).describe("Topic title"),
      color: z
        .string()
        .optional()
        .describe(
          "Optional hex '#rrggbb' or palette name (jade, indigo, amber, plum, cinnabar, teal, cobalt, tangerine, berry, sprout, linen, mica)"
        ),
      notes: z.string().optional().describe("Optional initial Markdown notes under '## 任务笔记'"),
      id: z.string().optional().describe("Optional custom slug ID [a-zA-Z0-9_-]{2,64}")
    },
    async ({ title, color, notes, id }) => {
      const res = store.createTopic({ title, color, notes, id });
      return {
        content: [
          {
            type: "text",
            text: `已创建课题「${res.title}」(${res.id})，标记色 ${res.color}。`
          }
        ]
      };
    }
  );

  server.tool(
    "create_project",
    "Create a new FlowNote Long-Term Task (长任务) page, optionally assigned to a Topic with initial outline items and Markdown notes.",
    {
      title: z.string().min(1).describe("Long-Term Task title"),
      topic_id_or_title: z.string().optional().describe("Optional parent Topic ID or title keyword"),
      items: z
        .array(
          z.union([
            z.string(),
            z.object({
              text: z.string().min(1),
              status: z.enum(["todo", "doing", "done"]).optional(),
              indent: z.number().int().min(0).max(9).optional()
            })
          ])
        )
        .optional()
        .describe("Optional initial outline items"),
      notes: z.string().optional().describe("Optional initial Markdown notes under '## 任务笔记'"),
      color: z.string().optional().describe("Optional hex '#rrggbb' or palette name"),
      root_line_mode: z.enum(["todo", "numbered"]).optional().describe("Default Level-1 outline style"),
      id: z.string().optional().describe("Optional custom slug ID [a-zA-Z0-9_-]{2,64}")
    },
    async ({ title, topic_id_or_title, items, notes, color, root_line_mode, id }) => {
      const res = store.createProject({
        title,
        topicIdOrTitle: topic_id_or_title,
        items,
        notes,
        color,
        rootLineMode: root_line_mode,
        id
      });
      return {
        content: [
          {
            type: "text",
            text: `已创建长任务「${res.title}」(${res.id})${res.topicId ? `，归属课题 ${res.topicId}` : ""}，初始大纲 ${res.itemCount} 项。`
          }
        ]
      };
    }
  );

  server.tool(
    "archive_project",
    "Archive or unarchive a FlowNote Topic or Long-Term Task page (updates archived=true/false in project-meta).",
    {
      project_id_or_title: z.string().min(1).describe("Project or Topic ID or title keyword"),
      archived: z.boolean().optional().describe("true to archive (default), false to unarchive")
    },
    async ({ project_id_or_title, archived }) => {
      const res = store.archiveProject(project_id_or_title, archived ?? true);
      return {
        content: [
          {
            type: "text",
            text: `已${res.archived ? "归档" : "取消归档"}「${res.title}」(${res.id})。`
          }
        ]
      };
    }
  );

  server.tool(
    "delete_project",
    "Soft-delete a FlowNote Topic or Long-Term Task into the 30-day .flownote/trash/ (preserving Markdown, footprints snapshot, and image assets; detaching child tasks if deleting a Topic).",
    {
      project_id_or_title: z.string().min(1).describe("Project or Topic ID or title keyword")
    },
    async ({ project_id_or_title }) => {
      const res = store.deleteProject(project_id_or_title);
      return {
        content: [
          {
            type: "text",
            text: `已将${res.kind === "topic" ? "课题" : "长任务"}「${res.title}」(${res.id}) 移入 30 天回收站（trashKey: ${res.trashKey}）${
              res.detachedChildIds.length > 0
                ? `，并已解绑 ${res.detachedChildIds.length} 条子长任务（未删除子任务）`
                : ""
            }。`
          }
        ]
      };
    }
  );

  server.tool(
    "move_task_to_topic",
    "Move an existing Long-Term Task into a Topic, or detach it to standalone by passing null or empty string.",
    {
      project_id_or_title: z.string().min(1).describe("Long-Term Task ID or title keyword"),
      topic_id_or_title: z
        .string()
        .nullable()
        .describe("Target Topic ID or title keyword, or null/empty to detach from its current Topic")
    },
    async ({ project_id_or_title, topic_id_or_title }) => {
      const res = store.moveTaskToTopic(project_id_or_title, topic_id_or_title);
      return {
        content: [
          {
            type: "text",
            text: res.topicId
              ? `已将长任务「${res.title}」(${res.id}) 移入课题「${res.topicTitle}」(${res.topicId})。`
              : `已将长任务「${res.title}」(${res.id}) 从课题中移出为独立长任务。`
          }
        ]
      };
    }
  );

  server.tool(
    "manage_topic_queues",
    "Inspect or modify a Topic's parallel swimlane classification board (add/rename/delete custom queues, pin/move tasks across queues, reset auto-categorization, or adjust lane height & horizontal mode).",
    {
      topic_id_or_title: z.string().min(1).describe("Target Topic ID or title keyword"),
      action: z
        .enum([
          "inspect",
          "add_queue",
          "rename_queue",
          "delete_queue",
          "move_task",
          "reset_auto",
          "set_layout"
        ])
        .describe("Queue board operation to perform"),
      queue_id_or_name: z
        .string()
        .optional()
        .describe("Target queue ID or name (for rename_queue, delete_queue, move_task)"),
      name: z.string().optional().describe("New queue name (for add_queue, rename_queue)"),
      color: z.string().optional().describe("Optional hex '#rrggbb' or palette name"),
      task_id_or_title: z
        .string()
        .optional()
        .describe("Child task ID or title (for move_task, or single-task reset_auto)"),
      before_task_id_or_title: z
        .string()
        .optional()
        .describe("Optional sibling task ID/title to insert before inside target queue"),
      lane_height: z.number().int().min(120).max(520).optional().describe("Swimlane height in px (120-520)"),
      horizontal_mode: z.enum(["fit", "scroll"]).optional().describe("Board horizontal layout mode")
    },
    async ({
      topic_id_or_title,
      action,
      queue_id_or_name,
      name,
      color,
      task_id_or_title,
      before_task_id_or_title,
      lane_height,
      horizontal_mode
    }) => {
      const res = store.manageTopicQueues(topic_id_or_title, {
        action,
        queueIdOrName: queue_id_or_name,
        name,
        color,
        taskIdOrTitle: task_id_or_title,
        beforeTaskIdOrTitle: before_task_id_or_title,
        laneHeight: lane_height,
        horizontalMode: horizontal_mode
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(res, null, 2)
          }
        ]
      };
    }
  );

  server.tool(
    "record_task_run",
    "Record a structured computation/job run attempt (with idempotent retry support, failure/artifact receipts, and continuedFromAttemptId lineage) under a project outline task without overwriting prior job IDs.",
    {
      project_id_or_title: z.string().min(1).describe("Project ID or title substring"),
      line_id: z.string().optional().describe("Stable outline line ID (preferred)"),
      keyword: z.string().optional().describe("Outline item keyword if line_id is omitted"),
      parent_keyword: z.string().optional().describe("Optional parent heading to disambiguate keyword"),
      source: z.enum(["mcp_receipt","manual_edit","ui_click"]).optional().describe("Use mcp_receipt only for independently verified scheduler evidence, not checkbox changes."),
      job_id: z.string().optional().describe("External scheduler job ID (e.g. '107038')"),
      scheduler: z.string().optional().describe("Scheduler type (e.g. 'slurm', 'pbs')"),
      cluster: z.string().optional().describe("Cluster or account scope (e.g. 'swluo', 'Guo')"),
      array_index: z.string().optional().describe("Optional job array task index (e.g. '1', '0-7') so distinct array tasks never merge"),
      new_submission: z.boolean().optional().describe("Set true to force a brand-new submission record even if the numeric job_id matches an older run"),
      started_at: z.string().optional().describe("Start timestamp 'YYYY-MM-DD HH:mm'"),
      ended_at: z.string().optional().describe("End timestamp 'YYYY-MM-DD HH:mm'"),
      occurred_date: z.string().optional().describe("Calendar date YYYY-MM-DD this run event belongs to"),
      status: z.enum(["not_started", "queued", "running", "succeeded", "failed", "canceled", "unknown"]).optional(),
      artifact_status: z.enum(["complete", "partial", "missing", "unknown"]).optional(),
      summary: z.string().optional().describe("Concise outcome / artifact summary"),
      failure_reason: z.string().optional().describe("Failure cause when status is failed"),
      receipt: z.string().optional().describe("Receipt path or attachment reference"),
      continued_from_attempt_id: z.string().optional().describe("Prior attemptId this run retries/continues from"),
      source_text: z.string().optional().describe("Original wording for traceability"),
      idempotency_key: z.string().optional().describe("Deduplication key so retrying the same submission never creates duplicates"),
      update_line_text: z.string().optional().describe("Optionally update current outline display text while preserving prior date snapshots"),
      previous_run_update: z
        .object({
          attempt_id: z.string().optional(),
          status: z.enum(["not_started", "queued", "running", "succeeded", "failed", "canceled", "unknown"]).optional(),
          artifact_status: z.enum(["complete", "partial", "missing", "unknown"]).optional(),
          ended_at: z.string().optional(),
          failure_reason: z.string().optional(),
          summary: z.string().optional(),
          receipt: z.string().optional()
        })
        .optional()
        .describe("Optionally finalize the prior run attempt atomically (e.g. mark 106713 failed/partial while queuing 107038)")
    },
    async (args) => {
      const res = store.recordTaskRun(args.project_id_or_title, {
        lineId: args.line_id,
        keyword: args.keyword,
        parentKeyword: args.parent_keyword,
        jobId: args.job_id,
        scheduler: args.scheduler,
        cluster: args.cluster,
        arrayIndex: args.array_index,
        newSubmission: args.new_submission,
        source: args.source,
        startedAt: args.started_at,
        endedAt: args.ended_at,
        occurredDate: args.occurred_date,
        status: args.status,
        artifactStatus: args.artifact_status,
        summary: args.summary,
        failureReason: args.failure_reason,
        receipt: args.receipt,
        continuedFromAttemptId: args.continued_from_attempt_id,
        sourceText: args.source_text,
        idempotencyKey: args.idempotency_key,
        updateLineText: args.update_line_text,
        previousRunUpdate: args.previous_run_update
          ? {
              attemptId: args.previous_run_update.attempt_id,
              status: args.previous_run_update.status,
              artifactStatus: args.previous_run_update.artifact_status,
              endedAt: args.previous_run_update.ended_at,
              failureReason: args.previous_run_update.failure_reason,
              summary: args.previous_run_update.summary,
              receipt: args.previous_run_update.receipt
            }
          : undefined
      });
      return {
        content: [{ type: "text", text: JSON.stringify(res, null, 2) }]
      };
    }
  );
}

server.tool(
  "get_task_runs",
  "Use summary.jobSummary for registered, receipt-confirmed and verified counts. Moved source rows marked referenceOnly are historical pointers, not additional submissions. taskStatus tracks the outline, jobStatus tracks the numbered attempt; hasIndependentReceipt distinguishes independent job evidence. Unnumbered events are retained as history. Check reviewHint before attributing a run to a task.",
  {
    project_id_or_title: z.string().min(1).describe("Project ID or title substring")
  },
  async ({ project_id_or_title }) => {
    const res = store.getProjectTaskRuns(project_id_or_title);
    return {
      content: [{ type: "text", text: JSON.stringify(res, null, 2) }]
    };
  }
);

server.tool(
  "list_projects",
  "List all FlowNote Topics (课题) and Long-Term Task pages with tri-state progress counts (todo / doing / done), parent topic attribution, and explicit archived status.",
  {
    include_archived: z.boolean().optional().describe("Include completed/archived projects")
  },
  async ({ include_archived }) => {
    const list = store.listProjects(include_archived ?? false);
    if (list.length === 0) {
      return { content: [{ type: "text", text: "暂无课题或独立长任务页面。" }] };
    }
    const text = list
      .map(
        (p) =>
          `- [${p.id}]${p.kind === "topic" ? " [课题]" : ""}${p.archived ? " [已归档]" : ""} ${p.title}${
            p.topicId ? `（所属课题: ${p.topicId}）` : ""
          }（立项 ${p.createdAt}）| 已完成 ${p.doneCount}/${p.totalTodos} · 进行中 ${p.doingCount} · 进展日志 ${p.logCount} 条 · ${
            p.hasNotes ? `项目笔记 ${p.notesChars}字` : "项目笔记 空"
          }`
      )
      .join("\n");
    return { content: [{ type: "text", text }] };
  }
);

server.tool(
  "get_project",
  "Read the full Markdown outline (including [-] running & [x] done items), progress journal, and structured task run history of a Long-Term Task page.",
  {
    project_id_or_title: z.string().min(1).describe("Project ID or title substring (e.g. 'rebuild')")
  },
  async ({ project_id_or_title }) => {
    const proj = store.getProject(project_id_or_title);
    const presented = store.presentProjectContent(proj.id, proj.content);
    const runsInfo = store.getProjectTaskRuns(proj.id);
    const linesWithRuns = runsInfo.lines.filter(
      (r) => r.submissionCount > 0 || r.statusConflict || r.deduplicatedRuns.length > 0
    );
    if (linesWithRuns.length === 0) {
      return { content: [{ type: "text", text: presented }] };
    }
    const runsBlock = [
      "",
      "<!-- flownote:task-runs-summary -->",
      "## 作业运行历史（结构化回执）",
      `登记 ${runsInfo.summary.totalSubmissions} · 成功回执 ${runsInfo.summary.succeededJobCount} · 产物验收 ${runsInfo.summary.jobSummary.verified} · 待核 ${runsInfo.summary.needsReviewCount}`,
      ...linesWithRuns.flatMap((rec) => rec.referenceOnly ? [
        "  - 历史迁移引用 "+rec.lineId+" → "+rec.currentOwnerProjectId+"（不重复计为本项目作业）"
      ] : [
        ...(rec.jobStatus ? ["- 大纲状态="+(rec.taskStatus||"未完成")+" · 作业最后登记="+rec.jobStatus+" · "+(rec.hasIndependentReceipt?"有独立回执":"无独立回执")] : []),
        ...(rec.reviewHint ? [`- 待核 ${rec.lineId} · ${stripReviewPrefix(rec.reviewHint)}`] : []),
        `- 行 \`${rec.lineId}\`（当前运行: \`${rec.currentAttemptId || "无"}\`，共 ${rec.attempts.length} 次）：`,
        ...rec.attempts.map(
          (a) =>
            `  - [${a.attemptId}] 日期=${a.occurredDate} · 作业=${a.jobId || "-"} · 状态=${a.status} · 产物=${a.artifactStatus}${
              a.failureReason ? ` · 失败原因=${a.failureReason}` : ""
            }${a.summary ? ` · 说明=${a.summary}` : ""}${
              a.continuedFromAttemptId ? ` · 接续自=${a.continuedFromAttemptId}` : ""
            }${a.receipt ? ` · 回执=${a.receipt}` : ""}`
        )
      ])
    ].join("\n");
    return {
      content: [{ type: "text", text: `${presented.trimEnd()}\n${runsBlock}\n` }]
    };
  }
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("[flownote-mcp] Fatal error:", err);
  process.exit(1);
});
