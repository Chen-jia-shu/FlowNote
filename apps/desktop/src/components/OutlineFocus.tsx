import React,{useMemo} from "react";
import {focusProjects,projectOutlineFocus,type OutlineFilter} from "../outlineFocus";
import {getTaskStatusSpec,TASK_STATUS_OPTIONS} from "../taskStatusUtils";
import type {ProjectTask, TaskLineRunRecord} from "../types";

export function FocusControls({filter,topic,hasTopic,change}:{filter:OutlineFilter;topic:boolean;hasTopic:boolean;change:(f:OutlineFilter,t:boolean)=>void}) {
  const select=(e:React.ChangeEvent<HTMLSelectElement>,f:OutlineFilter,t:boolean)=>{
    const el=e.currentTarget, label=el.getAttribute("aria-label")!;
    change(f,t);
    // Default/editable and filtered/read-only toolbars are separate trees. Keep keyboard users
    // at their chosen control unless they moved focus elsewhere while React committed the switch.
    requestAnimationFrame(()=>{if(!el.isConnected && document.activeElement===document.body)
      document.querySelector<HTMLSelectElement>('.fn-filter-controls select[aria-label="'+CSS.escape(label)+'"]')?.focus({preventScroll:true});});
  };
  return <span className="fn-filter-controls" aria-label="大纲状态筛选">
    <label>状态 <select aria-label="大纲状态" value={filter} onChange={e=>select(e,e.target.value as OutlineFilter,topic)}>
      <option value="all">全部</option><option value="running">进行中</option><option value="actionable">待推进</option>
      {TASK_STATUS_OPTIONS.filter(s=>s.id!=="running").map(s=><option key={s.id} value={s.id}>{s.label}</option>)}
    </select></label>
    {hasTopic && <label>范围 <select aria-label="筛选范围" value={topic?"topic":"current"} onChange={e=>select(e,filter,e.target.value==="topic")}>
      <option value="current">当前长任务</option><option value="topic">本课题全部长任务</option>
    </select></label>}
    {(topic||filter!=="all")&&<button type="button" className="underline" onClick={()=>change("all",false)}>清除</button>}
  </span>;
}
export function FocusResults({project,all,byLine,filter,topic,open}:{project:ProjectTask;all:ProjectTask[];byLine?:Record<string,TaskLineRunRecord>;filter:OutlineFilter;topic:boolean;open:(p:string,l:string)=>void}) {
  const groups=useMemo(()=>focusProjects(project,all,topic).map(p=>projectOutlineFocus(p,filter,byLine,all)).filter(g=>g.count),[project,all,topic,filter,byLine]);
  const count=groups.reduce((n,g)=>n+g.count,0);
  return <section className="fn-filter-results" data-outline-filter={filter} aria-label="筛选结果">
    <p role="status">{count? "匹配 "+count+" 条大纲事项":"没有匹配的事项"}{filter==="actionable"?" · 未开始或失败/阻塞，不含排队":""}</p>
    {groups.map(g=><div key={g.project.id}><h4>{g.project.title}</h4>{g.rows.map(r=><button key={r.line.id} type="button" data-focus-line={r.line.id} data-focus-project={g.project.id} data-match={r.match} title="回到原大纲，查看或编辑此事项与作业历史" onClick={()=>open(g.project.id,r.line.id)} style={{marginInlineStart:Math.min(5,r.depth)*10}}>
      <span className="fn-filter-chip" style={{color:r.match?getTaskStatusSpec(r.status).color:undefined}}>{r.match?getTaskStatusSpec(r.status).label:"上级"}</span><span>{r.label||"未命名上级"}</span>
    </button>)}</div>)}
    {count>0 && <p>点击事项回到原大纲。上级脉络不重复计数。</p>}
  </section>;
}
