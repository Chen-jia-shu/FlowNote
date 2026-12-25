import assert from "node:assert/strict";
import {test,after} from "node:test";
import {createServer} from "vite";
import {fileURLToPath} from "node:url";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const root=fileURLToPath(new URL("../",import.meta.url));
const server=await createServer({root,configFile:false,logLevel:"error",server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
after(()=>server.close());
const u=await server.ssrLoadModule("/src/taskStatusUtils.ts");
const stamp="2026-12-25 21:45";
const line=(id,indent,type="todo",status="not_started")=>({id,indent,type,html:id,done:status==="succeeded",doing:["running","queued","failed"].includes(status),taskStatus:status==="not_started"?undefined:status,doneAt:status==="succeeded"?"old":undefined});
const sample=()=>[line("parent",0),line("todo",1),line("ordered",1,"numbered","queued"),line("deep",2,"todo","failed"),line("canceled",1,"todo","canceled"),line("note",1,"bullet"),line("already",1,"todo","succeeded"),line("other",0)];
test("completing parent cascades to nested todos and ordered rows, not canceled/note/sibling",()=>{
 const b=sample();const a=u.applyExplicitOutlineStatus(b,"parent","succeeded",stamp);
 assert.deepEqual(a.map(x=>u.resolveLineTaskStatus(x)),["succeeded","succeeded","succeeded","succeeded","canceled","not_started","succeeded","not_started"]);
 assert.equal(a[6].doneAt,"old");assert.equal(a[1].doneAt,stamp);assert.equal(b[1].done,false);
});
test("parent reopen keeps completed descendants, child reopen rolls ancestors back",()=>{
 const b=u.applyExplicitOutlineStatus(sample(),"parent","succeeded",stamp);
 const a=u.applyExplicitOutlineStatus(b,"parent","not_started",stamp);
 assert.equal(a[0].done,false);assert.equal(a[1].done,true);
 const c=u.applyExplicitOutlineStatus(b,"deep","not_started",stamp);
 const d=u.rollupParentTaskStatuses(c,stamp,{prevLines:b,skipLineId:"deep"});
 assert.equal(d[2].taskStatus,"running");assert.equal(d[0].taskStatus,"running");
});
test("all active children done rolls parent up; canceled parent cannot be resurrected",()=>{
 const b=[line("root",0),line("a",1,"todo","succeeded"),line("b",1),line("x",1,"todo","canceled")];
 const a=u.applyExplicitOutlineStatus(b,"b","succeeded",stamp);
 assert.equal(u.rollupParentTaskStatuses(a,stamp,{prevLines:b})[0].taskStatus,"succeeded");
 const c=[line("root",0,"todo","canceled"),line("child",1,"todo","running")];
 assert.equal(u.rollupParentTaskStatuses(c,stamp)[0].taskStatus,"canceled");
});
test("succeeded parent with old incomplete children reselected complete repairs subtree",()=>{
 const b=sample();b[0]=line("parent",0,"todo","succeeded");const a=u.applyExplicitOutlineStatus(b,"parent","succeeded",stamp);
 assert.equal(a[1].done,true);assert.equal(a[2].done,true);assert.equal(a[0].doneAt,"old");
});
const fixture={schemaVersion:1,items:[{id:"a",content:"one",useCount:0},{id:"b",content:"two",useCount:0}],categories:[{label:"test",color:"#abc"}]};
function mockStore(initial=fixture){
 let disk=initial===null?null:JSON.stringify(initial,null,2),copies=[],notices=0;const mods={};
 const invoke=async(cmd,arg)=>{if(cmd==="get_flownote_dir")return "mock";if(["load_snippets","read_persistence_document"].includes(cmd))return disk;if(cmd==="record_persistence_conflict"){copies.push(arg);return "mock/copy"}if(cmd==="save_snippets"){assert.equal(arg.expected,disk);disk=arg.content;return;}throw Error(cmd)};
 const win={__TAURI_INTERNALS__:{},dispatchEvent:()=>{notices++;return false}};
 function load(name){
  if(mods[name])return mods[name];const ex={};mods[name]=ex;
  const src=fs.readFileSync(root+"/src/"+name+".ts","utf8");
  const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const req=k=>k==="@tauri-apps/api/core"?{invoke}:["./concurrentMerge","./persistenceTransactions"].includes(k)?load(k.substring(2)):{};
  vm.runInNewContext(js,{exports:ex,module:{exports:ex},require:req,window:win,CustomEvent:class{},localStorage:{setItem(){}},console,Date,setTimeout,Map,Set,Symbol});return ex;
 }
 return {api:load("storage"),setdb:obj=>{disk=JSON.stringify(obj,null,2)},db:()=>JSON.parse(disk),copies,notices:()=>notices};
}
test("fresh standalone snippets load uses disk baseline, existing add/edit and count persist",async()=>{
 const r=mockStore(),{items,categories}=await r.api.loadSnippetStore();
 const next=JSON.parse(JSON.stringify(items));next[0].content="new value";next[1].useCount++;
 next.push({id:"c",content:"third",useCount:0});await r.api.saveSnippetStore(next,categories,items);
 assert.equal(r.db().items.length,3);assert.equal(r.db().items[1].useCount,1);assert.equal(r.notices(),0);
});
test("separate edits merge and concurrent use increments accumulate",async()=>{
 const r=mockStore(),{items,categories}=await r.api.loadSnippetStore();
 const next=JSON.parse(JSON.stringify(items)),remote=r.db();next[0].useCount++;next[0].content="local";remote.items[0].useCount++;remote.items[1].content="remote";r.setdb(remote);
 await r.api.saveSnippetStore(next,categories,items);
 assert.deepEqual(r.db().items.map(x=>x.content),["local","remote"]);assert.equal(r.db().items[0].useCount,2);assert.equal(r.notices(),0);
});
test("real competing same-field edit still rejects and saves a recovery copy",async()=>{
 const r=mockStore(),{items,categories}=await r.api.loadSnippetStore();
 const next=JSON.parse(JSON.stringify(items)),remote=r.db();next[0].content="mine";remote.items[0].content="theirs";r.setdb(remote);
 await assert.rejects(r.api.saveSnippetStore(next,categories,items));assert.deepEqual(r.db(),remote);
 assert.equal(r.copies.length,1);assert.ok(r.copies[0].attempted.includes("mine"));assert.equal(r.notices(),1);
});
test("a genuine initial empty store may be created, but a concurrently created store is not overwritten",async()=>{
 const r=mockStore(null),{items,categories}=await r.api.loadSnippetStore();
 const next=[{id:"a",content:"mine"}];await r.api.saveSnippetStore(next,categories,items);assert.equal(r.db().items[0].content,"mine");
 const z=mockStore(null),p=await z.api.loadSnippetStore();z.setdb(fixture);await assert.rejects(z.api.saveSnippetStore(next,p.categories,p.items));assert.deepEqual(z.db(),fixture);
});
test("legacy snippets array loaded and edits save safely",async()=>{
 const r=mockStore(fixture.items),{items,categories}=await r.api.loadSnippetStore();const next=JSON.parse(JSON.stringify(items));next[0].content="edit";await r.api.saveSnippetStore(next,categories,items);assert.equal(r.db().items[0].content,"edit");
});
test("native snippet conflict notice is accessible and does not require modal alert",()=>{
 const source=fs.readFileSync(root+"/src/components/SnippetClipboardPanel.tsx","utf8");
 assert.match(source,/addEventListener\("flownote-persistence-conflict"/);assert.match(source,/role="alert" data-fn-snippet-conflict/);assert.match(source,/overflowWrap:"anywhere"/);assert.match(source,/event.preventDefault\(\)/);
});

test("open edit form captures immutable loaded baseline, not any later external refresh",()=>{
 const source=fs.readFileSync(root+"/src/components/SnippetClipboardPanel.tsx","utf8");
 assert.match(source,/openEditForm[^]*?captureEditBase\(\)/);assert.match(source,/attachRef\(items,\{\.\.\.ref\}\)/);
 assert.match(source,/persistStore\(next,nextCats,editBase.snippets\)/);
});
