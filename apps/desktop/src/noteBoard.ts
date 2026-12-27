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
