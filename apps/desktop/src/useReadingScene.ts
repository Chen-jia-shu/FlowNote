import {useLayoutEffect,useRef} from "react";
import type {RefObject} from "react";
import type {SourceHandle} from "./components/MarkdownSource";
import {getScene,putScene,makeLineAnchor,resolveLineAnchor,type Scene} from "./readingScene";

function offset(el:HTMLElement,box:HTMLElement){return el.getBoundingClientRect().top-box.getBoundingClientRect().top;}
function visible(box:HTMLElement,selector:string){
  const els=Array.from(box.querySelectorAll<HTMLElement>(selector)),top=box.getBoundingClientRect().top;
  return els.find(e=>e.getBoundingClientRect().bottom>top) || els.at(-1);
}
function base(box:HTMLElement):Scene{return {top:box.scrollTop,ratio:box.scrollTop/Math.max(1,box.scrollHeight-box.clientHeight)};}
const lineSelector="[data-start-line][data-end-line]";
function elementForLine(el:HTMLElement,line:number){return Array.from(el.querySelectorAll<HTMLElement>(lineSelector)).find(b=>Number(b.dataset.startLine)<=line&&Number(b.dataset.endLine)>=line);}
function bind(box:HTMLElement,restore:()=>void,capture:()=>void,explicit:boolean) {
  let first=0,second=0,writing=false,enabled=true,user=false;
  const perform=()=>{if(user||explicit||!enabled)return;writing=true;restore();};
  const interact=()=>{user=true;writing=false;};
  const onScroll=()=>{if(enabled&&!writing)capture();};
  if(!explicit){
    perform();first=requestAnimationFrame(()=>{perform();second=requestAnimationFrame(()=>{perform();writing=false;});});
  }
  for(const name of ["wheel","pointerdown","touchstart","keydown"]) box.addEventListener(name,interact,{passive:true,capture:true});
  box.addEventListener("scroll",onScroll,{passive:true});
  return ()=>{enabled=false;cancelAnimationFrame(first);cancelAnimationFrame(second);box.removeEventListener("scroll",onScroll);
    for(const name of ["wheel","pointerdown","touchstart","keydown"])box.removeEventListener(name,interact,true);};
}
export function usePageScene(el:RefObject<HTMLElement|null>,workspace:string,id:string,jump:boolean){
  useLayoutEffect(()=>{
    const box=el.current;if(!box||!workspace||!id)return;
    const saved=getScene(workspace,id);
    return bind(box,()=>{
      const row=saved?.row?box.querySelector<HTMLElement>('[data-outline-row-key="'+CSS.escape(saved.row)+'"]'):null;
      box.scrollTop=row?box.scrollTop+offset(row,box)-(saved?.offset||0):saved?.top||0;
    },()=>{const s=base(box),row=visible(box,"[data-outline-row-key]");if(row){s.row=row.dataset.outlineRowKey;s.offset=offset(row,box);}putScene(workspace,id,s);},jump);
  },[workspace,id,jump,el]);
}
export function useEditorScene(workspace:string,documentId:string,mode:string,collapsed:boolean,markdown:string,jump:number|undefined,src:RefObject<SourceHandle|null>,preview:RefObject<HTMLDivElement|null>) {
  const raw=useRef(markdown);raw.current=markdown;
  useLayoutEffect(()=>{
    if(!workspace||!documentId||collapsed)return;
    let lastText="",lines:string[]=[""];
    const getLines=()=>{if(lastText!==raw.current){lastText=raw.current;lines=raw.current.split("\n");}return lines;};
    const releases:(()=>void)[]=[];
    const source=src.current;
    if(source && mode!=="preview"){
      const id="source:"+documentId,old=getScene(workspace,id),box=source.element;
      releases.push(bind(box,()=>{
        const line=old?.anchor?resolveLineAnchor(getLines(),old.anchor):-1;
        box.scrollTop=line>=0?source.lineTop(line)+(old?.offset||0):old?.top||0;
      },()=>{
        const ls=getLines(); let a=0,b=ls.length-1;
        while(a<b){const m=(a+b+1)>>1;if(source.lineTop(m)<=box.scrollTop)a=m;else b=m-1;}
        putScene(workspace,id,{...base(box),anchor:makeLineAnchor(ls,a),offset:box.scrollTop-source.lineTop(a)});
      },jump!==undefined));
    }
    const box=preview.current;
    if(box && mode!=="edit"){
      const id="preview:"+documentId,old=getScene(workspace,id);let selected=old?.selected;
      const capture=()=>{
        const para=visible(box,lineSelector);
        const s=base(box);if(para){s.anchor=makeLineAnchor(getLines(),Number(para.dataset.startLine));s.offset=offset(para,box);}s.selected=selected;putScene(workspace,id,s);
      };
      const click=(e:Event)=>{const target=e.target instanceof Element?e.target.closest<HTMLElement>(lineSelector):null;if(target){selected=makeLineAnchor(getLines(),Number(target.dataset.startLine));capture();}};
      box.addEventListener("click",click);releases.push(()=>box.removeEventListener("click",click));
      let marked:HTMLElement|undefined;
      releases.push(bind(box,()=>{
        const line=old?.anchor?resolveLineAnchor(getLines(),old.anchor):-1,anchor=line>=0?elementForLine(box,line):undefined;
        box.scrollTop=anchor?box.scrollTop+offset(anchor,box)-(old?.offset||0):(old?.ratio||0)*Math.max(0,box.scrollHeight-box.clientHeight);
        const chosen=selected?resolveLineAnchor(getLines(),selected):-1;
        if(chosen>=0){marked=elementForLine(box,chosen);marked?.classList.add("fn-scene-marker");}
      },capture,jump!==undefined));
      releases.push(()=>marked?.classList.remove("fn-scene-marker"));
    }
    return ()=>releases.forEach(stop=>stop());
  },[workspace,documentId,mode,collapsed,jump,src,preview]);
}
