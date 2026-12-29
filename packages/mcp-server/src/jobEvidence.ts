// Shared classification. Never rewrite the user's original text.
const computeContext = /(?:\b(?:QE|GW|BSE\d*|Yambo|slurm|pbs|scf|nscf|vasp|squeue|sbatch)\b|作业|计算|重算|集群|排队|调度|重提|运行中)/i;
const DEPENDENCY_EXPR_RE =
  /(?:--depend(?:ency)?|-d|-W\s+depend|\bdepend(?:ency)?)\s*(?:=|\s)\s*(?:after[a-z]*\s*[:=]\s*)?\d[\d:+,a-z_-]*|\bafter(?:ok|any|notok|corr|burstbuffer)\s*[:=]\s*\d[\d:+,]*/gi;
const CLI_NUMERIC_OPTION_RE =
  /(?:--(?:mem(?:-per-cpu|-per-gpu)?|time|ntasks(?:-per-node)?|cpus-per-task|nodes|array|nice|uid|gid))\s*(?:=|\s)\s*[^\s，。；]+/gi;
const UNIT_NUMBER_RE =
  /\d[\d,.]*\s*(?:态|个|张|行(?![为动])|步(?!骤)|秒|分钟|小时|天|周|核|卡|维(?!护)|次(?![日要序级])|轮|层|帧|篇|条|页|项|字|倍|阶|[kmgtp]?i?b\b|m?e?v\b|ry\b|[kmgt]?hz\b|nm\b|pm\b|ang\b|[muμnpf]?s\b|g?pa\b|%)/gi;

function escapeDigitsRe(id: string): RegExp {
  return new RegExp(`(?<!\\d)${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\d)`);
}

function stripRefsAndOptions(text: string): string {
  return text
    .replace(/<[^>]*>/g, " ")
    .replace(/\b(?:\d{1,3},)+\d{3}\b/g, " ")
    .replace(/(?:https?:\/\/|www\.)[^\s，。；]+|(?:[A-Za-z]:)?[\\/][^\s，。；]+/gi, " ")
    .replace(/\b(?:19|20)\d\d[-/.]?(?:0[1-9]|1[0-2])[-/.]?(?:0[1-9]|[12]\d|3[01])\b/g, " ")
    .replace(DEPENDENCY_EXPR_RE, " ")
    .replace(CLI_NUMERIC_OPTION_RE, " ");
}

function visible(text: string): string {
  return stripRefsAndOptions(text).replace(UNIT_NUMBER_RE, " ");
}

export function extractDependencyJobIds(text: string): string[] {
  const withoutHtml = text.replace(/<[^>]*>/g, " ");
  const ids = new Set<string>();
  for (const m of withoutHtml.matchAll(DEPENDENCY_EXPR_RE)) {
    for (const num of m[0].matchAll(/\b(\d{3,12})\b/g)) {
      ids.add(num[1]);
    }
  }
  return [...ids];
}

export function candidateJob(text: string, parent = ""): string | undefined {
  const base = stripRefsAndOptions(text).trim();
  const receiptMatches = [...base.matchAll(/\bsubmitted batch job\s+(\d{3,12})(?![\d.])/gi)];
  const receiptIds = new Set(receiptMatches.map((m) => m[1]));
  if (receiptIds.size > 0) return receiptIds.size === 1 ? [...receiptIds][0] : undefined;

  const clean = visible(text).trim();
  const explicit = [
    ...clean.matchAll(/(?:\bjob(?:[\s_-]*id)?\b|作业(?:号|编号)?|submitted batch job)\s*[:：=#-]?\s*(\d{3,12})(?![\d.])/gi)
  ];
  const ids = new Set(explicit.map((m) => m[1]));
  if (ids.size) return ids.size === 1 ? [...ids][0] : undefined;
  const nums = new Set(clean.match(/(?<![\w.,])\d{5,9}(?![\w.,])/g) || []);
  if (nums.size !== 1) return;
  const n = [...nums][0];
  if (
    computeContext.test(clean) ||
    (/^\d{5,9}$/.test(clean) && computeContext.test(parent)) ||
    /^\d{5,9}\s+.*\b(?:R|PD|CG|RUNNING|PENDING|COMPLETED|FAILED)\b/.test(clean)
  ) {
    return n;
  }
}

export function classifyLineJobEvidence(
  text: string,
  parent = ""
): { submittedJobId?: string; dependencyJobIds: string[] } {
  const dependencyJobIds = extractDependencyJobIds(text);
  const submittedJobId = candidateJob(text, parent);
  return {
    ...(submittedJobId ? { submittedJobId } : {}),
    dependencyJobIds
  };
}

type Evidence = {
  jobId?: string; source?: string; receipt?: string; status: string; artifactStatus: string;
  statusHistory?: { status: string; source?: string; receipt?: string; artifactStatus?: string }[];
};
export function jobMismatch(text: string, id?: string): string | undefined {
  if (!id) return;
  const plain = visible(text).trim();
  const expected = candidateJob(text) || (/^\d{5,9}$/.test(plain) ? plain : undefined);
  if (expected && expected !== id && !excludedNumber(text, id)) return `正文 ${expected}，关联记录 ${id}，暂不合并`;
}
export function excludedNumber(text: string, id?: string) {
  if (!id) return false;
  const re = escapeDigitsRe(id);
  return re.test(text) && !re.test(visible(text));
}
export function autoJob(text: string, previous?: Evidence, parent = "") {
  if (previous?.jobId) {
    if (jobMismatch(text, previous.jobId)) return undefined;
    if (excludedNumber(text, previous.jobId)) return candidateJob(text, parent);
    return previous.jobId;
  }
  return candidateJob(text, parent);
}
export function hasTerminalReceipt(a: Evidence): boolean {
  return (a.status === "succeeded" || a.status === "failed" || a.status === "canceled") &&
    Boolean(a.source === "mcp_receipt" || a.receipt ||
      a.statusHistory?.some(e => e.status === a.status && (e.source === "mcp_receipt" || e.receipt)));
}
export function activeStatus(s: string) {
  return s === "queued" || s === "running" || s === "not_started";
}
export function currentEvidence<T extends Evidence & {endedAt?: string}>(a: T): T {
  if (!activeStatus(a.status)) return a;
  const verified = a.statusHistory?.some(e => e.artifactStatus === "complete" && (e.source === "mcp_receipt" || e.receipt));
  return { ...a, endedAt: undefined, artifactStatus: a.artifactStatus === "complete" && !verified ? "unknown" : a.artifactStatus };
}

/** A line's owner can change without changing its identity. Exact owner wins; an
 * unambiguous prior owner can supply history after a move. Never guess where
 * legacy duplicate IDs have conflicting records. */
export function findLineRecordKey<T extends {projectId:string;lineId:string}>(
  records:Record<string,T>, projectId:string, lineId:string
):string|undefined {
  const direct=`${projectId}:${lineId}`;
  if(records[direct]) return direct;
  const same=Object.entries(records).filter(([,r])=>r.projectId===projectId&&r.lineId===lineId);
  if(same.length===1) return same[0][0];
  if(same.length>1) return;
  const prior=Object.entries(records).filter(([,r])=>r.lineId===lineId);
  return prior.length===1?prior[0][0]:undefined;
}
/** A human changing a checklist is not a new scheduler observation. */
export function hasIndependentRunEvidence(a:Evidence):boolean {
  return a.source==="mcp_receipt" || Boolean(a.receipt) ||
    Boolean(a.statusHistory?.some(e=>e.source==="mcp_receipt"||e.receipt));
}

/** Read-time projection only. An automatic outline roll-up is an observation of the
 * checklist, not a new observation of a numbered job. Keep the raw history intact. */
type StatusEventView<S extends string> = {
  status:S; source?:string; receipt?:string; summary?:string; occurredDate?:string;
  startedAt?:string; endedAt?:string; artifactStatus?:string; recordedAtMs?:number; seq?:number
};
export function isOutlineRollup(e:{source?:string;receipt?:string;summary?:string}) {
  return e.source === "ui_click" && !e.receipt && e.summary === "任务状态联动（非作业回执）";
}
export function numberedJobView<S extends string,E extends StatusEventView<S>>(
  jobId:string|undefined, events:readonly E[], latest:E
) {
  if (!jobId || !isOutlineRollup(latest)) return undefined;
  const explicit = [...events].filter(e=>!isOutlineRollup(e)).at(-1);
  return {status:explicit?.status ?? "unknown", taskStatus:latest.status,
    statusOrigin:"outline_rollup" as const, lastExplicitStatusDate:explicit?.occurredDate,
    explicit, hasIndependentReceipt: Boolean(explicit && (explicit.source==="mcp_receipt" || explicit.receipt))};
}
