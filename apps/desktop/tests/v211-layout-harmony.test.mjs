import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const desktopRoot = fileURLToPath(new URL("../", import.meta.url));
const server = await createServer({
  root: desktopRoot,
  configFile: false,
  logLevel: "silent",
  server: { middlewareMode: true },
  appType: "custom"
});
after(() => server.close());

test("v2.11.2 shared configurable Chinese and Latin fonts across chrome/content", async () => {
  const themes = await server.ssrLoadModule("/src/themes.ts");
  const kai = themes.BUILTIN_FONTS.find((f) => f.id === "std-kai") || themes.BUILTIN_FONTS[0];
  const uiStack = themes.buildUnifiedUiFontFamily(kai, true);
  const contentStack = themes.buildEffectiveFontFamily(kai, true);

  assert.equal(uiStack, contentStack);
  assert.match(contentStack, /Times New Roman/);
  assert.match(contentStack, /KaiTi/);
  const fang = themes.BUILTIN_FONTS.find((f) => f.id === "std-fangsong");
  for (const font of [kai, fang]) for (const latin of ["times", "matching", "arial", "cambria"]) {
    const ui = themes.buildUnifiedUiFontFamily(font, true, latin);
    assert.equal(ui, themes.buildEffectiveFontFamily(font, true, latin));
    assert.equal(ui, themes.buildClockFontFamily(font, true, latin));
    if (latin === "arial") assert.ok(ui.startsWith("Arial"));
  }
  assert.equal(themes.resolveLatinFontId(false), "matching");
  assert.equal(themes.resolveLatinFontId(true), "times");

  const indexCss = fs.readFileSync(path.join(desktopRoot, "src/index.css"), "utf8");
  assert.match(indexCss, /--fn-font-chrome:/);
  assert.match(indexCss, /\.font-content\s*\{/);
  const nbCss = fs.readFileSync(path.join(desktopRoot, "src/components/noteBoard.css"), "utf8");
  assert.match(nbCss, /\.nb-card h3\{[^}]*--fn-font-content/);
  assert.match(nbCss, /\.nb-card p\{[^}]*--fn-font-content/);
});

test("v2.11.0 segmented stage switcher routing: searchJump, jumpTargetSignal, and summary always reveal target stage", async () => {
  const layout = await server.ssrLoadModule("/src/layoutHarmonyUtils.ts");

  assert.equal(layout.resolveStageForSearchJump("tasks", "project-note"), "board");
  assert.equal(layout.resolveStageForSearchJump("split", "project-note"), "split");
  assert.equal(layout.resolveStageForSearchJump("board", "project-log"), "logs");
  assert.equal(layout.resolveStageForSearchJump("split", "project-log"), "split");
  assert.equal(layout.resolveStageForSearchJump("board", "project-line"), "tasks");
  assert.equal(layout.resolveStageForSearchJump("logs", "project-memo"), "tasks");
  assert.equal(layout.resolveStageForSearchJump("board", "project-title"), "board");

  assert.equal(layout.resolveStageForJumpSignal("tasks", { focusNotes: true }), "board");
  assert.equal(layout.resolveStageForJumpSignal("board", { lineId: "ln_1" }), "tasks");
  assert.equal(layout.resolveStageForJumpSignal("split", { lineId: "ln_1" }), "split");
  assert.equal(layout.resolveStageForSummary("tasks"), "board");
  assert.equal(layout.resolveStageForSummary("logs"), "board");
  assert.equal(layout.resolveStageForSummary("split"), "split");
});

test("v2.11.0 2D swimlane grid pointer drag hit-testing handles both 1-column and multi-column rows accurately", async () => {
  const layout = await server.ssrLoadModule("/src/layoutHarmonyUtils.ts");

  // 1-column vertical lane
  const oneCol = [
    { id: "a", left: 0, right: 260, top: 0, bottom: 80 },
    { id: "b", left: 0, right: 260, top: 90, bottom: 170 },
    { id: "c", left: 0, right: 260, top: 180, bottom: 260 }
  ];
  assert.equal(layout.resolveGridDropBeforeId(oneCol, 100, 20), "a");
  assert.equal(layout.resolveGridDropBeforeId(oneCol, 100, 100), "b");
  assert.equal(layout.resolveGridDropBeforeId(oneCol, 100, 250), null);

  // 2-column responsive wide grid (2 rows)
  const twoCol = [
    { id: "a", left: 0, right: 290, top: 0, bottom: 80 },
    { id: "b", left: 300, right: 590, top: 0, bottom: 80 },
    { id: "c", left: 0, right: 290, top: 90, bottom: 170 },
    { id: "d", left: 300, right: 590, top: 90, bottom: 170 }
  ];
  assert.equal(layout.resolveGridDropBeforeId(twoCol, 80, 40), "a");
  assert.equal(layout.resolveGridDropBeforeId(twoCol, 220, 40), "b");
  assert.equal(layout.resolveGridDropBeforeId(twoCol, 360, 40), "b");
  assert.equal(layout.resolveGridDropBeforeId(twoCol, 520, 40), "c");
  assert.equal(layout.resolveGridDropBeforeId(twoCol, 100, 130), "c");
  assert.equal(layout.resolveGridDropBeforeId(twoCol, 360, 130), "d");
  assert.equal(layout.resolveGridDropBeforeId(twoCol, 540, 130), null);
});

test("v2.11.0 narrow viewport nav chrome resolution eliminates double top bar in auto mode while respecting manual topbar", async () => {
  const layout = await server.ssrLoadModule("/src/layoutHarmonyUtils.ts");

  const narrowAuto = layout.resolveEffectiveNavChrome({
    navLayoutMode: "auto",
    headerTier: "narrow",
    windowWidth: 410,
    effectiveUiScale: 1
  });
  assert.equal(narrowAuto.isCompactViewport, true);
  assert.equal(narrowAuto.showTopTabBar, false, "auto narrow mode must merge page switcher into single 38px header bar");
  assert.equal(narrowAuto.canDockSidebar, false);

  const narrowManualTopbar = layout.resolveEffectiveNavChrome({
    navLayoutMode: "topbar",
    headerTier: "narrow",
    windowWidth: 410,
    effectiveUiScale: 1
  });
  assert.equal(narrowManualTopbar.showTopTabBar, true, "manual topbar mode must be respected");

  const wideAuto = layout.resolveEffectiveNavChrome({
    navLayoutMode: "auto",
    headerTier: "wide",
    windowWidth: 1360,
    effectiveUiScale: 1.1
  });
  assert.equal(wideAuto.isCompactViewport, false);
  assert.equal(wideAuto.canDockSidebar, true);
  assert.equal(wideAuto.showTopTabBar, false);
});

test("v2.11.0 floating format capsule target detection activates only for editable outline/notes regions", async () => {
  const layout = await server.ssrLoadModule("/src/layoutHarmonyUtils.ts");
  const mockEl = (matches, tagName = "DIV", isContentEditable = false) => ({
    tagName,
    isContentEditable,
    closest: (sel) => matches.some((m) => sel.includes(m)) ? {} : null
  });

  assert.equal(layout.isFormatCapsuleEditableTarget(mockEl([".line-editor"], "DIV", true)), true);
  assert.equal(layout.isFormatCapsuleEditableTarget(mockEl(['[data-fn-notes-editor="true"]'], "TEXTAREA", false)), true);
  assert.equal(layout.isFormatCapsuleEditableTarget(mockEl(["[data-fn-format-capsule='true']"], "BUTTON", false)), true);
  assert.equal(layout.isFormatCapsuleEditableTarget(mockEl([".fn-search-drawer"], "INPUT", false)), false);
  assert.equal(layout.isFormatCapsuleEditableTarget(mockEl([".tf-category-board"], "INPUT", false)), false);
  assert.equal(layout.isFormatCapsuleEditableTarget(mockEl([".nb-bar"], "INPUT", false)), false);
  assert.equal(layout.isFormatCapsuleEditableTarget(mockEl(["[data-search-project-title]"], "INPUT", false)), false);
  assert.equal(layout.isFormatCapsuleEditableTarget(null), false);
});

test("v2.11.0 structural de-nesting, stage switcher, wide swimlane grid, contextual top bar, and unified sync status guards", () => {
  const pv = fs.readFileSync(path.join(desktopRoot, "src/components/ProjectView.tsx"), "utf8");
  const tcCss = fs.readFileSync(path.join(desktopRoot, "src/components/TopicCategories.css"), "utf8");
  const tsp = fs.readFileSync(path.join(desktopRoot, "src/components/TopicSwimlanePool.tsx"), "utf8");
  const app = fs.readFileSync(path.join(desktopRoot, "src/App.tsx"), "utf8");
  const nbCss = fs.readFileSync(path.join(desktopRoot, "src/components/noteBoard.css"), "utf8");

  // TopicSwimlanePool must NOT be rendered inside the header card container
  const headerShellStart = pv.indexOf("fn-project-header-shell");
  const stageBarStart = pv.indexOf("fn-stage-bar");
  const swimlaneRender = pv.indexOf("<TopicSwimlanePool");
  assert.ok(headerShellStart > 0 && stageBarStart > headerShellStart && swimlaneRender > stageBarStart, "TopicSwimlanePool must be decoupled after header shell and stage bar");

  // Segmented stage tabs & split toggle wired
  assert.match(pv, /data-stage-tab=\{tab\.id\}/);
  assert.match(pv, /data-stage-split-toggle="true"/);
  assert.match(pv, /stageExpanded=\{!notesFocusMode && activeStage === "board"\}/);
  assert.match(nbCss, /\.nb\[data-stage-expanded="true"\] \.nb-canvas/);

  // Responsive 2D wide swimlane grid + compact organize popover
  assert.match(tcCss, /@container lane \(min-width: 560px\)/);
  assert.match(tcCss, /grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(272px,\s*1fr\)\)/);
  assert.match(tsp, /data-topic-organize-btn="true"/);
  assert.match(tsp, /tf-lane-cards/);

  // Contextual top bar + on-demand floating format capsule + unified sync status
  assert.match(app, /activePageTab === "weekly" \?/);
  assert.match(app, /data-header-context-pill="true"/);
  assert.match(app, /showFormatCapsule && \(/);
  assert.match(app, /data-fn-format-capsule="true"/);
  assert.match(app, /setShowQuickColorBar\(false\);\s*setFormatBarActive\(false\);/);
  assert.match(app, /statusText=\{statusText\}/);
  assert.match(app, /fn-reading-measure/);
});
