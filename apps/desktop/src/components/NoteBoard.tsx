import React, { useState, useRef, useEffect, useLayoutEffect } from "react";
import {useBoardMotion,type MotionPoint} from "../boardMotion";
import {pickRelation,type Rect,type Side,type Action,type RelationTarget} from "../boardRelationHit";
import {
  archiveCard,
  addCard,
  bodyOf,
  cards,
  cardTitle,
  clearArchivedCards,
  deleteCard,
  descendantIds,
  duplicateCard,
  editCard,
  ensureSummary,
  layout,
  PRIMARY,
  restoreBoardSnapshot,
  snapshotBoard,
  stableCardToneIndex,
  SUMMARY,
  resolveLink,
  snippet,
  validParent,
  reparentCard,
  type BoardSnapshot,
  type Card,
  type Point
} from "../noteBoard";
import { summaryText } from "../noteSummary";
import { nowProjectStamp } from "../projectUtils";
import { exportMarkdownFile } from "../exportNoteUtils";
import { saveProject, readCommittedProject, isTauriRuntime } from "../storage";
import { currentRoot, equals } from "../concurrentMerge";
import { boardPatches, boardSnapshotMatches, type BoardPatch, loadBoardView, saveBoardView } from "../boardInteraction";
import { stripHtml, uid } from "../utils";
import type { ProjectTask } from "../types";
import type { SearchJump } from "../searchNavigation";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import "./noteBoard.css";

export type NoteBoardCardMeta = {
  title: string;
  exportTitle: string;
  isPrimary: boolean;
  isSummary: boolean;
};

type Props = {
  project: ProjectTask;
  projects: ProjectTask[];
  accent: string;
  light: boolean;
  update: (fn: (prev: ProjectTask) => ProjectTask) => void;
  showSummary: number;
  jump?: SearchJump | null;
  onLine?: (project: string, line: string) => void;
  focus: boolean;
  exitFocus: () => void;
  stageExpanded?: boolean;

  onEditingChange?: (cardId: string | null) => void;
  children: (
    id: string,
    value: string,
    save: (body: string) => void,
    meta: NoteBoardCardMeta
  ) => React.ReactNode;
};

const W = 288;
const H = 184;
const tones = ["#bf6843", "#408778", "#bf8c36", "#6382ad", "#9971a1"];

type Camera = Point & { k: number };
type Drag = {pointer:number;id:string;start:Point;from:Point;scale:number;pos?:Point;
 cameraStart:Camera; cameraNow:Camera; branch:Record<string,Point>|null; original:Record<string,BoardPatch>};
type MenuState = { cardId: string; x: number; y: number };
type PendingAction = { mode: "archive" | "delete"; cardId: string };
type UndoToast = { label: string; snapshot: BoardSnapshot; restoreSelectId?: string };

const origin: Camera = { x: 0, y: 0, k: 1 };
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
function edgePath(a:Point,b:Point){
 // Continuous anchors blend around card edges as a drag changes direction; avoid side-switch jumps.
 const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
 const ux=len>1e-5?dx/len:0,uy=len>1e-5?dy/len:1;
 const radius=Math.min(W/2/Math.max(Math.abs(ux),1e-6),H/2/Math.max(Math.abs(uy),1e-6));
 const sx=a.x+W/2+ux*radius,sy=a.y+H/2+uy*radius;
 const tx=b.x+W/2-ux*radius,ty=b.y+H/2-uy*radius;
 const gap=Math.max(0,len-2*radius),span=Math.min(105,Math.max(10,gap*.42));
 // Tangents lean into the relative direction, while retaining an organic curve.
 const ax=Math.abs(ux)*ux,ay=Math.abs(uy)*uy,an=Math.hypot(ax,ay)||1;
 return "M"+sx+" "+sy+" C"+(sx+ax/an*span)+" "+(sy+ay/an*span)+" "+(tx-ax/an*span)+" "+(ty-ay/an*span)+" "+tx+" "+ty;
}

function center(list: Point[], w: number, h: number): Camera {
  if (!list.length) return origin;
  const xs = list.map((pt) => pt.x);
  const ys = list.map((pt) => pt.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const dx = Math.max(...xs) - x + W;
  const dy = Math.max(...ys) - y + H;
  const k = clamp(Math.min((w - 46) / dx, (h - 96) / dy), 0.12, 1);
  return { x: (w - dx * k) / 2 - x * k, y: (h - dy * k) / 2 - y * k - 6, k };
}

function buildExportTitle(project: ProjectTask, card: Card): string {
  const title = cardTitle(project, card);
  if (card.id === PRIMARY && !card.title.trim()) return project.title || title;
  return project.title ? `${project.title} - ${title}` : title;
}

export function NoteBoard({
  project: p,
  projects,
  accent,
  light,
  update,
  jump,
  showSummary,
  onLine,
  focus,
  exitFocus,
  stageExpanded = false,

  onEditingChange,
  children
}: Props) {
  const saved=useRef(loadBoardView(currentRoot()||"",p.id));
  const [axis,setAxis]=useState<"vertical"|"horizontal">(saved.current.axis);
  const [reduced,setReduced]=useState(()=>typeof matchMedia!=="undefined"&&matchMedia("(prefers-reduced-motion: reduce)").matches);
  const feel="spring" as const;
  useEffect(()=>{if(typeof matchMedia==="undefined")return;const mq=matchMedia("(prefers-reduced-motion: reduce)");const change=()=>setReduced(mq.matches);mq.addEventListener("change",change);return()=>mq.removeEventListener("change",change);},[]);
  const latestProject=useRef(p);latestProject.current=p;
  const openedRef=useRef<string|null>(null);
  const leaving=useRef(false);
  const map = cards(p);
  const all = Object.values(map);
  const live = all.filter((n) => !n.archived);
  const archived = all.filter((n) => n.archived);

  const [id, select] = useState("");
  const [leaveError,setLeaveError]=useState(false);
  const noteReturn=useRef<string|null>(null);
  const focusReturn=useRef<string|null>(null);
  const composing=useRef(false);
  type Aim={id:string;side:Side;action:Action;childId:string;intersects:boolean;ready:boolean;anchor:Point;serial:number};
  const [aim, setAim] = useState<Aim|null>(null);
  const aimRef = useRef<Aim|null>(null);
  const dwell = useRef<number|undefined>(undefined);
  const serial=useRef(0);
  const [raised,setRaised]=useState<string|null>(null);
  const [relationResult,setRelationResult]=useState<{action:Action;text:string}|null>(null);
  const resultTimer=useRef<number|undefined>(undefined);
  useEffect(()=>()=>clearTimeout(resultTimer.current),[]);
  function announceRelation(action:Action,text:string){
    clearTimeout(resultTimer.current);setRelationResult({action,text});
    resultTimer.current=window.setTimeout(()=>setRelationResult(null),2100);
  }
  const bypassRef=useRef(false);
  const [bypass,setBypass]=useState(false);
  function clearAim(){clearTimeout(dwell.current);if(aimRef.current){aimRef.current=null;setAim(null);}}
  function currentReceiver(px:number,py:number,id:string){
    const el=box.current,canvas=el?.getBoundingClientRect(),d=drag.current;
    if(!el||!canvas||!d?.pos||d.branch||bypassRef.current||px<canvas.left||px>canvas.right||py<canvas.top||py>canvas.bottom||
       document.elementFromPoint(px,py)?.closest(".nb-tools"))return;
    // Use the card's real painted bounds, including grab-scale, not pointer hotspot.
    const card=Array.from(el.querySelectorAll<HTMLElement>("[data-card]")).find(x=>x.dataset.card===id);
    if(!card)return;
    const r=card.getBoundingClientRect(),displayed=pos(map[id]),offsetX=d.cameraNow.x-camera.x,offsetY=d.cameraNow.y-camera.y;
    const mover:Rect={x:r.left+(d.pos.x-displayed.x)*d.scale+offsetX,y:r.top+(d.pos.y-displayed.y)*d.scale+offsetY,w:r.width,h:r.height};
    const hasAncestor=(key:string,ancestor:string)=>{
      const seen=new Set<string>();
      for(let k=map[key]?.parent;k&&map[k]&&!seen.has(k);k=map[k].parent){
        if(k===ancestor)return true;seen.add(k);
      }
      return false;
    };
    const targets:RelationTarget[]=Array.from(el.querySelectorAll<HTMLElement>("[data-card]")).flatMap(node=>{
      const key=node.dataset.card||"";
      if(key===id||!map[key]||map[key].archived)return [];
      const child=map[id]?.parent===key?id:map[key].parent===id?key:"";
      let action:Action="attach",childId=id;
      if(child){if(child===PRIMARY)return [];action="detach";childId=child;}
      else {
        // No implicit restructuring of indirect ancestry and no dragging the primary note under another.
        if(id===PRIMARY||hasAncestor(id,key)||hasAncestor(key,id)||!validParent(map,id,key))return [];
      }
      const t=node.getBoundingClientRect();
      return [{id:key,action,childId,rect:{x:t.left+offsetX,y:t.top+offsetY,w:t.width,h:t.height}}];
    });
    return pickRelation(mover,targets,aimRef.current||undefined);
  }
  function examineAim(px:number,py:number,id:string){
    const target=currentReceiver(px,py,id);
    if(!target){clearAim();return;}
    const old=aimRef.current,stayed=old?.id===target.id&&old.action===target.action&&old.childId===target.childId&&Math.hypot(px-old.anchor.x,py-old.anchor.y)<=9;
    if(stayed&&old){
      if(old.side!==target.side||old.intersects!==target.intersects){
        aimRef.current={...old,side:target.side,intersects:target.intersects};setAim(aimRef.current);
      }
      return;
    }
    clearTimeout(dwell.current);
    const next:Aim={id:target.id,side:target.side,action:target.action,childId:target.childId,intersects:target.intersects,ready:false,anchor:{x:px,y:py},serial:++serial.current};
    aimRef.current=next;setAim(next);
    dwell.current=window.setTimeout(()=>{
      if(drag.current?.id===id&&aimRef.current?.serial===next.serial&&!bypassRef.current){
        aimRef.current={...aimRef.current,ready:true};setAim(aimRef.current);
      }
    },200);
  }
  useEffect(()=>()=>clearTimeout(dwell.current),[]);
  const [reading, setReading] = useState(false);
  const [bin, setBin] = useState(false);
  const [query, search] = useState("");
  const [picker, setPicker] = useState(false);
  const [filter, setFilter] = useState("");
  const [fold, setFold] = useState<string[]>(saved.current.fold);
  const [cam, setCam] = useState<Camera | null>(saved.current.cam);
  const initialViewport=useRef(false),viewportSize=useRef({width:0,height:0});
  const manualCamRef=useRef(cam);manualCamRef.current=cam;
  const [auto, setAuto] = useState<Camera>(origin);
  type Step={label:string,before:BoardPatch[],after:BoardPatch[],axisBefore?:"vertical"|"horizontal"};
  const [steps,setSteps]=useState<Step[]>([]);
  function pick(c:Card):BoardPatch{return {id:c.id,x:c.x,y:c.y,parent:c.parent};}
  function commit(label:string,before:BoardPatch[],after:BoardPatch[],axisBefore?:"vertical"|"horizontal"){
    if(p.boardRaw!==undefined)return;
    const changed=boardPatches(p,p.id,before,after,nowProjectStamp());
    if(changed===p&&!axisBefore)return;
    update(prev=>boardPatches(prev,p.id,before,after,nowProjectStamp()));
    setSteps(old=>[...old.slice(-29),{label,before,after,axisBefore}]);
  }
  function undoStep(){
    const step=steps.at(-1);if(!step)return;
    const exact=step.after.every(a=>{const c=map[a.id];return c&&!c.archived&&a.x===c.x&&a.y===c.y&&a.parent===c.parent});
    if(!exact){showNotice("笔记已更改，未覆盖新操作");setSteps([]);return;}
    update(prev=>boardPatches(prev,p.id,step.after,step.before,nowProjectStamp()));
    if(step.axisBefore)setAxis(step.axisBefore);
    setSteps(old=>old.slice(0,-1));setCam(null);
  }
  function arrange(dir:"vertical"|"horizontal"){
    const before=visible.map(pick);
    // Use idle space in the first column for disconnected single cards in horizontal layout.
    // Do not attach them to any tree or consume an unnecessary leaf row.
    const solo=dir==="horizontal"?visible.filter(n=>n.id!==PRIMARY&&!visible.some(c=>c.id===n.parent||c.parent===n.id)):[];
    const core=visible.filter(n=>!solo.some(c=>c.id===n.id)),pts=layout(core),placed:Record<string,Point>={};
    for(const n of core){const pt=pts[n.id];placed[n.id]=dir==="vertical"?pt:{x:Math.round(pt.y/240*384),y:Math.round(pt.x/322*224)};}
    for(const n of solo){let y=0;while(Object.values(placed).some(pt=>Math.abs(pt.x)<W+24&&Math.abs(pt.y-y)<H+22))y+=224;placed[n.id]={x:0,y};}
    const after=before.map(a=>({...a,...placed[a.id]}));
    commit("树形整理",before,after,axis===dir?undefined:axis);setAxis(dir);setCam(null);
  }
  const [moving, move] = useState<(Point & { id: string }) | null>(null);
  const [held, setHeld]=useState<(Point & {id:string})|null>(null);
  const [branch,setBranch]=useState<Record<string,Point>|null>(null);
  const edgeRaf=useRef(0);
  const [edgePan,setEdgePan]=useState(false);
  const [wheelActive,setWheelActive]=useState(false);
  const wheelCam=useRef<Camera|null>(null),wheelTimer=useRef<number|undefined>(undefined);
  useEffect(()=>()=>{cancelAnimationFrame(edgeRaf.current);clearTimeout(wheelTimer.current);},[]);
  const origins=useRef<Record<string,string>>({});
  const [confirmed,setConfirmed]=useState<string|null>(null);
  const confirmedTimer=useRef<number|undefined>(undefined);
  useEffect(()=>()=>clearTimeout(confirmedTimer.current),[]);

  const [relation,setRelation] = useState<{project:string;id:string;old?:string} | null>(null);
  const [nextParent,setNextParent] = useState("");
  const relationDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dlg=relationDialog.current;
    if (relation?.project===p.id && dlg && !dlg.open) dlg.showModal();
    return () => { if (dlg?.open) dlg.close(); };
  }, [relation,p.id]);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [confirmBinDeleteId, setConfirmBinDeleteId] = useState<string | null>(null);
  const [confirmClearBin, setConfirmClearBin] = useState(false);
  const [undoToast, setUndoToast] = useState<UndoToast | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const drag = useRef<Drag | null>(null);
  const lastPointer=useRef<Point|null>(null);
  const box = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const undoTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const current = map[id] as Card | undefined;
  const editing = !!id && !!current && !current.archived;

  useEffect(() => {
    onEditingChange?.(editing ? id : null);
  }, [editing, id, onEditingChange]);

  useEffect(() => {
    return () => {
      onEditingChange?.(null);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, [onEditingChange]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 2200);
  };

  const pushUndoToast = (label: string, snapshot: BoardSnapshot, restoreSelectId?: string) => {
    setUndoToast({ label, snapshot, restoreSelectId });
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => setUndoToast(null), 9000);
  };

  const visible = live.filter((n) => {
    for (let parent = n.parent; parent && map[parent] && !map[parent].archived; parent = map[parent].parent) {
      if (fold.includes(parent)) return false;
    }
    return true;
  });

  const grid = reading ? layout(visible) : {};
  const wantedCam=cam||auto;
  const targetPos=(n:Card):Point=>grid[n.id]||n;
  function grabbedPos(n:Card):Point|undefined{
    if(branch&&held&&branch[n.id]){
      const base=branch[n.id],q=moving||held;
      return {x:Math.round(base.x+q.x-held.x),y:Math.round(base.y+q.y-held.y)};
    }
    return moving?.id===n.id?moving:held?.id===n.id?held:undefined;
  }
  const points:Record<string,MotionPoint>={"@camera":wantedCam};
  for(const n of visible){const pt=grabbedPos(n)||targetPos(n);points[n.id]={x:pt.x,y:pt.y};}
  const instant=held?["@camera",...(branch?Object.keys(branch):held.id?[held.id]:[])]:wheelActive?["@camera"]:[];
  const visual=useBoardMotion(points,instant,feel,reduced);
  const camera=held||wheelActive?wantedCam:(visual["@camera"] as Camera||wantedCam);
  const pos=(n:Card):Point=>grabbedPos(n)||visual[n.id]||targetPos(n);
  // A reference line is purely visual. Coordinates stay at the pointer-derived position.
  const guide=()=>{
    if(!moving||aimRef.current||edgePan)return null;
    const threshold=6/Math.max(.12,camera.k), origin=pos(map[moving.id]);
    const others=visible.filter(n=>n.id!==moving.id&&!branch?.[n.id]);
    let gx:{v:number;other:Point;d:number}|undefined,gy:{v:number;other:Point;d:number}|undefined;
    for(const n of others){const other=pos(n);const dx=Math.abs(other.x-origin.x),dy=Math.abs(other.y-origin.y);
      if(dx<=threshold&&(!gx||dx<gx.d))gx={v:other.x+W/2,other,d:dx};
      if(dy<=threshold&&(!gy||dy<gy.d))gy={v:other.y+H/2,other,d:dy};
    }
    return {gx,gy,origin};
  };
  const guides=guide();

  useLayoutEffect(()=>{
    // When a previously animating candidate moves away from a stationary pointer, revoke the preview.
    if(moving&&!branch&&lastPointer.current)examineAim(lastPointer.current.x,lastPointer.current.y,moving.id);
  });
  const list = [p, ...projects.filter((a) => a.id !== p.id)];
  const label = p.kind === "topic" ? "课题笔记" : "任务笔记";
  const style = {
    "--nb-accent": accent,
    "--nb-paper": light ? "#fffdf8" : "#302f2e",
    "--nb-bg": light ? "#faf6ee" : "#242322",
    "--nb-ink": light ? "#382f29" : "#f2eae2"
  } as React.CSSProperties;

  function change(key: string, patch: Partial<Card>, text = false) {
    update((prev) => (prev.id === p.id ? editCard(prev, key, patch, text ? nowProjectStamp() : undefined) : prev));
  }

  function open(key: string) {
    if(box.current){setCam(camera);}
    openedRef.current=key&&map[key]?JSON.stringify([map[key],bodyOf(p,map[key])]):null;
    noteReturn.current=key;setLeaveError(false);
    select(key);
    setPicker(false);
    setPendingAction(null);
    setMenu(null);
    search("");
    setBin(false);
    requestAnimationFrame(() => root.current?.scrollIntoView({ block: "nearest" }));
  }

  function back() {
    exitFocus();
    focusReturn.current=noteReturn.current;
    select("");setLeaveError(false);
    setPicker(false);
    setPendingAction(null);
    setMenu(null);
    requestAnimationFrame(() => root.current?.scrollIntoView({ block: "nearest" }));
  }

  async function requestBack(){
    if(leaving.current)return;
    const snapshot=latestProject.current,card=cards(snapshot)[id];
    const changed=card&&JSON.stringify([card,bodyOf(snapshot,card)])!==openedRef.current;
    if(!changed){back();return;}
    leaving.current=true;
    try{
      // Explicit user exit awaits the same guarded persistence used by normal autosave.
      // A simultaneous edit must remain open; never discard a draft or falsely confirm it.

      await saveProject(snapshot);
      if(isTauriRuntime()){
        const actual=await readCommittedProject(snapshot.id,currentRoot()||"");
        const actualCard=actual&&cards(actual)[id];
        if(!actualCard||!card||!equals([actualCard,bodyOf(actual!,actualCard)],[card,bodyOf(snapshot,card)])){setLeaveError(true);return;}
      }
      const latest=latestProject.current, latestCard=cards(latest)[id];
      if(!latestCard||!card||!equals([latestCard,bodyOf(latest,latestCard)],[card,bodyOf(snapshot,card)])){setLeaveError(true);return;}
      back();
    }catch{setLeaveError(true);}
    finally{leaving.current=false;}
  }
  // Return focus to the exact card without scrolling or resetting the user's view.
  useLayoutEffect(()=>{
    if(editing||reading||!focusReturn.current)return;
    const key=focusReturn.current;focusReturn.current=null;
    const raf=requestAnimationFrame(()=>{
      const card=Array.from(box.current?.querySelectorAll<HTMLElement>("[data-card]")||[]).find(el=>el.dataset.card===key);
      if(card)card.focus({preventScroll:true});else box.current?.focus({preventScroll:true});
    });
    return()=>cancelAnimationFrame(raf);
  },[editing,reading,id]);
  useEffect(()=>{
    const cstart=()=>{composing.current=true;},cend=()=>{composing.current=false;};
    window.addEventListener("compositionstart",cstart,true);window.addEventListener("compositionend",cend,true);
    return()=>{window.removeEventListener("compositionstart",cstart,true);window.removeEventListener("compositionend",cend,true);};
  },[]);
  useEffect(()=>{
    function escapeNote(e:KeyboardEvent){
      if(e.key!=="Escape"||e.defaultPrevented||e.isComposing||e.keyCode===229||composing.current||drag.current)return;
      const active=document.activeElement;
      if(active&&active!==document.body&&active!==document.documentElement&&!root.current?.contains(active))return;
      // Dismiss the most local UI surface first. Never let one Escape close two layers.
      if(relation){e.preventDefault();setRelation(null);return;}
      if(menu){e.preventDefault();setMenu(null);return;}
      if(renamingId){e.preventDefault();setRenamingId(null);return;}
      if(pendingAction){e.preventDefault();setPendingAction(null);return;}
      if(picker){e.preventDefault();setPicker(false);search("");return;}
      if(bin){e.preventDefault();setBin(false);return;}
      if(editing){e.preventDefault();e.stopPropagation();void requestBack();return;}
      if(reading){e.preventDefault();setReading(false);focusReturn.current=noteReturn.current;return;}
    }
    window.addEventListener("keydown",escapeNote);
    return()=>window.removeEventListener("keydown",escapeNote);
  },[editing,reading,id,relation,menu,renamingId,pendingAction,picker,bin,p]);

  function performArchive(cardId: string, includeChildren = false) {
    const target = map[cardId];
    if (!target) return;
    const snap = snapshotBoard(p);
    const title = cardTitle(p, target);
    update((prev) =>
      prev.id === p.id ? archiveCard(prev, cardId, { includeChildren, stamp: nowProjectStamp() }) : prev
    );
    setPendingAction(null);
    setMenu(null);
    if (id === cardId || (includeChildren && descendantIds(map, cardId, false).includes(id))) {
      back();
    }
    pushUndoToast(
      includeChildren ? `已归档「${title}」及子笔记` : `已归档「${title}」`,
      snap,
      id === cardId ? cardId : undefined
    );
  }

  function performDelete(cardId: string, includeChildren = false) {
    const target = map[cardId];
    if (!target) return;
    const snap = snapshotBoard(p);
    const title = cardTitle(p, target);
    update((prev) =>
      prev.id === p.id ? deleteCard(prev, cardId, { includeChildren, stamp: nowProjectStamp() }) : prev
    );
    setPendingAction(null);
    setConfirmBinDeleteId(null);
    setMenu(null);
    if (id === cardId || (includeChildren && descendantIds(map, cardId, true).includes(id))) {
      back();
    }
    pushUndoToast(
      includeChildren ? `已删除「${title}」及子笔记` : `已删除「${title}」`,
      snap,
      id === cardId ? cardId : undefined
    );
  }

  function performClearArchive() {
    if (!archived.length) return;
    const snap = snapshotBoard(p);
    const count = archived.length;
    update((prev) => (prev.id === p.id ? clearArchivedCards(prev, nowProjectStamp()) : prev));
    setConfirmClearBin(false);
    setConfirmBinDeleteId(null);
    setBin(false);
    pushUndoToast(`已清空归档（${count} 篇）`, snap);
  }

  function requestArchive(cardId: string) {
    const childCount = descendantIds(map, cardId, false).length;
    if (childCount > 0) {
      setPendingAction({ mode: "archive", cardId });
      setMenu(null);
      return;
    }
    performArchive(cardId, false);
  }

  function requestDelete(cardId: string, forceBanner = false) {
    const childCount = descendantIds(map, cardId, false).length;
    if (forceBanner || childCount > 0 || cardId === PRIMARY || cardId === SUMMARY) {
      setPendingAction({ mode: "delete", cardId });
      setMenu(null);
      return;
    }
    performDelete(cardId, false);
  }

  function handleDuplicate(cardId: string) {
    const src = map[cardId];
    if (!src) return;
    const newId = "n" + uid() + uid();
    update((prev) =>
      prev.id === p.id
        ? duplicateCard(prev, cardId, {
            newId,
            x: src.x + 34,
            y: src.y + 34,
            stamp: nowProjectStamp()
          })
        : prev
    );
    setMenu(null);
    showNotice(`已复制「${cardTitle(p, src)}」✓`);
  }

  function beginRename(card: Card) {
    setMenu(null);
    setRenamingId(card.id);
    setRenameDraft(card.title || "");
  }

  function commitRename() {
    if (!renamingId) return;
    const target = map[renamingId];
    const nextTitle = renameDraft.trim();
    setRenamingId(null);
    if (!target || target.id === SUMMARY) return;
    if (nextTitle !== target.title) {
      change(target.id, { title: nextTitle }, true);
      showNotice("已更新标题 ✓");
    }
  }

  function applyUndoToast() {
    if (!undoToast) return;
    const snap = undoToast.snapshot;
    setUndoToast(null);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    update((prev) => (prev.id === p.id ? restoreBoardSnapshot(prev, snap, nowProjectStamp()) : prev));
    showNotice("已撤销操作 ✓");
  }

  useEffect(() => {
    if (jump?.hit.kind === "project-note") {
      const target = jump.hit.cardId || PRIMARY;
      if (map[target] && !map[target].archived) open(target);
    }
  }, [jump?.seq]);

  useEffect(() => {
    if (id && !editing) back();
  }, [id, editing]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      if (el.clientWidth < 10 || el.clientHeight < 10) return;
      const width=el.clientWidth,height=el.clientHeight,prior=viewportSize.current;
      viewportSize.current={width,height};
      const restore=(c:Camera,oldW:number,oldH:number)=>{
        if(oldW<=0||oldH<=0)return;
        if(Math.abs(width-oldW)<2&&Math.abs(height-oldH)<2)return;
        const k=clamp(c.k*Math.min(width/oldW,height/oldH),.12,2);
        setCam({k,x:width/2-(oldW/2-c.x)*k/c.k,y:height/2-(oldH/2-c.y)*k/c.k});
      };
      if(!initialViewport.current){initialViewport.current=true;
        const prev=saved.current;if(prev.cam)restore(prev.cam,prev.width,prev.height);
      }else if(manualCamRef.current&&!drag.current){
        restore(manualCamRef.current,prior.width,prior.height);
      }
      setAuto(center(visible.map(targetPos),width,height));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    editing,
    reading,
    stageExpanded,
    visible.map((n) => [n.id, n.parent, n.x, n.y].join(",")).join("|")
  ]);

  useEffect(()=>{
    if(!initialViewport.current||held||editing)return;
    const tid=window.setTimeout(()=>saveBoardView(currentRoot()||"",p.id,{axis,fold,cam,...viewportSize.current}),260);
    return()=>window.clearTimeout(tid);
  },[axis,fold,cam,held,editing,p.id]);
  useEffect(()=>{
    const flush=()=>{if(initialViewport.current&&!held&&!editing)saveBoardView(currentRoot()||"",p.id,{axis,fold,cam,...viewportSize.current});};
    window.addEventListener("pagehide",flush);return()=>{window.removeEventListener("pagehide",flush);flush();};
  },[axis,fold,cam,held,editing,p.id]);
  const lastSummary = useRef(0);
  useEffect(() => {
    if (showSummary > 0 && lastSummary.current !== showSummary) {
      lastSummary.current = showSummary;
      open(SUMMARY);
    }
  }, [showSummary]);

  function summarize() {
    if (!map[SUMMARY]) {
      update((prev) => (prev.id === p.id ? ensureSummary(prev) : prev));
    }
    setReading(false);
    setFold([]);
    open(SUMMARY);
  }

  function create(parent?: Card, at?: Point) {
    const first = !map.main;
    const key = first ? PRIMARY : "n" + uid() + uid();
    let x = at?.x ?? parent?.x ?? 0;
    let y = at?.y ?? (parent ? parent.y + H + 64 : 0);
    if (!at) {
      let i = 0;
      while (live.some((n) => Math.abs(n.x - x) < W + 16 && Math.abs(n.y - y) < H + 18)) {
        i++;
        x = (parent?.x || 0) + (i % 3) * (W + 34);
        y = (parent ? parent.y + H + 64 : 0) + Math.floor(i / 3) * (H + 38);
      }
    }
    const n: Card = {
      id: key,
      title: "",
      x: Math.round(x),
      y: Math.round(y),
      parent: parent?.id,
      ...(first ? {} : { body: "" })
    };
    update((prev) => (prev.id === p.id ? addCard(prev, n) : prev));
    setReading(false);
    setFold([]);
    setFilter("");
    open(key);
  }

  function zoom(r: number) {
    const el = box.current;
    if (!el) return;
    const x = el.clientWidth / 2;
    const y = el.clientHeight / 2;
    const k = clamp(camera.k * r, 0.12, 2);
    setCam({ x: x - ((x - camera.x) * k) / camera.k, y: y - ((y - camera.y) * k) / camera.k, k });
  }

  function zoomUnderPointer(e:WheelEvent){
    if(!e.ctrlKey&&!e.metaKey)return;
    e.preventDefault();e.stopPropagation();if(drag.current||!box.current)return;
    const r=box.current.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,c=wheelCam.current||camera;
    const raw=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?80:1),k=clamp(c.k*Math.exp(-raw*.0022),.12,2);
    wheelCam.current={x:x-(x-c.x)*k/c.k,y:y-(y-c.y)*k/c.k,k};
    setCam(wheelCam.current);setWheelActive(true);clearTimeout(wheelTimer.current);
    wheelTimer.current=window.setTimeout(()=>{wheelCam.current=null;setWheelActive(false);},120);
  }
  useEffect(()=>{
    const el=box.current;if(!el)return;el.addEventListener("wheel",zoomUnderPointer,{passive:false});
    return()=>el.removeEventListener("wheel",zoomUnderPointer);
  },[camera.x,camera.y,camera.k,editing,reading]);
  function cancelDrag(){
    const d=drag.current;if(!d)return;
    drag.current=null;lastPointer.current=null;clearAim();bypassRef.current=false;setBypass(false);move(null);setHeld(null);setBranch(null);setEdgePan(false);
    cancelAnimationFrame(edgeRaf.current);edgeRaf.current=0;
    if(box.current?.hasPointerCapture(d.pointer))box.current.releasePointerCapture(d.pointer);
  }
  useEffect(()=>{
    function cancel(e:KeyboardEvent){
      if(e.key==="Escape"&&drag.current&&!e.isComposing&&!composing.current){e.preventDefault();cancelDrag();}
      if(e.key==="Alt"&&drag.current){e.preventDefault();bypassRef.current=true;setBypass(true);clearAim();}
    }
    const up=(e:KeyboardEvent)=>{if(e.key==="Alt"&&drag.current){e.preventDefault();bypassRef.current=false;setBypass(false);}};
    const blur=()=>cancelDrag();
    window.addEventListener("keydown",cancel);window.addEventListener("keyup",up);window.addEventListener("blur",blur);
    return()=>{window.removeEventListener("keydown",cancel);window.removeEventListener("keyup",up);window.removeEventListener("blur",blur);};
  },[]);
  function pointerPosition(d:Drag,px:number,py:number):Point{
    return {x:Math.round(d.from.x+(px-d.start.x-(d.cameraNow.x-d.cameraStart.x))/d.scale),
      y:Math.round(d.from.y+(py-d.start.y-(d.cameraNow.y-d.cameraStart.y))/d.scale)};
  }
  function autoPan(){
    edgeRaf.current=0;
    const d=drag.current,pt=lastPointer.current,r=box.current?.getBoundingClientRect();
    if(!d?.id||!d.pos||!pt||!r){setEdgePan(false);return;}
    // Do not move a valid receiver away from a hovering pointer.
    const speed=(v:number,min:number,max:number)=>v<min+42?Math.min(12,(min+42-v)*.24):v>max-42?-Math.min(12,(v-(max-42))*.24):0;
    const vx=aimRef.current?0:speed(pt.x,r.left,r.right),vy=aimRef.current?0:speed(pt.y,r.top,r.bottom);
    const active=Math.abs(vx)+Math.abs(vy)>.01;
    setEdgePan(active);
    if(active){
      d.cameraNow={...d.cameraNow,x:d.cameraNow.x+vx,y:d.cameraNow.y+vy};setCam(d.cameraNow);
      d.pos=pointerPosition(d,pt.x,pt.y);move({...d.pos,id:d.id});
    }
    edgeRaf.current=requestAnimationFrame(autoPan);
  }
  function start(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || drag.current || (e.target as Element).closest("button,input,select")) return;
    setMenu(null);setRelationResult(null);clearTimeout(resultTimer.current);
    const targetCard=(e.target as Element).closest<HTMLElement>("[data-card]");
    const key = targetCard?.dataset.card || "";
    (targetCard||box.current)?.focus({preventScroll:true});
    const { x, y } = key ? pos(map[key]) : camera;
    let group:Record<string,Point>|null=null;
    if(key&&e.shiftKey){
      const descendants=descendantIds(map,key,false);
      if(descendants.length)group=Object.fromEntries([key,...descendants].filter(k=>map[k]&&!map[k].archived)
        .map(k=>[k,visible.some(n=>n.id===k)?pos(map[k]):{x:map[k].x,y:map[k].y}]));
    }
    setBranch(group);bypassRef.current=e.altKey;setBypass(e.altKey);
    const cx={...camera};wheelCam.current=null;setWheelActive(false);clearTimeout(wheelTimer.current);
    drag.current = {id:key,pointer:e.pointerId,from:{x,y},start:{x:e.clientX,y:e.clientY},scale:key?camera.k:1,cameraStart:cx,cameraNow:cx,branch:group,original:key?Object.fromEntries(live.map(n=>[n.id,pick(n)])):{} };
    // Freeze the camera at the actually displayed frame and capture the card's rendered position.
    // The spring is never in the drag/pan coordinate path.
    setCam(camera);setHeld({id:key,x,y});
    if(key && box.current){
      const r=box.current.getBoundingClientRect();
      const gx=Math.max(0,Math.min(W,(e.clientX-r.left-camera.x)/camera.k-x));
      const gy=Math.max(0,Math.min(H,(e.clientY-r.top-camera.y)/camera.k-y));
      origins.current[key]=gx+"px "+gy+"px";
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function motion(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    if(bypassRef.current!==e.altKey){bypassRef.current=e.altKey;setBypass(e.altKey);if(e.altKey)clearAim();}
    const dx = e.clientX - d.start.x;
    const dy = e.clientY - d.start.y;
    if (!d.pos && Math.hypot(dx, dy) < 5) return;
    d.pos = d.id?pointerPosition(d,e.clientX,e.clientY):{ x: Math.round(d.from.x + dx), y: Math.round(d.from.y + dy) };
    if (!d.id) setCam({ ...d.pos, k: camera.k });
    else { lastPointer.current={x:e.clientX,y:e.clientY};move({ ...d.pos, id: d.id });
      if(!d.branch)examineAim(e.clientX,e.clientY,d.id);
      if(!edgeRaf.current)edgeRaf.current=requestAnimationFrame(autoPan);
    }
  }

  function end(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    if(d.id&&d.pos&&e.type==="pointerup"){
      d.pos=pointerPosition(d,e.clientX,e.clientY);
      if(bypassRef.current||e.altKey)clearAim();
      else if(!d.branch)examineAim(e.clientX,e.clientY,d.id);
    }
    const chosen=!d.branch&&!bypassRef.current&&!e.altKey&&aimRef.current?.ready ? aimRef.current : undefined;
    const dock=chosen?.id;
    clearAim();bypassRef.current=false;setBypass(false);lastPointer.current=null;drag.current=null; move(null);setHeld(null);setBranch(null);setEdgePan(false);
    cancelAnimationFrame(edgeRaf.current);edgeRaf.current=0;
    if (!d.id || e.type !== "pointerup") return;
    if (!d.pos) open(d.id);
    else {
      setCam(d.cameraNow);
      if(d.branch){
        const before=Object.keys(d.branch).map(k=>d.original[k]).filter(Boolean);
        if(before.length!==Object.keys(d.branch).length||!boardSnapshotMatches(p,before)){showNotice("笔记已在别处更新，此次拖动已取消");return;}
        const dx=d.pos.x-d.from.x,dy=d.pos.y-d.from.y;
        commit("移动整支",before,before.map(c=>({...c,x:Math.round(d.branch![c.id].x+dx),y:Math.round(d.branch![c.id].y+dy)})));
        return;
      }
      const src=map[d.id]; if(!src||src.archived)return;
      const before=d.original[d.id],targetBefore=dock?d.original[dock]:undefined;
      if(!before||!boardSnapshotMatches(p,[before])||(dock&&(!targetBefore||!boardSnapshotMatches(p,[targetBefore])))){
        showNotice("笔记已在别处更新，此次拖动已取消");return;
      }
      // The original persisted positions/parents were captured at pointer down.
      // Never silently rebase a stale drag on a newer external card position.
      const after={...before,...d.pos};
      setRaised(d.id);
      if(chosen?.action==="detach"&&dock&&map[dock]&&!map[dock].archived){
        const child=map[chosen.childId];
        // Revalidate the exact direct pair before changing any relationship.
        const verified=child&&child.id!==PRIMARY&&!child.archived&&
           ((child.id===d.id&&child.parent===dock)||(child.id===dock&&child.parent===d.id));
        if(verified){
          if(child.id===d.id){
            after.parent=undefined;
            commit("解除关联",[before,targetBefore!],[after,targetBefore!]);
          }else{
            const childBefore=targetBefore!;
            commit("解除关联",[before,childBefore],[after,{...childBefore,parent:undefined}]);
          }
          announceRelation("detach","已解除 · 「"+cardTitle(p,child)+"」成为独立笔记");
          return;
        }
      }
      if(chosen?.action==="attach"&&dock&&d.id!==PRIMARY&&map[dock]&&!map[dock].archived&&validParent(map,d.id,dock)){
        after.parent=dock;
        clearTimeout(confirmedTimer.current);setConfirmed(dock);
        confirmedTimer.current=window.setTimeout(()=>setConfirmed(null),470);
        // On an edge-only attach, make modest room for the connector. Actual overlap
        // is intentional; retain the exact drop position rather than pushing a whole card away.
        const target=map[dock],side=chosen.side,gap=22;
        if(!chosen.intersects){
          if(side==="right")after.x=Math.max(after.x,target.x+W+gap);
          if(side==="left")after.x=Math.min(after.x,target.x-W-gap);
          if(side==="bottom")after.y=Math.max(after.y,target.y+H+gap);
          if(side==="top")after.y=Math.min(after.y,target.y-H-gap);
        }
        commit("建立关联",[before,targetBefore!],[after,targetBefore!]);
        announceRelation("attach","已关联 · 「"+cardTitle(p,src)+"」成为「"+cardTitle(p,target)+"」的子笔记");
        if(!chosen.intersects&&box.current){
          const el=box.current,projected={x:d.cameraNow.x+after.x*d.scale,y:d.cameraNow.y+after.y*d.scale};
          if(projected.x<4||projected.y<4||projected.x+W*camera.k>el.clientWidth-4||projected.y+H*camera.k>el.clientHeight-52)setCam(null);
        }
      }else commit("移动卡片",[before],[after]);
    }
  }

  function renderPendingActionBanner() {
    if (!pendingAction) return null;
    const target = map[pendingAction.cardId];
    if (!target) return null;
    const title = cardTitle(p, target);
    const childCount = descendantIds(map, target.id, pendingAction.mode === "delete").length;
    const isDelete = pendingAction.mode === "delete";
    const isPrimary = target.id === PRIMARY;
    const isSummary = target.id === SUMMARY;

    return (
      <div className="nb-confirm-bar" role="alert">
        <span className="nb-confirm-text">
          {isDelete ? (
            isPrimary ? (
              <>确认删除主笔记「{title}」？<strong>将同时清空原课题正文</strong>（可立即撤销）。</>
            ) : isSummary ? (
              <>确认删除总结笔记「{title}」？（需要时可点「总结笔记」重新生成）</>
            ) : childCount > 0 ? (
              <>删除「{title}」：{childCount} 篇子笔记如何处理？</>
            ) : (
              <>确认永久删除「{title}」？（可立即撤销）</>
            )
          ) : (
            <>归档「{title}」：{childCount} 篇子笔记如何处理？</>
          )}
        </span>
        <div className="nb-confirm-actions">
          {childCount > 0 ? (
            <>
              <button
                type="button"
                className={isDelete ? "nb-danger-btn" : "nb-action"}
                onClick={() => (isDelete ? performDelete(target.id, false) : performArchive(target.id, false))}
              >
                {isDelete ? "仅删本篇（保留子笔记）" : "仅归档本篇（保留子笔记）"}
              </button>
              <button
                type="button"
                className={isDelete ? "nb-danger-outline" : ""}
                onClick={() => (isDelete ? performDelete(target.id, true) : performArchive(target.id, true))}
              >
                {isDelete ? `连同 ${childCount} 篇删除` : `连同 ${childCount} 篇归档`}
              </button>
            </>
          ) : (
            <button
              type="button"
              className={isDelete ? "nb-danger-btn" : "nb-action"}
              onClick={() => (isDelete ? performDelete(target.id, false) : performArchive(target.id, false))}
            >
              {isDelete ? "确认删除" : "确认归档"}
            </button>
          )}
          <button type="button" onClick={() => setPendingAction(null)}>
            取消
          </button>
        </div>
      </div>
    );
  }

  function renderUndoAndNoticeBar() {
    if (!undoToast && !notice) return null;
    return (
      <div className="nb-toast-row" role="status">
        {undoToast && (
          <div className="nb-undo-toast">
            <span>{undoToast.label}</span>
            <button type="button" className="nb-undo-btn" onClick={applyUndoToast}>
              撤销
            </button>
            <button type="button" aria-label="关闭提示" onClick={() => setUndoToast(null)}>
              ×
            </button>
          </div>
        )}
        {notice && !undoToast && <div className="nb-undo-toast">{notice}</div>}
      </div>
    );
  }

  function buildCardMenuItems(card: Card): ContextMenuItem[] {
    const title = cardTitle(p, card);
    const body = bodyOf(p, card);
    const hasChildren = descendantIds(map, card.id, false).length > 0;
    const isPrimary = card.id === PRIMARY;
    const isSummary = card.id === SUMMARY;

    const items: ContextMenuItem[] = [
      { id: "open", label: "打开编辑", onClick: () => open(card.id) },
      { id:"focus-branch",label:"聚焦此分支",disabled:!hasChildren,onClick:()=>{
        const el=box.current;if(!el)return;
        const ids=new Set([card.id,...descendantIds(map,card.id,false)]);
        setCam(center(visible.filter(n=>ids.has(n.id)).map(pos),el.clientWidth,el.clientHeight));setMenu(null);
      }}
    ];
    if (!isSummary) {
      items.push({ id: "rename", label: "重命名", hint: "F2", onClick: () => beginRename(card) });
    }
    items.push(
      { id:"reparent", label:"调整上级笔记…", onClick:() => {
        setMenu(null); setNextParent(card.parent || ""); setRelation({project:p.id,id:card.id,old:card.parent});
      } },
      { id: "add-child", label: "新建子笔记", onClick: () => create(card) },
      { id: "duplicate", label: "复制为新笔记", onClick: () => handleDuplicate(card.id) },
      {
        id: "copy-md",
        label: "复制正文 Markdown",
        onClick: () => {
          void navigator.clipboard?.writeText(body).then(
            () => showNotice("已复制正文 Markdown ✓"),
            () => showNotice("复制失败，请打开编辑后复制")
          );
        }
      },
      {
        id: "export-md",
        label: "导出此笔记 (.md)",
        onClick: () => {
          exportMarkdownFile(buildExportTitle(p, card), body);
          showNotice(`已导出「${title}」.md ✓`);
        }
      },
      { id: "div-1", divider: true }
    );
    if (card.parent && map[card.parent] && !map[card.parent].archived) {
      items.push({
        id: "detach",
        label: "设为独立笔记",
        hint: "解除上级",
        onClick: () => {
          update(prev=>reparentCard(prev,p.id,card.id,card.parent,undefined,nowProjectStamp()));
          setFold([]);
          showNotice("已设为独立笔记 ✓");
        }
      });
    }
    items.push({
      id: "archive",
      label: "收起到归档",
      hint: hasChildren ? "含子笔记可选" : "可恢复",
      onClick: () => requestArchive(card.id)
    });
    if (isPrimary || isSummary || hasChildren) {
      items.push({
        id: "delete",
        label: "删除此笔记",
        danger: true,
        hint: isPrimary ? "将清空旧正文" : hasChildren ? "含子笔记" : "可重建",
        onClick: () => requestDelete(card.id, true)
      });
    } else {
      items.push({
        id: "delete",
        label: "删除此笔记",
        danger: true,
        confirmLabel: "确认删除（可撤销）",
        onClick: () => performDelete(card.id, false)
      });
    }
    return items;
  }

  if (p.boardRaw !== undefined) {
    return (
      <div role="alert">
        白板信息无法读取，已保留原始数据。请先备份并检查项目文件。
        <pre style={{ whiteSpace: "pre-wrap" }}>{p.notes}</pre>
      </div>
    );
  }

  if (current && editing) {
    const links = current.links || [];
    const q = query.trim().toLowerCase();
    const options = picker
      ? list
          .flatMap((project) =>
            project.lines
              .filter((l) => l.type !== "image")
              .map((row) => ({ project, row, text: stripHtml(row.html) }))
          )
          .filter((o) => o.text && (o.project.title + " " + o.text).toLowerCase().includes(q))
          .slice(0, 80)
      : [];
    const meta: NoteBoardCardMeta = {
      title: cardTitle(p, current),
      exportTitle: buildExportTitle(p, current),
      isPrimary: id === PRIMARY,
      isSummary: id === SUMMARY
    };

    return (
      <div
        ref={root} data-note-board-editor={p.id}
        style={style}
        className={focus ? "h-full flex flex-col min-h-0" : ""}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.defaultPrevented) {
            if (picker) {
              e.stopPropagation();
              setPicker(false);
            } else if (pendingAction) {
              e.stopPropagation();
              setPendingAction(null);
            }
          }
        }}
      >
        <div className="nb nb-edit" key={id}>
          <div className="nb-bar">
            <button className="nb-action" onClick={requestBack} title="保存后返回白板（Esc）">
              ← 返回白板
            </button>
            <input
              readOnly={id === SUMMARY}
              aria-label="笔记标题"
              className="nb-name"
              placeholder={id === PRIMARY ? "主笔记 · 可填写标题" : "笔记标题"}
              value={current.title}
              onChange={(e) => change(id, { title: e.target.value }, true)}
            />
            <select
              aria-label="上级笔记"
              value={current.parent || ""}
              onChange={(e) => {
                const parent=e.target.value || undefined;
                update(prev=>reparentCard(prev,p.id,id,current.parent,parent,nowProjectStamp()));
                setFold([]);
              }}
            >
              <option value="">独立笔记</option>
              {all
                .filter((n) => (!n.archived || n.id === current.parent) && validParent(map, id, n.id))
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    上级 · {cardTitle(p, n)}
                  </option>
                ))}
            </select>
            <button onClick={() => create(current)}>＋ 子笔记</button>
            <button aria-pressed={picker} onClick={() => setPicker(!picker)}>
              关联待办 {links.length || ""}
            </button>
            <button onClick={() => handleDuplicate(id)} title="复制当前笔记为新卡片">
              复制
            </button>
          </div>
          {renderPendingActionBanner()}
          {renderUndoAndNoticeBar()}
          {id === SUMMARY && (
            <SummaryPanel
              project={p}
              list={list}
              onOpen={open}
              append={(text) =>
                change(id, { body: current.body ? current.body.trimEnd() + "\n\n" + text : text }, true)
              }
            />
          )}
          {!!links.length && (
            <div className="nb-bar nb-links-bar">
              {links.map((l, i) => {
                const target = resolveLink(list, l);
                return (
                  <span key={i} className="nb-link-chip">
                    <button
                      disabled={!target || !onLine}
                      onClick={() => {
                        if (target) {
                          back();
                          onLine?.(target.project.id, target.row.id);
                        }
                      }}
                    >
                      {target ? "↗ " + target.project.title + " / " + stripHtml(target.row.html).slice(0, 34) : "待办暂不可用"}
                    </button>
                    <button
                      title="取消关联，不会删除原待办"
                      onClick={() => change(id, { links: links.filter((_, j) => j !== i) })}
                    >
                      ×
                    </button>
                  </span>
                );
              })}
            </div>
          )}
          {picker && (
            <div className="nb-picker">
              <input
                autoFocus
                placeholder="搜索长任务或待办…"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {!options.length && <div>未找到匹配项</div>}
              {options.map((o) => {
                const i = links.findIndex((l) => l.line === o.row.id && l.project === o.project.id);
                return (
                  <button
                    key={o.project.id + ":" + o.row.id}
                    aria-pressed={i >= 0}
                    onClick={() =>
                      change(id, {
                        links:
                          i >= 0
                            ? links.filter((_, j) => j !== i)
                            : [...links, { project: o.project.id, line: o.row.id }]
                      })
                    }
                  >
                    {i >= 0 ? "✓ " : "＋ "}
                    {o.project.title} / {o.text}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="note-esc-hint" role={leaveError?"alert":undefined} data-save-blocked={leaveError||undefined}>
          {leaveError?"保存尚未确认，已保留当前笔记与正文。恢复保存后再按 Esc。":"Esc 返回原白板 · 已编辑内容先保存，再退出"}
        </div>
        <React.Fragment key={id + "-editor"}>
          {children(id, bodyOf(p, current), (body) => change(id, { body }, true), meta)}
        </React.Fragment>
        {/* Note-level lifecycle footer (replaces misleading topic/project delete bar while editing a single note) */}
        <div className="nb nb-note-footer" data-nb-note-footer="true">
          <button
            type="button"
            className="nb-footer-btn"
            onClick={() => requestArchive(id)}
          >
            收起此笔记到归档
          </button>
          <button
            type="button"
            className="nb-footer-btn nb-footer-danger"
            onClick={() => requestDelete(id, true)}
          >
            删除此笔记
          </button>
        </div>
      </div>
    );
  }

  const order = [...visible].sort(
    (a, b) => (grid[a.id]?.y || 0) - (grid[b.id]?.y || 0) || (grid[a.id]?.x || 0) - (grid[b.id]?.x || 0)
  );
  const q = filter.trim().toLowerCase();
  const menuCard = menu ? map[menu.cardId] : undefined;

  return (
    <div
      className="nb"
      ref={root}
      style={style}
      data-note-board={p.id}
      data-feel={feel}
      data-axis={axis}
      data-reduced={reduced}
      data-stage-expanded={stageExpanded ? "true" : undefined}
    >
      <div className="nb-bar">
        <strong>{label}</strong>
        <small>{live.length} 篇</small>
        <input
          type="search"
          value={filter}
          placeholder="查找这面墙…"
          onChange={(e) => setFilter(e.target.value)}
        />
        <span style={{ flex: 1 }} />
        {archived.length > 0 && (
          <button aria-pressed={bin} onClick={() => setBin(!bin)}>
            归档 {archived.length}
          </button>
        )}
        <button aria-pressed={!reading} onClick={() => setReading(false)}>
          ▦ 自由白板
        </button>
        <button
          aria-pressed={reading}
          onClick={() => {
            setCam(camera);setReading(true);
            setFold([]);
          }}
        >
          连读
        </button>
        <button title="汇总本页大纲、进展、随记与各篇笔记" onClick={summarize}>
          ≡ 总结笔记
        </button>
        <button className="nb-action" onClick={() => create()}>
          ＋ 新笔记
        </button>
      </div>

      {renderPendingActionBanner()}
      {renderUndoAndNoticeBar()}

      {bin && (
        <div className="nb-picker nb-archive-bin" data-nb-archive-bin="true">
          <div className="nb-bin-head">
            <span>已归档笔记（{archived.length} 篇）</span>
            {archived.length > 0 &&
              (!confirmClearBin ? (
                <button type="button" className="nb-footer-danger" onClick={() => setConfirmClearBin(true)}>
                  清空归档
                </button>
              ) : (
                <span className="nb-inline-confirm">
                  <span>确认彻底清空？</span>
                  <button type="button" className="nb-danger-btn" onClick={performClearArchive}>
                    确定清空
                  </button>
                  <button type="button" onClick={() => setConfirmClearBin(false)}>
                    取消
                  </button>
                </span>
              ))}
          </div>
          {!archived.length && <div className="nb-bin-empty">暂无归档笔记</div>}
          {archived.map((n) => (
            <div key={n.id} className="nb-bin-row">
              <span className="nb-bin-title">
                {cardTitle(p, n)}
                {n.id === PRIMARY && <em className="nb-bin-tag">主笔记</em>}
                {n.id === SUMMARY && <em className="nb-bin-tag">总结笔记</em>}
              </span>
              <span className="nb-bin-actions">
                <button
                  type="button"
                  onClick={() => {
                    change(n.id, { archived: false });
                    setFold([]);
                    if (archived.length <= 1) setBin(false);
                    showNotice(`已恢复「${cardTitle(p, n)}」✓`);
                  }}
                >
                  恢复
                </button>
                {confirmBinDeleteId === n.id ? (
                  <>
                    <button type="button" className="nb-danger-btn" onClick={() => performDelete(n.id, false)}>
                      彻底删除
                    </button>
                    <button type="button" onClick={() => setConfirmBinDeleteId(null)}>
                      取消
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="nb-footer-danger"
                    onClick={() => setConfirmBinDeleteId(n.id)}
                  >
                    彻底删除
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}

      {q && (
        <div className="nb-picker">
          {live
            .filter((n) => (cardTitle(p, n) + " " + bodyOf(p, n)).toLowerCase().includes(q))
            .map((n) => (
              <button
                key={n.id}
                onClick={() => {
                  setFilter("");
                  open(n.id);
                }}
              >
                {cardTitle(p, n)}
              </button>
            ))}
          <small>仅搜索本白板 · 清空搜索返回</small>
        </div>
      )}

      {reading ? (
        <div className="nb-read">
          {order.map((n) => {
            const body = bodyOf(p, n);
            return (
              <section key={n.id}>
                <div className="nb-read-head">
                  <button className="nb-read-title" onClick={() => open(n.id)}>
                    {cardTitle(p, n)}　↗ 编辑
                  </button>
                  <span className="nb-read-actions">
                    <button type="button" onClick={() => requestArchive(n.id)}>
                      归档
                    </button>
                    <button type="button" className="nb-footer-danger" onClick={() => requestDelete(n.id, true)}>
                      删除
                    </button>
                  </span>
                </div>
                {body.trim() ? (
                  <pre>{body}</pre>
                ) : (
                  <div className="nb-read-empty">（暂无正文，点击「编辑」开始书写）</div>
                )}
              </section>
            );
          })}
          {!live.length && "还没有笔记"}
        </div>
      ) : (
        <div
          className="nb-canvas"
          ref={box}
          tabIndex={-1}
          onKeyDown={e=>{
            if(e.defaultPrevented||e.nativeEvent.isComposing||!(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey||
              (e.target as HTMLElement).closest("input,textarea,[contenteditable=true]"))return;
            if(e.key.toLowerCase()==="z"){e.preventDefault();e.stopPropagation();if(!drag.current)undoStep();}
            if(e.key==="0"){e.preventDefault();e.stopPropagation();setCam(null);}
          }}
          onPointerDown={start}
          onPointerMove={motion}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={end}
          onDoubleClick={(e) => {
            if ((e.target as Element).closest("button,[data-card],input")) return;
            const r = e.currentTarget.getBoundingClientRect();
            create(undefined, {
              x: (e.clientX - r.left - camera.x) / camera.k - W / 2,
              y: (e.clientY - r.top - camera.y) / camera.k - H / 2
            });
          }}
          style={{ backgroundPosition: camera.x + "px " + camera.y + "px" }}
        >
          <span className="nb-tip">
            {moving ? branch?"整支移动 · "+Object.keys(branch).length+" 篇笔记"+(edgePan?" · 画布自动延展":" · 只改位置"):
              bypass?"仅移动位置 · Alt 已禁用挂接":
              aim&&map[aim.id]?(aim.action==="detach"?(aim.ready?"松开解除":"重合 · 稍停确认解除")+"「"+cardTitle(p,map[aim.childId])+"」的上级":
                aim.ready?"松开，挂到「"+cardTitle(p,map[aim.id])+"」":"接近「"+cardTitle(p,map[aim.id])+"」· 稍停确认"):
              edgePan?"向边缘拖动 · 画布自动延展":
              guides?.gx||guides?.gy?"对齐参考 · 不强制吸附":"触边或重合可关联，重合已有直属关系可解除":
              "触边／重合关联 · 直属父子重合解除 · Alt仅摆放 · Shift拖整支"}
          </span>
          {aim&&!branch&&!bypass&&map[aim.id]&&<div className="contact-chip" role="status" data-ready={aim.ready} data-action={aim.action}>
             <span className="contact-indicator"/>{aim.action==="detach"?
               (aim.ready?"松开，":"轻停一下，准备") +"将「"+cardTitle(p,map[aim.childId])+"」设为独立笔记":
               (aim.ready?"松开即成为":"轻停一下，成为")+"「"+cardTitle(p,map[aim.id])+"」的子笔记"}
          </div>}
          {!moving&&relationResult&&<div className="contact-chip" role="status" data-ready={true} data-action={relationResult.action}>
            <span className="contact-indicator"/>{relationResult.text}
          </div>}
          {!live.length && (
            <button className="nb-blank" onClick={() => create()}>
              ＋　写第一篇笔记
            </button>
          )}
          <div
            className="nb-world"
            style={{ transform: "translate(" + camera.x + "px," + camera.y + "px) scale(" + camera.k + ")" }}
          >
            <svg width="1" height="1" style={{ overflow: "visible", position: "absolute", pointerEvents: "none" }}>
              {visible.map((n) => {
                const parent = n.parent && map[n.parent];
                if (!parent || parent.archived) return null;
                const a = pos(parent);
                const b = pos(n);
                const path=edgePath(a,b);
                return (
                  <path
                    key={n.id}
                    d={path}
                    fill="none"
                    stroke={aim?.action==="detach"&&aim.childId===n.id?"#b64b44":accent}
                    strokeWidth={2}
                    strokeDasharray={aim?.action==="detach"&&aim.childId===n.id?"6 5":undefined}
                    opacity={aim?.ready&&aim.action==="attach"&&moving?.id===n.id?0.16:0.56}
                  />
                );
              })}
              {guides?.gx&&<line className="proto-guide" x1={guides.gx.v} x2={guides.gx.v} y1={Math.min(guides.origin.y,guides.gx.other.y)-20} y2={Math.max(guides.origin.y,guides.gx.other.y)+H+20}/>}
              {guides?.gy&&<line className="proto-guide" y1={guides.gy.v} y2={guides.gy.v} x1={Math.min(guides.origin.x,guides.gy.other.x)-20} x2={Math.max(guides.origin.x,guides.gy.other.x)+W+20}/>}
              {aim?.ready && aim.action==="attach" && moving && map[aim.id] && <path className="proto-preview-line"
                d={edgePath(pos(map[aim.id]),moving)} fill="none" stroke="#327765" strokeWidth={2.6}
                strokeDasharray="7 5" strokeLinecap="round"/>}
            </svg>
            {moving&&!branch&&!bypass&&aim&&map[aim.id]&&(()=>{
              const pt=pos(map[aim.id]),side=aim.side;
              const style=aim.intersects?{left:pt.x-3,top:pt.y-3,width:W+6,height:H+6}:
                side==="top"||side==="bottom"?{left:pt.x+W*.14,top:pt.y+(side==="top"?-3:H-2),width:W*.72,height:5}:
                {left:pt.x+(side==="left"?-3:W-2),top:pt.y+H*.14,width:5,height:H*.72};
              return <div className={aim.intersects?"proto-contact-area":"proto-contact-edge"} aria-hidden="true"
                data-contact={aim.id} data-side={side} data-ready={aim.ready} data-action={aim.action} data-child={aim.childId}
                style={style}/>;
            })()}
            {visible.map((n) => {
              const a = pos(n);
              const kids = live.filter((t) => t.parent === n.id);
              const text = snippet(bodyOf(p, n));
              const isRenaming = renamingId === n.id;
              const tone = tones[stableCardToneIndex(n.id, tones.length)];
              return (
                <article
                  data-moving={(moving?.id===n.id||!!moving&&!!branch?.[n.id]) || undefined}
                  data-branch={!!branch?.[n.id] || undefined}
                  data-held={held?.id===n.id || undefined}
                  data-confirmed={confirmed===n.id || undefined}
                  data-contact-candidate={aim?.action==="attach"&&aim.id===n.id || undefined}
                  data-new-parent={aim?.action==="attach"&&aim.ready && aim.id===n.id || undefined}
                  data-detach={aim?.action==="detach"&&(aim.id===n.id||moving?.id===n.id)?"true":undefined}
                  data-detach-ready={aim?.action==="detach"&&aim.ready&&(aim.id===n.id||moving?.id===n.id)?"true":undefined}
                  className="nb-card"
                  key={n.id}
                  data-card={n.id}
                  tabIndex={0}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenu({ cardId: n.id, x: e.clientX, y: e.clientY });
                  }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (["Enter", " "].includes(e.key)) {
                      e.preventDefault();
                      open(n.id);
                    } else if (e.key === "F2" && n.id !== SUMMARY) {
                      e.preventDefault();
                      beginRename(n);
                    } else if (e.key === "Delete") {
                      e.preventDefault();
                      requestDelete(n.id, true);
                    }
                  }}
                  style={
                    {
                      left: a.x,
                      top: a.y,
                      width: W,
                      height: H,
                      "--tone": tone,
                      transformOrigin:origins.current[n.id]||"center",
                      zIndex: held?.id === n.id ? 6 : branch?.[n.id] ? 4 : moving?.id === n.id ? 4 : raised===n.id ? 2 : 1
                    } as React.CSSProperties
                  }
                >
                  <div className="nb-meta">
                    <span>
                      {n.id === SUMMARY
                        ? "自动概览 · 手写总结"
                        : n.id === PRIMARY
                          ? "主笔记"
                          : n.parent && map[n.parent] && !map[n.parent].archived
                            ? "子笔记"
                            : "独立笔记"}
                    </span>
                    <span className="nb-meta-right">
                      <button
                        type="button"
                        className="nb-card-more"
                        aria-label="更多操作"
                        title="更多操作（右键卡片亦可打开）"
                        onClick={(e) => {
                          e.stopPropagation();
                          const r = e.currentTarget.getBoundingClientRect();
                          setMenu({ cardId: n.id, x: r.left, y: r.bottom + 4 });
                        }}
                      >
                        ⋯
                      </button>
                      <span className="nb-grip" aria-hidden="true">
                        ⠿
                      </span>
                    </span>
                  </div>
                  {isRenaming ? (
                    <input
                      autoFocus
                      className="nb-rename-input"
                      value={renameDraft}
                      aria-label="重命名笔记"
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") commitRename();
                        if (e.key === "Escape") setRenamingId(null);
                      }}
                    />
                  ) : (
                    <h3>{cardTitle(p, n)}</h3>
                  )}
                  <p>{text || (n.id === SUMMARY ? "查看当前进度、随记和各篇笔记摘要" : "点击开始书写…")}</p>
                  <footer>
                    {kids.length > 0 && (
                      <button
                        onClick={() =>
                          setFold((f) => (f.includes(n.id) ? f.filter((k) => k !== n.id) : [...f, n.id]))
                        }
                      >
                        {fold.includes(n.id) ? "▸" : "▾"} {kids.length} 篇子笔记
                      </button>
                    )}
                    {!!n.links?.length && <button onClick={() => open(n.id)}>↗ {n.links.length} 条待办</button>}
                    <button title="添加子笔记" style={{ marginLeft: "auto" }} onClick={() => create(n)}>
                      ＋
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>
          {!!live.length && (
            <div className="nb-tools">
              <button aria-label="缩小" onClick={() => zoom(0.8)}>
                −
              </button>
              <button title="适应画布" onClick={() => setCam(null)}>
                {Math.round(camera.k * 100)}%　全览
              </button>
              <button aria-label="放大" onClick={() => zoom(1.25)}>
                ＋
              </button>
              <span className="layout-label">布局</span>
              <button className="axis-btn" onClick={()=>arrange("vertical")} title="自上而下整理，之后可以自由拖动">↓ 纵向</button>
              <button className="axis-btn" onClick={()=>arrange("horizontal")} title="自左向右整理，之后可以自由拖动">→ 横向</button>
              <button disabled={!steps.length} onClick={undoStep} title="撤销最后一次位置或层级调整">
                {steps.length ? "撤销"+steps.at(-1)!.label : "撤销"}
              </button>
            </div>
          )}
        </div>
      )}

      {relation?.project === p.id && (
        <dialog ref={relationDialog} className="nb-parent-dialog" aria-label="调整上级笔记" aria-modal="true"
          onCancel={(e)=>{e.preventDefault();setRelation(null);}}
          onClick={e=>{if(e.target===e.currentTarget)setRelation(null);}}>
          <form method="dialog" onSubmit={e=>{
            e.preventDefault();
            if (!map[relation.id] || map[relation.id].parent!==relation.old) { setRelation(null); showNotice("上级已更改，请重新选择"); return; }
            update(prev=>reparentCard(prev,relation.project,relation.id,relation.old,nextParent || undefined,nowProjectStamp()));
            setFold([]); setRelation(null);
          }}>
            <strong>调整上级笔记</strong>
            <label>{map[relation.id] ? cardTitle(p,map[relation.id]) : "笔记"}<select autoFocus aria-label="选择上级笔记" value={nextParent} onChange={e=>setNextParent(e.target.value)}>
              <option value="">无上级（独立笔记）</option>
              {live.filter(n=>validParent(map,relation.id,n.id)).map(n=><option key={n.id} value={n.id}>{cardTitle(p,n)}</option>)}
            </select></label>
            <div><button type="button" onClick={()=>setRelation(null)}>取消</button>
            <button type="submit" disabled={nextParent===(relation.old || "") || (!!nextParent && (!map[nextParent] || map[nextParent].archived || !validParent(map,relation.id,nextParent)))}>应用</button></div>
          </form>
        </dialog>
      )}
      {menu && menuCard && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          header={cardTitle(p, menuCard)}
          items={buildCardMenuItems(menuCard)}
          accentColor={accent}
          bgIsLight={light}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

function SummaryPanel({
  project,
  list,
  onOpen,
  append
}: {
  project: ProjectTask;
  list: ProjectTask[];
  onOpen: (id: string) => void;
  append: (s: string) => void;
}) {
  const digest = React.useMemo(() => summaryText(project, list), [project, list]);
  const snapshots = project.board?.[SUMMARY]?.body || "";
  return (
    <details className="nb-summary" open>
      <summary>实时概览 · 本地生成，手写总结在下方</summary>
      <div className="nb-read">
        <pre>{digest}</pre>
        <div className="nb-bar">
          {Object.values(cards(project))
            .filter((n) => n.id !== SUMMARY && !n.archived)
            .map((n) => (
              <button key={n.id} onClick={() => onOpen(n.id)}>
                ↗ {cardTitle(project, n)}
              </button>
            ))}
        </div>
      </div>
      <button
        disabled={snapshots.includes(digest)}
        onClick={() => append("## 总结快照 · " + nowProjectStamp() + "\n\n" + digest)}
      >
        {snapshots.includes(digest) ? "本版已写入" : "追加概览到总结正文"}
      </button>
    </details>
  );
}
