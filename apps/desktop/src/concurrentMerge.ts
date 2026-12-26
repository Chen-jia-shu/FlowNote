// Runtime-only provenance shared by immutable spreads. Serializers ignore symbol keys.
const baseSymbol=Symbol("flownote-base");
export type BaseRef={raw:string|null;key:string;root?:string};
let activeRoot:string|undefined;
export const currentRoot=()=>activeRoot;
export const setCurrentRoot=(root:string)=>{activeRoot=root;};
export function attachRef<T extends object>(value:T,ref:BaseRef):T {
  Object.defineProperty(value,baseSymbol,{value:ref,enumerable:true,configurable:true,writable:true});return value;
}
export function attachBase<T extends object>(value:T,key:string,raw:string|null):T {return attachRef(value,{key,raw,root:currentRoot()});}
export function baseOf(value:unknown,key:string):BaseRef|undefined {
  const b=value && typeof value==="object"?(value as any)[baseSymbol]:undefined;return b?.key===key?b:undefined;
}
export function clean<T>(x:T):T {
  return JSON.parse(JSON.stringify(x, (key,v)=>key==="syncVersion"?undefined:v)) as T;
}
const obj=(x:unknown):x is Record<string,any>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
export function equals(a:any,b:any):boolean{
  if(Object.is(a,b))return true;
  if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>equals(v,b[i]));
  if(obj(a)&&obj(b)){const ak=Object.keys(a).filter(k=>a[k]!==undefined),bk=Object.keys(b).filter(k=>b[k]!==undefined);return ak.length===bk.length&&ak.every(k=>Object.hasOwn(b,k)&&equals(a[k],b[k]));}
  return false;
}
export class MergeConflict extends Error{constructor(public field:string){super("Concurrent change: "+field);}}
function keyFor(arr:any[]):string|null{
 for(const k of ["id","attemptId","eventInstanceId","lineId"]){
   const ids=arr.map(x=>obj(x)?x[k]:null);
   if(ids.every(i=>typeof i==="string"&&i.length>0)&&new Set(ids).size===ids.length)return k;
 }return null;
}
function mergeArray(b:any[],l:any[],r:any[],p:string):any[]{
  const key=["id","attemptId","eventInstanceId","lineId"].find(k=>[b,l,r].every(a=>a.length===0||keyFor(a)===k));
  if(!key){
    const append=(a:any[])=>a.length>=b.length&&b.every((v,i)=>equals(v,a[i]));
    if(append(l)&&append(r)){const out=[...r];for(const v of l.slice(b.length))if(!out.slice(b.length).some(x=>equals(v,x)))out.push(v);return out;}
    throw new MergeConflict(p);
  }
  const map=(a:any[])=>new Map(a.map(x=>[x[key] as string,x]));
  const bm=map(b),lm=map(l),rm=map(r);
  const ids=new Set([...bm.keys(),...lm.keys(),...rm.keys()]);
  const merged=new Map<string,any>();
  for(const id of ids){const v=merge3(bm.get(id),lm.get(id),rm.get(id),p+"["+id+"]");if(v!==undefined)merged.set(id,v);}
  // Reordering a set of baseline entries concurrent with other structural changes is
  // deliberately a conflict. Otherwise, preserve remote order and insert local new IDs
  // at their nearest surviving neighbor instead of blindly appending a child.
  const shared=new Set([...bm.keys()].filter(id=>lm.has(id)&&rm.has(id)&&merged.has(id)));
  const old=b.map(x=>x[key]).filter(id=>shared.has(id));
  const lo=l.map(x=>x[key]).filter(id=>shared.has(id)),ro=r.map(x=>x[key]).filter(id=>shared.has(id));
  const lReorder=!equals(old,lo),rReorder=!equals(old,ro);
  if(lReorder&&rReorder&&!equals(lo,ro))throw new MergeConflict(p+".order");
  if(lReorder&&r.some(x=>!bm.has(x[key]))||rReorder&&l.some(x=>!bm.has(x[key])))throw new MergeConflict(p+".order");
  const order=(lReorder?l:r).map(x=>x[key] as string).filter(x=>merged.has(x));
  const other=(lReorder?r:l).map(x=>x[key] as string).filter(x=>merged.has(x));
  for(let i=0;i<other.length;i++){const id=other[i];if(order.includes(id))continue;const following=other.slice(i+1).find(x=>order.includes(x));if(following)order.splice(order.indexOf(following),0,id);else order.push(id);}
  return order.map(id=>merged.get(id));
}
export function merge3(b:any,l:any,r:any,p="document"):any{
  if(equals(l,b))return r;
  if(equals(r,b)||equals(l,r))return l;
  if(b===undefined||l===undefined||r===undefined)throw new MergeConflict(p);
  if(obj(b)&&obj(l)&&obj(r)){
    const result:any={};for(const k of new Set([...Object.keys(b),...Object.keys(l),...Object.keys(r)])){
      if(k==="__proto__"||k==="constructor"||k==="prototype")throw new MergeConflict(p+"."+k);
      if(k==="syncVersion")continue;
      const v=merge3(b[k],l[k],r[k],p+"."+k);if(v!==undefined)result[k]=v;
    }return result;
  }
  if(Array.isArray(b)&&Array.isArray(l)&&Array.isArray(r))return mergeArray(b,l,r,p);
  if(p.endsWith(".updatedAt")&&typeof l==="string"&&typeof r==="string"&&/^\d{4}-\d{2}-\d{2}/.test(l)&&/^\d{4}-\d{2}-\d{2}/.test(r))return l>r?l:r;
  throw new MergeConflict(p);
}

// Footprints are a materialized/derived view, not primary user content. A newer
// committed observation of the same line wins over a stale observer. Disjoint
// line IDs merge; duplicate observations must not trigger note-conflict dialogs.
export function mergeDerivedFootprints(b:any,l:any,r:any,p:string[]=[]):any{
  if(equals(l,b))return r;
  if(equals(r,b)||equals(l,r))return l;
  const key=p[p.length-1];
  if((key==="updatedAtMs"||key==="seq")&&typeof l==="number"&&typeof r==="number")return Math.max(l,r);
  if(p.length===4&&p[2]==="items"){
    if(!obj(l)||!obj(r))return r;
    const sameMeaning=(x:any,y:any)=>obj(x)&&obj(y)&&["label","leafText","state","taskStatus"].every(k=>equals(x[k],y[k]));
    if(sameMeaning(l,b)&&!sameMeaning(r,b))return r;
    if(sameMeaning(r,b)&&!sameMeaning(l,b))return l;
    if(sameMeaning(l,r)){
      // Preserve original daily baseline text when one observer has it.
      return {...l,...r,prevLeafText:r.prevLeafText??l.prevLeafText,
        updatedAtMs:Math.max(l.updatedAtMs||0,r.updatedAtMs||0),seq:Math.max(l.seq||0,r.seq||0)};
    }
    return r;
  }
  if(key==="noteUpdate")return r;
  if(obj(l)&&obj(r)&&(b===undefined||obj(b))){
    const out:any={};for(const k of new Set([...Object.keys(b||{}),...Object.keys(l),...Object.keys(r)])){
      if(k==="__proto__"||k==="constructor"||k==="prototype")continue;
      const v=mergeDerivedFootprints(b?.[k],l[k],r[k],[...p,k]);if(v!==undefined)out[k]=v;
    }return out;
  }
  return r;
}
