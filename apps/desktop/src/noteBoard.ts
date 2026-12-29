import type { ProjectTask } from "./types";

export type Point={x:number;y:number};
export type BoardLink={project:string;line:string};
export type Card=Point & {
  id:string;title:string;body?:string;parent?:string;links?:BoardLink[];archived?:boolean;
};
export type Board=Record<string,Card>;
export const PRIMARY="main";
export const SUMMARY="nSummary";
export function mainCard():Card{return {id:PRIMARY,x:0,y:0,title:""}}
export function cards(p:ProjectTask):Board {
  const b=p.board??{};
  return (p.notes?.trim()&&!b.main)?{main:mainCard(),...b}:b;
}
export const bodyOf=(p:ProjectTask,n:Card)=>n.id===PRIMARY?p.notes||"":n.body||"";
export const snippet=(s:string)=>s.slice(0,350).replace(/^#{1,6}\s+/gm,"").replace(/!\[([^\]]*)\]\([^)]*\)/g,"〔图片 $1〕").replace(/[*_\x60]/g,"").replace(/\s+/g," ").trim();
export const cardTitle=(p:ProjectTask,n:Card)=>n.title.trim()||snippet(bodyOf(p,n).split("\n",1)[0]).slice(0,36)||(n.id===PRIMARY?"主笔记":"未命名笔记");

export function validParent(b:Board,id:string,parent?:string){
  const seen=new Set([id]);
  for(let a=parent;a;a=b[a].parent){
    if(!Object.hasOwn(b,a)||seen.has(a))return false;
    seen.add(a);
  }
  return true;
}
export function validateBoard(b:Board){
  if(!b||typeof b!=="object"||Array.isArray(b)) throw Error("白板结构错误");
  for(const [id,n] of Object.entries(b)){
    if(!/^(main|n[a-zA-Z0-9_-]{1,80})$/.test(id)||n?.id!==id||!Number.isFinite(n.x)||!Number.isFinite(n.y)||
      typeof n.title!=="string"||(id===PRIMARY?n.body!==undefined:typeof n.body!=="string")||
      (n.parent!==undefined&&typeof n.parent!=="string")||!validParent(b,id,n.parent)||
      (n.archived!==undefined&&typeof n.archived!=="boolean")||
      (n.links!==undefined&&(!Array.isArray(n.links)||n.links.some(l=>typeof l?.project!=="string"||typeof l.line!=="string"))))
      throw Error("白板数据异常，已停止保存");
  }
  return b;
}
// Keep legacy Markdown in its original section. No delimiters inside user text.
export function boardToken(p:ProjectTask){
  if(p.boardRaw!==undefined)return " boardV1="+p.boardRaw;
  if(!p.board||!Object.keys(p.board).length)return "";
  const bytes=new TextEncoder().encode(JSON.stringify(validateBoard(p.board)));
  let binary="";
  for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return " boardV1="+btoa(binary);
}
export function readBoard(meta:string):Pick<ProjectTask,"board"|"boardRaw">{
  const token=meta.match(/(?:^|\s)boardV1=([^\s>]*)/)?.[1];
  if(token===undefined)return {};
  try{
    const data=Uint8Array.from(atob(token),c=>c.charCodeAt(0));
    return {board:validateBoard(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(data)))};
  }catch{return {boardRaw:token}}
}
export function editCard(p:ProjectTask,id:string,patch:Partial<Omit<Card,"id">>,stamp?:string):ProjectTask{
  if(p.boardRaw!==undefined) return p;
  const b=cards(p);
  const n=b[id];
  if(!n&&id!==PRIMARY)return p;
  const c={...(n||mainCard()),...patch};
  if(!validParent(b,id,c.parent))return p;
  const result={...p,board:{...b,[id]:c}};
  if(id===PRIMARY&&patch.body!==undefined){result.notes=patch.body;delete c.body}
  if(stamp)result.updatedAt=stamp;
  return result;
}
// A relationship edit is scoped to the same board and expected old parent. Never rebuild cards or move coordinates.
export function reparentCard(p:ProjectTask,projectId:string,id:string,expectedParent:string|undefined,parent:string|undefined,stamp?:string):ProjectTask {
  if(p.id!==projectId || p.boardRaw!==undefined) return p;
  const b=cards(p), child=b[id];
  if(!child || child.archived || child.parent!==expectedParent || parent===expectedParent ||
    (parent!==undefined && (!b[parent] || b[parent].archived || !validParent(b,id,parent)))) return p;
  return editCard(p,id,{parent},stamp);
}
export function addCard(p:ProjectTask,n:Card){
  const b=cards(p);
  if(p.boardRaw!==undefined||b[n.id]||!validParent(b,n.id,n.parent))return p;
  return {...p,board:{...b,[n.id]:n}};
}
export function layout(list:Card[]){
  const positions:Record<string,Point>={};
  let col=0;
  function place(n:Card,depth:number):number{
    const children=list.filter(c=>c.parent===n.id);
    const xs=children.map(child=>place(child,depth+1));
    const x=xs.length?(xs[0]+xs[xs.length-1])/2:col++*322;
    positions[n.id]={x,y:depth*240};
    return x;
  }
  list.filter(n=>!list.some(c=>c.id===n.parent)).forEach(n=>place(n,0));
  return positions;
}
export function resolveLink(projects:ProjectTask[],l:BoardLink){
  const find=(p:ProjectTask)=>p.lines.find(row=>row.id===l.line);
  const exact=projects.find(p=>p.id===l.project&&find(p));
  const matches=exact?[exact]:projects.filter(find);
  if(matches.length!==1)return;
  const project=matches[0];
  return {project,row:find(project)!};
}

export function ensureSummary(p:ProjectTask){
 const b=cards(p);if(b[SUMMARY])return p;
 const active=Object.values(b).filter(c=>!c.archived);
 const y=Math.min(0,...active.map(n=>n.y)),x=active.length?Math.max(...active.map(n=>n.x))+322:0;
 return addCard(p,{id:SUMMARY,title:"总结笔记",body:"",x,y});
}

/** Human-facing export. Never leak the encoded storage envelope or archived notes. */
export function exportBoardText(p:ProjectTask){
  if(!p.board)return p.notes||"";
  const b=cards(p);
  const all=Object.values(b).filter(n=>!n.archived);
  const out:string[]=[];
  function visit(n:Card,depth:number){
    const body=bodyOf(p,n);
    if(body.trim()||n.title.trim()){
      if(n.id!==PRIMARY||n.title.trim())out.push("#".repeat(Math.min(6,3+depth))+" "+cardTitle(p,n));
      if(body.trim())out.push(body.trim());
    }
    all.filter(c=>c.parent===n.id).forEach(c=>visit(c,depth+1));
  }
  all.filter(n=>!n.parent||b[n.parent]?.archived).forEach(n=>visit(n,0));
  return out.join("\n\n");
}

/** Deterministic color slot based on card ID so adding/deleting cards never shifts others' colors. */
export function stableCardToneIndex(id:string,total:number):number{
  if(total<=0)return 0;
  let hash=2166136261;
  for(let i=0;i<id.length;i++){
    hash^=id.charCodeAt(i);
    hash=Math.imul(hash,16777619);
  }
  hash^=hash>>>16;
  hash=Math.imul(hash,2246822507);
  hash^=hash>>>13;
  return (hash>>>0)%total;
}

export function descendantIds(b:Board,rootId:string,includeArchived=false):string[]{
  const out:string[]=[];
  const seen=new Set<string>([rootId]);
  const stack=[rootId];
  while(stack.length){
    const cur=stack.pop()!;
    for(const n of Object.values(b)){
      if(n.parent===cur&&!seen.has(n.id)){
        if(includeArchived||!n.archived){
          seen.add(n.id);
          out.push(n.id);
        }
        stack.push(n.id);
      }
    }
  }
  return out;
}

function nearestSurvivingAncestor(b:Board,startParent:string|undefined,removed:Set<string>):string|undefined{
  const seen=new Set<string>();
  let cur=startParent;
  while(cur&&!seen.has(cur)){
    seen.add(cur);
    if(!removed.has(cur)&&Object.hasOwn(b,cur))return cur;
    cur=b[cur]?.parent;
  }
  return undefined;
}

export type BoardSnapshot={board?:Board;notes:string};
export function snapshotBoard(p:ProjectTask):BoardSnapshot{
  return {
    board:p.board?structuredClone(p.board):undefined,
    notes:p.notes||""
  };
}
export function restoreBoardSnapshot(p:ProjectTask,snap:BoardSnapshot,stamp?:string):ProjectTask{
  if(p.boardRaw!==undefined)return p;
  const next:ProjectTask={...p,notes:snap.notes,board:snap.board?structuredClone(snap.board):undefined};
  if(stamp)next.updatedAt=stamp;
  return next;
}

export function archiveCard(
  p:ProjectTask,
  id:string,
  opts?:{includeChildren?:boolean;stamp?:string}
):ProjectTask{
  if(p.boardRaw!==undefined)return p;
  const b=cards(p);
  const target=b[id];
  if(!target)return p;
  const next:Board={};
  for(const [k,v] of Object.entries(b))next[k]={...v};
  const affected=new Set<string>([id]);
  if(opts?.includeChildren){
    for(const childId of descendantIds(next,id,false))affected.add(childId);
  }else{
    const promoteTo=target.parent&&!next[target.parent]?.archived?target.parent:undefined;
    for(const n of Object.values(next)){
      if(n.parent===id&&!n.archived){
        if(promoteTo)n.parent=promoteTo;
        else delete n.parent;
      }
    }
  }
  for(const aid of affected){
    if(next[aid])next[aid]={...next[aid],archived:true};
  }
  validateBoard(next);
  const result:ProjectTask={...p,board:next};
  if(opts?.stamp)result.updatedAt=opts.stamp;
  return result;
}

export function deleteCard(
  p:ProjectTask,
  id:string,
  opts?:{includeChildren?:boolean;stamp?:string}
):ProjectTask{
  if(p.boardRaw!==undefined)return p;
  const b=cards(p);
  if(!b[id])return p;
  const removed=new Set<string>([id]);
  if(opts?.includeChildren){
    for(const childId of descendantIds(b,id,true))removed.add(childId);
  }
  const next:Board={};
  for(const [k,v] of Object.entries(b)){
    if(removed.has(k))continue;
    const copy:Card={...v};
    if(copy.parent&&removed.has(copy.parent)){
      const anc=nearestSurvivingAncestor(b,copy.parent,removed);
      if(anc)copy.parent=anc;
      else delete copy.parent;
    }
    next[k]=copy;
  }
  validateBoard(next);
  const result:ProjectTask={
    ...p,
    board:Object.keys(next).length?next:undefined,
    notes:removed.has(PRIMARY)?"":p.notes
  };
  if(opts?.stamp)result.updatedAt=opts.stamp;
  return result;
}

export function clearArchivedCards(p:ProjectTask,stamp?:string):ProjectTask{
  if(p.boardRaw!==undefined)return p;
  const b=cards(p);
  const removed=new Set<string>(Object.values(b).filter(n=>n.archived).map(n=>n.id));
  if(!removed.size)return p;
  const next:Board={};
  for(const [k,v] of Object.entries(b)){
    if(removed.has(k))continue;
    const copy:Card={...v};
    if(copy.parent&&removed.has(copy.parent)){
      const anc=nearestSurvivingAncestor(b,copy.parent,removed);
      if(anc)copy.parent=anc;
      else delete copy.parent;
    }
    next[k]=copy;
  }
  validateBoard(next);
  const result:ProjectTask={
    ...p,
    board:Object.keys(next).length?next:undefined,
    notes:removed.has(PRIMARY)?"":p.notes
  };
  if(stamp)result.updatedAt=stamp;
  return result;
}

export function duplicateCard(
  p:ProjectTask,
  id:string,
  opts:{newId:string;x?:number;y?:number;stamp?:string}
):ProjectTask{
  if(p.boardRaw!==undefined)return p;
  const b=cards(p);
  const src=b[id];
  if(!src||b[opts.newId])return p;
  const baseTitle=cardTitle(p,src);
  const copy:Card={
    id:opts.newId,
    title:baseTitle.endsWith("副本")?baseTitle:`${baseTitle} 副本`,
    body:bodyOf(p,src),
    x:Math.round(opts.x??src.x+32),
    y:Math.round(opts.y??src.y+32),
    ...(src.parent&&b[src.parent]&&!b[src.parent].archived?{parent:src.parent}:{}),
    ...(src.links?.length?{links:src.links.map(l=>({...l}))}:{})
  };
  const next={...b,[opts.newId]:copy};
  validateBoard(next);
  const result:ProjectTask={...p,board:next};
  if(opts.stamp)result.updatedAt=opts.stamp;
  return result;
}

