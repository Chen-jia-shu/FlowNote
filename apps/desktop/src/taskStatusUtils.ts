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
      taskStatus: undefined,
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
    if (ind === parentIndent + 1) {
      children.push(i);
    }
  }
  return children;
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

/**
 * Bottom-up parent-child task status rollup for multi-level outlines:
 * 1. If any active (non-canceled) direct child is `running`, parent automatically becomes `running`.
 * 2. If all active (non-canceled) direct children are `succeeded`, parent automatically becomes `succeeded`.
 * 3. If a parent is currently `succeeded` and gains/has any non-succeeded active child (e.g. a newly added subtask),
 *    parent automatically reverts to `running`.
 *
 * When `prevLines` is provided, rollup scopes strictly to ancestors of lines whose existence,
 * indentation, or status changed in this edit so untouched historical sections never get noisy timestamps.
 */
export function rollupParentTaskStatuses(
  nextLines: NoteLine[],
  nowStamp: string,
  opts?: {
    prevLines?: NoteLine[];
    skipLineId?: string | null;
    defaultCreatedAt?: string;
  }
): NoteLine[] {
  if (nextLines.length === 0) return nextLines;
  const skipLineId = opts?.skipLineId || null;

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
        prevInfo.line.taskStatus !== cur.taskStatus;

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
      const st = resolveLineTaskStatus(result[cIdx]);
      if (st !== "canceled") {
        activeChildStatuses.push(st);
      }
    }
    if (activeChildStatuses.length === 0) continue;

    const curParentStatus = resolveLineTaskStatus(parent);
    let desiredStatus: TaskStatusKey | null = null;

    if (activeChildStatuses.every((st) => st === "succeeded")) {
      if (curParentStatus !== "succeeded" && curParentStatus !== "canceled") {
        desiredStatus = "succeeded";
      }
    } else if (activeChildStatuses.some((st) => st === "running")) {
      if (curParentStatus !== "running") {
        desiredStatus = "running";
      }
    } else if (curParentStatus === "succeeded") {
      // A completed parent now has at least one incomplete active child (e.g. newly added task)
      desiredStatus = "running";
    }

    if (desiredStatus && desiredStatus !== curParentStatus) {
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

export function findTaskRunLedgerKey(
  ledger: TaskRunLedger,
  projectId: string,
  lineId: string
): string | null {
  const directKey = `${projectId}:${lineId}`;
  if (ledger.byLine[directKey]) return directKey;
  for (const [k, rec] of Object.entries(ledger.byLine)) {
    if (rec && rec.projectId === projectId && rec.lineId === lineId) {
      return k;
    }
  }
  return null;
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
  nowMs: number = Date.now()
): {
  nextLedger: TaskRunLedger;
  changed: boolean;
  isLatest: boolean;
  nextLatestStatus: TaskStatusKey | null;
} {
  const key = findTaskRunLedgerKey(ledger, projectId, lineId);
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
  attemptId: string
): {
  nextLedger: TaskRunLedger;
  changed: boolean;
  wasLatest: boolean;
  nextLatestStatus: TaskStatusKey;
  remainingCount: number;
} {
  const key = findTaskRunLedgerKey(ledger, projectId, lineId);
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

