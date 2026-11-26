#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { FlowNoteStore, formatYMD } from "./store.js";

const store = new FlowNoteStore();
const readOnly = process.env.FLOWNOTE_READONLY === "true";

const MCP_VERSION = "2.1.3";

const server = new McpServer({
  name: "flownote-mcp",
  version: MCP_VERSION
});

server.tool(
  "get_server_info",
  "Report the Timeflow MCP version, loaded module path, Node launcher path, and active FLOWNOTE_DIR.",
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
      readOnly
    };
    return {
      content: [{ type: "text", text: JSON.stringify(info, null, 2) }]
    };
  }
);

function formatDailyText(date: string, weekday: string, lines: string[]): string {
  if (lines.length === 0) {
    return `## ${date} (${weekday})\n（无记录）`;
  }
  const numbered = lines.map((l, i) => `L${i + 1}: ${l}`).join("\n");
  return `## ${date} (${weekday})\n${numbered}`;
}

server.tool(
  "get_week_notes",
  "Read a full 7-day week of FlowNote sticky notes with line numbers (supports rolling 7 days or Monday-Sunday natural week).",
  {
    anchor_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Reference date YYYY-MM-DD (defaults to today)"),
    mode: z.enum(["rolling", "natural"]).optional().describe("'rolling' (anchor + 6 days) or 'natural' (Mon-Sun)"),
    week_offset: z.number().int().optional().describe("0 = current week, -1 = previous week, 1 = next week")
  },
  async ({ anchor_date, mode, week_offset }) => {
    const anchor = anchor_date ?? formatYMD(new Date());
    const notes = store.getWeekNotes(anchor, mode ?? "rolling", week_offset ?? 0);
    const body = notes.map(n => formatDailyText(n.date, n.weekday, n.lines)).join("\n\n");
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
  "Read all sticky note outline lines for a specific date (YYYY-MM-DD) with line numbers.",
  {
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Target date in YYYY-MM-DD format")
  },
  async ({ date }) => {
    const note = store.getNoteByDate(date);
    return {
      content: [{ type: "text", text: formatDailyText(note.date, note.weekday, note.lines) }]
    };
  }
);

server.tool(
  "get_day_full",
  "Read BOTH the Time Flow todo outline AND the free-form '## 当日随记' Markdown daily note for a specific date (YYYY-MM-DD), along with file lastModified timestamp.",
  {
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Target date in YYYY-MM-DD format")
  },
  async ({ date }) => {
    const full = store.getDayFull(date);
    const parts = [formatDailyText(full.date, full.weekday, full.lines)];
    if (full.dailyNote && full.dailyNote.trim()) {
      parts.push(`### 当日随记\n${full.dailyNote}`);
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
  "Return every Timeflow daily file (outline + daily note) and Long-Term Task file modified on or after a given ISO timestamp, with stable sha256 fingerprints and referenced asset paths. Pass summary_only=true to get a lightweight structured JSON manifest for deduplicated archiving and on-demand body fetching.",
  {
    since_iso: z.string().min(10).describe("ISO-8601 timestamp, e.g. '2026-11-25T00:00:00+08:00'"),
    summary_only: z
      .boolean()
      .optional()
      .describe("If true, return compact structured JSON manifest (id, kind, lastModified, sha256, counts, assetPaths) without full body text")
  },
  async ({ since_iso, summary_only }) => {
    const changes = store.getChangesSince(since_iso);
    if (summary_only) {
      const manifest = changes.map((c) => ({
        kind: c.kind,
        id: c.id,
        title: c.title,
        lastModified: c.lastModified,
        sha256: c.sha256,
        outlineCount: c.outlineCount,
        dailyNoteChars: c.dailyNoteChars,
        assetPaths: c.assetPaths
      }));
      return {
        content: [{ type: "text", text: JSON.stringify({ since: since_iso, count: manifest.length, items: manifest }, null, 2) }]
      };
    }
    if (changes.length === 0) {
      return { content: [{ type: "text", text: `自 ${since_iso} 以来暂无文件变动。` }] };
    }
    const blocks = changes.map((c) => {
      const metaSuffix = `sha256=${c.sha256.slice(0, 12)}${c.assetPaths.length > 0 ? ` · 附件=${c.assetPaths.join(", ")}` : ""}`;
      if (c.kind === "daily") {
        const outline = c.outlineLines?.length ? c.outlineLines.join("\n") : "（无待办行）";
        const note = c.dailyNote ? `\n\n[当日随记]\n${c.dailyNote}` : "";
        return `## [每日] ${c.id}（更新于 ${c.lastModified} · ${metaSuffix}）\n${outline}${note}`;
      }
      return `## [长任务] ${c.title || c.id} (${c.id}，更新于 ${c.lastModified} · ${metaSuffix})\n${(c.content || "").trim()}`;
    });
    return {
      content: [{ type: "text", text: `自 ${since_iso} 起共 ${changes.length} 处更新：\n\n${blocks.join("\n\n---\n\n")}` }]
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
          text: `已追加到 ${date}：\n\n${formatDailyText(updated.date, updated.weekday, updated.lines)}`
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
    "Check or uncheck a todo line on a given date by line number or keyword.",
    {
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Target date YYYY-MM-DD"),
      line_number: z.number().int().min(1).optional().describe("1-based line number from get_note_by_date / get_week_notes"),
      keyword: z.string().optional().describe("Keyword substring to locate the line if line_number is omitted"),
      done: z.boolean().optional().describe("Set true to check [x], false to uncheck [ ]; omit to toggle")
    },
    async ({ date, line_number, keyword, done }) => {
      const res = store.toggleTodo(date, { lineNumber: line_number, keyword, done });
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
          text: `已在 ${date} 第 ${res.insertedLine} 行插入子待办：\n${res.lineText}\n\n${formatDailyText(res.note.date, res.note.weekday, res.note.lines)}`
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
      new_content: z.string().min(1).describe("Replacement line content")
    },
    async ({ date, line_number, new_content }) => {
      const updated = store.updateNoteLine(date, line_number, new_content);
      return {
        content: [{
          type: "text",
          text: `已更新 ${date} 第 ${line_number} 行：\n\n${formatDailyText(updated.date, updated.weekday, updated.lines)}`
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
}

server.tool(
  "list_projects",
  "List all dedicated FlowNote Long-Term Task pages with tri-state progress counts (todo / doing / done).",
  {
    include_archived: z.boolean().optional().describe("Include completed/archived projects")
  },
  async ({ include_archived }) => {
    const list = store.listProjects(include_archived ?? false);
    if (list.length === 0) {
      return { content: [{ type: "text", text: "暂无独立长任务页面。" }] };
    }
    const text = list
      .map(
        (p) =>
          `- [${p.id}] ${p.title}（立项 ${p.createdAt}）| 已完成 ${p.doneCount}/${p.totalTodos} · 运行中 ${p.doingCount} · 进展日志 ${p.logCount} 条 · ${
            p.hasNotes ? `项目笔记 ${p.notesChars}字` : "项目笔记 空"
          }`
      )
      .join("\n");
    return { content: [{ type: "text", text }] };
  }
);

server.tool(
  "get_project",
  "Read the full Markdown outline (including [-] running & [x] done items) and progress journal of a Long-Term Task page.",
  {
    project_id_or_title: z.string().min(1).describe("Project ID or title substring (e.g. 'rebuild')")
  },
  async ({ project_id_or_title }) => {
    const proj = store.getProject(project_id_or_title);
    return {
      content: [{ type: "text", text: proj.content }]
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
