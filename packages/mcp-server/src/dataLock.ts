import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
const localHost=(process.env.COMPUTERNAME||process.env.HOSTNAME||hostname()).toLowerCase();
const NAME = ".write-lock";
const pause = (ms:number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
type Owner = {pid:number; token:string; host:string};
function owner(dir:string):Owner|null {
  try {
    const o=JSON.parse(fs.readFileSync(path.join(dir,"owner.json"),"utf8"));
    return Number.isSafeInteger(o.pid)&&o.pid>0&&typeof o.token==="string"&&/^[A-Za-z0-9-]{1,100}$/.test(o.token)?o:null;
  } catch { return null; }
}
function dead(pid:number):boolean {
  try {process.kill(pid,0);return false;} catch(e) {return (e as NodeJS.ErrnoException).code==="ESRCH";}
}
// The populated contender directory is renamed atomically; a visible owner is never half-written.
// Recovery tombstones deliberately remain nonempty, so a second reaper cannot move a newer lock.
export function withDataLock<T>(root:string,fn:()=>T, timeout=8000):T {
  const meta=path.join(root,".flownote");fs.mkdirSync(meta,{recursive:true});
  const token=randomUUID(), own={pid:process.pid,token,host:localHost}, candidate=path.join(meta,NAME+"-candidate-"+token), held=path.join(meta,NAME);
  fs.mkdirSync(candidate);
  let acquired=false;
  try{
    fs.writeFileSync(path.join(candidate,"owner.json"),JSON.stringify(own),{flag:"wx"});
    const deadline=Date.now()+timeout;
    for(;;){
      try {fs.renameSync(candidate,held);acquired=true;break;} catch(e) {
        if(!fs.existsSync(held)) {if(Date.now()>=deadline)throw e;pause(25);continue;}
        const o=owner(held);
        if(o&&o.host===localHost&&dead(o.pid)){try{fs.renameSync(held,path.join(meta,NAME+"-abandoned-"+o.token));}catch{/* another reaper or busy */}}
        if(Date.now()>=deadline)throw new Error("FlowNote data busy or lock ownership uncertain; no file was overwritten.");
        pause(35);
      }
    }
    return fn();
  } finally {
    if(acquired){
      const retired=path.join(meta,NAME+"-retired-"+token);
      if(owner(held)?.token===token){fs.renameSync(held,retired);fs.rmSync(retired,{recursive:true,force:false});}
    }else if(fs.existsSync(candidate)){fs.rmSync(candidate,{recursive:true,force:false});}
  }
}
export function lockedStore<T extends {baseDir:string}>(target:T):T {
  return new Proxy(target,{get(t,k){const v=Reflect.get(t,k,t);
    return typeof v==="function"?(...args:unknown[])=>withDataLock(t.baseDir,()=>Reflect.apply(v,t,args)):v;
  }});
}
