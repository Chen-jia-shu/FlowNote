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
