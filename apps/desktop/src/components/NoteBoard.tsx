import React,{useState,useRef,useEffect,useLayoutEffect} from "react";
import {ensureSummary,addCard,bodyOf,cards,cardTitle,editCard,layout,PRIMARY,SUMMARY,resolveLink,snippet,validParent,type Card,type Point} from "../noteBoard";
import {summaryText} from "../noteSummary";
import {nowProjectStamp} from "../projectUtils";
import {stripHtml,uid} from "../utils";
import type {ProjectTask} from "../types";
import type {SearchJump} from "../searchNavigation";
import "./noteBoard.css";

type Props={
 project:ProjectTask; projects:ProjectTask[]; accent:string; light:boolean;
 update:(fn:(prev:ProjectTask)=>ProjectTask)=>void;
 showSummary:number; jump?:SearchJump|null; onLine?:(project:string,line:string)=>void;
 focus:boolean; exitFocus:()=>void;
 stageExpanded?:boolean;
 children:(id:string,value:string,save:(body:string)=>void)=>React.ReactNode;
};
const W=288,H=184;
const tones=["#bf6843","#408778","#bf8c36","#6382ad","#9971a1"];
type Camera=Point&{k:number};
type Drag={pointer:number;id:string;start:Point;from:Point;scale:number;pos?:Point};
const origin={x:0,y:0,k:1};
const clamp=(x:number,a:number,b:number)=>Math.min(b,Math.max(a,x));

function center(list:Point[],w:number,h:number):Camera{
 if(!list.length)return origin;
 const xs=list.map(p=>p.x),ys=list.map(p=>p.y);
 const x=Math.min(...xs),y=Math.min(...ys),dx=Math.max(...xs)-x+W,dy=Math.max(...ys)-y+H;
 const k=clamp(Math.min((w-46)/dx,(h-96)/dy),.12,1);
 return {x:(w-dx*k)/2-x*k,y:(h-dy*k)/2-y*k-6,k};
}

export function NoteBoard({project:p,projects,accent,light,update,jump,showSummary,onLine,focus,exitFocus,stageExpanded=false,children}:Props){
 const map=cards(p), all=Object.values(map), live=all.filter(n=>!n.archived), archived=all.filter(n=>n.archived);
 const [id,select]=useState(""), [tree,setTree]=useState(false), [reading,setReading]=useState(false);
 const [bin,setBin]=useState(false),[query,search]=useState(""),[picker,setPicker]=useState(false);
 const [filter,setFilter]=useState(""),[fold,setFold]=useState<string[]>([]);
 const [cam,setCam]=useState<Camera|null>(null),[auto,setAuto]=useState(origin);
 const [undo,setUndo]=useState<Array<{id:string;pos:Point}>>([]);
 const [moving,move]=useState<(Point&{id:string})|null>(null);
 const drag=useRef<Drag|null>(null),box=useRef<HTMLDivElement>(null),root=useRef<HTMLDivElement>(null);
 const current=map[id] as Card|undefined;
 const editing=!!id&&!!current&&!current.archived;
 const visible=live.filter(n=>{
   for(let parent=n.parent;parent&&!map[parent].archived;parent=map[parent].parent)if(fold.includes(parent))return false;
   return true;
 });
 const grid=tree||reading?layout(visible):{};
 const pos=(n:Card):Point=>moving?.id===n.id?moving:grid[n.id]||n;
 const camera=cam||auto;
 const list=[p,...projects.filter(a=>a.id!==p.id)];
 const label=p.kind==="topic"?"课题笔记":"任务笔记";
 const style={"--nb-accent":accent,"--nb-paper":light?"#fffdf8":"#302f2e","--nb-bg":light?"#faf6ee":"#242322","--nb-ink":light?"#382f29":"#f2eae2"} as React.CSSProperties;
 function change(key:string,patch:Partial<Card>,text=false){
   update(prev=>prev.id===p.id?editCard(prev,key,patch,text?nowProjectStamp():undefined):prev);
 }
 function open(key:string){
   select(key);setPicker(false);search("");setBin(false);
   requestAnimationFrame(()=>root.current?.scrollIntoView({block:"nearest"}));
 }
 function back(){
   exitFocus();select("");setPicker(false);
   requestAnimationFrame(()=>root.current?.scrollIntoView({block:"nearest"}));
 }
 useEffect(()=>{
   if(jump?.hit.kind==="project-note"){
     const target=jump.hit.cardId||PRIMARY;
     if(map[target]&&!map[target].archived)open(target);
   }
 },[jump?.seq]);
 useEffect(()=>{if(id&&!editing)back()},[id,editing]);
 useLayoutEffect(()=>{
   const el=box.current;if(!el)return;
   const fit=()=>{
     if(el.clientWidth<10||el.clientHeight<10)return;
     setAuto(center(visible.map(pos),el.clientWidth,el.clientHeight));
   };
   fit();const ro=new ResizeObserver(fit);ro.observe(el);return ()=>ro.disconnect();
 },[editing,reading,tree,stageExpanded,visible.map(n=>[n.id,n.parent,n.x,n.y].join(",")).join("|")]);
 const lastSummary=useRef(0);
 useEffect(()=>{
   if(showSummary>0&&lastSummary.current!==showSummary){lastSummary.current=showSummary;open(SUMMARY)}
 },[showSummary]);
 function summarize(){
   if(!map[SUMMARY]){
     update(prev=>prev.id===p.id?ensureSummary(prev):prev);
     setCam(null);
   }
   setReading(false);setFold([]);open(SUMMARY);
 }
 function create(parent?:Card,at?:Point){
   const first=!map.main;
   const key=first?PRIMARY:"n"+uid()+uid();
   let x=at?.x??parent?.x??0,y=at?.y??(parent?parent.y+H+64:0);
   if(!at){
     let i=0;
     while(live.some(n=>Math.abs(n.x-x)<W+16&&Math.abs(n.y-y)<H+18)){
       i++;x=(parent?.x||0)+(i%3)*(W+34);y=(parent?parent.y+H+64:0)+Math.floor(i/3)*(H+38);
     }
   }
   const n:Card={id:key,title:"",x:Math.round(x),y:Math.round(y),parent:parent?.id,...(first?{}:{body:""})};
   update(prev=>prev.id===p.id?addCard(prev,n):prev);
   setTree(false);setReading(false);setFold([]);setCam(null);setFilter("");open(key);
 }
 function zoom(r:number){
   const el=box.current;if(!el)return;
   const x=el.clientWidth/2,y=el.clientHeight/2,k=clamp(camera.k*r,.12,2);
   setCam({x:x-(x-camera.x)*k/camera.k,y:y-(y-camera.y)*k/camera.k,k});
 }
 function start(e:React.PointerEvent<HTMLDivElement>){
   if(e.button!==0||drag.current||(e.target as Element).closest("button,input,select"))return;
   const key=(e.target as Element).closest<HTMLElement>("[data-card]")?.dataset.card||"";
   const {x,y}=key?pos(map[key]):camera;
   drag.current={id:key,pointer:e.pointerId,from:{x,y},start:{x:e.clientX,y:e.clientY},scale:key?camera.k:1};
   e.currentTarget.setPointerCapture(e.pointerId);
 }
 function motion(e:React.PointerEvent){
   const d=drag.current;if(!d||e.pointerId!==d.pointer)return;
   const dx=e.clientX-d.start.x,dy=e.clientY-d.start.y;
   if(!d.pos&&Math.hypot(dx,dy)<5)return;
   d.pos={x:Math.round(d.from.x+dx/d.scale),y:Math.round(d.from.y+dy/d.scale)};
   if(!d.id)setCam({...d.pos,k:camera.k});
   else if(!tree)move({...d.pos,id:d.id});
 }
 function end(e:React.PointerEvent){
   const d=drag.current;if(!d||e.pointerId!==d.pointer)return;
   drag.current=null;move(null);
   if(!d.id||e.type!=="pointerup")return;
   if(!d.pos)open(d.id);
   else if(!tree){
     setCam(camera);
     setUndo(old=>[...old.slice(-29),{id:d.id,pos:d.from}]);change(d.id,d.pos);
   }
 }
 if(p.boardRaw!==undefined)return <div role="alert">白板信息无法读取，已保留原始数据。请先备份并检查项目文件。<pre style={{whiteSpace:"pre-wrap"}}>{p.notes}</pre></div>;
 if(current&&editing){
   const links=current.links||[],q=query.trim().toLowerCase();
   const options=picker?list.flatMap(project=>project.lines.filter(l=>l.type!=="image").map(row=>({project,row,text:stripHtml(row.html)})))
     .filter(o=>o.text&&(o.project.title+" "+o.text).toLowerCase().includes(q)).slice(0,80):[];
   return <div ref={root} style={style} className={focus?"h-full flex flex-col min-h-0":""}>
     <div className="nb nb-edit" key={id}>
       <div className="nb-bar">
         <button className="nb-action" onClick={back}>← 返回白板</button>
         <input readOnly={id===SUMMARY} aria-label="笔记标题" className="nb-name" placeholder={id===PRIMARY?"主笔记 · 可填写标题":"笔记标题"} value={current.title} onChange={e=>change(id,{title:e.target.value},true)}/>
         <select aria-label="上级笔记" value={current.parent||""} onChange={e=>{change(id,{parent:e.target.value||undefined});setFold([])}}>
           <option value="">独立笔记</option>
           {all.filter(n=>(!n.archived||n.id===current.parent)&&validParent(map,id,n.id)).map(n=><option key={n.id} value={n.id}>上级 · {cardTitle(p,n)}</option>)}
         </select>
         <button onClick={()=>create(current)}>＋ 子笔记</button>
         <button aria-pressed={picker} onClick={()=>setPicker(!picker)}>关联待办 {links.length||""}</button>
         {id!==PRIMARY&&id!==SUMMARY&&<button onClick={()=>{change(id,{archived:true});back();setBin(true)}}>收起到归档</button>}
       </div>
       {id===SUMMARY&&<SummaryPanel project={p} list={list} onOpen={open} append={text=>change(id,{body:current.body?current.body.trimEnd()+"\n\n"+text:text},true)}/>}
       {!!links.length&&<div className="nb-bar">{links.map((l,i)=>{
         const target=resolveLink(list,l);
         return <span key={i}><button disabled={!target||!onLine} onClick={()=>{if(target){back();onLine?.(target.project.id,target.row.id)}}}>{target?"↗ "+target.project.title+" / "+stripHtml(target.row.html).slice(0,34):"待办暂不可用"}</button>
           <button title="取消关联，不会删除原待办" onClick={()=>change(id,{links:links.filter((_,j)=>j!==i)})}>×</button></span>
       })}</div>}
       {picker&&<div className="nb-picker"><input autoFocus placeholder="搜索长任务或待办…" value={query} onChange={e=>search(e.target.value)}/>
         {!options.length&&<div>未找到匹配项</div>}
         {options.map(o=>{
           const i=links.findIndex(l=>l.line===o.row.id&&l.project===o.project.id);
           return <button key={o.project.id+":"+o.row.id} aria-pressed={i>=0} onClick={()=>change(id,{links:i>=0?links.filter((_,j)=>j!==i):[...links,{project:o.project.id,line:o.row.id}]})}>{i>=0?"✓ ":"＋ "}{o.project.title} / {o.text}</button>
         })}
       </div>}
     </div>
     <React.Fragment key={id+"-editor"}>{children(id,bodyOf(p,current),body=>change(id,{body},true))}</React.Fragment>
   </div>;
 }
 const order=[...visible].sort((a,b)=>(grid[a.id]?.y||0)-(grid[b.id]?.y||0)||(grid[a.id]?.x||0)-(grid[b.id]?.x||0));
 const q=filter.trim().toLowerCase();
 return <div className="nb" ref={root} style={style} data-note-board={p.id} data-stage-expanded={stageExpanded ? "true" : undefined}>
   <div className="nb-bar">
     <strong>{label}</strong><small>{live.length} 篇</small>
     <input type="search" value={filter} placeholder="查找这面墙…" onChange={e=>setFilter(e.target.value)}/>
     <span style={{flex:1}}/>
     {archived.length>0&&<button aria-pressed={bin} onClick={()=>setBin(!bin)}>归档 {archived.length}</button>}
     <button aria-pressed={!reading} onClick={()=>setReading(false)}>▦ 自由白板</button>
     <button aria-pressed={reading} onClick={()=>{setReading(true);setFold([])}}>连读</button>
     <button title="汇总本页大纲、进展、随记与各篇笔记" onClick={summarize}>≡ 总结笔记</button>
     <button className="nb-action" onClick={()=>create()}>＋ 新笔记</button>
   </div>
   {bin&&<div className="nb-picker">{archived.map(n=><button key={n.id} onClick={()=>{change(n.id,{archived:false});setCam(null);setFold([]);setBin(false)}}>恢复 · {cardTitle(p,n)}</button>)}</div>}
   {q&&<div className="nb-picker">{live.filter(n=>(cardTitle(p,n)+" "+bodyOf(p,n)).toLowerCase().includes(q)).map(n=><button key={n.id} onClick={()=>{setFilter("");open(n.id)}}>{cardTitle(p,n)}</button>)}<small>仅搜索本白板 · 清空搜索返回</small></div>}
   {reading?<div className="nb-read">{order.map(n=><section key={n.id}><button onClick={()=>open(n.id)}>{cardTitle(p,n)}　↗ 编辑</button><pre>{bodyOf(p,n)}</pre></section>)}{!live.length&&"还没有笔记"}</div>:
   <div className="nb-canvas" ref={box} onPointerDown={start} onPointerMove={motion} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
     onDoubleClick={e=>{
       if(tree||(e.target as Element).closest("button,[data-card]"))return;
       const r=e.currentTarget.getBoundingClientRect();
       create(undefined,{x:(e.clientX-r.left-camera.x)/camera.k-W/2,y:(e.clientY-r.top-camera.y)/camera.k-H/2});
     }} style={{backgroundPosition:camera.x+"px "+camera.y+"px"}}>
     <span className="nb-tip">{tree?"树形预览 · 返回后保留手摆位置":"拖动卡片摆放 · 双击空白处新建 · 点卡片编辑"}</span>
     {!live.length&&<button className="nb-blank" onClick={()=>create()}>＋　写第一篇笔记</button>}
     <div className="nb-world" style={{transform:"translate("+camera.x+"px,"+camera.y+"px) scale("+camera.k+")"}}>
       <svg width="1" height="1" style={{overflow:"visible",position:"absolute",pointerEvents:"none"}}>
         {visible.map(n=>{
           const parent=n.parent&&map[n.parent];if(!parent||parent.archived)return null;
           const a=pos(parent),b=pos(n),x=a.x+W/2,y=a.y+H,z=b.x+W/2,m=(y+b.y)/2;
           return <path key={n.id} d={`M${x},${y} C${x},${m} ${z},${m} ${z},${b.y}`} fill="none" stroke={accent} strokeWidth={2} opacity={.56}/>;
         })}
       </svg>
       {visible.map(n=>{
         const a=pos(n),kids=live.filter(t=>t.parent===n.id),text=snippet(bodyOf(p,n));
         return <article className="nb-card" key={n.id} data-card={n.id} tabIndex={0}
           onKeyDown={e=>{if(e.target===e.currentTarget&&["Enter"," "].includes(e.key)){e.preventDefault();open(n.id)}}}
           style={{left:a.x,top:a.y,width:W,height:H,"--tone":tones[live.indexOf(n)%tones.length],zIndex:moving?.id===n.id?2:1} as React.CSSProperties}>
           <div className="nb-meta">{n.id===SUMMARY?"自动概览 · 手写总结":n.id===PRIMARY?"主笔记":n.parent&&!map[n.parent].archived?"子笔记":"独立笔记"}<span>⠿</span></div>
           <h3>{cardTitle(p,n)}</h3>
           <p>{text||(n.id===SUMMARY?"查看当前进度、随记和各篇笔记摘要":"点击开始书写…")}</p>
           <footer>
             {kids.length>0&&<button onClick={()=>setFold(f=>f.includes(n.id)?f.filter(k=>k!==n.id):[...f,n.id])}>{fold.includes(n.id)?"▸":"▾"} {kids.length} 篇子笔记</button>}
             {!!n.links?.length&&<button onClick={()=>open(n.id)}>↗ {n.links.length} 条待办</button>}
             <button title="添加子笔记" style={{marginLeft:"auto"}} onClick={()=>create(n)}>＋</button>
           </footer>
         </article>
       })}
     </div>
     {!!live.length&&<div className="nb-tools">
       <button aria-label="缩小" onClick={()=>zoom(.8)}>−</button>
       <button title="适应画布" onClick={()=>setCam(null)}>{Math.round(camera.k*100)}%　全览</button>
       <button aria-label="放大" onClick={()=>zoom(1.25)}>＋</button>
       <button onClick={()=>{setCam(null);setTree(!tree)}}>{tree?"返回手摆":"按树查看"}</button>
       <button disabled={tree||!undo.length} onClick={()=>{const last=undo.at(-1)!;change(last.id,last.pos);setUndo(undo.slice(0,-1));setCam(null)}}>撤销移动</button>
     </div>}
   </div>}
 </div>
}

function SummaryPanel({project,list,onOpen,append}:{project:ProjectTask;list:ProjectTask[];onOpen:(id:string)=>void;append:(s:string)=>void}){
 const digest=React.useMemo(()=>summaryText(project,list),[project,list]);
 const snapshots=project.board?.[SUMMARY]?.body||"";
 return <details className="nb-summary" open>
   <summary>实时概览 · 本地生成，手写总结在下方</summary>
   <div className="nb-read">
     <pre>{digest}</pre>
     <div className="nb-bar">{Object.values(cards(project)).filter(n=>n.id!==SUMMARY&&!n.archived).map(n=>
       <button key={n.id} onClick={()=>onOpen(n.id)}>↗ {cardTitle(project,n)}</button>)}</div>
   </div>
   <button disabled={snapshots.includes(digest)} onClick={()=>append("## 总结快照 · "+nowProjectStamp()+"\n\n"+digest)}>{snapshots.includes(digest)?"本版已写入":"追加概览到总结正文"}</button>
 </details>
}
