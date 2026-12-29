import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const server=await createServer({root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,logLevel:'error',server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
after(()=>server.close());
const {reparentCard,ensureSummary,exportBoardText,addCard,editCard,cards,layout,readBoard,validParent,resolveLink}=await server.ssrLoadModule('/src/noteBoard.ts');
const {summaryText}=await server.ssrLoadModule('/src/noteSummary.ts');
const {projectToMarkdown:write,markdownToProject:parse,importMarkdownAsProject}=await server.ssrLoadModule('/src/projectUtils.ts');
const {buildSearchHits,validateSearchHit}=await server.ssrLoadModule('/src/searchNavigation.ts');
const {merge3}=await server.ssrLoadModule('/src/concurrentMerge.ts');
const p={id:"sample",title:"Sample",createdAt:"2026-01-01",archived:false,lines:[],logs:[],notes:"# A\n\n正文 ![](assets/img_a.png)"};
const n={id:"n1",x:5,y:-2,title:"Study",body:"公式 α\n- [x] Demo\n<!-- flownote:notes-start -->\n## 任务大纲\n![fig](assets/img_b.png)"};
const a=addCard(p,n);
test("opening a legacy note adds no persisted markup",()=>{
 const raw=write(p),r=parse(p.id,raw);
 assert.deepEqual(Object.keys(cards(r)),["main"]);assert.equal(write(r),raw);
 assert.deepEqual(cards({...p,notes:""}),{});
});
test("roundtrip and native import preserve original text, comments and assets",()=>{
 const md=write(a);
 for(const r of [parse(p.id,md),importMarkdownAsProject("copy.md",md)]){
  assert.equal(r.notes,p.notes);assert.deepEqual(r.board.n1,n);assert.equal(r.lines.length,0);
 }
 assert.equal(editCard(a,'main',{body:'new'}).board.n1.body,n.body);
 assert.equal(editCard(a,'n1',{body:'new'}).notes,p.notes);
});
test("corrupt payload cannot be rewritten by a card edit",()=>{
 const md=write(a).replace(/boardV1=\S+/,'boardV1=invalid!'),r=parse(p.id,md);
 assert.ok(r.boardRaw);assert.equal(editCard(r,'n1',{body:"fail"}),r);assert.ok(write(r).includes("boardV1=invalid!"));
});
test("tree is a derived view and rejects parent cycles",()=>{
 const b=addCard(a,{...n,id:'n2',parent:'n1'});assert.ok(!validParent(b.board,"n1","n2"));
 assert.equal(b,editCard(b,"n1",{parent:"n2"}));layout(Object.values(b.board));assert.deepEqual(b.board.n1,n);
});
test("summary includes journal, memos and active notes but never itself",()=>{
 const t=addCard({...a,lines:[{id:"x",html:"Step",type:"todo",memo:"MemoLine"}],logs:[{ts:"now",text:"progress"}]},{...n,id:"nSummary",body:"avoid self"});
 const summary=summaryText(t,[]);
 for(const s of ["Step","MemoLine","progress","Study","正文"])assert.ok(summary.includes(s),s);
 assert.ok(!summary.includes("avoid self"));assert.ok(!summaryText(editCard(t,"n1",{archived:true}),[]).includes("Study"));
});
test("distinct notes merge and competing text conflicts",()=>{
 const b=editCard(a,'main',{body:"Main"}),c=editCard(a,'n1',{body:"Extra"});
 assert.equal(merge3(a,b,c).board.n1.body,"Extra");
 assert.throws(()=>merge3(a,c,editCard(a,'n1',{body:"Other"})));
});
test("search disambiguates two cards with identical lines and hides archive",()=>{
 const b=addCard(a,{...n,id:"n2"}),hits=buildSearchHits({sample:b},{},{},"Demo");
 assert.equal(new Set(hits.map(h=>h.key)).size,2);assert.ok(validateSearchHit(hits[0],{sample:b},{},{}));
 assert.ok(!validateSearchHit(hits[0],{sample:editCard(b,hits[0].cardId,{archived:true})},{},{}));
});
test("linked todo uses identity, not matching text",()=>{
 const t={...p,lines:[{id:"line1",html:"A"}]},l={project:"sample",line:"line1"};
 assert.equal(resolveLink([t],l).row.html,"A");
 assert.equal(resolveLink([{...t,id:'b'},{...t,id:'c'}],l),undefined);
});

test("export includes all live cards once, skips archived and raw metadata",()=>{
 const b=ensureSummary(a);
 assert.equal(ensureSummary(b),b);
 const md=exportBoardText(editCard(b,'nSummary',{body:'Manual digest'}));
 assert.ok(md.includes('Manual digest')&&md.includes('assets/img_b.png')&&md.includes('assets/img_a.png'));
 assert.ok(!md.includes('boardV1='));
 assert.ok(!exportBoardText(editCard(b,'n1',{archived:true})).includes('img_b.png'));
});

test("defer automatic preview on highly fragmented manuscripts, not by character count",async()=>{
 const {preferSourceOnOpen}=await server.ssrLoadModule('/src/noteOutline.ts');
 assert.equal(preferSourceOnOpen("段落\n\n".repeat(9800)),true);
 assert.equal(preferSourceOnOpen(("字".repeat(100)+"\n\n").repeat(800)),false);
});

test("v2.10.1: desktop outlineJobId ignores Slurm --dependency and unit-suffixed numbers while keeping explicit receipts and bare compute IDs",async()=>{
 const {outlineJobId,excludedNumber}=await server.ssrLoadModule('/src/taskStatusUtils.ts');
 const parent={id:"p0",html:"QE 计算",type:"todo",indent:0};
 const dep={id:"c1",html:"#SBATCH --dependency=afterok:109851",type:"todo",indent:1};
 const dim={id:"c2",html:"BSE03 46656 维",type:"todo",indent:1};
 const iter={id:"c3",html:"QE 100000 次",type:"todo",indent:1};
 const mixed={id:"c4",html:"sbatch --dependency=afterok:109851 run.sh -> Submitted batch job 110500",type:"todo",indent:1};
 const bare={id:"c5",html:"110407",type:"todo",indent:1};
 const lines=[parent,dep,dim,iter,mixed,bare];
 assert.equal(outlineJobId(lines,dep),undefined);
 assert.equal(excludedNumber(dep.html,"109851"),true);
 assert.equal(outlineJobId(lines,dim),undefined);
 assert.equal(outlineJobId(lines,iter),undefined);
 assert.equal(outlineJobId(lines,mixed),"110500");
 assert.equal(outlineJobId(lines,bare),"110407");
});

test("v2.11.1: stableCardToneIndex stays constant regardless of other cards being deleted or added",async()=>{
 const {stableCardToneIndex}=await server.ssrLoadModule('/src/noteBoard.ts');
 const c1=stableCardToneIndex("n_alpha",5),c2=stableCardToneIndex("n_beta",5);
 assert.equal(stableCardToneIndex("n_alpha",5),c1);
 assert.equal(stableCardToneIndex("n_beta",5),c2);
 assert.ok(c1>=0&&c1<5&&c2>=0&&c2<5);
});

test("v2.11.1: archiveCard & deleteCard handle subtree promotion/removal, main clearing, summary delete, clearArchived, duplicate, and undo snapshot",async()=>{
 const {
   archiveCard,deleteCard,clearArchivedCards,duplicateCard,snapshotBoard,restoreBoardSnapshot,validateBoard,descendantIds
 }=await server.ssrLoadModule('/src/noteBoard.ts');

 let tree=addCard(a,{...n,id:"nChild",title:"Child",body:"child body",parent:"n1",x:20,y:40});
 tree=addCard(tree,{...n,id:"nGrand",title:"Grand",body:"grand body",parent:"nChild",x:40,y:80});
 assert.deepEqual(new Set(descendantIds(tree.board,"n1")),new Set(["nChild","nGrand"]));

 // Archive single parent promotes direct child to root instead of hiding it.
 const archSingle=archiveCard(tree,"n1",{includeChildren:false});
 assert.equal(archSingle.board.n1.archived,true);
 assert.equal(archSingle.board.nChild.parent,undefined);
 assert.equal(archSingle.board.nChild.archived,undefined);
 assert.doesNotThrow(()=>validateBoard(archSingle.board));

 // Archive subtree archives entire descendant branch.
 const archAll=archiveCard(tree,"n1",{includeChildren:true});
 assert.equal(archAll.board.n1.archived,true);
 assert.equal(archAll.board.nChild.archived,true);
 assert.equal(archAll.board.nGrand.archived,true);

 // Delete single parent reparents surviving child cleanly (no dangling parent).
 const delSingle=deleteCard(tree,"n1",{includeChildren:false});
 assert.equal(delSingle.board.n1,undefined);
 assert.equal(delSingle.board.nChild.parent,undefined);
 assert.equal(delSingle.board.nGrand.parent,"nChild");
 assert.doesNotThrow(()=>validateBoard(delSingle.board));

 // Delete subtree removes parent + all descendants.
 const delSub=deleteCard(tree,"n1",{includeChildren:true});
 assert.equal(delSub.board.n1,undefined);
 assert.equal(delSub.board.nChild,undefined);
 assert.equal(delSub.board.nGrand,undefined);

 // Archiving main preserves legacy notes; deleting main clears p.notes so it does not resurrect!
 const archMain=archiveCard(tree,"main");
 assert.equal(archMain.board.main.archived,true);
 assert.equal(archMain.notes,p.notes);
 const delMain=deleteCard(tree,"main");
 assert.equal(delMain.notes,"");
 assert.equal(cards(delMain).main,undefined);

 // Deleting summary note removes it cleanly and ensureSummary can rebuild it later.
 const withSum=ensureSummary(tree);
 const delSum=deleteCard(withSum,"nSummary");
 assert.equal(delSum.board.nSummary,undefined);
 assert.ok(ensureSummary(delSum).board.nSummary);

 // Clear archived cards reparents surviving active child whose parent was archived.
 const mixedArch={...tree,board:{...tree.board,n1:{...tree.board.n1,archived:true}}};
 const cleared=clearArchivedCards(mixedArch);
 assert.equal(cleared.board.n1,undefined);
 assert.equal(cleared.board.nChild.parent,undefined);
 assert.doesNotThrow(()=>validateBoard(cleared.board));

 // Duplicate card clones title/body/links without modifying source.
 const dup=duplicateCard(tree,"n1",{newId:"nDup1",x:99,y:120});
 assert.equal(dup.board.nDup1.title,"Study 副本");
 assert.equal(dup.board.nDup1.body,n.body);
 assert.equal(dup.board.n1.title,"Study");

 // Snapshot/restore gives exact 1-click undo.
 const snap=snapshotBoard(tree);
 const restored=restoreBoardSnapshot(delMain,snap);
 assert.equal(restored.notes,p.notes);
 assert.ok(restored.board.n1&&restored.board.nChild);
});

test("v2.11.1: NoteBoard UI guards (ContextMenu, note-level footer, no HTML5 draggable, ProjectView hides project delete during note edit)",async()=>{
 const fs=await import('node:fs');
 const nbSrc=fs.readFileSync(new URL('../src/components/NoteBoard.tsx',import.meta.url),'utf8');
 const pvSrc=fs.readFileSync(new URL('../src/components/ProjectView.tsx',import.meta.url),'utf8');
 const pneSrc=fs.readFileSync(new URL('../src/components/ProjectNotesEditor.tsx',import.meta.url),'utf8');
 assert.match(nbSrc,/ContextMenu/);
 assert.match(nbSrc,/data-nb-note-footer="true"/);
 assert.match(nbSrc,/删除此笔记/);
 assert.match(nbSrc,/清空归档/);
 assert.match(nbSrc,/彻底删除/);
 assert.match(nbSrc,/stableCardToneIndex/);
 assert.doesNotMatch(nbSrc,/draggable=/);
 assert.match(pvSrc,/!editingBoardCardId && \(activeStage === "tasks" \|\| activeStage === "split"\)/);
 assert.match(pvSrc,/exportTitle=\{cardMeta\.exportTitle\}/);
 assert.match(pneSrc,/exportTitle \|\|/);
});



test("reparent only stable relation, preserves subtree, body, layout, attachments and references after disk roundtrip",()=>{
 const b=addCard(addCard(a,{...n,id:"n2",parent:"n1",links:[{project:p.id,line:"L"}]}),{...n,id:"n3"});
 const c=reparentCard(b,b.id,"n1",undefined,"n3","now");
 assert.equal(c.board.n1.parent,"n3");assert.equal(c.board.n2,b.board.n2);
 assert.deepEqual({...c.board.n1,parent:undefined},{...b.board.n1,parent:undefined});
 const re=parse(b.id,write(c));assert.equal(re.board.n2.parent,"n1");assert.deepEqual(re.board.n2.links,b.board.n2.links);
 const d=reparentCard(c,b.id,"n1","n3",undefined);assert.equal(d.board.n1.parent,undefined);
 for(const [pid,target,old,parent] of [[b.id,"n1",undefined,"n1"],[b.id,"n1",undefined,"n2"],["other","n1",undefined,"n3"],[b.id,"n1","stale","n3"],[b.id,"n1",undefined,"missing"]]) assert.equal(reparentCard(b,pid,target,old,parent),b);
 const archived=editCard(b,"n3",{archived:true});assert.equal(reparentCard(archived,b.id,"n1",undefined,"n3"),archived);
});
