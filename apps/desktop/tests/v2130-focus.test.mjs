import assert from "node:assert/strict";
import {after,test} from "node:test";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
const server=await createServer({root:fileURLToPath(new URL("../",import.meta.url)),configFile:false,logLevel:"error",server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
after(()=>server.close());
const {focusProjects,projectOutlineFocus,matchesOutlineFilter}=await server.ssrLoadModule("/src/outlineFocus.ts");
const {calendarSources}=await server.ssrLoadModule("/src/calendarSources.ts");
const {makeLineAnchor,resolveLineAnchor}=await server.ssrLoadModule("/src/readingScene.ts");
const line=(id,html,taskStatus,indent=0)=>({id,html,type:"todo",done:false,indent,taskStatus});
const task=(id,topicId,lines=[])=>({id,title:id,topicId,kind:"task",lines,logs:[],archived:false,createdAt:"2026-12-01"});
const p=task("a","topic",[line("ancestor","分支","succeeded"),line("first","同名","running",1),line("second","同名","running",1),line("retry","失败后重交","succeeded"),line("wait","排队","queued"),line("todo","下一步","not_started"),line("failed","待处理","failed"),line("blank"," ","not_started")]);
const key=p.id+":retry",ledger={[key]:{projectId:"a",lineId:"retry",currentAttemptId:"new",attempts:[{attemptId:"old",status:"failed",jobId:"110791"},{attemptId:"new",status:"succeeded",jobId:"110999"}]}};
test("running matches only running; contextual ancestor never counted, stable duplicates preserved",()=>{
 const g=projectOutlineFocus(p,"running",ledger,[p]);assert.equal(g.count,2);
 assert.deepEqual(g.rows.map(r=>[r.line.id,r.match]),[["ancestor",false],["first",true],["second",true]]);
});
test("actionable separates queue and old attempts without touches to input",()=>{
 const original=JSON.stringify([p,ledger]);const g=projectOutlineFocus(p,"actionable",ledger,[p]);
 assert.deepEqual(g.rows.filter(r=>r.match).map(r=>r.line.id),["todo","failed"]);assert.equal(matchesOutlineFilter("running","queued"),false);assert.equal(matchesOutlineFilter("queued","queued"),true);assert.equal(JSON.stringify([p,ledger]),original);
});
test("topic only: no neighbors, archives, topic records or accidental shared titles",()=>{
 const b=task("b","topic"),others=[task("x","other"),{...task("archive","topic"),archived:true},{...b,id:"container",kind:"topic"},b,p];
 assert.deepEqual(focusProjects(p,others,true).map(x=>x.id),["b","a"]);assert.deepEqual(focusProjects(p,others,false),[p]);assert.equal(focusProjects({...p,topicId:undefined},others,true).length,1);
});
test("calendar aggregates only event dates, coalesces sources, includes archived project records",()=>{
 const d="2026-12-22",t={...task("p","topic"),archived:true,logs:[{id:"lg",ts:d+" 10:03",text:"实际推进"}]};
 assert.deepEqual(calendarSources(d,{[d]:[line("n","便签")]},{[d]:"正文"},[t],{}),["便签","每日笔记","课题足迹"]);
 assert.deepEqual(calendarSources("2026-12-23",{},{},[t],{}),[]);assert.deepEqual(calendarSources(d,{}, {[d]:"  "},[],{}),[]);
 assert.deepEqual(calendarSources(d,{}, {},[{...p,lines:[],notes:"原有长笔记",updatedAt:d}],{}),[]);
 assert.deepEqual(calendarSources(d,{}, {},[{...p,lines:[{...line("carry","转入","succeeded"),done:true,migratedFrom:"other",updatedAt:d}]}],{}),[]);
});
test("calendar preserves dated historical buckets, does not project running across intervening days",()=>{
 const d="2026-12-22";assert.deepEqual(calendarSources(d,{},{},[p],{[d]:{a:{noteUpdate:{ts:d+" 19:10",heading:"实际记录"}}}}),["课题足迹"]);
 assert.deepEqual(calendarSources(d,{},{},[{...p,lines:[{...line("run","在算","running"),doing:true,doingAt:"2026-12-21"}]}],{}),[]);
});
test("read anchor reflows and uses neighboring text/position for duplicate or removed paragraph",()=>{
 const old=["intro","left","same","right","other","same","tail"],a=makeLineAnchor(old,2);
 assert.equal(resolveLineAnchor(["new",...old],a),3);assert.equal(resolveLineAnchor(["filler","left","changed","right"],a),2);
 assert.equal(resolveLineAnchor(["unrelated","all replaced"],a),-1);
 assert.doesNotMatch(JSON.stringify(a),/same|left|right/);
});
