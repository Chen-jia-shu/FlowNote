import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const server=await createServer({
  root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,logLevel:'error',
  server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}
});
after(()=>server.close());
const {buildOutline,outlineRows,sectionAt}=await server.ssrLoadModule('/src/noteOutline.ts');
const sample=['# A','## Same','alpha','### Nested','## Same','beta','# B'].join('\r\n');
test('outline tracks exact heading lines, ancestry and inclusive boundaries',()=>{
 const {entries:e}=buildOutline(sample);
 assert.deepEqual(e.map(n=>[n.line,n.end,n.parents]),[[0,5,[]],[1,3,[0]],[3,3,[0,1]],[4,5,[0]],[6,6,[]]]);
 assert.deepEqual([e[1].order,e[3].order,e[3].total,e[3].hint],[1,2,2,'beta']);
});
test('fenced scripts and math never become headings',()=>{
 const {entries}=buildOutline(['# First','~~~bash','# hidden','~~~','$$','# hidden','$$','## Visible'].join('\n'));
 assert.deepEqual(entries.map(n=>n.title),['First','Visible']);
});
test('short paragraphs and empty notes need no inserted headings',()=>{
 assert.deepEqual(buildOutline('').entries,[]);
 const note=buildOutline('one\n\ntwo\n\nthree');
 assert.equal(note.headings,false);
 assert.deepEqual(note.entries.map(n=>n.line),[0,2,4]);
});
test('depth follows real hierarchy even when H1 is absent',()=>{
 const {entries}=buildOutline('## A\n#### B\n## C');
 assert.deepEqual([...outlineRows(entries,1,new Set(),'').visible],[0,2]);
});
test('search expands matching paths only, folding keeps original identities',()=>{
 const e=buildOutline(sample).entries;
 assert.deepEqual([...outlineRows(e,6,new Set([1]),'').visible],[0,1,3,4]);
 const result=outlineRows(e,1,new Set([0]),'same');
 assert.equal(result.hits,2);
 assert.deepEqual([...result.visible],[0,1,3]);
});
test('heading edits update offsets without matching by title',()=>{
 assert.equal(buildOutline('prefix\n\n'+sample).entries[3].line,6);
 assert.equal(buildOutline(sample.replace('## Same','## New')).entries[3].total,1);
});
test('scroll location handles intro, large documents and last entry',()=>{
 assert.equal(sectionAt(0,()=>true),-1);
 assert.equal(sectionAt(10,()=>false),-1);
 let calls=0;
 assert.equal(sectionAt(5000,i=>{calls++;return i<=3894}),3894);
 assert.ok(calls<15);
 assert.equal(sectionAt(3,()=>true),2);
});
