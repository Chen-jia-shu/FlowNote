// UI-only, bounded memory: never persist source text, selection, or Markdown changes.
export function sceneHash(s:string) {
  let n=2166136261; for(let i=0;i<s.length;i++){n^=s.charCodeAt(i);n=Math.imul(n,16777619);}
  return (n>>>0).toString(36);
}
export interface LineAnchor {line:number; hash:string; before:string; after:string}
export function makeLineAnchor(lines:string[],line:number):LineAnchor{
  return {line,hash:sceneHash(lines[line]??""),before:sceneHash(lines[line-1]??""),after:sceneHash(lines[line+1]??"")};
}
export function resolveLineAnchor(lines:string[],a:LineAnchor) {
  let best=-1,score=-Infinity;
  for(let i=0;i<lines.length;i++){
    if(sceneHash(lines[i])!==a.hash)continue;
    const weight=(Number(sceneHash(lines[i-1]??"")===a.before)+Number(sceneHash(lines[i+1]??"")===a.after))*1000000-Math.abs(i-a.line);
    if(weight>score){best=i;score=weight;}
  }
  if(best>=0)return best;
  // A deleted paragraph can still be located by the nearest surviving neighbour.
  for(const [hash,delta] of [[a.before,1],[a.after,-1]] as const){
    if(hash===sceneHash(""))continue;
    let nearest=-1;for(let i=0;i<lines.length;i++)if(sceneHash(lines[i])===hash&&(nearest<0||Math.abs(i-a.line)<Math.abs(nearest-a.line))) nearest=i;
    if(nearest>=0)return Math.min(lines.length-1,Math.max(0,nearest+delta));
  }
  return -1;
}
export interface Scene {mode?:"edit"|"split"|"preview";top:number; ratio:number; offset?:number; anchor?:LineAnchor; row?:string; selected?:LineAnchor}
const caches=new Map<string,Map<string,Scene>>();
const dirty=new Map<string,number>();
function bucket(workspace:string){
  const w=new URLSearchParams(location.search);
  return "flownote:reading-scenes:v1:"+sceneHash(JSON.stringify([workspace.toLowerCase(),w.get("window")||"main",w.get("id")||""]));
}
function load(key:string){
  let cache=caches.get(key);if(cache)return cache;
  cache=new Map(); try{
    const raw=JSON.parse(localStorage.getItem(key)||"[]");
    if(Array.isArray(raw)) for(const pair of raw.slice(-100)){const [id,v]=Array.isArray(pair)?pair:[];if(typeof id==="string"&&v&&Number.isFinite(v.top)&&Number.isFinite(v.ratio))cache.set(id,v);}
  }catch{/* disabled or obsolete storage */} caches.set(key,cache);return cache;
}
function flush(key:string){const t=dirty.get(key);if(t)clearTimeout(t);dirty.delete(key);try{localStorage.setItem(key,JSON.stringify([...load(key)]));}catch{/* in-memory remains available */}}
if(typeof window!=="undefined") window.addEventListener("pagehide",()=>{for(const key of [...dirty.keys()])flush(key);});
export function getScene(workspace:string,id:string){return load(bucket(workspace)).get(id);}
export function putScene(workspace:string,id:string,scene:Scene){const key=bucket(workspace),cache=load(key);cache.delete(id);cache.set(id,scene);if(cache.size>100)cache.delete(cache.keys().next().value!);
  if(!dirty.has(key))dirty.set(key,window.setTimeout(()=>flush(key),180));}
