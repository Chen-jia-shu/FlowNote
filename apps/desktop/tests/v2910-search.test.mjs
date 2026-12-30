import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {test,after} from "node:test";
import {createServer} from "vite";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url));
const server=await createServer({root,configFile:false,logLevel:"error",server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
after(()=>server.close());
const {buildSearchHits,resolveMarkdownAnchor,validateSearchHit,ancestorIds,previewSearchText,searchLocationParts}=await server.ssrLoadModule("/src/searchNavigation.ts");
const zoom=await server.ssrLoadModule("/src/readingZoom.ts");
const row=(id,html,indent=0,extra={})=>({id,html,indent,type:"todo",done:false,...extra});
const note="intro\nneedle same\nsection B\nneedle same\nending";
const projects={p:{id:"p",title:"Archived long task",archived:true,lines:[row("parent","First long section"),row("x","NEEDLE same",1),row("y","needle same",1,{memo:"Memo\nneedle detail",memoLogs:[{id:"lg",ts:"2026-12-01",text:"needle log"}]})],logs:[{id:"progress",ts:"2026-12-02",text:"needle progress"}],notes:note}};
const daily={"2026-11-01":[row("parent","Daily parent"),row("x","needle archived day",1,{memo:"needle quick memo"})]};
const dailyNotes={"2026-11-01":"# daily\nneedle daily note"};
test("search keeps exact project/day/row/log/markdown identity for repeated results and includes actual memo data",()=>{
 const hits=buildSearchHits(projects,daily,dailyNotes," NEEDLE ");
 assert.equal(hits.length,10);assert.equal(new Set(hits.map(h=>h.key)).size,hits.length);
 assert.deepEqual(hits.filter(h=>h.kind==="project-line").map(h=>h.lineId),["x","y"]);
 assert.deepEqual(hits.filter(h=>h.kind==="project-line").map(h=>searchLocationParts(h).hint),["第 2 项","第 3 项"]);
 assert.deepEqual(hits.filter(h=>h.kind==="project-note").map(h=>h.anchor.line),[1,3]);
 assert.equal(hits.find(h=>h.kind==="project-memo"&&h.logId)?.logId,"lg");
 assert.equal(hits.find(h=>h.kind==="project-log")?.logId,"progress");
 assert.equal(hits.find(h=>h.kind==="daily-line")?.ownerId,"2026-11-01");
 assert.ok(hits.every(h=>validateSearchHit(h,projects,daily,dailyNotes)));
});
test("same markdown line text resolves to chosen position; changed/ambiguous data is not guessed",()=>{
 const hit=buildSearchHits(projects,daily,dailyNotes,"needle").filter(h=>h.kind==="project-note")[1];
 assert.deepEqual(resolveMarkdownAnchor(note,hit.anchor),{line:3,from:0,to:6});
 assert.deepEqual(resolveMarkdownAnchor("new\n"+note,hit.anchor),{line:4,from:0,to:6});
 assert.equal(resolveMarkdownAnchor("needle same\nneedle same",hit.anchor),null);
 assert.equal(resolveMarkdownAnchor("nothing",hit.anchor),null);
 assert.equal(validateSearchHit(hit,{...projects,p:{...projects.p,notes:"nothing"}},daily,dailyNotes),false);
});
test("stable ID protects equal row labels after reorder/deletion; archive ancestor reveal is specific",()=>{
 const hit=buildSearchHits(projects,daily,dailyNotes,"needle").find(h=>h.kind==="project-line"&&h.lineId==="x");
 const p={...projects.p,lines:[projects.p.lines[0],projects.p.lines[2],projects.p.lines[1]]};
 assert.equal(validateSearchHit(hit,{p},daily,dailyNotes),true);
 assert.equal(validateSearchHit(hit,{p:{...p,lines:p.lines.filter(l=>l.id!=="x")}},daily,dailyNotes),false);
 assert.deepEqual(ancestorIds(daily["2026-11-01"],"x"),["parent"]);
 assert.equal(validateSearchHit(hit,{},daily,dailyNotes),false);
});
test("search snippet retains matching text beyond the first eighty characters; empty query yields no hits",()=>{
 const text="a".repeat(180)+"needle"+"b".repeat(150);
 assert.match(previewSearchText(text,"needle"),/needle/);
 assert.deepEqual(buildSearchHits(projects,daily,dailyNotes,"  "),[]);
 assert.equal(buildSearchHits(projects,daily,dailyNotes,"Archived long task")[0].kind,"project-title");
});


test("reading scales are bounded to 90-130 in 2% steps, default is 100",()=>{
 assert.equal(zoom.clampReadingScale(NaN),100);
 assert.equal(zoom.wheelReadingStep(100,-120),102);
 assert.equal(zoom.wheelReadingStep(100,120),98);
 assert.equal(zoom.wheelReadingStep(130,-120),130);
 assert.equal(zoom.wheelReadingStep(90,120),90);
 assert.equal(zoom.clampReadingScale(200),130);
 assert.deepEqual(zoom.READING_REGIONS,["nav","outline","note"]);
});

test("compact formatting footer wraps intact controls without clipping upward color palette",()=>{
 const css=readFileSync(new URL("../src/index.css",import.meta.url),"utf8");
 assert.match(css,/footer:has\(> div > \[data-inline-color-control\]\) \{height:auto;min-height:2.25rem/);
 assert.match(css,/footer:has\(> div > \[data-inline-color-control\]\) > div:first-child \{flex:1 1 auto;min-width:0;flex-wrap:wrap/);
 assert.match(css,/\.glass-popover\[data-inline-color-control\] \{left:\.35rem;right:auto;bottom:calc/);
 assert.doesNotMatch(css,/footer:has\(> div > \[data-inline-color-control\]\)[^{]*\{[^}]*overflow[^}]*}/);
});

test("wide/standard/narrow top bar responds to enlarged UI baseline; scoped jumps stop on user navigation",()=>{
 const app=readFileSync(new URL("../src/App.tsx",import.meta.url),"utf8");
 const nav=readFileSync(new URL("../src/searchNavigation.ts",import.meta.url),"utf8");
 assert.match(app,/windowWidth \/ Math.max\(1, effectiveUiScale\) >= 1040/);
 assert.match(nav,/if\(!visible\(current\)\)scroll\(current\)/);
 assert.match(nav,/addEventListener\("wheel",cancelSettle/);
 assert.match(nav,/addEventListener\("pointerdown",cancelSettle/);
 assert.match(nav,/settle\(performance.now\(\)\+1200\)/);
});
