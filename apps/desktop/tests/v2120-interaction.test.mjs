import assert from "node:assert/strict";
import {after,test} from "node:test";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
const server=await createServer({root:fileURLToPath(new URL("../",import.meta.url)),configFile:false,logLevel:"error",server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
after(()=>server.close());
const {boardPatches,guardBoardGeometryMerge,boardSnapshotMatches}=await server.ssrLoadModule("/src/boardInteraction.ts");
const {pickRelation}=await server.ssrLoadModule("/src/boardRelationHit.ts");
const {planCarryOver}=await server.ssrLoadModule("/src/bulkCarry.ts");
const {parseDayFile,serializeDayFile}=await server.ssrLoadModule("/src/utils.ts");
const {crossDateTargetContains,executeCrossDateMove}=await server.ssrLoadModule("/src/crossDateMove.ts");
const {projectToMarkdown,markdownToProject}=await server.ssrLoadModule("/src/projectUtils.ts");
const p={id:"demo",title:"Demo",createdAt:"2026-01-01",archived:false,lines:[],logs:[],notes:"root",board:{main:{id:"main",x:0,y:0,title:"root"},nA:{id:"nA",x:300,y:0,title:"A",body:"[data](assets/abc.png)",parent:"main"},nB:{id:"nB",x:600,y:0,title:"B",body:"child",parent:"nA",links:[{project:"other",line:"line"}]}}};
const pick=(c)=>({id:c.id,x:c.x,y:c.y,parent:c.parent});
test("atomic reverse-direction detach keeps body, links, siblings, descendants and restores exact original",()=>{
 const before=[pick(p.board.nA),pick(p.board.nB)],after=[{...before[0],x:605,y:8},{...before[1],parent:undefined}];
 const next=boardPatches(p,p.id,before,after,"2026-12-30 10:00");
 assert.equal(next.board.nA.parent,"main");assert.equal(next.board.nB.parent,undefined);assert.equal(next.board.nB.body,"child");assert.deepEqual(next.board.nB.links,p.board.nB.links);
 const undo=boardPatches(next,p.id,after,before);
 assert.deepEqual(undo.board,p.board);assert.equal(markdownToProject(p.id,projectToMarkdown(next)).board.nB.body,"child");
});
test("expected old state prevents stale coord or relation overwrite and rejects cyclic combined transaction",()=>{
 const a=pick(p.board.nA),b=pick(p.board.nB);
 assert.equal(boardPatches(p,"wrong",[a],[{...a,x:10}]),p);
 assert.equal(boardPatches(p,p.id,[a,{...b,x:620}],[{...a,x:999},b]),p);
 assert.equal(boardPatches(p,p.id,[a,b],[{...a,parent:"nB"},{...b,x:700}]),p);
 const changed=boardPatches(p,p.id,[a],[{...a,x:301}]);
 assert.equal(boardPatches(changed,p.id,[a],[{...a,x:200}]),changed);
});
test("four edges and deep overlap attach; linked pair only overlaps to detach; ambiguous pair no winner",()=>{
 const t={id:"nA",childId:"nC",action:"attach",rect:{x:100,y:100,w:280,h:180}};
 for(const [w,h] of [[45,35],[75,70],[120,230],[700,500]]){
  const a={x:240-w/2,y:190-h/2,w,h};
  assert.equal(pickRelation(a,[t]).intersects,true);
  assert.equal(pickRelation(a,[{...t,action:"detach"}]).action,"detach");
  for(const r of [{x:386,y:190-h/2,w,h},{x:100-w-6,y:190-h/2,w,h},{x:240-w/2,y:100-h-6,w,h},{x:240-w/2,y:286,w,h}]){
   assert.equal(pickRelation(r,[t]).action,"attach");
   assert.equal(pickRelation(r,[{...t,action:"detach"}]),undefined);
  }
 }
 const u={...t,id:"nB",rect:{...t.rect,x:380}};
 assert.equal(pickRelation({x:240,y:100,w:280,h:180},[t,u]),undefined);
});
const todo=(id,html,extras={})=>({id,type:"todo",done:false,html,indent:0,...extras});
test("bulk carry uses stable ID, retains full source/metadata, old history is plain, not completed",()=>{
 const notes={"2026-12-21":[todo("orig_a","same",{memo:"source note",doing:true,taskStatus:"queued"})],"2026-12-22":[todo("orig_b","same"),todo("orig_c","other")],"2026-12-30":[todo("today_x","same")]};
 const p=planCarryOver(notes,Object.keys(notes),"2026-12-30",new Date("2026-12-30T12:00:00"));
 assert.equal(p.moved.length,3);assert.equal(p.nextTarget.length,4);
 assert.deepEqual(p.nextTarget.map(x=>x.id),["today_x","orig_a","orig_b","orig_c"]);
 assert.equal(p.moved[0].memo,"source note");assert.equal(p.moved[0].taskStatus,"queued");assert.equal(p.moved[0].migratedFrom,"daily:2026-12-21");
 assert.ok(p.sources.every(s=>s.refs.every(x=>x.type==="plain"&&!x.done&&x.html.includes("已迁移")&&!s.moved.some(m=>m.id===x.id))));
 const raw=serializeDayFile(p.nextTarget),parsed=parseDayFile(raw);
 assert.equal(parsed.lines.length,4);assert.equal(crossDateTargetContains(raw,p.moved),true);
 const partial={...notes,"2026-12-30":parsed.lines};
 const retry=planCarryOver(partial,Object.keys(notes),"2026-12-30",new Date("2026-12-30T13:00:00"));
 assert.equal(retry.nextTarget.length,4);
 const final={...partial};for(const source of retry.sources)final[source.date]=source.after;
 assert.equal(planCarryOver(final,Object.keys(notes),"2026-12-30").moved.length,0);
 assert.equal(planCarryOver({...notes,"2026-12-22":[todo("orig_a","different")]},Object.keys(notes),"2026-12-30"),null);
});
test("target persistence failure never reaches source, and partial source failure remains retryable",async()=>{
 const calls=[];const bad=await executeCrossDateMove({saveTarget:async()=>{calls.push("target");throw Error("blocked");},sourceSteps:[{sourceYmd:"2026-12-21",saveSource:async()=>{calls.push("source");}}]});
 assert.equal(bad.stage,"target");assert.deepEqual(calls,["target"]);
 const more=[];const result=await executeCrossDateMove({saveTarget:async()=>more.push("target"),sourceSteps:[{sourceYmd:"d1",saveSource:async()=>more.push("s1"),onAudit:()=>more.push("audit1")},{sourceYmd:"d2",saveSource:async()=>{more.push("s2");throw Error("blocked");},onAudit:()=>more.push("audit2")}]});
 assert.deepEqual(more,["target","s1","audit1","s2"]);assert.equal(result.stage,"source");assert.deepEqual(result.failedSources,["d2"]);
});

test("same card concurrent different geometric intentions conflict, body edits and independent cards still merge",()=>{
 const a=pick(p.board.nA),b=pick(p.board.nB);
 const l=boardPatches(p,p.id,[a],[{...a,x:333}]),r=boardPatches(p,p.id,[a],[{...a,y:99}]);
 assert.throws(()=>guardBoardGeometryMerge(p,l,r),/board.geometry/);
 const other=boardPatches(p,p.id,[b],[{...b,y:88}]);
 assert.doesNotThrow(()=>guardBoardGeometryMerge(p,l,other));
 const body={...p,board:{...p.board,nA:{...p.board.nA,body:"Edited text"}}};
 assert.doesNotThrow(()=>guardBoardGeometryMerge(p,l,body));
 assert.doesNotThrow(()=>guardBoardGeometryMerge(p,l,l));
});

test("pointer-down geometry snapshots reject externally updated cards or receive targets even after UI observes the update",()=>{
 const initial=[pick(p.board.nA),pick(p.board.nB)];
 const external=boardPatches(p,p.id,[initial[0]],[{...initial[0],x:721}]);
 assert.equal(boardSnapshotMatches(external,initial),false);
 assert.equal(boardPatches(external,p.id,initial,[{...initial[0],y:71},initial[1]]),external);
 const receiver=boardPatches(p,p.id,[initial[1]],[{...initial[1],y:632}]);
 assert.equal(boardSnapshotMatches(receiver,initial),false);
 const body={...p,board:{...p.board,nA:{...p.board.nA,body:"concurrent draft"}}};
 assert.equal(boardSnapshotMatches(body,initial),true);
 assert.equal(boardPatches(body,p.id,initial,[{...initial[0],x:122},initial[1]]).board.nA.body,"concurrent draft");
});
