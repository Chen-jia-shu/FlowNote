import type {NoteLine, TaskRunAttempt} from "./types";
import {resolveLineTaskStatus} from "./taskStatusUtils";
import {stripHtml} from "./utils";
export type ProgressNode={line:NoteLine; label:string; depth:number; path:string[]; children:ProgressNode[]; status:ReturnType<typeof resolveLineTaskStatus>; job?:TaskRunAttempt; total:number; done:number; complete:boolean; };
/** Independent read-only projection. Images are boundaries just as in computeOutlineTree.
 * Keep actual stable IDs and source order; never write collapse state, task state or the ledger. */
export function buildLatestProgress(lines: NoteLine[], runs:ReadonlyMap<string,TaskRunAttempt>) {
  const roots:ProgressNode[]=[], stack:ProgressNode[]=[];
  for(const line of lines){
    if(line.type==="image"){stack.length=0;continue;}
    const depth=Math.max(0,Math.min(9,line.indent??0));
    while(stack.length&&stack.at(-1)!.depth>=depth) stack.pop();
    const job=runs.get(line.id),label=stripHtml(line.html).trim();
    const node:ProgressNode={line,label,depth,path:stack.map(x=>x.label),children:[],status:resolveLineTaskStatus(line,job),job,total:0,done:0,complete:false};
    (stack.at(-1)?.children??roots).push(node);stack.push(node);
  }
  const visit=(n:ProgressNode)=>{
    n.children.forEach(visit);
    const actual = n.line.type==="todo"||Boolean(n.line.taskStatus||n.line.done||n.line.doing||n.job);
    // A succeeded checkbox is not evidence that a scheduler run or its output was verified.
    const pendingJob = Boolean(n.job?.jobId && (n.job.status!=="succeeded"||n.job.source!=="mcp_receipt"||n.job.artifactStatus==="missing"||n.job.artifactStatus==="partial"));
    n.total=(actual?1:0)+n.children.reduce((a,c)=>a+c.total,0);
    n.done=(actual&&n.status==="succeeded"?1:0)+n.children.reduce((a,c)=>a+c.done,0);
    const selfComplete=actual?n.status==="succeeded"&&!pendingJob:n.children.length>0;
    n.complete=selfComplete&&n.children.every(c=>c.complete)&&n.total>0;
  };
  roots.forEach(visit);return roots;
}
