import type { NoteLine, ProjectTask, TaskLineRunRecord, TaskStatusKey } from "./types";
import { currentEvidence, findTaskRunLedgerKey, resolveLineTaskStatus } from "./taskStatusUtils";
import { stripHtml } from "./utils";

export type OutlineFilter = "all" | "actionable" | TaskStatusKey;
export function matchesOutlineFilter(filter: OutlineFilter, status: TaskStatusKey) {
  return filter === "all" || filter === status || (filter === "actionable" && (status === "not_started" || status === "failed"));
}
export function focusProjects(current: ProjectTask, all: ProjectTask[], topic: boolean) {
  if (!topic || !current.topicId) return [current];
  return all.filter(p => p.kind !== "topic" && !p.archived && p.topicId === current.topicId);
}
export function projectOutlineFocus(project: ProjectTask, filter: OutlineFilter, byLine: Record<string, TaskLineRunRecord> | undefined, all: ProjectTask[]) {
  const parents: number[] = [], visible = new Set<number>(), matched = new Set<number>();
  const rows: {line: NoteLine; label: string; status: TaskStatusKey; depth: number}[] = [];
  const ledger = byLine ? {schemaVersion: 1 as const, byLine} : undefined;
  for (const line of project.lines) {
    if (line.type === "image") continue;
    const label = stripHtml(line.html).trim(), depth = Math.max(0,line.indent || 0);
    while (parents.length && rows[parents[parents.length-1]].depth >= depth) parents.pop();
    const key = ledger ? findTaskRunLedgerKey(ledger, project.id, line.id, all) : undefined;
    const record = key ? byLine?.[key] : undefined;
    const attempt = record?.attempts.find(a=>a.attemptId === record.currentAttemptId) || record?.attempts.at(-1);
    const status = resolveLineTaskStatus(line, attempt ? currentEvidence(attempt) : undefined);
    const index = rows.length;
    rows.push({line,label,status,depth});
    if (label && matchesOutlineFilter(filter,status)) {
      matched.add(index); visible.add(index);
      for (const parent of parents) visible.add(parent);
    }
    parents.push(index);
  }
  return {project, count: matched.size, rows: rows.flatMap((r,i)=>visible.has(i)?[{...r,match:matched.has(i)}]:[])};
}
