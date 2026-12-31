import { autoJob, currentEvidence, hasTerminalReceipt, jobMismatch, excludedNumber, findLineRecordKey, hasIndependentRunEvidence } from "../../../packages/mcp-server/src/jobEvidence";
import { stripHtml as plainText } from "./utils";
import type { NoteLine, TaskLineRunRecord, TaskRunAttempt, TaskRunLedger, TaskRunStatus, TaskStatusKey } from "./types";

export interface TaskStatusSpec {
  id: TaskStatusKey;
  label: string;
  short: string;
  color: string;
  glow: string;
  bgLight: string;
  bgDark: string;
  washLight: string;
  washDark: string;
}

export const TASK_STATUS_ORDER: TaskStatusKey[] = [
  "not_started",
  "queued",
  "running",
  "succeeded",
  "failed",
  "canceled"
];

export const TASK_STATUS_SPECS: Record<TaskStatusKey, TaskStatusSpec> = {
  not_started: {
    id: "not_started",
    label: "未开始",
    short: "未开始",
    color: "#7e8a9a",
    glow: "rgba(126,138,154,0.24)",
    bgLight: "rgba(126,138,154,0.12)",
    bgDark: "rgba(148,163,184,0.2)",
    washLight: "rgba(126,138,154,0.13)",
    washDark: "rgba(148,163,184,0.22)"
  },
  queued: {
    id: "queued",
    label: "排队中",
    short: "排队中",
    color: "#5b6ee1",
    glow: "rgba(91,110,225,0.34)",
    bgLight: "rgba(91,110,225,0.12)",
    bgDark: "rgba(91,110,225,0.24)",
    washLight: "rgba(91,110,225,0.14)",
    washDark: "rgba(91,110,225,0.28)"
  },
  running: {
    id: "running",
    label: "进行中",
    short: "进行中",
    color: "#d98218",
    glow: "rgba(217,130,24,0.34)",
    bgLight: "rgba(217,130,24,0.13)",
    bgDark: "rgba(217,130,24,0.24)",
    washLight: "rgba(217,130,24,0.15)",
    washDark: "rgba(217,130,24,0.28)"
  },
  succeeded: {
    id: "succeeded",
    label: "已完成",
    short: "已完成",
    color: "#1f9d55",
    glow: "rgba(31,157,85,0.34)",
    bgLight: "rgba(31,157,85,0.13)",
    bgDark: "rgba(31,157,85,0.24)",
    washLight: "rgba(31,157,85,0.14)",
    washDark: "rgba(31,157,85,0.28)"
  },
  failed: {
    id: "failed",
    label: "失败/阻塞",
    short: "阻塞",
    color: "#d64545",
    glow: "rgba(214,69,69,0.32)",
    bgLight: "rgba(214,69,69,0.12)",
    bgDark: "rgba(214,69,69,0.24)",
    washLight: "rgba(214,69,69,0.14)",
    washDark: "rgba(214,69,69,0.28)"
  },
  canceled: {
    id: "canceled",
    label: "已取消",
    short: "已取消",
    color: "#76808d",
    glow: "rgba(118,128,141,0.28)",
    bgLight: "rgba(118,128,141,0.14)",
    bgDark: "rgba(118,128,141,0.26)",
    washLight: "rgba(118,128,141,0.15)",
    washDark: "rgba(118,128,141,0.26)"
  }
};

export const TASK_STATUS_OPTIONS: TaskStatusSpec[] = TASK_STATUS_ORDER.map(
  (k) => TASK_STATUS_SPECS[k]
);

export function isTaskStatusKey(raw: unknown): raw is TaskStatusKey {
  return (
    raw === "not_started" ||
    raw === "queued" ||
    raw === "running" ||
    raw === "succeeded" ||
    raw === "failed" ||
    raw === "canceled"
  );
}

export function getTaskStatusSpec(status: TaskRunStatus | TaskStatusKey | undefined): TaskStatusSpec {
  if (status && isTaskStatusKey(status)) {
    return TASK_STATUS_SPECS[status];
  }
  return {
    id: "not_started",
    label: status === "unknown" ? "未知" : "未开始",
    short: status === "unknown" ? "未知" : "未开始",
    color: "#64748b",
    glow: "rgba(100,116,139,0.24)",
    bgLight: "rgba(100,116,139,0.12)",
    bgDark: "rgba(100,116,139,0.22)",
    washLight: "rgba(100,116,139,0.12)",
    washDark: "rgba(100,116,139,0.22)"
  };
}

/**
 * Resolve the effective unified 6-state status of an outline line (`todo`, `numbered`, etc.),
 * staying 100% backward-compatible with legacy `[ ]` / `[-]` / `[x]` lines and `task-runs.json`.
 */
export function resolveLineTaskStatus(
  line: NoteLine,
  latestRun?: TaskRunAttempt | null
): TaskStatusKey {
  if (line.taskStatus && isTaskStatusKey(line.taskStatus)) {
    return line.taskStatus;
  }

  const runStatus =
    latestRun && isTaskStatusKey(latestRun.status) ? latestRun.status : undefined;

  if (line.type === "todo") {
    if (line.done) return "succeeded";
    if (line.doing) {
      if (runStatus === "queued" || runStatus === "failed") return runStatus;
      return "running";
    }
    if (runStatus === "canceled" || runStatus === "failed" || runStatus === "queued") {
      return runStatus;
    }
    return "not_started";
  }

  // Pure ordered (`numbered`) or other outline rows
  if (runStatus) return runStatus;
  if (line.done) return "succeeded";
  if (line.doing) return "running";
  return "not_started";
}

/**
 * Apply a unified 6-state status directly onto any outline line (`todo` or `numbered`),
 * keeping legacy `done` / `doing` / `doneAt` / `doingAt` fields and `taskStatus` in exact sync.
 */
export function applyLineTaskStatus(
  line: NoteLine,
  status: TaskStatusKey,
  nowStamp: string,
  trackLifecycle = true
): NoteLine {
  const lifecyclePatch = trackLifecycle
    ? {
        createdAt: line.createdAt || line.origin || nowStamp,
        updatedAt: nowStamp
      }
    : {};

  if (status === "not_started") {
    return {
      ...line,
      ...lifecyclePatch,
      done: false,
      doing: false,
      taskStatus: line.type === "todo" ? undefined : "not_started",
      doingAt: undefined,
      doneAt: undefined
    };
  }

  if (status === "succeeded") {
    return {
      ...line,
      ...lifecyclePatch,
      done: true,
      doing: false,
      taskStatus: "succeeded",
      doingAt: undefined,
      doneAt: line.done && line.doneAt ? line.doneAt : nowStamp
    };
  }

  if (status === "canceled") {
    return {
      ...line,
      ...lifecyclePatch,
      done: false,
      doing: false,
      taskStatus: "canceled",
      doingAt: undefined,
      doneAt: undefined
    };
  }

  // queued | running | failed -> actively in-flight (`doing: true`)
  return {
    ...line,
    ...lifecyclePatch,
    done: false,
    doing: true,
    taskStatus: status,
    doingAt: line.doing && line.doingAt ? line.doingAt : nowStamp,
    doneAt: undefined
  };
}

function findParentIndex(lines: NoteLine[], childIdx: number): number {
  const child = lines[childIdx];
  if (!child || child.type === "image") return -1;
  const childIndent = child.indent ?? 0;
  if (childIndent <= 0) return -1;
  for (let i = childIdx - 1; i >= 0; i--) {
    const cur = lines[i];
    if (cur.type === "image") continue;
    if ((cur.indent ?? 0) < childIndent) return i;
  }
  return -1;
}

function findDirectChildIndices(lines: NoteLine[], parentIdx: number): number[] {
  const parent = lines[parentIdx];
  if (!parent || parent.type === "image") return [];
  const parentIndent = parent.indent ?? 0;
  const children: number[] = [];
  for (let i = parentIdx + 1; i < lines.length; i++) {
    const cur = lines[i];
    if (cur.type === "image") continue;
    const ind = cur.indent ?? 0;
    if (ind <= parentIndent) break;
    if (findParentIndex(lines, i) === parentIdx) {
      children.push(i);
    }
  }
  return children;
}

function isTrackableRollupChild(line: NoteLine, resolvedStatus: TaskStatusKey): boolean {
  if (line.type === "image") return false;
  if (resolvedStatus === "canceled") return false;
  if (line.type === "todo" || line.type === "numbered") return true;
  // Pure bullet/plain commentary lines only participate if explicitly assigned a task status
  return resolvedStatus !== "not_started";
}

/**
 * Explicitly marking a row complete also completes trackable descendants.
 * Other status selections affect only the selected row. Do not reset completed
 * descendants when reopening a parent, resurrect canceled rows, or mark plain notes.
 * This is a UI action, never a side-effect of importing old data / job receipts.
 */
export function applyExplicitOutlineStatus(
  lines:NoteLine[],lineId:string,status:TaskStatusKey,stamp:string,
  latestRunByLineId?:Map<string,TaskRunAttempt>, defaultCreatedAt?:string, trackLifecycle=true
):NoteLine[]{
  const idx=lines.findIndex(l=>l.id===lineId&&l.type!=="image");
  if(idx<0)return lines;
  const selected=lines[idx],indent=selected.indent??0;
  const result=lines.slice();
  const apply=(l:NoteLine)=>applyLineTaskStatus(trackLifecycle?{...l,createdAt:l.createdAt||l.origin||defaultCreatedAt||stamp}:l,status,stamp,trackLifecycle);
  if(status!=="succeeded"||resolveLineTaskStatus(selected,latestRunByLineId?.get(selected.id))!=="succeeded"||!selected.done||selected.doing)result[idx]=apply(selected);
  if(status!=="succeeded")return result;
  for(let i=idx+1;i<lines.length;i++){
    const l=lines[i];
    if(l.type==="image")continue;
    if((l.indent??0)<=indent)break;
    const st=resolveLineTaskStatus(l,latestRunByLineId?.get(l.id));
    if(!isTrackableRollupChild(l,st)||st==="succeeded")continue;
    result[i]=apply(l);
  }
  return result;
}

/** A roll-up updates the outline and its footprints. It is never an event for a
 * numbered attempt, including a manually registered failure without a receipt. */
export function shouldSyncOutlineObservation(
  lines:NoteLine[], _selectedId:string, changedId:string,status:TaskStatusKey,
  existing?:TaskRunAttempt,_explicitCompletion=false
):boolean {
  const changed=lines.find(l=>l.id===changedId);
  return Boolean(changed && existing && !existing.jobId && existing.status!==status &&
    !hasIndependentRunEvidence(existing));
}

export interface RolledUpParentChange {
  lineId: string;
  prevStatus: TaskStatusKey;
  nextStatus: TaskStatusKey;
}

export function collectRolledUpParentChanges(
  beforeLines: NoteLine[],
  afterLines: NoteLine[],
  skipLineId?: string | null,
  latestRunByLineId?: Map<string, TaskRunAttempt>,
  statusOverrides?: Record<string, TaskStatusKey>
): RolledUpParentChange[] {
  const beforeById = new Map<string, NoteLine>();
  for (const l of beforeLines) beforeById.set(l.id, l);
  const out: RolledUpParentChange[] = [];
  for (const after of afterLines) {
    if (after.type === "image") continue;
    if (skipLineId && after.id === skipLineId) continue;
    const before = beforeById.get(after.id);
    if (!before) continue;
    const latestRun = latestRunByLineId?.get(after.id);
    const prevStatus =
      statusOverrides && Object.prototype.hasOwnProperty.call(statusOverrides, before.id)
        ? statusOverrides[before.id]
        : resolveLineTaskStatus(before, latestRun);
    const nextStatus = resolveLineTaskStatus(after, latestRun);
    if (prevStatus !== nextStatus) {
      out.push({ lineId: after.id, prevStatus, nextStatus });
    }
  }
  return out;
}

/**
 * Bottom-up parent-child task status rollup for multi-level outlines:
 * 1. If all active (non-canceled) direct children are `succeeded`, parent automatically becomes `succeeded`.
 * 2. If any active direct child is `running`, parent automatically becomes `running` (including flipping a `succeeded` parent back to `running`).
 * 3. If a parent is currently `succeeded` and has any non-succeeded active child (e.g. reopened to `running`/`queued`/`failed`/`not_started` or newly added subtask),
 *    parent automatically reverts to `running`.
 *
 * When `prevLines` is provided, rollup scopes strictly to ancestors of lines whose existence,
 * indentation, or status changed in this edit (plus any `forceAffectedLineIds`) so untouched historical sections never get noisy timestamps.
 */
export function rollupParentTaskStatuses(
  nextLines: NoteLine[],
  nowStamp: string,
  opts?: {
    prevLines?: NoteLine[];
    skipLineId?: string | null;
    defaultCreatedAt?: string;
    latestRunByLineId?: Map<string, TaskRunAttempt>;
    forceAffectedLineIds?: string[];
    statusOverrides?: Record<string, TaskStatusKey>;
  }
): NoteLine[] {
  if (nextLines.length === 0) return nextLines;
  const skipLineId = opts?.skipLineId || null;
  const latestRunByLineId = opts?.latestRunByLineId;
  const statusOverrides = opts?.statusOverrides;
  const resolveEffectiveStatus = (line: NoteLine): TaskStatusKey => {
    if (statusOverrides && Object.prototype.hasOwnProperty.call(statusOverrides, line.id)) {
      return statusOverrides[line.id];
    }
    return resolveLineTaskStatus(line, latestRunByLineId?.get(line.id));
  };

  // Determine which parent indices need re-evaluation
  let affectedParents: Set<number> | null = null;
  if (opts?.prevLines) {
    affectedParents = new Set<number>();
    const prevById = new Map<string, { line: NoteLine; idx: number; parentId: string | null }>();
    opts.prevLines.forEach((l, i) => {
      const pIdx = findParentIndex(opts.prevLines!, i);
      prevById.set(l.id, { line: l, idx: i, parentId: pIdx >= 0 ? opts.prevLines![pIdx].id : null });
    });

    const nextIndexById = new Map<string, number>();
    nextLines.forEach((l, i) => nextIndexById.set(l.id, i));

    const markAncestors = (startIdx: number) => {
      let cur = startIdx;
      while (cur >= 0) {
        affectedParents!.add(cur);
        cur = findParentIndex(nextLines, cur);
      }
    };

    if (opts.forceAffectedLineIds && opts.forceAffectedLineIds.length > 0) {
      for (const lid of opts.forceAffectedLineIds) {
        const idx = nextIndexById.get(lid);
        if (idx !== undefined) {
          const pIdx = findParentIndex(nextLines, idx);
          if (pIdx >= 0) markAncestors(pIdx);
        }
      }
    }

    // Lines that were added, moved under a new parent, changed indent, or changed status
    nextLines.forEach((cur, i) => {
      if (cur.type === "image") return;
      const prevInfo = prevById.get(cur.id);
      const curParentIdx = findParentIndex(nextLines, i);
      const curParentId = curParentIdx >= 0 ? nextLines[curParentIdx].id : null;
      const changed =
        !prevInfo ||
        prevInfo.parentId !== curParentId ||
        (prevInfo.line.indent ?? 0) !== (cur.indent ?? 0) ||
        prevInfo.line.type !== cur.type ||
        prevInfo.line.done !== cur.done ||
        Boolean(prevInfo.line.doing) !== Boolean(cur.doing) ||
        prevInfo.line.taskStatus !== cur.taskStatus ||
        Boolean(statusOverrides && Object.prototype.hasOwnProperty.call(statusOverrides, cur.id));

      if (changed) {
        if (curParentIdx >= 0) markAncestors(curParentIdx);
        if (prevInfo?.parentId) {
          const oldPIdx = nextIndexById.get(prevInfo.parentId);
          if (oldPIdx !== undefined) markAncestors(oldPIdx);
        }
      }
    });

    // Lines that were deleted -> mark their former parents if still present
    for (const [id, prevInfo] of prevById.entries()) {
      if (!nextIndexById.has(id) && prevInfo.parentId) {
        const oldPIdx = nextIndexById.get(prevInfo.parentId);
        if (oldPIdx !== undefined) markAncestors(oldPIdx);
      }
    }

    if (affectedParents.size === 0) return nextLines;
  }

  let result = nextLines;
  let mutated = false;

  // Sweep bottom-up so child rollups propagate cleanly to grandparents and root headings
  for (let i = result.length - 1; i >= 0; i--) {
    if (affectedParents && !affectedParents.has(i)) continue;
    const parent = result[i];
    if (!parent || parent.type === "image") continue;
    if (skipLineId && parent.id === skipLineId) continue;

    const childIndices = findDirectChildIndices(result, i);
    if (childIndices.length === 0) continue;

    const activeChildStatuses: TaskStatusKey[] = [];
    for (const cIdx of childIndices) {
      const childLine = result[cIdx];
      const st = resolveEffectiveStatus(childLine);
      if (isTrackableRollupChild(childLine, st)) {
        activeChildStatuses.push(st);
      }
    }
    if (activeChildStatuses.length === 0) continue;

    const curParentStatus = resolveEffectiveStatus(parent);
    if(curParentStatus==="canceled")continue;
    let desiredStatus: TaskStatusKey | null = null;

    if (activeChildStatuses.every((st) => st === "succeeded")) {
      if (curParentStatus !== "succeeded") {
        desiredStatus = "succeeded";
      }
    } else if (activeChildStatuses.some((st) => st === "running")) {
      if (curParentStatus !== "running") {
        desiredStatus = "running";
      }
    } else if (curParentStatus === "succeeded") {
      // A completed parent now has at least one incomplete active child (e.g. newly added task or reopened child)
      desiredStatus = "running";
    }

    const needsFieldRepair =
      (desiredStatus === "running" && (parent.done || !parent.doing || parent.taskStatus !== "running")) ||
      (desiredStatus === "succeeded" && (!parent.done || parent.doing || parent.taskStatus !== "succeeded"));

    if (desiredStatus && (desiredStatus !== curParentStatus || needsFieldRepair)) {
      if (!mutated) {
        result = result.slice();
        mutated = true;
      }
      result[i] = applyLineTaskStatus(
        {
          ...parent,
          createdAt: parent.createdAt || parent.origin || opts?.defaultCreatedAt || nowStamp
        },
        desiredStatus,
        nowStamp,
        true
      );
      // Ensure ancestors of this newly updated parent are also evaluated as we continue upward
      if (affectedParents) {
        let anc = findParentIndex(result, i);
        while (anc >= 0) {
          affectedParents.add(anc);
          anc = findParentIndex(result, anc);
        }
      }
    }
  }

  return result;
}

export interface TaskRunAttemptEditPatch {
  status: TaskStatusKey;
  jobId?: string;
  summary?: string;
  startedAt?: string;
}

type LiveOutlines=readonly {id:string;lines:NoteLine[]}[];
export function findTaskRunLedgerKey(
  ledger: TaskRunLedger,
  projectId: string,
  lineId: string, projects?: LiveOutlines
): string | null {
  const key=findLineRecordKey(ledger.byLine,projectId,lineId);
  if(!key || !projects || ledger.byLine[key].projectId===projectId) return key||null;
  // A stable ID in another live outline is not sufficient to attach its ledger.
  const live=projects.filter(p=>p.lines.some(l=>l.id===lineId));
  const origin=live[0]?.lines.find(l=>l.id===lineId)?.migratedFrom;
  return live.length===1 && live[0].id===projectId && origin?.startsWith("project:") ? key : null;
}

export interface RecordTaskRunInput {
  jobId?: string;
  cluster?: string;
  arrayIndex?: string;
  status: TaskStatusKey;
  summary?: string;
  receipt?: string;
  startedAt?: string;
  endedAt?: string;
  source?: "ui_click" | "mcp_receipt" | "manual_edit";
  attemptIdGenerator?: () => string;
}

function buildSubmissionKey(jobId?: string, cluster?: string, arrayIndex?: string): string | undefined {
  const j = (jobId || "").trim();
  if (!j) return undefined;
  return `${(cluster || "").trim().toLowerCase()}|${j}|${(arrayIndex || "").trim()}`;
}

/**
 * Record a desktop task status change into `task-runs.json` without creating bogus duplicate
 * submissions or fabricating 0-minute durations:
 * - Same submission (`jobId` + compatible `cluster`/`arrayIndex`, or same-day active attempt without jobId)
 *   merges status transitions into a single attempt's `statusHistory` instead of spawning 4 separate runs.
 * - Direct completion/failure/cancel clicks NEVER fabricate `startedAt = nowStamp`; they inherit a prior
 *   real `startedAt` if present, or leave `startedAt` undefined so duration stays honestly unknown.
 * - Strictly monotonic `recordedAtMs` and `seq` guarantee stable same-minute ordering (e.g. run -> reset).
 */
export function recordTaskRunInLedger(
  prevLedger: TaskRunLedger,
  projectId: string,
  lineId: string,
  patch: RecordTaskRunInput,
  nowStamp: string,
  nowMs: number,
  todayYmd: string, projects?:LiveOutlines
): { nextLedger: TaskRunLedger; attemptId: string; merged: boolean } {
  const key = findTaskRunLedgerKey(prevLedger, projectId, lineId,projects) || `${projectId}:${lineId}`;
  const existing = prevLedger.byLine[key] || {
    projectId,
    lineId,
    attempts: []
  };
  const attempts = [...existing.attempts];
  const prevMaxMs = attempts.reduce((mx, a) => {
    const histMax = (a.statusHistory || []).reduce((hm, h) => Math.max(hm, h.recordedAtMs || 0), 0);
    return Math.max(mx, a.recordedAtMs || 0, histMax);
  }, 0);
  const prevMaxSeq = attempts.reduce((mx, a) => {
    const histMax = (a.statusHistory || []).reduce((hm, h) => Math.max(hm, h.seq || 0), 0);
    return Math.max(mx, a.seq || 0, histMax);
  }, 0);
  const safeMs = Math.max(nowMs, prevMaxMs + 1);
  const nextSeq = prevMaxSeq + 1;

  const cleanJobId = patch.jobId?.trim() || undefined;
  const cleanCluster = patch.cluster?.trim() || undefined;
  const cleanArrayIndex = patch.arrayIndex?.trim() || undefined;
  const cleanReceipt = patch.receipt?.trim() || undefined;
  const cleanSummary = patch.summary?.trim() || undefined;
  const source = patch.source || "ui_click";
  const isTerminal =
    patch.status === "succeeded" || patch.status === "failed" || patch.status === "canceled";
  const isActiveStart = patch.status === "queued" || patch.status === "running";

  // Find a matching existing attempt for the same submission (search from newest backward)
  let matchIdx = -1;
  for (let i = attempts.length - 1; i >= 0; i--) {
    const a = attempts[i];
    const aJob = a.jobId?.trim() || undefined;
    const aCluster = a.cluster?.trim() || undefined;
    const aArr = a.arrayIndex?.trim() || undefined;

    if (cleanJobId && aJob) {
      if (aJob !== cleanJobId) continue;
      if (cleanCluster && aCluster && cleanCluster.toLowerCase() !== aCluster.toLowerCase()) continue;
      if (cleanArrayIndex && aArr && cleanArrayIndex !== aArr) continue;
      matchIdx = i;
      break;
    }
    if (!cleanJobId && !aJob && a.occurredDate === todayYmd) {
      // Same-day anonymous UI transitions belong to the same attempt (e.g. running -> reset/done in same minute)
      matchIdx = i;
      break;
    }
  }

  const historyEvent = {
    status: patch.status,
    ts: nowStamp,
    at: nowStamp,
    occurredDate: todayYmd,
    receipt: cleanReceipt,
    ...(patch.startedAt?.trim() ? { startedAt: patch.startedAt.trim() } : isActiveStart ? { startedAt: nowStamp } : {}),
    ...(isTerminal ? { endedAt: patch.endedAt?.trim() || nowStamp } : {}),
    recordedAtMs: safeMs,
    seq: nextSeq,
    source,
    ...(cleanSummary ? { summary: cleanSummary } : {})
  };

  if (matchIdx >= 0) {
    const target = attempts[matchIdx];
    const prevHistory =
      target.statusHistory && target.statusHistory.length > 0
        ? [...target.statusHistory]
        : [
            {
              status: target.status,
              ts: target.endedAt || target.startedAt || target.recordedAt || nowStamp,
              recordedAtMs: target.recordedAtMs || safeMs - 1,
              seq: target.seq || 1,
              source: target.source || "ui_click",
              ...(target.summary ? { summary: target.summary } : {})
            }
          ];
    const lastHist = prevHistory[prevHistory.length - 1];
    prevHistory[prevHistory.length - 1] = { ...lastHist, startedAt: target.startedAt,
      endedAt: target.endedAt, artifactStatus: target.artifactStatus, receipt: target.receipt,
      occurredDate: lastHist.occurredDate || lastHist.ts?.slice(0, 10) || target.occurredDate };
    // Checkbox progress remains in Markdown. A click cannot supersede an independent receipt.
    if (source === "ui_click" && hasIndependentRunEvidence(target)) {
      return { nextLedger: prevLedger, attemptId: target.attemptId, merged: true };
    }
    const isExactDupStatus =
      lastHist &&
      lastHist.status === patch.status &&
      (lastHist.summary || "") === (cleanSummary || "") &&
      (cleanReceipt ? target.receipt === cleanReceipt : true);
    if (!isExactDupStatus) {
      prevHistory.push(historyEvent);
    }

    const nextStartedAt =
      patch.startedAt?.trim() ||
      target.startedAt ||
      (isActiveStart ? nowStamp : undefined);
    const nextEndedAt = isTerminal
      ? patch.endedAt?.trim() || (target.status === patch.status ? target.endedAt : undefined) || nowStamp
      : undefined;
    const nextArtifactStatus = currentEvidence({ ...target, status: patch.status }).artifactStatus;
    const updated: TaskRunAttempt = {
      ...target, occurredDate: todayYmd, source,
      ...(cleanJobId ? { jobId: cleanJobId } : {}),
      ...(cleanCluster ? { cluster: cleanCluster } : {}),
      ...(cleanArrayIndex ? { arrayIndex: cleanArrayIndex } : {}),
      submissionKey: target.submissionKey?.includes("#sub:") ? target.submissionKey :
        buildSubmissionKey(cleanJobId || target.jobId, cleanCluster || target.cluster, cleanArrayIndex || target.arrayIndex) || target.submissionKey,
      startedAt: nextStartedAt,
      endedAt: nextEndedAt,
      status: patch.status,
      artifactStatus: nextArtifactStatus,
      ...(cleanSummary !== undefined ? { summary: cleanSummary } : {}),
      ...(cleanReceipt ? { receipt: cleanReceipt } : {}),
      statusHistory: prevHistory,
      recordedAt: nowStamp,
      recordedAtMs: safeMs,
      seq: nextSeq
    };
    attempts[matchIdx] = updated;

    return {
      nextLedger: {
        schemaVersion: 1,
        byLine: {
          ...prevLedger.byLine,
          [key]: {
            ...existing,
            currentAttemptId: updated.attemptId,
            attempts
          }
        }
      },
      attemptId: updated.attemptId,
      merged: true
    };
  }

  // Distinct submission (e.g. first run or resubmitted jobId like 106713 -> 107038)
  const prevCurrentId = existing.currentAttemptId || attempts[attempts.length - 1]?.attemptId;
  const attemptId = patch.attemptIdGenerator
    ? patch.attemptIdGenerator()
    : `run_${safeMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const newAttempt: TaskRunAttempt = {
    attemptId,
    ...(cleanJobId ? { jobId: cleanJobId } : {}),
    ...(cleanCluster ? { cluster: cleanCluster } : {}),
    ...(cleanArrayIndex ? { arrayIndex: cleanArrayIndex } : {}),
    ...(buildSubmissionKey(cleanJobId, cleanCluster, cleanArrayIndex)
      ? { submissionKey: buildSubmissionKey(cleanJobId, cleanCluster, cleanArrayIndex) }
      : {}),
    // Never fabricate startedAt = endedAt on direct completion/failure/cancel clicks!
    startedAt: patch.startedAt?.trim() || (isActiveStart ? nowStamp : undefined),
    endedAt: isTerminal ? patch.endedAt?.trim() || nowStamp : undefined,
    occurredDate: todayYmd,
    status: patch.status,
    artifactStatus: "unknown",
    ...(cleanSummary ? { summary: cleanSummary } : {}),
    ...(cleanReceipt ? { receipt: cleanReceipt } : {}),
    ...(prevCurrentId ? { continuedFromAttemptId: prevCurrentId } : {}),
    source,
    statusHistory: [historyEvent],
    recordedAt: nowStamp,
    recordedAtMs: safeMs,
    seq: nextSeq
  };

  return {
    nextLedger: {
      schemaVersion: 1,
      byLine: {
        ...prevLedger.byLine,
        [key]: {
          ...existing,
          currentAttemptId: attemptId,
          attempts: [...attempts, newAttempt]
        }
      }
    },
    attemptId,
    merged: false
  };
}

function normalizeEditedStamp(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace("T", " ").replace(/\s+/g, " ");
  if (/^\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?$/.test(cleaned)) {
    return cleaned;
  }
  return undefined;
}

export function updateTaskRunAttemptInLedger(
  ledger: TaskRunLedger,
  projectId: string,
  lineId: string,
  attemptId: string,
  patch: TaskRunAttemptEditPatch,
  nowStamp: string,
  nowMs: number = Date.now(), projects?:LiveOutlines
): {
  nextLedger: TaskRunLedger;
  changed: boolean;
  isLatest: boolean;
  nextLatestStatus: TaskStatusKey | null;
} {
  const key = findTaskRunLedgerKey(ledger, projectId, lineId,projects);
  if (!key) return { nextLedger: ledger, changed: false, isLatest: false, nextLatestStatus: null };
  const rec = ledger.byLine[key];
  const idx = rec.attempts.findIndex((a) => a.attemptId === attemptId);
  if (idx < 0) return { nextLedger: ledger, changed: false, isLatest: false, nextLatestStatus: null };

  const target = rec.attempts[idx];
  const validStamp = normalizeEditedStamp(patch.startedAt);
  const nextStartedAt = validStamp ?? target.startedAt;
  const nextOccurredDate = validStamp ? validStamp.slice(0, 10) : target.occurredDate;
  const isTerminal =
    patch.status === "succeeded" || patch.status === "failed" || patch.status === "canceled";
  const nextEndedAt = isTerminal ? target.endedAt || nextStartedAt || nowStamp : undefined;
  const nextArtifactStatus =
    patch.status === "succeeded"
      ? target.artifactStatus === "unknown"
        ? "complete"
        : target.artifactStatus
      : target.artifactStatus === "complete"
        ? "unknown"
        : target.artifactStatus;

  const cleanJobId = patch.jobId !== undefined ? patch.jobId.trim() || undefined : target.jobId;
  const cleanSummary =
    patch.summary !== undefined ? patch.summary.trim() || undefined : target.summary;

  const updatedAttempt: TaskRunAttempt = {
    ...target,
    status: patch.status,
    jobId: cleanJobId,
    summary: cleanSummary,
    failureReason: patch.summary !== undefined ? undefined : target.failureReason,
    startedAt: nextStartedAt,
    occurredDate: nextOccurredDate,
    endedAt: nextEndedAt,
    artifactStatus: nextArtifactStatus,
    source: "manual_edit",
    submissionKey: cleanJobId === target.jobId ? target.submissionKey : buildSubmissionKey(cleanJobId, target.cluster, target.arrayIndex),
    statusHistory: [...(target.statusHistory?.length ? target.statusHistory : [{
      status: target.status, ts: target.recordedAt, occurredDate: target.occurredDate, source: target.source,
      recordedAtMs: target.recordedAtMs, receipt: target.receipt, artifactStatus: target.artifactStatus
    }]), { status: patch.status, ts: nowStamp, at: nowStamp, recordedAtMs: nowMs, source: "manual_edit",
           occurredDate: nextOccurredDate, startedAt: nextStartedAt, endedAt: nextEndedAt, artifactStatus: nextArtifactStatus }],
    recordedAtMs: nowMs
  };

  const nextAttempts = [...rec.attempts];
  nextAttempts[idx] = updatedAttempt;
  const isLatest = idx === nextAttempts.length - 1;
  const lastStatus = nextAttempts[nextAttempts.length - 1]?.status;
  const nextLatestStatus: TaskStatusKey = isTaskStatusKey(lastStatus) ? lastStatus : "not_started";

  const nextRec: TaskLineRunRecord = {
    ...rec,
    attempts: nextAttempts
  };

  return {
    nextLedger: {
      schemaVersion: 1,
      byLine: {
        ...ledger.byLine,
        [key]: nextRec
      }
    },
    changed: true,
    isLatest,
    nextLatestStatus
  };
}

export function deleteTaskRunAttemptFromLedger(
  ledger: TaskRunLedger,
  projectId: string,
  lineId: string,
  attemptId: string, projects?:LiveOutlines
): {
  nextLedger: TaskRunLedger;
  changed: boolean;
  wasLatest: boolean;
  nextLatestStatus: TaskStatusKey;
  remainingCount: number;
} {
  const key = findTaskRunLedgerKey(ledger, projectId, lineId,projects);
  if (!key) {
    return {
      nextLedger: ledger,
      changed: false,
      wasLatest: false,
      nextLatestStatus: "not_started",
      remainingCount: 0
    };
  }
  const rec = ledger.byLine[key];
  const idx = rec.attempts.findIndex((a) => a.attemptId === attemptId);
  if (idx < 0) {
    return {
      nextLedger: ledger,
      changed: false,
      wasLatest: false,
      nextLatestStatus: "not_started",
      remainingCount: rec.attempts.length
    };
  }

  const wasLatest = idx === rec.attempts.length - 1;
  const nextAttempts = rec.attempts.filter((a) => a.attemptId !== attemptId);
  const nextByLine = { ...ledger.byLine };

  let nextLatestStatus: TaskStatusKey = "not_started";
  if (nextAttempts.length > 0) {
    const last = nextAttempts[nextAttempts.length - 1];
    nextLatestStatus = isTaskStatusKey(last.status) ? last.status : "not_started";
    nextByLine[key] = {
      ...rec,
      currentAttemptId: last.attemptId,
      attempts: nextAttempts
    };
  } else if (rec.revisions && rec.revisions.length > 0) {
    nextByLine[key] = {
      ...rec,
      currentAttemptId: undefined,
      attempts: []
    };
  } else {
    delete nextByLine[key];
  }

  return {
    nextLedger: {
      schemaVersion: 1,
      byLine: nextByLine
    },
    changed: true,
    wasLatest,
    nextLatestStatus,
    remainingCount: nextAttempts.length
  };
}


export function outlineJobId(lines: NoteLine[], target: NoteLine, previous?: TaskRunAttempt) {
  let depth = target.indent || 0;
  let ancestors = "";
  for (let i = lines.findIndex(l => l.id === target.id) - 1; i >= 0 && depth > 0; i--) {
    if ((lines[i].indent || 0) < depth) {
      ancestors += " " + plainText(lines[i].html);
      depth = lines[i].indent || 0;
    }
  }
  return autoJob(plainText(target.html), previous, ancestors);
}
export { currentEvidence, jobMismatch, excludedNumber };
