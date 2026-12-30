import React, {useMemo,useState} from "react";
import {buildLatestProgress, type ProgressNode} from "../latestProgress";
import {getTaskStatusSpec} from "../taskStatusUtils";
import type {ProjectTask,TaskRunAttempt} from "../types";
export function LatestProgress({project,runs,open}:{project:ProjectTask;runs:ReadonlyMap<string,TaskRunAttempt>;open:(id:string)=>void}){
  const roots=useMemo(()=>buildLatestProgress(project.lines,runs),[project.lines,runs]);
  const [history,setHistory]=useState<Set<string>>(()=>new Set());
  const toggle=(id:string)=>setHistory(prev=>{const n=new Set(prev);n.has(id)?n.delete(id):n.add(id);return n;});
  const render=(n:ProgressNode,level:number):React.ReactNode=>{
    const collapsed=n.complete&&n.children.length>0&&!history.has(n.line.id),sp=getTaskStatusSpec(n.status);
    const descendants=n.children.length>0;
    const childTotal=n.children.reduce((x,c)=>x+c.total,0),childDone=n.children.reduce((x,c)=>x+c.done,0);
    const structural=descendants&&n.line.type!=="todo"&&!n.line.taskStatus&&!n.job;
    const distinctJob=n.job?.jobId&&n.job.status!==n.status;
    const uncertain=n.job?.jobId&&n.job.status==="succeeded"&&(n.job.source!=="mcp_receipt"||n.job.artifactStatus==="missing"||n.job.artifactStatus==="partial");
    return <div key={n.line.id} className="fn-latest-node" data-progress-node={n.line.id} data-progress-complete={n.complete}>
      <div className="fn-latest-row" style={{paddingInlineStart:Math.min(2,level)*12}}>
        {n.complete&&descendants?<button type="button" className="fn-latest-fold" aria-expanded={!collapsed} aria-label={(collapsed?"展开":"收起")+n.label+"完成历史"} onClick={()=>toggle(n.line.id)}>{collapsed?"▸":"▾"}</button>:<span className="fn-latest-indent">{descendants?"▾":"·"}</span>}
        <button type="button" className="fn-latest-label" onClick={()=>open(n.line.id)} title="回原大纲查看、编辑及历史">
          {level>2&&<small>{n.path.filter(Boolean).slice(-2).join(" › ")}</small>}
          <span>{n.label||"未命名"}</span>
        </button>
        {descendants&&childTotal>0&&<button type="button" disabled={!n.complete} className="fn-latest-count" onClick={()=>toggle(n.line.id)} aria-label={n.complete?(collapsed?"展开":"收起")+"完成历史":undefined} style={{color:n.complete?getTaskStatusSpec("succeeded").color:undefined}}>{childDone}/{childTotal}{collapsed?" 已折叠":""}</button>}
        {!structural&&<span className="fn-filter-chip" title={sp.label} style={{color:n.status==="succeeded"&&!n.complete?undefined:sp.color}}>{n.status==="succeeded"&&!n.complete&&descendants?"分支未结":sp.label}</span>}
        {distinctJob&&<span className="fn-filter-chip">作业 #{n.job?.jobId} · {n.job?.status==="unknown"?"待核验":getTaskStatusSpec(n.job!.status as import("../types").TaskStatusKey).label}</span>}
        {uncertain&&<span className="fn-filter-chip">作业 #{n.job?.jobId} · 待核验</span>}
        {(n.line.memo||n.line.memoLogs?.length)&&<button type="button" aria-label="回原大纲查看随记" title="随记" onClick={()=>open(n.line.id)}>✎</button>}
      </div>
      {!collapsed&&n.children.map(c=>render(c,level+1))}
    </div>;
  };
  return <section className="fn-latest-progress" aria-label="最新进度 原位收拢">
    <div className="flex items-center justify-between gap-2 flex-wrap text-[0.72rem] opacity-80"><span>未完成事项全部展开 · 只查看，不改大纲记录</span><button type="button" onClick={()=>setHistory(new Set())}>收起历史</button></div>
    {roots.map(n=>render(n,0))}
  </section>;
}
