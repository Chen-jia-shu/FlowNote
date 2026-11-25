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

    // 8. Long-term task projects (tri-state [-] doing / [x] done + progress journal)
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
    store.appendProjectLog("rebuild", "结构4 G0W0 子阶段日志推进到 32%");
    const projs = store.listProjects();
    assert.equal(projs.length, 1);
    assert.equal(projs[0].totalTodos, 3);
    assert.equal(projs[0].doingCount, 1);
    assert.equal(projs[0].doneCount, 1);
    assert.equal(projs[0].logCount, 1);
    assert.match(store.getProject("rebuild").content, /G0W0 子阶段日志推进到 32%/);

    // 9. History log exists and recorded writes
    const histLines = fs.readFileSync(store.historyLogPath, "utf8").trim().split("\n");
    assert.ok(histLines.length >= 9);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
