/** Device-local reading preferences, independent of task/note data and of
 * the global narrow/wide font baseline. Three separate keys avoid losing a
 * different region's change when two windows are open. */
export type ReadingRegion = "nav" | "outline" | "note";
export const READING_REGIONS:ReadingRegion[]=["nav","outline","note"];
const LABELS:Record<ReadingRegion,string>={nav:"侧边导航",outline:"任务大纲 / 时间流",note:"笔记正文"};
export const READING_ZOOM_MIN=90, READING_ZOOM_MAX=130, READING_ZOOM_STEP=2;
export function clampReadingScale(value:number):number {
  return Number.isFinite(value)?Math.max(READING_ZOOM_MIN,Math.min(READING_ZOOM_MAX,Math.round(value/2)*2)):100;
}
export function wheelReadingStep(value:number,delta:number):number {
  return delta===0?clampReadingScale(value):clampReadingScale(value+(delta<0?READING_ZOOM_STEP:-READING_ZOOM_STEP));
}
export function readingRegionFrom(target:EventTarget|null):ReadingRegion|null {
  if(!(target instanceof Element)||target.closest(".nb-canvas"))return null;
  const region=target.closest<HTMLElement>("[data-reading-region]")?.dataset.readingRegion;
  return READING_REGIONS.includes(region as ReadingRegion)?region as ReadingRegion:null;
}
const key=(r:ReadingRegion)=>"flownote_reading_scale_v1:"+r;
function read(r:ReadingRegion) { try {const raw=localStorage.getItem(key(r));return raw===null?100:clampReadingScale(Number(raw));} catch{return 100;} }
export function installReadingZoom(){
  const root=document.documentElement;
  const current=Object.fromEntries(READING_REGIONS.map(r=>[r,read(r)])) as Record<ReadingRegion,number>;
  const dirty=new Set<ReadingRegion>();
  let badge:HTMLDivElement|null=null, hideTimer=0, idleTimer=0;
  let ctrlDown=false, pointerKnown=false, pointerRegion:ReadingRegion|null=null, wheelRegion:ReadingRegion|null=null, accumulated=0;
  const apply=(r:ReadingRegion)=>root.style.setProperty("--fn-reading-"+r,String(current[r]/100));
  READING_REGIONS.forEach(apply);
  const update=(r:ReadingRegion,value:number,show=true)=>{
    if(current[r]!==value){current[r]=value;dirty.add(r);apply(r);
      document.dispatchEvent(new CustomEvent("flownote:reading-scale",{detail:{region:r,value}}));
    }
    if(!show)return;
    if(!badge){badge=document.createElement("div");badge.className="fn-reading-zoom-tip";badge.setAttribute("role","status");document.body.append(badge);}
    badge.textContent=LABELS[r]+"  "+current[r]+"%  ·  Ctrl+0 复位";
    badge.hidden=false;clearTimeout(hideTimer);hideTimer=window.setTimeout(()=>{if(badge)badge.hidden=true;},1300);
  };
  const flush=()=>{clearTimeout(idleTimer);for(const r of dirty){try{localStorage.setItem(key(r),String(current[r]));}catch{/* private mode */}}dirty.clear();};
  const wheel=(e:WheelEvent)=>{
    if(!e.ctrlKey)return;
    // Prevent global browser/WebView zoom even outside the three reading regions.
    e.preventDefault();
    const region=readingRegionFrom(e.target);
    if(!region)return;
    pointerKnown=true;pointerRegion=region;
    if(wheelRegion!==region){wheelRegion=region;accumulated=0;}
    const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?400:1);
    if(!delta)return;
    if(accumulated*delta<0)accumulated=0;
    accumulated+=delta;
    if(Math.abs(accumulated)>=24){
      update(region,wheelReadingStep(current[region],accumulated));
      accumulated=0;
    }
    // Trackpad pinch and synthetic Ctrl-wheel may not produce a Control keyup.
    // A physical Ctrl gesture saves only when released.
    if(!ctrlDown){clearTimeout(idleTimer);idleTimer=window.setTimeout(flush,420);}
  };
  const move=(e:PointerEvent)=>{pointerKnown=true;pointerRegion=readingRegionFrom(e.target);};
  const down=(e:KeyboardEvent)=>{
    if(e.key==="Control")ctrlDown=true;
    if(e.ctrlKey&&(e.key==="0"||e.code==="Numpad0")){
      const r=pointerKnown?pointerRegion:readingRegionFrom(e.target);if(!r)return;e.preventDefault();
      if(r){update(r,100);flush();}
    }
  };
  const up=(e:KeyboardEvent)=>{if(e.key==="Control"||!e.ctrlKey){ctrlDown=false;accumulated=0;wheelRegion=null;flush();}};
  const blur=()=>{ctrlDown=false;accumulated=0;wheelRegion=null;flush();};
  const storage=(e:StorageEvent)=>{
    const r=READING_REGIONS.find(r=>key(r)===e.key);
    if(!r||dirty.has(r))return;
    current[r]=read(r);apply(r);
    document.dispatchEvent(new CustomEvent("flownote:reading-scale",{detail:{region:r,value:current[r]}}));
  };
  window.addEventListener("wheel",wheel,{passive:false,capture:true});
  window.addEventListener("pointermove",move,{passive:true,capture:true});
  window.addEventListener("keydown",down,true);window.addEventListener("keyup",up,true);
  window.addEventListener("blur",blur);window.addEventListener("pagehide",flush);window.addEventListener("storage",storage);
  return()=>{flush();clearTimeout(hideTimer);badge?.remove();window.removeEventListener("wheel",wheel,true);window.removeEventListener("pointermove",move,true);window.removeEventListener("keydown",down,true);window.removeEventListener("keyup",up,true);window.removeEventListener("blur",blur);window.removeEventListener("pagehide",flush);window.removeEventListener("storage",storage);};
}
