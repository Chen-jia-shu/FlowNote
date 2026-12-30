export type Side="left"|"right"|"top"|"bottom";
export type Action="attach"|"detach";
export type Rect={x:number,y:number,w:number,h:number};
export type RelationTarget={id:string,rect:Rect,action:Action,childId:string};
export type RelationCandidate={id:string,side:Side,action:Action,childId:string,score:number,gap:number,overlap:number,intersects:boolean};
const span=(a:number,b:number,c:number,d:number)=>Math.max(0,Math.min(b,d)-Math.max(a,c));
// Target relation is prevalidated by the model. Geometry only determines the user's candidate.
export function relationCandidates(a:Rect,targets:RelationTarget[],previous?:{id:string,side:Side},near=10):RelationCandidate[]{
 const list:RelationCandidate[]=[];
 for(const {id,rect:b,action,childId} of targets){
  const v=span(a.y,a.y+a.h,b.y,b.y+b.h),h=span(a.x,a.x+a.w,b.x,b.x+b.w);
  const area=v*h,ratio=area/Math.min(a.w*a.h,b.w*b.h);
  if(area>0){
   const dx=(a.x+a.w/2-b.x-b.w/2)/Math.max(a.w,b.w),dy=(a.y+a.h/2-b.y-b.h/2)/Math.max(a.h,b.h);
   // Near perfect concentric overlap is still a valid candidate. Prefer the previously
   // approached side to avoid visual flicker, not to limit the selected parent.
   const side:Side=Math.abs(dx)+Math.abs(dy)<.065&&previous?.id===id?previous.side:
      Math.abs(dx)>Math.abs(dy)?(dx<0?"left":"right"):(dy<0?"top":"bottom");
   list.push({id,side,action,childId,score:-35-ratio*45+Math.hypot(dx,dy)*1.5,gap:0,overlap:ratio,intersects:true});
   continue;
  }
  // Direct relations are removed ONLY by actual intersection, never near contact.
  if(action==="detach")continue;
  const opts:[Side,number,number,number][]=[
   ["left",b.x-(a.x+a.w),v,Math.min(a.h,b.h)],["right",a.x-(b.x+b.w),v,Math.min(a.h,b.h)],
   ["top",b.y-(a.y+a.h),h,Math.min(a.w,b.w)],["bottom",a.y-(b.y+b.h),h,Math.min(a.w,b.w)]
  ];
  for(const [side,gap,overlap,along] of opts){
   if(gap<0||gap>near||overlap<Math.max(4,along*.27))continue;
   list.push({id,side,action,childId,score:gap+(1-overlap/along)*5,gap,overlap:overlap/along,intersects:false});
  }
 }
 return list.sort((a,b)=>a.score-b.score||a.id.localeCompare(b.id)||a.side.localeCompare(b.side));
}
export function pickRelation(m:Rect,targets:RelationTarget[],previous?:{id:string,side:Side,action:Action,childId:string}):RelationCandidate|undefined{
 const choices=relationCandidates(m,targets,previous),first=choices[0];
 if(!first)return;
 const old=previous&&choices.find(c=>c.id===previous.id&&c.action===previous.action&&c.childId===previous.childId);
 // Existing clear target can stay stable, but no prior target means near ties are ambiguous.
 const tolerance=first.intersects?4:2.5;
 if(old&&old.score<=first.score+tolerance)return old;
 const other=choices.find(c=>c.id!==first.id);
 if(other&&other.score-first.score<tolerance)return;
 return first;
}