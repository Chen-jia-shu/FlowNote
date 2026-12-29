import type { NoteLine } from "./types";
import { serializeDayFile, parseDayFile } from "./utils";

export type CrossDateOperation = {
  scope: "cross-date-target" | "cross-date-source";
  mode: "move" | "copy";
  targetDate: string;
  sourceDates: string[];
  /** IDs of original selected rows (not generated copy IDs). */
  itemIds: string[];
};

function sameMovedLine(a: NoteLine, b: NoteLine): boolean {
  // Origin is a transfer-generated display stamp and may differ during a retry.
  // Everything else persisted, including lineage, content, state, memo, schedule
  // and indent, must match before considering an existing target copy reusable.
  return serializeDayFile([{...a, origin: undefined, syncVersion: undefined}]) ===
         serializeDayFile([{...b, origin: undefined, syncVersion: undefined}]);
}

function presentExactlyOnce(target: NoteLine[], moved: NoteLine[]): boolean {
  return moved.every((line) => {
    const same = target.filter((candidate) => candidate.id === line.id);
    return same.length === 1 && sameMovedLine(same[0], line);
  });
}

/** Idempotent re-entry after a target committed but source removal failed.
 * Never append a duplicate stable ID or delete source on a partial/different target.
 */
export function prepareCrossDateTarget(target: NoteLine[], moved: NoteLine[], gap = target.length): { lines: NoteLine[]; reused: boolean } | null {
  if (new Set(moved.map((l) => l.id)).size !== moved.length) return null;
  if (moved.some((line) => target.some((candidate) => candidate.id === line.id))) {
    return presentExactlyOnce(target, moved) ? { lines: [...target], reused: true } : null;
  }
  const next = [...target];
  next.splice(Math.max(0, Math.min(gap, target.length)), 0, ...moved);
  return { lines: next, reused: false };
}

/** Verify that the actual merge result contains all intended rows, before source deletion. */
export function crossDateTargetContains(raw: string | null, moved: NoteLine[]): boolean {
  return raw !== null && presentExactlyOnce(parseDayFile(raw).lines, moved);
}

export function matchesCrossDateOperation(a: CrossDateOperation | undefined, b: CrossDateOperation): boolean {
  return !!a && a.mode === b.mode && a.targetDate === b.targetDate &&
    a.sourceDates.every((d) => b.sourceDates.includes(d)) &&
    a.itemIds.every((id) => b.itemIds.includes(id));
}

export type CrossDateMoveResult = {
  ok: boolean;
  stage: "done" | "target" | "source";
  targetCommitted: boolean;
  failedSources: string[];
  error?: unknown;
};

export interface CrossDateMovePlan {
  saveTarget: () => Promise<unknown>;
  onTargetCommitted?: () => void;
  sourceSteps: Array<{
    sourceYmd: string;
    saveSource: () => Promise<unknown>;
    onSourceCommitted?: () => void;
    onAudit?: () => void;
  }>;
}

/**
 * Commit a cross-date move safely:
 * 1) Persist the target date FIRST. If it fails, leave source entries intact and emit no audit.
 * 2) Once target is durably saved, persist each source removal one by one.
 *    If a source removal fails, keep that source intact and report partial failure honestly.
 */
export async function executeCrossDateMove(plan: CrossDateMovePlan): Promise<CrossDateMoveResult> {
  try {
    await plan.saveTarget();
  } catch (error) {
    return {
      ok: false,
      stage: "target",
      targetCommitted: false,
      failedSources: plan.sourceSteps.map((s) => s.sourceYmd),
      error
    };
  }

  plan.onTargetCommitted?.();

  const failedSources: string[] = [];
  let firstError: unknown;
  for (const step of plan.sourceSteps) {
    try {
      await step.saveSource();
      step.onSourceCommitted?.();
      step.onAudit?.();
    } catch (error) {
      if (firstError === undefined) firstError = error;
      failedSources.push(step.sourceYmd);
    }
  }

  if (failedSources.length > 0) {
    return {
      ok: false,
      stage: "source",
      targetCommitted: true,
      failedSources,
      error: firstError
    };
  }

  return {
    ok: true,
    stage: "done",
    targetCommitted: true,
    failedSources: []
  };
}
