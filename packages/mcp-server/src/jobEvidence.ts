// Shared classification. Never rewrite the user's original text.
const computeContext = /(?:\b(?:QE|GW|BSE\d*|Yambo|slurm|pbs|scf|nscf|vasp|squeue|sbatch)\b|作业|计算|重算|集群|排队|调度|重提|运行中)/i;
function visible(text: string) {
  return text.replace(/<[^>]*>/g, " ")
    .replace(/\b(?:\d{1,3},)+\d{3}\b/g," ")
    .replace(/(?:https?:\/\/|www\.)[^\s，。；]+|(?:[A-Za-z]:)?[\\/][^\s，。；]+/gi, " ")
    .replace(/\b(?:19|20)\d\d[-/.]?(?:0[1-9]|1[0-2])[-/.]?(?:0[1-9]|[12]\d|3[01])\b/g, " ")
    .replace(/\d[\d,.]*\s*(?:态|个|张|行|步|秒|分钟|小时|核|[kmgt]?i?b\b|e?v\b|ry\b|hz\b|s\b|ms\b|%)/gi, " ");
}
export function candidateJob(text: string, parent = ""): string | undefined {
  const clean = visible(text).trim();
  const explicit = [...clean.matchAll(/(?:\bjob(?:[\s_-]*id)?\b|作业(?:号|编号)?|submitted batch job)\s*[:：=#-]?\s*(\d{3,12})(?![\d.])/gi)];
  const ids = new Set(explicit.map(m => m[1]));
  if (ids.size) return ids.size === 1 ? [...ids][0] : undefined;
  const nums = new Set(clean.match(/(?<![\w.,])\d{5,9}(?![\w.,])/g) || []);
  if (nums.size !== 1) return;
  const n = [...nums][0];
  if (computeContext.test(clean) || (/^\d{5,9}$/.test(clean) && computeContext.test(parent))
      || /^\d{5,9}\s+.*\b(?:R|PD|CG|RUNNING|PENDING|COMPLETED|FAILED)\b/.test(clean)) return n;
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
  return Boolean(id && text.includes(id) && !visible(text).includes(id));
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
