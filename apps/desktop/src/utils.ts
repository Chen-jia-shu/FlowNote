import type { ArchivedWeekGroup, LineMemoLogEntry, NoteLine, NumberStyle, TaskStatusKey, WeekMode } from "./types";
import { htmlToInlineMarkdown, inlineMarkdownToHtml } from "./inlineFormat";
import { computeOrderedLineNumbers } from "./numberStyles";

export const WEEKDAYS_SHORT = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
export const WEEKDAYS_FULL = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];

export function uid(): string {
  return "l_" + Math.random().toString(36).slice(2, 10);
}

export function formatYMD(dt: Date): string {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

export function getTodayYMD(): string {
  return formatYMD(new Date());
}

export function parseYMD(str: string): Date {
  const [y, m, d] = str.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function shortMD(ymd: string): string {
  return ymd.slice(5).replace("-", ".");
}

export function getWeekRange(anchorToday: string, mode: WeekMode, weekOffset: number): string[] {
  const base = parseYMD(anchorToday);
  const start = new Date(base);
  if (mode === "rolling") {
    start.setDate(start.getDate() + weekOffset * 7);
  } else {
    const dow = base.getDay();
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    start.setDate(start.getDate() + diffToMon + weekOffset * 7);
  }
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return formatYMD(d);
  });
}

export function isLightColor(hex: string): boolean {
  const c = (hex || "#1d1f21").replace("#", "");
  const r = parseInt(c.slice(0, 2), 16) || 0;
  const g = parseInt(c.slice(2, 4), 16) || 0;
  const b = parseInt(c.slice(4, 6), 16) || 0;
  return 0.299 * r + 0.587 * g + 0.114 * b > 152;
}

export function hexToRgba(hex: string, alpha01: number): string {
  const c = (hex || "#1d1f21").replace("#", "");
  const r = parseInt(c.slice(0, 2), 16) || 0;
  const g = parseInt(c.slice(2, 4), 16) || 0;
  const b = parseInt(c.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha01})`;
}

export function stripHtml(html: string): string {
  if (typeof document === "undefined") {
    return (html || "")
      .replace(/<[^>]*>/g, "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .trim();
  }
  const div = document.createElement("div");
  div.innerHTML = html || "";
  return (div.textContent || div.innerText || "").trim();
}

export function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function dayHasContent(lines?: NoteLine[]): boolean {
  if (!lines) return false;
  return lines.some((l) => l.type === "image" || stripHtml(l.html) !== "");
}

/** Enforce valid tree hierarchy up to 10 levels (0..9) with max +1 depth jump per line */
export function normalizeLineIndents(lines: NoteLine[]): NoteLine[] {
  let prevTextIndent = -1;
  return lines.map((line) => {
    if (line.type === "image") {
      return (line.indent ?? 0) === 0 ? line : { ...line, indent: 0 };
    }
    const raw = Math.floor(line.indent ?? 0);
    const desired =
      prevTextIndent < 0 ? 0 : Math.max(0, Math.min(9, prevTextIndent + 1, raw));
    prevTextIndent = desired;
    return (line.indent ?? 0) === desired ? line : { ...line, indent: desired };
  });
}

const TRAILING_META_COMMENT_RE =
  /\s*<!--\s*(?:(origin|created|updated|doing|done):(\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?)|(id):([A-Za-z0-9_-]{2,64})|(from):([A-Za-z0-9_.:-]{2,80})|(nomove)|(num):(arabic|chinese|circled|paren|roman|alpha)|(status):(not_started|queued|running|succeeded|failed|canceled)|(sched):(\d{4}-\d{2}-\d{2}:[A-Za-z0-9%._!~*'()\-]+))\s*-->\s*$/;

const MEMO_META_LINE_RE = /^<!--\s*memo:([^>]+?)\s*-->$/;
const MEMO_LOG_META_LINE_RE = /^<!--\s*memo-log:([^>]+?)\s*-->$/;
const MEMO_INLINE_LOG_RE = /^`(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})`\s*(.*)$/;

function formatMemoStampForDisk(stamp?: string): string {
  return (stamp || "").trim().replace(/\s+/, "T");
}

function parseMemoStampFromDisk(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace("T", " ");
  return /^\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?$/.test(cleaned) ? cleaned : undefined;
}

/** Serialize NoteLine[] into clean standard Markdown compatible with Codex MCP (2 spaces per level, up to 10 levels) */
export function linesToMarkdown(
  lines: NoteLine[],
  options?: { stripMeta?: boolean }
): string {
  const stripMeta = Boolean(options?.stripMeta);
  const valid = normalizeLineIndents(lines.filter((l) => l.type === "image" || stripHtml(l.html) !== ""));
  const orderedMap = computeOrderedLineNumbers(valid);
  const outBlocks: string[] = [];

  for (const l of valid) {
    if (l.type === "image") {
      outBlocks.push(`![${l.name || "image"}](${l.src || ""})`);
      continue;
    }
    const prefix = "  ".repeat(Math.max(0, Math.min(9, l.indent ?? 0)));
    const text = htmlToInlineMarkdown(l.html);
    let tailMeta = "";
    if (!stripMeta) {
      const idMeta =
        l.id && /^[A-Za-z0-9_-]{2,64}$/.test(l.id) ? ` <!-- id:${l.id} -->` : "";
      const fromMeta =
        l.migratedFrom && /^[A-Za-z0-9_.:-]{2,80}$/.test(l.migratedFrom)
          ? ` <!-- from:${l.migratedFrom} -->`
          : "";
      const originMeta = l.origin ? ` <!-- origin:${l.origin} -->` : "";
      const createdMeta = l.createdAt ? ` <!-- created:${l.createdAt} -->` : "";
      const updatedMeta =
        l.updatedAt && l.updatedAt !== l.createdAt ? ` <!-- updated:${l.updatedAt} -->` : "";
      const hasTrackedStatus = l.type === "todo" || Boolean(l.taskStatus && l.taskStatus !== "not_started");
      const doingMeta =
        hasTrackedStatus && l.doing && !l.done && l.doingAt
          ? ` <!-- doing:${l.doingAt} -->`
          : "";
      const doneMeta =
        hasTrackedStatus && l.done && l.doneAt ? ` <!-- done:${l.doneAt} -->` : "";
      const statusMeta =
        l.type === "todo"
          ? l.taskStatus === "queued" || l.taskStatus === "failed" || l.taskStatus === "canceled"
            ? ` <!-- status:${l.taskStatus} -->`
            : ""
          : l.taskStatus && l.taskStatus !== "not_started"
            ? ` <!-- status:${l.taskStatus} -->`
            : "";
      const numMeta =
        (l.type === "numbered" && l.numberStyle && l.numberStyle !== "arabic") ||
        (l.type === "todo" && l.numberStyle)
          ? ` <!-- num:${l.numberStyle} -->`
          : "";
      const noMoveMeta = l.moveDismissed ? " <!-- nomove -->" : "";
      const scheduleMeta = l.scheduleRef && /^\d{4}-\d{2}-\d{2}:[A-Za-z0-9%._!~*'()\-]+$/.test(l.scheduleRef)
        ? " <!-- sched:" + l.scheduleRef + " -->" : "";
      tailMeta = `${idMeta}${fromMeta}${originMeta}${createdMeta}${updatedMeta}${doingMeta}${doneMeta}${statusMeta}${numMeta}${noMoveMeta}${scheduleMeta}`;
    }

    let mainLine: string;
    if (l.type === "todo") {
      const mark = l.done ? "x" : l.doing ? "-" : " ";
      mainLine = `${prefix}- [${mark}] ${text}${tailMeta}`;
    } else if (l.type === "numbered") {
      const seq = orderedMap.get(l.id) ?? 1;
      mainLine = `${prefix}${seq}. ${text}${tailMeta}`;
    } else if (l.type === "bullet") {
      mainLine = `${prefix}- ${text}${tailMeta}`;
    } else {
      mainLine = `${prefix}${text}${tailMeta}`;
    }
    outBlocks.push(mainLine);

    // Serialize optional item-level "随记" right beneath the outline item as indented blockquote lines
    const cleanMemo = (l.memo || "").replace(/\r\n/g, "\n").replace(/\n+$/, "");
    const hasFreeMemo = cleanMemo.trim().length > 0;
    const logs = (l.memoLogs || []).filter((lg) => lg && (lg.text || "").trim().length > 0);
    if (hasFreeMemo || logs.length > 0) {
      const memoPrefix = `${prefix}  `;
      if (!stripMeta) {
        const metaParts: string[] = [];
        const cTs = formatMemoStampForDisk(l.memoCreatedAt);
        const uTs = formatMemoStampForDisk(l.memoUpdatedAt);
        if (cTs) metaParts.push(`created=${cTs}`);
        if (uTs) metaParts.push(`updated=${uTs}`);
        if (metaParts.length > 0) {
          outBlocks.push(`${memoPrefix}> <!-- memo: ${metaParts.join(" ")} -->`);
        }
      }
      if (hasFreeMemo) {
        for (const sub of cleanMemo.split("\n")) {
          outBlocks.push(sub.length > 0 ? `${memoPrefix}> ${sub}` : `${memoPrefix}>`);
        }
      }
      for (const entry of logs) {
        const entryText = entry.text.replace(/\r\n/g, "\n").replace(/\n+$/, "");
        if (!stripMeta) {
          const eid = /^[A-Za-z0-9_-]{2,64}$/.test(entry.id) ? entry.id : uid();
          const ets = formatMemoStampForDisk(entry.ts);
          outBlocks.push(`${memoPrefix}> <!-- memo-log: id=${eid} ts=${ets} -->`);
          for (const sub of entryText.split("\n")) {
            outBlocks.push(sub.length > 0 ? `${memoPrefix}> ${sub}` : `${memoPrefix}>`);
          }
        } else {
          const entryLines = entryText.split("\n");
          outBlocks.push(`${memoPrefix}> \`${entry.ts}\` ${entryLines[0]}`);
          for (let k = 1; k < entryLines.length; k++) {
            outBlocks.push(entryLines[k].length > 0 ? `${memoPrefix}> ${entryLines[k]}` : `${memoPrefix}>`);
          }
        }
      }
    }
  }

  return outBlocks.join("\n");
}

/** Parse standard Markdown lines (e.g. written by user or Codex MCP) into up-to-10-level NoteLine[] */
export function markdownToLines(md: string): NoteLine[] {
  if (!md || !md.trim()) return [];
  const seenIds = new Set<string>();
  const rawList = md
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((raw) => raw.trim().length > 0);

  const out: NoteLine[] = [];
  let activeMemoLines: string[] | null = null;
  let activeLogEntry: { id: string; ts: string; lines: string[] } | null = null;
  let activeLogs: LineMemoLogEntry[] | null = null;

  const flushActiveMemo = () => {
    const prev = out.length > 0 ? out[out.length - 1] : null;
    if (!prev) {
      activeMemoLines = null;
      activeLogEntry = null;
      activeLogs = null;
      return;
    }
    if (activeLogEntry) {
      const txt = activeLogEntry.lines.join("\n").replace(/\n+$/, "");
      if (txt.trim().length > 0) {
        if (!activeLogs) activeLogs = [];
        activeLogs.push({ id: activeLogEntry.id, ts: activeLogEntry.ts, text: txt });
      }
      activeLogEntry = null;
    }
    if (activeMemoLines && activeMemoLines.length > 0) {
      const joined = activeMemoLines.join("\n").replace(/\n+$/, "");
      if (joined.trim().length > 0) {
        prev.memo = prev.memo ? `${prev.memo}\n${joined}` : joined;
      }
    }
    if (activeLogs && activeLogs.length > 0) {
      prev.memoLogs = [...(prev.memoLogs || []), ...activeLogs];
    }
    activeMemoLines = null;
    activeLogs = null;
  };

  for (const raw of rawList) {
    const leadMatch = raw.match(/^([ \t]*)/);
    const leadStr = leadMatch ? leadMatch[1].replace(/\t/g, "  ") : "";
    const indent = Math.min(9, Math.floor(leadStr.length / 2));
    let trimmed = raw.trimStart();

    // Attach indented or follow-up `> ...` memo blockquote lines to the preceding outline item
    const prev = out.length > 0 ? out[out.length - 1] : null;
    if (prev && prev.type !== "image" && (trimmed === ">" || trimmed.startsWith("> ") || trimmed.startsWith(">\t"))) {
      const body = trimmed === ">" ? "" : trimmed.startsWith("> ") ? trimmed.slice(2) : trimmed.slice(2);
      const bodyTrim = body.trim();

      const memoMeta = bodyTrim.match(MEMO_META_LINE_RE);
      if (memoMeta) {
        const kvStr = memoMeta[1];
        const cMatch = kvStr.match(/created=([^\s]+)/);
        const uMatch = kvStr.match(/updated=([^\s]+)/);
        const cParsed = parseMemoStampFromDisk(cMatch?.[1]);
        const uParsed = parseMemoStampFromDisk(uMatch?.[1]);
        if (cParsed) prev.memoCreatedAt = cParsed;
        if (uParsed) prev.memoUpdatedAt = uParsed;
        continue;
      }

      const logMeta = bodyTrim.match(MEMO_LOG_META_LINE_RE);
      if (logMeta) {
        if (activeLogEntry) {
          const txt = activeLogEntry.lines.join("\n").replace(/\n+$/, "");
          if (txt.trim().length > 0) {
            if (!activeLogs) activeLogs = [];
            activeLogs.push({ id: activeLogEntry.id, ts: activeLogEntry.ts, text: txt });
          }
        }
        const kvStr = logMeta[1];
        const idMatch = kvStr.match(/id=([A-Za-z0-9_-]{2,64})/);
        const tsMatch = kvStr.match(/ts=([^\s]+)/);
        activeLogEntry = {
          id: idMatch?.[1] || uid(),
          ts: parseMemoStampFromDisk(tsMatch?.[1]) || "",
          lines: []
        };
        continue;
      }

      if (!activeLogEntry) {
        const inlineLog = bodyTrim.match(MEMO_INLINE_LOG_RE);
        if (inlineLog) {
          if (!activeLogs) activeLogs = [];
          activeLogs.push({ id: uid(), ts: inlineLog[1], text: inlineLog[2] });
          continue;
        }
      }

      if (activeLogEntry) {
        activeLogEntry.lines.push(body);
      } else {
        if (!activeMemoLines) activeMemoLines = [];
        activeMemoLines.push(body);
      }
      continue;
    }

    flushActiveMemo();

    let parsedId: string | undefined;
    let migratedFrom: string | undefined;
    let origin: string | undefined;
    let createdAt: string | undefined;
    let updatedAt: string | undefined;
    let doingAt: string | undefined;
    let doneAt: string | undefined;
    let parsedNumStyle: NumberStyle | undefined;
    let parsedStatus: TaskStatusKey | undefined;
    let moveDismissed = false;
    let scheduleRef: string | undefined;
    while (true) {
      const metaMatch = trimmed.match(TRAILING_META_COMMENT_RE);
      if (!metaMatch) break;
      if (metaMatch[12] === "sched" && metaMatch[13]) {
        if (!scheduleRef) scheduleRef = metaMatch[13];
      } else if (metaMatch[7] === "nomove") {
        moveDismissed = true;
      } else if (metaMatch[8] === "num" && metaMatch[9]) {
        if (!parsedNumStyle) parsedNumStyle = metaMatch[9].trim() as NumberStyle;
      } else if (metaMatch[10] === "status" && metaMatch[11]) {
        if (!parsedStatus) parsedStatus = metaMatch[11].trim() as TaskStatusKey;
      } else if (metaMatch[3] === "id" && metaMatch[4]) {
        if (!parsedId) parsedId = metaMatch[4].trim();
      } else if (metaMatch[5] === "from" && metaMatch[6]) {
        if (!migratedFrom) migratedFrom = metaMatch[6].trim();
      } else {
        const kind = metaMatch[1];
        const val = (metaMatch[2] || "").trim();
        if (kind === "origin" && !origin) {
          origin = val;
        } else if (kind === "created" && !createdAt) {
          createdAt = val;
        } else if (kind === "updated" && !updatedAt) {
          updatedAt = val;
        } else if (kind === "doing" && !doingAt) {
          doingAt = val;
        } else if (kind === "done" && !doneAt) {
          doneAt = val;
        }
      }
      trimmed = trimmed.slice(0, metaMatch.index).trimEnd();
    }

    const resolvedId =
      parsedId && !seenIds.has(parsedId) ? parsedId : uid();
    seenIds.add(resolvedId);

    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (imgMatch) {
      out.push({
        id: resolvedId,
        type: "image",
        done: false,
        html: "",
        indent: 0,
        name: imgMatch[1] || "image.png",
        src: imgMatch[2]
      });
      continue;
    }
    const todoMatch = trimmed.match(/^-\s*\[([ xX\-~])\]\s*(.*)$/);
    if (todoMatch) {
      const ch = todoMatch[1].toLowerCase();
      const done = ch === "x";
      const doing = !done && (ch === "-" || ch === "~");
      const resolvedTodoStatus: TaskStatusKey | undefined = done
        ? undefined
        : doing
          ? parsedStatus === "queued" || parsedStatus === "failed"
            ? parsedStatus
            : undefined
          : parsedStatus === "canceled"
            ? "canceled"
            : undefined;
      out.push({
        id: resolvedId,
        type: "todo",
        done,
        doing,
        ...(resolvedTodoStatus ? { taskStatus: resolvedTodoStatus } : {}),
        numberStyle: parsedNumStyle,
        html: inlineMarkdownToHtml(todoMatch[2]),
        indent,
        migratedFrom,
        origin,
        createdAt,
        updatedAt,
        doingAt: doing ? doingAt : undefined,
        doneAt: done ? doneAt : undefined,
        scheduleRef,
        moveDismissed: moveDismissed || undefined
      });
      continue;
    }
    const nonTodoStatus: TaskStatusKey | undefined =
      parsedStatus && parsedStatus !== "not_started" ? parsedStatus : undefined;
    const nonTodoDone = nonTodoStatus === "succeeded";
    const nonTodoDoing =
      nonTodoStatus === "queued" || nonTodoStatus === "running" || nonTodoStatus === "failed";
    const numMatch = trimmed.match(/^\d+\.\s+(.*)$/);
    if (numMatch) {
      out.push({
        id: resolvedId,
        type: "numbered",
        done: nonTodoDone,
        ...(nonTodoDoing ? { doing: true } : {}),
        ...(nonTodoStatus ? { taskStatus: nonTodoStatus } : {}),
        ...(nonTodoDoing && doingAt ? { doingAt } : {}),
        ...(nonTodoDone && doneAt ? { doneAt } : {}),
        numberStyle: parsedNumStyle,
        html: inlineMarkdownToHtml(numMatch[1]),
        indent,
        migratedFrom,
        origin,
        createdAt,
        updatedAt,
        scheduleRef,
        moveDismissed: moveDismissed || undefined
      });
      continue;
    }
    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      out.push({
        id: resolvedId,
        type: "bullet",
        done: nonTodoDone,
        ...(nonTodoDoing ? { doing: true } : {}),
        ...(nonTodoStatus ? { taskStatus: nonTodoStatus } : {}),
        ...(nonTodoDoing && doingAt ? { doingAt } : {}),
        ...(nonTodoDone && doneAt ? { doneAt } : {}),
        html: inlineMarkdownToHtml(bulletMatch[1]),
        indent,
        migratedFrom,
        origin,
        createdAt,
        updatedAt,
        scheduleRef,
        moveDismissed: moveDismissed || undefined
      });
      continue;
    }
    out.push({
      id: resolvedId,
      type: "plain",
      done: nonTodoDone,
      ...(nonTodoDoing ? { doing: true } : {}),
      ...(nonTodoStatus ? { taskStatus: nonTodoStatus } : {}),
      ...(nonTodoDoing && doingAt ? { doingAt } : {}),
      ...(nonTodoDone && doneAt ? { doneAt } : {}),
      html: inlineMarkdownToHtml(trimmed),
      indent,
      migratedFrom,
      origin,
      createdAt,
      updatedAt,
      scheduleRef,
        moveDismissed: moveDismissed || undefined
    });
  }

  flushActiveMemo();
  return normalizeLineIndents(out);
}

export const DAY_NOTE_ANCHOR = "<!-- flownote:day-note -->";
export const DAY_NOTE_HEADER = "## 当日随记";

/**
 * Parse a `daily/YYYY-MM-DD.md` file into:
 * - `lines`: top outline items for Time Flow
 * - `dailyNote`: free-form research Markdown stored strictly after `<!-- flownote:day-note -->`
 */
export function parseDayFile(md: string): { lines: NoteLine[]; dailyNote: string } {
  const raw = (md || "").replace(/\r\n/g, "\n");
  if (!raw.trim()) return { lines: [], dailyNote: "" };

  const anchorIdx = raw.indexOf(DAY_NOTE_ANCHOR);
  if (anchorIdx >= 0) {
    const outlineRaw = raw.slice(0, anchorIdx);
    let notePart = raw.slice(anchorIdx + DAY_NOTE_ANCHOR.length).replace(/^\n+/, "");
    if (notePart.startsWith(DAY_NOTE_HEADER)) {
      notePart = notePart.slice(DAY_NOTE_HEADER.length).replace(/^\n+/, "");
    }
    return {
      lines: markdownToLines(outlineRaw),
      dailyNote: notePart.trimEnd()
    };
  }

  const hdrPattern = `\n${DAY_NOTE_HEADER}\n`;
  const hdrIdx = raw.indexOf(hdrPattern);
  if (hdrIdx >= 0) {
    const outlineRaw = raw.slice(0, hdrIdx);
    const notePart = raw.slice(hdrIdx + hdrPattern.length).replace(/^\n+/, "").trimEnd();
    return {
      lines: markdownToLines(outlineRaw),
      dailyNote: notePart
    };
  }

  return { lines: markdownToLines(raw), dailyNote: "" };
}

/** Serialize outline lines + optional free-form daily Markdown note into a single clean `daily/YYYY-MM-DD.md` */
export function serializeDayFile(lines: NoteLine[], dailyNote?: string): string {
  const outlineMd = linesToMarkdown(lines).trimEnd();
  const noteClean = (dailyNote || "").replace(/\r\n/g, "\n").trimEnd();
  if (!noteClean) {
    return outlineMd;
  }
  if (!outlineMd) {
    return `${DAY_NOTE_ANCHOR}\n${DAY_NOTE_HEADER}\n\n${noteClean}\n`;
  }
  return `${outlineMd}\n\n${DAY_NOTE_ANCHOR}\n${DAY_NOTE_HEADER}\n\n${noteClean}\n`;
}

export function computeArchivedWeeks(
  notes: Record<string, NoteLine[]>,
  todayYMD: string,
  mode: WeekMode
): ArchivedWeekGroup[] {
  const currentStart = getWeekRange(todayYMD, mode, 0)[0];
  const buckets = new Map<string, ArchivedWeekGroup>();

  Object.keys(notes).forEach((ymd) => {
    if (ymd < currentStart && dayHasContent(notes[ymd])) {
      const diffDays = Math.floor((parseYMD(ymd).getTime() - parseYMD(currentStart).getTime()) / 86400000);
      const weekIdx = Math.floor(diffDays / 7);
      const wDates = getWeekRange(todayYMD, mode, weekIdx);
      const key = `${wDates[0]}_${wDates[6]}`;
      let group = buckets.get(key);
      if (!group) {
        group = {
          key,
          start: wDates[0],
          end: wDates[6],
          label: `${shortMD(wDates[0])} - ${shortMD(wDates[6])} 一周零碎记录`,
          days: [],
          itemCount: 0,
          openTodos: 0
        };
        buckets.set(key, group);
      }
      const valid = (notes[ymd] || []).filter((l) => l.type === "image" || stripHtml(l.html) !== "");
      if (valid.length > 0) {
        group.days.push(ymd);
        group.itemCount += valid.length;
        group.openTodos += valid.filter((l) => l.type === "todo" && !l.done).length;
      }
    }
  });

  return Array.from(buckets.values())
    .sort((a, b) => b.start.localeCompare(a.start))
    .map((g) => ({ ...g, days: [...g.days].sort() }));
}

/** Reliable plain-text clipboard copy (works in Tauri WebView & browsers with execCommand fallback) */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    ta.style.top = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Extract a smart copyable value when a line has a prefix label or embedded path/URL
 * (e.g. `脚本目录：/home/qchen/cjs/transfer.sh` -> `/home/qchen/cjs/transfer.sh`,
 * or `作业号：99451` -> `99451`). Returns null if the whole line is already clean.
 */
export function extractCopyableSnippet(plain: string): string | null {
  const trimmed = (plain || "").trim();
  if (!trimmed) return null;
  const pathOrUrl = trimmed.match(/(?:https?:\/\/[^\s，。；、）)]+|(?:~?\/[A-Za-z0-9._/@~+-]+)+|[A-Za-z]:\\[^\s，。；、）)]+)/);
  if (pathOrUrl && pathOrUrl[0].length < trimmed.length && pathOrUrl[0].length >= 4) {
    return pathOrUrl[0];
  }
  const kv = trimmed.match(/^[^:：]{1,16}[:：]\s*(.+)$/);
  if (kv && kv[1].trim() && kv[1].trim().length < trimmed.length) {
    return kv[1].trim();
  }
  return null;
}

/**
 * Extract the trimmed text after the first label colon (`：` or `:`) in a task line
 * (e.g. `02：109838` -> `109838`, `03: 109839` -> `109839`).
 * Ignores bare URL schemes (`https://`) and Windows drive prefixes (`D:\`) so they are not split.
 * Returns `null` when no valid label colon exists or nothing follows it.
 */
export function extractAfterColonText(plain: string): string | null {
  const trimmed = (plain || "").trim();
  if (!trimmed) return null;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch !== ":" && ch !== "：") continue;
    if (ch === ":" && trimmed.slice(i + 1, i + 3) === "//") {
      continue;
    }
    if (
      ch === ":" &&
      i === 1 &&
      /^[A-Za-z]$/.test(trimmed[0]) &&
      (trimmed[2] === "\\" || trimmed[2] === "/")
    ) {
      continue;
    }
    const rest = trimmed.slice(i + 1).trim();
    return rest.length > 0 ? rest : null;
  }
  return null;
}

/**
 * Resolve the text copied by the inline row「复制」button based on `rowCopyMode`.
 * - `"full"`: entire trimmed line text.
 * - `"after-colon"`: text after the first colon (`：` / `:`), falling back to full text when no colon exists.
 */
export function resolveRowCopyText(
  plain: string,
  mode: "full" | "after-colon" = "full"
): string {
  const trimmed = (plain || "").trim();
  if (!trimmed) return "";
  if (mode === "after-colon") {
    return extractAfterColonText(trimmed) ?? trimmed;
  }
  return trimmed;
}

