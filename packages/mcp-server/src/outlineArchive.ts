// A line ID, its title, path or indentation is never a task marker.
export type OutlineKind = "todo" | "numbered" | "bullet" | "plain";
export type State = "todo" | "doing" | "done";
export type ExplicitStage = "not_started" | "queued" | "running" | "failed" | "succeeded" | "canceled";
const stages = ["not_started","queued","running","failed","succeeded","canceled"];
export const isExplicitStage=(v:unknown):v is ExplicitStage=>typeof v==="string" && stages.includes(v);

export function isTaskSnapshot(fp:{taskIdentity?:boolean;state?:string;baselineState?:string;taskStatus?:string;baselineTaskStatus?:string},liveTask:boolean|undefined):boolean {
  // New snapshots attest to identity at capture time. If a legacy row was deleted,
  // preserve its dated record rather than rewriting unknown history.
  if(fp.taskIdentity!==undefined)return fp.taskIdentity;
  if(liveTask!==false)return true;
  return [fp.state,fp.baselineState].some(s=>s==="doing"||s==="done") ||
    [fp.taskStatus,fp.baselineTaskStatus].some(s=>isExplicitStage(s)&&s!=="not_started");
}

export interface ArchiveRow {
  kind:OutlineKind; indent:number; text:string; lineId:string; parentLineId?:string;
  box?:string; state?:State; taskStatus?:ExplicitStage; fromProject?:string;
  doingStamp?:string; doneStamp?:string; updStamp?:string; creStamp?:string;
}

export function archiveRows(main:string): ArchiveRow[] {
  const rows:ArchiveRow[]=[];
  const parents:ArchiveRow[]=[];
  let fence="";
  for(const ln of main.split(/\r?\n/)){
    const t=ln.trimStart();
    const delim=/^(\x60{3,}|~{3,})/.exec(t)?.[1];
    if(delim){if(!fence)fence=delim;else if(delim[0]===fence[0]&&delim.length>=fence.length)fence="";continue;}
    if(fence||!t||/^(?:>|<!--|#(?:\s|#)|!\[)/.test(t))continue;
    const id=t.match(/<!--\s*id:([\w-]+)\s*-->/)?.[1]||"";
    const marker=t.match(/^-\s*\[([ xX\-~])\]\s*/);
    const num=t.match(/^\d+\.\s+/),bullet=t.match(/^[-*•]\s+/);
    if(!id&&!marker&&!num&&!bullet)continue;
    const kind:OutlineKind=marker?"todo":num?"numbered":bullet?"bullet":"plain";
    const indent=Math.min(9,Math.floor((ln.match(/^[ \t]*/)?.[0]||"").replace(/\t/g,"  ").length/2));
    const text=t.slice((marker||num||bullet)?.[0].length||0).replace(/\s*<!--.*?-->/g,"").replace(/<[^>]+>/g,"").trim();
    if(!text)continue;
    const tag=t.match(/<!--\s*status:([a-z_]+)\s*-->/)?.[1];
    const taskStatus=isExplicitStage(tag)?tag:undefined;
    const box=marker?.[1].toLowerCase() ?? (taskStatus==="succeeded"?"x":taskStatus==="queued"||taskStatus==="running"||taskStatus==="failed"?"-":taskStatus?" ":undefined);
    const state=box===undefined?undefined:box==="x"?"done":box==="-"||box==="~"?"doing":"todo";
    while(parents.length && parents[parents.length-1].indent>=indent)parents.pop();
    const row:ArchiveRow={kind,lineId:id,indent,text,box,state,taskStatus,
      parentLineId:parents.at(-1)?.lineId||undefined,fromProject:t.match(/<!--\s*from:project:([\w-]+)\s*-->/)?.[1],
      creStamp:t.match(/<!--\s*created:([^>]+?)\s*-->/)?.[1]?.trim(),updStamp:t.match(/<!--\s*updated:([^>]+?)\s*-->/)?.[1]?.trim(),
      doingStamp:t.match(/<!--\s*doing:([^>]+?)\s*-->/)?.[1]?.trim(),doneStamp:t.match(/<!--\s*done:([^>]+?)\s*-->/)?.[1]?.trim()};
    rows.push(row);parents.push(row);
  }
  return rows;
}
