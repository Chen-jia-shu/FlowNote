import type { NoteLine, TaskRunAttempt, TaskRunStatus, TaskStatusKey } from "./types";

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
