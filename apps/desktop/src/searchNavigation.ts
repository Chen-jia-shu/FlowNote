import type { NoteLine, ProjectTask } from "./types";
import { stripHtml } from "./utils";

export type SearchKind = "project-title" | "project-line" | "project-log" | "project-note" | "project-memo" | "daily-line" | "daily-note" | "daily-memo";
export interface MarkdownSearchAnchor {
  line: number;
  raw: string;
  before: string;
  after: string;
  matchFrom: number;
  matchTo: number;
  signature: string;
}
export interface SearchHit {
  cardId?: string;
  key: string;
  kind: SearchKind;
  ownerId: string;
  label: string;
  text: string;
  lineId?: string;
  logId?: string;
  anchor?: MarkdownSearchAnchor;
  query: string;
}
export interface SearchJump { hit: SearchHit; seq: number }
export interface NoteSearchJump { anchor: MarkdownSearchAnchor; seq: number; onMiss?: () => void }

function linesOf(markdown: string) { return markdown.replace(/\r\n?/g, "\n").split("\n"); }
function signature(markdown: string) {
  let hash = 2166136261;
  for (let i=0; i<markdown.length; i++) hash = Math.imul(hash ^ markdown.charCodeAt(i), 16777619);
  return markdown.length + ":" + (hash >>> 0).toString(16);
}
function markdownHits(markdown: string, query: string) {
  if(!markdown.toLowerCase().includes(query))return [];
  const rows=linesOf(markdown), sig=signature(rows.join("\n"));
  const hits: MarkdownSearchAnchor[]=[];
  rows.forEach((raw,line)=>{
    const matchFrom=raw.toLowerCase().indexOf(query);
    if (matchFrom >= 0) hits.push({line,raw,before:rows[line-1]??"",after:rows[line+1]??"",matchFrom,matchTo:matchFrom+query.length,signature:sig});
  });
  return hits;
}
/** Retain the exact line in an unchanged document. After edits, only relocate
 * if its text is unique or adjacent context identifies a unique occurrence. */
export function resolveMarkdownAnchor(markdown: string, anchor: MarkdownSearchAnchor) {
  const rows=linesOf(markdown); let line=-1;
  if (signature(rows.join("\n"))===anchor.signature && rows[anchor.line]===anchor.raw) line=anchor.line;
  else {
    const candidates=rows.flatMap((raw,i)=>raw===anchor.raw?[i]:[]);
    if (candidates.length===1) line=candidates[0];
    else {
      const contextual=candidates.filter(i=>(rows[i-1]??"")===anchor.before&&(rows[i+1]??"")===anchor.after);
      if (contextual.length===1) line=contextual[0];
    }
  }
  if (line<0) return null;
  return {line,from:anchor.matchFrom,to:anchor.matchTo};
}
export function ancestorIds(lines: NoteLine[], lineId: string): string[] {
  const idx=lines.findIndex(l=>l.id===lineId); if(idx<0)return [];
  let depth=lines[idx].indent??0;
  const out:string[]=[];
  for(let i=idx-1;i>=0 && depth>0;i--){
    if(lines[i].type==="image") continue;
    const d=lines[i].indent??0;
    if(d<depth){out.unshift(lines[i].id); depth=d;}
  }
  return out;
}
export function buildSearchHits(projects: Record<string,ProjectTask>, notes: Record<string,NoteLine[]>, dailyNotes: Record<string,string>, searchQuery: string): SearchHit[] {
  const query=searchQuery.trim().toLowerCase(); if(!query)return [];
  const hits: SearchHit[]=[];
  const add=(kind:SearchKind,ownerId:string,label:string,text:string,lineId?:string,logId?:string,anchor?:MarkdownSearchAnchor)=>{
    hits.push({key:JSON.stringify([kind,ownerId,lineId,logId,anchor?.line]),kind,ownerId,label,text,lineId,logId,anchor,query});
  };
  const match=(text:string)=>text.toLowerCase().includes(query);
  const md=(kind:SearchKind,ownerId:string,label:string,value:string,lineId?:string,logId?:string)=>{
    for(const anchor of markdownHits(value,query))add(kind,ownerId,label+" · 第 "+(anchor.line+1)+" 行",anchor.raw.trim(),lineId,logId,anchor);
  };
  const outline=(ownerId:string,base:string,lines:NoteLine[],scope:"project"|"daily")=>{
    const parents:Array<{depth:number;text:string}>=[];
    lines.forEach((line,i)=>{
      if(line.type==="image")return;
      const depth=line.indent??0;
      const txt=stripHtml(line.html);
      while(parents.length&&parents[parents.length-1].depth>=depth)parents.pop();
      const logs=line.memoLogs||[];
      const rowMatch=match(txt),memoMatch=Boolean(line.memo&&match(line.memo)),matchingLogs=logs.filter(log=>match(log.text));
      if(rowMatch||memoMatch||matchingLogs.length){
        const label=base+" · "+[...parents.map(p=>p.text).filter(Boolean),"第 "+(i+1)+" 项"].join(" / ");
        if(rowMatch)add(scope==="project"?"project-line":"daily-line",ownerId,label,txt,line.id);
        if(memoMatch)md(scope==="project"?"project-memo":"daily-memo",ownerId,label+" · 随记",line.memo!,line.id);
        for(const log of matchingLogs)md(scope==="project"?"project-memo":"daily-memo",ownerId,label+" · 随记 "+log.ts,log.text,line.id,log.id);
      }
      parents.push({depth,text:txt});
    });
  };
  for(const p of Object.values(projects)){
    const base=(p.archived?"归档 · ":"长任务 · ")+p.title;
    if(match(p.title))add("project-title",p.id,base,p.title);
    if(p.kind!=="topic")outline(p.id,base,p.lines,"project");
    for(const log of p.logs)if(match(log.text))add("project-log",p.id,"进展手记 · "+p.title+" · "+log.ts,log.text,undefined,log.id);
    if(p.notes&&!p.board?.main?.archived)md("project-note",p.id,"笔记 · "+p.title,p.notes);
    for(const c of Object.values(p.board||{})){
      if(c.archived)continue;
      const label=p.title+" · "+(c.title||"白板笔记");
      const start=hits.length;
      if(match(c.title))add("project-note",p.id,label,c.title);
      if(c.body)md("project-note",p.id,label,c.body);
      for(let i=start;i<hits.length;i++){hits[i].cardId=c.id;hits[i].key+=":"+c.id}
    }
  }
  for(const [date,markdown] of Object.entries(dailyNotes).sort(([a],[b])=>b.localeCompare(a)))if(markdown)md("daily-note",date,"每日笔记 · "+date,markdown);
  for(const [date,lines] of Object.entries(notes).sort(([a],[b])=>b.localeCompare(a)))outline(date,date,lines,"daily");
  return hits;
}
export function validateSearchHit(hit:SearchHit, projects:Record<string,ProjectTask>, notes:Record<string,NoteLine[]>, dailyNotes:Record<string,string>) {
  const p=hit.kind.startsWith("project-")?projects[hit.ownerId]:undefined;
  if(hit.kind.startsWith("project-")&&!p)return false;
  const lines=p?.lines??notes[hit.ownerId]??[];
  const line=hit.lineId?lines.find(l=>l.id===hit.lineId):undefined;
  let content:string|undefined;
  switch(hit.kind){
    case "project-title":content=p?.title;break;
    case "project-line":case "daily-line":content=line?stripHtml(line.html):undefined;break;
    case "project-log":content=p?.logs.find(l=>l.id===hit.logId)?.text;break;
    case "project-note":{
      const c=p?.board?.[hit.cardId||"main"];
      if(c?.archived)return false;
      content=hit.cardId?(hit.anchor?c?.body:c?.title):p?.notes;
      break;
    }
    case "daily-note":content=dailyNotes[hit.ownerId];break;
    case "project-memo":case "daily-memo":content=hit.logId?line?.memoLogs?.find(l=>l.id===hit.logId)?.text:line?.memo;break;
  }
  return content!==undefined&&(hit.anchor?resolveMarkdownAnchor(content,hit.anchor)!==null:content.toLowerCase().includes(hit.query));
}
export function searchLocationParts(hit:SearchHit) {
  const loc=hit.label.match(/\s(?:·|\/)\s(第 \d+ (?:项|行)|\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/);
  return {label:loc?hit.label.slice(0,loc.index):hit.label, hint:loc?.[1]||""};
}
export function previewSearchText(text:string,query:string) {
  const at=text.toLowerCase().indexOf(query), begin=Math.max(0,at-45), end=Math.min(text.length,Math.max(at,0)+query.length+90);
  const snippet=(begin?"…":"")+text.slice(begin,end)+(end<text.length?"…":"");
  return snippet;
}
export const SEARCH_HIGHLIGHT_MS=5500;
/** Cancellable, scoped, render-aware navigation. Never focus an editable field. */
export function revealSearchElement(find:()=>HTMLElement|null, onMiss?:()=>void, onFound?:(el:HTMLElement)=>void) {
  let frame=0, timer=0, settleTimer=0, element:HTMLElement|null=null, disposed=false,userNavigated=false;
  const started=performance.now();
  const cancelSettle=()=>{userNavigated=true;clearTimeout(settleTimer);};
  const visible=(el:HTMLElement)=>{
    const rect=el.getBoundingClientRect();let top=0,bottom=window.innerHeight;
    for(let p=el.parentElement;p;p=p.parentElement){
      if(["auto","scroll","hidden","clip"].includes(getComputedStyle(p).overflowY)){
        const box=p.getBoundingClientRect();top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom);
      }
    }
    return rect.bottom>top+8 && rect.top<bottom-8;
  };
  const scroll=(target:HTMLElement)=>target.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
  const settle=(until:number)=>{
    if(disposed||userNavigated||performance.now()>until)return;
    const current=find();
    if(current?.isConnected&&current.getClientRects().length){
      if(element!==current){element?.removeAttribute("data-search-highlight");element=current;current.setAttribute("data-search-highlight","true");}
      // Native window undocking/resize and late collapse hydration can reflow
      // after the initial frame. Only correct a target that left its scrollport.
      if(!visible(current))scroll(current);
    }
    settleTimer=window.setTimeout(()=>settle(until),65);
  };
  const poll=()=>{
    if(disposed||userNavigated)return;
    element=find();
    if(element&&element.isConnected&&element.getClientRects().length){
      const target=element;
      scroll(target);
      frame=requestAnimationFrame(()=>{
        if(disposed||userNavigated||!target.isConnected)return;
        if(!visible(target))scroll(target);
        target.setAttribute("data-search-highlight","true");
        onFound?.(target);
        // A memo/preview callback takes over the precise nested positioning.
        // For plain outline/log/title hits stabilize briefly, never for the
        // duration of the highlight, and stop immediately on user navigation.
        if(!onFound)settle(performance.now()+1200);
        timer=window.setTimeout(()=>element?.removeAttribute("data-search-highlight"),SEARCH_HIGHLIGHT_MS);
      });
    }else if(performance.now()-started<2200)frame=requestAnimationFrame(poll);
    else onMiss?.();
  };
  window.addEventListener("wheel",cancelSettle,{passive:true,capture:true});
  window.addEventListener("pointerdown",cancelSettle,true);
  window.addEventListener("keydown",cancelSettle,true);
  frame=requestAnimationFrame(poll);
  return()=>{disposed=true;cancelAnimationFrame(frame);clearTimeout(timer);clearTimeout(settleTimer);element?.removeAttribute("data-search-highlight");
    window.removeEventListener("wheel",cancelSettle,true);
    window.removeEventListener("pointerdown",cancelSettle,true);
    window.removeEventListener("keydown",cancelSettle,true);
  };
}
