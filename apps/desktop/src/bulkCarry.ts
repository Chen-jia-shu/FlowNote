import type { NoteLine } from "./types";
import { formatOriginValue, freezeScheduleGroup } from "./dateParser";
import { normalizeLineIndents, stripHtml } from "./utils";
import { prepareCrossDateTarget } from "./crossDateMove";
export interface CarrySource {date:string;before:NoteLine[];moved:NoteLine[];original:NoteLine[];refs:NoteLine[];after:NoteLine[]}
const hash=(s:string)=>{let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return(h>>>0).toString(36);};
/** Distinct same-text entries remain distinct. Historical references are plain
 * records, not active TODOs or successes; stable original ID travels to today.
 * The explicit provenance and migration journal identify its origin. */
export function planCarryOver(notes:Record<string,NoteLine[]>,dates:string[],today:string,now=new Date()){
 const sources:CarrySource[]=[];
 for(const date of [...new Set(dates)].filter(d=>d<today).sort()){
   const before=notes[date]||[],original=before.filter(l=>l.type==="todo"&&!l.done&&stripHtml(l.html).trim());
   if(!original.length)continue;
   const ids=new Set(original.map(l=>l.id));
   const moved=freezeScheduleGroup(original,date).map(l=>({...l,indent:0,migratedFrom:l.migratedFrom||"daily:"+date,origin:l.origin||formatOriginValue(date,now),syncVersion:(l.syncVersion||0)+1}));
   const refs=original.map(l=>({id:"carryref_"+date.replace(/-/g,"")+"_"+hash(l.id),type:"plain" as const,done:false,indent:l.indent||0,html:"↗ 已迁移至 "+today+" · "+l.html}));
   if(new Set(refs.map(l=>l.id)).size!==refs.length||refs.some(ref=>before.some(l=>l.id===ref.id)))return null;
   const markers=new Map(original.map((l,i)=>[l.id,refs[i]]));
   const after=normalizeLineIndents(before.map(l=>markers.get(l.id)||l));
   sources.push({date,before,moved,original,refs:after.filter(l=>refs.some(r=>r.id===l.id)),after});
 }
 const moved=sources.flatMap(s=>s.moved),beforeTarget=notes[today]||[];
 const target=prepareCrossDateTarget(beforeTarget,moved);
 if(!target)return null;
 return {sources,moved,beforeTarget,nextTarget:target.lines};
}
