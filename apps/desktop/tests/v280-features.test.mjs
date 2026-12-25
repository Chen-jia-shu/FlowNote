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

test("v2.9.2: child changing from completed -> running flips completed parent (including task-runs.json sync & desync repair)", () => {
  const stamp = "2026-12-21 15:00";
  // Reproduce exact screenshot hierarchy: parent completed (with 2 runs in ledger), 3 children all completed
  const base = [
    { id: "p_bse", type: "todo", done: true, doing: false, taskStatus: "succeeded", html: "【双精度】在chen里面重算BSE03（原来的基础上）", indent: 0 },
    { id: "c_path", type: "todo", done: true, doing: false, taskStatus: "succeeded", html: "/home/qchen/cjs/0-S4test/1-onlyreBSE03", indent: 1 },
    { id: "c_109591", type: "todo", done: true, doing: false, taskStatus: "succeeded", html: "109591", indent: 1 },
    { id: "c_conc", type: "todo", done: true, doing: false, taskStatus: "succeeded", html: "结论：没有改变偏层，微小改变了低能态组的能差", indent: 1 }
  ];
  const latestRunByLineId = new Map([
    ["p_bse", { attemptId: "r_p2", status: "succeeded", occurredDate: "2026-12-21", artifactStatus: "complete", recordedAt: stamp, recordedAtMs: 1000 }],
    ["c_109591", { attemptId: "r_c2", jobId: "109591", status: "running", occurredDate: "2026-12-21", artifactStatus: "unknown", recordedAt: stamp, recordedAtMs: 2000 }]
  ]);

  // 1. Flip child 109591 from succeeded -> running: parent MUST immediately become running
  const afterChildEdit = base.map((l) =>
    l.id === "c_109591" ? taskStatusUtils.applyLineTaskStatus(l, "running", stamp, true) : l
  );
  const rolled = taskStatusUtils.rollupParentTaskStatuses(afterChildEdit, stamp, {
    prevLines: base,
    skipLineId: "c_109591",
    latestRunByLineId,
    forceAffectedLineIds: ["c_109591"]
  });
  const parentAfter = rolled.find((l) => l.id === "p_bse");
  assert.equal(taskStatusUtils.resolveLineTaskStatus(parentAfter, latestRunByLineId.get("p_bse")), "running");
  assert.equal(parentAfter.done, false);
  assert.equal(parentAfter.doing, true);

  // Verify collectRolledUpParentChanges reports parent change so task-runs.json stays in sync!
  const rolledChanges = taskStatusUtils.collectRolledUpParentChanges(afterChildEdit, rolled, "c_109591", latestRunByLineId);
  assert.equal(rolledChanges.length, 1);
  assert.equal(rolledChanges[0].lineId, "p_bse");
  assert.equal(rolledChanges[0].prevStatus, "succeeded");
  assert.equal(rolledChanges[0].nextStatus, "running");

  // 2. Legacy desync repair: parent stuck at succeeded even though child was ALREADY running in prevLines
  const desynced = [
    { id: "p_bse", type: "todo", done: true, doing: false, taskStatus: "succeeded", html: "父项", indent: 0 },
    { id: "c_path", type: "todo", done: true, doing: false, taskStatus: "succeeded", html: "子项1", indent: 1 },
    { id: "c_109591", type: "todo", done: false, doing: true, taskStatus: "running", html: "109591", indent: 1 }
  ];
  const repaired = taskStatusUtils.rollupParentTaskStatuses(desynced, stamp, {
    prevLines: desynced,
    skipLineId: "c_109591",
    forceAffectedLineIds: ["c_109591"]
  });
  assert.equal(taskStatusUtils.resolveLineTaskStatus(repaired[0]), "running", "forceAffectedLineIds must heal already-desynced parents");

  // 3. Pure plain/bullet note child must NOT block parent from completing when all todo children are succeeded
  const withNoteChild = [
    { id: "p1", type: "todo", done: false, doing: true, taskStatus: "running", html: "父项", indent: 0 },
    { id: "c1", type: "todo", done: true, doing: false, taskStatus: "succeeded", html: "计算子项", indent: 1 },
    { id: "note1", type: "bullet", done: false, doing: false, html: "备注说明", indent: 1 }
  ];
  const prevWithNote = withNoteChild.map((l) =>
    l.id === "c1" ? taskStatusUtils.applyLineTaskStatus(l, "running", stamp, true) : l
  );
  const rolledWithNote = taskStatusUtils.rollupParentTaskStatuses(withNoteChild, stamp, {
    prevLines: prevWithNote,
    skipLineId: "c1"
  });
  assert.equal(taskStatusUtils.resolveLineTaskStatus(rolledWithNote[0]), "succeeded");
});

test("v2.9.2: desktop recordTaskRunInLedger groups same-job lifecycle without fabricating 0-min duration, and footprints track same-day text edits", () => {
  let ledger = { schemaVersion: 1, byLine: {} };

  // 1. Direct succeeded click with no prior running -> startedAt MUST remain undefined (never fabricate 0-min duration!)
  const directDone = taskStatusUtils.recordTaskRunInLedger(
    ledger,
    "p1",
    "l_direct",
    { jobId: "109032", status: "succeeded", source: "ui_click" },
    "2026-12-19 06:49",
    1000,
    "2026-12-19"
  );
  ledger = directDone.nextLedger;
  const directAttempt = ledger.byLine["p1:l_direct"].attempts[0];
  assert.equal(directAttempt.startedAt, undefined, "Direct succeeded click must NOT fabricate startedAt === endedAt");
  assert.equal(directAttempt.endedAt, "2026-12-19 06:49");

  // 2. Duplicate succeeded click on same job -> merged into same attempt, still 1 attempt!
  const dupDone = taskStatusUtils.recordTaskRunInLedger(
    ledger,
    "p1",
    "l_direct",
    { jobId: "109032", status: "succeeded", source: "ui_click" },
    "2026-12-19 06:50",
    2000,
    "2026-12-19"
  );
  ledger = dupDone.nextLedger;
  assert.equal(dupDone.merged, true);
  assert.equal(ledger.byLine["p1:l_direct"].attempts.length, 1);

  // 3. Same-job 4-state lifecycle (108931): running -> queued -> running -> succeeded stays 1 submission with 4 statusHistory entries
  const r1 = taskStatusUtils.recordTaskRunInLedger(ledger, "p1", "l_108931", { jobId: "108931", status: "running" }, "2026-12-19 10:00", 3000, "2026-12-19");
  const r2 = taskStatusUtils.recordTaskRunInLedger(r1.nextLedger, "p1", "l_108931", { jobId: "108931", status: "queued" }, "2026-12-19 11:00", 4000, "2026-12-19");
  const r3 = taskStatusUtils.recordTaskRunInLedger(r2.nextLedger, "p1", "l_108931", { jobId: "108931", status: "running" }, "2026-12-19 12:00", 5000, "2026-12-19");
  const r4 = taskStatusUtils.recordTaskRunInLedger(r3.nextLedger, "p1", "l_108931", { jobId: "108931", status: "succeeded" }, "2026-12-19 15:30", 6000, "2026-12-19");
  const rec108931 = r4.nextLedger.byLine["p1:l_108931"];
  assert.equal(rec108931.attempts.length, 1);
  assert.equal(rec108931.attempts[0].statusHistory.length, 4);
  assert.equal(rec108931.attempts[0].startedAt, "2026-12-19 10:00");
  assert.equal(rec108931.attempts[0].endedAt, "2026-12-19 15:30");

  // 4. Desktop footprint same-day text revision on doing AND textEdited flag on non-active todo line + revert cleanup
  const pPrev = {
    id: "p_fp",
    title: "Rebuild",
    archived: false,
    createdAt: "2026-12-19 10:00",
    lines: [
      { id: "l_doing", type: "todo", done: false, doing: true, html: "108005 排队中", indent: 0 },
      { id: "l_todo", type: "todo", done: false, doing: false, html: "态 #4 待填编号", indent: 0 }
    ],
    logs: []
  };
  const pNext = {
    ...pPrev,
    lines: [
      { id: "l_doing", type: "todo", done: false, doing: true, html: "108005 运行中", indent: 0 },
      { id: "l_todo", type: "todo", done: false, doing: false, html: "态 #4 作业 109144", indent: 0 }
    ]
  };
  const fp1 = footprints.recordProjectDiffFootprints(pPrev, pNext, {}, "2026-12-19", "2026-12-19 21:30");
  const items1 = fp1["2026-12-19"]["p_fp"].items;
  assert.equal(items1["l_doing"].leafText, "108005 运行中");
  assert.equal(items1["l_doing"].ts, "2026-12-19 21:30");
  assert.equal(items1["l_todo"].leafText, "态 #4 作业 109144");
  assert.equal(items1["l_todo"].state, "todo");
  assert.equal(items1["l_todo"].textEdited, true);

  // Reverting text-only todo edit back to original text cleanly drops the temporary textEdited footprint
  const fp2 = footprints.recordProjectDiffFootprints(pNext, pPrev, fp1, "2026-12-19", "2026-12-19 21:31");
  assert.equal(fp2["2026-12-19"]?.["p_fp"]?.items?.["l_todo"], undefined);
});

test("v2.9.2: memo hover auto-expand and smart footer routing to ProjectNotesEditor wiring", () => {
  const desktopRoot = fileURLToPath(new URL("../", import.meta.url));
  const memoControlsSrc = fs.readFileSync(
    path.join(desktopRoot, "src/components/LineMemoControls.tsx"),
    "utf8"
  );
  const notesEditorSrc = fs.readFileSync(
    path.join(desktopRoot, "src/components/ProjectNotesEditor.tsx"),
    "utf8"
  );
  const appSrc = fs.readFileSync(path.join(desktopRoot, "src/App.tsx"), "utf8");

  assert.ok(
    memoControlsSrc.includes("onMouseEnter") && memoControlsSrc.includes("onToggle()"),
    "LineMemoBadge peek card must support hover auto-expand onto full memo card"
  );
  assert.ok(
    notesEditorSrc.includes('data-fn-notes-editor="true"') &&
      notesEditorSrc.includes("flownote:notes-format-cmd") &&
      notesEditorSrc.includes("☑ 清单"),
    "ProjectNotesEditor must expose checklist toolbar button and listen for smart footer format commands"
  );
  assert.ok(
    appSrc.includes("footerFocusRegion") && appSrc.includes("dispatchNotesFormatIfFocused"),
    "App.tsx footer must route format/checklist commands to notes when notes editor is focused"
  );
});

test("stepless sidebar width: clamping, preset sync, viewport safety, and Pointer Events handle wiring", async () => {
  const sw = await server.ssrLoadModule("/src/sidebarWidthUtils.ts");

  assert.equal(sw.resolveSidebarWidthPx("compact", undefined), 184);
  assert.equal(sw.resolveSidebarWidthPx("normal", undefined), 214);
  assert.equal(sw.resolveSidebarWidthPx("wide", undefined), 248);
  assert.equal(sw.resolveSidebarWidthPx("normal", 295), 295);

  // Clamping min/max & viewport safety (keep >= 320px for main canvas)
  assert.equal(sw.clampSidebarWidthPx(80), sw.SIDEBAR_WIDTH_MIN_PX);
  assert.equal(sw.clampSidebarWidthPx(600), sw.SIDEBAR_WIDTH_MAX_PX);
  assert.equal(sw.clampSidebarWidthPx(400, 620), 300);
  assert.equal(sw.clampSidebarWidthPx(400, 420), sw.SIDEBAR_WIDTH_MIN_PX);

  // Preset matching
  assert.equal(sw.matchSidebarWidthPreset(184), "compact");
  assert.equal(sw.matchSidebarWidthPreset(214), "normal");
  assert.equal(sw.matchSidebarWidthPreset(248), "wide");
  assert.equal(sw.matchSidebarWidthPreset(275), null);

  // Rubber-band edge elasticity & stepless interior
  const mid = sw.computeRubberBandSidebarWidth(260, 1280);
  assert.equal(mid.displayPx, 260);
  assert.equal(mid.clampedPx, 260);
  assert.equal(mid.edge, null);

  const under = sw.computeRubberBandSidebarWidth(100, 1280);
  assert.equal(under.edge, "min");
  assert.equal(under.clampedPx, sw.SIDEBAR_WIDTH_MIN_PX);
  assert.ok(
    under.displayPx < sw.SIDEBAR_WIDTH_MIN_PX &&
      under.displayPx > sw.SIDEBAR_WIDTH_MIN_PX - sw.SIDEBAR_RUBBER_MAX_OVERSHOOT_PX,
    `under-min displayPx should elastically resist within overshoot cap, got ${under.displayPx}`
  );

  const over = sw.computeRubberBandSidebarWidth(520, 1280);
  assert.equal(over.edge, "max");
  assert.equal(over.clampedPx, sw.SIDEBAR_WIDTH_MAX_PX);
  assert.ok(
    over.displayPx > sw.SIDEBAR_WIDTH_MAX_PX &&
      over.displayPx < sw.SIDEBAR_WIDTH_MAX_PX + sw.SIDEBAR_RUBBER_MAX_OVERSHOOT_PX,
    `over-max displayPx should elastically resist within overshoot cap, got ${over.displayPx}`
  );

  // Frame-rate-independent spring step
  const s1 = sw.stepSpringSidebarWidth(200, 300, 0.016);
  assert.ok(s1 > 235 && s1 < 275, `expected responsive spring step, got ${s1}`);
  assert.equal(sw.stepSpringSidebarWidth(299.9, 300, 0.016), 300);

  // Wiring checks in App.tsx, AppSidebar.tsx, index.css & AppearancePopover.tsx
  const desktopRoot = fileURLToPath(new URL("../", import.meta.url));
  const appSrc = fs.readFileSync(path.join(desktopRoot, "src/App.tsx"), "utf8");
  const sidebarSrc = fs.readFileSync(
    path.join(desktopRoot, "src/components/AppSidebar.tsx"),
    "utf8"
  );
  const cssSrc = fs.readFileSync(path.join(desktopRoot, "src/index.css"), "utf8");
  const popSrc = fs.readFileSync(
    path.join(desktopRoot, "src/components/AppearancePopover.tsx"),
    "utf8"
  );
  assert.ok(
    appSrc.includes('aria-label="无级调节侧边栏宽度"') &&
      appSrc.includes("onPointerDown={handleStartSidebarResize}") &&
      appSrc.includes("onDoubleClick={handleResetSidebarWidth}") &&
      appSrc.includes("--fn-sidebar-w") &&
      appSrc.includes("computeRubberBandSidebarWidth") &&
      appSrc.includes("stepSpringSidebarWidth") &&
      !appSrc.includes("setSidebarDragWidthPx"),
    "App.tsx must drive sidebar resize via zero-render --fn-sidebar-w rAF spring loop (never setState on pointermove)"
  );
  assert.ok(
    sidebarSrc.includes("fn-sidebar-pane") && sidebarSrc.includes("var(--fn-sidebar-w"),
    "AppSidebar.tsx must bind width to --fn-sidebar-w with fn-sidebar-pane spring class"
  );
  assert.ok(
    cssSrc.includes(".fn-sidebar-pane") &&
      cssSrc.includes("cubic-bezier(0.34, 1.48, 0.64, 1)") &&
      cssSrc.includes('[data-sidebar-resizing="true"] .fn-sidebar-pane'),
    "index.css must configure Q-bouncy spring transition on release and disable transition during active drag"
  );
  assert.ok(
    popSrc.includes("SIDEBAR_WIDTH_MIN_PX") && popSrc.includes("sidebarWidthPx"),
    "AppearancePopover.tsx must expose synchronized stepless sidebar width slider"
  );
});

test("split-view bidirectional caret highlight and exact same-height alignment", async () => {
  const sync = await server.ssrLoadModule("/src/splitSyncUtils.ts");
  const mdBlocks = await server.ssrLoadModule("/src/markdownBlocks.ts");

  // 1. Caret offset -> 0-indexed line number
  const sampleMd = [
    "# 一、核心主线",
    "",
    "第一段正文内容。",
    "第一段第二行。",
    "",
    "## 二、数据对比",
    "| 体系 | 数值 |",
    "| --- | --- |",
    "| S1 | 1.24 |"
  ].join("\n");
  assert.equal(sync.getLineIndexAtOffset(sampleMd, 0), 0);
  const heading2Offset = sampleMd.indexOf("## 二、数据对比");
  assert.equal(sync.getLineIndexAtOffset(sampleMd, heading2Offset), 5);
  assert.equal(sync.getLineIndexAtOffset(sampleMd, sampleMd.length + 50), 8);

  // 2. Active block lookup across headings, paragraphs, blank gaps, and tables
  const blocks = mdBlocks.splitMarkdownIntoBlocks(sampleMd);
  const bHeading1 = sync.findActiveBlockForLine(blocks, 0);
  assert.ok(bHeading1 && bHeading1.raw.includes("核心主线"));
  assert.equal(sync.findActiveBlockForLine(blocks, 1), null, "blank separator line should not falsely highlight");
  const bPara = sync.findActiveBlockForLine(blocks, 3);
  assert.ok(bPara && bPara.startLine === 2 && bPara.endLine === 3);
  const bTable = sync.findActiveBlockForLine(blocks, 8);
  assert.ok(bTable && bTable.startLine === 6 && bTable.endLine === 8);

  // 3. Anchor normalization & piecewise-linear interpolation under non-uniform heights
  const anchors = sync.normalizeSplitAnchors(
    [
      { editorY: 500, previewY: 220 },
      { editorY: 1200, previewY: 980 }, // e.g. tall rendered image/table
      { editorY: 2000, previewY: 1300 }
    ],
    2600,
    1800
  );
  assert.equal(anchors[0].editorY, 0);
  assert.equal(anchors[0].previewY, 0);
  assert.equal(anchors[anchors.length - 1].editorY, 2600);
  assert.equal(anchors[anchors.length - 1].previewY, 1800);
  assert.equal(sync.interpolateSplitY(anchors, 500, "editor"), 220);
  assert.equal(sync.interpolateSplitY(anchors, 1200, "editor"), 980);
  assert.equal(sync.interpolateSplitY(anchors, 980, "preview"), 1200);

  // 4. Same-height scroll sync: at scroll=0 -> 0, at scroll=max -> max, and at mid-scroll focal line stays level
  const clientH = 500;
  assert.equal(
    sync.computeAlignedScrollTop({
      anchors,
      sourceScrollTop: 0,
      sourceClientHeight: clientH,
      sourceScrollHeight: 2600,
      targetClientHeight: clientH,
      targetScrollHeight: 1800,
      from: "editor"
    }),
    0
  );
  assert.equal(
    sync.computeAlignedScrollTop({
      anchors,
      sourceScrollTop: 2100,
      sourceClientHeight: clientH,
      sourceScrollHeight: 2600,
      targetClientHeight: clientH,
      targetScrollHeight: 1800,
      from: "editor"
    }),
    1300
  );
  // At mid-scroll (sourceScrollTop=1050, frac=0.5, focalY=250 -> sourceFocalY=1300)
  const midPvScroll = sync.computeAlignedScrollTop({
    anchors,
    sourceScrollTop: 1050,
    sourceClientHeight: clientH,
    sourceScrollHeight: 2600,
    targetClientHeight: clientH,
    targetScrollHeight: 1800,
    from: "editor"
  });
  const expectedTargetFocalY = sync.interpolateSplitY(anchors, 1300, "editor");
  // Preview viewport Y of the paired anchor must match the editor focal viewport Y (250px)!
  assert.ok(
    Math.abs(expectedTargetFocalY - midPvScroll - 250) < 0.5,
    `expected preview focal viewport Y to match 250px, got ${expectedTargetFocalY - midPvScroll}`
  );

  // 5. Caret alignment places preview target block at exact same horizontal viewport Y as left caret
  const pvScrollForCaret = sync.computeCaretAlignedPreviewScrollTop({
    caretViewportY: 210,
    previewTargetY: 980,
    previewClientHeight: 500,
    previewScrollHeight: 1800
  });
  assert.equal(pvScrollForCaret, 770);
  assert.equal(980 - pvScrollForCaret, 210, "preview block must sit at exact same viewport Y (210px) as caret");

  // 6. Component wiring guards
  const desktopRoot = fileURLToPath(new URL("../", import.meta.url));
  const editorSrc = fs.readFileSync(
    path.join(desktopRoot, "src/components/ProjectNotesEditor.tsx"),
    "utf8"
  );
  const previewSrc = fs.readFileSync(
    path.join(desktopRoot, "src/components/LiveMarkdownPreview.tsx"),
    "utf8"
  );
  assert.ok(
    editorSrc.includes("activeSourceLine={mode === \"split\" ? activeSourceLine : null}") &&
      editorSrc.includes("syncEditorCaretState") &&
      editorSrc.includes("computeAlignedScrollTop") &&
      editorSrc.includes("computeCaretAlignedPreviewScrollTop"),
    "ProjectNotesEditor must wire left caret highlight and paired-anchor same-height scroll alignment"
  );
  assert.ok(
    previewSrc.includes("data-source-active") &&
      previewSrc.includes("is-source-active") &&
      previewSrc.includes("findActiveBlockForLine"),
    "LiveMarkdownPreview must highlight the active source block matching the left editor cursor"
  );
});

test("rowCopyMode setting: full vs after-colon extraction, URL/path safety, fallback, and UI wiring", async () => {
  const utils = await server.ssrLoadModule("/src/utils.ts");
  const storage = await server.ssrLoadModule("/src/storage.ts");

  // Default setting is "full"
  assert.equal(storage.DEFAULT_SETTINGS.rowCopyMode, "full");

  // Full-width Chinese colon & ASCII colon (with or without spaces)
  assert.equal(utils.extractAfterColonText("02： 109838"), "109838");
  assert.equal(utils.extractAfterColonText("03：109839"), "109839");
  assert.equal(utils.extractAfterColonText("03: 110064 "), "110064");
  assert.equal(utils.extractAfterColonText("02:109838"), "109838");

  // Multiple colons: keep everything after the first label colon
  assert.equal(utils.extractAfterColonText("链接：https://github.com/Chen-jia-shu/FlowNote"), "https://github.com/Chen-jia-shu/FlowNote");
  assert.equal(utils.extractAfterColonText("路径: D:\\DESKTOP\\note.md"), "D:\\DESKTOP\\note.md");

  // Bare URLs / Windows drive paths / no colon / empty after colon must not corrupt
  assert.equal(utils.extractAfterColonText("https://github.com/Chen-jia-shu/FlowNote"), null);
  assert.equal(utils.extractAfterColonText("D:\\DESKTOP\\note.md"), null);
  assert.equal(utils.extractAfterColonText("只有纯文本没有冒号"), null);
  assert.equal(utils.extractAfterColonText("02：   "), null);

  // resolveRowCopyText behavior in both modes
  assert.equal(utils.resolveRowCopyText("02： 109838", "full"), "02： 109838");
  assert.equal(utils.resolveRowCopyText("02： 109838", "after-colon"), "109838");
  assert.equal(utils.resolveRowCopyText("03：109839", "after-colon"), "109839");
  assert.equal(utils.resolveRowCopyText("无冒号任务", "after-colon"), "无冒号任务");
  assert.equal(utils.resolveRowCopyText("https://example.com", "after-colon"), "https://example.com");

  // Component wiring guards
  const desktopRoot = fileURLToPath(new URL("../", import.meta.url));
  const popSrc = fs.readFileSync(path.join(desktopRoot, "src/components/AppearancePopover.tsx"), "utf8");
  const projSrc = fs.readFileSync(path.join(desktopRoot, "src/components/ProjectView.tsx"), "utf8");
  const appSrc = fs.readFileSync(path.join(desktopRoot, "src/App.tsx"), "utf8");

  assert.ok(
    popSrc.includes("data-row-copy-mode") &&
      popSrc.includes("rowCopyMode") &&
      popSrc.includes("仅冒号后") &&
      popSrc.includes("整行内容"),
    "AppearancePopover must expose rowCopyMode toggle (整行内容 / 仅冒号后)"
  );
  assert.ok(
    projSrc.includes("resolveRowCopyText(plainText, rowCopyMode)"),
    "ProjectView inline row copy button must respect settings.rowCopyMode"
  );
  assert.ok(
    appSrc.includes("resolveRowCopyText(plainText, rowCopyMode)"),
    "Time Flow inline row copy button in App.tsx must respect settings.rowCopyMode"
  );
});

test("notesTimestamp formatting: solar YMD/MD/off, Chinese Ganzhi year & YMD, Lunar month/day (incl. leap), and Shichen lunar time", async () => {
  const ts = await server.ssrLoadModule("/src/timestampUtils.ts");

  // 2026-12-24 20:16 -> 2026 丙午年 庚子月, 冬月十六, 戌时 / 戌正一刻
  const dec24 = new Date(2026, 11, 24, 20, 16, 0);
  assert.equal(ts.formatNotesTimestamp(dec24, { solarMode: "ymd-hm" }), "2026.12.24 20:16");
  assert.equal(ts.formatNotesTimestamp(dec24, { solarMode: "md-hm" }), "12.24 20:16");

  // Ganzhi year + Lunar date + Shichen
  const combo = ts.formatNotesTimestamp(dec24, {
    solarMode: "ymd-hm",
    ganzhiMode: "year",
    showLunarDate: true,
    lunarTimeMode: "shichen"
  });
  assert.equal(combo, "2026.12.24 20:16 · 丙午年 冬月十六 戌时");

  // Pure traditional (solarMode off) with full Ganzhi YMD + Shichen-ke
  const pureTrad = ts.formatNotesTimestamp(dec24, {
    solarMode: "off",
    ganzhiMode: "ymd",
    showLunarDate: true,
    lunarTimeMode: "shichen-ke"
  });
  assert.ok(pureTrad.startsWith("丙午年 庚子月 "), `expected 丙午年 庚子月, got ${pureTrad}`);
  assert.ok(pureTrad.includes("冬月十六") && pureTrad.endsWith("戌正一刻"), `got ${pureTrad}`);

  // Exact 甲子日 anchor: 2024-01-01 is 甲子日 (index 0); 2024-01-01 00:05 is 甲子时
  const jan1_2024 = new Date(2024, 0, 1, 0, 5, 0);
  const infoJan1 = ts.getChineseLunarCalendarInfo(jan1_2024);
  assert.equal(infoJan1.dayGanzhi, "甲子");
  assert.equal(infoJan1.shichenLabel, "子时");
  assert.equal(infoJan1.shichenKeLabel, "子正初刻");
  assert.equal(infoJan1.hourGanzhiLabel, "甲子时");

  // Leap month handling: 2025-07-26 is 乙巳年 闰六月初二
  const leapDay = new Date(2025, 6, 26, 11, 30, 0);
  const leapStr = ts.formatNotesTimestamp(leapDay, {
    solarMode: "off",
    ganzhiMode: "year",
    showLunarDate: true,
    lunarTimeMode: "shichen"
  });
  assert.equal(leapStr, "乙巳年 闰六月初二 午时");

  // All-off safety fallback never returns empty string
  assert.equal(
    ts.formatNotesTimestamp(dec24, {
      solarMode: "off",
      ganzhiMode: "off",
      showLunarDate: false,
      lunarTimeMode: "off"
    }),
    "2026.12.24 20:16"
  );

  // Wiring guards
  const desktopRoot = fileURLToPath(new URL("../", import.meta.url));
  const editorSrc = fs.readFileSync(
    path.join(desktopRoot, "src/components/ProjectNotesEditor.tsx"),
    "utf8"
  );
  const popSrc = fs.readFileSync(
    path.join(desktopRoot, "src/components/AppearancePopover.tsx"),
    "utf8"
  );
  assert.ok(
    editorSrc.includes("formatNotesTimestamp") && editorSrc.includes("data-notes-timestamp-btn"),
    "ProjectNotesEditor must use formatNotesTimestamp with timestampConfig"
  );
  assert.ok(
    popSrc.includes("笔记时间戳格式") &&
      popSrc.includes("data-ts-solar") &&
      popSrc.includes("data-ts-ganzhi") &&
      popSrc.includes("data-ts-lunar-time"),
    "AppearancePopover must expose configurable solar, Ganzhi, lunar date & lunar time settings"
  );
});

test("v2.9.4: completed parent flips to running even when stale task-runs.json still says succeeded (statusOverrides + queueMicrotask sync)", async () => {
  const tsu = await server.ssrLoadModule("/src/taskStatusUtils.ts");

  const prevLines = [
    { id: "p1", type: "todo", done: true, doing: false, taskStatus: "succeeded", html: "【双精度】重跑BSE", indent: 0 },
    { id: "c1", type: "todo", done: true, doing: false, taskStatus: "succeeded", html: "109596", indent: 1 },
    { id: "c2", type: "todo", done: true, doing: false, taskStatus: "succeeded", html: "结论：无区别", indent: 1 }
  ];

  // Stale ledger still has succeeded for BOTH parent and c1 when mutateLines runs
  const staleRuns = new Map([
    ["p1", { attemptId: "r0", status: "succeeded", occurredDate: "2026-12-24", recordedAt: "2026-12-24 10:00" }],
    ["c1", { attemptId: "r1", jobId: "109596", status: "succeeded", occurredDate: "2026-12-24", recordedAt: "2026-12-24 10:00" }]
  ]);

  // 1. Child c1 flips from succeeded -> running
  const nextRunning = prevLines.map((l) =>
    l.id === "c1" ? tsu.applyLineTaskStatus(l, "running", "2026-12-24 12:00", true) : l
  );
  const rolled1 = tsu.rollupParentTaskStatuses(nextRunning, "2026-12-24 12:00", {
    prevLines,
    skipLineId: "c1",
    latestRunByLineId: staleRuns,
    forceAffectedLineIds: ["c1"],
    statusOverrides: { c1: "running" }
  });
  assert.equal(rolled1[0].done, false);
  assert.equal(rolled1[0].doing, true);
  assert.equal(rolled1[0].taskStatus, "running");
  const changes1 = tsu.collectRolledUpParentChanges(nextRunning, rolled1, "c1", staleRuns, { c1: "running" });
  assert.equal(changes1.length, 1);
  assert.equal(changes1[0].lineId, "p1");
  assert.equal(changes1[0].nextStatus, "running");

  // 2. Numbered child reset to not_started while staleRuns still says succeeded -> statusOverrides ensures parent flips to running!
  const prevNumbered = [
    { id: "p1", type: "numbered", done: true, doing: false, taskStatus: "succeeded", html: "阶段一", indent: 0 },
    { id: "c1", type: "numbered", done: true, doing: false, taskStatus: "succeeded", html: "子项一", indent: 1 }
  ];
  const nextReset = prevNumbered.map((l) =>
    l.id === "c1" ? tsu.applyLineTaskStatus(l, "not_started", "2026-12-24 12:05", true) : l
  );
  const rolled2 = tsu.rollupParentTaskStatuses(nextReset, "2026-12-24 12:05", {
    prevLines: prevNumbered,
    skipLineId: "c1",
    latestRunByLineId: staleRuns,
    forceAffectedLineIds: ["c1"],
    statusOverrides: { c1: "not_started" }
  });
  assert.equal(rolled2[0].done, false);
  assert.equal(rolled2[0].doing, true);
  assert.equal(rolled2[0].taskStatus, "running");

  // 3. Wiring guard: ProjectView & App flush parent run updates via queueMicrotask inside updater (no setTimeout race)
  const desktopRoot = fileURLToPath(new URL("../", import.meta.url));
  const pvSrc = fs.readFileSync(path.join(desktopRoot, "src/components/ProjectView.tsx"), "utf8");
  const appSrc = fs.readFileSync(path.join(desktopRoot, "src/App.tsx"), "utf8");
  assert.ok(
    pvSrc.includes("didScheduleRunSync") && pvSrc.includes("queueMicrotask") && pvSrc.includes("statusOverrides"),
    "ProjectView mutateLines must sync rolled-up parent runs via queueMicrotask inside updater with statusOverrides"
  );
  assert.ok(
    appSrc.includes("didScheduleSync") && appSrc.includes("queueMicrotask") && appSrc.includes("statusOverrides"),
    "App handleCycleProjectLineFromDaily must sync rolled-up parent runs via queueMicrotask inside updater with statusOverrides"
  );
});

test("AppearancePopover button-grid guard: never hardcode fixed px widths on grid-cols button rows (prevents text overflow at high uiFontScale)", () => {
  const desktopRoot = fileURLToPath(new URL("../", import.meta.url));
  const apSrc = fs.readFileSync(
    path.join(desktopRoot, "src/components/AppearancePopover.tsx"),
    "utf8"
  );
  // Match any grid-cols-* class line that also specifies a fixed w-[NNNpx] width (>= 80px, excluding tiny 24px icon swatches)
  const offendingLines = apSrc
    .split(/\r?\n/)
    .map((line, idx) => ({ line, num: idx + 1 }))
    .filter(({ line }) => {
      if (!line.includes("grid-cols-")) return false;
      const m = line.match(/w-\[(\d+)px\]/);
      return Boolean(m && Number(m[1]) >= 80);
    });
  assert.deepEqual(
    offendingLines,
    [],
    `Found hardcoded fixed-px widths on AppearancePopover grid-cols containers (use flex-1 or rem widths so buttons scale with uiFontScale): ${JSON.stringify(offendingLines)}`
  );
});

test("long notes: Codex math paste, code shielding, editable blank blocks and legacy delimiters", async () => {
  const { normalizeCopiedMath, inFence } = await server.ssrLoadModule("/src/noteClipboard.ts");
  const code = "```bash\necho '\\(x\\)'\n```";
  assert.equal(normalizeCopiedMath(code), code);
  assert.equal(inFence(code), false);
  assert.equal(inFence("text\n```bash\n"), true);
  assert.equal(normalizeCopiedMath("`\\(x\\)`"), "`\\(x\\)`");
  assert.equal(normalizeCopiedMath("参数 \\(E_g\\)"), "参数 $E_g$");
  assert.equal(normalizeCopiedMath("\\[x^2\\]").trim(), "$$\nx^2\n$$");
  assert.equal(normalizeCopiedMath("\\frac{1}{2}"), "$$\n\\frac{1}{2}\n$$");
  assert.equal(normalizeCopiedMath("yambo -o b -k sex"), "yambo -o b -k sex");
  assert.match(mdRender.renderResearchMarkdown("\\(E_g\\)"), /class="katex"/);
  assert.deepEqual(mdBlocks.splitMarkdownIntoBlocks("普通段落\n\\[\nx\n\\]\n\n ").map(b=>b.kind),["paragraph","math","paragraph"]);
});
test("C1 / C3: desktop job reassessment keeps click history and protects confirmed receipts", () => {
  const { recordTaskRunInLedger, outlineJobId } = taskStatusUtils;
  const lines=[{id:"base",indent:0,html:"QE"},{id:"job",indent:1,html:"110407"}];
  assert.equal(outlineJobId(lines,lines[1]),"110407");
  assert.equal(outlineJobId(lines, {...lines[1],html:"目录确认"}), undefined);
  for (const status of ["running","queued"]) {
    const init = recordTaskRunInLedger({schemaVersion:1,byLine:{}}, "p","l",{jobId:"110407",status:"succeeded"},"2026-12-21 12:12",1,"2026-12-21");
    const original = init.nextLedger.byLine["p:l"].attempts[0];
    original.artifactStatus="complete"; // legacy checkbox inference
    const next = recordTaskRunInLedger(init.nextLedger,"p","l",{jobId:"110407",status},"2026-12-22 12:12",2,"2026-12-22");
    const attempt = next.nextLedger.byLine["p:l"].attempts[0];
    assert.equal(attempt.artifactStatus,"unknown");
    assert.equal(attempt.endedAt,undefined);
    assert.deepEqual(attempt.statusHistory.map(e=>e.occurredDate),["2026-12-21","2026-12-22"]);
    original.receipt = "slurm.log";
    const checked = recordTaskRunInLedger(init.nextLedger,"p","l",{jobId:"110407",status},"2026-12-22 12:12",2,"2026-12-22");
    assert.equal(checked.nextLedger.byLine["p:l"].attempts[0].status,"succeeded");
  }
});
