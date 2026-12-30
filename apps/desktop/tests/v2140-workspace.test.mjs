import assert from "node:assert/strict";
import {after,test} from "node:test";
import {fileURLToPath} from "node:url";
import {createServer} from "vite";
import fs from "node:fs";
const server=await createServer({root:fileURLToPath(new URL("../",import.meta.url)),configFile:false,logLevel:"error",server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
after(()=>server.close());
const {resolveEffectiveNavChrome,resolveWorkspacePresentation}=await server.ssrLoadModule("/src/layoutHarmonyUtils.ts");
const {buildLatestProgress}=await server.ssrLoadModule("/src/latestProgress.ts");
const row=(id,depth,st,type="todo")=>({id,html:id,type,indent:depth,taskStatus:st,done:st==="succeeded"});
test("navigation defaults one tree, split only wide; user preference survives width changes",()=>{
 const small=resolveWorkspacePresentation(800,1,"split",false,true,214);
 assert.equal(small.hierarchy,"tree");assert.equal(small.overview,false);
 assert.equal(resolveWorkspacePresentation(1440,1,"split",true,true,214).hierarchy,"split");
 assert.equal(resolveWorkspacePresentation(1440,1.3,"split",true,true,214).hierarchy,"tree");
 assert.equal(resolveWorkspacePresentation(2048,1,"tree",true,true,248).overview,true);
 assert.equal(resolveWorkspacePresentation(2048,1,"tree",false,true,248).overview,false);
 assert.equal(resolveWorkspacePresentation(2048,1,"tree",true,false,248).overview,false);
 for(const w of [540,800]){const nav=resolveEffectiveNavChrome({windowWidth:w,navLayoutMode:"auto",headerTier:"standard",effectiveUiScale:1});assert.equal(nav.canDockSidebar,false);assert.equal(nav.showTopTabBar,false);}
 assert.equal(resolveWorkspacePresentation(2048,1,"tree",true,true,214).chromeHeight,56);
});
test("latest view retains source order and reveals deep pending even if parent explicitly done",()=>{
 const lines=[row("top",0,"succeeded"),row("complete",1,undefined,"numbered"),row("ok",2,"succeeded"),row("another",1,"succeeded"),row("deep",2,"succeeded"),row("deeper",3,"succeeded"),row("pending",4,"not_started"),row("cancel",1,"canceled")];
 const snap=JSON.stringify(lines), nodes=buildLatestProgress(lines,new Map());
 assert.equal(nodes[0].complete,false);assert.deepEqual(nodes[0].children.map(n=>n.line.id),["complete","another","cancel"]);
 assert.equal(nodes[0].children[0].complete,true);
 assert.equal(nodes[0].children[1].complete,false);
 assert.equal(nodes[0].children[1].children[0].children[0].children[0].line.id,"pending");
 assert.equal(nodes[0].children[2].complete,false);assert.equal(JSON.stringify(lines),snap);
});
test("task completion cannot hide a failed or unverified current numbered job; verified attempt may collapse",()=>{
 const lines=[row("heading",0,undefined,"numbered"),row("child",1,"succeeded")];
 const job={jobId:"11111",status:"failed",artifactStatus:"unknown",source:"mcp_receipt"};
 assert.equal(buildLatestProgress(lines,new Map([["child",job]]))[0].complete,false);
 assert.equal(buildLatestProgress(lines,new Map([["child",{...job,status:"succeeded",source:"ui_click"}]]))[0].complete,false);
 assert.equal(buildLatestProgress(lines,new Map([["child",{...job,status:"succeeded",artifactStatus:"complete"}]]))[0].complete,true);
 assert.equal(buildLatestProgress(lines,new Map([["child",{...job,status:"succeeded",artifactStatus:"missing"}]]))[0].complete,false);
});
test("settings explanations not embedded in persistent copy row and preview not wired to production mutation",()=>{
 const appearance=fs.readFileSync(new URL("../src/components/AppearancePopover.tsx",import.meta.url),"utf8");
 assert.ok(!appearance.includes("仅复制冒号后内容（如"));assert.ok(appearance.includes("data-row-copy-mode"));assert.ok(appearance.includes('title="无冒号时复制整行"'));
 const pv=fs.readFileSync(new URL("../src/components/ProjectView.tsx",import.meta.url),"utf8");
 assert.ok(pv.includes("data-latest-progress-exit"));assert.ok(pv.includes("latestScroll.current"));
});
