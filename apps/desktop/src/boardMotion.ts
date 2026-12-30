import {useLayoutEffect,useRef,useState} from "react";
export type Feel="soft"|"spring";
export type MotionPoint={x:number,y:number,k?:number};
type Track={from:MotionPoint,to:MotionPoint,at:number,duration:number,feel:Feel};
type MapP=Record<string,MotionPoint>;
const same=(a?:MotionPoint,b?:MotionPoint)=>!!a&&!!b&&a.x===b.x&&a.y===b.y&&a.k===b.k;
function spring(t:number,feel:Feel){
 if(t>=1)return 1;
 if(feel==="soft")return 1-Math.pow(1-t,3);
 const time=t*.42,w=27,z=.76,d=Math.sqrt(1-z*z);
 return 1-Math.exp(-w*z*time)*(Math.cos(w*d*time)+z/d*Math.sin(w*d*time));
}
function interpolate(a:MotionPoint,b:MotionPoint,t:number):MotionPoint{
 return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,...(b.k!==undefined?{k:(a.k??b.k)+(b.k-(a.k??b.k))*t}:{})};
}
// Single frame clock for camera, cards and connectors. Changing a different card never restarts a settled or ongoing track.
export function useBoardMotion(points:MapP,immediate:string[],feel:Feel,reduced:boolean):MapP{
 const now=useRef<MapP>({...points}),tracks=useRef<Record<string,Track>>({}),raf=useRef(0);
 const [,repaint]=useState(0);
 const key=JSON.stringify([points,immediate,feel,reduced]);
 const tick=(time:number)=>{
   raf.current=0;
   for(const [id,t] of Object.entries(tracks.current)){
      const fraction=Math.max(0,Math.min(1,(time-t.at)/t.duration));
      now.current[id]=interpolate(t.from,t.to,spring(fraction,t.feel));
      if(fraction===1){now.current[id]=t.to;delete tracks.current[id];}
   }
   repaint(v=>v+1);
   if(Object.keys(tracks.current).length)raf.current=requestAnimationFrame(tick);
 };
 useLayoutEffect(()=>{
   let changed=false;
   let t=performance.now();
   Object.keys(now.current).forEach(id=>{if(!points[id]){delete now.current[id];delete tracks.current[id];changed=true;}});
   for(const [id,to] of Object.entries(points)){
      const a=now.current[id],running=tracks.current[id];
      if(!a||reduced||immediate.includes(id)){
        if(!same(a,to)||running){now.current[id]=to;delete tracks.current[id];changed=true;}
      }else if(!same(running?.to,to)){
        if(!same(a,to)){tracks.current[id]={from:a,to,at:t,duration:feel==="spring"?420:260,feel};}
        else if(running){delete tracks.current[id];}
      }
   }
   if(changed)repaint(v=>v+1);
   if(Object.keys(tracks.current).length&&!raf.current)raf.current=requestAnimationFrame(tick);
   if(!Object.keys(tracks.current).length&&raf.current){cancelAnimationFrame(raf.current);raf.current=0;}
 },[key]);
 useLayoutEffect(()=>()=>{cancelAnimationFrame(raf.current);raf.current=0;},[]);
 // Snapshot to avoid exposing mutable frame state to callers.
 return {...now.current};
}