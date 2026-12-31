import {isTaskSnapshot} from "../../../packages/mcp-server/src/outlineArchive";
import {resolvedProgressLogDays} from "./topicActivity";
import type {
  FootprintBaselineState,
  FootprintCurrentState,
  NoteLine,
  ProjectDayFootprintEntry,
  ProjectFootprintsMap,
  ProjectLineFootprint,
  ProjectTask,
  TaskRunLedger,
  TaskStatusKey
} from "./types";
import { stripOriginTag } from "./dateParser";
import { computeOrderedLineNumbers, formatOrderedMarker } from "./numberStyles";
import { computeProjectStats } from "./projectUtils";
import { shortMD, stripHtml } from "./utils";
import { findLineRecordKey } from "../../../packages/mcp-server/src/jobEvidence";

function cleanLineText(html: string): string {
  return stripOriginTag(stripHtml(html))
    .replace(/\s+/g, " ")
    .trim();
}

export function splitLineBreadcrumb(
  lines: NoteLine[],
  index: number
): { fullLabel: string; leafText: string; ancestorPath?: string } {
  const target = lines[index];
  if (!target || target.type === "image") {
    return { fullLabel: "", leafText: "" };
  }
  const leafText = cleanLineText(target.html).replace(/^[•\-*\s]+/, "").trim();
  const depth = target.indent ?? 0;
  if (depth <= 0) {
    return { fullLabel: leafText, leafText };
  }

  const ancestors: string[] = [];
  let neededIndent = depth - 1;
  for (let p = index - 1; p >= 0 && neededIndent >= 0; p--) {
    const cand = lines[p];
    if (cand.type === "image") break;
    const ind = cand.indent ?? 0;
    if (ind === neededIndent) {
      const pTxt = cleanLineText(cand.html).replace(/^[•\-*\s]+/, "").trim();
      if (pTxt) ancestors.unshift(pTxt);
      neededIndent = ind - 1;
    }
  }
  if (ancestors.length === 0) {
    return { fullLabel: leafText, leafText };
  }
  const ancestorPath = ancestors.join(" › ");
  return {
    fullLabel: `${ancestorPath} › ${leafText}`,
    leafText,
    ancestorPath
  };
}

function getEffectiveLineState(line?: NoteLine): FootprintBaselineState {
  if (!line || line.type === "image") return "absent";
  const txt = cleanLineText(line.html);
  if (!txt) return "absent";
  if (line.taskStatus === "canceled") return "todo";
  if (line.type === "todo") {
    if (line.done) return "done";
    if (line.doing) return "doing";
    return "todo";
  }
  if (line.taskStatus === "succeeded" || line.done) return "done";
  if (
    line.taskStatus === "queued" ||
    line.taskStatus === "running" ||
    line.taskStatus === "failed"
  ) {
    return "doing";
  }
  if(line.doing)return "doing";
  return line.taskStatus==="not_started" ? "todo" : "absent";
}

function stageStatus(line?:NoteLine):TaskStatusKey|undefined{
  if(!line||getEffectiveLineState(line)==="absent")return;
  return line.taskStatus||(line.done?"succeeded":line.doing?"running":"not_started");
}
function cleanNotePreviewSnippet(ln: string): string {
  const imgM = ln.match(/^!\[([^\]]*)\]\([^)]+\)$/);
  if (imgM) {
    const alt = (imgM[1] || "").split("|")[0].trim();
    return alt && alt !== "image" ? `[图片] ${alt}` : "[图片]";
  }
  const attM = ln.match(/^\[📎\s*([^\]]+)\]\([^)]+\)$/);
  if (attM) {
    return `附件：${attM[1].trim()}`;
  }
  return ln
    .replace(/^#{1,4}\s+/, "")
    .replace(/^[>\-*•\s]+/, "")
    .replace(/\*+/g, "")
    .replace(/`+/g, "")
    .trim();
}

export function extractLatestNoteHeading(
  prevNotes: string,
  nextNotes: string,
  prevNoteUpdate?: ProjectDayFootprintEntry["noteUpdate"]
): { heading?: string; fromNewHeading?: boolean } {
  const prevLines = new Set(
    prevNotes
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
  );
  const nextLines = nextNotes.split(/\r?\n/).map((l) => l.trim());

  // 1. Prefer a newly added/modified Markdown heading or explicit dated/versioned title line
  for (let i = nextLines.length - 1; i >= 0; i--) {
    const ln = nextLines[i];
    if (!ln || prevLines.has(ln)) continue;
    const hMatch = ln.match(/^#{1,4}\s+(.+)$/);
    if (hMatch) {
      return {
        heading: hMatch[1].replace(/\*+/g, "").trim().slice(0, 48),
        fromNewHeading: true
      };
    }
    if (/^\*{0,2}(?:20\d{2}[-./]\d{1,2}[-./]\d{1,2}|v?\d+\.\d+\.\d+)/i.test(ln)) {
      return {
        heading: cleanNotePreviewSnippet(ln).slice(0, 48),
        fromNewHeading: true
      };
    }
  }

  // 2. Next prefer the actual newly added/modified body snippet so new notes under an older heading
  //    (e.g. adding 2.8.5 details at the bottom when # 2.8.4 is above) NEVER misreport the old heading!
  for (let i = nextLines.length - 1; i >= 0; i--) {
    const ln = nextLines[i];
    if (
      !ln ||
      prevLines.has(ln) ||
      ln.startsWith("```") ||
      ln.startsWith("~~~") ||
      ln.startsWith("<!--") ||
      /^(?:---+|\*\*\*+|___+)$/.test(ln)
    ) {
      continue;
    }
    const snippet = cleanNotePreviewSnippet(ln);
    if (!snippet) continue;
    if (prevNoteUpdate?.fromNewHeading && prevNoteUpdate.heading) {
      const baseHeading = prevNoteUpdate.heading.split(" · ")[0].trim();
      if (baseHeading && baseHeading !== snippet) {
        return {
          heading: `${baseHeading} · ${snippet}`.slice(0, 56),
          fromNewHeading: true
        };
      }
      return { heading: baseHeading.slice(0, 48), fromNewHeading: true };
    }
    return { heading: snippet.slice(0, 48), fromNewHeading: false };
  }

  // 3. Only when there are no added/modified lines (e.g. pure deletion), preserve existing or last heading
  if (prevNoteUpdate?.heading) {
    return { heading: prevNoteUpdate.heading, fromNewHeading: prevNoteUpdate.fromNewHeading };
  }
  for (let i = nextLines.length - 1; i >= 0; i--) {
    const hMatch = nextLines[i].match(/^#{1,4}\s+(.+)$/);
    if (hMatch) {
      return { heading: hMatch[1].replace(/\*+/g, "").trim().slice(0, 48), fromNewHeading: false };
    }
  }
  for (let i = nextLines.length - 1; i >= 0; i--) {
    const ln = nextLines[i];
    if (ln && !ln.startsWith("```") && !ln.startsWith("~~~") && !ln.startsWith("<!--")) {
      const snippet = cleanNotePreviewSnippet(ln);
      if (snippet) return { heading: snippet.slice(0, 48), fromNewHeading: false };
    }
  }
  return {};
}

function extractStampYmd(stamp: string | undefined, fallbackYear: string): string | null {
  if (!stamp) return null;
  const s = stamp.trim();
  const full = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (full) {
    return `${full[1]}-${full[2].padStart(2, "0")}-${full[3].padStart(2, "0")}`;
  }
  const md = s.match(/^(\d{1,2})\.(\d{1,2})(?:\s|$)/);
  if (md) {
    return `${fallbackYear}-${md[1].padStart(2, "0")}-${md[2].padStart(2, "0")}`;
  }
  return null;
}

/**
 * Pure diff engine: compares `prevProj` -> `nextProj` on `ymd` and updates `prevMap`
 * with automatic same-day net-zero cancelation (accidental clicks reverting to `baselineState`
 * vanish cleanly) while preserving previous days' entries untouched!
 * Cross-day text progress updates on an already-`doing` task (e.g. "排队中" -> "运行中")
 * also record a footprint on `ymd` (with same-day revert cancelation via `prevLeafText`).
 */
export function recordProjectDiffFootprints(
  prevProj: ProjectTask | undefined,
  nextProj: ProjectTask,
  prevMap: ProjectFootprintsMap,
  ymd: string,
  nowStamp: string
): ProjectFootprintsMap {
  const prevDayBucket = prevMap[ymd] || {};
  const prevEntry = prevDayBucket[nextProj.id];

  const nextItems: Record<string, ProjectLineFootprint> = prevEntry
    ? { ...prevEntry.items }
    : {};
  let nextNoteUpdate = prevEntry?.noteUpdate ? { ...prevEntry.noteUpdate } : undefined;
  const netZeroLineIds={...(prevEntry?.netZeroLineIds||{})};
  const removedLineIds={...(prevEntry?.removedLineIds||{})};
  let mutated = false;
  const markNetZero=(id:string)=>{netZeroLineIds[id]=Date.now();mutated=true;};
  const clearNetZero=(id:string)=>{if(id in netZeroLineIds){delete netZeroLineIds[id];mutated=true;}};

  const prevById = new Map<string, NoteLine>();
  if (prevProj) {
    for (const l of prevProj.lines) {
      prevById.set(l.id, l);
    }
  }

  const nowMs = Date.now();
  const ymdYear = ymd.slice(0, 4);
  const nextSeenIds = new Set<string>();
  nextProj.lines.forEach((line, idx) => {
    nextSeenIds.add(line.id);
    const prevLine = prevProj ? prevById.get(line.id) : undefined;
    const nextState = getEffectiveLineState(line);
    const prevState = prevProj ? getEffectiveLineState(prevLine) : "absent";
    const prevStage=stageStatus(prevLine),nextStage=stageStatus(line);
    const changedStage=prevState!==nextState||prevStage!==nextStage;
    const existing = nextItems[line.id];
    if(nextState!=="absent"&&line.id in removedLineIds){delete removedLineIds[line.id];mutated=true;}

    if (nextState === "absent") {
      // Line was cleared to empty text or is an image
      if (existing) {
        delete nextItems[line.id];
        mutated = true;
      }
      return;
    }

    const { fullLabel, leafText, ancestorPath } = splitLineBreadcrumb(nextProj.lines, idx);
    const origCreatedAt =
      (existing?.createdAt || line.createdAt || line.origin || "").trim() || undefined;
    const createdYmd = extractStampYmd(origCreatedAt, ymdYear);

    // A committed external observation (MCP) may already have materialized this
    // transition. Its original event time and sequence must survive re-observation.
    if (prevState !== nextState && existing?.state === nextState && existing.label === fullLabel && existing.leafText === leafText) {
      return;
    }
    if (changedStage) {
      const baseline: FootprintBaselineState = existing ? existing.baselineState : prevState;
      const prevLeaf=prevLine?cleanLineText(prevLine.html).replace(/^[•\-*\s]+/,"").trim():"";
      const baselineLeaf=existing?.prevLeafText??existing?.leafText??prevLeaf;
      const baselineTaskStatus=existing?existing.baselineTaskStatus:prevStage;
      const isReentered =
        typeof existing?.isReentered === "boolean"
          ? existing.isReentered
          : Boolean(baseline === "absent" && createdYmd && createdYmd < ymd);
      // Same-day net-zero check: if user cycled back to the exact baseline state at start of day, cancel!
      if (baseline !== "absent" && nextState === baseline && leafText===baselineLeaf &&
        (!baselineTaskStatus||baselineTaskStatus===nextStage)) {
        delete nextItems[line.id];
        markNetZero(line.id);
      } else {
        clearNetZero(line.id);
        nextItems[line.id] = {
          lineId: line.id,
          taskIdentity:true,
          baselineState: baseline,
          state: nextState as FootprintCurrentState,
          ...(baselineTaskStatus?{baselineTaskStatus}:{}),
          ...(nextStage?{taskStatus:nextStage}:{}),
          label: fullLabel,
          leafText,
          ...(baseline!=="absent"&&baselineLeaf!==leafText?{prevLeafText:baselineLeaf}:{}),
          ...(nextState==="todo"&&baseline===nextState&&baselineLeaf!==leafText?{textEdited:true}:{}),
          ancestorPath,
          ts: nowStamp,
          ...(origCreatedAt ? { createdAt: origCreatedAt } : {}),
          ...(isReentered ? { isReentered: true } : {}),
          updatedAtMs: nowMs
        };
        mutated = true;
      }
    } else if (existing) {
      // If this entry was created solely by a text update and the user reverted
      // the text back to start-of-day `prevLeafText`, net-zero cancel cleanly!
      if (
        existing.baselineState === nextState &&
        existing.state === nextState &&
        (!existing.baselineTaskStatus||existing.baselineTaskStatus===nextStage)&&
        existing.prevLeafText !== undefined &&
        leafText === existing.prevLeafText
      ) {
        delete nextItems[line.id];
        markNetZero(line.id);
        return;
      }
      // Status unchanged, but refresh label/timestamp if text or parent breadcrumb was refined
      const nextIsReentered =
        typeof existing.isReentered === "boolean"
          ? existing.isReentered
          : Boolean(existing.baselineState === "absent" && createdYmd && createdYmd < ymd);
      const needsMetaBackfill =
        (!existing.createdAt && Boolean(origCreatedAt)) ||
        (existing.isReentered === undefined && nextIsReentered);
      const leafChanged = existing.leafText !== leafText;
      if (
        existing.label !== fullLabel ||
        leafChanged ||
        existing.ancestorPath !== ancestorPath ||
        needsMetaBackfill
      ) {
        nextItems[line.id] = {
          ...existing,
          label: fullLabel,
          leafText,
          ...(leafChanged && existing.prevLeafText === undefined
            ? { prevLeafText: existing.leafText }
            : {}),
          ancestorPath,
          ...(leafChanged ? { ts: nowStamp } : {}),
          ...(origCreatedAt ? { createdAt: origCreatedAt } : {}),
          ...(nextIsReentered ? { isReentered: true } : {}),
          updatedAtMs: nowMs,
          seq: (existing.seq ?? 0) + 1
        };
        mutated = true;
      }
    } else if (prevState === nextState && prevLine) {
      // Same-day or cross-day text revision without status toggle (e.g. "排队中" -> "运行中",
      // or filling job IDs 109144-109147 on todo lines before marking doing):
      // preserve today's revision snapshot while keeping non-doing todo items tagged `textEdited: true`
      // so activity views don't falsely treat them as in-progress!
      const prevLeaf = cleanLineText(prevLine.html).replace(/^[•\-*\s]+/, "").trim();
      if (prevLeaf && leafText && prevLeaf !== leafText) {
        clearNetZero(line.id);
        nextItems[line.id] = {
          lineId: line.id,
          taskIdentity:true,
          baselineState: nextState,
          state: nextState as FootprintCurrentState,
          ...(prevStage?{baselineTaskStatus:prevStage}:{}),
          ...(nextStage?{taskStatus:nextStage}:{}),
          label: fullLabel,
          leafText,
          prevLeafText: prevLeaf,
          ancestorPath,
          ts: nowStamp,
          ...(nextState === "todo" ? { textEdited: true } : {}),
          ...(origCreatedAt ? { createdAt: origCreatedAt } : {}),
          updatedAtMs: nowMs,
          seq: 1
        };
        mutated = true;
      } else if(prevLeaf===leafText&&(nextState==="doing"||nextState==="done")&&
        (prevLine.doingAt!==line.doingAt||prevLine.doneAt!==line.doneAt)) {
        // A debounced commit can skip the intermediate click entirely.
        // Same state + same text is not a new daily accomplishment.
        markNetZero(line.id);
      }
    }
  });

  // A known old row that leaves the working outline is structural history,
  // not a retraction of an independently established result.
  for(const previous of prevProj?.lines||[]){
    if(nextSeenIds.has(previous.id)||getEffectiveLineState(previous)==="absent")continue;
    const todayNew=nextItems[previous.id]?.baselineState==="absent"&&
      extractStampYmd(previous.createdAt||previous.origin||"",ymdYear)===ymd;
    if(!todayNew){removedLineIds[previous.id]=nowMs;mutated=true;}
    clearNetZero(previous.id);
  }
  // Clean up lines deleted from `nextProj.lines`
  for (const existingId of Object.keys(nextItems)) {
    if (!nextSeenIds.has(existingId)) {
      delete nextItems[existingId];
      mutated = true;
    }
  }

  // Detect `## 任务笔记` (`notes`) updates
  const prevNotes = (prevProj?.notes || "").replace(/\r\n/g, "\n").trim();
  const nextNotes = (nextProj.notes || "").replace(/\r\n/g, "\n").trim();
  if (prevNotes !== nextNotes) {
    if (!nextNotes) {
      if (nextNoteUpdate) {
        nextNoteUpdate = undefined;
        mutated = true;
      }
    } else {
      const extracted = extractLatestNoteHeading(prevNotes, nextNotes, nextNoteUpdate);
      nextNoteUpdate = {
        ts: nowStamp,
        heading: extracted.heading,
        ...(extracted.fromNewHeading ? { fromNewHeading: true } : {}),
        updatedAtMs: nowMs
      };
      mutated = true;
    }
  }

  const nextTitle = nextProj.title || "未命名长任务";
  if (prevEntry && prevEntry.projectTitle !== nextTitle) {
    mutated = true;
  }

  if (!mutated) {
    return prevMap;
  }

  const nextDayBucket = { ...prevDayBucket };
  const hasAnyContent = Object.keys(nextItems).length > 0 || Boolean(nextNoteUpdate);
  if (hasAnyContent || prevEntry || Object.keys(netZeroLineIds).length||Object.keys(removedLineIds).length) {
    // When `prevEntry` existed and was net-zero cleared (`!hasAnyContent`), keep an empty items shell
    // with `updatedAtMs: nowMs` so `get_changes_since` still sees that `ymd`'s footprint changed!
    nextDayBucket[nextProj.id] = {
      projectId: nextProj.id,
      projectTitle: nextTitle,
      items: nextItems,
      ...(Object.keys(netZeroLineIds).length?{netZeroLineIds}:{}),
      ...(Object.keys(removedLineIds).length?{removedLineIds}:{}),
      ...(nextNoteUpdate ? { noteUpdate: nextNoteUpdate } : {}),
      updatedAtMs: nowMs
    };
  }

  const nextMap = { ...prevMap };
  if (Object.keys(nextDayBucket).length > 0) {
    nextMap[ymd] = nextDayBucket;
  } else {
    delete nextMap[ymd];
  }
  return nextMap;
}

/**
 * Capture pre-overwrite historical text revisions into `task-runs.json` whenever a task line
 * originating from an earlier calendar date has its text edited on Desktop.
 * Stores at most one pre-edit snapshot per `(projectId:lineId, prevDate)` so historical
 * day views can never be silently overwritten by later job-ID / status text edits.
 */
export function recordCrossDayLineRevisions(
  prevProj: ProjectTask | undefined,
  nextProj: ProjectTask,
  prevLedger: TaskRunLedger,
  todayYmd: string
): TaskRunLedger {
  if (!prevProj) return prevLedger;
  const prevById = new Map<string, NoteLine>();
  for (const l of prevProj.lines) {
    if (l.type !== "image") prevById.set(l.id, l);
  }
  const yearStr = todayYmd.slice(0, 4);
  let nextByLine: TaskRunLedger["byLine"] | null = null;
  const nowMs = Date.now();

  for (const nextLine of nextProj.lines) {
    if (nextLine.type === "image") continue;
    const prevLine = prevById.get(nextLine.id);
    if (!prevLine) continue;
    const prevText = cleanLineText(prevLine.html).replace(/^[•\-*\s]+/, "").trim();
    const nextText = cleanLineText(nextLine.html).replace(/^[•\-*\s]+/, "").trim();
    if (!prevText || !nextText || prevText === nextText) continue;

    const prevStamp =
      prevLine.updatedAt ||
      prevLine.doneAt ||
      prevLine.doingAt ||
      prevLine.createdAt ||
      prevLine.origin ||
      prevProj.createdAt;
    const prevDate = extractStampYmd(prevStamp, yearStr);
    if (!prevDate || prevDate >= todayYmd) continue;

    const records=nextByLine||prevLedger.byLine;
    const key=findLineRecordKey(records,nextProj.id,nextLine.id)||`${nextProj.id}:${nextLine.id}`;
    const existing=records[key];
    const existingRevs = existing?.revisions || [];
    if (existingRevs.some((r) => r.date === prevDate)) continue;

    if (!nextByLine) nextByLine = { ...prevLedger.byLine };
    nextByLine[key] = {
      projectId: existing?.projectId||nextProj.id,
      lineId: nextLine.id,
      ...(existing?.currentAttemptId ? { currentAttemptId: existing.currentAttemptId } : {}),
      attempts: existing?.attempts || [],
      revisions: [
        ...existingRevs,
        {
          date: prevDate,
          ts: (prevStamp || prevDate).trim(),
          text: prevText,
          recordedAtMs: nowMs
        }
      ]
    };
  }

  if (!nextByLine) return prevLedger;
  return {
    schemaVersion: 1,
    byLine: nextByLine
  };
}

export function matchesDayStamp(stamp: string | undefined, ymd: string): boolean {
  if (!stamp) return false;
  const s = stamp.trim().replace("T", " ");
  if (s.startsWith(ymd)) return true;
  const md = shortMD(ymd); // e.g. "11.27"
  if (s.startsWith(md + " ") || s === md) return true;
  return false;
}

export function extractTimeHHMM(stamp: string | undefined): string {
  if (!stamp) return "";
  const m = stamp.trim().match(/(\d{2}:\d{2})/);
  return m ? m[1] : "";
}

/**
 * Find an EXPLICIT dated section heading or structured timestamp header inside `proj.notes` matching `ymd`
 * (e.g. "### 2026-11-29 21:53 | qchen 环境配置", "**2026-11-29 21:53｜...**", or "2026-11-29 21:53 | ...").
 * Ordinary body paragraphs, bullet items, blockquotes, or fenced code blocks that merely mention a date
 * MUST NOT trigger a false-positive `noteUpdate`.
 */
function findNoteHeadingForDate(notes: string | undefined, ymd: string): { ts: string; heading: string } | null {
  if (!notes || !notes.trim()) return null;
  const [y, m, d] = ymd.split("-");
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Strictly accept:
  // 1) Full calendar date with year (YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD / YYYY年M月D日)
  // 2) Explicit Chinese month+day ("M月D日" / "M月D号")
  // 3) Legacy "M.D HH:mm" ONLY when paired with explicit HH:mm time (never bare section numbers like "3.1" or "4.4"!)
  const datePatterns = [
    `${esc(y)}[-./]0?${Number(m)}[-./]0?${Number(d)}(?![0-9.])`,
    `${esc(y)}年0?${Number(m)}月0?${Number(d)}[日号](?![0-9])`,
    `0?${Number(m)}月0?${Number(d)}[日号](?![0-9])`,
    `0?${Number(m)}[.\\-/]0?${Number(d)}\\s+(?:[01]?\\d|2[0-3]):[0-5]\\d(?![0-9])`
  ];
  const datePrefix = `(?:${datePatterns.join("|")})`;
  // 1. Markdown heading starting with explicit date
  const mdHeadingRe = new RegExp(`^#{1,4}\\s+(?:\\*\\*)?${datePrefix}`);
  // 2. Standalone bold date header line
  const boldHeaderRe = new RegExp(`^\\*\\*${datePrefix}.*\\*\\*$`);
  // 3. Explicit structured timestamp header at start of line
  const structuredTsRe = new RegExp(`^${esc(y)}[-./]0?${Number(m)}[-./]0?${Number(d)}\\s+(?:[01]?\\d|2[0-3]):[0-5]\\d\\s*[|｜·\\-—:：]`);

  const lines = notes.replace(/\r\n/g, "\n").split("\n");
  let fenceChar: "`" | "~" | null = null;
  let fenceLen = 0;
  const candidateLines: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!fenceChar) {
      const openMatch = trimmed.match(/^(`{3,}|~{3,})/);
      if (openMatch) {
        fenceChar = openMatch[1][0] as "`" | "~";
        fenceLen = openMatch[1].length;
        continue;
      }
    } else {
      const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(trimmed)) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }
    if (!trimmed) continue;
    candidateLines.push(trimmed);
  }

  for (let i = candidateLines.length - 1; i >= 0; i--) {
    const raw = candidateLines[i];
    if (!mdHeadingRe.test(raw) && !boldHeaderRe.test(raw) && !structuredTsRe.test(raw)) {
      continue;
    }
    const cleaned = raw
      .replace(/^#{1,4}\s*/, "")
      .replace(/\*+/g, "")
      .trim();
    const timeMatch = cleaned.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    const normTime = timeMatch ? `${timeMatch[1].padStart(2, "0")}:${timeMatch[2]}` : "";
    const titlePart = cleaned
      .replace(
        /^(?:20\d{2}[-./]\d{1,2}[-./]\d{1,2}|20\d{2}年\d{1,2}月\d{1,2}[日号]|\d{1,2}月\d{1,2}[日号]|\d{1,2}[.\-/]\d{1,2})(?:\s+\d{1,2}:\d{2})?(?:\s*[（(][^）)]*[）)])?\s*[|｜·\-—:：]?\s*/,
        ""
      )
      .trim();
    return {
      ts: normTime ? `${ymd} ${normTime}` : ymd,
      heading: (titlePart || cleaned).slice(0, 48)
    };
  }
  return null;
}

export type FootprintTsSource = "event" | "done" | "doing" | "updated" | "created";

export interface DisplayFootprintItem {
  lineId: string;
  /** Recorded state on `ymd` ("done" | "doing" | "todo" where "todo" with baseline "absent" means newly added or re-entered) */
  recordedState: FootprintCurrentState;
  isNewlyAdded: boolean;
  /** True when an older task (created before `ymd`) re-entered this project on `ymd` */
  isReentered?: boolean;
  /** Original creation timestamp when `liveLine.createdAt` is present */
  originalCreatedAt?: string;
  leafText: string;
  ancestorPath?: string;
  fullLabel: string;
  /** Present when the live line in the project has since been renamed or reparented */
  currentLeafText?: string;
  currentFullLabel?: string;
  timeHHMM: string;
  fullStamp: string;
  /** Exact source of `fullStamp` so fallback `updated`/`created` timestamps are clearly distinguished */
  tsSource: FootprintTsSource;
  /** True when `fullStamp` was inferred from `updatedAt` or `createdAt` because an exact state-change timestamp was absent */
  isFallbackTs?: boolean;
  /** Live NoteLine in `ProjectTask` if still present (enables bidirectional checkbox toggle!) */
  liveLine?: NoteLine;
}

export interface FootprintTreeRow {
  /** Unique row ID within this project group */
  rowId: string;
  /** Target `lineId` in `ProjectTask` when jumping or toggling */
  lineId?: string;
  /** Normalized tree depth (`0..MAX_INDENT`) inside the pruned project subtree */
  indent: number;
  /** Clean single-level text (never repeats parent prefixes) */
  text: string;
  /** True when this row is an unchanged parent/ancestor included once solely to group its active children */
  isContextParent: boolean;
  /** Present when `!isContextParent` (this specific node had a net change on `ymd`) */
  footprint?: DisplayFootprintItem;
  /** Live NoteLine in `ProjectTask` if present (enables bidirectional checkbox toggle) */
  liveLine?: NoteLine;
  /** Formatted ordered heading marker (e.g. "❶", "1.", "一、") when `liveLine.type === "numbered"` */
  orderedMarker?: string;
  /** Synthetic NoteLine passed to `computeOutlineTree` for Plan A tree guides */
  treeNodeLine: NoteLine;
}

export interface DayProjectFootprintGroup {
  projectId: string;
  projectTitle: string;
  archived: boolean;
  percent: number;
  doneCountToday: number;
  doingCountToday: number;
  addedCountToday: number;
  items: DisplayFootprintItem[];
  treeRows: FootprintTreeRow[];
  logsToday: Array<{ id: string; ts: string; timeHHMM: string; text: string }>;
  noteUpdate?: { ts: string; timeHHMM: string; heading?: string };
}

/**
 * Build the structured list of per-project footprint groups for `ymd`, fusing:
 * 1) Exact net-change records in `.flownote/footprints.json` (`dayBucket`)
 * 2) Automatic fallback timestamp inference from `projects` (so historical days before v2.1.8
 *    and external Markdown edits immediately appear without manual re-entry!)
 * 3) Deduplicated nested `treeRows` in natural outline order so shared parent tasks appear
 *    only ONCE as clean tree branches instead of repeating gray prefixes on every line.
 */
/** A calendar dot is evidence of an event, not proof that a job completed.
 * Share the timeline's saved day buckets, timestamp and dated-heading readers.
 * Avoid rendering full trees / parsing every outline as HTML for every calendar cell.
 * Unlike the verbose timeline, a bare project updatedAt is not evidence of a note edit.
 */
export function hasCalendarProjectEvent(ymd:string, projects:ProjectTask[], bucket?:Record<string,ProjectDayFootprintEntry>):boolean {
  return projects.some(p=>{
    const saved=bucket?.[p.id];
    if(saved?.noteUpdate || Object.values(saved?.items||{}).some(i=>{
      const live=p.lines.find(l=>l.id===i.lineId);
      return !i.isReentered && isTaskSnapshot(i,live?getEffectiveLineState(live)!=="absent":undefined);
    }))return true;
    if(p.logs?.length && resolvedProgressLogDays(p).has(ymd))return true;
    if(p.lines.some(l=>{
      if(getEffectiveLineState(l)==="absent"||saved?.items?.[l.id]||saved?.netZeroLineIds?.[l.id])return false;
      // Do not mistake a moved item's updatedAt for a new completion on its arrival date.
      const stamp=l.done?(l.doneAt||(!l.migratedFrom?l.updatedAt:undefined)):
        l.doing?(l.doingAt||(!l.migratedFrom?(l.updatedAt||l.createdAt):undefined)):
        !l.done&&!l.doing&&!matchesDayStamp(p.createdAt,ymd)?l.createdAt:undefined;
      return matchesDayStamp(stamp,ymd)&&!!cleanLineText(l.html);
    }))return true;
    return Boolean(findNoteHeadingForDate(p.notes,ymd));
  });
}
export function buildDayProjectFootprintGroups(
  ymd: string,
  projects: ProjectTask[],
  dayBucket?: Record<string, ProjectDayFootprintEntry>
): DayProjectFootprintGroup[] {
  const groups: DayProjectFootprintGroup[] = [];
  const ymdYear = ymd.slice(0, 4);

  for (const proj of projects) {
    const persisted = dayBucket?.[proj.id];
    const stats = computeProjectStats(proj.lines);
    const lineIndexById = new Map<string, number>();
    proj.lines.forEach((l, idx) => lineIndexById.set(l.id, idx));

    const displayItems: DisplayFootprintItem[] = [];
    const coveredLineIds = new Set<string>();

    // 1. Add persisted footprint items (strictly preserving historical snapshot text & ancestry!)
    if (persisted?.items) {
      for (const fp of Object.values(persisted.items)) {
        coveredLineIds.add(fp.lineId);
        const liveIdx = lineIndexById.get(fp.lineId);
        const liveLine = liveIdx !== undefined ? proj.lines[liveIdx] : undefined;
        if(!isTaskSnapshot(fp,liveLine?getEffectiveLineState(liveLine)!=="absent":undefined))continue;
        const freshCrumb =
          liveIdx !== undefined ? splitLineBreadcrumb(proj.lines, liveIdx) : null;

        // Strictly prefer historical snapshot saved at event time; only fall back to live breadcrumb if legacy snapshot is missing.
        const savedLeaf = (fp.leafText || "").trim();
        const savedAnc = (fp.ancestorPath || "").trim();
        const savedLabel = (fp.label || "").trim();
        let leafText = savedLeaf;
        let ancestorPath: string | undefined = savedAnc || undefined;
        let fullLabel = savedLabel;

        if (!leafText && savedLabel) {
          const parts = savedLabel.split(" › ").map((s) => s.trim()).filter(Boolean);
          leafText = parts[parts.length - 1] || savedLabel;
          if (!ancestorPath && parts.length > 1) {
            ancestorPath = parts.slice(0, -1).join(" › ");
          }
        }
        if (!leafText && freshCrumb) {
          leafText = freshCrumb.leafText;
          if (ancestorPath === undefined) ancestorPath = freshCrumb.ancestorPath;
        }
        if (!fullLabel) {
          fullLabel = ancestorPath ? `${ancestorPath} › ${leafText}` : leafText;
        }

        const currentLeafText =
          freshCrumb?.leafText && freshCrumb.leafText !== leafText
            ? freshCrumb.leafText
            : undefined;
        const currentFullLabel =
          freshCrumb?.fullLabel && freshCrumb.fullLabel !== fullLabel
            ? freshCrumb.fullLabel
            : undefined;

        const originalCreatedAt =
          fp.createdAt || liveLine?.createdAt || liveLine?.origin || undefined;
        const createdYmd = extractStampYmd(originalCreatedAt, ymdYear);
        const isReentered =
          typeof fp.isReentered === "boolean"
            ? fp.isReentered
            : Boolean(fp.baselineState === "absent" && createdYmd && createdYmd < ymd);

        displayItems.push({
          lineId: fp.lineId,
          recordedState: fp.state,
          isNewlyAdded: fp.baselineState === "absent" && fp.state === "todo" && !isReentered,
          ...(isReentered ? { isReentered: true } : {}),
          ...(originalCreatedAt ? { originalCreatedAt } : {}),
          leafText,
          ancestorPath,
          fullLabel,
          currentLeafText,
          currentFullLabel,
          timeHHMM: extractTimeHHMM(fp.ts),
          fullStamp: fp.ts,
          tsSource: "event",
          liveLine
        });
      }
    }

    // 2. Fallback scan of `proj.lines` timestamps for pre-v2.1.8 history or external file edits
    proj.lines.forEach((ln, idx) => {
      if (coveredLineIds.has(ln.id)||persisted?.netZeroLineIds?.[ln.id]) return;
      if (getEffectiveLineState(ln)==="absent" || ln.type === "image") return;
      const txt = cleanLineText(ln.html);
      if (!txt) return;

      const crumb = splitLineBreadcrumb(proj.lines, idx);
      const doneStamp = ln.doneAt || ln.updatedAt;
      const doingStamp = ln.doingAt || ln.updatedAt || ln.createdAt;
      if (
        ln.done &&
        (ln.doneAt ? matchesDayStamp(ln.doneAt, ymd) : matchesDayStamp(ln.updatedAt, ymd))
      ) {
        coveredLineIds.add(ln.id);
        const hasExactDone = Boolean(ln.doneAt);
        displayItems.push({
          lineId: ln.id,
          recordedState: "done",
          isNewlyAdded: false,
          leafText: crumb.leafText,
          ancestorPath: crumb.ancestorPath,
          fullLabel: crumb.fullLabel,
          timeHHMM: extractTimeHHMM(doneStamp),
          fullStamp: doneStamp || ymd,
          tsSource: hasExactDone ? "done" : "updated",
          ...(!hasExactDone ? { isFallbackTs: true } : {}),
          liveLine: ln
        });
      } else if (
        ln.doing &&
        !ln.done &&
        (ln.doingAt ? matchesDayStamp(ln.doingAt, ymd) : matchesDayStamp(doingStamp, ymd))
      ) {
        coveredLineIds.add(ln.id);
        const stamp = doingStamp || ymd;
        const tsSource = ln.doingAt ? "doing" : ln.updatedAt ? "updated" : "created";
        const isFallbackTs = tsSource !== "doing";
        displayItems.push({
          lineId: ln.id,
          recordedState: "doing",
          isNewlyAdded: false,
          leafText: crumb.leafText,
          ancestorPath: crumb.ancestorPath,
          fullLabel: crumb.fullLabel,
          timeHHMM: extractTimeHHMM(stamp),
          fullStamp: stamp,
          tsSource,
          ...(isFallbackTs ? { isFallbackTs: true } : {}),
          liveLine: ln
        });
      } else if (
        !ln.done &&
        !ln.doing &&
        matchesDayStamp(ln.createdAt, ymd) &&
        !matchesDayStamp(proj.createdAt, ymd)
      ) {
        coveredLineIds.add(ln.id);
        const stamp = ln.createdAt || ymd;
        displayItems.push({
          lineId: ln.id,
          recordedState: "todo",
          isNewlyAdded: true,
          leafText: crumb.leafText,
          ancestorPath: crumb.ancestorPath,
          fullLabel: crumb.fullLabel,
          timeHHMM: extractTimeHHMM(stamp),
          fullStamp: stamp,
          tsSource: "created",
          liveLine: ln
        });
      }
    });

    // Sort `displayItems` in natural project outline order so parent & sibling tasks stay together
    displayItems.sort((a, b) => {
      const idxA = lineIndexById.get(a.lineId) ?? 99999;
      const idxB = lineIndexById.get(b.lineId) ?? 99999;
      if (idxA !== idxB) return idxA - idxB;
      return a.fullStamp.localeCompare(b.fullStamp);
    });

    // Build deduplicated nested `treeRows`
    const itemByLineId = new Map<string, DisplayFootprintItem>();
    for (const it of displayItems) {
      itemByLineId.set(it.lineId, it);
    }

    const includedLiveIndices = new Set<number>();
    const orphanItems: DisplayFootprintItem[] = [];

    for (const it of displayItems) {
      const liveIdx = lineIndexById.get(it.lineId);
      if (liveIdx === undefined) {
        orphanItems.push(it);
        continue;
      }
      includedLiveIndices.add(liveIdx);
      // Walk up `proj.lines` to include each ancestor once so the branch hierarchy is complete
      const targetIndent = proj.lines[liveIdx]?.indent ?? 0;
      let neededIndent = targetIndent - 1;
      for (let p = liveIdx - 1; p >= 0 && neededIndent >= 0; p--) {
        const cand = proj.lines[p];
        if (cand.type === "image") break;
        const ind = cand.indent ?? 0;
        if (ind === neededIndent) {
          if (cleanLineText(cand.html).length > 0) {
            includedLiveIndices.add(p);
          }
          neededIndent = ind - 1;
        }
      }
    }

    const rawTreeRows: Omit<FootprintTreeRow, "treeNodeLine">[] = [];
    const sortedLiveIndices = Array.from(includedLiveIndices).sort((a, b) => a - b);
    for (const idx of sortedLiveIndices) {
      const ln = proj.lines[idx];
      if (!ln || ln.type === "image") continue;
      const fp = itemByLineId.get(ln.id);
      const liveText = cleanLineText(ln.html).replace(/^[•\-*\s]+/, "").trim();
      const text = fp?.leafText || liveText;
      if (!text) continue;
      rawTreeRows.push({
        rowId: ln.id,
        lineId: ln.id,
        indent: Math.max(0, ln.indent ?? 0),
        text,
        isContextParent: !fp,
        footprint: fp,
        liveLine: ln
      });
    }

    // Also deduplicate any historical/deleted items whose `lineId` is no longer in `proj.lines`
    if (orphanItems.length > 0) {
      const emittedVirtualPrefixes = new Set<string>();
      for (const it of orphanItems) {
        const segs = it.ancestorPath
          ? it.ancestorPath
              .split(" › ")
              .map((s) => s.trim())
              .filter(Boolean)
          : [];
        segs.forEach((seg, segIdx) => {
          const prefixKey = segs.slice(0, segIdx + 1).join(" › ");
          if (!emittedVirtualPrefixes.has(prefixKey)) {
            emittedVirtualPrefixes.add(prefixKey);
            rawTreeRows.push({
              rowId: `virt-anc:${prefixKey}`,
              indent: segIdx,
              text: seg,
              isContextParent: true
            });
          }
        });
        rawTreeRows.push({
          rowId: it.lineId,
          lineId: it.lineId,
          indent: segs.length,
          text: it.leafText,
          isContextParent: false,
          footprint: it
        });
      }
    }

    // Stack-based indent normalization: preserves exact parent/sibling relationships even if an empty ancestor was skipped
    const orderedNumbers = computeOrderedLineNumbers(proj.lines);
    const rootNumStyle = proj.rootNumberStyle ?? "arabic";
    const indentStack: Array<{ rawIndent: number; normIndent: number }> = [];
    const treeRows: FootprintTreeRow[] = rawTreeRows.map((r) => {
      while (
        indentStack.length > 0 &&
        indentStack[indentStack.length - 1].rawIndent >= r.indent
      ) {
        indentStack.pop();
      }
      const normIndent =
        indentStack.length === 0
          ? 0
          : indentStack[indentStack.length - 1].normIndent + 1;
      indentStack.push({ rawIndent: r.indent, normIndent });

      const isNumbered = r.liveLine?.type === "numbered";
      const isNumberedTodo = Boolean(r.liveLine?.type === "todo" && r.liveLine?.numberStyle);
      const orderedMarker =
        isNumbered || isNumberedTodo
          ? formatOrderedMarker(
              orderedNumbers.get(r.liveLine!.id) ?? 1,
              r.liveLine!.numberStyle || rootNumStyle
            )
          : undefined;
      const isTodo = r.liveLine
        ? r.liveLine.type === "todo"
        : Boolean(r.footprint);
      const isDone = r.liveLine
        ? Boolean(r.liveLine.done)
        : r.footprint?.recordedState === "done";
      const isDoing = r.liveLine
        ? Boolean(r.liveLine.doing && !r.liveLine.done)
        : r.footprint?.recordedState === "doing";

      const treeNodeLine: NoteLine = {
        id: r.rowId,
        type: isNumbered ? "numbered" : isTodo ? "todo" : "bullet",
        done: isNumbered ? false : isDone,
        doing: isNumbered ? false : isDoing,
        indent: normIndent,
        html: r.text
      };

      return {
        ...r,
        indent: normIndent,
        orderedMarker,
        treeNodeLine
      };
    });

    // 3. Progress logs recorded on `ymd`
    const logsToday = (proj.logs || [])
      .filter((lg) => matchesDayStamp(lg.ts, ymd))
      .map((lg) => ({
        id: lg.id,
        ts: lg.ts,
        timeHHMM: extractTimeHHMM(lg.ts),
        text: lg.text.trim()
      }));

    // 4. Project notes updated on `ymd`
    let noteUpdate: DayProjectFootprintGroup["noteUpdate"];
    if (persisted?.noteUpdate) {
      noteUpdate = {
        ts: persisted.noteUpdate.ts,
        timeHHMM: extractTimeHHMM(persisted.noteUpdate.ts),
        heading: persisted.noteUpdate.heading
      };
    } else {
      const datedHeading = findNoteHeadingForDate(proj.notes, ymd);
      if (datedHeading) {
        noteUpdate = {
          ts: datedHeading.ts,
          timeHHMM: extractTimeHHMM(datedHeading.ts),
          heading: datedHeading.heading
        };
      } else if (
        matchesDayStamp(proj.updatedAt, ymd) &&
        proj.notes &&
        proj.notes.trim().length > 0 &&
        displayItems.length === 0 &&
        logsToday.length === 0
      ) {
        const fallbackH = extractLatestNoteHeading("", proj.notes).heading;
        noteUpdate = {
          ts: proj.updatedAt || ymd,
          timeHHMM: extractTimeHHMM(proj.updatedAt),
          heading: fallbackH
        };
      }
    }

    if (displayItems.length > 0 || logsToday.length > 0 || noteUpdate) {
      let doneCountToday = 0;
      let doingCountToday = 0;
      let addedCountToday = 0;
      for (const it of displayItems) {
        if (it.recordedState === "done") doneCountToday += 1;
        else if (it.recordedState === "doing") doingCountToday += 1;
        else addedCountToday += 1;
      }
      groups.push({
        projectId: proj.id,
        projectTitle: proj.title || persisted?.projectTitle || "未命名长任务",
        archived: proj.archived,
        percent: stats.percent,
        doneCountToday,
        doingCountToday,
        addedCountToday,
        items: displayItems,
        treeRows,
        logsToday,
        noteUpdate
      });
    }
  }

  return groups;
}

/** Extract all date buckets belonging to a single project/topic for safe trash backup */
export function extractProjectFootprintSlice(
  footprints: ProjectFootprintsMap,
  projectId: string
): Record<string, ProjectDayFootprintEntry> {
  const slice: Record<string, ProjectDayFootprintEntry> = {};
  for (const [dKey, bucket] of Object.entries(footprints || {})) {
    if (bucket && projectId in bucket && bucket[projectId]) {
      slice[dKey] = bucket[projectId];
    }
  }
  return slice;
}

/** Remove one project/topic from all date buckets without touching any other project */
export function removeProjectFromFootprints(
  footprints: ProjectFootprintsMap,
  projectId: string
): { next: ProjectFootprintsMap; changed: boolean } {
  let changed = false;
  const next: ProjectFootprintsMap = {};
  for (const [dKey, bucket] of Object.entries(footprints || {})) {
    if (bucket && projectId in bucket) {
      changed = true;
      const nextBucket = { ...bucket };
      delete nextBucket[projectId];
      if (Object.keys(nextBucket).length > 0) {
        next[dKey] = nextBucket;
      }
    } else if (bucket) {
      next[dKey] = bucket;
    }
  }
  return { next: changed ? next : footprints, changed };
}

/** Merge a restored project/topic's saved footprint slice back into the map without overwriting other projects */
export function mergeProjectFootprintSlice(
  footprints: ProjectFootprintsMap,
  targetId: string,
  slice: Record<string, ProjectDayFootprintEntry>
): ProjectFootprintsMap {
  const entries = Object.entries(slice || {});
  if (entries.length === 0) return footprints;
  const next: ProjectFootprintsMap = { ...(footprints || {}) };
  for (const [dKey, fp] of entries) {
    if (!fp) continue;
    next[dKey] = {
      ...(next[dKey] || {}),
      [targetId]: { ...fp, projectId: targetId }
    };
  }
  return next;
}

