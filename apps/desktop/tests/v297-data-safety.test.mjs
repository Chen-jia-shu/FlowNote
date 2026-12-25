// Concurrency guard: same stable record's different fields merge, overlapping
// values are rejected, without smuggling persistence metadata into data files.
import assert from "node:assert/strict";
import {test,after} from "node:test";
import {createServer} from "vite";
import {fileURLToPath} from "node:url";
const server=await createServer({root:fileURLToPath(new URL("../",import.meta.url)),configFile:false,logLevel:"error",server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
after(()=>server.close());
const {merge3,mergeDerivedFootprints,MergeConflict,attachBase,baseOf}=await server.ssrLoadModule("/src/concurrentMerge.ts");
const {markdownToProject,projectToMarkdown}=await server.ssrLoadModule("/src/projectUtils.ts");
test("stable ID: distinct windows modify separate fields of same task, both retained",()=>{
 const b={lines:[{id:"a",html:"before",done:false},{id:"b",html:"B",done:false}]};
 const l=structuredClone(b),r=structuredClone(b);l.lines[0].html="local new text";r.lines[0].done=true;r.lines[1].html="remote changed B";
 assert.deepEqual(merge3(b,l,r),{lines:[{id:"a",html:"local new text",done:true},{id:"b",html:"remote changed B",done:false}]});
 r.lines[0].html="remote same field";
 assert.throws(()=>merge3(b,l,r),MergeConflict);
});
test("long-lived old snapshot merges independent inserted records, deletion vs edit is conflict",()=>{
 const b=[{id:"a",name:"A"}],l=[{id:"a",name:"A"},{id:"local",name:"L"}],r=[{id:"a",name:"A"},{id:"remote",name:"R"}];
 assert.deepEqual(new Set(merge3(b,l,r).map(x=>x.id)),new Set(["a","local","remote"]));
 assert.throws(()=>merge3(b,[],[{id:"a",name:"new"}]),MergeConflict);
});
test("runtime baseline shared across immutable spread and excluded from Markdown",()=>{
 const raw="# Topic\n<!-- project-meta: created=2026-12-25T12:00 archived=false -->\n\n## 任务大纲\n- [ ] Old <!-- id:task_a -->\n";
 const p=markdownToProject("test",raw),next={...p,title:"changed"};
 assert.equal(baseOf(p,"project:test"),baseOf(next,"project:test"));
 assert.ok(!projectToMarkdown(next).includes("flownote-base"));
 const a=attachBase({entry:1},"task-runs:","old");
 assert.equal(baseOf({...a},"task-runs:").raw,"old");assert.equal(JSON.stringify(a),'{"entry":1}');
});

test("derived footsteps merge disjoint stable records and ignore duplicate observer timestamps",()=>{
 const day="2026-12-25",project="p";
 const fp=(a,b,t)=>({[day]:{[project]:{updatedAtMs:t,items:{a:{lineId:"a",state:"todo",label:a,leafText:a,updatedAtMs:t},b:{lineId:"b",state:"todo",label:b,leafText:b,updatedAtMs:t}}}}});
 const base=fp("oldA","oldB",1),local=fp("newA","oldB",2),remote=fp("oldA","newB",3);
 const out=mergeDerivedFootprints(base,local,remote);
 assert.equal(out[day][project].items.a.leafText,"newA");assert.equal(out[day][project].items.b.leafText,"newB");
 const duplicate=mergeDerivedFootprints(base,fp("newA","newB",4),fp("newA","newB",5));
 assert.equal(duplicate[day][project].items.a.updatedAtMs,5);
 const stale=mergeDerivedFootprints(base,fp("older","oldB",7),fp("committed","oldB",6));
 assert.equal(stale[day][project].items.a.leafText,"committed");
});
