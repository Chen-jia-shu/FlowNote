import { attachBase } from "./concurrentMerge";
import type {
  NoteLine,
  NumberStyle,
  ProjectLogEntry,
  ProjectRootLineMode,
  ProjectTask,
  TaskLineRunRecord,
  TaskRunAttempt,
  TodoStatus
} from "./types";
import { resolveLineTaskStatus } from "./taskStatusUtils";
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
    return {
      ...line,
      ...lifecyclePatch,
      doing: true,
      done: false,
      taskStatus: "running",
      doingAt: nowStamp,
      doneAt: undefined
    };
  }
  if (line.doing && !line.done) {
    return {
      ...line,
      ...lifecyclePatch,
      doing: false,
      done: true,
      taskStatus: "succeeded",
      doingAt: undefined,
      doneAt: nowStamp
    };
  }
  return {
    ...line,
    ...lifecyclePatch,
    doing: false,
    done: false,
    taskStatus: undefined,
    doingAt: undefined,
    doneAt: undefined
  };
}

export interface ProjectProgressStats {
  totalTodos: number;
  doingCount: number;
  doneCount: number;
  runningCount: number;
  queuedCount: number;
  failedCount: number;
  canceledCount: number;
  percent: number;
}

export function computeProjectStats(
  lines: NoteLine[],
  latestRunByLineId?: Map<string, TaskRunAttempt>
): ProjectProgressStats {
  let totalTodos = 0;
  let doneCount = 0;
  let runningCount = 0;
  let queuedCount = 0;
  let failedCount = 0;
  let canceledCount = 0;

  let hasAnyTodo = false;
  let hasTrackedNumbered = false;
  for (const l of lines) {
    if (l.type === "image" || stripHtml(l.html) === "") continue;
    if (l.type === "todo") {
      hasAnyTodo = true;
    } else if (l.type === "numbered") {
      const st = resolveLineTaskStatus(l, latestRunByLineId?.get(l.id));
      if (st !== "not_started") hasTrackedNumbered = true;
    }
  }

  for (const l of lines) {
    if (l.type === "image" || stripHtml(l.html) === "") continue;
    const latestRun = latestRunByLineId?.get(l.id);
    const status = resolveLineTaskStatus(l, latestRun);

    const shouldCount =
      l.type === "todo" ||
      (l.type === "numbered" && (status !== "not_started" || (!hasAnyTodo && hasTrackedNumbered)));
    if (!shouldCount) continue;

    if (status === "canceled") {
      canceledCount += 1;
      continue;
    }

    totalTodos += 1;
    if (status === "succeeded") doneCount += 1;
    else if (status === "running") runningCount += 1;
    else if (status === "queued") queuedCount += 1;
    else if (status === "failed") failedCount += 1;
  }

  const doingCount = runningCount + queuedCount + failedCount;
  const percent = totalTodos > 0 ? Math.round((doneCount / totalTodos) * 100) : 0;
  return {
    totalTodos,
    doingCount,
    doneCount,
    runningCount,
    queuedCount,
    failedCount,
    canceledCount,
    percent
  };
}

export const TOPIC_COLOR_PALETTE: Array<{ id: string; hex: string; label: string }> = [
  // Keep the original six first: saved topic stripes are literal hex values.
  { id: "jade", hex: "#3f8f63", label: "松石绿" },
  { id: "indigo", hex: "#4f78c4", label: "靛青蓝" },
  { id: "amber", hex: "#c98a2e", label: "琥珀金" },
  { id: "plum", hex: "#8d5bb8", label: "紫檀紫" },
  { id: "cinnabar", hex: "#c45a5a", label: "朱砂红" },
  { id: "teal", hex: "#2f9499", label: "孔雀青" },
  // Borrow hues from the built-in themes, adjusted for thin marks on light and dark surfaces.
  { id: "cobalt", hex: "#3865e5", label: "钴蓝" },
  { id: "tangerine", hex: "#df5708", label: "丹橘" },
  { id: "berry", hex: "#d81b60", label: "莓果红" },
  { id: "sprout", hex: "#75871e", label: "春芽绿" },
  { id: "linen", hex: "#8c6244", label: "亚麻棕" },
  { id: "mica", hex: "#6e7885", label: "云母灰" }
];

export function isTopicProject(proj?: ProjectTask | null): boolean {
  return Boolean(proj && proj.kind === "topic");
}

export function resolveTopicColor(topic?: ProjectTask | null, fallbackHex = "#3f8f63"): string {
  return (topic?.color && /^#[0-9a-fA-F]{6}$/.test(topic.color) ? topic.color : null) || fallbackHex;
}

function buildLatestRunMapForProject(
  projectId: string,
  taskRunsByLine?: Record<string, TaskLineRunRecord>
): Map<string, TaskRunAttempt> | undefined {
  if (!taskRunsByLine) return undefined;
  const map = new Map<string, TaskRunAttempt>();
  for (const rec of Object.values(taskRunsByLine)) {
    if (rec.projectId !== projectId || !rec.lineId || !rec.attempts?.length) continue;
    map.set(rec.lineId, rec.attempts[rec.attempts.length - 1]);
  }
  return map.size > 0 ? map : undefined;
}

export function computeTopicAggregateStats(
  topic: ProjectTask,
  childTasks: ProjectTask[],
  taskRunsByLine?: Record<string, TaskLineRunRecord>
): ProjectProgressStats & { taskCount: number } {
  const own = computeProjectStats(
    topic.lines,
    buildLatestRunMapForProject(topic.id, taskRunsByLine)
  );
  let totalTodos = own.totalTodos;
  let doingCount = own.doingCount;
  let doneCount = own.doneCount;
  let runningCount = own.runningCount;
  let queuedCount = own.queuedCount;
  let failedCount = own.failedCount;
  let canceledCount = own.canceledCount;
  for (const child of childTasks) {
    const cs = computeProjectStats(
      child.lines,
      buildLatestRunMapForProject(child.id, taskRunsByLine)
    );
    totalTodos += cs.totalTodos;
    doingCount += cs.doingCount;
    doneCount += cs.doneCount;
    runningCount += cs.runningCount;
    queuedCount += cs.queuedCount;
    failedCount += cs.failedCount;
    canceledCount += cs.canceledCount;
  }
  const percent = totalTodos > 0 ? Math.round((doneCount / totalTodos) * 100) : 0;
  return {
    totalTodos,
    doingCount,
    doneCount,
    runningCount,
    queuedCount,
    failedCount,
    canceledCount,
    percent,
    taskCount: childTasks.length
  };
}

const PROJ_META_LINE_RE = /^<!--\s*project-meta:([^>]*)-->$/;
const LOG_SECTION_HEADER = "## 进展手记";
const NOTES_ANCHOR = "<!-- flownote:notes-start -->";
const NOTES_SECTION_HEADER = "## 任务笔记";

/** Serialize a ProjectTask into a clean, human & Codex readable Markdown file */
import { boardToken, readBoard } from "./noteBoard";
export function projectToMarkdown(proj: ProjectTask): string {
  const parts: string[] = [];
  parts.push(`# ${(proj.title || (proj.kind === "topic" ? "未命名课题" : "未命名长任务")).trim()}`);
  const createdToken = (proj.createdAt || nowProjectStamp()).trim().replace(/\s+/g, "T");
  const updatedToken =
    proj.updatedAt && proj.updatedAt !== proj.createdAt
      ? ` updated=${proj.updatedAt.trim().replace(/\s+/g, "T")}`
      : "";
  const kindToken = proj.kind === "topic" ? " kind=topic" : "";
  const topicToken =
    proj.kind !== "topic" && proj.topicId && /^[A-Za-z0-9_-]{2,64}$/.test(proj.topicId)
      ? ` topic=${proj.topicId}`
      : "";
  const colorToken =
    proj.color && /^#[0-9a-fA-F]{6}$/.test(proj.color) ? ` color=${proj.color}` : "";
  const rootModeToken = proj.rootLineMode === "numbered" ? " rootMode=numbered" : "";
  const numStyleToken =
    proj.rootNumberStyle && proj.rootNumberStyle !== "arabic" ? ` numStyle=${proj.rootNumberStyle}` : "";
  parts.push(
    `<!-- project-meta: created=${createdToken}${updatedToken} archived=${proj.archived ? "true" : "false"}${kindToken}${topicToken}${colorToken}${rootModeToken}${numStyleToken}${boardToken(proj)} -->`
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
  let kind: "topic" | "task" | undefined;
  let topicId: string | undefined;
  let color: string | undefined;
  let rootLineMode: ProjectRootLineMode | undefined;
  let rootNumberStyle: NumberStyle | undefined;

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
    const km = body.match(/kind=(topic|task)/);
    const tm = body.match(/topic=([A-Za-z0-9_-]{2,64})/);
    const colm = body.match(/color=(#[0-9a-fA-F]{6})/);
    const rm = body.match(/rootMode=(todo|numbered)/);
    const nm = body.match(/numStyle=(arabic|chinese|circled|paren|roman|alpha)/);
    if (cm) createdAt = cm[1].replace("T", " ");
    if (um) updatedAt = um[1].replace("T", " ");
    if (am) archived = am[1] === "true";
    if (km && km[1] === "topic") kind = "topic";
    if (tm && kind !== "topic") topicId = tm[1];
    if (colm) color = colm[1];
    if (rm && rm[1] === "numbered") rootLineMode = "numbered";
    if (nm) rootNumberStyle = nm[1] as NumberStyle;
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

  return attachBase({
    id,
    title,
    kind,
    topicId,
    color,
    createdAt,
    updatedAt,
    archived,
    lines,
    logs,
    notes,
    ...readBoard(metaBlockMatch?.[1]||""),
    rootLineMode,
    rootNumberStyle
  }, "project:"+id, md);
}

function cleanImportedFileName(fileName: string): string {
  const base = (fileName || "")
    .replace(/^.*[\\/]/, "")
    .replace(/\.(md|markdown|txt)$/i, "")
    .trim();
  // Strip trailing Notion 32-hex export UUID (e.g. "研2（1）主线、支线任务清单 3bf92e28e6808006a506d0cbf759ba72")
  return base.replace(/\s+[0-9a-f]{32}$/i, "").trim() || "导入的长任务";
}

function extractChineseOrIsoDate(text: string): string | null {
  const iso = text.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${String(Number(iso[2])).padStart(2, "0")}-${String(Number(iso[3])).padStart(2, "0")}`;
  }
  const cn = text.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (cn) {
    return `${cn[1]}-${String(Number(cn[2])).padStart(2, "0")}-${String(Number(cn[3])).padStart(2, "0")}`;
  }
  return null;
}

/**
 * Import any local `.md` file into a Timeflow Long-Term Task page:
 * - If it's already a Timeflow project `.md` (contains `project-meta` or `## 任务大纲`), preserves everything with a fresh ID.
 * - Otherwise smartly parses Notion-exported / general Markdown (strips Notion 32-hex UUID, extracts `开始时间`,
 *   maps `#` headings as foldable top-level groups, adapts 4-space or 2-space indentation, preserves bold/inline formatting,
 *   checkboxes, numbered lists, and continuation notes).
 */
export function importMarkdownAsProject(fileName: string, rawMd: string): ProjectTask {
  const id = projectUid();
  const raw = (rawMd || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");

  // 1. Native Timeflow project Markdown
  if (/<!--\s*project-meta:/.test(raw) || /^##\s+任务大纲\s*$/m.test(raw)) {
    const parsed = attachBase(markdownToProject(id, raw),"project:"+id,null);
    const nowStamp = nowProjectStamp();
    return {
      ...parsed,
      id,
      title: parsed.title && parsed.title !== "长任务清单" ? parsed.title : cleanImportedFileName(fileName),
      updatedAt: nowStamp
    };
  }

  const rawLines = raw.split("\n");
  let title = cleanImportedFileName(fileName);
  let startIdx = 0;

  // Skip leading empty lines & YAML frontmatter if present
  while (startIdx < rawLines.length && !rawLines[startIdx].trim()) startIdx++;
  let createdAt = nowProjectStamp();
  if (rawLines[startIdx]?.trim() === "---") {
    let fmEnd = startIdx + 1;
    while (fmEnd < rawLines.length && rawLines[fmEnd].trim() !== "---") {
      const fmLine = rawLines[fmEnd].trim();
      if (/^(created|date|开始时间|创建时间)\s*:/i.test(fmLine)) {
        const dt = extractChineseOrIsoDate(fmLine);
        if (dt) createdAt = dt;
      }
      if (/^title\s*:/i.test(fmLine)) {
        const t = fmLine.replace(/^title\s*:\s*/i, "").replace(/^["']|["']$/g, "").trim();
        if (t) title = t;
      }
      fmEnd++;
    }
    if (fmEnd < rawLines.length) startIdx = fmEnd + 1;
  }

  while (startIdx < rawLines.length && !rawLines[startIdx].trim()) startIdx++;

  // If the first non-empty line is `# Title`, treat it as the page title
  const firstHeading = rawLines[startIdx]?.match(/^#\s+(.+)$/);
  if (firstHeading) {
    title = firstHeading[1].trim() || title;
    startIdx++;
  }

  // Parse Notion-style property header lines directly below the title (e.g. `开始时间: 2026年8月20日 → ...`)
  const metaNotes: string[] = [];
  const NOTION_PROP_RE = /^(开始时间|创建时间|截止时间|日期|优先性|优先级|已完成|状态|标签|分类|Obsidian状态|所属|备注)\s*[:：]\s*(.+)$/;
  while (startIdx < rawLines.length) {
    const t = rawLines[startIdx].trim();
    if (!t) {
      startIdx++;
      continue;
    }
    const propMatch = t.match(NOTION_PROP_RE);
    if (!propMatch) break;
    const key = propMatch[1];
    const val = propMatch[2].trim();
    if (/开始时间|创建时间|日期/.test(key)) {
      const dt = extractChineseOrIsoDate(val);
      if (dt) createdAt = dt;
    }
    metaNotes.push(`- **${key}**：${val}`);
    startIdx++;
  }

  const bodyLines = rawLines.slice(startIdx);

  // Detect indentation step: Notion exports use 4 spaces per level; standard MD often uses 2 spaces
  let hasTwoSpaceIndent = false;
  let hasFourSpaceIndent = false;
  for (const ln of bodyLines) {
    const m = ln.match(/^( +)(?:[-*•]|\d+\.)\s/);
    if (m) {
      if (m[1].length === 2) hasTwoSpaceIndent = true;
      if (m[1].length >= 4 && m[1].length % 4 === 0) hasFourSpaceIndent = true;
    }
  }
  const spaceStep = !hasTwoSpaceIndent && hasFourSpaceIndent ? 4 : 2;

  const outlineMdLines: string[] = [];
  let sectionOffset = 0; // becomes 1 once we see a `# Section` heading so items nest cleanly beneath it
  let lastListIndent = 0;
  let inFencedCode = false;
  const extraCodeNotes: string[] = [];
  let currentFenceBuf: string[] = [];

  for (const rawLn of bodyLines) {
    const trimmedRight = rawLn.replace(/\s+$/, "");
    const trimmed = trimmedRight.trim();

    if (/^```|^~~~/.test(trimmed)) {
      if (!inFencedCode) {
        inFencedCode = true;
        currentFenceBuf = [trimmedRight];
      } else {
        inFencedCode = false;
        currentFenceBuf.push(trimmedRight);
        extraCodeNotes.push(currentFenceBuf.join("\n"));
        currentFenceBuf = [];
      }
      continue;
    }
    if (inFencedCode) {
      currentFenceBuf.push(trimmedRight);
      continue;
    }
    if (!trimmed) continue;

    // Headings inside body become bold structural outline nodes
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const headingText = hMatch[2].trim();
      if (!headingText) continue;
      const hIndent = Math.min(3, level - 1);
      sectionOffset = hIndent + 1;
      lastListIndent = hIndent;
      outlineMdLines.push(`${"  ".repeat(hIndent)}- **${headingText}**`);
      continue;
    }

    const leadMatch = trimmedRight.match(/^([ \t]*)/);
    const expandedSpaces = (leadMatch ? leadMatch[1] : "").replace(/\t/g, " ".repeat(spaceStep)).length;
    const rawLevel = Math.floor(expandedSpaces / spaceStep);
    const baseIndent = Math.min(9, sectionOffset + rawLevel);

    // Checkbox todo item
    const todoMatch = trimmed.match(/^[-*•]\s*\[([ xX\-~])\]\s*(.*)$/);
    if (todoMatch) {
      const body = todoMatch[2].trim();
      if (!body) continue;
      lastListIndent = baseIndent;
      outlineMdLines.push(`${"  ".repeat(baseIndent)}- [${todoMatch[1]}] ${body}`);
      continue;
    }

    // Bullet item
    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      const body = bulletMatch[1].trim();
      if (!body) continue;
      lastListIndent = baseIndent;
      outlineMdLines.push(`${"  ".repeat(baseIndent)}- ${body}`);
      continue;
    }

    // Numbered list item (e.g. `1. vasp阶段...`, skip empty `2.`)
    const numMatch = trimmed.match(/^(\d+)\.\s*(.*)$/);
    if (numMatch) {
      const body = numMatch[2].trim();
      if (!body) continue;
      lastListIndent = baseIndent;
      outlineMdLines.push(`${"  ".repeat(baseIndent)}- ${numMatch[1]}. ${body}`);
      continue;
    }

    // Continuation paragraph or standalone text under a section/list item
    const paraIndent =
      expandedSpaces > 0
        ? Math.min(9, Math.max(sectionOffset, lastListIndent + 1))
        : Math.min(9, sectionOffset);
    outlineMdLines.push(`${"  ".repeat(paraIndent)}${trimmed}`);
  }

  const parsedLines = markdownToLines(outlineMdLines.join("\n"));
  const stamp = nowProjectStamp();
  const lines: NoteLine[] =
    parsedLines.length > 0
      ? parsedLines.map((l) =>
          l.type !== "image" && stripHtml(l.html) !== ""
            ? { ...l, createdAt: l.createdAt || createdAt }
            : l
        )
      : [{ id: uid(), type: "todo", done: false, doing: false, html: "", indent: 0, syncVersion: 1 }];

  const notesSections: string[] = [];
  if (metaNotes.length > 0) {
    notesSections.push(`> [!NOTE] 导入来源信息（${fileName}）\n${metaNotes.map((m) => `> ${m}`).join("\n")}`);
  }
  if (extraCodeNotes.length > 0) {
    notesSections.push(`### 导入的附带代码块\n\n${extraCodeNotes.join("\n\n")}`);
  }

  return {
    id,
    title,
    createdAt,
    updatedAt: stamp,
    archived: false,
    lines,
    logs: [],
    notes: notesSections.join("\n\n")
  };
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
        Boolean(line.doing) || /\b(ing|running)\b|运行中|推进中|\d{1,2}%/i.test(val);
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
