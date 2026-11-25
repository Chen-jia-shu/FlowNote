import type { NoteLine, ProjectLogEntry, ProjectTask, TodoStatus } from "./types";
import {
  WEEKDAYS_SHORT,
  formatYMD,
  getTodayYMD,
  linesToMarkdown,
  markdownToLines,
  parseYMD,
  shortMD,
  stripHtml,
  uid
} from "./utils";

export function projectUid(): string {
  return "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);
}

/** Current local timestamp in "YYYY-MM-DD HH:mm" format */
export function nowProjectStamp(now: Date = new Date()): string {
  const ymd = formatYMD(now);
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `${ymd} ${hh}:${mm}`;
}

function splitStamp(raw?: string): { ymd: string; hhmm: string } | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace("T", " ");
  const m = cleaned.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}))?$/);
  if (!m) return null;
  return { ymd: m[1], hhmm: m[2] || "" };
}

function stampToMs(raw?: string): number | null {
  const p = splitStamp(raw);
  if (!p) return null;
  const dt = parseYMD(p.ymd);
  if (p.hhmm) {
    const [hh, mm] = p.hhmm.split(":").map(Number);
    dt.setHours(hh, mm, 0, 0);
  }
  return dt.getTime();
}

/** An edit counts as a later "update" only if it happens ≥ 10 minutes after the item was drafted */
export function isMeaningfulUpdate(createdAt: string | undefined, nowStamp: string): boolean {
  const c = stampToMs(createdAt);
  const n = stampToMs(nowStamp);
  if (c === null || n === null) return true;
  return n - c >= 10 * 60 * 1000;
}

function formatShortDatePart(ymd: string, nowYear: number): string {
  const yr = Number(ymd.slice(0, 4));
  const md = shortMD(ymd);
  return yr !== nowYear ? `${String(yr).slice(2)}.${md}` : md;
}

function formatFullReadableStamp(parts: { ymd: string; hhmm: string }): string {
  const wd = WEEKDAYS_SHORT[parseYMD(parts.ymd).getDay()];
  return `${parts.ymd.replace(/-/g, ".")} ${wd}${parts.hhmm ? ` ${parts.hhmm}` : ""}`;
}

/** Format project header start & last-updated summary */
export function formatProjectHeaderTimeline(proj: ProjectTask): {
  startLabel: string;
  updateLabel: string | null;
  tooltip: string;
} {
  const nowYear = new Date().getFullYear();
  const c = splitStamp(proj.createdAt);
  const u = splitStamp(proj.updatedAt);

  if (!c) {
    return {
      startLabel: `始于 ${proj.createdAt || getTodayYMD()}`,
      updateLabel: null,
      tooltip: `立项时间：${proj.createdAt}`
    };
  }

  const startDateStr =
    Number(c.ymd.slice(0, 4)) === nowYear ? shortMD(c.ymd) : c.ymd.replace(/-/g, ".");
  const startLabel = `始于 ${startDateStr}${c.hhmm ? ` ${c.hhmm}` : ""}`;

  const hasUpdate = Boolean(
    u && `${u.ymd} ${u.hhmm}`.trim() !== `${c.ymd} ${c.hhmm}`.trim()
  );
  let updateLabel: string | null = null;
  if (hasUpdate && u) {
    if (u.ymd === c.ymd && u.hhmm) {
      updateLabel = `更新 ${u.hhmm}`;
    } else {
      updateLabel = `更新 ${formatShortDatePart(u.ymd, nowYear)}${u.hhmm ? ` ${u.hhmm}` : ""}`;
    }
  }

  const tooltipLines = [`标题立项开始：${formatFullReadableStamp(c)}`];
  if (hasUpdate && u) {
    tooltipLines.push(`最近一次更新：${formatFullReadableStamp(u)}`);
  }
  return { startLabel, updateLabel, tooltip: tooltipLines.join("\n") };
}

/** Format per-item start & last-updated badge shown after every Long-Term Task item */
export function formatProjectItemTimeline(
  line: NoteLine,
  fallbackProjectCreated?: string
): { shortText: string; isUpdated: boolean; tooltip: string } | null {
  if (line.type === "image" || stripHtml(line.html) === "") return null;
  const nowYear = new Date().getFullYear();
  const c = splitStamp(line.createdAt || line.origin || fallbackProjectCreated);
  const u = splitStamp(line.updatedAt);
  if (!c) return null;

  const cShortDate = formatShortDatePart(c.ymd, nowYear);
  const hasDistinctUpdate = Boolean(
    u && `${u.ymd} ${u.hhmm}`.trim() !== `${c.ymd} ${c.hhmm}`.trim()
  );

  const tooltipLines = [`拟定开始：${formatFullReadableStamp(c)}`];
  if (hasDistinctUpdate && u) {
    tooltipLines.push(`最近更新：${formatFullReadableStamp(u)}`);
  }
  if (line.done && line.doneAt) {
    const d = splitStamp(line.doneAt);
    if (d) tooltipLines.push(`完成时间：${formatFullReadableStamp(d)}`);
  }

  // If the item is already marked done (so DoneStamp already displays completion time),
  // keep the item's start time concise ("始 MM.DD HH:mm" or "始 MM.DD") so there is zero duplicate clutter
  if (line.type === "todo" && line.done) {
    return {
      shortText: `始 ${cShortDate}${c.hhmm ? ` ${c.hhmm}` : ""}`,
      isUpdated: false,
      tooltip: tooltipLines.join("\n")
    };
  }

  if (hasDistinctUpdate && u) {
    const uShortDate = formatShortDatePart(u.ymd, nowYear);
    const shortText =
      u.ymd === c.ymd && u.hhmm
        ? `始 ${cShortDate}${c.hhmm ? ` ${c.hhmm}` : ""} · 更 ${u.hhmm}`
        : `始 ${cShortDate} · 更 ${uShortDate}${u.hhmm ? ` ${u.hhmm}` : ""}`;
    return {
      shortText,
      isUpdated: true,
      tooltip: tooltipLines.join("\n")
    };
  }

  return {
    shortText: `始 ${cShortDate}${c.hhmm ? ` ${c.hhmm}` : ""}`,
    isUpdated: false,
    tooltip: tooltipLines.join("\n")
  };
}

/**
 * Tri-state checkbox cycle:
 * - Click 1: todo [ ] -> doing [-] (运行中)
 * - Click 2: doing [-] -> done [x] (已完成 + timestamp)
 * - Click 3: done [x] -> todo [ ] (取消重来)
 */
export function cycleTodoLineState(
  line: NoteLine,
  nowStamp: string,
  trackLifecycle = false
): NoteLine {
  if (line.type !== "todo") return line;
  const lifecyclePatch = trackLifecycle
    ? {
        createdAt: line.createdAt || line.origin || nowStamp,
        updatedAt: nowStamp
      }
    : {};
  if (!line.done && !line.doing) {
    return { ...line, ...lifecyclePatch, doing: true, done: false, doneAt: undefined };
  }
  if (line.doing && !line.done) {
    return { ...line, ...lifecyclePatch, doing: false, done: true, doneAt: nowStamp };
  }
  return { ...line, ...lifecyclePatch, doing: false, done: false, doneAt: undefined };
}

export function computeProjectStats(lines: NoteLine[]): {
  totalTodos: number;
  doingCount: number;
  doneCount: number;
  percent: number;
} {
  let totalTodos = 0;
  let doingCount = 0;
  let doneCount = 0;
  for (const l of lines) {
    if (l.type === "todo" && stripHtml(l.html) !== "") {
      totalTodos += 1;
      if (l.done) doneCount += 1;
      else if (l.doing) doingCount += 1;
    }
  }
  const percent = totalTodos > 0 ? Math.round((doneCount / totalTodos) * 100) : 0;
  return { totalTodos, doingCount, doneCount, percent };
}

const PROJ_META_LINE_RE = /^<!--\s*project-meta:([^>]*)-->$/;
const LOG_SECTION_HEADER = "## 进展手记";
const NOTES_ANCHOR = "<!-- flownote:notes-start -->";
const NOTES_SECTION_HEADER = "## 任务笔记";

/** Serialize a ProjectTask into a clean, human & Codex readable Markdown file */
export function projectToMarkdown(proj: ProjectTask): string {
  const parts: string[] = [];
  parts.push(`# ${(proj.title || "未命名长任务").trim()}`);
  const createdToken = (proj.createdAt || nowProjectStamp()).trim().replace(/\s+/g, "T");
  const updatedToken =
    proj.updatedAt && proj.updatedAt !== proj.createdAt
      ? ` updated=${proj.updatedAt.trim().replace(/\s+/g, "T")}`
      : "";
  parts.push(
    `<!-- project-meta: created=${createdToken}${updatedToken} archived=${proj.archived ? "true" : "false"} -->`
  );
  parts.push("");
  parts.push("## 任务大纲");
  const outlineMd = linesToMarkdown(proj.lines);
  if (outlineMd) {
    parts.push(outlineMd);
  }
  if (proj.logs.length > 0) {
    parts.push("");
    parts.push(LOG_SECTION_HEADER);
    for (const log of proj.logs) {
      parts.push(`- \`${log.ts}\` ${log.text.replace(/\r?\n/g, " ").trim()}`);
    }
  }
  if (proj.notes && proj.notes.trim().length > 0) {
    parts.push("");
    parts.push(NOTES_ANCHOR);
    parts.push(NOTES_SECTION_HEADER);
    parts.push("");
    parts.push(proj.notes.replace(/\r\n/g, "\n").trimEnd());
  }
  return parts.join("\n") + "\n";
}

/** Parse a `projects/<id>.md` file back into a ProjectTask (strictly isolating notes from outline & logs) */
export function markdownToProject(id: string, md: string): ProjectTask {
  const raw = (md || "").replace(/\r\n/g, "\n");
  let title = "长任务清单";
  let createdAt = getTodayYMD();
  let updatedAt: string | undefined;
  let archived = false;

  const titleMatch = raw.match(/^#\s+(.+)$/m);
  if (titleMatch) {
    title = titleMatch[1].trim() || title;
  }
  const metaBlockMatch = raw.match(/<!--\s*project-meta:([^>]*)-->/);
  if (metaBlockMatch) {
    const body = metaBlockMatch[1];
    const cm = body.match(/created=(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?)/);
    const um = body.match(/updated=(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?)/);
    const am = body.match(/archived=(true|false)/);
    if (cm) createdAt = cm[1].replace("T", " ");
    if (um) updatedAt = um[1].replace("T", " ");
    if (am) archived = am[1] === "true";
  }

  // 1. Split off free-form Markdown notes FIRST so headings/todos inside notes never pollute outline or logs
  let beforeNotes = raw;
  let notes = "";
  const anchorIdx = raw.indexOf(NOTES_ANCHOR);
  if (anchorIdx >= 0) {
    beforeNotes = raw.slice(0, anchorIdx);
    let afterAnchor = raw.slice(anchorIdx + NOTES_ANCHOR.length).replace(/^\n+/, "");
    if (afterAnchor.startsWith(NOTES_SECTION_HEADER)) {
      afterAnchor = afterAnchor.slice(NOTES_SECTION_HEADER.length).replace(/^\n+/, "");
    }
    notes = afterAnchor.trimEnd();
  } else {
    const notesHdrIdx = raw.indexOf(`\n${NOTES_SECTION_HEADER}\n`);
    if (notesHdrIdx >= 0) {
      beforeNotes = raw.slice(0, notesHdrIdx);
      notes = raw.slice(notesHdrIdx + NOTES_SECTION_HEADER.length + 2).replace(/^\n+/, "").trimEnd();
    }
  }

  // 2. Split remaining top section into outline vs progress log
  const logIdx = beforeNotes.indexOf(`\n${LOG_SECTION_HEADER}`);
  const mainPart = logIdx >= 0 ? beforeNotes.slice(0, logIdx) : beforeNotes;
  const logPart = logIdx >= 0 ? beforeNotes.slice(logIdx + LOG_SECTION_HEADER.length + 1) : "";

  // Remove header / meta / section heading lines before parsing outline items
  const outlineBody = mainPart
    .split("\n")
    .filter((ln) => {
      const t = ln.trim();
      if (!t) return false;
      if (t.startsWith("# ") || t.startsWith("## ")) return false;
      if (PROJ_META_LINE_RE.test(t)) return false;
      return true;
    })
    .join("\n");

  const lines = markdownToLines(outlineBody);
  const logs: ProjectLogEntry[] = [];
  if (logPart.trim()) {
    for (const ln of logPart.split("\n")) {
      const m = ln.trim().match(/^-\s*`([^`]+)`\s*(.+)$/);
      if (m) {
        logs.push({ id: uid(), ts: m[1].trim(), text: m[2].trim() });
      }
    }
  }

  return { id, title, createdAt, updatedAt, archived, lines, logs, notes };
}

export interface AutoMatrixCell {
  lineId: string;
  status: TodoStatus;
  hint: string;
  fullText: string;
}

export interface AutoMatrixRow {
  rowId: string;
  rowLabel: string;
  fullRowTitle: string;
  cells: Record<string, AutoMatrixCell>;
}

export interface AutoMatrixData {
  columns: string[];
  rows: AutoMatrixRow[];
}

const METADATA_STEP_SKIP_RE = /^(目录|路径|path|dir|集群|备注|说明|链接|url)$/i;

/**
 * Automatically projects a 2-level outline (e.g. `结构0：...` -> `GW：99451`, `BSE01：...`, `BSE02：...`)
 * into an interactive status matrix table without requiring any manual schema setup!
 */
export function buildAutoMatrix(lines: NoteLine[]): AutoMatrixData | null {
  const columns: string[] = [];
  const colSet = new Set<string>();
  const rows: AutoMatrixRow[] = [];

  // Determine the shallowest indent level that acts as group headers
  const nonImage = lines.filter((l) => l.type !== "image" && stripHtml(l.html) !== "");
  if (nonImage.length < 2) return null;

  let currentRow: AutoMatrixRow | null = null;

  for (const line of nonImage) {
    const depth = line.indent ?? 0;
    const plain = stripHtml(line.html).trim();

    if (depth === 0) {
      const shortRow = plain.split(/[｜|（(]/)[0].trim();
      currentRow = {
        rowId: line.id,
        rowLabel: shortRow.length > 14 ? shortRow.slice(0, 14) + "…" : shortRow,
        fullRowTitle: plain,
        cells: {}
      };
      rows.push(currentRow);
      continue;
    }

    if (depth === 1 && currentRow) {
      // Extract step key before `：` or `:`
      const kv = plain.match(/^([^:：]{1,16})\s*[:：]\s*(.*)$/);
      const rawKey = kv ? kv[1].trim() : plain.length <= 12 ? plain : "";
      const val = kv ? kv[2].trim() : "";
      if (!rawKey || METADATA_STEP_SKIP_RE.test(rawKey)) {
        continue;
      }

      // Split combined step keys like "GW＋BSE01" or "GW+BSE01" so both columns populate!
      const stepKeys = rawKey
        .split(/[+＋/、]/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s.length <= 12);

      const inferredDoing =
        Boolean(line.doing) || /\b(ing|running)\b|运行中|\d{1,2}%/i.test(val);
      const status: TodoStatus = line.done ? "done" : inferredDoing ? "doing" : "todo";

      const pctMatch = val.match(/(\d{1,3}%)/);
      const numMatch = val.match(/\b(\d{4,9})\b/);
      const hint = pctMatch ? pctMatch[1] : numMatch ? numMatch[1] : val.slice(0, 8);

      for (const col of stepKeys) {
        if (!colSet.has(col) && columns.length < 8) {
          colSet.add(col);
          columns.push(col);
        }
        if (colSet.has(col)) {
          currentRow.cells[col] = {
            lineId: line.id,
            status,
            hint,
            fullText: plain
          };
        }
      }
    }
  }

  const validRows = rows.filter((r) => Object.keys(r.cells).length > 0);
  if (validRows.length === 0 || columns.length === 0) {
    return null;
  }
  return { columns, rows: validRows };
}
