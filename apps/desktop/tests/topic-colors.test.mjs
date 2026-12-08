// From the repository root: node --test apps/desktop/tests/topic-colors.test.mjs
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const source = await createServer({
  root: fileURLToPath(new URL("../", import.meta.url)),
  configFile: false, logLevel: "error",
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }
});
after(() => source.close());

const { TOPIC_COLOR_PALETTE: colors, projectToMarkdown, markdownToProject, resolveTopicColor } =
  await source.ssrLoadModule("/src/projectUtils.ts");
const { TopicColorChoices, TopicColorToggle } =
  await source.ssrLoadModule("/src/components/TopicColorPicker.tsx");
const topic = { id: "palette_test", title: "颜色样例", kind: "topic", archived: false,
  createdAt: "2026-12-01 09:00", lines: [], logs: [], notes: "" };

test("keep six legacy colors/default; all offered hexes, names and ids are distinct", () => {
  assert.deepEqual(colors.slice(0, 6).map((c) => c.hex),
    ["#3f8f63", "#4f78c4", "#c98a2e", "#8d5bb8", "#c45a5a", "#2f9499"]);
  assert.equal(resolveTopicColor(topic), colors[0].hex);
  assert.equal(colors.length, 12);
  for (const key of ["id", "label", "hex"]) {
    assert.equal(new Set(colors.map((c) => c[key].toLowerCase())).size, colors.length);
  }
});

test("Markdown preserves original, theme and imported colors without migration", () => {
  for (const hex of [...colors.map((c) => c.hex), "#A1b2C3"]) {
    const saved = projectToMarkdown({ ...topic, color: hex });
    const loaded = markdownToProject(topic.id, saved);
    assert.equal(loaded.kind, "topic");
    assert.equal(resolveTopicColor(loaded), hex);
    assert.equal(loaded.title, topic.title);
    assert.equal(loaded.createdAt, topic.createdAt);
  }
});

test("picker has a visible name and native labeled selection for each color", () => {
  const props = { current: "#D81B60", onSelect() {} };
  const html = renderToStaticMarkup(createElement(TopicColorChoices, props));
  assert.match(html, /<legend[^>]*>课题标记颜色<\/legend>/);
  assert.equal((html.match(/type="radio"/g) ?? []).length, 12);
  assert.equal((html.match(/checked=""/g) ?? []).length, 1);
  for (const c of colors) assert.ok(html.includes(`>${c.label}</span>`));
  assert.match(html, /type="radio"[^>]*checked=""[^>]*value="#d81b60"|type="radio"[^>]*value="#d81b60"[^>]*checked=""/);
  const custom = renderToStaticMarkup(createElement(TopicColorChoices, { ...props, current: "#123456" }));
  assert.equal((custom.match(/type="radio"/g) ?? []).length, 13);
  assert.ok(custom.includes(">当前色</span>"));
  const button = renderToStaticMarkup(createElement(TopicColorToggle,
    { current: props.current, expanded: false, controls: "example", onClick() {} }));
  assert.match(button, /aria-expanded="false"/);
  assert.match(button, /aria-label="课题配色，当前莓果红"/);
});
