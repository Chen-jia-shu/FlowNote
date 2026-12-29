import { activeStatus, numberedJobView, isOutlineRollup, jobMismatch, excludedNumber, currentEvidence, hasTerminalReceipt } from "./jobEvidence.js";
import type { TaskArtifactStatus, TaskRunAttempt, TaskRunStatus } from "./store.js";

export interface TaskRunStatusEvent {
  ts?: string;
  startedAt?: string;
  endedAt?: string;
  artifactStatus?: TaskArtifactStatus;
  status: TaskRunStatus;
  occurredDate: string;
  at: string;
  recordedAtMs: number;
  seq?: number;
  summary?: string;
  receipt?: string;
  source?: "ui_click" | "mcp_receipt" | "manual_edit";
}

/** Present a legacy observation without rewriting the serialized ledger or hiding
 * its original outline transition. Input history must already be cut off at the
 * requested time; future receipts are never allowed to fill historical gaps. */
export function presentAttempt(a:TaskRunAttempt, history=a.statusHistory || []):TaskRunAttempt {
  const latest=history.at(-1) || a;
  const view=numberedJobView(a.jobId,history,latest);
  if(!view) return a;
  return {...a,status:view.status as TaskRunStatus,taskStatus:view.taskStatus as TaskRunStatus,
    statusOrigin:view.statusOrigin,lastExplicitStatusDate:view.lastExplicitStatusDate,
    hasIndependentReceipt:view.hasIndependentReceipt,source:view.explicit?.source,
    receipt:view.explicit?.receipt,endedAt:view.explicit?.endedAt,
    artifactStatus:(view.explicit?.artifactStatus || "unknown") as TaskArtifactStatus,
    summary:"任务已处理；作业状态取最后一次明确登记，不是新的作业回执"};
}

export interface RunDurationInfo {
  durationKnown: boolean;
  durationMinutes?: number;
  durationDisplay: string;
}

export interface DeduplicatedJobRun {
  submissionKey: string;
  primaryAttemptId: string;
  rawAttemptIds: string[];
  jobId?: string;
  scheduler?: string;
  cluster?: string;
  arrayIndex?: string;
  occurredDate: string;
  startedAt?: string;
  endedAt?: string;
  status: TaskRunStatus;
  artifactStatus: TaskArtifactStatus;
  summary?: string;
  failureReason?: string;
  receipt?: string;
  continuedFromAttemptId?: string;
  statusEvents: TaskRunStatusEvent[];
  statusEventCount: number;
  durationKnown: boolean;
  durationMinutes?: number;
  durationDisplay: string;
  duplicateRecordCount: number;
  confirmedSuccess?: boolean;
  verifiedArtifact?: boolean;
  needsReview?: boolean;
  reviewReason?: string;
}

export type ReviewReasonCode =
  | "job_id_mismatch"
  | "run_needs_review"
  | "checked_run_conflict"
  | "succeeded_missing_artifact"
  | "text_status_conflict"
  | "unmatched_historical_line"
  | "duplicate_job_association";

export function stripReviewPrefix(raw?: string): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/^待核(?:[：:\s·]+)?/, "")
    .replace(/([；;]\s*)待核(?:[：:\s·]+)?/g, "$1")
    .trim();
}

export function normalizeReviewHint(segments: Array<string | undefined>): string | undefined {
  const cleaned: string[] = [];
  for (const seg of segments) {
    const c = stripReviewPrefix(seg);
    if (c && !cleaned.includes(c)) cleaned.push(c);
  }
  if (cleaned.length === 0) return undefined;
  return `待核：${cleaned.join("；")}`;
}

export interface LineStatusReconciliation {
  userChecked: boolean | undefined;
  runStatus?: TaskRunStatus;
  artifactStatus?: TaskArtifactStatus;
  succeededJobCount: number;
  statusConflict: boolean;
  reviewCodes?: ReviewReasonCode[];
  reviewHint?: string;
  durationKnown?: boolean;
  durationMinutes?: number;
  durationDisplay?: string;
}

export function parseLooseTimestampMs(raw?: string): number | null {
  if (!raw || !raw.trim()) return null;
  const s = raw.trim();
  const ymdHm = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (ymdHm) {
    const [, y, m, d, hh, mm, ss] = ymdHm;
    const dt = new Date(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mm),
      Number(ss || "0"),
      0
    );
    return Number.isFinite(dt.getTime()) ? dt.getTime() : null;
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Compute honest job runtime duration.
 * - Never fabricates 0 minutes when `startedAt` is absent or equals `endedAt` without credible receipt duration.
 * - Automatically computes real duration once credible `startedAt` and `endedAt` (endedAt > startedAt) exist.
 */
export function computeRunDuration(
  startedAt?: string,
  endedAt?: string
): RunDurationInfo {
  const startMs = parseLooseTimestampMs(startedAt);
  const endMs = parseLooseTimestampMs(endedAt);
  if (startMs === null || endMs === null || endMs <= startMs) {
    return {
      durationKnown: false,
      durationDisplay: "耗时未知"
    };
  }
  const diffMin = Math.round((endMs - startMs) / 60_000);
  if (diffMin <= 0) {
    return {
      durationKnown: false,
      durationDisplay: "耗时未知"
    };
  }
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  const durationDisplay =
    hours > 0 ? (mins > 0 ? `${hours}小时${mins}分钟` : `${hours}小时`) : `${mins}分钟`;
  return {
    durationKnown: true,
    durationMinutes: diffMin,
    durationDisplay
  };
}

function normStr(s?: string): string {
  return (s || "").trim().toLowerCase();
}

function compatibleOptionalDim(a?: string, b?: string): boolean {
  const na = normStr(a);
  const nb = normStr(b);
  if (!na || !nb) return true;
  return na === nb;
}

function normalizeStatusEventsForAttempt(
  attempt: TaskRunAttempt,
  fallbackOrder: number
): TaskRunStatusEvent[] {
  if (Array.isArray(attempt.statusHistory) && attempt.statusHistory.length > 0) {
    return attempt.statusHistory.map((ev, idx) => ({
      ...ev,
      occurredDate: ev.occurredDate || ev.ts?.slice(0, 10) || attempt.occurredDate,
      at: ev.at || ev.ts || attempt.endedAt || attempt.startedAt || attempt.recordedAt || attempt.occurredDate,
      recordedAtMs: Number.isFinite(ev.recordedAtMs) ? ev.recordedAtMs : attempt.recordedAtMs,
      seq: ev.seq ?? (attempt.seq ?? fallbackOrder) * 1000 + idx
    }));
  }
  return [
    {
      status: attempt.status,
      occurredDate: attempt.occurredDate,
      at: attempt.endedAt || attempt.startedAt || attempt.recordedAt || attempt.occurredDate,
      recordedAtMs: attempt.recordedAtMs,
      seq: attempt.seq ?? fallbackOrder,
      ...(attempt.summary ? { summary: attempt.summary } : {}),
      ...(attempt.receipt ? { receipt: attempt.receipt } : {}),
      ...(attempt.source ? { source: attempt.source } : {})
    }
  ];
}

export function buildSubmissionKey(attempt: {
  jobId?: string;
  cluster?: string;
  arrayIndex?: string;
  submissionKey?: string;
  attemptId?: string;
}): string {
  if (attempt.submissionKey && attempt.submissionKey.trim()) {
    return attempt.submissionKey.trim();
  }
  const jobId = (attempt.jobId || "").trim();
  if (!jobId) {
    return `anon:${attempt.attemptId || "unknown"}`;
  }
  const cluster = normStr(attempt.cluster);
  const arrayIndex = (attempt.arrayIndex || "").trim();
  return `job:${jobId}|c:${cluster}|a:${arrayIndex}`;
}

/**
 * Determine whether two attempts on the same `(projectId, lineId)` represent the same job submission.
 * - Different `jobId` (e.g. 106713 -> 107038): NEVER merged (distinct resubmission).
 * - Different explicit `cluster` or different explicit `arrayIndex`: NEVER merged.
 * - Same `jobId` + compatible `cluster` & `arrayIndex`: merged into one submission (collapsing duplicate
 *   receipts like 108929 and unifying lifecycle transitions like 108931).
 */
export function areSameJobSubmission(
  a: Pick<TaskRunAttempt, "scheduler" | "jobId" | "cluster" | "arrayIndex" | "submissionKey" | "occurredDate" | "receipt" | "startedAt" | "endedAt">,
  b: Pick<TaskRunAttempt, "scheduler" | "jobId" | "cluster" | "arrayIndex" | "submissionKey" | "occurredDate" | "receipt" | "startedAt" | "endedAt">,
  opts?: { allowDifferentReceipt?: boolean }
): boolean {
  if (a.submissionKey && b.submissionKey && a.submissionKey !== b.submissionKey) {
    // Explicit distinct submission keys (e.g. forced newSubmission) stay separate
    const aIsForced = a.submissionKey.includes("#sub:");
    const bIsForced = b.submissionKey.includes("#sub:");
    if (aIsForced || bIsForced) return false;
  }
  const jA = (a.jobId || "").trim();
  const jB = (b.jobId || "").trim();
  if (!jA || !jB || jA !== jB) return false;
  if (!compatibleOptionalDim(a.scheduler, b.scheduler)) return false;
  if (!compatibleOptionalDim(a.cluster, b.cluster)) return false;
  if (!compatibleOptionalDim(a.arrayIndex, b.arrayIndex)) return false;
  if (!opts?.allowDifferentReceipt) {
    const rA = normStr(a.receipt);
    const rB = normStr(b.receipt);
    if (rA && rB && rA !== rB) {
      // Different explicit receipt paths for same numeric jobId -> check if start times match; if not, keep separate
      if (!a.startedAt || !b.startedAt || a.startedAt !== b.startedAt) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Find an existing attempt in `attempts` that represents the same submission as `incoming`.
 * Used on the write path (`recordTaskRun`) so duplicate imports, UI-click + receipt backfill,
 * and lifecycle updates attach cleanly to the same submission without inflating job counts.
 */
export function findMatchingSubmissionAttempt(
  attempts: TaskRunAttempt[],
  incoming: {
    jobId?: string;
    cluster?: string;
    arrayIndex?: string;
    receipt?: string;
    startedAt?: string;
    endedAt?: string;
    occurredDate: string;
    scheduler?: string;
    newSubmission?: boolean;
  }
): { attempt: TaskRunAttempt; index: number } | null {
  if (incoming.newSubmission) return null;
  const jIn = (incoming.jobId || "").trim();
  if (!jIn) return null;
  for (let i = attempts.length - 1; i >= 0; i--) {
    const cand = attempts[i];
    if (
      areSameJobSubmission(cand, incoming, {
        allowDifferentReceipt: true
      })
    ) {
      // If both have explicit distinct non-empty receipts AND distinct start times, treat as distinct runs
      const rA = normStr(cand.receipt);
      const rB = normStr(incoming.receipt);
      if (rA && rB && rA !== rB && cand.startedAt && incoming.startedAt && cand.startedAt !== incoming.startedAt) {
        continue;
      }
      return { attempt: cand, index: i };
    }
  }
  return null;
}

function mergeArtifactStatus(prev: TaskArtifactStatus, next: TaskArtifactStatus): TaskArtifactStatus {
  if (next && next !== "unknown") return next;
  return prev || "unknown";
}

function isExactDuplicateStatusEvent(a: TaskRunStatusEvent, b: TaskRunStatusEvent): boolean {
  return (
    a.status === b.status &&
    a.occurredDate === b.occurredDate &&
    normStr(a.receipt) === normStr(b.receipt) &&
    normStr(a.summary) === normStr(b.summary) &&
    (a.at === b.at || Math.abs(a.recordedAtMs - b.recordedAtMs) < 1000)
  );
}

/**
 * Group raw `TaskRunAttempt[]` on a line into deduplicated job submissions while preserving
 * all raw attempt IDs for auditability and all lifecycle status transitions in chronological order.
 */
export function deduplicateLineRuns(attempts: TaskRunAttempt[]): DeduplicatedJobRun[] {
  if (!attempts || attempts.length === 0) return [];

  const indexed = attempts.map((a, idx) => ({ a, idx }));
  indexed.sort((x, y) => {
    const msDiff = (x.a.recordedAtMs || 0) - (y.a.recordedAtMs || 0);
    if (msDiff !== 0) return msDiff;
    const seqDiff = (x.a.seq ?? x.idx) - (y.a.seq ?? y.idx);
    if (seqDiff !== 0) return seqDiff;
    return x.idx - y.idx;
  });

  type GroupBucket = {
    attempts: Array<{ a: TaskRunAttempt; idx: number }>;
  };
  const groups: GroupBucket[] = [];

  for (const item of indexed) {
    let matched: GroupBucket | null = null;
    if ((item.a.jobId || "").trim()) {
      for (let gIdx = groups.length - 1; gIdx >= 0; gIdx--) {
        const rep = groups[gIdx].attempts[groups[gIdx].attempts.length - 1].a;
        if (areSameJobSubmission(rep, item.a)) {
          matched = groups[gIdx];
          break;
        }
      }
    }
    if (matched) {
      matched.attempts.push(item);
    } else {
      groups.push({ attempts: [item] });
    }
  }

  return groups.map((g) => {
    const rawAttempts = g.attempts.map((x) => x.a);
    const first = rawAttempts[0];
    const latest = rawAttempts[rawAttempts.length - 1];
    const rawAttemptIds = rawAttempts.map((a) => a.attemptId);
    const rawIdSet = new Set(rawAttemptIds);

    // Collect & chronologically sort all status events across all merged records
    const allEvents: Array<{ ev: TaskRunStatusEvent; ord: number }> = [];
    let ordCounter = 0;
    for (const item of g.attempts) {
      const evs = normalizeStatusEventsForAttempt(item.a, item.idx);
      for (const ev of evs) {
        allEvents.push({ ev, ord: ordCounter++ });
      }
    }
    allEvents.sort((x, y) => {
      const msDiff = (x.ev.recordedAtMs || 0) - (y.ev.recordedAtMs || 0);
      if (msDiff !== 0) return msDiff;
      const seqDiff = (x.ev.seq ?? x.ord) - (y.ev.seq ?? y.ord);
      if (seqDiff !== 0) return seqDiff;
      return x.ord - y.ord;
    });

    // Collapse pure duplicate identical succeeded/receipt events (e.g. 108929 duplicate receipt),
    // while keeping genuine lifecycle transitions (e.g. 108931: running -> queued -> running -> succeeded)!
    const collapsedEvents: TaskRunStatusEvent[] = [];
    for (const { ev } of allEvents) {
      const prevEv = collapsedEvents[collapsedEvents.length - 1];
      const isDuplicateTerminalReceipt =
        prevEv &&
        prevEv.status === ev.status &&
        (ev.status === "succeeded" || ev.status === "failed" || ev.status === "canceled") &&
        prevEv.occurredDate === ev.occurredDate &&
        compatibleOptionalDim(prevEv.receipt, ev.receipt) &&
        (prevEv.at === ev.at || normStr(prevEv.receipt) !== "" || normStr(ev.receipt) !== "");
      if (prevEv && (isExactDuplicateStatusEvent(prevEv, ev) || isDuplicateTerminalReceipt)) {
        // Keep richer metadata on the collapsed event
        collapsedEvents[collapsedEvents.length - 1] = {
          ...prevEv,
          receipt: prevEv.receipt || ev.receipt,
          summary: prevEv.summary || ev.summary
        };
      } else {
        collapsedEvents.push(ev);
      }
    }

    // Resolve best credible startedAt, endedAt, cluster, arrayIndex, scheduler, receipt, artifactStatus
    let startedAt: string | undefined;
    let endedAt: string | undefined;
    let cluster: string | undefined;
    let arrayIndex: string | undefined;
    let scheduler: string | undefined;
    let receipt: string | undefined;
    let failureReason: string | undefined;
    let summary: string | undefined;
    let artifactStatus: TaskArtifactStatus = "unknown";
    let continuedFromAttemptId: string | undefined;

    for (const a of rawAttempts) {
      if (!cluster && a.cluster) cluster = a.cluster;
      if (!arrayIndex && a.arrayIndex) arrayIndex = a.arrayIndex;
      if (!scheduler && a.scheduler) scheduler = a.scheduler;
      if (a.receipt) receipt = a.receipt;
      if (a.failureReason) failureReason = a.failureReason;
      if (a.summary) summary = a.summary;
      artifactStatus = mergeArtifactStatus(artifactStatus, a.artifactStatus);
      // Only keep external continuedFromAttemptId (ignore self-chaining created by duplicate receipts like 108929!)
      if (a.continuedFromAttemptId && !rawIdSet.has(a.continuedFromAttemptId)) {
        continuedFromAttemptId = a.continuedFromAttemptId;
      }
      // A later complete interval is one evidence unit; never synthesize it from two records.
      if (a.startedAt || a.endedAt) {
        if (!startedAt && !endedAt || computeRunDuration(a.startedAt, a.endedAt).durationKnown) {
          startedAt = a.startedAt;
          endedAt = a.endedAt;
        }
      }
    }

    const lastObservation = collapsedEvents.at(-1);
    const finalStatus = lastObservation && latest.jobId && isOutlineRollup(lastObservation)
      ? (collapsedEvents.filter(e=>!isOutlineRollup(e)).at(-1)?.status ?? (latest.statusOrigin==="outline_rollup" ? latest.status : "unknown"))
      : lastObservation?.status ?? latest.status;
    // An actual interval is inseparable. Do not pair registration time with a later receipt.
    const pair = [...rawAttempts].reverse().find(a => hasTerminalReceipt(a) && computeRunDuration(a.startedAt, a.endedAt).durationKnown);
    if (pair) { startedAt = pair.startedAt; endedAt = pair.endedAt; }
    if (activeStatus(finalStatus)) {
      endedAt = undefined;
      artifactStatus = currentEvidence({ ...latest, status: finalStatus }).artifactStatus;
    }
    const confirmedSuccess = finalStatus === "succeeded" && rawAttempts.some(a => a.status === "succeeded" && hasTerminalReceipt(a));
    const verifiedArtifact = confirmedSuccess && artifactStatus === "complete" &&
      rawAttempts.some(a => a.artifactStatus === "complete" && hasTerminalReceipt(a));
    const duration = computeRunDuration(latest.source === "ui_click" && !pair ? undefined : startedAt, endedAt);

    // Build canonical submission key using merged cluster/arrayIndex
    const submissionKey = buildSubmissionKey({
      jobId: first.jobId || latest.jobId,
      cluster,
      arrayIndex,
      submissionKey: first.submissionKey,
      attemptId: first.attemptId
    });

    const disputed = activeStatus(finalStatus) && collapsedEvents.some(e => e.status === "succeeded" && (e.source === "mcp_receipt" || e.receipt));
    const needsReview = disputed || (finalStatus === "succeeded" && artifactStatus === "missing") || undefined;
    const reviewReason = disputed ? "已有成功回执，后续状态仍在进行，请核对" :
      needsReview ? "作业标记已完成但产物缺失，建议待核" : undefined;

    return {
      submissionKey,
      primaryAttemptId: first.attemptId,
      rawAttemptIds,
      ...(first.jobId || latest.jobId ? { jobId: first.jobId || latest.jobId } : {}),
      ...(scheduler ? { scheduler } : {}),
      ...(cluster ? { cluster } : {}),
      ...(arrayIndex ? { arrayIndex } : {}),
      occurredDate: latest.occurredDate || first.occurredDate,
      ...(startedAt ? { startedAt } : {}),
      ...(endedAt ? { endedAt } : {}),
      status: finalStatus,
      confirmedSuccess, verifiedArtifact,
      artifactStatus,
      ...(summary ? { summary } : {}),
      ...(failureReason ? { failureReason } : {}),
      ...(receipt ? { receipt } : {}),
      ...(continuedFromAttemptId ? { continuedFromAttemptId } : {}),
      statusEvents: collapsedEvents,
      statusEventCount: collapsedEvents.length,
      durationKnown: duration.durationKnown,
      ...(duration.durationMinutes !== undefined ? { durationMinutes: duration.durationMinutes } : {}),
      durationDisplay: duration.durationDisplay,
      duplicateRecordCount: rawAttemptIds.length,
      ...(needsReview ? { needsReview, reviewReason } : {})
    };
  });
}

/**
 * Determine the day-end status of a line on a specific `date` using `(recordedAtMs, seq)` ordering,
 * so same-minute sequences like `16:47 running -> 16:47 not_started` (#612) resolve stably to `not_started`.
 */
export function resolveDayEndRunStatus(
  attempts: TaskRunAttempt[],
  date: string
): {
  finalStatus?: TaskRunStatus;
  latestEventMs: number;
  latestSeq: number;
  dayAttempts: TaskRunAttempt[];
  dayDeduplicatedRuns: DeduplicatedJobRun[];
} {
  const dayAttempts = attempts.flatMap((a, idx) => {
    const fullHistory = normalizeStatusEventsForAttempt(a, idx);
    const upToDate = fullHistory.filter((e) => e.occurredDate && e.occurredDate <= date);
    const history = upToDate.filter((e) => e.occurredDate === date);
    const ev = history.at(-1);
    if (!ev) return [];
    const hasLaterEvent = fullHistory.some((e) => Boolean(e.occurredDate && e.occurredDate > date));
    const historical = hasLaterEvent || a.occurredDate !== date;
    const effStartedAt =
      ev.startedAt ||
      upToDate.find((h) => h.startedAt)?.startedAt ||
      (a.startedAt && a.startedAt.slice(0, 10) <= date ? a.startedAt : undefined);
    const effEndedAt = activeStatus(ev.status)
      ? undefined
      : ev.endedAt || (!historical && a.endedAt && a.endedAt.slice(0, 10) <= date ? a.endedAt : undefined);
    return [
      presentAttempt(currentEvidence({
        ...a,
        occurredDate: date,
        status: ev.status,
        statusHistory: history,
        ...(historical
          ? {
              source: ev.source,
              receipt: ev.receipt,
              summary: ev.summary,
              failureReason: undefined,
              startedAt: effStartedAt,
              endedAt: effEndedAt,
              artifactStatus: ev.artifactStatus || ("unknown" as const),
              recordedAtMs: ev.recordedAtMs,
              seq: ev.seq
            }
          : {
              startedAt: effStartedAt ?? a.startedAt,
              endedAt: effEndedAt
            })
      }),upToDate)
    ];
  });
  if (dayAttempts.length === 0) {
    return { latestEventMs: 0, latestSeq: 0, dayAttempts: [], dayDeduplicatedRuns: [] };
  }

  const dayEvents: Array<{ ev: TaskRunStatusEvent; ord: number; attempt:TaskRunAttempt }> = [];
  let ord = 0;
  for (let i = 0; i < dayAttempts.length; i++) {
    const a = dayAttempts[i];
    const evs = normalizeStatusEventsForAttempt(a, i).filter((e) => e.occurredDate === date);
    for (const ev of evs) {
      dayEvents.push({ ev, ord: ord++, attempt:a });
    }
  }
  dayEvents.sort((x, y) => {
    const msDiff = (x.ev.recordedAtMs || 0) - (y.ev.recordedAtMs || 0);
    if (msDiff !== 0) return msDiff;
    const seqDiff = (x.ev.seq ?? x.ord) - (y.ev.seq ?? y.ord);
    if (seqDiff !== 0) return seqDiff;
    return x.ord - y.ord;
  });

  const last = dayEvents[dayEvents.length - 1]?.ev;
  const dayDeduplicatedRuns = deduplicateLineRuns(dayAttempts);
  return {
    finalStatus: dayEvents.at(-1)?.attempt.status ?? last?.status,
    latestEventMs: last?.recordedAtMs ?? 0,
    latestSeq: last?.seq ?? 0,
    dayAttempts,
    dayDeduplicatedRuns
  };
}

/**
 * Reconcile user checkbox state, scheduler run status, and artifact status into a transparent
 * three-dimensional view without ever mutating legacy user text.
 */
export function reconcileLineStatus(params: {
  userChecked: boolean | undefined;
  deduplicatedRuns: DeduplicatedJobRun[];
  leafText?: string;
}): LineStatusReconciliation {
  const { userChecked, deduplicatedRuns, leafText } = params;
  const checkedKnownTrue = userChecked === true;
  const latestRun =
    deduplicatedRuns.length > 0 ? deduplicatedRuns[deduplicatedRuns.length - 1] : undefined;
  const mismatch = jobMismatch(leafText || "", latestRun?.jobId);
  const hidden = mismatch || excludedNumber(leafText || "", latestRun?.jobId);
  const runStatus = hidden ? undefined : latestRun?.status;
  const artifactStatus = hidden ? undefined : latestRun?.artifactStatus;
  const succeededJobCount = deduplicatedRuns.filter(
    (r) => r.jobId && r.confirmedSuccess && !(r === latestRun && hidden)
  ).length;

  let statusConflict = Boolean(mismatch);
  const reviewCodes: ReviewReasonCode[] = [];
  const rawHints: string[] = [];

  if (mismatch) {
    reviewCodes.push("job_id_mismatch");
    rawHints.push(mismatch);
  }

  if (latestRun?.reviewReason && activeStatus(latestRun.status)) {
    statusConflict = true;
    reviewCodes.push("run_needs_review");
    rawHints.push(latestRun.reviewReason);
  }
  if (
    checkedKnownTrue &&
    runStatus &&
    runStatus !== "succeeded" &&
    runStatus !== "not_started" &&
    runStatus !== "unknown"
  ) {
    statusConflict = true;
    reviewCodes.push("checked_run_conflict");
    const runLabel =
      runStatus === "failed"
        ? "作业失败"
        : runStatus === "canceled"
          ? "作业已取消"
          : runStatus === "running"
            ? "作业仍在进行中"
            : "作业仍在排队";
    const artLabel =
      artifactStatus === "complete"
        ? "产物完整"
        : artifactStatus === "partial"
          ? "产物部分产出"
          : artifactStatus === "missing"
            ? "产物缺失"
            : "产物未知";
    rawHints.push(`事项已处理，但${runLabel}、${artLabel}（成功作业数 ${succeededJobCount}）`);
  } else if (runStatus === "succeeded" && artifactStatus === "missing") {
    statusConflict = true;
    reviewCodes.push("succeeded_missing_artifact");
    rawHints.push("作业记录为成功但产物缺失");
  }

  // Read-only wording conflict hint for legacy records (e.g. checked done while text still says "运行中"/"排队中")
  const txt = (leafText || "").trim();
  if (
    checkedKnownTrue &&
    txt &&
    /(?:运行中|排队中|running|queued)/i.test(txt) &&
    !/(?:已完成|已结束|成功|done|succeeded)/i.test(txt)
  ) {
    statusConflict = true;
    reviewCodes.push("text_status_conflict");
    rawHints.push("正文仍含「运行中/排队中」字样但事项已标记完成（保留原文未自动改写）");
  }

  const normalizedHint = normalizeReviewHint(rawHints);

  return {
    userChecked,
    ...(runStatus ? { runStatus } : {}),
    ...(artifactStatus ? { artifactStatus } : {}),
    succeededJobCount,
    statusConflict,
    ...(reviewCodes.length > 0 ? { reviewCodes } : {}),
    ...(normalizedHint ? { reviewHint: normalizedHint } : {}),
    ...(latestRun && !hidden
      ? {
          durationKnown: latestRun.durationKnown,
          ...(latestRun.durationMinutes !== undefined
            ? { durationMinutes: latestRun.durationMinutes }
            : {}),
          durationDisplay: latestRun.durationDisplay
        }
      : {})
  };
}
