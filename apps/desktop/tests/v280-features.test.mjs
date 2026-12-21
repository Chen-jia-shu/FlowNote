// From the repository root: node --test apps/desktop/tests/v280-features.test.mjs
import assert from "node:assert/strict";
import { after, test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const server = await createServer({
  root: fileURLToPath(new URL("../", import.meta.url)),
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }
});
after(() => server.close());

const aiApi = await server.ssrLoadModule("/src/aiApiUtils.ts");
const mdBlocks = await server.ssrLoadModule("/src/markdownBlocks.ts");
const mdRender = await server.ssrLoadModule("/src/markdownRender.ts");
const footprints = await server.ssrLoadModule("/src/projectFootprints.ts");
const collapseMem = await server.ssrLoadModule("/src/projectCollapseMemory.ts");
const caretUtils = await server.ssrLoadModule("/src/caretUtils.ts");
const taskStatusUtils = await server.ssrLoadModule("/src/taskStatusUtils.ts");
const utils = await server.ssrLoadModule("/src/utils.ts");
const projectUtils = await server.ssrLoadModule("/src/projectUtils.ts");
const inspirationUtils = await server.ssrLoadModule("/src/inspirationUtils.ts");
const outlineDrag = await server.ssrLoadModule("/src/outlineDrag.ts");
const lineMemoUtils = await server.ssrLoadModule("/src/lineMemoUtils.ts");

test("Multi-API memory: switching providers remembers each API key and never leaks keys across providers", () => {
  let state = {
    aiApi: {
      provider: "zhipu",
      baseUrl: "https://open.bigmodel.cn/api/paas/v4",
      apiKey: "sk-zhipu-secret-111",
      model: "glm-4-flash"
    }
  };

  // Switch to DeepSeek (never configured before) -> apiKey MUST be empty (zero leak!)
  state = aiApi.switchAiProvider(state, "deepseek");
  assert.equal(state.aiApi.provider, "deepseek");
  assert.equal(state.aiApi.apiKey, "");
  assert.equal(state.aiApi.model, "deepseek-chat");
  // Zhipu key preserved in slot
  assert.equal(state.aiProviderConfigs.zhipu.apiKey, "sk-zhipu-secret-111");

  // Enter DeepSeek key
  state = aiApi.patchActiveAiConfig(state, { apiKey: "sk-deepseek-222", model: "deepseek-reasoner" });
  assert.equal(state.aiApi.apiKey, "sk-deepseek-222");

  // Switch back to Zhipu -> Zhipu key restored intact
  state = aiApi.switchAiProvider(state, "zhipu");
  assert.equal(state.aiApi.apiKey, "sk-zhipu-secret-111");
  assert.equal(state.aiApi.model, "glm-4-flash");

  // Switch back to DeepSeek -> DeepSeek key + custom model restored intact
  state = aiApi.switchAiProvider(state, "deepseek");
  assert.equal(state.aiApi.apiKey, "sk-deepseek-222");
  assert.equal(state.aiApi.model, "deepseek-reasoner");

  // Switch to Custom & create 2 named custom profiles
  state = aiApi.switchAiProvider(state, "custom");
  assert.equal(state.aiApi.apiKey, "");
  state = aiApi.patchActiveAiConfig(state, {
    customName: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "sk-or-333",
    model: "anthropic/claude-3.5-sonnet"
  });
  const firstCustomId = state.aiActiveCustomProfileId;
  state = aiApi.addCustomAiProfile(state, "Lab vLLM");
  assert.equal(state.aiApi.apiKey, "");
  const secondCustomId = state.aiActiveCustomProfileId;
  assert.notEqual(secondCustomId, firstCustomId);
  state = aiApi.patchActiveAiConfig(state, {
    baseUrl: "http://localhost:8000/v1",
    apiKey: "",
    model: "Qwen2.5-72B"
  });

  // Switch back to first custom profile -> restored cleanly
  state = aiApi.selectCustomAiProfile(state, firstCustomId);
  assert.equal(state.aiApi.apiKey, "sk-or-333");
  assert.equal(state.aiApi.model, "anthropic/claude-3.5-sonnet");

  // Ready profile list includes Zhipu, DeepSeek, OpenRouter, and localhost Lab vLLM
  const ready = aiApi.listReadyAiProfiles(state);
  assert.equal(ready.length, 4);
  assert.ok(ready.some((r) => r.provider === "zhipu"));
  assert.ok(ready.some((r) => r.provider === "deepseek"));
  assert.ok(ready.some((r) => r.label === "OpenRouter" && r.active));
  assert.ok(ready.some((r) => r.label === "Lab vLLM"));

  // Delete active custom profile -> safely falls back to remaining profile
  state = aiApi.deleteCustomAiProfile(state, firstCustomId);
  assert.equal(state.aiCustomProfiles.length, 1);
  assert.equal(state.aiActiveCustomProfileId, secondCustomId);
  assert.equal(state.aiApi.model, "Qwen2.5-72B");
});

test("Markdown block parser splits blocks with exact lossless line ranges and supports live edits", () => {
  const sample = [
    "# 标题一",
    "",
    "普通段落内容。",
    "",
    "- [ ] 未完成检查项",
    "- [x] 已完成检查项",
    "",
    "```python",
    "print('hello')",
    "```",
    "",
    "$$",
    "E = mc^2",
    "$$",
    "",
    "![光谱图|w=60%|center](assets/spec.png)",
    "",
    "[提交脚本.slurm](assets/files/submit.slurm)"
  ].join("\n");

  const blocks = mdBlocks.splitMarkdownIntoBlocks(sample);
  assert.ok(blocks.length >= 6);
  const kinds = blocks.map((b) => b.kind);
  assert.ok(kinds.includes("heading"));
  assert.ok(kinds.includes("paragraph"));
  assert.ok(kinds.includes("list"));
  assert.ok(kinds.includes("code"));
  assert.ok(kinds.includes("math"));
  assert.ok(kinds.includes("image"));

  // Lossless range replace
  const paraBlock = blocks.find((b) => b.kind === "paragraph");
  const updated = mdBlocks.replaceMarkdownLineRange(
    sample,
    paraBlock.startLine,
    paraBlock.endLine,
    "修改后的段落。"
  );
  assert.ok(updated.includes("修改后的段落。"));
  assert.ok(updated.includes("# 标题一"));
  assert.ok(updated.includes("print('hello')"));

  // Image token parsing & formatting + render check
  const imgBlock = blocks.find((b) => b.kind === "image");
  assert.ok(imgBlock?.imageMeta);
  assert.equal(imgBlock.imageMeta.href, "assets/spec.png");
  assert.equal(imgBlock.imageMeta.width, "60%");
  assert.equal(imgBlock.imageMeta.align, "center");

  const resizedLine = mdBlocks.formatImageMarkdown({
    alt: imgBlock.imageMeta.alt,
    href: imgBlock.imageMeta.href,
    width: "75%",
    align: "center"
  });
  assert.equal(resizedLine, "![光谱图|w=75%|center](assets/spec.png)");
  const imgUpdated = mdBlocks.replaceMarkdownLineRange(
    sample,
    imgBlock.startLine,
    imgBlock.endLine,
    resizedLine
  );

  const html = mdRender.renderResearchMarkdown(imgUpdated, "/tmp/demo");
  assert.ok(html.includes('data-md-href="assets/spec.png"'));
  assert.ok(html.includes("width:75%"));
  assert.ok(html.includes("fn-attach-card"));
  assert.ok(html.includes('data-attach-path="assets/files/submit.slurm"'));
  assert.ok(html.includes('data-attach-action="preview"'));
});

test("Desktop buildDayProjectFootprintGroups rejects bare chapter numbers (3.1, 4.4, **3.2**, 3.1.2) and accepts explicit dates", () => {
  const noteWithChapters = [
    "### 3.1 体系构建与参数",
    "内容 A",
    "### 4.4 误差分析",
    "内容 B",
    "**3.2** 中间结果",
    "### 3.1.2 子节",
    "### 2026-12-12 真实记录",
    "内容 C",
    "### 12.11 10:25 带时间记录",
    "内容 D",
    "### 12月10日 中文日期记录",
    "内容 E"
  ].join("\n");

  const proj = {
    id: "p_chapter_guard",
    title: "章节号防误判课题",
    kind: "task",
    archived: false,
    createdAt: "2026-01-01 09:00",
    updatedAt: "2026-12-12 18:00",
    lines: [],
    logs: [],
    notes: noteWithChapters
  };

  assert.equal(footprints.buildDayProjectFootprintGroups("2026-03-01", [proj], undefined).length, 0);
  assert.equal(footprints.buildDayProjectFootprintGroups("2026-04-04", [proj], undefined).length, 0);
  assert.equal(footprints.buildDayProjectFootprintGroups("2026-03-02", [proj], undefined).length, 0);

  const dec12 = footprints.buildDayProjectFootprintGroups("2026-12-12", [proj], undefined);
  assert.equal(dec12.length, 1);
  assert.equal(dec12[0].noteUpdate?.heading, "真实记录");

  const dec11 = footprints.buildDayProjectFootprintGroups("2026-12-11", [proj], undefined);
  assert.equal(dec11.length, 1);
  assert.equal(dec11[0].noteUpdate?.heading, "带时间记录");

  const dec10 = footprints.buildDayProjectFootprintGroups("2026-12-10", [proj], undefined);
  assert.equal(dec10.length, 1);
  assert.equal(dec10[0].noteUpdate?.heading, "中文日期记录");
});

test("Long-term task outline collapse memory: dual-key restore across restarts, ID regeneration, and empty unfold", () => {
  const lines = [
    { id: "ln_1", type: "numbered", done: false, html: "结构0: WSe2-MoSe2-WSe2 | Guo", indent: 0 },
    { id: "ln_2", type: "todo", done: true, html: "GW+BSE01: 99451", indent: 1 },
    { id: "ln_3", type: "numbered", done: false, html: "结构1: WSe2-MoS2-WSe2 | 华东B", indent: 0 },
    { id: "ln_4", type: "todo", done: false, html: "BSE03: 9344169", indent: 1 }
  ];

  // Fold first section only, keep second section open
  const persisted = collapseMem.serializeProjectCollapsedMap(lines, { ln_1: true, ln_3: false });
  assert.equal(persisted["id:ln_1"], true);
  assert.equal(persisted["txt:0:结构0: WSe2-MoSe2-WSe2 | Guo"], true);
  assert.equal(persisted["id:ln_3"], undefined);

  // 1. Reopen with same IDs (even if title text was edited later)
  const renamedLines = [
    { ...lines[0], html: "结构0: 已改名" },
    lines[1],
    lines[2],
    lines[3]
  ];
  const restoredById = collapseMem.resolveProjectCollapsedMap(renamedLines, persisted);
  assert.deepEqual(restoredById, { ln_1: true });

  // 2. Reopen after external Markdown edit regenerated all line IDs -> text fallback still restores!
  const regeneratedLines = lines.map((l, i) => ({ ...l, id: `fresh_${i}` }));
  const restoredByTxt = collapseMem.resolveProjectCollapsedMap(regeneratedLines, persisted);
  assert.deepEqual(restoredByTxt, { fresh_0: true });

  // 3. Authoritative settings empty entry overrides stale localStorage fallback
  const picked = collapseMem.pickPersistedProjectCollapseEntry(
    "proj_a",
    { proj_a: {} },
    { proj_a: persisted }
  );
  assert.deepEqual(picked, {});
  assert.deepEqual(
    collapseMem.pickPersistedProjectCollapseEntry("proj_a", {}, { proj_a: persisted }),
    persisted
  );
});

test("ArrowUp/ArrowDown caret column matching: preserves horizontal X and respects top/bottom wrapped rows", () => {
  const txt = { nodeType: 3 };
  // Simulate "3：108562" on single line (x: 100..180, each char 10px wide)
  const singleLine = Array.from({ length: 8 }, (_, i) => ({
    node: txt,
    startOffset: i,
    endOffset: i + 1,
    left: 100 + i * 10,
    right: 110 + i * 10,
    top: 40,
    bottom: 60
  }));

  // Moving up from "4：10|8563" (x=140) lands cleanly at offset 4 ("3：10|8562")
  assert.deepEqual(caretUtils.pickClosestBoundaryOnVisualLine(singleLine, 140, "bottom"), {
    node: txt,
    offset: 4
  });
  // Clamps cleanly to start (0) when targetX is far left
  assert.deepEqual(caretUtils.pickClosestBoundaryOnVisualLine(singleLine, 20, "top"), {
    node: txt,
    offset: 0
  });
  // Clamps cleanly to end (8) when targetX is past right edge
  assert.deepEqual(caretUtils.pickClosestBoundaryOnVisualLine(singleLine, 420, "bottom"), {
    node: txt,
    offset: 8
  });

  // Two wrapped visual lines: top row offsets 0..4 (top=40), bottom row offsets 4..8 (top=64)
  const wrapped = [
    ...Array.from({ length: 4 }, (_, i) => ({
      node: txt,
      startOffset: i,
      endOffset: i + 1,
      left: 100 + i * 10,
      right: 110 + i * 10,
      top: 40,
      bottom: 60
    })),
    ...Array.from({ length: 4 }, (_, i) => ({
      node: txt,
      startOffset: 4 + i,
      endOffset: 5 + i,
      left: 100 + i * 10,
      right: 110 + i * 10,
      top: 64,
      bottom: 84
    }))
  ];

  // ArrowUp enters the bottom visual row; ArrowDown enters the top visual row
  assert.deepEqual(caretUtils.pickClosestBoundaryOnVisualLine(wrapped, 120, "bottom"), {
    node: txt,
    offset: 6
  });
  assert.deepEqual(caretUtils.pickClosestBoundaryOnVisualLine(wrapped, 120, "top"), {
    node: txt,
    offset: 2
  });
});

test("v2.8.6 Module A: cross-day doing text progress (排队中 -> 运行中 -> 已完成) and cross-day revisions preserve every day's snapshot", () => {
  const mkProj = (html, opts = {}) => ({
    id: "p_108005",
    title: "Rebuild 计算",
    kind: "task",
    archived: false,
    createdAt: "2026-12-10 09:00",
    updatedAt: opts.updatedAt || "2026-12-14 10:00",
    lines: [
      {
        id: "l_108005",
        type: "todo",
        done: Boolean(opts.done),
        doing: Boolean(opts.doing),
        html,
        indent: 0,
        createdAt: "2026-12-14 09:30",
        doingAt: opts.doingAt,
        doneAt: opts.doneAt,
        updatedAt: opts.lineUpdatedAt || "2026-12-14 10:00"
      }
    ],
    logs: [],
    notes: ""
  });

  let fpMap = {};
  let ledger = { schemaVersion: 1, byLine: {} };

  // Day 1 (12-14): mark doing with "108005 排队中"
  const d1Before = mkProj("108005 排队中", { doing: false, done: false });
  const d1After = mkProj("108005 排队中", {
    doing: true,
    doingAt: "2026-12-14 10:05",
    lineUpdatedAt: "2026-12-14 10:05"
  });
  fpMap = footprints.recordProjectDiffFootprints(d1Before, d1After, fpMap, "2026-12-14", "2026-12-14 10:05");
  assert.equal(fpMap["2026-12-14"].p_108005.items.l_108005.state, "doing");
  assert.equal(fpMap["2026-12-14"].p_108005.items.l_108005.leafText, "108005 排队中");

  // Day 2 (12-15): stays `doing`, text edited from "排队中" -> "运行中" -> MUST record Dec 15 progress + Dec 14 revision!
  const d2After = mkProj("108005 运行中", {
    doing: true,
    doingAt: "2026-12-14 10:05",
    lineUpdatedAt: "2026-12-15 09:20"
  });
  fpMap = footprints.recordProjectDiffFootprints(d1After, d2After, fpMap, "2026-12-15", "2026-12-15 09:20");
  ledger = footprints.recordCrossDayLineRevisions(d1After, d2After, ledger, "2026-12-15");
  assert.equal(fpMap["2026-12-15"].p_108005.items.l_108005.state, "doing");
  assert.equal(fpMap["2026-12-15"].p_108005.items.l_108005.leafText, "108005 运行中");
  assert.equal(ledger.byLine["p_108005:l_108005"].revisions?.[0]?.date, "2026-12-14");
  assert.equal(ledger.byLine["p_108005:l_108005"].revisions?.[0]?.text, "108005 排队中");

  // Same-day revert on Day 2 back to "108005 排队中" cancels cleanly (net-zero)
  const reverted = footprints.recordProjectDiffFootprints(d2After, d1After, fpMap, "2026-12-15", "2026-12-15 09:25");
  assert.equal(reverted["2026-12-15"]?.p_108005?.items?.l_108005, undefined);

  // Day 3 (12-16): mark done with "108005 已完成"
  const d3After = mkProj("108005 已完成", {
    doing: false,
    done: true,
    doneAt: "2026-12-16 14:00",
    lineUpdatedAt: "2026-12-16 14:00"
  });
  fpMap = footprints.recordProjectDiffFootprints(d2After, d3After, fpMap, "2026-12-16", "2026-12-16 14:00");
  ledger = footprints.recordCrossDayLineRevisions(d2After, d3After, ledger, "2026-12-16");

  // Day 4 (12-17): title edited -> Days 1, 2, 3 historical snapshots remain intact!
  const d4After = mkProj("108005 最终验收归档", {
    doing: false,
    done: true,
    doneAt: "2026-12-16 14:00",
    lineUpdatedAt: "2026-12-17 11:00"
  });
  fpMap = footprints.recordProjectDiffFootprints(d3After, d4After, fpMap, "2026-12-17", "2026-12-17 11:00");

  const day14 = footprints.buildDayProjectFootprintGroups("2026-12-14", [d4After], fpMap["2026-12-14"]);
  const day15 = footprints.buildDayProjectFootprintGroups("2026-12-15", [d4After], fpMap["2026-12-15"]);
  const day16 = footprints.buildDayProjectFootprintGroups("2026-12-16", [d4After], fpMap["2026-12-16"]);
  assert.equal(day14[0].items[0].recordedState, "doing");
  assert.equal(day14[0].items[0].leafText, "108005 排队中");
  assert.equal(day15[0].items[0].recordedState, "doing");
  assert.equal(day15[0].items[0].leafText, "108005 运行中");
  assert.equal(day16[0].items[0].recordedState, "done");
  assert.equal(day16[0].items[0].leafText, "108005 已完成");
});

test("v2.8.6 Module B: noteUpdate heading picks newly added body/version instead of stale earlier heading", () => {
  const prevNotes = "# 2.8.4 问题记录\n- 小窗光标已修复\n";
  // User appends plain paragraph about 2.8.5 without '#' prefix
  const nextNotes1 = `${prevNotes}\n2.8.5 相邻待办行方向键移动异常`;
  const res1 = footprints.extractLatestNoteHeading(prevNotes, nextNotes1);
  assert.equal(res1.heading, "2.8.5 相邻待办行方向键移动异常");

  // User appends a plain Chinese line under old # 2.8.4 without version/date prefix
  const nextNotes2 = `${prevNotes}\n今天新增：拖入本地文件自动存附件`;
  const res2 = footprints.extractLatestNoteHeading(prevNotes, nextNotes2);
  assert.equal(res2.heading, "今天新增：拖入本地文件自动存附件");
  assert.ok(!res2.heading.includes("2.8.4"));

  // User adds a new heading # 2.8.6 today, then types a body bullet underneath -> keeps new heading + snippet
  const withNewHdr = `${prevNotes}\n# 2.8.6 更新要点`;
  const rHdr = footprints.extractLatestNoteHeading(prevNotes, withNewHdr);
  assert.equal(rHdr.heading, "2.8.6 更新要点");
  assert.equal(rHdr.fromNewHeading, true);

  const withBodyUnderNewHdr = `${withNewHdr}\n- 支持拖动本地文件直接生成附件`;
  const rBody = footprints.extractLatestNoteHeading(withNewHdr, withBodyUnderNewHdr, {
    ts: "2026-12-17 12:00",
    heading: rHdr.heading,
    fromNewHeading: rHdr.fromNewHeading
  });
  assert.equal(rBody.heading, "2.8.6 更新要点 · 支持拖动本地文件直接生成附件");
});

test("v2.8.7: unified 6-state status roundtrips losslessly in Markdown for both todo and pure-ordered lines", () => {
  const stamp = "2026-12-17 14:20";
  const baseTodo = (id, text) => ({ id, type: "todo", done: false, doing: false, html: text, indent: 0 });
  const baseNum = (id, text) => ({ id, type: "numbered", done: false, html: text, indent: 0, numberStyle: "chinese" });

  const lines = [
    taskStatusUtils.applyLineTaskStatus(baseTodo("t_ns", "未开始项"), "not_started", stamp),
    taskStatusUtils.applyLineTaskStatus(baseTodo("t_q", "排队项"), "queued", stamp),
    taskStatusUtils.applyLineTaskStatus(baseTodo("t_r", "进行中项"), "running", stamp),
    taskStatusUtils.applyLineTaskStatus(baseTodo("t_ok", "已完成项"), "succeeded", stamp),
    taskStatusUtils.applyLineTaskStatus(baseTodo("t_f", "阻塞项"), "failed", stamp),
    taskStatusUtils.applyLineTaskStatus(baseTodo("t_c", "取消项"), "canceled", stamp),
    taskStatusUtils.applyLineTaskStatus(baseNum("n_r", "纯有序进行中"), "running", stamp),
    taskStatusUtils.applyLineTaskStatus(baseNum("n_ok", "纯有序已完成"), "succeeded", stamp),
    taskStatusUtils.applyLineTaskStatus(baseNum("n_c", "纯有序已取消"), "canceled", stamp)
  ];

  const md = utils.linesToMarkdown(lines);
  assert.ok(md.includes("<!-- status:queued -->"));
  assert.ok(md.includes("<!-- status:failed -->"));
  assert.ok(md.includes("<!-- status:canceled -->"));
  assert.ok(md.includes("1. 纯有序进行中") && md.includes("<!-- status:running -->"));

  const reparsed = utils.markdownToLines(md);
  const byId = Object.fromEntries(reparsed.map((l) => [l.id, l]));
  assert.equal(taskStatusUtils.resolveLineTaskStatus(byId.t_ns), "not_started");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(byId.t_q), "queued");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(byId.t_r), "running");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(byId.t_ok), "succeeded");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(byId.t_f), "failed");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(byId.t_c), "canceled");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(byId.n_r), "running");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(byId.n_ok), "succeeded");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(byId.n_c), "canceled");
  assert.equal(byId.n_ok.type, "numbered");
});

test("v2.8.7: computeProjectStats excludes canceled from denominator and tracks multi-status & pure-ordered projects", () => {
  const stamp = "2026-12-17 14:30";
  const mkTodo = (id, status) =>
    taskStatusUtils.applyLineTaskStatus(
      { id, type: "todo", done: false, doing: false, html: `任务 ${id}`, indent: 0 },
      status,
      stamp
    );

  // 5 todos: 1 succeeded, 1 running, 1 queued, 1 failed, 1 canceled -> denom MUST be 4 (25%)
  const mixed = [
    mkTodo("a", "succeeded"),
    mkTodo("b", "running"),
    mkTodo("c", "queued"),
    mkTodo("d", "failed"),
    mkTodo("e", "canceled")
  ];
  const st = projectUtils.computeProjectStats(mixed);
  assert.equal(st.totalTodos, 4);
  assert.equal(st.doneCount, 1);
  assert.equal(st.runningCount, 1);
  assert.equal(st.queuedCount, 1);
  assert.equal(st.failedCount, 1);
  assert.equal(st.doingCount, 3);
  assert.equal(st.canceledCount, 1);
  assert.equal(st.percent, 25);

  // Pure-ordered project (zero todo lines): 3 numbered items (1 done, 1 not_started, 1 canceled) -> denom=2, 50%
  const pureOrdered = [
    taskStatusUtils.applyLineTaskStatus({ id: "o1", type: "numbered", done: false, html: "一、完成", indent: 0 }, "succeeded", stamp),
    { id: "o2", type: "numbered", done: false, html: "二、待启动", indent: 0 },
    taskStatusUtils.applyLineTaskStatus({ id: "o3", type: "numbered", done: false, html: "三、取消", indent: 0 }, "canceled", stamp)
  ];
  const po = projectUtils.computeProjectStats(pureOrdered);
  assert.equal(po.totalTodos, 2);
  assert.equal(po.doneCount, 1);
  assert.equal(po.canceledCount, 1);
  assert.equal(po.percent, 50);
});

test("v2.8.8: editing & deleting task status history records updates ledger and resolves latest sync status", () => {
  let ledger = {
    schemaVersion: 1,
    byLine: {
      "p1:l1": {
        projectId: "p1",
        lineId: "l1",
        currentAttemptId: "r2",
        attempts: [
          {
            attemptId: "r1",
            jobId: "9421276",
            startedAt: "2026-12-17 20:54",
            occurredDate: "2026-12-17",
            status: "failed",
            artifactStatus: "unknown",
            failureReason: "旧原因",
            recordedAt: "2026-12-17 20:54",
            recordedAtMs: 1000
          },
          {
            attemptId: "r2",
            jobId: "9421276",
            startedAt: "2026-12-18 09:39",
            occurredDate: "2026-12-18",
            status: "running",
            artifactStatus: "unknown",
            summary: "算了18天才算完GW",
            recordedAt: "2026-12-18 09:39",
            recordedAtMs: 2000
          }
        ]
      }
    }
  };

  // 1. Edit historical entry #1 (failed -> canceled, fix summary & date) -> isLatest=false
  const editOld = taskStatusUtils.updateTaskRunAttemptInLedger(
    ledger,
    "p1",
    "l1",
    "r1",
    { status: "canceled", jobId: "9421276", summary: "计算量太大暂时取消", startedAt: "2026-12-16 18:00" },
    "2026-12-18 10:00",
    3000
  );
  assert.equal(editOld.changed, true);
  assert.equal(editOld.isLatest, false);
  assert.equal(editOld.nextLatestStatus, "running");
  ledger = editOld.nextLedger;
  assert.equal(ledger.byLine["p1:l1"].attempts[0].status, "canceled");
  assert.equal(ledger.byLine["p1:l1"].attempts[0].summary, "计算量太大暂时取消");
  assert.equal(ledger.byLine["p1:l1"].attempts[0].failureReason, undefined);
  assert.equal(ledger.byLine["p1:l1"].attempts[0].occurredDate, "2026-12-16");

  // 2. Edit latest entry #2 (running -> succeeded) -> isLatest=true, artifactStatus becomes complete
  const editLatest = taskStatusUtils.updateTaskRunAttemptInLedger(
    ledger,
    "p1",
    "l1",
    "r2",
    { status: "succeeded", jobId: "9421276", summary: "GW 验收完成" },
    "2026-12-18 10:05",
    4000
  );
  assert.equal(editLatest.isLatest, true);
  assert.equal(editLatest.nextLatestStatus, "succeeded");
  ledger = editLatest.nextLedger;
  assert.equal(ledger.byLine["p1:l1"].attempts[1].artifactStatus, "complete");

  // 3. Delete latest entry #2 -> rolls back currentAttemptId & nextLatestStatus to #1 (canceled)
  const delLatest = taskStatusUtils.deleteTaskRunAttemptFromLedger(ledger, "p1", "l1", "r2");
  assert.equal(delLatest.changed, true);
  assert.equal(delLatest.wasLatest, true);
  assert.equal(delLatest.nextLatestStatus, "canceled");
  assert.equal(delLatest.remainingCount, 1);
  ledger = delLatest.nextLedger;
  assert.equal(ledger.byLine["p1:l1"].currentAttemptId, "r1");

  // 4. Delete final remaining entry #1 -> resets to not_started and cleans empty key
  const delLast = taskStatusUtils.deleteTaskRunAttemptFromLedger(ledger, "p1", "l1", "r1");
  assert.equal(delLast.wasLatest, true);
  assert.equal(delLast.nextLatestStatus, "not_started");
  assert.equal(delLast.remainingCount, 0);
  assert.equal(delLast.nextLedger.byLine["p1:l1"], undefined);
});

test("v2.9.0: Inspiration Pool digest tracks linked items until dismissed or target completed, and evaluates first_open/fixed_time triggers", () => {
  const now = new Date(2026, 11, 21, 9, 45, 0); // 2026-12-21 09:45
  const projectsById = {
    p_open: {
      id: "p_open",
      title: "进行中长任务",
      archived: false,
      createdAt: "2026-12-20",
      lines: [{ id: "l_open", type: "todo", done: false, html: "待办", indent: 0 }],
      logs: []
    },
    p_done: {
      id: "p_done",
      title: "已完成长任务",
      archived: false,
      createdAt: "2026-12-20",
      lines: [{ id: "l_done", type: "todo", done: true, taskStatus: "succeeded", html: "已完成", indent: 0 }],
      logs: []
    }
  };

  const items = [
    { id: "i1", content: "到期备忘", status: "snoozed", remindAt: "2026-12-21 09:00", createdAt: "2026-12-20 10:00", updatedAt: "2026-12-20 10:00" },
    { id: "i2", content: "未来备忘", status: "snoozed", remindAt: "2026-12-22 09:00", createdAt: "2026-12-20 10:00", updatedAt: "2026-12-20 10:00" },
    { id: "i3", content: "未确认灵感", status: "inbox", createdAt: "2026-12-20 11:00", updatedAt: "2026-12-20 11:00" },
    { id: "i4", content: "已归属未完成", status: "linked", targetProjectId: "p_open", targetLineId: "l_open", createdAt: "2026-12-20 12:00", updatedAt: "2026-12-20 12:00" },
    { id: "i5", content: "已归属且目标完成", status: "linked", targetProjectId: "p_done", targetLineId: "l_done", createdAt: "2026-12-20 12:00", updatedAt: "2026-12-20 12:00" },
    { id: "i6", content: "已归属且用户已知晓", status: "linked", targetProjectId: "p_open", targetLineId: "l_open", trackingDismissed: true, createdAt: "2026-12-20 12:00", updatedAt: "2026-12-20 12:00" }
  ];

  const digest = inspirationUtils.computeInspirationDigest(items, projectsById, now);
  assert.equal(digest.dueItems.length, 1);
  assert.equal(digest.dueItems[0].id, "i1");
  assert.equal(digest.inboxItems.length, 1);
  assert.equal(digest.inboxItems[0].id, "i3");
  assert.equal(digest.trackedLinkedItems.length, 1);
  assert.equal(digest.trackedLinkedItems[0].id, "i4");
  assert.equal(digest.totalActiveCount, 3);

  // Trigger evaluation: first_open fires once per day
  assert.equal(
    inspirationUtils.evaluateDailyInspirationTrigger({ inspirationReminderMode: "first_open" }, digest, now),
    "first_open"
  );
  assert.equal(
    inspirationUtils.evaluateDailyInspirationTrigger(
      { inspirationReminderMode: "first_open", inspirationLastDailyDigestDate: "2026-12-21" },
      digest,
      now
    ),
    null
  );

  // Fixed time 09:30 fires at 09:45, does not fire for 10:00
  assert.equal(
    inspirationUtils.evaluateDailyInspirationTrigger(
      { inspirationReminderMode: "fixed_time", inspirationReminderTime: "09:30" },
      digest,
      now
    ),
    "fixed_time"
  );
  assert.equal(
    inspirationUtils.evaluateDailyInspirationTrigger(
      { inspirationReminderMode: "fixed_time", inspirationReminderTime: "10:00" },
      digest,
      now
    ),
    null
  );
});

test("v2.9.1: LiveMarkdownPreview Notion-style Backspace merge, prefix strip, Delete merge, and Enter split", () => {
  // 1. Exact user scenario: Backspace at start of second paragraph merges cleanly onto end of previous block
  const md = "最新问题：\n\n随记弹开之后，滚动鼠标";
  const blocks = mdBlocks.splitMarkdownIntoBlocks(md);
  assert.equal(blocks.length, 2);
  const merged = mdBlocks.backspaceAtBlockStart(md, blocks, 1, blocks[1].raw);
  assert.equal(merged.changed, true);
  assert.equal(merged.markdown, "最新问题：随记弹开之后，滚动鼠标");
  assert.equal(merged.focusBlockIndex, 0);
  assert.equal(merged.caretOffset, "最新问题：".length);

  // 2. Backspace at start of heading strips "# " prefix first instead of merging prematurely
  const mdHead = "上一段\n\n## 二级标题";
  const headBlocks = mdBlocks.splitMarkdownIntoBlocks(mdHead);
  const stripped = mdBlocks.backspaceAtBlockStart(mdHead, headBlocks, 1, headBlocks[1].raw);
  assert.equal(stripped.changed, true);
  assert.equal(stripped.markdown, "上一段\n\n二级标题");
  assert.equal(stripped.focusBlockIndex, 1);
  assert.equal(stripped.caretOffset, 0);

  // 3. Backspace on empty block deletes it and focuses previous block end
  const mdEmpty = "第一段\n\n ";
  const emptyBlocks = mdBlocks.splitMarkdownIntoBlocks(mdEmpty);
  // Note: splitMarkdownIntoBlocks skips whitespace-only lines, so simulate a live cleared draft on block 1
  const mdTwo = "第一段\n\n待清空";
  const twoBlocks = mdBlocks.splitMarkdownIntoBlocks(mdTwo);
  const deletedEmpty = mdBlocks.backspaceAtBlockStart(mdTwo, twoBlocks, 1, "");
  assert.equal(deletedEmpty.changed, true);
  assert.equal(deletedEmpty.markdown, "第一段");
  assert.equal(deletedEmpty.focusBlockIndex, 0);
  assert.equal(deletedEmpty.caretOffset, "第一段".length);

  // 4. Backspace below an image block does NOT corrupt the image block
  const mdImg = "![result](assets/fig1.png)\n\n图注说明";
  const imgBlocks = mdBlocks.splitMarkdownIntoBlocks(mdImg);
  const safeImg = mdBlocks.backspaceAtBlockStart(mdImg, imgBlocks, 1, imgBlocks[1].raw);
  assert.equal(safeImg.markdown, mdImg);
  assert.equal(safeImg.focusBlockIndex, 0);

  // 5. Enter splits paragraph at caret into two blocks and places caret at 0 of lower block
  const splitRes = mdBlocks.splitBlockAtCaret(
    "前半句后半句",
    mdBlocks.splitMarkdownIntoBlocks("前半句后半句"),
    0,
    "前半句后半句",
    3
  );
  assert.equal(splitRes.changed, true);
  assert.equal(splitRes.markdown, "前半句\n\n后半句");
  assert.equal(splitRes.focusBlockIndex, 1);
  assert.equal(splitRes.caretOffset, 0);

  // 6. Delete at end of block merges next paragraph cleanly
  const delRes = mdBlocks.deleteAtBlockEnd(
    "第一段\n\n第二段",
    mdBlocks.splitMarkdownIntoBlocks("第一段\n\n第二段"),
    0,
    "第一段"
  );
  assert.equal(delRes.changed, true);
  assert.equal(delRes.markdown, "第一段第二段");
  assert.equal(delRes.focusBlockIndex, 0);
  assert.equal(delRes.caretOffset, "第一段".length);
});

test("v2.9.1: first-line indent CSS selectors match actual LiveMarkdownPreview DOM classes", () => {
  const desktopRoot = fileURLToPath(new URL("../", import.meta.url));
  const css = fs.readFileSync(path.join(desktopRoot, "src", "index.css"), "utf8");
  const previewTsx = fs.readFileSync(
    path.join(desktopRoot, "src", "components", "LiveMarkdownPreview.tsx"),
    "utf8"
  );
  assert.ok(previewTsx.includes("fn-first-line-indent"), "LiveMarkdownPreview must attach fn-first-line-indent");
  assert.ok(previewTsx.includes("fn-block-body"), "LiveMarkdownPreview must attach fn-block-body on rendered blocks");
  assert.ok(previewTsx.includes("fn-block-paragraph-ta"), "LiveMarkdownPreview must attach fn-block-paragraph-ta on editing paragraphs");
  assert.ok(
    css.includes(".fn-md-preview.fn-first-line-indent .fn-block-body > p"),
    "index.css must indent rendered preview paragraphs via .fn-block-body > p"
  );
  assert.ok(
    css.includes(".fn-md-preview.fn-first-line-indent textarea.fn-block-paragraph-ta"),
    "index.css must indent live-editing paragraph textareas"
  );
});

test("v2.9.1: row transfer slice supports optional subtree inclusion and copy (keepOriginal) vs move", () => {
  const lines = [
    { id: "p1", type: "numbered", done: false, html: "结构4：MoS2-WSe2", indent: 0 },
    { id: "c1", type: "todo", done: true, html: "子项A", indent: 1 },
    { id: "c2", type: "todo", done: false, html: "子项A-1", indent: 2 },
    { id: "p2", type: "numbered", done: false, html: "结构5：其他", indent: 0 }
  ];
  const subEnd = outlineDrag.getSubtreeEndIndex(lines, 0);
  assert.equal(subEnd, 3);

  // Include subtree + copy (keepOriginal = true): preserves relative indents and regenerates IDs
  const withSubCopy = outlineDrag.normalizeSelectionSlice(lines.slice(0, subEnd), true);
  assert.equal(withSubCopy.length, 3);
  assert.deepEqual(withSubCopy.map((l) => l.indent), [0, 1, 2]);
  assert.notEqual(withSubCopy[0].id, "p1");
  assert.notEqual(withSubCopy[1].id, "c1");

  // Exclude subtree + move (keepOriginal = false): transfers only the parent row and normalizes remaining children
  const parentOnlyMove = outlineDrag.normalizeSelectionSlice([lines[0]], false);
  assert.equal(parentOnlyMove.length, 1);
  assert.equal(parentOnlyMove[0].id, "p1");
  const remainingAfterMove = utils.normalizeLineIndents(lines.filter((l) => l.id !== "p1"));
  assert.equal(remainingAfterMove.length, 3);
  assert.equal(remainingAfterMove[0].id, "c1");
  assert.equal(remainingAfterMove[0].indent, 0);
  assert.equal(remainingAfterMove[1].indent, 1);
});

test("v2.9.1: memo popover Plan A opens existing memo in browsing mode and never auto-closes while editing input is focused", () => {
  const existingLine = { id: "m1", type: "todo", done: false, html: "任务", indent: 0, memo: "已有随记内容" };
  const emptyLine = { id: "m2", type: "todo", done: false, html: "任务", indent: 0 };

  // Existing popover opens in browsing mode (not auto-focused); empty popover auto-focuses immediately
  assert.equal(lineMemoUtils.shouldAutoFocusMemoOnOpen("popover", existingLine), false);
  assert.equal(lineMemoUtils.shouldAutoFocusMemoOnOpen("popover", emptyLine), true);
  assert.equal(lineMemoUtils.shouldAutoFocusMemoOnOpen("inline", existingLine), true);

  // Browsing mode allows auto-close on mouse leave
  assert.equal(
    lineMemoUtils.shouldAllowMemoPopoverAutoClose({
      variant: "popover",
      autoCloseOnLeave: true,
      draggingPopover: false,
      isClosing: false,
      isEditingFocused: false,
      isComposing: false
    }),
    true
  );

  // Editing focused NEVER auto-closes regardless of mouse leave or long pause
  assert.equal(
    lineMemoUtils.shouldAllowMemoPopoverAutoClose({
      variant: "popover",
      autoCloseOnLeave: true,
      draggingPopover: false,
      isClosing: false,
      isEditingFocused: true,
      isComposing: false
    }),
    false
  );

  // IME composing NEVER auto-closes
  assert.equal(
    lineMemoUtils.shouldAllowMemoPopoverAutoClose({
      variant: "popover",
      autoCloseOnLeave: true,
      draggingPopover: false,
      isClosing: false,
      isEditingFocused: false,
      isComposing: true
    }),
    false
  );
});

test("v2.9.1: multi-level parent-child status rollup (any running -> parent running, all done -> parent done, add new child -> parent reverts to running)", () => {
  const stamp = "2026-12-21 10:00";
  const base = [
    { id: "root", type: "numbered", done: false, html: "二、现存问题探究", indent: 0 },
    { id: "p1", type: "todo", done: false, html: "S4激子偏层的问题", indent: 1 },
    { id: "c1", type: "todo", done: false, html: "109520", indent: 2 },
    { id: "c2", type: "todo", done: false, html: "109521", indent: 2 },
    { id: "untouched", type: "numbered", done: false, html: "三、其他独立模块", indent: 0, updatedAt: "2026-12-10 08:00" },
    { id: "uc1", type: "todo", done: true, taskStatus: "succeeded", html: "历史已完成子项", indent: 1 }
  ];

  // 1. Mark leaf c1 as running -> p1 AND root automatically roll up to running; untouched module is NOT modified
  const step1Input = base.map((l) =>
    l.id === "c1" ? taskStatusUtils.applyLineTaskStatus(l, "running", stamp) : l
  );
  const step1 = taskStatusUtils.rollupParentTaskStatuses(step1Input, stamp, {
    prevLines: base,
    skipLineId: "c1"
  });
  assert.equal(taskStatusUtils.resolveLineTaskStatus(step1.find((l) => l.id === "p1")), "running");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(step1.find((l) => l.id === "root")), "running");
  assert.equal(step1.find((l) => l.id === "untouched").updatedAt, "2026-12-10 08:00");

  // 2. Mark c1 & c2 both succeeded -> p1 AND root automatically roll up to succeeded
  const step2Input = step1.map((l) =>
    l.id === "c1" || l.id === "c2" ? taskStatusUtils.applyLineTaskStatus(l, "succeeded", stamp) : l
  );
  const step2 = taskStatusUtils.rollupParentTaskStatuses(step2Input, stamp, {
    prevLines: step1,
    skipLineId: "c2"
  });
  assert.equal(taskStatusUtils.resolveLineTaskStatus(step2.find((l) => l.id === "p1")), "succeeded");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(step2.find((l) => l.id === "root")), "succeeded");

  // 3. Add a brand-new not_started subtask c3 under completed p1 -> p1 AND root revert to running
  const step3Input = [
    step2[0],
    step2[1],
    step2[2],
    step2[3],
    { id: "c3", type: "todo", done: false, html: "新增验证任务", indent: 2 },
    step2[4],
    step2[5]
  ];
  const step3 = taskStatusUtils.rollupParentTaskStatuses(step3Input, stamp, {
    prevLines: step2
  });
  assert.equal(taskStatusUtils.resolveLineTaskStatus(step3.find((l) => l.id === "p1")), "running");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(step3.find((l) => l.id === "root")), "running");

  // 4. Mark c3 canceled -> active children (c1, c2) are all succeeded -> p1 AND root become succeeded again
  const step4Input = step3.map((l) =>
    l.id === "c3" ? taskStatusUtils.applyLineTaskStatus(l, "canceled", stamp) : l
  );
  const step4 = taskStatusUtils.rollupParentTaskStatuses(step4Input, stamp, {
    prevLines: step3,
    skipLineId: "c3"
  });
  assert.equal(taskStatusUtils.resolveLineTaskStatus(step4.find((l) => l.id === "p1")), "succeeded");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(step4.find((l) => l.id === "root")), "succeeded");
});









