import type { NoteLine, ProjectLogEntry, ProjectTask, TodoStatus } from "./types";
import { getTodayYMD, linesToMarkdown, markdownToLines, stripHtml, uid } from "./utils";

export function projectUid(): string {
  return "p_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);
}

/**
 * Tri-state checkbox cycle:
 * - Click 1: todo [ ] -> doing [-] (运行中)
 * - Click 2: doing [-] -> done [x] (已完成 + timestamp)
 * - Click 3: done [x] -> todo [ ] (取消重来)
 */
export function cycleTodoLineState(line: NoteLine, nowStamp: string): NoteLine {
  if (line.type !== "todo") return line;
  if (!line.done && !line.doing) {
    return { ...line, doing: true, done: false, doneAt: undefined };
  }
  if (line.doing && !line.done) {
    return { ...line, doing: false, done: true, doneAt: nowStamp };
  }
  return { ...line, doing: false, done: false, doneAt: undefined };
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

const PROJ_META_RE = /<!--\s*project-meta:\s*created=(\d{4}-\d{2}-\d{2})(?:\s+archived=(true|false))?\s*-->/;
const LOG_SECTION_HEADER = "## 进展手记";

/** Serialize a ProjectTask into a clean, human & Codex readable Markdown file */
export function projectToMarkdown(proj: ProjectTask): string {
  const parts: string[] = [];
  parts.push(`# ${(proj.title || "未命名长任务").trim()}`);
  parts.push(`<!-- project-meta: created=${proj.createdAt || getTodayYMD()} archived=${proj.archived ? "true" : "false"} -->`);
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
  return parts.join("\n") + "\n";
}

/** Parse a `projects/<id>.md` file back into a ProjectTask */
export function markdownToProject(id: string, md: string): ProjectTask {
  const raw = (md || "").replace(/\r\n/g, "\n");
  let title = "长任务清单";
  let createdAt = getTodayYMD();
  let archived = false;

  const titleMatch = raw.match(/^#\s+(.+)$/m);
  if (titleMatch) {
    title = titleMatch[1].trim() || title;
  }
  const metaMatch = raw.match(PROJ_META_RE);
  if (metaMatch) {
    createdAt = metaMatch[1];
    archived = metaMatch[2] === "true";
  }

  // Split into outline section vs progress log section
  const logIdx = raw.indexOf(`\n${LOG_SECTION_HEADER}`);
  const mainPart = logIdx >= 0 ? raw.slice(0, logIdx) : raw;
  const logPart = logIdx >= 0 ? raw.slice(logIdx + LOG_SECTION_HEADER.length + 1) : "";

  // Remove header / meta / section heading lines before parsing outline items
  const outlineBody = mainPart
    .split("\n")
    .filter((ln) => {
      const t = ln.trim();
      if (!t) return false;
      if (t.startsWith("# ") || t.startsWith("## ")) return false;
      if (PROJ_META_RE.test(t)) return false;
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

  return { id, title, createdAt, archived, lines, logs };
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
