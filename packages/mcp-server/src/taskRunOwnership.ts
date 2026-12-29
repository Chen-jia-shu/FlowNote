import type { TaskMigrationRecord, TaskRunAttempt, TaskLineRunRecord } from "./store.js";
import { parseLooseTimestampMs } from "./taskRunReconciler.js";

/** Ownership changes only on a committed project-to-project move naming this stable
 * line. A copy, a matching title/job number, or an unrelated duplicate ID is not a move. */
export function taskRunOwnership(migrations: TaskMigrationRecord[], live?:Map<string,Map<string,{fromProject?:string}>>) {
  const edges=new Map<string, TaskMigrationRecord[]>();
  for(const m of [...migrations].sort((a,b)=>a.epochMs-b.epochMs)){
    if(m.sourceKind!=="project" || m.targetKind!=="project" || m.sourceId===m.targetId ||
       !["move_to_project","promote_to_project"].includes(m.action) || !Number.isFinite(m.epochMs)) continue;
    for(const item of m.items || []) {
      const list=edges.get(item.id) || [];
      if(!list.includes(m)) list.push(m);
      edges.set(item.id,list);
    }
  }
  function owner(origin:string,lid:string,when=Infinity) {
    let current=origin;
    for(const m of edges.get(lid) || []) {
      if(m.epochMs>when) break;
      if(m.sourceId===current) current=m.targetId;
    }
    if(when===Infinity && live && !live.get(current)?.has(lid)){
      const hits=[...live].filter(([,lines])=>lines.get(lid)?.fromProject===current);
      if(hits.length===1) return hits[0][0];
    }
    return current;
  }
  // A live row copied during a committed move can retain its old creation/done
  // stamp. Walk proven moves backwards to avoid attributing that stamp twice.
  function historicalOwner(current:string,lid:string,when:number){
    for(const m of [...(edges.get(lid)||[])].reverse()) {
      if(m.epochMs<=when) break;
      if(m.targetId===current) current=m.sourceId;
    }
    return current;
  }
  function eventTime(a:TaskRunAttempt,date:string) {
    const ev=a.statusHistory?.filter(e=>(e.occurredDate || e.ts?.slice(0,10))===date).at(-1);
    // Respect occurrence time (including backfills), not the time of a later import.
    for(const stamp of [ev?.at,ev?.ts,a.endedAt,a.startedAt]){
      if(stamp?.startsWith(date) && stamp.length>10) {
        const ms=parseLooseTimestampMs(stamp);
        if(ms!==null) {
          const exact=ev?.recordedAtMs || a.recordedAtMs;
          return stamp.length===16 && exact && exact>=ms && exact<ms+60_000 ? exact : ms;
        }
      }
    }
    const recorded=ev?.recordedAtMs || a.recordedAtMs;
    if(recorded && recorded>=Date.parse(date+"T00:00:00") && recorded<=Date.parse(date+"T23:59:59.999")) return recorded;
    return Date.parse(date+"T23:59:59.999");
  }
  function record(records:Record<string,TaskLineRunRecord>,pid:string,lid:string,when=Infinity) {
    const matches=Object.entries(records).filter(([,r])=>r.lineId===lid && owner(r.projectId,lid,when)===pid);
    return matches.length===1 ? matches[0] : matches.find(([,r])=>r.projectId===pid);
  }
  return {owner,historicalOwner,eventTime,record};
}
