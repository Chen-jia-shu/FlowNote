// From the repository root: node --test apps/desktop/tests/v280-features.test.mjs
import assert from "node:assert/strict";
import { after, test } from "node:test";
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

