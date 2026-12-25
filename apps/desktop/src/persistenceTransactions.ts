import { invoke } from "@tauri-apps/api/core";
import { BaseRef, MergeConflict, currentRoot, setCurrentRoot } from "./concurrentMerge";
const refs=new Map<string,BaseRef>();
const tails=new Map<string,Promise<unknown>>();
const key=(kind:string,id:string)=>kind+":"+id;
export function rememberBaseline(kind:string,id:string,raw:string|null):BaseRef{
  const k=key(kind,id),ref={key:k,raw,root:currentRoot()};refs.set(k,ref);return ref;
}
export function baseline(kind:string,id=""):BaseRef{
  return refs.get(key(kind,id))||rememberBaseline(kind,id,null);
}
export function setPersistenceRoot(root:string){const old=currentRoot();if(old&&old!==root){for(const r of refs.values())r.root??=old;refs.clear();}setCurrentRoot(root);}
export async function persistGuarded(
  kind:string,id:string,command:string,payload:Record<string,unknown>,desired:string,
  ref:BaseRef,merge:(base:string|null,local:string,remote:string|null)=>string
):Promise<void>{
  const k=key(kind,id), rootAtSchedule=ref.root??currentRoot();
  const previous=tails.get(k)||Promise.resolve();
  const next=previous.catch(()=>{}).then(async()=>{
    const base=ref.raw;
    const expectedRoot=rootAtSchedule??await invoke<string>("get_flownote_dir");
    ref.root??=expectedRoot;
    try{
      for(let i=0;i<6;i++){
        const remote=await invoke<string|null>("read_persistence_document",{kind,id,expectedRoot});
        const content=remote===base?desired:merge(base,desired,remote);
        try{
          await invoke(command,{...payload,content,expected:remote,expectedRoot});
          // Retain what THIS editor actually submitted; remote-only changes remain
          // external until the corresponding load/event is adopted by this window.
          ref.raw=desired;return;
        }catch(e){if(String(e).includes("STALE_WRITE"))continue;throw e;}
      }
      throw new MergeConflict("continuous concurrent writer");
    }catch(e){
      let where="";
      try{where=await invoke<string>("record_persistence_conflict",{kind,id,base,attempted:desired,reason:String(e),expectedRoot});}
      catch{try{const n="flownote-unsaved-"+Date.now()+"-"+Math.random().toString(36).slice(2);localStorage.setItem(n,JSON.stringify({kind,id,base,attempted:desired,reason:String(e)}));where="本窗口恢复记录 "+n;}catch{/* no false claim */}}
      const msg="本次更改未覆盖现有数据。"+(where?"待处理副本："+where+"。":"无法建立恢复副本，请保持此窗口打开并复制未保存内容。");
      if(typeof window!=="undefined"){
        const handled=!window.dispatchEvent(new CustomEvent("flownote-persistence-conflict",{detail:{message:msg,path:where},cancelable:true}));
        if(!handled)window.alert(msg);
      }
      throw new Error(msg);
    }
  });
  tails.set(k,next);
  try{await next;}finally{if(tails.get(k)===next)tails.delete(k);}
}
