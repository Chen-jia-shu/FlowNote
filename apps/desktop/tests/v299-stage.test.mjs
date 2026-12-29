import assert from "node:assert/strict";
import {test,after} from "node:test";
import {createServer} from "vite";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url));
const server=await createServer({root,configFile:false,logLevel:"error",server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
after(()=>server.close());
const f=await server.ssrLoadModule("/src/projectFootprints.ts");
const u=await server.ssrLoadModule("/src/taskStatusUtils.ts");
const d=await server.ssrLoadModule("/src/outlineDrag.ts");
const y="2026-12-26",stamp=y+" 10:35",old="2026-12-24 21:22";
const mk=(id,indent=0,type="todo",status="running",html=id)=>({id,indent,type,html,createdAt:old,updatedAt:old,done:status==="succeeded",doing:status==="running",taskStatus:status,doingAt:status==="running"?old:undefined,doneAt:status==="succeeded"?old:undefined});
const proj=(lines,id="project")=>({id,title:"Stage example",createdAt:old,updatedAt:stamp,kind:"task",archived:false,lines,notes:"",logs:[]});
test("manual parent cascade net zero: only changed descendants count; fallback does not resurrect reverted rows",()=>{
 const initial=proj([mk("parent"),mk("one",1),mk("two",1),mk("section",1,"numbered","not_started"),mk("outside")]);
 const complete=proj(u.applyExplicitOutlineStatus(initial.lines,"parent","succeeded",stamp));
 let fp=f.recordProjectDiffFootprints(initial,complete,{},y,stamp);
 const reopened1=proj(u.applyExplicitOutlineStatus(complete.lines,"two","running",stamp));
 const reopened=proj(u.rollupParentTaskStatuses(reopened1.lines,stamp,{prevLines:complete.lines,skipLineId:"two"}));
 fp=f.recordProjectDiffFootprints(complete,reopened,fp,y,stamp);
 assert.equal(fp[y].project.items.one.state,"done");
 assert.equal(fp[y].project.items.two,undefined);
 assert.ok(fp[y].project.netZeroLineIds.two);
 const groups=f.buildDayProjectFootprintGroups(y,[reopened],fp[y]);
 assert.equal(groups[0].items.find(i=>i.lineId==="two"),undefined);
 assert.equal(groups[0].items.find(i=>i.lineId==="parent"),undefined);
 assert.equal(groups[0].items.find(i=>i.lineId==="one")?.recordedState,"done");
});
test("rename and state changes return to baseline or preserve only the net label",()=>{
 const a=proj([mk("item",0,"todo","running","Draft")]);
 const b=proj([u.applyLineTaskStatus({...a.lines[0],html:"Revised"},"succeeded",stamp)]);
 let fp=f.recordProjectDiffFootprints(a,b,{},y,stamp);
 const c=proj([u.applyLineTaskStatus(b.lines[0],"running",stamp)]);
 fp=f.recordProjectDiffFootprints(b,c,fp,y,stamp);
 assert.equal(fp[y].project.items.item.leafText,"Revised");
 assert.equal(fp[y].project.items.item.prevLeafText,"Draft");
 const e=proj([{...c.lines[0],html:"Draft"}]);
 fp=f.recordProjectDiffFootprints(c,e,fp,y,stamp);
 assert.equal(fp[y].project.items.item,undefined);
 assert.ok(fp[y].project.netZeroLineIds.item);
});
test("parent completion never overwrites numbered child observations or receipts",()=>{
 const lines=[mk("parent"),mk("child",1,"todo","running","QE 123456"),mk("other",0,"todo","running","QE 567890")];
 const manual={attemptId:"x",jobId:"123456",source:"ui_click",status:"running",artifactStatus:"unknown",occurredDate:y};
 assert.equal(u.shouldSyncOutlineObservation(lines,"parent","child","succeeded",manual,true),false); // outline only; numbered histories require their own observation
 assert.equal(u.shouldSyncOutlineObservation(lines,"parent","child","succeeded",{...manual,source:"mcp_receipt"},true),false);
 assert.equal(u.shouldSyncOutlineObservation(lines,"parent","other","succeeded",{...manual,jobId:"567890"},true),false);
 const receipt={...manual,source:"mcp_receipt",receipt:"independent observation"};
 const ledger={schemaVersion:1,byLine:{"project:child":{projectId:"project",lineId:"child",attempts:[receipt],currentAttemptId:"x"}}};
 assert.equal(u.recordTaskRunInLedger(ledger,"project","child",{jobId:"123456",status:"succeeded",source:"ui_click"},stamp,1,y).nextLedger,ledger);
});
test("move reuses canonical attempt identity, copy is a new line, ambiguity is quarantined",()=>{
 const oldLedger={schemaVersion:1,byLine:{}};
 const initial=u.recordTaskRunInLedger(oldLedger,"origin","row",{jobId:"123456",status:"running",attemptIdGenerator:()=>"one"},old,1,"2026-12-24").nextLedger;
 const moved=u.recordTaskRunInLedger(initial,"destination","row",{jobId:"123456",status:"succeeded"},stamp,2,y);
 assert.equal(moved.attemptId,"one");assert.equal(Object.keys(moved.nextLedger.byLine).length,1);
 const copy=d.normalizeSelectionSlice([mk("row")],true)[0];assert.notEqual(copy.id,"row");
 assert.equal(u.findTaskRunLedgerKey(initial,"destination",copy.id),null);
 const ambiguous={schemaVersion:1,byLine:{...initial.byLine,"another:row":{...initial.byLine["origin:row"],projectId:"another"}}};
 assert.equal(u.findTaskRunLedgerKey(ambiguous,"destination","row"),null);
});
test("old row departure emits identity-only marker; older snapshots survive and undo clears marker",()=>{
 const a=proj([mk("row")]), b=proj([]);
 const prev=f.recordProjectDiffFootprints(undefined,a,{},"2026-12-24",old);
 const gone=f.recordProjectDiffFootprints(a,b,prev,y,stamp);
 assert.ok(gone[y].project.removedLineIds.row);assert.ok(gone["2026-12-24"].project.items.row);
 const restored=f.recordProjectDiffFootprints(b,a,gone,y,stamp);
 assert.equal(restored[y].project.removedLineIds?.row,undefined);
});

test("queued to running is a real stage change, returning to queued is net-zero",()=>{
 const queued=proj([mk("job",0,"todo","queued","QE 123456")]);
 queued.lines[0].doing=true;queued.lines[0].doingAt=old;
 const running=proj([u.applyLineTaskStatus(queued.lines[0],"running",stamp)]);
 let fp=f.recordProjectDiffFootprints(queued,running,{},y,stamp);
 assert.equal(fp[y].project.items.job.taskStatus,"running");
 const back=proj([u.applyLineTaskStatus(running.lines[0],"queued",stamp)]);
 fp=f.recordProjectDiffFootprints(running,back,fp,y,stamp);
 assert.equal(fp[y].project.items.job,undefined);assert.ok(fp[y].project.netZeroLineIds.job);
});

test("v2.11.5: check/reopen/recheck parent never replaces failed job or independently successful retry",()=>{
 const lines=[mk("stage"),mk("old",1,"todo","failed","JobID 810001"),mk("retry",1,"todo","succeeded","JobID 810002"),mk("memo",1)];
 const oldRun={status:"failed",jobId:"810001",source:"ui_click",artifactStatus:"unknown"};
 const retry={status:"succeeded",jobId:"810002",source:"mcp_receipt",receipt:"synthetic result",artifactStatus:"complete"};
 const runs=new Map([["old",oldRun],["retry",retry]]);
 let outline=lines;
 for(const status of ["succeeded","running","succeeded"]){
  const next=u.applyExplicitOutlineStatus(outline,"stage",status,stamp,runs);
  for(const [lid,run] of runs)assert.equal(u.shouldSyncOutlineObservation(outline,"stage",lid,status,run,true),false);
  if(status==="succeeded")assert.equal(next.find(l=>l.id==="memo").done,true);
  outline=next;
 }
 assert.equal(oldRun.status,"failed");assert.equal(retry.status,"succeeded");assert.equal(outline[0].done,true);
});

test("v2.11.5: live outline collision never attaches unrelated desktop history",()=>{
 const ledger={schemaVersion:1,byLine:{"src:line":{projectId:"src",lineId:"line",attempts:[]}}};
 const original={id:"src",lines:[mk("line")]},unrelated={id:"dst",lines:[mk("line")]};
 assert.equal(u.findTaskRunLedgerKey(ledger,"dst","line",[original,unrelated]),null);
 assert.equal(u.findTaskRunLedgerKey(ledger,"dst","line",[unrelated]),null);
 const moved={...unrelated,lines:[{...mk("line"),migratedFrom:"project:src"}]};
 assert.equal(u.findTaskRunLedgerKey(ledger,"dst","line",[moved]),"src:line");
});
