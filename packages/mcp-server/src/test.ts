import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FlowNoteStore } from "./store.js";

test("FlowNoteStore full read/write, archive grouping, search, and history log", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-test-"));
  try {
    const store = new FlowNoteStore(tmpDir);

    // 1. Append notes across current week & past week
    store.appendNote("2026-11-22", "chen账号里面的编译任务已经跑完，周一验证", true);
    store.appendNote("2026-11-22", "11.24 下午2:30 研究生院第四阶梯教室-党课学习", false);
    store.appendNote("2026-11-18", "整理 Git 仓库旧分支", true);

    // 2. Read week notes
    const week = store.getWeekNotes("2026-11-22", "rolling", 0);
    assert.equal(week.length, 7);
    assert.equal(week[0].date, "2026-11-22");
    assert.equal(week[0].lines.length, 2);
    assert.equal(week[0].lines[0], "- [ ] chen账号里面的编译任务已经跑完，周一验证");

    // 3. Toggle todo by keyword (auto-stamps completion timestamp and clears on uncheck)
    const toggled = store.toggleTodo("2026-11-22", { keyword: "chen账号", done: true });
    assert.equal(toggled.updatedLine, 1);
    assert.match(
      toggled.lineText,
      /^- \[x\] chen账号里面的编译任务已经跑完，周一验证 <!-- done:\d{4}-\d{2}-\d{2} \d{2}:\d{2} -->$/
    );
    const untoggled = store.toggleTodo("2026-11-22", { keyword: "chen账号", done: false });
    assert.equal(untoggled.lineText, "- [ ] chen账号里面的编译任务已经跑完，周一验证");
    store.toggleTodo("2026-11-22", { keyword: "chen账号", done: true });

    // 4. Update specific line
    const edited = store.updateNoteLine("2026-11-22", 1, "- [x] chen账号里面的编译任务已经跑完，周一验证（Codex 已复核）");
    assert.match(edited.lines[0], /Codex 已复核/);

    // 5. Search across all dates
    const hits = store.searchNotes("党课");
    assert.equal(hits.length, 1);
    assert.equal(hits[0].date, "2026-11-22");
    assert.equal(hits[0].lineNumber, 2);

    // 6. Subtask insertion up to 10 levels & independent toggle preserving exact indentation
    const sub1 = store.appendSubtask("2026-11-22", { parentKeyword: "党课", content: "写在工作手册 P191 签字", asTodo: true });
    assert.equal(sub1.insertedLine, 3);
    assert.equal(sub1.lineText, "  - [ ] 写在工作手册 P191 签字");
    const sub2 = store.appendSubtask("2026-11-22", { parentKeyword: "党课", content: "会后写两份会议记录", asTodo: true });
    assert.equal(sub2.insertedLine, 4);
    const subToggled = store.toggleTodo("2026-11-22", { keyword: "P191", done: true });
    assert.match(
      subToggled.lineText,
      /^  - \[x\] 写在工作手册 P191 签字 <!-- done:\d{4}-\d{2}-\d{2} \d{2}:\d{2} -->$/
    );

    // Nest down to level 10 (indent 9 = 18 leading spaces)
    let parentKw = "会后写两份会议记录";
    for (let lvl = 3; lvl <= 10; lvl++) {
      const deep = store.appendSubtask("2026-11-22", { parentKeyword: parentKw, content: `第${lvl}级子任务`, asTodo: true });
      assert.equal(deep.lineText, `${"  ".repeat(lvl - 1)}- [ ] 第${lvl}级子任务`);
      parentKw = `第${lvl}级子任务`;
    }
    const deepToggle = store.toggleTodo("2026-11-22", { keyword: "第10级子任务", done: true });
    assert.match(
      deepToggle.lineText,
      new RegExp(`^${"  ".repeat(9)}- \\[x\\] 第10级子任务 <!-- done:\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2} -->$`)
    );
    assert.throws(
      () => store.appendSubtask("2026-11-22", { parentKeyword: "第10级子任务", content: "第11级应报错", asTodo: true }),
      /10 levels/
    );

    // 7. Auto-archived past weeks
    const archives = store.listArchivedWeeks("2026-11-22", "rolling");
    assert.equal(archives.length, 1);
    assert.equal(archives[0].label, "11.15 - 11.21 一周零碎记录");
    assert.equal(archives[0].openTodos, 1);

    // 8. Long-term task projects (tri-state [-] doing / [x] done + progress journal + v1.5.0 created/updated timestamps)
    fs.writeFileSync(
      path.join(store.projectsDir, "p_rebuild.md"),
      [
        "# rebuild 构型计算进度",
        "<!-- project-meta: created=2026-11-24 archived=false -->",
        "",
        "## 任务大纲",
        "- [ ] 结构0：WSe2-MoSe2-WSe2",
        "  - [x] GW+BSE01：99451",
        "  - [-] BSE03：102305",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.writeFileSync(
      path.join(store.projectsDir, "p_optics.md"),
      [
        "# 束缚激子光谱分析",
        "<!-- project-meta: created=2026-11-25T14:20 updated=2026-11-25T16:45 archived=false -->",
        "",
        "## 任务大纲",
        "- [-] S2 激子组分分析 <!-- created:2026-11-25 14:22 --> <!-- updated:2026-11-25 16:45 -->",
        ""
      ].join("\n"),
      "utf8"
    );
    store.appendProjectLog("rebuild", "结构4 G0W0 子阶段日志推进到 32%");
    store.appendProjectNote("束缚激子", "### 展宽公式\n\n- [ ] 笔记里的临时待办不应计入大纲总数\n\n$$L(\\omega) = \\frac{\\eta}{\\pi(\\omega^2 + \\eta^2)}$$");
    store.appendProjectLog("p_optics", "确认 Lorentz 展宽系数 eta=0.05 eV");
    const projs = store.listProjects();
    assert.equal(projs.length, 2);
    const rebuildProj = projs.find((p) => p.id === "p_rebuild")!;
    assert.equal(rebuildProj.createdAt, "2026-11-24");
    assert.equal(rebuildProj.totalTodos, 3);
    assert.equal(rebuildProj.doingCount, 1);
    assert.equal(rebuildProj.doneCount, 1);
    assert.equal(rebuildProj.logCount, 1);
    assert.equal(rebuildProj.hasNotes, false);
    assert.equal(rebuildProj.notesChars, 0);
    const opticsProj = projs.find((p) => p.id === "p_optics")!;
    assert.equal(opticsProj.createdAt, "2026-11-25 14:20");
    assert.equal(opticsProj.updatedAt, "2026-11-25 16:45");
    assert.equal(opticsProj.totalTodos, 1);
    assert.equal(opticsProj.doingCount, 1);
    assert.equal(opticsProj.logCount, 1);
    assert.equal(opticsProj.hasNotes, true);
    assert.ok(opticsProj.notesChars > 20);
    const opticsRaw = store.getProject("p_optics").content;
    assert.ok(opticsRaw.indexOf("## 进展手记") < opticsRaw.indexOf("<!-- flownote:notes-start -->"));
    assert.match(store.getProject("rebuild").content, /G0W0 子阶段日志推进到 32%/);

    // 9. v2.0/v2.1.1 Daily Notes isolation (<!-- flownote:day-note -->), getDayFull, appendDailyNote & getChangesSince
    const appendedDaily = store.appendDailyNote(
      "2026-11-22",
      "> [!NOTE] 今日总结\n> 完成了编译验证和党课准备工作。\n\n![光谱图](assets/img_spec_01.png)"
    );
    assert.match(appendedDaily.dailyNote, /今日总结/);
    // Ensure subsequent outline operations NEVER corrupt or swallow dailyNote!
    store.appendNote("2026-11-22", "晚间补记一项实验检查", true);
    store.toggleTodo("2026-11-22", { keyword: "晚间补记", done: true });
    const fullDay = store.getDayFull("2026-11-22");
    assert.ok(fullDay.lines.every((l) => !l.includes("今日总结") && !l.includes("flownote:day-note")));
    assert.match(fullDay.dailyNote || "", /完成了编译验证和党课准备工作/);
    assert.ok(Boolean(fullDay.lastModified));

    // Search hits dailyNote too
    const dailyNoteHits = store.searchNotes("党课准备");
    assert.equal(dailyNoteHits.length, 1);
    assert.match(dailyNoteHits[0].text, /\[随记\]/);

    // getChangesSince captures modified daily & project files with sha256 and referenced assetPaths
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const changes = store.getChangesSince(pastIso);
    const dayChange = changes.find((c) => c.kind === "daily" && c.id === "2026-11-22");
    assert.ok(dayChange);
    assert.equal(dayChange!.sha256.length, 64);
    assert.deepEqual(dayChange!.assetPaths, ["assets/img_spec_01.png"]);
    assert.ok((dayChange!.dailyNoteChars || 0) > 10);
    const projChange = changes.find((c) => c.kind === "project" && c.id === "p_optics");
    assert.ok(projChange);
    assert.equal(projChange!.sha256.length, 64);

    // 10. History log exists and recorded writes
    const histLines = fs.readFileSync(store.historyLogPath, "utf8").trim().split("\n");
    assert.ok(histLines.length >= 11);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
