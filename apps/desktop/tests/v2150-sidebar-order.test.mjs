import assert from "node:assert/strict";
import {after,test} from "node:test";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
const server=await createServer({root:fileURLToPath(new URL("../",import.meta.url)),configFile:false,logLevel:"error",server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
after(()=>server.close());
const {orderedSidebarTasks:order,changedSidebarPins:change}=await server.ssrLoadModule("/src/sidebarTaskOrder.ts");
const {mergeSettingsRaw}=await server.ssrLoadModule("/src/storage.ts");
const lane=Object.freeze(["a","b","c","d"].map(id=>Object.freeze({id,title:"同名"})));
const ids=(list)=>list.map(x=>x.id);

test("pins outrank recency and preserve the manual order without mutation",()=>{
 const recent={b:20,c:10}, pins=change(change(undefined,lane,"a","pin",5),lane,"d","pin",5);
 assert.deepEqual(ids(order(lane,"recent",recent,pins)),["d","a","b","c"]);
 assert.deepEqual(ids(order(lane,"manual",recent,pins)),["d","a","b","c"]);
 const up=change(pins,lane,"a","up"); assert.deepEqual(ids(order(lane,"recent",{d:99,b:100},up)),["a","d","b","c"]);
 assert.deepEqual(change(up,lane,"a","down"),pins);
 const none=change(change(up,lane,"d","unpin"),lane,"a","unpin");
 assert.deepEqual(ids(order(lane,"recent",recent,none)),["b","c","a","d"]);
 assert.deepEqual(ids(order(lane,"manual",recent,none)),["a","b","c","d"]);
 assert.deepEqual(ids(lane),["a","b","c","d"]);assert.deepEqual(pins,{a:5,d:6});
});

test("ID-based preferences follow moves, ignore archived rows, and cannot insert absent tasks",()=>{
 const pins={a:14,b:90,x:100};
 assert.deepEqual(ids(order([{id:"z"},{id:"a"}],"manual",{},pins)),["a","z"]);
 assert.deepEqual(ids(order(lane.filter(t=>t.id!=="b"),"recent",{},pins)),["a","c","d"]);
 assert.equal(change(pins,lane,"absent","pin"),undefined);
 assert.equal(change(pins,lane,"b","up"),undefined);
 assert.deepEqual(change(pins,lane,"a","unpin"),{b:90,x:100});
});

test("two windows: disjoint first pins merge; genuine same-field conflicts do not overwrite",()=>{
 const json=(m)=>JSON.stringify({sidebarPinnedTaskRanks:m});
 assert.deepEqual(JSON.parse(mergeSettingsRaw("{}",json({a:3}),json({b:5}))).sidebarPinnedTaskRanks,{a:3,b:5});
 assert.deepEqual(JSON.parse(mergeSettingsRaw(json({a:3}),json({}),json({a:3,b:4}))).sidebarPinnedTaskRanks,{b:4});
 assert.throws(()=>mergeSettingsRaw(json({a:3}),json({}),json({a:5})));
});

test("simultaneous equal ranks have a reproducible tie-break and remain movable",()=>{
 const p={a:5,b:5,c:5,foreign:10};
 assert.deepEqual(ids(order(lane,"recent",{c:999},p)),["a","b","c","d"]);
 const next=change(p,lane,"b","up",30);assert.deepEqual(ids(order(lane,"manual",{},next)),["b","a","c","d"]);
 assert.equal(next.foreign,10);assert.deepEqual(p,{a:5,b:5,c:5,foreign:10});
});
