// From the repository root: node --test apps/desktop/tests/topic-categories.test.mjs
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
const source = await createServer({
  root: fileURLToPath(new URL("../", import.meta.url)), configFile: false, logLevel: "error",
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true }
});
after(() => source.close());
const { getTopicActivity } = await source.ssrLoadModule("/src/topicActivity.ts");
const {
  resolveEffectiveTopicQueues: resolve, toPersistedLayout: persist, getManualAssignments,
  getQueueDisplayName, moveCategoryTask: move, pinNewCategoryTask, requestedWidths, MIN_LANE_WIDTH,
  COMFORT_LANE_WIDTH, MAX_LANE_WIDTH, LANE_GAP
} = await source.ssrLoadModule("/src/topicQueueUtils.ts");
const { projectToMarkdown, markdownToProject } = await source.ssrLoadModule("/src/projectUtils.ts");
const { matchesDayStamp, extractTimeHHMM } = await source.ssrLoadModule("/src/projectFootprints.ts");
const today = "2026-12-08", green = "#36856a", [hot, recent, quiet] = ["activity_sustained","activity_recent","activity_quiet"];
const make = (id, changes = {}) => ({ id, title: id, topicId: "study", lines: [], logs: [], createdAt: "2026-10-01 08:00", archived: false, ...changes });
const logs = (...dates) => dates.map((ts,i) => ({ id:"l"+i, ts, text:"推进" }));
const rate = (task, fp, date = today) => getTopicActivity([task], fp, date).get(task.id);
const group = (tasks, layout, date=today, fp) => resolve(tasks, layout, green, getTopicActivity(tasks, fp, date));
const bucket = (qs,id) => qs.find(q => q.id === id).tasks.map(t => t.id);
const row = changes => ({ id: "one", type: "todo", html: "操作", done: false, ...changes });
const entry = (items, notes) => ({ projectId:"a", projectTitle:"a", items, ...(notes ? {noteUpdate:{ts:notes}}:{}) });

test("rolling 7/28 local calendar boundaries, distinct dates and sustained span", () => {
  assert.equal(rate(make("a",{ logs:logs("2026-12-02") })).rule,"recent");
  assert.equal(rate(make("a",{ logs:logs("2026-12-01") })).rule,"quiet");
  assert.equal(rate(make("a",{ logs:logs(today, today+" 15:00","2026-12-07","2026-12-06") })).rule,"recent");
  assert.equal(rate(make("a",{ logs:logs(today,"2026-12-06","2026-12-01") })).rule,"sustained");
  assert.equal(rate(make("a",{ logs:logs(today,"2026-12-06","2026-11-11") })).rule,"sustained");
  assert.equal(rate(make("a",{ logs:logs(today,"2026-12-06","2026-11-10") })).rule,"recent");
  assert.equal(rate(make("a",{ logs:logs("2026-12-01","2026-11-29","2026-11-20") })).rule,"quiet");
});
test("metadata, initial todo scaffold, blank records, future/invalid dates and net-zero footprint shells are not progress", () => {
  const task = make("a",{ createdAt:today,updatedAt:today,lines:[row({ createdAt:today, updatedAt:today })],
    logs:[...logs("2026-12-32","2026-12-09"),{ts:today,text:"  "}] });
  const fp = { [today]:{a:entry({x:{ baselineState:"absent",state:"todo" }})},"2026-12-07":{a:entry({})} };
  assert.deepEqual(rate(task,fp),{rule:"quiet",count28:0,lastDay:null});
});
test("live status, later-added steps, free/timeline memos and persisted notes/footprints are merged by date", () => {
  const lines = [row({doing:true,createdAt:"2026-11-29",doingAt:"2026-12-08",memo:"更正",memoUpdatedAt:"2026-12-07",
    memoLogs:[{text:"数据核验",ts:"2026-12-06"}]})];
  const fp = {"2026-12-08":{a:entry({x:{baselineState:"todo",state:"done"}})},
    "2026-12-02":{a:entry({},"2026-12-02 14:00")},"2026-11-30":{ignored:entry({},"2026-11-30 09:00")}};
  assert.deepEqual(rate(make("a",{lines}),fp),{rule:"sustained",count28:5,lastDay:today});
  assert.equal(rate(make("a",{lines:[row({done:true,updatedAt:today})]})).rule,"recent"); // legacy state-time fallback
  assert.equal(rate(make("a",{updatedAt:today})).rule,"quiet"); // a topic assignment also changes this stamp
});
test("legacy native MM.DD logs resolve across New Year without an annual false reactivation", () => {
  const t=make("a",{createdAt:"2026-12-01",updatedAt:"2027-01-03 18:00",
    logs:logs("01.03 18:00","12.30 14:20","12.22 09:00")});
  assert.deepEqual(rate(t,undefined,"2027-01-03"),{rule:"sustained",count28:3,lastDay:"2027-01-03"});
  assert.equal(rate(t,undefined,"2028-01-03").lastDay,"2027-01-03");
  assert.equal(rate(t,undefined,"2028-01-03").rule,"quiet");
  assert.equal(rate(make("a",{createdAt:"2023-01-01",updatedAt:today,logs:logs("12.08 16:00")})).rule,"quiet");
  assert.equal(rate(make("a",{createdAt:"2023-01-01",updatedAt:today,logs:logs("12.08 16:00","2026-12-04 15:00")})).rule,"recent");
});
test("full-year progress log survives real Markdown disk roundtrip and footprint display", () => {
  const a=make("a",{logs:logs("2026-12-08 15:26","12.06 09:15")});
  const b=markdownToProject("a",projectToMarkdown(a));
  assert.deepEqual(b.logs.map(l=>l.ts), a.logs.map(l=>l.ts));
  assert.equal(matchesDayStamp(b.logs[0].ts,today),true);
  assert.equal(extractTimeHHMM(b.logs[0].ts),"15:26");
  assert.equal(matchesDayStamp(b.logs[0].ts,"2027-12-08"),false);
});
test("three default groups, no write-on-read; unrelated layout edits do not freeze recommendations", () => {
  const tasks=[make("a",{ logs:logs(today) }),make("b")];
  const qs=group(tasks);
  assert.deepEqual(qs.map(q=>getQueueDisplayName(q).name),["最活跃任务","一般活跃任务","待启动"]);
  assert.deepEqual(bucket(qs,recent),["a"]); assert.deepEqual(bucket(qs,quiet),["b"]);
  const saved={...persist(qs,undefined), laneHeight:330, cardColors:{b:"#C95571"}};
  assert.deepEqual(saved.manualAssignments,{});
  assert.deepEqual(bucket(group(tasks,saved,"2026-12-16"),quiet),["b","a"]);
});
test("existing custom count, names, colors, assigned order and dormant/archived assignments survive", () => {
  const old={laneHeight:205,horizontalMode:"scroll",cardColors:{b:"#abcded"},queues:[
    {id:"myA",name:"计算",color:"#131325",taskIds:["b","ghost","a"]},
    {id:"myB",name:"写作",color:"#5e63bd",taskIds:["c"]}]};
  const tasks=["a","b","c","new"].map(id=>make(id,{logs:logs(today)}));
  const snapshot=structuredClone(old), qs=group(tasks,old), saved=persist(qs,old);
  assert.deepEqual(old,snapshot);
  assert.deepEqual(qs.map(q=>getQueueDisplayName(q).name),["计算","写作"]);
  assert.deepEqual(bucket(qs,"myA"),["b","a","new"]); assert.deepEqual(bucket(qs,"myB"),["c"]);
  assert.deepEqual(getManualAssignments(saved),{b:"myA",ghost:"myA",a:"myA",c:"myB"});
  assert.deepEqual(saved.cardColors,old.cardColors); assert.equal(saved.laneHeight,205);
  assert.equal(saved.queues[0].color,"#131325"); assert.deepEqual(bucket(group([...tasks,make("ghost")],saved),"myA"),["b","a","new","ghost"]);
});
test("manual move pins only the selected task, does not change project membership, and survives reload/filter", () => {
  const tasks=["a","b","c"].map(id=>make(id,{logs:logs(today)})), orig=structuredClone(tasks);
  const moved=move(group(tasks),undefined,"a",hot,null);
  assert.deepEqual(getManualAssignments(moved),{a:hot});
  assert.deepEqual(bucket(group(tasks,JSON.parse(JSON.stringify(moved)),"2026-12-16"),hot),["a"]);
  assert.deepEqual(bucket(group(tasks,moved,"2026-12-16"),quiet),["b","c"]);
  assert.deepEqual(tasks, orig);
  const qs=group(tasks,moved), reordered=move(qs,moved,"c",recent,"b");
  assert.deepEqual(bucket(group(tasks,reordered),recent),["c","b"]);
  assert.deepEqual(getManualAssignments(reordered),{a:hot});
  assert.equal(move(qs,moved,"b","not-a-lane",null),null);
  const unpinned={...reordered,manualAssignments:{}};
  assert.deepEqual(bucket(group(tasks,unpinned),hot),[]);
});
test("creating explicitly inside a category succeeds even before its layout was saved",()=>{
  const saved=pinNewCategoryTask([],undefined,green,"pNew",hot);
  assert.deepEqual(saved.manualAssignments,{pNew:hot});
  assert.deepEqual(bucket(group([make("pNew")],saved),hot),["pNew"]);
  assert.equal(pinNewCategoryTask([],undefined,green,"pNew","missing"),undefined);
});
test("deleting or renaming a default never reinstates it or changes the surviving custom count; disabled auto rules fall back visibly",()=>{
  const qa=group([make("a")]).filter(q=>q.id!==quiet).map(q=>q.id===hot?{...q,name:"主线"}:q);
  const saved=persist(qa);
  const next=group([make("a")],saved);
  assert.deepEqual(next.map(q=>getQueueDisplayName(q).name),["主线","一般活跃任务"]);
  assert.deepEqual(bucket(next,hot),["a"]);
  assert.equal(next[0].activityRule,"sustained");
});
test("fit, scroll and custom widths: never crush a card; narrowing/expanding responds without remount or data changes",()=>{
  const qs=group([]), three=qs.length;
  assert.deepEqual(requestedWidths(qs,900,"fit"),[292,292,292]);
  assert.deepEqual(requestedWidths(qs,400,"fit"),Array(three).fill(MIN_LANE_WIDTH));
  assert.deepEqual(requestedWidths(qs,900,"scroll"),Array(three).fill(COMFORT_LANE_WIDTH));
  const custom=qs.map((q,i)=>i? q:{...q,width:MAX_LANE_WIDTH+500});
  assert.equal(requestedWidths(custom,650,"fit")[0],MAX_LANE_WIDTH);
  assert.ok(requestedWidths(custom,650,"fit").reduce((a,b)=>a+b)+2*LANE_GAP>650);
  assert.ok(requestedWidths(custom,1100,"fit").reduce((a,b)=>a+b)+2*LANE_GAP<=1100);
});
test("dual-endpoint UI scale and note font size interpolate smoothly without seesaw jumps", async () => {
  const { computeWindowWidthProgress, computeEffectiveUiScale, computeEffectiveNoteFontSize } =
    await source.ssrLoadModule("/src/themes.ts");
  assert.equal(computeWindowWidthProgress(420), 0);
  assert.equal(computeWindowWidthProgress(600), 0);
  assert.equal(computeWindowWidthProgress(940), 0.5);
  assert.equal(computeWindowWidthProgress(1280), 1);
  assert.equal(computeWindowWidthProgress(1920), 1);

  assert.equal(computeEffectiveUiScale(100, 110, true, 480), 1);
  assert.equal(computeEffectiveUiScale(100, 110, true, 940), 1.05);
  assert.equal(computeEffectiveUiScale(100, 110, true, 1920), 1.1);
  assert.equal(computeEffectiveUiScale(118, 125, false, 1920), 1.18);

  assert.equal(computeEffectiveNoteFontSize(14, 18, true, 480), 14);
  assert.equal(computeEffectiveNoteFontSize(14, 18, true, 940), 16);
  assert.equal(computeEffectiveNoteFontSize(14, 18, true, 1920), 18);
  assert.equal(computeEffectiveNoteFontSize(16, 20, false, 1920), 16);
});
test("fitScaledWidths preserves custom column ratios while filling fullscreen without right dead space", async () => {
  const { fitScaledWidths } = await source.ssrLoadModule("/src/topicQueueUtils.ts");
  const qs = [
    { id: "a", name: "A", color: "#111", width: 200, taskIds: [] },
    { id: "b", name: "B", color: "#222", width: 400, taskIds: [] }
  ];
  const full = fitScaledWidths(qs, 1212, "fit"); // room = 1200 -> 1:2 ratio => 400 + 800
  assert.deepEqual(full, [400, 800]);
  assert.deepEqual(fitScaledWidths(qs, 1212, "scroll"), [200, 400]);
});
test("demo workspace populates all three activity tiers cleanly", async () => {
  const { buildDemoWorkspace, DEMO_TOPIC_ID, DEMO_TASK_A_ID, DEMO_TASK_B_ID, DEMO_TASK_C_ID } =
    await source.ssrLoadModule("/src/demoWorkspace.ts");
  const demo = buildDemoWorkspace(today);
  const children = Object.values(demo.projects).filter((p) => p.topicId === DEMO_TOPIC_ID);
  const qs = group(children, undefined, today, { [today]: demo.dayFootprints });
  assert.deepEqual(bucket(qs, hot), [DEMO_TASK_A_ID]);
  assert.deepEqual(bucket(qs, recent), [DEMO_TASK_B_ID]);
  assert.deepEqual(bucket(qs, quiet), [DEMO_TASK_C_ID]);
});
test("portable data roundtrip preserves item memos, timeline memoLogs, and relative assets/ image paths", () => {
  const original = make("portable_roundtrip", {
    title: "便携迁移与恢复验证",
    topicId: "study",
    notes: "主笔记插图：\n![架构草图](assets/img_20261209_arch.png)\n",
    logs: logs("2026-12-08 18:30"),
    lines: [
      row({
        id: "ln_memo_asset",
        html: "完成首轮压测与截图归档",
        done: true,
        createdAt: "2026-12-07 09:00",
        doneAt: "2026-12-08 18:20",
        memo: "关键参数：batch=32\n![对比图](assets/img_20261208_bench.png)",
        memoCreatedAt: "2026-12-08 10:00",
        memoUpdatedAt: "2026-12-08 18:15",
        memoLogs: [
          { id: "ml1", ts: "2026-12-08 11:20", text: "首次运行耗时 14.2s" },
          { id: "ml2", ts: "2026-12-08 18:15", text: "开启缓存后降至 3.8s，见 assets/img_20261208_bench.png" }
        ]
      })
    ]
  });
  const md = projectToMarkdown(original);
  assert.ok(md.includes("assets/img_20261209_arch.png"), "Notes relative image path must persist in Markdown");
  assert.ok(md.includes("assets/img_20261208_bench.png"), "Item memo relative image path must persist in Markdown");
  const restored = markdownToProject("portable_roundtrip", md);
  assert.equal(restored.title, original.title);
  assert.equal(restored.topicId, original.topicId);
  assert.ok((restored.notes || "").includes("![架构草图](assets/img_20261209_arch.png)"));
  assert.equal(restored.lines.length, 1);
  assert.equal(restored.lines[0].id, "ln_memo_asset");
  assert.equal(restored.lines[0].done, true);
  assert.equal(restored.lines[0].memo, original.lines[0].memo);
  assert.equal(restored.lines[0].memoLogs?.length, 2);
  assert.equal(restored.lines[0].memoLogs?.[0].ts, "2026-12-08 11:20");
  assert.equal(restored.lines[0].memoLogs?.[1].text, original.lines[0].memoLogs[1].text);
});
test("trash delete & restore preserves topic noteUpdate and item footprints without overwriting another topic", async () => {
  const {
    buildDayProjectFootprintGroups,
    extractProjectFootprintSlice,
    removeProjectFromFootprints,
    mergeProjectFootprintSlice
  } = await source.ssrLoadModule("/src/projectFootprints.ts");

  const topicA = make("topic_a", {
    title: "新建课题A",
    kind: "topic",
    notes: "![截图](assets/img_a.png)\n补充课题说明",
    logs: logs("2026-12-09 10:15")
  });
  const topicB = make("topic_b", {
    title: "另一个课题B",
    kind: "topic",
    notes: "课题B原有笔记",
    logs: logs("2026-12-09 11:00")
  });

  const initialFp = {
    "2026-12-09": {
      topic_a: {
        projectId: "topic_a",
        projectTitle: "新建课题A",
        items: {},
        noteUpdate: { ts: "2026-12-09 10:18", updatedAtMs: 1765246680000 }
      },
      topic_b: {
        projectId: "topic_b",
        projectTitle: "另一个课题B",
        items: {},
        noteUpdate: { ts: "2026-12-09 11:02", updatedAtMs: 1765249320000 }
      }
    },
    "2026-12-07": {
      topic_a: {
        projectId: "topic_a",
        projectTitle: "新建课题A",
        items: {
          ln1: {
            lineId: "ln1",
            baselineState: "todo",
            state: "done",
            label: "完成基线配置",
            ts: "2026-12-07 16:00",
            updatedAtMs: 1765094400000
          }
        }
      }
    }
  };

  // 1. Delete topicA: extract its slice and strip only topicA
  const savedSlice = extractProjectFootprintSlice(initialFp, "topic_a");
  assert.deepEqual(Object.keys(savedSlice).sort(), ["2026-12-07", "2026-12-09"]);
  const { next: afterDeleteFp, changed } = removeProjectFromFootprints(initialFp, "topic_a");
  assert.equal(changed, true);
  assert.equal(afterDeleteFp["2026-12-07"], undefined, "Empty date bucket is pruned");
  assert.equal(afterDeleteFp["2026-12-09"]?.topic_a, undefined);
  assert.ok(afterDeleteFp["2026-12-09"]?.topic_b, "Topic B footprints remain untouched after deleting Topic A");

  // 2. While topicA is in trash, topicB records a newer noteUpdate on 2026-12-09 and a new date 2026-12-10
  const afterConcurrentEdit = {
    ...afterDeleteFp,
    "2026-12-09": {
      ...afterDeleteFp["2026-12-09"],
      topic_b: {
        ...afterDeleteFp["2026-12-09"].topic_b,
        noteUpdate: { ts: "2026-12-09 14:30", updatedAtMs: 1765261800000 }
      }
    },
    "2026-12-10": {
      topic_b: {
        projectId: "topic_b",
        projectTitle: "另一个课题B",
        items: {},
        noteUpdate: { ts: "2026-12-10 09:00", updatedAtMs: 1765328400000 }
      }
    }
  };

  // 3. Restore topicA: merge saved slice back WITHOUT overwriting topicB
  const afterRestoreFp = mergeProjectFootprintSlice(afterConcurrentEdit, "topic_a", savedSlice);
  assert.equal(afterRestoreFp["2026-12-09"].topic_a.noteUpdate?.ts, "2026-12-09 10:18");
  assert.equal(afterRestoreFp["2026-12-07"].topic_a.items.ln1.state, "done");
  assert.equal(
    afterRestoreFp["2026-12-09"].topic_b.noteUpdate?.ts,
    "2026-12-09 14:30",
    "Topic B's newer concurrent footprint MUST NOT be overwritten when restoring Topic A"
  );
  assert.equal(afterRestoreFp["2026-12-10"].topic_b.noteUpdate?.ts, "2026-12-10 09:00");

  // 4. Time Flow group builder sees restored noteUpdate ("笔记更新1" + jump link) for BOTH topics
  const groupsDec9 = buildDayProjectFootprintGroups("2026-12-09", [topicA, topicB], afterRestoreFp["2026-12-09"]);
  const groupA = groupsDec9.find((g) => g.projectId === "topic_a");
  const groupB = groupsDec9.find((g) => g.projectId === "topic_b");
  assert.ok(groupA?.noteUpdate, "Restored Topic A must surface noteUpdate in Time Flow");
  assert.equal(groupA.noteUpdate.ts, "2026-12-09 10:18");
  assert.equal(groupA.logsToday.length, 1);
  assert.ok(groupB?.noteUpdate, "Topic B must continue surfacing its newer noteUpdate");
  assert.equal(groupB.noteUpdate.ts, "2026-12-09 14:30");
});


