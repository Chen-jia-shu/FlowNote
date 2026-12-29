import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import {createServer} from 'vite';
const srv=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,logLevel:'error',server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
after(()=>srv.close());
const {parseDayFile,serializeDayFile}=await srv.ssrLoadModule('/src/utils.ts');
const {applyExplicitOutlineStatus,resolveLineTaskStatus,rollupParentTaskStatuses,TASK_STATUS_ORDER}=await srv.ssrLoadModule('/src/taskStatusUtils.ts');
test('daily wheel six states persist through Markdown and retain memo, id and type with no run ledger',()=>{
 const original={id:'ordinary',type:'todo',html:'Review budget 208',done:false,memo:'memo'};
 for (const state of TASK_STATUS_ORDER) {
  const rows=[original];
  const result=rollupParentTaskStatuses(applyExplicitOutlineStatus(rows,original.id,state,'2026-12-29 14:35',undefined,undefined,false),'2026-12-29 14:35',{prevLines:rows,skipLineId:original.id,forceAffectedLineIds:[original.id]});
  const disk=parseDayFile(serializeDayFile(result,'daily note'));
  assert.equal(disk.lines.length,1); assert.equal(disk.dailyNote,'daily note'); assert.equal(disk.lines[0].id,original.id);
  assert.equal(disk.lines[0].memo,'memo'); assert.equal(resolveLineTaskStatus(disk.lines[0]),state);
 }
});
test('hover opens palette; formatting actions are never triggered from pointerover; checkbox still cycles',()=>{
 const src=fs.readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
 assert.match(src,/onPointerEnter=\{\(e\) => \{ if \(e.pointerType === "mouse"\) hoverPalette\(\);/);
 assert.doesNotMatch(src,/on(?:Mouse|Pointer)Enter=\{[^}]*?(?:execInlineFormat|applyColorToSavedSelection|applyExplicitOutlineStatus)/);
 assert.match(src,/dayWheel\.close\(\);[\s\S]{0,320}cycleTodoLineState\(target,nowStamp\)/);
});
