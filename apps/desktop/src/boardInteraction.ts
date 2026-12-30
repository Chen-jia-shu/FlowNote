import type { ProjectTask } from "./types";
import { equals, MergeConflict } from "./concurrentMerge";
import { cards, editCard, reparentCard, validateBoard, type Point } from "./noteBoard";
export type BoardPatch=Point & {id:string;parent?:string};
const same=(a:BoardPatch,b:BoardPatch)=>a.x===b.x&&a.y===b.y&&a.parent===b.parent;
export function boardSnapshotMatches(p:ProjectTask,before:BoardPatch[]):boolean {
 if(p.boardRaw!==undefined)return false;
 const b=cards(p);
 return before.every(a=>b[a.id]&&!b[a.id].archived&&same(b[a.id],a));
}
// All-or-nothing transaction: stable identity, expected positions AND relation; never
// touch any body, title, link, attachment or archived card. The inverse is the same function.
export function boardPatches(p:ProjectTask,projectId:string,before:BoardPatch[],after:BoardPatch[],stamp?:string):ProjectTask{
 if(p.id!==projectId||p.boardRaw!==undefined||before.length!==after.length||new Set(before.map(a=>a.id)).size!==before.length)return p;
 const b=cards(p);
 if(!boardSnapshotMatches(p,before)||!before.every((a,i)=>a.id===after[i].id&&Number.isFinite(after[i].x)&&Number.isFinite(after[i].y)))return p;
 if(before.every((a,i)=>same(a,after[i])))return p;
 let next=p;
 for(let i=0;i<after.length;i++){
   const old=before[i],want=after[i];
   if(old.parent!==want.parent){const relation=reparentCard(next,projectId,want.id,old.parent,want.parent,stamp);if(relation===next)return p;next=relation;}
   if(old.x!==want.x||old.y!==want.y)next=editCard(next,want.id,{x:want.x,y:want.y});
 }
 try{validateBoard(cards(next));return next;}catch{return p;}
}
type BoardView={axis:"vertical"|"horizontal";fold:string[];cam:(Point&{k:number})|null;width:number;height:number};
const defaults=():BoardView=>({axis:"vertical",fold:[],cam:null,width:0,height:0});
const viewKey=(root:string,id:string)=>"flownote_board_view_v1:"+root+":"+id;
export function loadBoardView(root:string,id:string):BoardView{
 try {const raw=localStorage.getItem(viewKey(root,id));if(!raw)return defaults();const v=JSON.parse(raw),ok=v.cam&&[v.cam.x,v.cam.y,v.cam.k].every(Number.isFinite)&&v.cam.k>=.12&&v.cam.k<=2&&Math.abs(v.cam.x)<1e8&&Math.abs(v.cam.y)<1e8;
 return {axis:v.axis==="horizontal"?"horizontal":"vertical",fold:Array.isArray(v.fold)?v.fold.filter((f:unknown)=>typeof f==="string").slice(0,10000):[],cam:ok?v.cam:null,width:Number.isFinite(v.width)?v.width:0,height:Number.isFinite(v.height)?v.height:0};}catch{return defaults();}
}
export function saveBoardView(root:string,id:string,v:BoardView){try{localStorage.setItem(viewKey(root,id),JSON.stringify(v));}catch{/* UI preference only */}}

/** Three-way persistence must treat a card's geometry and parent as one intention.
 * Two different moves of the same card must not create a mixed x/y location or
 * an implicitly reparented position, while text edits and other cards still merge.
 */
export function guardBoardGeometryMerge(base:Pick<ProjectTask,"board">,local:Pick<ProjectTask,"board">,remote:Pick<ProjectTask,"board">){
 const b=base.board||{},l=local.board||{},r=remote.board||{};
 const tuple=(n:typeof b[string])=>({x:n.x,y:n.y,parent:n.parent,archived:Boolean(n.archived)});
 for(const id of Object.keys(b)){
   if(!l[id]||!r[id])continue;const x=tuple(b[id]),y=tuple(l[id]),z=tuple(r[id]);
   if(!equals(x,y)&&!equals(x,z)&&!equals(y,z))throw new MergeConflict("board.geometry["+id+"]");
 }
}
