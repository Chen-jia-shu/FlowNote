import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FlowNoteStore, extractAssetPaths, presentProject } from "./store.js";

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
    const opticsBefore = store.listProjects().find((p) => p.id === "p_optics")!;
    assert.equal(opticsBefore.createdAt, "2026-11-25 14:20");
    assert.equal(opticsBefore.updatedAt, "2026-11-25 16:45");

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
    assert.ok(opticsProj.updatedAt && opticsProj.updatedAt !== "2026-11-25 16:45");
    assert.match(opticsProj.updatedAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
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
    assert.equal(projChange!.archived, false);

    // 10. History log exists and recorded writes
    const histLines = fs.readFileSync(store.historyLogPath, "utf8").trim().split("\n");
    assert.ok(histLines.length >= 11);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.1.6 traceability: task migration provenance, explicit archived & deletions, and standalone asset verification", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-v216-test-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    fs.mkdirSync(store.assetsDir, { recursive: true });

    // 1. ToggleTodo preserves stable <!-- id:... --> and <!-- from:... --> comments
    store.appendNote(
      "2026-11-26",
      "- [ ] S2 102521 光谱收敛复查 <!-- from:daily:2026-11-25 --> <!-- id:task_s2_102521 -->",
      true
    );
    const toggledWithMeta = store.toggleTodo("2026-11-26", { keyword: "102521", done: true });
    assert.match(toggledWithMeta.lineText, /<!-- id:task_s2_102521 -->/);
    assert.match(toggledWithMeta.lineText, /<!-- from:daily:2026-11-25 -->/);
    assert.match(toggledWithMeta.lineText, /<!-- done:\d{4}-\d{2}-\d{2} \d{2}:\d{2} -->/);

    // 2. Task Migration Ledger: 2026-11-25 had 12 lines originally, 11 moved to p_rebuild leaving only 1 meeting line
    store.appendNote("2026-11-25", "- [x] 下午组会讨论 <!-- id:meet_1125 -->", true);
    const migEpoch = Date.now();
    store.recordMigration({
      ts: new Date(migEpoch).toISOString(),
      epochMs: migEpoch,
      action: "move_to_project",
      sourceKind: "daily",
      sourceId: "2026-11-25",
      targetKind: "project",
      targetId: "p_rebuild",
      targetTitle: "Rebuild 构型计算",
      items: [
        {
          id: "task_s2_102521",
          text: "S2 BSE02：102521",
          type: "todo",
          indent: 0,
          done: false,
          doing: true
        },
        {
          id: "task_s0_102305",
          text: "S0 BSE03：102305",
          type: "todo",
          indent: 1,
          done: false
        }
      ]
    });

    const day25 = store.getDayFull("2026-11-25");
    assert.equal(day25.lines.length, 1);
    assert.ok(day25.migratedOut);
    assert.equal(day25.migratedOut!.length, 1);
    assert.equal(day25.migratedOut![0].targetId, "p_rebuild");
    assert.equal(day25.migratedOut![0].items[0].id, "task_s2_102521");

    // Even if a day's file was completely emptied & removed from disk, migratedOut is STILL returned!
    store.recordMigration({
      ts: new Date(migEpoch).toISOString(),
      epochMs: migEpoch,
      action: "promote_to_project",
      sourceKind: "daily",
      sourceId: "2026-11-24",
      targetKind: "project",
      targetId: "p_f1",
      targetTitle: "F1 项目推进",
      items: [{ id: "f1_root", text: "F1 初始方案搭建", type: "todo", indent: 0, done: false }]
    });
    const emptiedDay24 = store.getDayFull("2026-11-24");
    assert.equal(emptiedDay24.exists, false);
    assert.equal(emptiedDay24.migratedOut?.length, 1);
    assert.equal(emptiedDay24.migratedOut![0].targetTitle, "F1 项目推进");

    // 3. Attachment extraction: regular links, spaces in filenames, <angle>, %20, HTML href/src, WikiLinks
    const sampleMd = [
      "![S2 光谱](assets/S2 吸收光谱 01.png)",
      "[原始 CSV 数据](<assets/S2 数据表.csv>)",
      "[编码空格附件](assets/%E5%AE%9E%E9%AA%8C%20%E8%AE%B0%E5%BD%95.pdf)",
      "![[assets/能带图 final.svg|520]]",
      '<a href="./assets/收敛日志 102521.out">下载</a>',
      "[外部链接忽略](https://example.com/assets/not_local.png)"
    ].join("\n");
    const extracted = extractAssetPaths(sampleMd, store.baseDir);
    assert.deepEqual(extracted, [
      "assets/S2 数据表.csv",
      "assets/S2 吸收光谱 01.png",
      "assets/实验 记录.pdf",
      "assets/收敛日志 102521.out",
      "assets/能带图 final.svg"
    ]);

    // 4. Standalone attachment verification + content-replacement fingerprint (bundleSha256) + archived project readability
    const imgRel = "assets/S2 吸收光谱 01.png";
    const csvRel = "assets/S2 数据表.csv";
    const missingRel = "assets/缺失截图 02.png";
    const imgAbs = path.join(store.baseDir, imgRel);
    const csvAbs = path.join(store.baseDir, csvRel);
    fs.writeFileSync(imgAbs, Buffer.from("PNG_V1_BINARY_PAYLOAD", "utf8"));
    fs.writeFileSync(csvAbs, "energy_eV,osc_strength\n1.82,0.45\n", "utf8");

    // Archived project referencing both an existing spaced-name attachment and a missing attachment
    const archProjPath = path.join(store.projectsDir, "p_archived_s2.md");
    fs.writeFileSync(
      archProjPath,
      [
        "# S2 已归档阶段归档页",
        "<!-- project-meta: created=2026-11-20 updated=2026-11-26T10:00 archived=true -->",
        "",
        "## 任务大纲",
        "- [x] S2 102521 归档留存 <!-- id:s2_arch_1 -->",
        "",
        "<!-- flownote:notes-start -->",
        "## 任务笔记",
        "",
        `![S2 光谱](${imgRel})`,
        `[S2 数据表](<${csvRel}>)`,
        `![缺失截图](${missingRel})`,
        ""
      ].join("\n"),
      "utf8"
    );

    const verifyAll = store.verifyAssets();
    assert.equal(verifyAll.totalReferenced, 3);
    assert.equal(verifyAll.okCount, 2);
    assert.equal(verifyAll.missingCount, 1);
    assert.equal(verifyAll.unreadableCount, 0);
    const verifiedImg = verifyAll.items.find((x) => x.path === imgRel)!;
    assert.equal(verifiedImg.exists, true);
    assert.equal(verifiedImg.readable, true);
    assert.equal(verifiedImg.referencedBy[0].archived, true);
    const shaBefore = verifiedImg.sha256!;
    assert.equal(shaBefore.length, 64);

    // Backdate .md file mtime to 10 minutes ago, then replace ONLY the attachment binary content now!
    const tenMinAgo = new Date(Date.now() - 600_000);
    fs.utimesSync(archProjPath, tenMinAgo, tenMinAgo);
    fs.utimesSync(csvAbs, tenMinAgo, tenMinAgo);
    fs.utimesSync(imgAbs, tenMinAgo, tenMinAgo);

    const reportBeforeReplace = store.getChangesReportSince(new Date(Date.now() - 60_000).toISOString());
    assert.equal(
      reportBeforeReplace.items.find((x) => x.id === "p_archived_s2"),
      undefined
    );

    // Capture baseline bundleSha256 from wider window
    const baselineEntry = store
      .getChangesSince(new Date(Date.now() - 3600_000).toISOString())
      .find((x) => x.id === "p_archived_s2")!;
    assert.equal(baselineEntry.archived, true);
    const mdShaBefore = baselineEntry.sha256;
    const bundleBefore = baselineEntry.bundleSha256;

    // Now overwrite imgAbs in-place WITHOUT touching p_archived_s2.md!
    const sinceReplaceIso = new Date(Date.now() - 1000).toISOString();
    fs.writeFileSync(imgAbs, Buffer.from("PNG_V2_REPLACED_SPECTRUM_PAYLOAD", "utf8"));

    const reportAfterReplace = store.getChangesReportSince(sinceReplaceIso);
    const updatedArchProj = reportAfterReplace.items.find((x) => x.id === "p_archived_s2");
    assert.ok(updatedArchProj, "Replacing an attachment must surface the referencing note in getChangesReportSince");
    assert.equal(updatedArchProj!.changeReason, "asset_modified");
    assert.equal(updatedArchProj!.archived, true);
    assert.equal(updatedArchProj!.sha256, mdShaBefore, ".md text sha256 stays unchanged");
    assert.notEqual(updatedArchProj!.bundleSha256, bundleBefore, "bundleSha256 must change when attachment binary changes");

    // Filtering includeArchived: false hides archived projects when caller explicitly asks
    const activeOnly = store.getChangesReportSince(sinceReplaceIso, { includeArchived: false });
    assert.equal(activeOnly.items.find((x) => x.id === "p_archived_s2"), undefined);

    // 5. Deletion Ledger: deleted project & emptied daily file surface in deletedItems
    const delEpoch = Date.now();
    store.recordDeletion({
      ts: new Date(delEpoch).toISOString(),
      epochMs: delEpoch,
      kind: "project",
      id: "proj_obsolete_test",
      title: "已废弃测试长任务",
      reason: "deleted_by_user"
    });
    store.recordDeletion({
      ts: new Date(delEpoch).toISOString(),
      epochMs: delEpoch,
      kind: "daily",
      id: "2026-11-24",
      reason: "emptied"
    });
    const finalReport = store.getChangesReportSince(sinceReplaceIso);
    assert.equal(finalReport.deletedItems.length, 2);
    assert.ok(finalReport.deletedItems.some((d) => d.kind === "project" && d.id === "proj_obsolete_test"));
    assert.ok(finalReport.deletedItems.some((d) => d.kind === "daily" && d.id === "2026-11-24"));
    assert.ok(finalReport.migrations.length >= 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.1.8: getDayFull aggregates Long-Term Task footprints without polluting daily short-task lines", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v218-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
      now.getDate()
    ).padStart(2, "0")}`;

    // 1. Add a short administrative meeting task on today's daily file
    store.appendNote(today, "学院党支部组织生活会 15:00", true);

    // 2. Create a Long-Term Task file with parent/child hierarchy & persisted footprints
    const projId = "proj_f1_rebuild";
    fs.writeFileSync(
      path.join(store.projectsDir, `${projId}.md`),
      [
        "# F1 Rebuild 激子课题",
        "",
        "> 创建: `2026-11-20 10:00` · 状态: `进行中`",
        "",
        "- [ ] Rebuild 体系重算 <!-- id:ln_root -->",
        `  - [x] S2 激发态计算 102521 <!-- id:ln_s2 --> <!-- done:${today} 14:20 -->`,
        "  - [-] S3 BSE 吸收谱提交 <!-- id:ln_s3 -->",
        ""
      ].join("\n"),
      "utf8"
    );

    // Write desktop net-change entry for S3 doing state into .flownote/footprints.json
    fs.writeFileSync(
      store.footprintsPath,
      JSON.stringify(
        {
          [today]: {
            [projId]: {
              projectId: projId,
              projectTitle: "F1 Rebuild 激子课题",
              items: {
                ln_s3: {
                  lineId: "ln_s3",
                  baselineState: "todo",
                  state: "doing",
                  label: "Rebuild 体系重算 › S3 BSE 吸收谱提交",
                  leafText: "S3 BSE 吸收谱提交",
                  ancestorPath: "Rebuild 体系重算",
                  ts: `${today} 16:05`
                }
              }
            }
          }
        },
        null,
        2
      ),
      "utf8"
    );

    // 3. Append a project note via MCP (should also update footprints.json noteUpdate)
    store.appendProjectNote(projId, `### ${today} 21:53 | qchen 环境配置与验收\n已完成双节点并行验证。`);

    const full = store.getDayFull(today);
    // Daily short tasks remain strictly isolated (only the 1 meeting item!)
    assert.equal(full.lines.length, 1);
    assert.ok(full.lines[0].includes("学院党支部组织生活会"));

    // Long-Term Task footprints are cleanly surfaced in projectFootprints
    assert.ok(full.projectFootprints && full.projectFootprints.length === 1);
    const fp = full.projectFootprints[0];
    assert.equal(fp.projectId, projId);
    assert.equal(fp.projectTitle, "F1 Rebuild 激子课题");
    assert.ok(
      fp.items.some(
        (it) => it.state === "done" && it.label.includes("Rebuild 体系重算 › S2 激发态计算 102521")
      )
    );
    assert.ok(
      fp.items.some(
        (it) => it.state === "doing" && it.label.includes("Rebuild 体系重算 › S3 BSE 吸收谱提交")
      )
    );
    assert.ok(fp.noteUpdate && (fp.noteUpdate.heading || "").includes("qchen 环境配置与验收"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.1.10: fixes cross-day duplication & post-completion text edits, footprint-only incremental changes, and deleted-asset incremental detection", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v2110-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    fs.mkdirSync(store.assetsDir, { recursive: true });

    // --- Issue 1: Cross-day duplication & post-completion text-edit false positive ---
    const projId = "proj_yambo_530";
    fs.writeFileSync(
      path.join(store.projectsDir, `${projId}.md`),
      [
        "<!-- project-meta:created=2026-11-20T09:00 updated=2026-11-29T15:30 archived=false -->",
        "# 软件安装和学习Qe+Yambo+Lumen",
        "",
        // Task A: created on 11-28, updated to doing [-] on 11-29 -> MUST NOT show 11-29's doing state on 11-28!
        "- [-] GW 生产规模测试 <!-- id:ln_gw --> <!-- created:2026-11-28 10:15 --> <!-- updated:2026-11-29 14:20 --> <!-- doing:2026-11-29 14:20 -->",
        // Legacy Task B (no `doing:` comment): created 11-28, updated 11-29 -> still MUST NOT duplicate onto 11-28!
        "- [-] BSE 宽窗口验证 <!-- id:ln_bse --> <!-- created:2026-11-28 11:00 --> <!-- updated:2026-11-29 14:25 -->",
        // Task C: completed on 11-25, text edited on 11-29 (e.g. fixing 103292/103293 job IDs) -> MUST NOT count as done on 11-29!
        "- [x] 安装 CPU 编译版 103292 <!-- id:ln_cpu --> <!-- created:2026-11-24 09:00 --> <!-- updated:2026-11-29 15:30 --> <!-- done:2026-11-25 20:10 -->",
        // Task D: doing since 11-26, text edited on 11-29 -> MUST NOT count as newly doing on 11-29!
        "- [-] 排队脚本核对 <!-- id:ln_script --> <!-- created:2026-11-26 09:00 --> <!-- updated:2026-11-29 15:30 --> <!-- doing:2026-11-26 10:00 -->",
        "",
        "<!-- flownote:notes-start -->",
        "## 任务笔记",
        "",
        "![测试谱图](assets/test_spec.png)",
        ""
      ].join("\n"),
      "utf8"
    );
    const specAssetPath = path.join(store.assetsDir, "test_spec.png");
    fs.writeFileSync(specAssetPath, Buffer.from("PNG_INITIAL_DATA"));

    const day28 = store.getDayFull("2026-11-28");
    const day29 = store.getDayFull("2026-11-29");
    const day25 = store.getDayFull("2026-11-25");

    // 11-28 has NO doing items leaked from 11-29
    assert.equal(day28.projectFootprints ?? undefined, undefined);

    // 11-25 still accurately records Task C's completion
    assert.ok(day25.projectFootprints && day25.projectFootprints.length === 1);
    assert.equal(day25.projectFootprints[0].items.length, 1);
    assert.equal(day25.projectFootprints[0].items[0].lineId, "ln_cpu");

    // 11-29 ONLY contains ln_gw and ln_bse (doing on 11-29), NOT ln_cpu (done 11-25) and NOT ln_script (doing 11-26)!
    assert.ok(day29.projectFootprints && day29.projectFootprints.length === 1);
    const day29Ids = day29.projectFootprints[0].items.map((i) => i.lineId);
    assert.deepEqual(day29Ids, ["ln_gw", "ln_bse"]);

    // --- Issue 2: Footprint-only update (without touching daily/*.md or projects/*.md) triggers get_changes_since ---
    await new Promise((r) => setTimeout(r, 25));
    const sinceFootprintIso = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 25));

    const nowMs = Date.now();
    fs.writeFileSync(
      store.footprintsPath,
      JSON.stringify(
        {
          "2026-11-29": {
            [projId]: {
              projectId: projId,
              projectTitle: "软件安装和学习Qe+Yambo+Lumen",
              updatedAtMs: nowMs,
              items: {
                ln_gw: {
                  lineId: "ln_gw",
                  baselineState: "doing",
                  state: "done",
                  label: "GW 生产规模测试",
                  leafText: "GW 生产规模测试",
                  ts: "2026-11-29 15:45",
                  updatedAtMs: nowMs
                }
              }
            }
          }
        },
        null,
        2
      ),
      "utf8"
    );

    const fpReport = store.getChangesReportSince(sinceFootprintIso);
    const fpDailyEntry = fpReport.items.find((it) => it.kind === "daily" && it.id === "2026-11-29");
    assert.ok(fpDailyEntry, "Expected daily 2026-11-29 to be reported when footprints.json changes");
    assert.equal(fpDailyEntry.changeReason, "project_footprint");
    assert.ok(fpDailyEntry.projectFootprints && fpDailyEntry.projectFootprints.length === 1);

    // --- Issue 3: Deleting an asset file without editing Markdown text triggers get_changes_since ---
    const bundleBeforeDelete = store
      .getChangesReportSince("2026-11-20T00:00:00Z")
      .items.find((it) => it.kind === "project" && it.id === projId)?.bundleSha256;
    assert.ok(bundleBeforeDelete);

    await new Promise((r) => setTimeout(r, 25));
    const sinceDeleteAssetIso = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 25));

    // Delete ONLY the image file on disk; leave `proj_yambo_530.md` completely untouched!
    fs.unlinkSync(specAssetPath);

    const delAssetReport = store.getChangesReportSince(sinceDeleteAssetIso);
    const projAfterDelete = delAssetReport.items.find(
      (it) => it.kind === "project" && it.id === projId
    );
    assert.ok(
      projAfterDelete,
      "Expected project to be reported in get_changes_since when referenced asset is deleted"
    );
    assert.equal(projAfterDelete.changeReason, "asset_missing");
    assert.equal(projAfterDelete.assets[0].exists, false);
    assert.notEqual(projAfterDelete.bundleSha256, bundleBeforeDelete);

    // Repeated call with same since_iso remains idempotent
    const delAssetReportRepeat = store.getChangesReportSince(sinceDeleteAssetIso);
    assert.ok(
      delAssetReportRepeat.items.some(
        (it) => it.kind === "project" && it.id === projId && it.changeReason === "asset_missing"
      )
    );

    // Cold-start test: even in a brand-new directory with NO prior asset-index.json, deleting an asset after since_iso is caught!
    const coldDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-cold-asset-"));
    try {
      const coldStore = new FlowNoteStore(coldDir);
      fs.mkdirSync(coldStore.assetsDir, { recursive: true });
      const coldImg = path.join(coldStore.assetsDir, "cold_band.png");
      fs.writeFileSync(coldImg, Buffer.from("COLD_IMG_DATA"));
      fs.writeFileSync(
        path.join(coldStore.dailyDir, "2026-11-28.md"),
        "- [x] 能带检查\n\n<!-- flownote:day-note -->\n## 当日随记\n\n![band](assets/cold_band.png)\n",
        "utf8"
      );
      await new Promise((r) => setTimeout(r, 25));
      const coldSince = new Date().toISOString();
      await new Promise((r) => setTimeout(r, 25));
      fs.unlinkSync(coldImg);

      const coldReport = coldStore.getChangesReportSince(coldSince);
      const coldDaily = coldReport.items.find(
        (it) => it.kind === "daily" && it.id === "2026-11-28"
      );
      assert.ok(coldDaily, "Cold-start asset deletion must also surface in getChangesReportSince");
      assert.equal(coldDaily.changeReason, "asset_missing");
    } finally {
      fs.rmSync(coldDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.2.0: ordered project headings (1. ...) do not inflate todo counts and preserve parent breadcrumbs", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v220-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "proj_cluster_skills";
    const today = "2026-11-29";
    fs.writeFileSync(
      path.join(store.projectsDir, `${projId}.md`),
      [
        "# 集群使用技能拓展",
        "<!-- project-meta: created=2026-11-29T09:00 archived=false rootMode=numbered numStyle=chinese -->",
        "",
        "## 任务大纲",
        "1. copy文件脚本 <!-- id:h_copy --> <!-- num:chinese -->",
        "  - [x] /home/qchen/cjs/transfer.sh <!-- id:t_script --> <!-- created:2026-11-29 09:10 --> <!-- done:2026-11-29 10:15 -->",
        "  - [ ] 补写批量同步参数说明 <!-- id:t_doc --> <!-- created:2026-11-29 09:12 -->",
        "2. 远程监控脚本 <!-- id:h_mon --> <!-- num:chinese -->",
        ""
      ].join("\n"),
      "utf8"
    );

    const projects = store.listProjects(true);
    const skillProj = projects.find((p) => p.id === projId);
    assert.ok(skillProj, "Project should be listed");
    // Ordered headings must NOT count as todos (only the 2 child checkboxes count)
    assert.equal(skillProj.totalTodos, 2);
    assert.equal(skillProj.doneCount, 1);

    const full = store.getDayFull(today);
    assert.ok(full.projectFootprints && full.projectFootprints.length === 1);
    const fp = full.projectFootprints[0];
    assert.equal(fp.items.length, 1);
    assert.equal(fp.items[0].lineId, "t_script");
    assert.equal(fp.items[0].label, "copy文件脚本 › /home/qchen/cjs/transfer.sh");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.3.0: Topic (课题) metadata, child task aggregation, and getDayFull topic attribution", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v230-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const topicId = "p_topic_exciton";
    const taskId = "p_task_band";
    const today = "2026-11-29";

    fs.writeFileSync(
      path.join(store.projectsDir, `${topicId}.md`),
      [
        "# 激子体系主线研究",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false kind=topic color=#3f8f63 -->",
        "",
        "## 任务大纲",
        ""
      ].join("\n"),
      "utf8"
    );

    fs.writeFileSync(
      path.join(store.projectsDir, `${taskId}.md`),
      [
        "# 能带窗口扩宽的计算",
        `<!-- project-meta: created=2026-11-28T10:00 archived=false topic=${topicId} -->`,
        "",
        "## 任务大纲",
        "- [x] GW 宽窗口收敛测试 <!-- id:ln_gw --> <!-- created:2026-11-29 09:00 --> <!-- done:2026-11-29 11:00 -->",
        "- [ ] BSE 吸收谱提交 <!-- id:ln_bse --> <!-- created:2026-11-29 09:05 -->",
        ""
      ].join("\n"),
      "utf8"
    );

    const all = store.listProjects(true);
    const topic = all.find((p) => p.id === topicId);
    const task = all.find((p) => p.id === taskId);
    assert.ok(topic && task, "Both Topic and child Long-Term Task should be listed");
    assert.equal(topic.kind, "topic");
    assert.equal(topic.color, "#3f8f63");
    assert.equal(topic.childTaskCount, 1);
    assert.equal(topic.totalTodos, 2);
    assert.equal(topic.doneCount, 1);
    assert.equal(task.topicId, topicId);
    assert.equal(task.topicTitle, "激子体系主线研究");

    const full = store.getDayFull(today);
    assert.ok(full.projectFootprints && full.projectFootprints.length === 1);
    assert.equal(full.projectFootprints[0].projectId, taskId);
    assert.equal(full.projectFootprints[0].topicId, topicId);
    assert.equal(full.projectFootprints[0].topicTitle, "激子体系主线研究");
    assert.equal(full.projectFootprints[0].topicColor, "#3f8f63");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.3.3: historical footprints preserve snapshot labels after rename, and prose mentioning dates never triggers fake noteUpdate", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v233-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "proj_hist_guard";

    // Project file with renamed line on 11-30 AND old notes (mtime 11-27) whose prose mentions 2026-11-29 / 11.29 / 11月29日
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    fs.writeFileSync(
      projPath,
      [
        "# 新课题名（30日改名后）",
        "<!-- project-meta: created=2026-11-25T10:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [ ] 新父分组 <!-- id:ln_parent -->",
        "  - [x] S1 上层作业 103652（30日已改新名） <!-- id:ln_item --> <!-- created:2026-11-29 10:00 --> <!-- done:2026-11-29 18:30 --> <!-- updated:2026-11-30 09:15 -->",
        "",
        "## 任务笔记",
        "参考 2026-11-29 的参数设置，以及 11.29 和 11月29日 的集群日志对比。",
        "- 计划把 2026-11-29 算完的数据统一整理",
        "> 引用 2026-11-29 的原始输入文件",
        "```text",
        "### 2026-11-29 10:00 | 代码块里的假标题也不应触发",
        "```",
        ""
      ].join("\n"),
      "utf8"
    );
    const oldMtime = new Date("2026-11-27T12:00:00Z");
    fs.utimesSync(projPath, oldMtime, oldMtime);

    // Persisted 2026-11-29 footprint captured the original name & ancestry at event time (no noteUpdate on 11-29!)
    fs.writeFileSync(
      store.footprintsPath,
      JSON.stringify(
        {
          "2026-11-29": {
            [projId]: {
              projectId: projId,
              projectTitle: "旧课题名（29日当时）",
              items: {
                ln_item: {
                  lineId: "ln_item",
                  baselineState: "todo",
                  state: "done",
                  label: "旧父分组 › S1 上层作业 104652（29日旧名）",
                  leafText: "S1 上层作业 104652（29日旧名）",
                  ancestorPath: "旧父分组",
                  ts: "2026-11-29 18:30"
                }
              }
            }
          }
        },
        null,
        2
      ),
      "utf8"
    );

    const day29 = store.getDayProjectFootprints("2026-11-29");
    assert.equal(day29.length, 1);
    assert.equal(day29[0].projectTitle, "旧课题名（29日当时）");
    assert.equal(day29[0].currentProjectTitle, "新课题名（30日改名后）");
    assert.equal(day29[0].items.length, 1);
    assert.equal(day29[0].items[0].label, "旧父分组 › S1 上层作业 104652（29日旧名）");
    assert.equal(day29[0].items[0].leafText, "S1 上层作业 104652（29日旧名）");
    assert.equal(day29[0].items[0].ancestorPath, "旧父分组");
    assert.equal(day29[0].items[0].currentLabel, "新父分组 › S1 上层作业 103652（30日已改新名）");
    assert.equal(day29[0].items[0].ts, "2026-11-29 18:30");

    // Prose / bullet / blockquote / fenced code mentioning 2026-11-29 MUST NOT produce a fake noteUpdate
    assert.equal(day29[0].noteUpdate, undefined);

    // Explicit dated Markdown heading (legacy note fallback) SHOULD still be recognized cleanly
    const projExplicitId = "proj_explicit_heading";
    fs.writeFileSync(
      path.join(store.projectsDir, `${projExplicitId}.md`),
      [
        "# 显式带日期标题旧笔记",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务笔记",
        "### 2026-11-29 21:53 | 集群参数验收结论",
        "正文内容。",
        ""
      ].join("\n"),
      "utf8"
    );
    const day29WithHeading = store.getDayProjectFootprints("2026-11-29");
    const explicitSummary = day29WithHeading.find((g) => g.projectId === projExplicitId);
    assert.ok(explicitSummary?.noteUpdate, "Explicit dated Markdown heading should still be detected");
    assert.equal(explicitSummary.noteUpdate?.source, "dated_heading");
    assert.equal(explicitSummary.noteUpdate?.ts, "2026-11-29 21:53");
    assert.equal(explicitSummary.noteUpdate?.heading, "集群参数验收结论");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.3.4: detects old-mtime asset byte edits and old-mtime restorations past missing cursor, and ignores tilde code fences", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v234-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    fs.mkdirSync(store.assetsDir, { recursive: true });
    const pngPath = path.join(store.assetsDir, "sample.png");
    const pdfPath = path.join(store.assetsDir, "report.pdf");
    const oldTime = new Date("2026-11-20T08:00:00Z");

    fs.writeFileSync(pngPath, Buffer.from("PNG_BYTES_V1_0001"));
    fs.writeFileSync(pdfPath, Buffer.from("PDF_BYTES_ORIG_01"));
    fs.utimesSync(pngPath, oldTime, oldTime);
    fs.utimesSync(pdfPath, oldTime, oldTime);

    const projId = "proj_asset_edge";
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    fs.writeFileSync(
      projPath,
      [
        "# 附件与波浪号围栏测试",
        "<!-- project-meta: created=2026-11-20T08:00 archived=false -->",
        "",
        "## 任务笔记",
        "![图1](assets/sample.png)",
        "[报告](assets/report.pdf)",
        "~~~markdown",
        "### 2026-11-29 10:00 | 波浪号代码块里的假标题不应触发",
        "~~~",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, oldTime, oldTime);

    // 1. Tilde code fence MUST NOT trigger fake noteUpdate
    const day29 = store.getDayProjectFootprints("2026-11-29");
    assert.equal(day29.find((g) => g.projectId === projId), undefined);

    // 2. Cold scan to build asset index
    const initScan = store.getChangesReportSince("2026-11-19T00:00:00Z");
    const initEntry = initScan.items.find((x) => x.kind === "project" && x.id === projId);
    assert.ok(initEntry, "Initial scan should index project assets");
    const origPngSha = initEntry.assets?.find((a) => a.path.endsWith("sample.png"))?.sha256;
    assert.ok(origPngSha);

    // Advance cursor past initial scan
    const cursorAfterInit = new Date(Date.now() + 5).toISOString();
    while (Date.now() < new Date(cursorAfterInit).getTime() + 10) {
      // ensure wall clock advances past cursor
    }

    // 3. Modify PNG bytes with SAME byte length AND restore OLD mtime
    fs.writeFileSync(pngPath, Buffer.from("PNG_BYTES_V2_9999"));
    fs.utimesSync(pngPath, oldTime, oldTime);

    const afterByteEdit = store.getChangesReportSince(cursorAfterInit);
    const editedEntry = afterByteEdit.items.find((x) => x.kind === "project" && x.id === projId);
    assert.ok(editedEntry, "Same-size old-mtime asset byte edit MUST surface in incremental changes");
    assert.equal(editedEntry.changeReason, "asset_modified");
    const newPngSha = editedEntry.assets?.find((a) => a.path.endsWith("sample.png"))?.sha256;
    assert.notEqual(newPngSha, origPngSha);

    // 4. Delete PDF -> observe asset_missing -> poll past missing cursor -> restore PDF with OLD mtime
    const cursorBeforeDelete = new Date(Date.now() + 5).toISOString();
    while (Date.now() < new Date(cursorBeforeDelete).getTime() + 10) {
      // advance clock
    }
    fs.unlinkSync(pdfPath);
    const afterDelete = store.getChangesReportSince(cursorBeforeDelete);
    const deletedEntry = afterDelete.items.find((x) => x.kind === "project" && x.id === projId);
    assert.ok(deletedEntry, "Deleted PDF should surface as asset_missing");
    assert.equal(deletedEntry.changeReason, "asset_missing");

    // Advance cursor strictly past the missing event timestamp
    const cursorAfterMissing = new Date(new Date(deletedEntry.lastModified).getTime() + 10).toISOString();
    while (Date.now() < new Date(cursorAfterMissing).getTime() + 10) {
      // advance clock
    }

    // Restore PDF with its ORIGINAL OLD mtime
    fs.writeFileSync(pdfPath, Buffer.from("PDF_BYTES_ORIG_01"));
    fs.utimesSync(pdfPath, oldTime, oldTime);

    const afterRestore = store.getChangesReportSince(cursorAfterMissing);
    const restoredEntry = afterRestore.items.find((x) => x.kind === "project" && x.id === projId);
    assert.ok(restoredEntry, "Restored PDF with old mtime past missing cursor MUST surface in incremental changes");
    assert.equal(restoredEntry.changeReason, "asset_modified");
    const restoredPdf = restoredEntry.assets?.find((a) => a.path.endsWith("report.pdf"));
    assert.equal(restoredPdf?.exists, true);
    assert.equal(restoredPdf?.readable, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.3.5: full verify_assets never eats get_changes_since events, unrelated project edits do not re-emit old dates, and re-entered old tasks are not labeled newly added", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v235-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    fs.mkdirSync(store.assetsDir, { recursive: true });
    const oldTime = new Date("2026-11-20T08:00:00Z");

    // 1. Setup daily note with attachment for verify_assets -> get_changes_since test
    const pngPath = path.join(store.assetsDir, "chart.png");
    fs.writeFileSync(pngPath, Buffer.from("CHART_V1_123456"));
    fs.utimesSync(pngPath, oldTime, oldTime);
    const notePath = path.join(store.dailyDir, "2026-11-25.md");
    fs.writeFileSync(notePath, "- [x] 核对图表 ![图](assets/chart.png)\n", "utf8");
    fs.utimesSync(notePath, oldTime, oldTime);

    // Cold scan to build index
    const init = store.getChangesReportSince("2026-11-19T00:00:00Z");
    assert.ok(init.items.some((x) => x.kind === "daily" && x.id === "2026-11-25"));

    const cursor1 = new Date(Date.now() + 5).toISOString();
    while (Date.now() < new Date(cursor1).getTime() + 10) {
      // advance clock
    }

    // Replace bytes keeping same size & OLD mtime, then run FULL verify_assets FIRST!
    fs.writeFileSync(pngPath, Buffer.from("CHART_V2_654321"));
    fs.utimesSync(pngPath, oldTime, oldTime);
    const verifyRes1 = store.verifyAssets();
    assert.equal(verifyRes1.okCount, 1);

    // Subsequent get_changes_since MUST STILL report asset_modified!
    const afterVerifyEdit = store.getChangesReportSince(cursor1);
    const editedDaily = afterVerifyEdit.items.find((x) => x.kind === "daily" && x.id === "2026-11-25");
    assert.ok(editedDaily, "Full verify_assets before get_changes_since MUST NOT eat old-mtime byte edit");
    assert.equal(editedDaily.changeReason, "asset_modified");

    // Delete asset -> observe asset_missing -> advance cursor -> restore with OLD mtime -> FULL verify_assets -> get_changes_since
    const cursorBeforeDel = new Date(Date.now() + 5).toISOString();
    while (Date.now() < new Date(cursorBeforeDel).getTime() + 10) {
      // advance clock
    }
    fs.unlinkSync(pngPath);
    const afterDel = store.getChangesReportSince(cursorBeforeDel);
    const delDaily = afterDel.items.find((x) => x.kind === "daily" && x.id === "2026-11-25");
    assert.ok(delDaily && delDaily.changeReason === "asset_missing");

    const cursorAfterDel = new Date(new Date(delDaily.lastModified).getTime() + 10).toISOString();
    while (Date.now() < new Date(cursorAfterDel).getTime() + 10) {
      // advance clock
    }
    fs.writeFileSync(pngPath, Buffer.from("CHART_V2_654321"));
    fs.utimesSync(pngPath, oldTime, oldTime);

    // Run FULL verify_assets FIRST!
    const verifyRes2 = store.verifyAssets();
    assert.equal(verifyRes2.okCount, 1);

    // Subsequent get_changes_since MUST STILL report the restoration!
    const afterVerifyRestore = store.getChangesReportSince(cursorAfterDel);
    const restoredDaily = afterVerifyRestore.items.find((x) => x.kind === "daily" && x.id === "2026-11-25");
    assert.ok(restoredDaily, "Full verify_assets before get_changes_since MUST NOT eat old-mtime restoration");
    assert.equal(restoredDaily.changeReason, "asset_modified");

    // 2. Unrelated project note edit on Dec 2 MUST NOT re-emit unchanged Dec 1 11:00 completed task when cursor is Dec 1 21:24
    const projId = "proj_no_reemit";
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    const dec1DoneTime = new Date(2026, 11, 1, 11, 0, 0);
    const dec1Cursor = new Date(2026, 11, 1, 21, 24, 0);
    const dec2EditTime = new Date(2026, 11, 2, 19, 3, 0);

    const dec1DailyPath = path.join(store.dailyDir, "2026-12-01.md");
    fs.writeFileSync(dec1DailyPath, "- [x] 昨日例会\n", "utf8");
    fs.utimesSync(dec1DailyPath, dec1DoneTime, dec1DoneTime);

    fs.writeFileSync(
      projPath,
      [
        "# 无关编辑防重报测试",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [x] 12月1日上午已完成旧任务 <!-- id:ln_dec1 --> <!-- created:2026-11-24 21:02 --> <!-- done:2026-12-01 11:00 -->",
        "- [ ] 11月24日创建的旧任务 <!-- id:ln_old_reenter --> <!-- created:2026-11-24 21:02 -->",
        "",
        "## 任务笔记",
        "12月2日补充一段与旧任务无关的笔记。",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, dec2EditTime, dec2EditTime);

    const changesSinceDec1Night = store.getChangesReportSince(dec1Cursor.toISOString());
    assert.ok(
      changesSinceDec1Night.items.some((x) => x.kind === "project" && x.id === projId),
      "Modified project itself should be returned"
    );
    assert.equal(
      changesSinceDec1Night.items.find((x) => x.kind === "daily" && x.id === "2026-12-01"),
      undefined,
      "Unrelated project edit on Dec 2 MUST NOT re-emit unchanged Dec 1 daily entry"
    );

    // 3. Old task (created 2026-11-24) re-entering 2026-12-02 footprint MUST be marked isReentered, not isNewlyAdded
    fs.writeFileSync(
      store.footprintsPath,
      JSON.stringify(
        {
          "2026-12-02": {
            [projId]: {
              projectId: projId,
              projectTitle: "无关编辑防重报测试",
              items: {
                ln_old_reenter: {
                  lineId: "ln_old_reenter",
                  baselineState: "absent",
                  state: "todo",
                  label: "11月24日创建的旧任务",
                  leafText: "11月24日创建的旧任务",
                  ts: "2026-12-02 20:37",
                  updatedAtMs: dec2EditTime.getTime()
                }
              }
            }
          }
        },
        null,
        2
      ),
      "utf8"
    );
    const dec2Fps = store.getDayProjectFootprints("2026-12-02");
    const reenteredItem = dec2Fps.find((g) => g.projectId === projId)?.items.find((i) => i.lineId === "ln_old_reenter");
    assert.ok(reenteredItem, "Re-entered item should appear in Dec 2 footprints");
    assert.equal(reenteredItem.isNewlyAdded, false);
    assert.equal(reenteredItem.isReentered, true);
    assert.equal(reenteredItem.createdAt, "2026-11-24 21:02");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.3.8: direct Markdown backfill of old-date task emits daily incremental entry while unrelated edit does not, and removing live line preserves historical isReentered", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v238-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "proj_backfill_reenter";
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    const dec2DailyPath = path.join(store.dailyDir, "2026-12-02.md");

    const dec2Morning = new Date(2026, 11, 2, 10, 0, 0);
    const dec2Cursor = new Date(2026, 11, 2, 20, 41, 0);
    const dec3Edit1 = new Date(2026, 11, 3, 10, 0, 0);
    const dec3Edit2 = new Date(2026, 11, 3, 19, 30, 0);

    // 1. Setup initial Dec 2 daily & project, then seed digest index via cold scan
    fs.writeFileSync(dec2DailyPath, "- [x] 12月2日日常记录\n", "utf8");
    fs.utimesSync(dec2DailyPath, dec2Morning, dec2Morning);

    fs.writeFileSync(
      projPath,
      [
        "# 回填与历史重纳测试",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [x] 12月2日已完成原任务 <!-- id:ln_orig --> <!-- created:2026-11-24 21:02 --> <!-- done:2026-12-02 10:00 -->",
        "- [ ] 11月24日旧任务（待重纳） <!-- id:ln_legacy_reenter --> <!-- created:2026-11-24 21:02 -->",
        "",
        "## 任务笔记",
        "初始笔记。",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, dec2Morning, dec2Morning);

    // Seed footprint digest index (baseline before Dec 2 20:41 cursor)
    const baseline = store.getChangesReportSince("2026-11-01T00:00:00Z");
    assert.ok(baseline.items.some((x) => x.kind === "project" && x.id === projId));

    // Control 1: Unrelated prose edit on Dec 3 MUST NOT re-emit 2026-12-02!
    fs.writeFileSync(
      projPath,
      [
        "# 回填与历史重纳测试",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [x] 12月2日已完成原任务 <!-- id:ln_orig --> <!-- created:2026-11-24 21:02 --> <!-- done:2026-12-02 10:00 -->",
        "- [ ] 11月24日旧任务（待重纳） <!-- id:ln_legacy_reenter --> <!-- created:2026-11-24 21:02 -->",
        "",
        "## 任务笔记",
        "初始笔记。",
        "12月3日补充无关文字，旧任务行未改动。",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, dec3Edit1, dec3Edit1);

    const afterUnrelated = store.getChangesReportSince(dec2Cursor.toISOString());
    assert.ok(afterUnrelated.items.some((x) => x.kind === "project" && x.id === projId));
    assert.equal(
      afterUnrelated.items.find((x) => x.kind === "daily" && x.id === "2026-12-02"),
      undefined,
      "Unrelated project edit on Dec 3 MUST NOT emit unchanged 2026-12-02"
    );

    // Control 2: Real direct Markdown backfill on Dec 3 for 2026-12-02 12:00 (no footprints.json event, daily/2026-12-02.md untouched)
    fs.writeFileSync(
      projPath,
      [
        "# 回填与历史重纳测试",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [x] 12月2日已完成原任务 <!-- id:ln_orig --> <!-- created:2026-11-24 21:02 --> <!-- done:2026-12-02 10:00 -->",
        "- [x] 12月3日补录的12月2日回填任务 <!-- id:ln_backfill --> <!-- created:2026-12-02 11:30 --> <!-- done:2026-12-02 12:00 -->",
        "- [ ] 11月24日旧任务（待重纳） <!-- id:ln_legacy_reenter --> <!-- created:2026-11-24 21:02 -->",
        "",
        "## 任务笔记",
        "初始笔记。",
        "12月3日补充无关文字，旧任务行未改动。",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, dec3Edit2, dec3Edit2);

    const afterBackfill = store.getChangesReportSince(dec2Cursor.toISOString());
    const dec2Entry = afterBackfill.items.find((x) => x.kind === "daily" && x.id === "2026-12-02");
    assert.ok(dec2Entry, "Direct Markdown backfill for 2026-12-02 MUST emit daily 2026-12-02 in get_changes_since");
    assert.equal(dec2Entry.changeReason, "project_footprint");
    const backfilledItem = dec2Entry.projectFootprints
      ?.find((g) => g.projectId === projId)
      ?.items.find((i) => i.lineId === "ln_backfill");
    assert.ok(backfilledItem, "Backfilled item should appear inside 2026-12-02 projectFootprints");
    assert.equal(backfilledItem.ts, "2026-12-02 12:00");

    // 2. Removing the live line from project .md MUST NOT flip a re-entered historical task back to isNewlyAdded
    fs.writeFileSync(
      store.footprintsPath,
      JSON.stringify(
        {
          "2026-12-02": {
            [projId]: {
              projectId: projId,
              projectTitle: "回填与历史重纳测试",
              items: {
                // Case A: v2.3.8 native persisted snapshot with createdAt & isReentered
                ln_native_reenter: {
                  lineId: "ln_native_reenter",
                  baselineState: "absent",
                  state: "todo",
                  label: "11月24日旧任务（原生快照）",
                  leafText: "11月24日旧任务（原生快照）",
                  ts: "2026-12-02 20:37",
                  createdAt: "2026-11-24 21:02",
                  isReentered: true,
                  updatedAtMs: dec2Cursor.getTime()
                },
                // Case B: legacy v2.3.7 snapshot without fp.createdAt/isReentered, relying on indexed lineCreatedAt
                ln_legacy_reenter: {
                  lineId: "ln_legacy_reenter",
                  baselineState: "absent",
                  state: "todo",
                  label: "11月24日旧任务（待重纳）",
                  leafText: "11月24日旧任务（待重纳）",
                  ts: "2026-12-02 20:37",
                  updatedAtMs: dec2Cursor.getTime()
                }
              }
            }
          }
        },
        null,
        2
      ),
      "utf8"
    );

    // Delete BOTH live lines from the project .md (keeping the project and footprints.json intact)
    fs.writeFileSync(
      projPath,
      [
        "# 回填与历史重纳测试",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [x] 12月2日已完成原任务 <!-- id:ln_orig --> <!-- created:2026-11-24 21:02 --> <!-- done:2026-12-02 10:00 -->",
        "",
        "## 任务笔记",
        "已移除旧任务当前行。",
        ""
      ].join("\n"),
      "utf8"
    );

    const dec2AfterDelete = store.getDayProjectFootprints("2026-12-02");
    const group = dec2AfterDelete.find((g) => g.projectId === projId);
    assert.ok(group);

    const nativeItem = group.items.find((i) => i.lineId === "ln_native_reenter");
    assert.ok(nativeItem);
    assert.equal(nativeItem.isNewlyAdded, false, "Native persisted snapshot must stay isNewlyAdded=false after live line removal");
    assert.equal(nativeItem.isReentered, true);
    assert.equal(nativeItem.createdAt, "2026-11-24 21:02");

    const legacyItem = group.items.find((i) => i.lineId === "ln_legacy_reenter");
    assert.ok(legacyItem);
    assert.equal(legacyItem.isNewlyAdded, false, "Legacy snapshot backed by digest index must also stay isNewlyAdded=false after live line removal");
    assert.equal(legacyItem.isReentered, true);
    assert.equal(legacyItem.createdAt, "2026-11-24 21:02");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.6.5: paired digest check — editing only `updated` on done task never re-emits old date, while editing visible footprint does", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v265-upd-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "p_upd_noise";
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    const dec3Done = new Date("2026-12-03T11:05:00+08:00");
    const cursorAfterDec3 = new Date("2026-12-03T20:23:00+08:00");
    const dec4Edit1 = new Date("2026-12-04T21:40:00+08:00");
    const dec4Edit2 = new Date("2026-12-04T21:45:00+08:00");

    fs.writeFileSync(
      projPath,
      [
        "# 更新时间去噪测试",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [x] 12月3日已完成旧任务 <!-- id:ln_done --> <!-- created:2026-12-01 09:00 --> <!-- done:2026-12-03 11:00 --> <!-- updated:2026-12-03 11:01 -->",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, dec3Done, dec3Done);

    // Seed v2 digest index
    const seed = store.getChangesReportSince(cursorAfterDec3.toISOString());
    assert.equal(seed.items.length, 0);

    // 1. Change ONLY `updated` comment on the already-done Dec 3 task
    fs.writeFileSync(
      projPath,
      [
        "# 更新时间去噪测试",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [x] 12月3日已完成旧任务 <!-- id:ln_done --> <!-- created:2026-12-01 09:00 --> <!-- done:2026-12-03 11:00 --> <!-- updated:2026-12-04 21:40 -->",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, dec4Edit1, dec4Edit1);

    // Check twice with the same overlapping cursor — neither call may falsely emit 2026-12-03
    for (let pass = 0; pass < 2; pass++) {
      const report = store.getChangesReportSince(cursorAfterDec3.toISOString());
      assert.ok(report.items.some((x) => x.kind === "project" && x.id === projId));
      assert.equal(
        report.items.find((x) => x.kind === "daily" && x.id === "2026-12-03"),
        undefined,
        `Pass ${pass + 1}: editing only <!-- updated:... --> on a done task MUST NOT re-emit 2026-12-03`
      );
    }

    // 2. Paired control: now edit visible title of that same Dec 3 task -> MUST emit 2026-12-03
    fs.writeFileSync(
      projPath,
      [
        "# 更新时间去噪测试",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [x] 12月3日已完成旧任务（补充结论） <!-- id:ln_done --> <!-- created:2026-12-01 09:00 --> <!-- done:2026-12-03 11:00 --> <!-- updated:2026-12-04 21:45 -->",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, dec4Edit2, dec4Edit2);

    const visibleReport = store.getChangesReportSince(cursorAfterDec3.toISOString());
    const dec3Entry = visibleReport.items.find((x) => x.kind === "daily" && x.id === "2026-12-03");
    assert.ok(dec3Entry, "Editing visible title of Dec 3 task MUST emit 2026-12-03 project_footprint");
    assert.equal(dec3Entry.changeReason, "project_footprint");
    assert.equal(dec3Entry.projectFootprintCount, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.6.5: clearing last fallback footprint emits repeatable tombstone both with and without daily/*.md, and recovers on re-backfill", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v265-clear-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "p_clear_tombstone";
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    const dec1DailyPath = path.join(store.dailyDir, "2026-12-01.md");

    const seedTime = new Date("2026-12-02T10:00:00+08:00");
    const cursorTime = new Date("2026-12-03T10:00:00+08:00");
    const clearTime = new Date("2026-12-04T10:00:00+08:00");
    const refillTime = new Date("2026-12-04T11:00:00+08:00");

    // 2026-12-01 HAS a physical daily/*.md file; 2026-12-02 has NO physical daily/*.md file (pure project footprint)
    fs.writeFileSync(dec1DailyPath, "- [x] 日常记录\n", "utf8");
    fs.utimesSync(dec1DailyPath, seedTime, seedTime);

    fs.writeFileSync(
      projPath,
      [
        "# 清空墓碑测试",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [x] 12月1日唯一足迹 <!-- id:ln_d1 --> <!-- done:2026-12-01 14:00 -->",
        "- [x] 12月2日唯一足迹（无日文件） <!-- id:ln_d2 --> <!-- done:2026-12-02 15:00 -->",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, seedTime, seedTime);

    // Seed index
    const seedReport = store.getChangesReportSince(cursorTime.toISOString());
    assert.equal(seedReport.items.length, 0);

    // Remove BOTH lone fallback footprints
    fs.writeFileSync(
      projPath,
      [
        "# 清空墓碑测试",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [ ] 尚未完成的新任务 <!-- id:ln_open -->",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, clearTime, clearTime);

    // First call AND repeated call with the SAME overlapping cursor MUST report BOTH 2026-12-01 and 2026-12-02!
    for (let pass = 0; pass < 2; pass++) {
      const report = store.getChangesReportSince(cursorTime.toISOString());
      const d1 = report.items.find((x) => x.kind === "daily" && x.id === "2026-12-01");
      const d2 = report.items.find((x) => x.kind === "daily" && x.id === "2026-12-02");

      assert.ok(d1, `Pass ${pass + 1}: cleared day WITH daily/*.md MUST be reported`);
      assert.equal(d1.changeReason, "project_footprint");
      assert.equal(d1.projectFootprintCount, 0);
      assert.equal(d1.footprintCleared, true);

      assert.ok(d2, `Pass ${pass + 1}: cleared day WITHOUT daily/*.md MUST also be reported`);
      assert.equal(d2.changeReason, "project_footprint");
      assert.equal(d2.projectFootprintCount, 0);
      assert.equal(d2.footprintCleared, true);
    }

    assert.equal(store.getDayFull("2026-12-01").projectFootprints, undefined);
    assert.equal(store.getDayFull("2026-12-02").projectFootprints, undefined);

    // Re-backfill 2026-12-02 -> clears tombstone and reports projectFootprintCount === 1
    fs.writeFileSync(
      projPath,
      [
        "# 清空墓碑测试",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [x] 12月2日重新补录足迹 <!-- id:ln_d2_new --> <!-- done:2026-12-02 16:00 -->",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, refillTime, refillTime);

    const refilled = store.getChangesReportSince(cursorTime.toISOString());
    const d2Refilled = refilled.items.find((x) => x.kind === "daily" && x.id === "2026-12-02");
    assert.ok(d2Refilled, "Re-backfilled day after clear MUST be reported");
    assert.equal(d2Refilled.projectFootprintCount, 1);
    assert.equal(d2Refilled.footprintCleared, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.7.0: Codex B tsSource/isFallbackTs distinguishes updated/created fallback from exact doing/done/event + Codex C datedFootprintDates in read-only mode", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v270-bc-"));
  const prevRo = process.env.FLOWNOTE_READONLY;
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "proj_codex_bc";
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    const dec5 = "2026-12-05";
    const dec3 = "2026-12-03";

    fs.writeFileSync(
      projPath,
      [
        "# 体系计算项目",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [-] 作业 103121（仅行更新时间） <!-- id:ln_upd_only --> <!-- created:2026-12-01 09:00 --> <!-- updated:2026-12-05 16:38 -->",
        "- [-] 作业 105881（明确开始时间） <!-- id:ln_exact_doing --> <!-- created:2026-12-04 10:00 --> <!-- doing:2026-12-05 02:23 --> <!-- updated:2026-12-05 16:38 -->",
        "- [x] 历史补录完成项 <!-- id:ln_hist_done --> <!-- done:2026-12-03 19:20 -->",
        "- [x] 缺少完成时间仅更新时间 <!-- id:ln_done_fb --> <!-- updated:2026-12-05 17:10 -->",
        ""
      ].join("\n"),
      "utf8"
    );

    const day5 = store.getDayFull(dec5);
    assert.ok(day5.projectFootprints && day5.projectFootprints.length === 1);
    const items5 = day5.projectFootprints[0].items;
    const updOnly = items5.find((i) => i.lineId === "ln_upd_only");
    const exactDoing = items5.find((i) => i.lineId === "ln_exact_doing");
    const doneFb = items5.find((i) => i.lineId === "ln_done_fb");

    assert.ok(updOnly);
    assert.equal(updOnly.tsSource, "updated");
    assert.equal(updOnly.isFallbackTs, true);

    assert.ok(exactDoing);
    assert.equal(exactDoing.tsSource, "doing");
    assert.equal(exactDoing.isFallbackTs, undefined);
    assert.equal(exactDoing.ts, "2026-12-05 02:23");

    assert.ok(doneFb);
    assert.equal(doneFb.tsSource, "updated");
    assert.equal(doneFb.isFallbackTs, true);

    // Codex C: Even in strict FLOWNOTE_READONLY=true cold-start mode (no digest index written),
    // changed project entry exposes `datedFootprintDates` so Codex sees backfilled old date 2026-12-03!
    process.env.FLOWNOTE_READONLY = "true";
    const report = store.getChangesReportSince("2026-12-04T00:00:00+08:00");
    const projEntry = report.items.find((x) => x.kind === "project" && x.id === projId);
    assert.ok(projEntry, "Expected changed project in read-only incremental report");
    assert.deepEqual(projEntry.datedFootprintDates, [dec3, dec5]);
  } finally {
    if (prevRo === undefined) delete process.env.FLOWNOTE_READONLY;
    else process.env.FLOWNOTE_READONLY = prevRo;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.7.0: Codex D dailyNoteUpdatedAt and hasFootprintsAfterDailyNote detect post-snapshot progress", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v270-d-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const dec5 = "2026-12-05";
    const dailyPath = path.join(store.dailyDir, `${dec5}.md`);
    const projPath = path.join(store.projectsDir, "proj_expand.md");

    fs.writeFileSync(
      dailyPath,
      [
        "- [x] 常规检查",
        "",
        "<!-- flownote:day-note -->",
        "## 当日随记",
        "",
        "15:18 日结快照：已完成初步测试。",
        ""
      ].join("\n"),
      "utf8"
    );
    const noteTime = new Date(2026, 11, 5, 15, 18, 0, 0);
    fs.utimesSync(dailyPath, noteTime, noteTime);

    fs.writeFileSync(
      projPath,
      [
        "# 扩窗计算",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [x] 15:18 之后的扩窗作业完成 <!-- id:ln_late --> <!-- done:2026-12-05 18:45 -->",
        ""
      ].join("\n"),
      "utf8"
    );

    const full = store.getDayFull(dec5);
    assert.ok(full.dailyNoteUpdatedAt, "Expected dailyNoteUpdatedAt to be populated");
    assert.equal(full.hasFootprintsAfterDailyNote, true);

    // If settings.json records an updated dailyNoteSavedAt AFTER 18:45 (e.g. 19:30), flag becomes false
    fs.writeFileSync(
      path.join(store.metaDir, "settings.json"),
      JSON.stringify({ dailyNoteSavedAt: { [dec5]: "2026-12-05 19:30" } }, null, 2),
      "utf8"
    );
    const fullAfterUpdate = store.getDayFull(dec5);
    assert.ok(fullAfterUpdate.dailyNoteUpdatedAt);
    assert.equal(fullAfterUpdate.hasFootprintsAfterDailyNote, false);

    // Also surfaced on getChangesReportSince daily entry
    const report = store.getChangesReportSince("2026-12-05T00:00:00Z");
    const dailyEntry = report.items.find((x) => x.kind === "daily" && x.id === dec5);
    assert.ok(dailyEntry);
    assert.ok(dailyEntry.dailyNoteUpdatedAt);
    assert.equal(dailyEntry.hasFootprintsAfterDailyNote, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.7.7: fallback line-edit updated timestamps do not trigger post-cutoff reminder, and ISO Z/offset dailyNoteSavedAt preserves timezone", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v277-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const dec5 = "2026-12-05";
    const dailyPath = path.join(store.dailyDir, `${dec5}.md`);
    const projPath = path.join(store.projectsDir, "proj_edit_only.md");

    fs.writeFileSync(
      dailyPath,
      [
        "- [x] 常规检查",
        "",
        "<!-- flownote:day-note -->",
        "## 当日随记",
        "",
        "15:18 日结快照。",
        ""
      ].join("\n"),
      "utf8"
    );

    // 1. Cutoff at local 15:18; an older doing task only bumps `updated` to 20:26 (no explicit doing/done)
    fs.writeFileSync(
      path.join(store.metaDir, "settings.json"),
      JSON.stringify({ dailyNoteSavedAt: { [dec5]: "2026-12-05 15:18" } }, null, 2),
      "utf8"
    );
    fs.writeFileSync(
      projPath,
      [
        "# 长任务",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [-] 旧任务仅编辑行更新时间 <!-- id:ln_upd_only --> <!-- created:2026-12-01 10:00 --> <!-- updated:2026-12-05 20:26 -->",
        ""
      ].join("\n"),
      "utf8"
    );

    const fullEditOnly = store.getDayFull(dec5);
    assert.equal(
      fullEditOnly.hasFootprintsAfterDailyNote,
      false,
      "Pure fallback `updated` edit after cutoff must NOT trigger hasFootprintsAfterDailyNote"
    );

    // 2. Adding an explicit progress event (`done:2026-12-05 18:45`) MUST trigger hasFootprintsAfterDailyNote
    fs.writeFileSync(
      projPath,
      [
        "# 长任务",
        "<!-- project-meta: created=2026-11-20T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [-] 旧任务仅编辑行更新时间 <!-- id:ln_upd_only --> <!-- created:2026-12-01 10:00 --> <!-- updated:2026-12-05 20:26 -->",
        "- [x] 真实完成的子任务 <!-- id:ln_real_done --> <!-- created:2026-12-01 10:00 --> <!-- done:2026-12-05 18:45 -->",
        ""
      ].join("\n"),
      "utf8"
    );
    const fullRealProgress = store.getDayFull(dec5);
    assert.equal(fullRealProgress.hasFootprintsAfterDailyNote, true);

    // 3. Explicit UTC ISO `Z` cutoff representing local 19:30 (strictly AFTER 18:45) must preserve exact UTC instant
    const local1930IsoUtc = new Date(2026, 11, 5, 19, 30, 0, 0).toISOString();
    assert.ok(local1930IsoUtc.endsWith("Z"));
    fs.writeFileSync(
      path.join(store.metaDir, "settings.json"),
      JSON.stringify({ dailyNoteSavedAt: { [dec5]: local1930IsoUtc } }, null, 2),
      "utf8"
    );
    const fullWithUtcCutoff = store.getDayFull(dec5);
    assert.equal(fullWithUtcCutoff.dailyNoteUpdatedAt, local1930IsoUtc);
    assert.equal(
      fullWithUtcCutoff.hasFootprintsAfterDailyNote,
      false,
      "UTC ISO cutoff after 18:45 must not be shifted to local wall-clock hours"
    );

    // 4. Explicit timezone offset (+08:00) representing an instant strictly BEFORE local 18:45
    const beforeMs = new Date(2026, 11, 5, 17, 0, 0, 0).getTime();
    const plus8 = new Date(beforeMs + 8 * 3600 * 1000);
    const pad2 = (n: number) => String(n).padStart(2, "0");
    const isoPlus8 = `${plus8.getUTCFullYear()}-${pad2(plus8.getUTCMonth() + 1)}-${pad2(plus8.getUTCDate())}T${pad2(plus8.getUTCHours())}:${pad2(plus8.getUTCMinutes())}:00+08:00`;
    fs.writeFileSync(
      path.join(store.metaDir, "settings.json"),
      JSON.stringify({ dailyNoteSavedAt: { [dec5]: isoPlus8 } }, null, 2),
      "utf8"
    );
    const fullWithOffsetCutoff = store.getDayFull(dec5);
    assert.equal(fullWithOffsetCutoff.dailyNoteUpdatedAt, new Date(beforeMs).toISOString());
    assert.equal(fullWithOffsetCutoff.hasFootprintsAfterDailyNote, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.7.8: project outline CRUD (add/update/memo/delete), project-meta updated sync, and memo-aware tri-state daily toggle/subtask", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v278-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "proj_outline_v278";
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    fs.writeFileSync(
      projPath,
      [
        "# 通用多级任务规划",
        "<!-- project-meta: created=2026-12-01T09:00 updated=2026-12-01T09:00 archived=false -->",
        "",
        "## 任务大纲",
        "1. 阶段一：需求调研 <!-- id:ln_stage1 --> <!-- created:2026-12-01 09:00 -->",
        "  - [ ] 整理参考资料 <!-- id:ln_s1_ref --> <!-- created:2026-12-01 09:05 -->",
        "2. 阶段二：方案落地 <!-- id:ln_stage2 --> <!-- created:2026-12-01 09:10 -->",
        "  - [ ] 整理参考资料 <!-- id:ln_s2_ref --> <!-- created:2026-12-01 09:15 -->",
        "",
        "## 进展手记",
        "- `12.01 09:20` 初始化大纲",
        "",
        "<!-- flownote:notes-start -->",
        "## 任务笔记",
        "",
        "初始背景说明。",
        ""
      ].join("\n"),
      "utf8"
    );

    // 1. addProjectItem: nested child under parentKeyword with attached memo + status=doing
    const added = store.addProjectItem(projId, {
      content: "完成核心接口设计",
      parentKeyword: "阶段一",
      itemType: "todo",
      status: "doing",
      memo: "先明确输入输出契约\n补充边界用例"
    });
    assert.equal(added.indent, 1);
    assert.ok(added.lineId.length >= 4);

    // Verify nested item placed inside stage 1 (before stage 2) and project-meta updated= refreshed
    const afterAddRaw = fs.readFileSync(projPath, "utf8");
    const idxAdded = afterAddRaw.indexOf("完成核心接口设计");
    const idxStage2 = afterAddRaw.indexOf("2. 阶段二：方案落地");
    assert.ok(idxAdded > 0 && idxAdded < idxStage2, "Child item must be inserted under stage 1 before stage 2");
    assert.ok(afterAddRaw.includes("> <!-- memo: created="));
    assert.ok(afterAddRaw.includes("> 先明确输入输出契约"));
    assert.ok(!afterAddRaw.includes("updated=2026-12-01T09:00"), "project-meta updated= must be refreshed");

    // Verify footprint recorded for newly added doing item
    const fpAfterAdd = JSON.parse(fs.readFileSync(store.footprintsPath, "utf8"));
    const todayKey = Object.keys(fpAfterAdd)[0];
    assert.ok(todayKey && fpAfterAdd[todayKey]?.[projId]?.items?.[added.lineId]);
    assert.equal(fpAfterAdd[todayKey][projId].items[added.lineId].state, "doing");

    // 2. addProjectItem: root numbered heading auto-increments to 3.
    const addedStage3 = store.addProjectItem(projId, {
      content: "阶段三：验收归档",
      itemType: "numbered"
    });
    assert.equal(addedStage3.indent, 0);
    assert.ok(addedStage3.lineText.startsWith("3. 阶段三：验收归档 "));

    // 3. updateProjectItem: disambiguate duplicate sibling name using parentKeyword + preserve stage 1 sibling
    const updatedS2 = store.updateProjectItem(projId, {
      keyword: "整理参考资料",
      parentKeyword: "阶段二",
      newText: "整理阶段二落地清单",
      status: "done"
    });
    assert.equal(updatedS2.lineId, "ln_s2_ref");
    const afterUpdateRaw = fs.readFileSync(projPath, "utf8");
    assert.ok(afterUpdateRaw.includes("- [ ] 整理参考资料 <!-- id:ln_s1_ref -->"), "Stage 1 sibling must remain untouched");
    assert.ok(afterUpdateRaw.includes("- [x] 整理阶段二落地清单 <!-- id:ln_s2_ref -->"));
    assert.ok(afterUpdateRaw.includes("<!-- done:"));

    // 4. updateProjectItem by lineId: keeps attached memo & preserves children
    const updatedById = store.updateProjectItem(projId, {
      lineId: added.lineId,
      status: "done"
    });
    assert.equal(updatedById.lineId, added.lineId);
    const afterDoneRaw = fs.readFileSync(projPath, "utf8");
    assert.ok(afterDoneRaw.includes(`- [x] 完成核心接口设计 <!-- id:${added.lineId} -->`));
    assert.ok(afterDoneRaw.includes("> 补充边界用例"), "Attached memo must survive item update");

    // 5. setProjectItemMemo: append preserves created= and appends text, then replace overwrites cleanly
    const appendedMemo = store.setProjectItemMemo(projId, {
      lineId: added.lineId,
      memo: "第三条补充说明",
      mode: "append"
    });
    assert.ok(appendedMemo.memo.includes("先明确输入输出契约"));
    assert.ok(appendedMemo.memo.includes("第三条补充说明"));

    const replacedMemo = store.setProjectItemMemo(projId, {
      lineId: added.lineId,
      memo: "最终精简版随记",
      mode: "replace"
    });
    assert.equal(replacedMemo.memo, "最终精简版随记");
    const afterMemoRaw = fs.readFileSync(projPath, "utf8");
    assert.ok(!afterMemoRaw.includes("先明确输入输出契约"));
    assert.ok(afterMemoRaw.includes("> 最终精简版随记"));

    // 6. deleteProjectItem: refuses parent with children unless includeChildren: true
    assert.throws(
      () => store.deleteProjectItem(projId, { lineId: "ln_stage1" }),
      /include_children/
    );
    const deletedSubtree = store.deleteProjectItem(projId, {
      lineId: "ln_stage1",
      includeChildren: true
    });
    assert.equal(deletedSubtree.removedCount, 3);
    const afterDeleteRaw = fs.readFileSync(projPath, "utf8");
    assert.ok(!afterDeleteRaw.includes("ln_stage1"));
    assert.ok(!afterDeleteRaw.includes("ln_s1_ref"));
    assert.ok(afterDeleteRaw.includes("ln_stage2"), "Other top-level branches must remain intact");
    assert.ok(afterDeleteRaw.includes("## 进展手记"), "Progress log section must remain intact");
    assert.ok(afterDeleteRaw.includes("## 任务笔记"), "Notes section must remain intact");

    // 7. appendProjectLog & appendProjectNote both refresh project-meta updated=
    const oldMetaRaw = fs.readFileSync(projPath, "utf8").replace(/updated=[^\s>]+/, "updated=2025-01-01T00:00");
    fs.writeFileSync(projPath, oldMetaRaw, "utf8");
    store.appendProjectLog(projId, "新增一条进展记录");
    assert.ok(!fs.readFileSync(projPath, "utf8").includes("updated=2025-01-01T00:00"));

    const oldMetaRaw2 = fs.readFileSync(projPath, "utf8").replace(/updated=[^\s>]+/, "updated=2025-01-02T00:00");
    fs.writeFileSync(projPath, oldMetaRaw2, "utf8");
    store.appendProjectNote(projId, "新增一段任务笔记");
    assert.ok(!fs.readFileSync(projPath, "utf8").includes("updated=2025-01-02T00:00"));

    // 8. Daily toggleTodo tri-state & memo-skip + appendSubtask memo-skip
    const dayDate = "2026-12-08";
    fs.writeFileSync(
      path.join(store.dailyDir, `${dayDate}.md`),
      [
        "- [-] 撰写周报 <!-- id:d_1 --> <!-- created:2026-12-08 09:00 --> <!-- doing:2026-12-08 09:30 -->",
        "  > <!-- memo: created=2026-12-08T09:35 updated=2026-12-08T09:35 -->",
        "  > 记得附上本周完成列表和关键词 撰写周报",
        "- [ ] 提交报销单 <!-- id:d_2 --> <!-- created:2026-12-08 10:00 -->",
        ""
      ].join("\n"),
      "utf8"
    );

    // appendSubtask must skip the > memo line and insert AFTER the memo block
    const subRes = store.appendSubtask(dayDate, {
      parentKeyword: "撰写周报",
      content: "补充数据图表",
      asTodo: true
    });
    assert.ok(subRes.lineText.startsWith("  - [ ] 补充数据图表"));
    const dayLinesAfterSub = fs.readFileSync(path.join(store.dailyDir, `${dayDate}.md`), "utf8").split("\n");
    const memoIdx = dayLinesAfterSub.findIndex((l) => l.includes("记得附上本周完成列表"));
    const subIdx = dayLinesAfterSub.findIndex((l) => l.includes("补充数据图表"));
    assert.ok(memoIdx > 0 && subIdx === memoIdx + 1, "Subtask must be inserted after parent's attached memo block");

    // toggleTodo with explicit status="done" on [-] task cleanly strips doing: and adds done:
    const doneRes = store.toggleTodo(dayDate, { keyword: "撰写周报", status: "done" });
    assert.ok(doneRes.lineText.startsWith("- [x] 撰写周报"));
    assert.ok(!doneRes.lineText.includes("<!-- doing:"));
    assert.ok(doneRes.lineText.includes("<!-- done:"));

    // toggleTodo with explicit status="doing" transitions to [-] with doing: and no done:
    const doingRes = store.toggleTodo(dayDate, { keyword: "提交报销单", status: "doing" });
    assert.ok(doingRes.lineText.startsWith("- [-] 提交报销单"));
    assert.ok(doingRes.lineText.includes("<!-- doing:"));
    assert.ok(!doingRes.lineText.includes("<!-- done:"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.7.17: FLOWNOTE_READONLY cold-start surfaces manually backfilled historical dates via datedFootprintDates and getDayFull without writing indexes", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v2717-ro-"));
  const prevReadOnly = process.env.FLOWNOTE_READONLY;
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "proj_ro_backfill";
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    const backfilledDate = "2026-11-18";
    const recentEditTime = new Date("2026-12-09T10:30:00+08:00");
    const sinceCursor = new Date("2026-12-09T09:00:00+08:00").toISOString();

    // Manually edited project file containing a backfilled historical done stamp, with NO pre-existing digest index
    fs.writeFileSync(
      projPath,
      [
        "# 只读冷启动历史补记验证",
        "<!-- project-meta: created=2026-11-10T09:00 updated=2026-12-09T10:30 archived=false -->",
        "",
        "## 任务大纲",
        `- [x] 补记历史实验批次核验 <!-- id:ln_hist_1 --> <!-- created:2026-11-15 09:00 --> <!-- done:${backfilledDate} 16:45 -->`,
        "  > <!-- memo: created=2026-11-18T16:50 updated=2026-11-18T16:50 -->",
        "  > 补记说明：结果已核对无误",
        "",
        "## 任务笔记",
        "普通说明正文。",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, recentEditTime, recentEditTime);

    // Enable strict read-only mode before cold-start scan
    process.env.FLOWNOTE_READONLY = "true";
    const roStore = new FlowNoteStore(tmpDir);
    const report = roStore.getChangesReportSince(sinceCursor);

    // Must not write footprint-digest-index.json in read-only mode
    assert.equal(
      fs.existsSync(path.join(roStore.metaDir, "footprint-digest-index.json")),
      false,
      "FLOWNOTE_READONLY=true must not persist digest index files on disk"
    );

    const changedProj = report.items.find((x) => x.kind === "project" && x.id === projId);
    assert.ok(changedProj, "Modified project must be reported in cold-start read-only scan");
    assert.ok(
      changedProj.datedFootprintDates?.includes(backfilledDate),
      "Changed project entry MUST expose manually backfilled historical date via datedFootprintDates"
    );

    // Following up with getDayFull(backfilledDate) returns the complete historical footprint
    const dayFull = roStore.getDayFull(backfilledDate);
    const group = dayFull.projectFootprints?.find((g) => g.projectId === projId);
    assert.ok(group, "getDayFull must reconstruct backfilled project group for the historical date");
    const item = group.items.find((i) => i.lineId === "ln_hist_1");
    assert.ok(item, "getDayFull must contain the backfilled historical item");
    assert.equal(item.state, "done");
    assert.equal(item.ts, `${backfilledDate} 16:45`);
  } finally {
    if (prevReadOnly === undefined) {
      delete process.env.FLOWNOTE_READONLY;
    } else {
      process.env.FLOWNOTE_READONLY = prevReadOnly;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.7.21: dated headings in project notes surface in read-only cold-start datedFootprintDates and warm incremental scans without code-fence or prose false alarms", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v2721-notehead-"));
  const prevReadOnly = process.env.FLOWNOTE_READONLY;
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "proj_note_heading";
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    const oldNoteDate = "2026-11-14";
    const secondOldDate = "2026-11-12";
    const edit1 = new Date("2026-12-09T10:30:00+08:00");
    const cursorBeforeEdit1 = new Date("2026-12-09T09:00:00+08:00").toISOString();

    fs.writeFileSync(
      projPath,
      [
        "# 任务笔记旧日期标题测试",
        "<!-- project-meta: created=2026-11-01T09:00 updated=2026-12-09T10:30 archived=false -->",
        "",
        "## 任务大纲",
        "- [ ] 持续推进实验 <!-- id:ln_base --> <!-- created:2026-11-01 09:00 -->",
        "",
        "## 任务笔记",
        `### ${oldNoteDate} 15:20 补记旧日参数`,
        "收敛阈值改为 1e-6，并参考 2026-11-05 的历史讨论（普通正文日期不应误报）。",
        "```markdown",
        "### 2026-11-03 代码块里的日期标题不应误报",
        "```",
        "~~~text",
        "### 2026-11-04 波浪号代码块里的日期标题不应误报",
        "~~~",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, edit1, edit1);

    // 1. Strict read-only cold start: MUST surface 2026-11-14 via datedFootprintDates, and ignore prose/code-fence dates
    process.env.FLOWNOTE_READONLY = "true";
    const roStore = new FlowNoteStore(tmpDir);
    const roReport = roStore.getChangesReportSince(cursorBeforeEdit1);
    const roProj = roReport.items.find((x) => x.kind === "project" && x.id === projId);
    assert.ok(roProj, "Changed project must be reported in read-only cold start");
    assert.ok(
      roProj.datedFootprintDates?.includes(oldNoteDate),
      "Read-only cold-start datedFootprintDates MUST include manually backfilled old dated heading in ## 任务笔记"
    );
    assert.ok(!roProj.datedFootprintDates?.includes("2026-11-05"), "Ordinary prose date must not be included");
    assert.ok(!roProj.datedFootprintDates?.includes("2026-11-03"), "Backtick code-fence heading must not be included");
    assert.ok(!roProj.datedFootprintDates?.includes("2026-11-04"), "Tilde code-fence heading must not be included");

    const dayFull = roStore.getDayFull(oldNoteDate);
    const fpGroup = dayFull.projectFootprints?.find((g) => g.projectId === projId);
    assert.equal(fpGroup?.noteUpdate?.source, "dated_heading");
    assert.equal(fpGroup?.noteUpdate?.ts, `${oldNoteDate} 15:20`);

    // 2. Writable mode: seed baseline index, then manually backfill a second old dated heading -> must emit daily project_footprint
    delete process.env.FLOWNOTE_READONLY;
    const rwStore = new FlowNoteStore(tmpDir);
    rwStore.getChangesReportSince(cursorBeforeEdit1);

    const cursor2 = new Date(Date.now() + 20).toISOString();
    while (Date.now() < new Date(cursor2).getTime() + 15) {
      // advance clock
    }
    const afterBackfill = fs
      .readFileSync(projPath, "utf8")
      .concat(`\n### ${secondOldDate} 补记更早一天的结论\n核对曲线无误。\n`);
    fs.writeFileSync(projPath, afterBackfill, "utf8");

    const inc1 = rwStore.getChangesReportSince(cursor2);
    const emittedOldDay = inc1.items.find((x) => x.kind === "daily" && x.id === secondOldDate);
    assert.ok(
      emittedOldDay,
      "Manually backfilling a new old dated heading into ## 任务笔记 MUST emit that date in incremental get_changes_since"
    );
    assert.equal(
      inc1.items.find((x) => x.kind === "daily" && x.id === oldNoteDate),
      undefined,
      "Unchanged previous dated heading MUST NOT be re-emitted"
    );

    // 3. Subsequent unrelated prose edit in ## 任务笔记 MUST NOT re-emit either old date
    const cursor3 = new Date(Date.now() + 20).toISOString();
    while (Date.now() < new Date(cursor3).getTime() + 15) {
      // advance clock
    }
    fs.writeFileSync(projPath, afterBackfill.concat("\n补充一段普通说明文字，不含新标题。\n"), "utf8");
    const inc2 = rwStore.getChangesReportSince(cursor3);
    assert.equal(
      inc2.items.find((x) => x.kind === "daily" && (x.id === oldNoteDate || x.id === secondOldDate)),
      undefined,
      "Unrelated prose edit in ## 任务笔记 MUST NOT false-alarm previously indexed old dated headings"
    );
  } finally {
    if (prevReadOnly === undefined) {
      delete process.env.FLOWNOTE_READONLY;
    } else {
      process.env.FLOWNOTE_READONLY = prevReadOnly;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.7.22: project/topic structure management tools (create_topic, create_project, archive_project, move_task_to_topic, manage_topic_queues, delete_project)", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v2722-struct-"));
  try {
    const store = new FlowNoteStore(tmpDir);

    // 1. createTopic & createProject inside topic
    const topic1 = store.createTopic({
      title: "声子与热输运课题",
      color: "indigo",
      notes: "总纲说明：统一整理计算与实验结果。"
    });
    assert.equal(topic1.color, "#4f78c4");
    const topic2 = store.createTopic({ title: "备选新课题", color: "#c98a2e" });

    const task1 = store.createProject({
      title: "低温电导拟合",
      topicIdOrTitle: topic1.id,
      items: [
        { text: "准备原始数据", status: "done" },
        { text: "拟合散射率", status: "doing" },
        "核对单位换算"
      ],
      notes: "初始拟合脚本在 `scripts/fit.py`"
    });
    assert.equal(task1.topicId, topic1.id);
    assert.equal(task1.itemCount, 3);

    const listed = store.listProjects();
    const listedTopic = listed.find((p) => p.id === topic1.id);
    const listedTask = listed.find((p) => p.id === task1.id);
    assert.equal(listedTopic?.kind, "topic");
    assert.equal(listedTask?.topicId, topic1.id);
    assert.equal(listedTask?.doneCount, 1);
    assert.equal(listedTask?.doingCount, 1);
    assert.equal(listedTask?.totalTodos, 3);

    // 2. manageTopicQueues: add_queue, move_task, rename_queue, set_layout, reset_auto, delete_queue
    const addedQ = store.manageTopicQueues(topic1.id, {
      action: "add_queue",
      name: "待投稿核验",
      color: "plum"
    });
    const customQ = addedQ.layout.queues.find((q) => q.name === "待投稿核验");
    assert.ok(customQ, "Custom queue must be added to topicQueueLayouts");
    assert.equal(customQ.color, "#8d5bb8");

    const movedQ = store.manageTopicQueues(topic1.id, {
      action: "move_task",
      taskIdOrTitle: task1.id,
      queueIdOrName: "待投稿核验"
    });
    assert.equal(movedQ.layout.manualAssignments[task1.id], customQ.id);
    assert.ok(movedQ.layout.queues.find((q) => q.id === customQ.id)?.taskIds.includes(task1.id));

    const renamedQ = store.manageTopicQueues(topic1.id, {
      action: "rename_queue",
      queueIdOrName: customQ.id,
      name: "终稿复核"
    });
    assert.equal(renamedQ.layout.queues.find((q) => q.id === customQ.id)?.name, "终稿复核");

    const layoutUpdated = store.manageTopicQueues(topic1.id, {
      action: "set_layout",
      laneHeight: 320,
      horizontalMode: "scroll"
    });
    assert.equal(layoutUpdated.layout.laneHeight, 320);
    assert.equal(layoutUpdated.layout.horizontalMode, "scroll");

    const resetAuto = store.manageTopicQueues(topic1.id, {
      action: "reset_auto",
      taskIdOrTitle: task1.id
    });
    assert.equal(resetAuto.layout.manualAssignments[task1.id], undefined);

    // Re-pin then move task to topic2 -> verify old topic1 queue pin is cleaned automatically
    store.manageTopicQueues(topic1.id, {
      action: "move_task",
      taskIdOrTitle: task1.id,
      queueIdOrName: customQ.id
    });
    const movedTopic = store.moveTaskToTopic(task1.id, topic2.id);
    assert.equal(movedTopic.prevTopicId, topic1.id);
    assert.equal(movedTopic.topicId, topic2.id);
    const inspectedAfterMove = store.manageTopicQueues(topic1.id, { action: "inspect" });
    assert.equal(inspectedAfterMove.layout.manualAssignments[task1.id], undefined);

    const deletedQ = store.manageTopicQueues(topic1.id, {
      action: "delete_queue",
      queueIdOrName: customQ.id
    });
    assert.equal(deletedQ.layout.queues.find((q) => q.id === customQ.id), undefined);

    // 3. archiveProject (archive then unarchive)
    store.archiveProject(task1.id, true);
    assert.equal(store.listProjects(false).find((p) => p.id === task1.id), undefined);
    assert.equal(store.listProjects(true).find((p) => p.id === task1.id)?.archived, true);
    store.archiveProject(task1.id, false);
    assert.equal(store.listProjects(false).find((p) => p.id === task1.id)?.archived, false);

    // 4. deleteProject on Topic2 detaches child task1 (never deletes task1) & soft-deletes Topic2 with footprints into .flownote/trash/
    store.appendProjectNote(topic2.id, "记录一条课题总笔记以生成足迹");
    const delTopicRes = store.deleteProject(topic2.id);
    assert.equal(delTopicRes.kind, "topic");
    assert.deepEqual(delTopicRes.detachedChildIds, [task1.id]);
    assert.equal(fs.existsSync(path.join(store.projectsDir, `${topic2.id}.md`)), false);
    assert.equal(fs.existsSync(path.join(store.metaDir, "trash", `${delTopicRes.trashKey}.md`)), true);
    assert.equal(fs.existsSync(path.join(store.metaDir, "trash", `${delTopicRes.trashKey}.json`)), true);
    assert.equal(fs.existsSync(path.join(store.metaDir, "trash", `${delTopicRes.trashKey}.footprints`)), true);
    // Child task1 survives as standalone task
    const task1AfterTopicDel = store.listProjects(false).find((p) => p.id === task1.id);
    assert.ok(task1AfterTopicDel, "Child task must remain intact after parent topic is deleted");
    assert.equal(task1AfterTopicDel.topicId, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.8.0 Issue 1: bare chapter numbers (3.1, 4.4, **3.1**, 3.1.2) never fabricate dates; valid explicit/timed/CN headings work; v2->v3 index upgrade prunes 7 bogus dates without user deletions", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v280-i1-"));
  const prevRo = process.env.FLOWNOTE_READONLY;
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "p_date_fixture";
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    const editMs = new Date("2026-12-10T11:00:00+08:00");

    fs.writeFileSync(
      projPath,
      [
        "# 章节号与日期边界测试",
        "<!-- project-meta: created=2026-12-10T08:00 updated=2026-12-10T11:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [ ] 基础任务 <!-- id:l_base --> <!-- created:2026-12-10 08:00 -->",
        "",
        "<!-- flownote:notes-start -->",
        "## 任务笔记",
        "",
        "### 3.1 各体系关键激子态编号对比",
        "### **3.2** 加粗章节号",
        "### 3.3 另一节",
        "### 4.1 计算与分析主线",
        "### 4.2 光谱后处理",
        "### 4.3 参数灵敏度",
        "### 4.4 结论汇总",
        "### 3.1.2 多级编号",
        "### 2026-02-30 无效日历日期",
        "### 2026-12-10 10:13｜手工补录的真实进展",
        "### 12.09 09:40 旧式带时分补记",
        "### 12月8日 阶段小记",
        "",
        "```md",
        "### 2026-12-07 21:13 围栏中的示例",
        "```",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, editMs, editMs);

    // 1. Read-only mode: zero bogus dates from 3.1..4.4, 3.1.2, 2026-02-30, or code fence
    process.env.FLOWNOTE_READONLY = "true";
    const roReport = store.getChangesReportSince("2026-12-08T20:39:00+08:00");
    const roProj = roReport.items.find((x) => x.kind === "project" && x.id === projId);
    assert.ok(roProj);
    const dates = roProj.datedFootprintDates || [];
    for (const bogus of [
      "2026-03-01",
      "2026-03-02",
      "2026-03-03",
      "2026-04-01",
      "2026-04-02",
      "2026-04-03",
      "2026-04-04",
      "2026-02-30",
      "2026-12-07"
    ]) {
      assert.ok(!dates.includes(bogus), `Must not fabricate date ${bogus}`);
      assert.equal(
        store.getDayFull(bogus.replace("02-30", "03-01")).projectFootprints,
        undefined
      );
    }
    assert.ok(dates.includes("2026-12-10"), "Valid full date heading must be detected");
    assert.ok(dates.includes("2026-12-09"), "Legacy M.D HH:mm heading must be detected");
    assert.ok(dates.includes("2026-12-08"), "Explicit Chinese M月D日 heading must be detected");

    const day10 = store.getDayFull("2026-12-10");
    assert.equal(day10.projectFootprints?.[0]?.noteUpdate?.ts, "2026-12-10 10:13");
    assert.equal(store.getDayFull("2026-03-01").projectFootprints, undefined);
    assert.equal(store.getDayFull("2026-04-01").projectFootprints, undefined);

    // 2. Legacy schema v2 index containing 7 bogus dates (3.1–3.3, 4.1–4.4) upgrades cleanly to v3
    //    WITHOUT emitting any false user deletion/retraction events!
    delete process.env.FLOWNOTE_READONLY;
    const bogusKeys = [
      "2026-03-01",
      "2026-03-02",
      "2026-03-03",
      "2026-04-01",
      "2026-04-02",
      "2026-04-03",
      "2026-04-04"
    ];
    const legacyByProjectDate: Record<string, any> = {};
    for (const d of bogusKeys) {
      legacyByProjectDate[`${projId}:${d}`] = {
        sha256: "old_bogus_hash",
        changedAtMs: editMs.getTime(),
        maxStampMs: Date.parse(`${d}T00:00:00+08:00`)
      };
    }
    fs.writeFileSync(
      store.footprintDigestIndexPath,
      JSON.stringify(
        {
          schemaVersion: 2,
          byProjectDate: legacyByProjectDate,
          projectsSeen: { [projId]: editMs.getTime() },
          lineCreatedAt: {}
        },
        null,
        2
      ),
      "utf8"
    );

    const upgradeReport = store.getChangesReportSince("2026-12-08T20:39:00+08:00");
    for (const d of bogusKeys) {
      assert.equal(
        upgradeReport.items.find((x) => x.kind === "daily" && x.id === d),
        undefined,
        `Schema v2->v3 cleanup must NOT emit bogus/cleared daily entry for ${d}`
      );
    }
    assert.equal(upgradeReport.deletedItems.length, 0);
    const savedIndex = JSON.parse(fs.readFileSync(store.footprintDigestIndexPath, "utf8"));
    assert.equal(savedIndex.schemaVersion, 3);
    for (const d of bogusKeys) {
      assert.equal(savedIndex.byProjectDate[`${projId}:${d}`], undefined);
    }
  } finally {
    if (prevRo === undefined) delete process.env.FLOWNOTE_READONLY;
    else process.env.FLOWNOTE_READONLY = prevRo;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.8.0 Issue 2: renaming parent heading, project title, or reordering siblings never re-emits historical daily footprints; real edits emit stable eventId/version/changeType", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v280-i2-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "p_delta_fixture";
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    const oldTime = new Date("2026-11-28T08:00:00+08:00");
    const sinceIso = "2026-12-08T20:39:00+08:00";
    const renameTime = new Date("2026-12-10T14:00:00+08:00");
    const backfillTime = new Date("2026-12-10T15:00:00+08:00");

    fs.writeFileSync(
      projPath,
      [
        "# 原始项目名称",
        "<!-- project-meta: created=2026-11-25T09:00 updated=2026-11-28T08:00 archived=false -->",
        "",
        "## 任务大纲",
        "- 原小节",
        "  - [x] 旧任务A <!-- id:l_snapshot --> <!-- created:2026-11-26 09:00 --> <!-- done:2026-11-27 17:01 -->",
        "  - [x] 旧任务B <!-- id:l_snapshot_b --> <!-- created:2026-11-26 09:05 --> <!-- done:2026-11-27 17:20 -->",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, oldTime, oldTime);

    // Establish baseline
    const baseline = store.getChangesReportSince(sinceIso);
    assert.equal(baseline.items.find((x) => x.kind === "daily" && x.id === "2026-11-27"), undefined);

    // Rename parent section, rename project title, AND swap sibling order — keep task IDs/text/done timestamps intact
    fs.writeFileSync(
      projPath,
      [
        "# 改名后的项目名称",
        "<!-- project-meta: created=2026-11-25T09:00 updated=2026-12-10T14:00 archived=false -->",
        "",
        "## 任务大纲",
        "- 重命名后的新小节",
        "  - [x] 旧任务B <!-- id:l_snapshot_b --> <!-- created:2026-11-26 09:05 --> <!-- done:2026-11-27 17:20 -->",
        "  - [x] 旧任务A <!-- id:l_snapshot --> <!-- created:2026-11-26 09:00 --> <!-- done:2026-11-27 17:01 -->",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, renameTime, renameTime);

    // Query twice with the same cursor: project change is returned, but 2026-11-27 MUST NOT re-emit!
    for (let pass = 0; pass < 2; pass++) {
      const r = store.getChangesReportSince(sinceIso);
      assert.ok(r.items.some((x) => x.kind === "project" && x.id === projId));
      assert.equal(
        r.items.find((x) => x.kind === "daily" && x.id === "2026-11-27"),
        undefined,
        `Pass ${pass + 1}: renaming parent/project or reordering siblings MUST NOT re-emit 2026-11-27`
      );
    }

    // Now genuinely backfill an older completed task on 2026-11-26 -> MUST emit with structured event delta
    fs.writeFileSync(
      projPath,
      [
        "# 改名后的项目名称",
        "<!-- project-meta: created=2026-11-25T09:00 updated=2026-12-10T15:00 archived=false -->",
        "",
        "## 任务大纲",
        "- 重命名后的新小节",
        "  - [x] 旧任务B <!-- id:l_snapshot_b --> <!-- created:2026-11-26 09:05 --> <!-- done:2026-11-27 17:20 -->",
        "  - [x] 旧任务A <!-- id:l_snapshot --> <!-- created:2026-11-26 09:00 --> <!-- done:2026-11-27 17:01 -->",
        "  - [x] 补记的真实旧进展 <!-- id:l_backfill --> <!-- done:2026-11-26 16:30 -->",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, backfillTime, backfillTime);

    const inc1 = store.getChangesReportSince(sinceIso);
    const inc2 = new FlowNoteStore(tmpDir).getChangesReportSince(sinceIso); // simulate MCP restart
    const d26_1 = inc1.items.find((x) => x.kind === "daily" && x.id === "2026-11-26");
    const d26_2 = inc2.items.find((x) => x.kind === "daily" && x.id === "2026-11-26");
    assert.ok(d26_1 && d26_2);
    assert.equal(d26_1.eventDate, "2026-11-26");
    assert.equal(d26_1.occurredAt, "2026-11-26 16:30");
    assert.ok(d26_1.detectedAt);
    assert.equal(d26_1.events?.[0]?.eventId, `task:${projId}:l_backfill`);
    assert.equal(d26_1.events?.[0]?.changeType, "added");
    assert.equal(d26_1.events?.[0]?.version, 1);
    // Restart / repeat query preserves identical eventId & version for external deduplication
    assert.deepEqual(d26_1.events, d26_2.events);
    // Advancing checkpoint past detectedAt clears already-acknowledged event
    const nextCursor = new Date(Date.parse(d26_1.detectedAt!) + 1000).toISOString();
    const afterAck = store.getChangesReportSince(nextCursor);
    assert.equal(afterAck.items.find((x) => x.kind === "daily" && x.id === "2026-11-26"), undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.8.0 Issue 3: job resubmission preserves prior run attempt (106713 -> 107038), protects Markdown-only historical date, deduplicates retries, and survives checkbox/title edits", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v280-i3-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "p_retry_fixture";
    const projPath = path.join(store.projectsDir, `${projId}.md`);

    // 1. Markdown-only legacy task (NO persisted footprints.json snapshot!)
    fs.writeFileSync(
      projPath,
      [
        "# 激子态密度计算",
        "<!-- project-meta: created=2026-12-09T09:00 updated=2026-12-10T10:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [-] S4 #156，作业 106713 <!-- id:l_retry_test --> <!-- created:2026-12-10 09:00 --> <!-- doing:2026-12-10 09:30 -->",
        ""
      ].join("\n"),
      "utf8"
    );

    const dec10Before = store.getDayFull("2026-12-10");
    assert.ok(dec10Before.projectFootprints?.[0]?.items[0]?.label.includes("106713"));

    // Record initial run 106713 on 2026-12-10
    const run1 = store.recordTaskRun(projId, {
      lineId: "l_retry_test",
      jobId: "106713",
      cluster: "huadong-B",
      scheduler: "slurm",
      startedAt: "2026-12-10 09:30",
      occurredDate: "2026-12-10",
      status: "running",
      artifactStatus: "unknown",
      idempotencyKey: "sub:l_retry_test:106713"
    });
    assert.equal(run1.deduplicated, false);

    // 2. On 2026-12-11, 106713 fails (electron done, hole write failed) & resubmits 107038 atomically!
    const run2 = store.recordTaskRun(projId, {
      lineId: "l_retry_test",
      jobId: "107038",
      cluster: "huadong-B",
      scheduler: "slurm",
      startedAt: "2026-12-11 10:15",
      occurredDate: "2026-12-11",
      status: "queued",
      artifactStatus: "unknown",
      summary: "排队重提空穴段",
      idempotencyKey: "sub:l_retry_test:107038",
      updateLineText: "S4 #156，作业 107038",
      previousRunUpdate: {
        status: "failed",
        artifactStatus: "partial",
        endedAt: "2026-12-11 09:50",
        failureReason: "空穴写出失败",
        summary: "电子段产物可用，空穴缺失",
        receipt: "logs/slurm-106713.out"
      }
    });
    assert.equal(run2.deduplicated, false);
    assert.equal(run2.attempts.length, 2);
    assert.equal(run2.attempts[0].jobId, "106713");
    assert.equal(run2.attempts[0].status, "failed");
    assert.equal(run2.attempts[0].artifactStatus, "partial");
    assert.equal(run2.attempts[0].failureReason, "空穴写出失败");
    assert.equal(run2.attempts[1].jobId, "107038");
    assert.equal(run2.attempts[1].status, "queued");
    assert.equal(run2.attempts[1].continuedFromAttemptId, run1.attempt.attemptId);

    // 3. Retry the exact same submission request after restart -> idempotent deduplication!
    const storeRestarted = new FlowNoteStore(tmpDir);
    const run2Dup = storeRestarted.recordTaskRun(projId, {
      lineId: "l_retry_test",
      jobId: "107038",
      occurredDate: "2026-12-11",
      status: "queued",
      idempotencyKey: "sub:l_retry_test:107038"
    });
    assert.equal(run2Dup.deduplicated, true);
    assert.equal(run2Dup.attempts.length, 2);
    assert.equal(run2Dup.currentAttemptId, run2.attempt.attemptId);

    // 4. Query Dec 10 and Dec 11: Dec 10 STILL preserves 106713 (NOT overwritten by 107038!),
    //    while Dec 11 shows the 107038 resubmission!
    const dec10After = storeRestarted.getDayFull("2026-12-10");
    const dec10Item = dec10After.projectFootprints?.[0]?.items.find((i) => i.lineId === "l_retry_test");
    assert.ok(dec10Item, "Dec 10 must retain l_retry_test");
    assert.ok(dec10Item.label.includes("106713"), `Expected 106713 preserved on Dec 10, got: ${dec10Item.label}`);
    assert.ok(!dec10Item.label.includes("107038"), "107038 must NOT bleed backward into Dec 10");
    assert.equal(dec10Item.runs?.[0]?.jobId, "106713");

    const dec11After = storeRestarted.getDayFull("2026-12-11");
    const dec11Item = dec11After.projectFootprints?.[0]?.items.find((i) => i.lineId === "l_retry_test");
    assert.ok(dec11Item, "Dec 11 must surface the 107038 resubmission");
    assert.equal(dec11Item.runs?.[0]?.jobId, "107038");

    // 5. Plain-text updateProjectItem edit (e.g. checking off or renaming title) preserves both historical runs!
    storeRestarted.updateProjectItem(projId, {
      lineId: "l_retry_test",
      newText: "S4 #156（最终重命名标题），作业 107038",
      status: "done"
    });
    const runsAfterEdit = storeRestarted.getProjectTaskRuns(projId);
    const recAfter = runsAfterEdit.lines.find((r) => r.lineId === "l_retry_test");
    assert.equal(recAfter?.attempts.length, 2);
    assert.equal(recAfter?.attempts[0].jobId, "106713");
    assert.equal(recAfter?.attempts[0].artifactStatus, "partial");
    assert.equal(recAfter?.attempts[1].jobId, "107038");

    // 6. Plain-text-only updateProjectItem on another legacy Markdown-only line also preserves Dec 10 wording!
    const legacyLineId = "l_plain_legacy";
    const curRaw = fs.readFileSync(projPath, "utf8");
    fs.writeFileSync(
      projPath,
      curRaw.replace(
        "## 任务大纲\n",
        `## 任务大纲\n- [-] S3 #88，作业 106500 <!-- id:${legacyLineId} --> <!-- doing:2026-12-10 11:00 -->\n`
      ),
      "utf8"
    );
    storeRestarted.updateProjectItem(projId, {
      lineId: legacyLineId,
      newText: "S3 #88，作业 107999"
    });
    const dec10Legacy = storeRestarted
      .getDayFull("2026-12-10")
      .projectFootprints?.[0]?.items.find((i) => i.lineId === legacyLineId);
    assert.ok(dec10Legacy?.label.includes("106500"), "Plain-text cross-day edit must protect Dec 10's 106500");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.8.6 Module C: get_changes_since aligns events[] with persisted footprints.json even after later-day completion and never re-emits untouched old days", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-v286-c-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const projId = "p_align_fp";
    const projPath = path.join(store.projectsDir, `${projId}.md`);
    const dec10Ms = Date.parse("2026-12-10T10:00:00+08:00");
    const sinceIso = "2026-12-15T19:20:00+08:00";
    const dec16Ms = Date.parse("2026-12-16T16:30:00+08:00");
    const dec17Ms = Date.parse("2026-12-17T10:15:00+08:00");

    // Live project file on Dec 17: l_a completed on Dec 17 (overwriting its Dec 16 doing stamp), l_b still doing from Dec 16
    fs.writeFileSync(
      projPath,
      [
        "# 对齐测试课题",
        "<!-- project-meta: created=2026-12-09T09:00 updated=2026-12-17T10:15 archived=false -->",
        "",
        "## 任务大纲",
        "- [x] 旧已完成任务 <!-- id:l_old --> <!-- created:2026-12-10 09:00 --> <!-- done:2026-12-10 10:00 -->",
        "- [x] S3 #2 作业 108568 <!-- id:l_a --> <!-- created:2026-12-16 14:00 --> <!-- done:2026-12-17 10:15 -->",
        "- [-] 9421276 宽能带计算 <!-- id:l_b --> <!-- created:2026-12-16 14:05 --> <!-- doing:2026-12-16 16:30 -->",
        ""
      ].join("\n"),
      "utf8"
    );
    fs.utimesSync(projPath, new Date(dec17Ms), new Date(dec17Ms));

    // footprints.json holds untouched Dec 10 + BOTH l_a and l_b on Dec 16 + l_a done on Dec 17
    fs.writeFileSync(
      store.footprintsPath,
      JSON.stringify(
        {
          "2026-12-10": {
            [projId]: {
              projectId: projId,
              projectTitle: "对齐测试课题",
              items: {
                l_old: {
                  lineId: "l_old",
                  baselineState: "todo",
                  state: "done",
                  label: "旧已完成任务",
                  leafText: "旧已完成任务",
                  ts: "2026-12-10 10:00",
                  updatedAtMs: dec10Ms
                }
              },
              updatedAtMs: dec10Ms
            }
          },
          "2026-12-16": {
            [projId]: {
              projectId: projId,
              projectTitle: "对齐测试课题",
              items: {
                l_a: {
                  lineId: "l_a",
                  baselineState: "todo",
                  state: "doing",
                  label: "S3 #2 作业 108568",
                  leafText: "S3 #2 作业 108568",
                  ts: "2026-12-16 16:20",
                  updatedAtMs: dec16Ms
                },
                l_b: {
                  lineId: "l_b",
                  baselineState: "todo",
                  state: "doing",
                  label: "9421276 宽能带计算",
                  leafText: "9421276 宽能带计算",
                  ts: "2026-12-16 16:30",
                  updatedAtMs: dec16Ms
                }
              },
              updatedAtMs: dec16Ms
            }
          },
          "2026-12-17": {
            [projId]: {
              projectId: projId,
              projectTitle: "对齐测试课题",
              items: {
                l_a: {
                  lineId: "l_a",
                  baselineState: "doing",
                  state: "done",
                  label: "S3 #2 作业 108568",
                  leafText: "S3 #2 作业 108568",
                  ts: "2026-12-17 10:15",
                  updatedAtMs: dec17Ms
                }
              },
              updatedAtMs: dec17Ms
            }
          }
        },
        null,
        2
      ),
      "utf8"
    );

    const report = store.getChangesReportSince(sinceIso);
    const dec10Entry = report.items.find((x) => x.kind === "daily" && x.id === "2026-12-10");
    assert.equal(dec10Entry, undefined, "Untouched Dec 10 persisted footprint MUST NOT be emitted");

    const dec16Entry = report.items.find((x) => x.kind === "daily" && x.id === "2026-12-16");
    assert.ok(dec16Entry, "Dec 16 must be emitted");
    const dec16FullItems = store.getDayProjectFootprints("2026-12-16")[0]?.items || [];
    const dec16TaskEvents = (dec16Entry.events || []).filter((e) => e.kind === "task");
    assert.equal(dec16FullItems.length, 2);
    assert.equal(
      dec16TaskEvents.length,
      2,
      "Dec 16 incremental events[] MUST include l_a even after l_a completed on Dec 17"
    );
    assert.ok(dec16TaskEvents.some((e) => e.lineId === "l_a" && e.state === "doing"));
    assert.ok(dec16TaskEvents.some((e) => e.lineId === "l_b" && e.state === "doing"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.8.7: MCP preserves <!-- status:... --> on text edits and supports not_started in recordTaskRun", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-v287-"));
  try {
    const store = new FlowNoteStore(tmpDir);
    const created = store.createProject({ title: "v287 6态测试" });
    const projPath = path.join(tmpDir, "projects", `${created.id}.md`);
    fs.writeFileSync(
      projPath,
      [
        "# v287 6态测试",
        "<!-- project-meta: created=2026-12-17T10:00 archived=false -->",
        "",
        "## 任务大纲",
        "- [-] S3 排队计算 <!-- id:l_q --> <!-- created:2026-12-17 10:00 --> <!-- doing:2026-12-17 10:05 --> <!-- status:queued -->",
        "1. 纯有序实验阶段 <!-- id:l_num --> <!-- created:2026-12-17 10:00 --> <!-- doing:2026-12-17 10:06 --> <!-- status:running -->"
      ].join("\n") + "\n",
      "utf8"
    );

    store.updateProjectItem(created.id, { lineId: "l_q", newText: "S3 排队计算（补注节点）" });
    store.updateProjectItem(created.id, { lineId: "l_num", newText: "纯有序实验阶段（更新）" });
    const afterRaw = fs.readFileSync(projPath, "utf8");
    assert.ok(afterRaw.includes("<!-- status:queued -->"), "status:queued must be preserved on text-only edit");
    assert.ok(afterRaw.includes("<!-- status:running -->"), "numbered line status:running must be preserved");

    const resetRun = store.recordTaskRun(created.id, {
      lineId: "l_q",
      status: "not_started",
      summary: "重置为未开始（空白）"
    });
    assert.equal(resetRun.attempt.status, "not_started");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.9.2 P1-1: same-day text-only update_project_item syncs get_day_full and get_changes_since, preserves status, avoids no-op duplicates, and handles 10-line partial-doing case", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-v292-p1-1-"));
  try {
    let clockMs = Date.parse("2026-12-19T19:18:00+08:00");
    const makeStore = () => new FlowNoteStore(tmpDir, { now: () => new Date(clockMs) });
    const store = makeStore();
    const created = store.createProject({ title: "Rebuild P1-1 验证" });
    const projId = created.id;

    // Experimental group (text-only at 21:30, omitting status) + control group (explicit status: doing)
    const exp1 = store.addProjectItem(projId, { content: "108005 排队中", status: "doing" });
    const exp2 = store.addProjectItem(projId, { content: "106713 排队中", status: "doing" });
    const ctrl1 = store.addProjectItem(projId, { content: "108006 排队中", status: "doing" });

    // Baseline check at 19:18
    const baseDay = store.getDayFull("2026-12-19");
    const baseFp = baseDay.projectFootprints?.find((p) => p.projectId === projId);
    assert.ok(baseFp?.items.some((i) => i.lineId === exp1.lineId && i.label.includes("108005 排队中")));
    store.getChangesReportSince("2026-12-19T19:00:00+08:00");

    // Step 2: 21:30 — text-only edits omitting status vs control group passing status: "doing"
    clockMs = Date.parse("2026-12-19T21:30:00+08:00");
    store.updateProjectItem(projId, { lineId: exp1.lineId, newText: "108005 运行中" });
    store.updateProjectItem(projId, { lineId: exp2.lineId, newText: "107038 重提" });
    store.updateProjectItem(projId, { lineId: ctrl1.lineId, newText: "108006 运行中", status: "doing" });

    // Verify get_project, get_day_full, and get_changes_since(20:00)
    const projAfter = store.getProject(projId);
    assert.ok(projAfter.content.includes("108005 运行中"));
    assert.ok(projAfter.content.includes("107038 重提"));
    assert.ok(projAfter.content.includes("- [-] 108005 运行中"), "Original doing status must stay intact");

    const dayAfter = store.getDayFull("2026-12-19");
    const fpAfter = dayAfter.projectFootprints?.find((p) => p.projectId === projId);
    const dExp1 = fpAfter?.items.find((i) => i.lineId === exp1.lineId);
    const dExp2 = fpAfter?.items.find((i) => i.lineId === exp2.lineId);
    const dCtrl1 = fpAfter?.items.find((i) => i.lineId === ctrl1.lineId);
    assert.equal(dExp1?.leafText, "108005 运行中");
    assert.equal(dExp1?.state, "doing");
    assert.equal(dExp2?.leafText, "107038 重提");
    assert.equal(dCtrl1?.leafText, "108006 运行中");

    const changes20 = store.getChangesReportSince("2026-12-19T20:00:00+08:00");
    const daily19 = changes20.items.find((x) => x.kind === "daily" && x.id === "2026-12-19");
    assert.ok(daily19, "Dec 19 daily entry must appear in get_changes_since(20:00)");
    const evLineIds = new Set((daily19.events || []).map((e) => e.lineId));
    assert.ok(evLineIds.has(exp1.lineId), "exp1 text-only edit must appear in 20:00+ events");
    assert.ok(evLineIds.has(exp2.lineId), "exp2 text-only edit must appear in 20:00+ events");
    assert.ok(evLineIds.has(ctrl1.lineId), "ctrl1 control edit must appear in 20:00+ events");

    // Must NOT fabricate any task-runs.json attempts
    const runs = store.getProjectTaskRuns(projId);
    assert.equal(runs.lines.length, 0, "Text-only edits must never fabricate task run attempts");

    // Identical re-save must be a no-op with zero new events
    const cursorBeforeNoop = changes20.nextCursor;
    clockMs = Date.parse("2026-12-19T21:35:00+08:00");
    const noopRes = store.updateProjectItem(projId, { lineId: exp1.lineId, newText: "108005 运行中" });
    assert.equal(noopRes.unchanged, true);
    const afterNoop = store.getChangesReportSince("2026-12-19T20:00:00+08:00", { cursor: cursorBeforeNoop });
    assert.equal(afterNoop.items.length, 0, "Re-saving identical text must produce zero new incremental items");

    // Restart + next-day check preserves Dec 19 snapshot AND cross-day edit on Dec 20 keeps Dec 19 intact
    clockMs = Date.parse("2026-12-20T09:00:00+08:00");
    const restarted = makeStore();
    const dec19Restart = restarted.getDayFull("2026-12-19");
    assert.equal(
      dec19Restart.projectFootprints?.find((p) => p.projectId === projId)?.items.find((i) => i.lineId === exp1.lineId)?.leafText,
      "108005 运行中"
    );
    restarted.updateProjectItem(projId, { lineId: exp1.lineId, newText: "108005 次日结果验收" });
    const dec19AfterCrossDay = restarted.getDayFull("2026-12-19");
    assert.equal(
      dec19AfterCrossDay.projectFootprints?.find((p) => p.projectId === projId)?.items.find((i) => i.lineId === exp1.lineId)?.leafText,
      "108005 运行中",
      "Cross-day edit on Dec 20 must preserve Dec 19 wording"
    );

    // Dec 19 10-line coverage case: 109141-109150, only first 3 + last 3 marked doing, middle 4 text-only
    clockMs = Date.parse("2026-12-19T19:40:00+08:00");
    const covProj = makeStore().createProject({ title: "Rebuild 10行覆盖验证" }).id;
    const covStore = makeStore();
    const tenIds: string[] = [];
    for (let k = 0; k < 10; k++) {
      const it = covStore.addProjectItem(covProj, { content: `态 #${k + 1} 待填编号`, status: "todo" });
      tenIds.push(it.lineId);
    }
    const beforeBatch = covStore.getChangesReportSince("2026-12-19T19:00:00+08:00");
    clockMs = Date.parse("2026-12-19T19:46:00+08:00");
    for (let k = 0; k < 10; k++) {
      const jobNum = 109141 + k;
      const isDoing = k < 3 || k >= 7;
      covStore.updateProjectItem(covProj, {
        lineId: tenIds[k],
        newText: `态 #${k + 1} 作业 ${jobNum}`,
        ...(isDoing ? { status: "doing" as const } : {})
      });
    }
    const batchChanges = covStore.getChangesReportSince("2026-12-19T19:45:00+08:00", {
      cursor: beforeBatch.nextCursor
    });
    const covProjEntry = batchChanges.items.find((x) => x.kind === "project" && x.id === covProj);
    const covDailyEntry = batchChanges.items.find((x) => x.kind === "daily" && x.id === "2026-12-19");
    assert.ok(covProjEntry, "Project entry must appear in batch delta");
    assert.equal(
      covProjEntry.editedLines?.length,
      10,
      "All 10 edited lines (including 109144-109147 text-only) must be locatable in project editedLines"
    );
    const textOnlyEdited = (covProjEntry.editedLines || []).filter((l) => l.textEdited);
    assert.equal(textOnlyEdited.length, 4, "Exactly 4 lines (109144-109147) should be flagged textEdited");
    const doingInDay = (
      covStore
        .getDayFull("2026-12-19")
        .projectFootprints?.find((p) => p.projectId === covProj)?.items || []
    ).filter((i) => i.state === "doing");
    assert.equal(doingInDay.length, 6, "Active doing list must contain strictly 6 items, not 10");
    assert.equal(
      (covDailyEntry?.events || []).filter((e) => e.projectId === covProj && e.kind === "task").length,
      10,
      "Daily events must locate all 10 edited lines"
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.9.2 P1-2: deduplicates same-job receipts (108929), groups lifecycle events (108931), preserves distinct cluster/array/resubmissions (106713->107038)", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-v292-p1-2-"));
  try {
    let clockMs = Date.parse("2026-12-18T21:00:00+08:00");
    const makeStore = () => new FlowNoteStore(tmpDir, { now: () => new Date(clockMs) });
    const store = makeStore();
    const projId = store.createProject({ title: "S3 作业去重验收" }).id;
    const line60 = store.addProjectItem(projId, { content: "S3 #60 作业 108929", status: "done" }).lineId;
    const line61 = store.addProjectItem(projId, { content: "S3 #61 作业 108931", status: "doing" }).lineId;
    const lineIso = store.addProjectItem(projId, { content: "同号隔离验证", status: "doing" }).lineId;
    const lineRetry = store.addProjectItem(projId, { content: "S4 #156 作业 106713", status: "doing" }).lineId;

    // 1. Replay legacy 108929 duplicate success records directly in task-runs.json
    const ledger = store.loadTaskRunsLedger();
    ledger.byLine[`${projId}:${line60}`] = {
      projectId: projId,
      lineId: line60,
      currentAttemptId: "run_mxtw1aq2_ea45",
      attempts: [
        {
          attemptId: "run_l_fet4n250",
          jobId: "108929",
          cluster: "swluo",
          startedAt: "2026-12-18 09:42",
          endedAt: "2026-12-18 20:55",
          occurredDate: "2026-12-18",
          status: "succeeded",
          artifactStatus: "complete",
          receipt: "/work/s3/60/slurm-108929.out",
          recordedAt: "2026-12-18T12:55:00.000Z",
          recordedAtMs: Date.parse("2026-12-18T20:55:00+08:00")
        },
        {
          attemptId: "run_mxtw1aq2_ea45",
          jobId: "108929",
          cluster: "swluo",
          startedAt: "2026-12-18 09:42",
          endedAt: "2026-12-18 20:55",
          occurredDate: "2026-12-18",
          status: "succeeded",
          artifactStatus: "complete",
          receipt: "/work/s3/60/slurm-108929.out",
          continuedFromAttemptId: "run_l_fet4n250",
          recordedAt: "2026-12-18T12:56:00.000Z",
          recordedAtMs: Date.parse("2026-12-18T20:56:00+08:00")
        }
      ]
    };
    fs.writeFileSync(store.taskRunsPath, JSON.stringify(ledger, null, 2), "utf8");

    // Re-import the exact same receipt AND retry after restart
    const reimport1 = store.recordTaskRun(projId, {
      lineId: line60,
      jobId: "108929",
      cluster: "swluo",
      startedAt: "2026-12-18 09:42",
      endedAt: "2026-12-18 20:55",
      status: "succeeded",
      artifactStatus: "complete",
      receipt: "/work/s3/60/slurm-108929.out"
    });
    assert.equal(reimport1.deduplicated, true);
    const restarted = makeStore();
    const reimport2 = restarted.recordTaskRun(projId, {
      lineId: line60,
      jobId: "108929",
      cluster: "swluo",
      startedAt: "2026-12-18 09:42",
      endedAt: "2026-12-18 20:55",
      status: "succeeded",
      artifactStatus: "complete",
      receipt: "/work/s3/60/slurm-108929.out"
    });
    assert.equal(reimport2.deduplicated, true);

    const runsInfo = restarted.getProjectTaskRuns(projId);
    const rec60 = runsInfo.lines.find((l) => l.lineId === line60);
    assert.ok(rec60);
    assert.equal(rec60.deduplicatedRuns.length, 1, "108929 must collapse into 1 logical job submission");
    assert.equal(rec60.succeededJobCount, 1, "108929 succeededJobCount MUST be 1, not 2");
    assert.deepEqual(
      rec60.deduplicatedRuns[0].rawAttemptIds,
      ["run_l_fet4n250", "run_mxtw1aq2_ea45"],
      "Both raw legacy attempt IDs must remain traceable"
    );

    // 2. 108931: 1 submission with 4 status records (running -> queued -> running -> succeeded)
    clockMs = Date.parse("2026-12-18T10:00:00+08:00");
    restarted.recordTaskRun(projId, { lineId: line61, jobId: "108931", status: "running", startedAt: "2026-12-18 10:00" });
    clockMs = Date.parse("2026-12-18T11:00:00+08:00");
    restarted.recordTaskRun(projId, { lineId: line61, jobId: "108931", status: "queued" });
    clockMs = Date.parse("2026-12-18T12:00:00+08:00");
    restarted.recordTaskRun(projId, { lineId: line61, jobId: "108931", status: "running" });
    clockMs = Date.parse("2026-12-18T15:30:00+08:00");
    const r61Done = restarted.recordTaskRun(projId, {
      lineId: line61,
      jobId: "108931",
      status: "succeeded",
      endedAt: "2026-12-18 15:30",
      artifactStatus: "complete"
    });
    assert.equal(r61Done.deduplicatedRuns.length, 1, "108931 must be 1 submission");
    assert.equal(r61Done.deduplicatedRuns[0].statusEventCount, 4, "108931 must keep all 4 status transitions");
    assert.deepEqual(
      r61Done.deduplicatedRuns[0].statusEvents.map((e) => e.status),
      ["running", "queued", "running", "succeeded"]
    );

    // 3. Same numeric jobId on different clusters, different arrayIndex, or explicit newSubmission NEVER merge
    restarted.recordTaskRun(projId, { lineId: lineIso, jobId: "200001", cluster: "swluo", arrayIndex: "1", status: "succeeded" });
    restarted.recordTaskRun(projId, { lineId: lineIso, jobId: "200001", cluster: "Guo", arrayIndex: "1", status: "succeeded" });
    restarted.recordTaskRun(projId, { lineId: lineIso, jobId: "200001", cluster: "swluo", arrayIndex: "2", status: "succeeded" });
    const isoRes = restarted.recordTaskRun(projId, {
      lineId: lineIso,
      jobId: "200001",
      cluster: "swluo",
      arrayIndex: "1",
      newSubmission: true,
      status: "running"
    });
    assert.equal(isoRes.deduplicatedRuns.length, 4, "Different cluster, arrayIndex, or explicit newSubmission must stay separate");

    // 4. 106713 failed/partial -> 107038 queued resubmission regression guard
    const firstTry = restarted.recordTaskRun(projId, {
      lineId: lineRetry,
      jobId: "106713",
      status: "running",
      startedAt: "2026-12-18 08:00",
      idempotencyKey: "k_106713"
    });
    const retryTry = restarted.recordTaskRun(projId, {
      lineId: lineRetry,
      jobId: "107038",
      status: "queued",
      idempotencyKey: "k_107038",
      previousRunUpdate: {
        attemptId: firstTry.attempt.attemptId,
        status: "failed",
        artifactStatus: "partial",
        failureReason: "OOM",
        endedAt: "2026-12-18 14:00"
      }
    });
    const retryDup = restarted.recordTaskRun(projId, {
      lineId: lineRetry,
      jobId: "107038",
      status: "queued",
      idempotencyKey: "k_107038"
    });
    assert.equal(retryDup.deduplicated, true);
    assert.equal(retryDup.deduplicatedRuns.length, 2);
    assert.equal(retryDup.deduplicatedRuns[0].jobId, "106713");
    assert.equal(retryDup.deduplicatedRuns[0].status, "failed");
    assert.equal(retryDup.deduplicatedRuns[0].artifactStatus, "partial");
    assert.equal(retryDup.deduplicatedRuns[0].failureReason, "OOM");
    assert.equal(retryDup.deduplicatedRuns[1].jobId, "107038");
    assert.equal(retryDup.deduplicatedRuns[1].continuedFromAttemptId, firstTry.attempt.attemptId);
    assert.equal(retryTry.deduplicatedRuns.length, 2);
    assert.equal(restarted.getProjectTaskRuns(projId).lines.find(l => l.lineId === lineRetry)?.submissionCount, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.9.2 P1-3: 3-day snapshot fidelity, no fabricated missing middle day (108005), same-minute reset (#612), 3-way conflict (9421276), and honest duration backfill (109032)", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-v292-p1-3-"));
  try {
    let clockMs = Date.parse("2026-12-14T10:00:00+08:00");
    const makeStore = () => new FlowNoteStore(tmpDir, { now: () => new Date(clockMs) });
    const projId = makeStore().createProject({ title: "P1-3 时序与冲突验收" }).id;

    // 1. 3-day queued -> running -> succeeded sample
    const line3Day = makeStore().addProjectItem(projId, { content: "三日样本：排队中", status: "doing" }).lineId;
    // 108005: Dec 14 queued, Dec 15 untouched, Dec 16 completed
    const line108005 = makeStore().addProjectItem(projId, { content: "108005 排队中", status: "doing" }).lineId;

    clockMs = Date.parse("2026-12-15T14:00:00+08:00");
    makeStore().updateProjectItem(projId, { lineId: line3Day, newText: "三日样本：运行中" });

    clockMs = Date.parse("2026-12-16T18:00:00+08:00");
    makeStore().updateProjectItem(projId, { lineId: line3Day, newText: "三日样本：已完成", status: "done" });
    makeStore().updateProjectItem(projId, { lineId: line108005, newText: "108005 已完成", status: "done" });

    const restarted = makeStore();
    const d14 = restarted.getDayFull("2026-12-14").projectFootprints?.[0]?.items || [];
    const d15 = restarted.getDayFull("2026-12-15").projectFootprints?.[0]?.items || [];
    const d16 = restarted.getDayFull("2026-12-16").projectFootprints?.[0]?.items || [];
    assert.equal(d14.find((i) => i.lineId === line3Day)?.leafText, "三日样本：排队中");
    assert.equal(d15.find((i) => i.lineId === line3Day)?.leafText, "三日样本：运行中");
    assert.equal(d16.find((i) => i.lineId === line3Day)?.leafText, "三日样本：已完成");
    assert.equal(
      d15.find((i) => i.lineId === line108005),
      undefined,
      "Missing middle day (Dec 15) for 108005 MUST NOT be fabricated"
    );

    // 2. #612 same-minute running -> reset not_started on Dec 18 16:47, then new job 109150 on Dec 19 19:47
    clockMs = Date.parse("2026-12-18T16:47:10+08:00");
    const line612 = makeStore().addProjectItem(projId, { content: "S4 #612", status: "doing" }).lineId;
    makeStore().recordTaskRun(projId, { lineId: line612, status: "running", occurredDate: "2026-12-18" });
    clockMs = Date.parse("2026-12-18T16:47:42+08:00");
    makeStore().recordTaskRun(projId, { lineId: line612, status: "not_started", occurredDate: "2026-12-18" });

    clockMs = Date.parse("2026-12-19T19:47:00+08:00");
    makeStore().updateProjectItem(projId, { lineId: line612, newText: "S4 #612 109150", status: "doing" });
    makeStore().recordTaskRun(projId, {
      lineId: line612,
      jobId: "109150",
      status: "running",
      startedAt: "2026-12-19 19:47",
      occurredDate: "2026-12-19"
    });

    const d18_612 = makeStore().getDayFull("2026-12-18").projectFootprints?.[0]?.items.find((i) => i.lineId === line612);
    const d19_612 = makeStore().getDayFull("2026-12-19").projectFootprints?.[0]?.items.find((i) => i.lineId === line612);
    assert.equal(d18_612?.state, "todo", "#612 must resolve to not_started/todo at end of Dec 18");
    assert.equal(d18_612?.runStatus, "not_started");
    assert.equal(d19_612?.state, "doing", "#612 must show 109150 running on Dec 19");
    assert.equal(d19_612?.runStatus, "running");

    // 3. 9421276 conflict: checked done + failed run + unknown artifact -> succeededJobCount = 0 + conflict flag
    clockMs = Date.parse("2026-12-18T09:00:00+08:00");
    const line942 = makeStore().addProjectItem(projId, { content: "9421276 宽能带计算", status: "done" }).lineId;
    makeStore().recordTaskRun(projId, {
      lineId: line942,
      jobId: "9421276",
      status: "failed",
      artifactStatus: "unknown",
      failureReason: "超时",
      occurredDate: "2026-12-18"
    });
    const d18_942 = makeStore().getDayFull("2026-12-18").projectFootprints?.[0]?.items.find((i) => i.lineId === line942);
    assert.equal(d18_942?.userChecked, true);
    assert.equal(d18_942?.runStatus, "failed");
    assert.equal(d18_942?.artifactStatus, "unknown");
    assert.equal(d18_942?.succeededJobCount, 0);
    assert.equal(d18_942?.statusConflict, true);
    assert.ok(d18_942?.reviewHint?.includes("待核"));

    // 4. 109032 honest duration: check-only time -> "耗时未知" (never 0 min); receipt backfill updates duration!
    clockMs = Date.parse("2026-12-18T06:49:00+08:00");
    const line109032 = makeStore().addProjectItem(projId, { content: "109032 计算任务", status: "done" }).lineId;
    makeStore().recordTaskRun(projId, {
      lineId: line109032,
      jobId: "109032",
      status: "succeeded",
      startedAt: "2026-12-18 06:49",
      endedAt: "2026-12-18 06:49",
      occurredDate: "2026-12-18"
    });
    const beforeReceipt = makeStore().getDayFull("2026-12-18").projectFootprints?.[0]?.items.find((i) => i.lineId === line109032);
    assert.equal(beforeReceipt?.durationKnown, false);
    assert.equal(beforeReceipt?.durationDisplay, "耗时未知");

    // Backfill credible receipt start/end -> duration auto-calculates (90 min = 1小时30分钟)
    clockMs = Date.parse("2026-12-18T07:05:00+08:00");
    makeStore().recordTaskRun(projId, {
      lineId: line109032,
      jobId: "109032",
      status: "succeeded",
      startedAt: "2026-12-18 05:19",
      endedAt: "2026-12-18 06:49",
      receipt: "/work/109032/slurm.out",
      artifactStatus: "complete",
      occurredDate: "2026-12-18"
    });
    const afterReceipt = makeStore().getDayFull("2026-12-18").projectFootprints?.[0]?.items.find((i) => i.lineId === line109032);
    assert.equal(afterReceipt?.durationKnown, true);
    assert.equal(afterReceipt?.durationMinutes, 90);
    assert.equal(afterReceipt?.durationDisplay, "1小时30分钟");
    assert.equal(afterReceipt?.succeededJobCount, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("v2.9.2 P2-4: date-scoped eventInstanceId, changeReason (backfill vs today_new), parent rename silence, resumable nextCursor & same-second dual writes, plus bare chapter 3.1/4.1 regression", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-v292-p2-4-"));
  try {
    let clockMs = Date.parse("2026-12-18T10:00:00+08:00");
    const makeStore = () => new FlowNoteStore(tmpDir, { now: () => new Date(clockMs) });
    const projId = makeStore().createProject({ title: "P2-4 增量与游标验收" }).id;
    const parentId = makeStore().addProjectItem(projId, { content: "阶段一：原始父标题", status: "todo" }).lineId;
    const childId = makeStore().addProjectItem(projId, {
      content: "作业 108929 计算",
      parentId,
      status: "doing"
    }).lineId;

    // Dec 19: mark 108929 done -> creates distinct date instances for Dec 18 (doing) & Dec 19 (done)
    clockMs = Date.parse("2026-12-19T09:30:00+08:00");
    makeStore().updateProjectItem(projId, { lineId: childId, status: "done" });

    const r1 = makeStore().getChangesReportSince("2026-12-18T00:00:00+08:00");
    const r2 = makeStore().getChangesReportSince("2026-12-18T00:00:00+08:00");
    const d18Evs1 = r1.items.find((i) => i.kind === "daily" && i.id === "2026-12-18")?.events || [];
    const d19Evs1 = r1.items.find((i) => i.kind === "daily" && i.id === "2026-12-19")?.events || [];
    const d18Ev = d18Evs1.find((e) => e.lineId === childId);
    const d19Ev = d19Evs1.find((e) => e.lineId === childId);
    assert.ok(d18Ev && d19Ev, "Both Dec 18 doing and Dec 19 done must be traceable");
    assert.notEqual(
      d18Ev.eventInstanceId,
      d19Ev.eventInstanceId,
      "Cross-day events MUST have unique date-scoped eventInstanceId"
    );
    assert.equal(d18Ev.eventInstanceId, `task:${projId}:${childId}@2026-12-18`);
    assert.equal(d19Ev.eventInstanceId, `task:${projId}:${childId}@2026-12-19`);
    assert.equal(d19Ev.occurredDate, "2026-12-19");
    assert.ok(d19Ev.recordedAt && d19Ev.detectedAt);

    // Repeat read on identical window must be 100% stable (no doubling)
    const d19Evs2 = r2.items.find((i) => i.kind === "daily" && i.id === "2026-12-19")?.events || [];
    assert.deepEqual(
      d19Evs1.map((e) => e.eventInstanceId),
      d19Evs2.map((e) => e.eventInstanceId)
    );

    // Querying past nextCursor with no new changes MUST return empty
    const emptyRes = makeStore().getChangesReportSince("2026-12-18T00:00:00+08:00", {
      cursor: r2.nextCursor
    });
    assert.equal(emptyRes.items.length, 0, "Past nextCursor with zero writes must return empty");

    // Dec 19 backfill of a Dec 18 completed job -> changeReason === "backfill", occurredDate === "2026-12-18"
    clockMs = Date.parse("2026-12-19T14:00:00+08:00");
    const backfillLine = makeStore().addProjectItem(projId, { content: "补录作业 108999", status: "done" }).lineId;
    makeStore().recordTaskRun(projId, {
      lineId: backfillLine,
      jobId: "108999",
      status: "succeeded",
      occurredDate: "2026-12-18",
      startedAt: "2026-12-18 11:00",
      endedAt: "2026-12-18 15:00"
    });
    const backfillRep = makeStore().getChangesReportSince("2026-12-18T00:00:00+08:00", {
      cursor: emptyRes.nextCursor
    });
    const dec18BackfillDaily = backfillRep.items.find((i) => i.kind === "daily" && i.id === "2026-12-18");
    const runBackfillEv = dec18BackfillDaily?.events?.find((e) => e.kind === "run" && e.jobId === "108999");
    assert.ok(runBackfillEv, "Backfilled Dec 18 run must appear on Dec 18 delta");
    assert.equal(runBackfillEv.occurredDate, "2026-12-18");
    assert.equal(runBackfillEv.changeReason, "backfill");
    assert.ok(runBackfillEv.recordedAt.startsWith("2026-12-19"), "recordedAt must reflect Dec 19 entry date");

    // Renaming ONLY the parent heading must NEVER emit child completion events
    clockMs = Date.parse("2026-12-19T15:00:00+08:00");
    makeStore().updateProjectItem(projId, { lineId: parentId, newText: "阶段一：重命名父标题" });
    const afterRename = makeStore().getChangesReportSince("2026-12-18T00:00:00+08:00", {
      cursor: backfillRep.nextCursor
    });
    const childDoneReemit = afterRename.items
      .filter((i) => i.kind === "daily")
      .flatMap((i) => i.events || [])
      .filter((e) => e.lineId === childId);
    assert.equal(childDoneReemit.length, 0, "Renaming parent must never emit child completion events");

    // Two distinct writes in the EXACT SAME SECOND must BOTH be read once via nextCursor!
    const fixedSameSecondMs = Date.parse("2026-12-19T16:00:00+08:00");
    clockMs = fixedSameSecondMs;
    const sameSecA = makeStore().addProjectItem(projId, { content: "同秒写入 A", status: "doing" }).lineId;
    const scanA = makeStore().getChangesReportSince("2026-12-18T00:00:00+08:00", {
      cursor: afterRename.nextCursor
    });
    assert.ok(
      scanA.items.some((i) => i.kind === "daily" && i.events?.some((e) => e.lineId === sameSecA)),
      "First write in same second must be read"
    );
    // Keep exact same millisecond timestamp for the second write!
    const sameSecB = makeStore().addProjectItem(projId, { content: "同秒写入 B", status: "doing" }).lineId;
    const scanB = makeStore().getChangesReportSince("2026-12-18T00:00:00+08:00", {
      cursor: scanA.nextCursor
    });
    assert.ok(
      scanB.items.some((i) => i.kind === "daily" && i.events?.some((e) => e.lineId === sameSecB)),
      "Second write in the exact same second MUST still be read via nextCursor"
    );
    assert.ok(
      !scanB.items.some((i) => i.kind === "daily" && i.events?.some((e) => e.lineId === sameSecA)),
      "First write must NOT be duplicated in second cursor read"
    );
    const scanAfterBoth = makeStore().getChangesReportSince("2026-12-18T00:00:00+08:00", {
      cursor: scanB.nextCursor
    });
    assert.equal(scanAfterBoth.items.length, 0);

    // Regression: bare chapter numbers 3.1 / 4.1 must NOT fabricate dates while explicit 2026-12-19 headings work
    const projPath = path.join(tmpDir, "projects", `${projId}.md`);
    const curMd = fs.readFileSync(projPath, "utf8");
    fs.writeFileSync(
      projPath,
      `${curMd}\n<!-- flownote:notes-start -->\n## 任务笔记\n### 3.1 模型参数说明\n### 4.1 激子波函数分析\n### 2026-12-19 真实日期小节\n结论记录。\n`,
      "utf8"
    );
    assert.equal(makeStore().getDayProjectFootprints("2026-03-01").length, 0, "3.1 must never trigger 2026-03-01");
    assert.equal(makeStore().getDayProjectFootprints("2026-04-01").length, 0, "4.1 must never trigger 2026-04-01");
    assert.ok(
      makeStore().getDayProjectFootprints("2026-12-19").some((p) => p.projectId === projId),
      "Explicit 2026-12-19 dated heading must still be recognized"
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});







import { candidateJob, autoJob, jobMismatch } from "./jobEvidence.js";
test("job evidence A2/B2: safe extraction and edited identity", () => {
  const url = "https://example.org/course/3111026.html";
  for (const text of [url, "20261224", "31104 态", "31,104 态", "/data/3111026/file", "123456"]) {
    assert.equal(candidateJob(text), undefined);
  }
  assert.equal(candidateJob("110407", "QE"), "110407");
  for (const text of [url + " JobID 110407", "JobID 110407 " + url]) assert.equal(candidateJob(text), "110407");
  assert.equal(autoJob("GW 110269", { jobId: "110270", status: "running", artifactStatus: "unknown" }), undefined);
  assert.ok(jobMismatch("109452", "02109452"));
});

test("job evidence A1/A3/B1: count evidence, preserve unknown records and quarantine mismatches", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "flow-jobs-"));
  try {
    const store = new FlowNoteStore(tmp);
    const id = store.createProject({ title: "test" }).id;
    const add = (content: string) => store.addProjectItem(id, { content, status: "doing" }).lineId;
    const rows = ["QE", "目录确认", "110407", "110408", "110409", "110410", "110411"];
    const ids = rows.map(add);
    rows.forEach((text, i) => store.recordTaskRun(id, { lineId: ids[i], jobId: i >= 2 ? text : undefined, status: i === 1 ? "succeeded" : "running", source: "ui_click" }));
    const report = () => new FlowNoteStore(tmp).getProjectTaskRuns(id);
    const counts = () => { const j = report().summary.jobSummary; return [j.registered, j.confirmedSuccess, j.verified]; };
    assert.equal(report().lines.length, 7);
    assert.deepEqual(counts(), [5,0,0]);
    store.recordTaskRun(id, { lineId: add("https://example.org/3111026.html"), jobId: "3111026", source: "ui_click", status: "running" });
    const receipt = { lineId: ids[2], jobId: rows[2], source: "mcp_receipt", status: "succeeded" } as const;
    store.recordTaskRun(id, receipt);
    assert.deepEqual(counts(), [5,1,0]);
    for (let n = 0; n < 2; n++) store.recordTaskRun(id, { ...receipt, artifactStatus: "complete" });
    assert.deepEqual(counts(), [5,1,1]);
    const gw = add("GW 110269"), bse = add("BSE02 110270");
    store.recordTaskRun(id, { lineId: gw, jobId: "110270", status: "running" });
    store.recordTaskRun(id, { lineId: bse, jobId: "110270", status: "queued" });
    const ledger = store.loadTaskRunsLedger();
    ledger.byLine[id + ":gone"] = { ...ledger.byLine[id + ":" + gw], lineId: "gone" };
    fs.writeFileSync(store.taskRunsPath, JSON.stringify(ledger));
    const before = fs.readFileSync(store.taskRunsPath, "utf8");
    assert.equal(report().lines.find(l => l.lineId === gw)?.statusConflict, true);
    assert.equal(report().lines.find(l => l.lineId === bse)?.runStatus, "queued");
    assert.deepEqual(counts(), [6,1,1]);
    assert.equal(fs.readFileSync(store.taskRunsPath, "utf8"), before);
  } finally { fs.rmSync(tmp, {recursive:true,force:true}); }
});

test("C2/C3/C4 and P2: reopen, retain previous day, protect evidence, prefer receipt time", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "flow-reopen-"));
  try {
    const store = new FlowNoteStore(tmp);
    const id = store.createProject({title:"sample"}).id;
    const lineId = store.addProjectItem(id, {content:"GW 109591", status:"doing"}).lineId;
    const old = { lineId, jobId:"109591", status:"succeeded", source:"ui_click", startedAt:"2026-12-22 12:58", endedAt:"2026-12-22 16:18" } as const;
    store.recordTaskRun(id,old);
    store.recordTaskRun(id,{lineId,jobId:old.jobId,source:"mcp_receipt",status:"running",occurredDate:"2026-12-23",artifactStatus:"partial",summary:"36/127"});
    store.recordTaskRun(id,old);
    const row = new FlowNoteStore(tmp).getProjectTaskRuns(id).lines[0];
    assert.equal(row.artifactStatus,"partial");
    assert.equal(row.durationKnown,false);
    assert.equal(row.attempts[0].endedAt,undefined);
    assert.equal(row.attempts[0].statusHistory?.[0].endedAt,old.endedAt);
    assert.equal(store.getDayFull("2026-12-22").projectFootprints?.[0].items.find(i=>i.lineId===lineId)?.runStatus,"succeeded");
    for (const reverse of [true,false]) {
      const line = store.addProjectItem(id,{content:"GW 108931",status:"doing"}).lineId;
      const steps = [
        {status:"running",startedAt:"2026-12-18 09:44"}, {status:"queued"}, {status:"running",startedAt:"2026-12-18 16:46"},
        {status:"succeeded",startedAt:"2026-12-18 17:11",endedAt:"2026-12-19 04:43",source:"mcp_receipt",artifactStatus:"complete"}
      ] as const;
      for (const entry of reverse ? [...steps].reverse() : steps) store.recordTaskRun(id,{...entry,lineId:line,jobId:"108931"});
      store.recordTaskRun(id,{lineId:line,jobId:"108931",status:"running",source:"ui_click"});
      const result = store.getProjectTaskRuns(id).lines.find(l=>l.lineId===line)!;
      assert.equal(result.durationMinutes,692);
      assert.equal(result.artifactStatus,"complete");
    }
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
});

test("legacy desktop ts only, day-end snapshots, failed read cannot replace ledger", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "flow-history-"));
  try {
    const store = new FlowNoteStore(tmp);
    const id = store.createProject({title:"history"}).id;
    const lineId = store.addProjectItem(id,{content:"GW 109591",status:"doing"}).lineId;
    store.recordTaskRun(id,{lineId,jobId:"109591",status:"running",occurredDate:"2026-12-22"});
    const ledger = JSON.parse(fs.readFileSync(store.taskRunsPath,"utf8"));
    const record = ledger.byLine[id+":"+lineId].attempts[0];
    record.statusHistory = [
      {status:"succeeded", ts:"2026-12-22 16:18", recordedAtMs:1, source:"ui_click"},
      {status:"running", ts:"2026-12-23 12:00", recordedAtMs:2, source:"ui_click"}
    ];
    record.artifactStatus = "complete";
    record.endedAt = "2026-12-22 16:18";
    fs.writeFileSync(store.taskRunsPath, JSON.stringify(ledger));
    const item = store.getDayFull("2026-12-23").projectFootprints?.[0]?.items.find(row=>row.lineId===lineId);
    assert.equal(item?.runStatus,"running");
    assert.equal(item?.artifactStatus,"unknown");
    assert.equal(item?.durationKnown,false);
    fs.writeFileSync(store.taskRunsPath, "{broken");
    assert.throws(()=>store.recordTaskRun(id,{lineId,status:"running"}),/task-runs.json/);
    assert.equal(fs.readFileSync(store.taskRunsPath,"utf8"),"{broken");
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
});

test("B2/C4: stable original, independent copies, scheduler isolation and date-scoped correction events", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "flow-identity-"));
  try {
    let clock = new Date("2026-12-22T16:18:00+08:00");
    const store = new FlowNoteStore(tmp, {now:()=>clock});
    const id = store.createProject({title:"identity"}).id;
    const add = (content: string) => store.addProjectItem(id, {content, status:"doing"}).lineId;
    const lineId = add("GW 109591");
    const run = {lineId, jobId:"109591",scheduler:"slurm",cluster:"test"};
    const first = store.recordTaskRun(id,{...run,status:"succeeded",source:"ui_click",endedAt:"2026-12-22 16:18"});
    const start = "2026-12-21T00:00:00+08:00";
    store.getChangesReportSince(start);
    clock = new Date("2026-12-23T10:00:00+08:00");
    const reopened=store.recordTaskRun(id,{...run,status:"running",source:"mcp_receipt",artifactStatus:"partial",summary:"36/127"});
    assert.equal(first.attempt.attemptId,reopened.attempt.attemptId);
    const report=store.getChangesReportSince(start);
    const changes=report.items.flatMap(i=>i.events || []).filter(e=>e.kind==="run" && e.lineId===lineId);
    assert.ok(changes.some(e=>e.eventDate==="2026-12-22" && e.state==="succeeded" && e.changeType!=="retracted"));
    assert.ok(changes.some(e=>e.eventDate==="2026-12-23" && e.state==="running" && e.artifactStatus==="partial"));
    assert.equal(store.getChangesReportSince(start,{cursor:report.nextCursor}).items.length,0);
    const copy=add("GW 109591");
    assert.notEqual(lineId,copy);
    assert.ok(!store.getProjectTaskRuns(id).lines.some(l=>l.lineId===copy));
    store.recordTaskRun(id,{...run,scheduler:"pbs",status:"queued"});
    assert.equal(store.getProjectTaskRuns(id).summary.totalSubmissions,2);
    const other=add("BSE02 110270");
    store.recordTaskRun(id,{lineId:other,jobId:"110270",status:"queued"});
    const mismatch=add("GW 110269");
    store.recordTaskRun(id,{lineId:mismatch,jobId:"110270",status:"running"});
    const issues=store.getChangesReportSince(start).items.flatMap(i=>i.events || []);
    assert.ok(issues.some(e=>e.lineId===mismatch && e.reviewHint?.includes("110269")));
    assert.ok(store.getDayFull("2026-12-23").projectFootprints?.[0]?.items.some(i=>i.lineId===mismatch && i.reviewHint?.includes("110269")));
    const same = add("BSE02 110270");
    store.recordTaskRun(id,{lineId:same,jobId:"110270",status:"succeeded",receipt:"done.log",artifactStatus:"complete"});
    const totals = store.getProjectTaskRuns(id).summary;
    assert.equal(totals.totalSubmissions,3);
    assert.equal(totals.succeededJobCount,1);
    assert.equal(totals.jobSummary.verified,1);
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
});

test("v2.9.7: real competing MCP stdio processes serialize read-modify-write and reject stale field",async()=>{
  const {Client}=await import("@modelcontextprotocol/sdk/client/index.js");
  const {StdioClientTransport}=await import("@modelcontextprotocol/sdk/client/stdio.js");
  const {fileURLToPath}=await import("node:url");
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"flownote-parallel-"));
  const clients:InstanceType<typeof Client>[]=[];
  try{
    fs.mkdirSync(path.join(root,"projects"),{recursive:true});
    fs.writeFileSync(path.join(root,"projects","p_test.md"),"# Concurrent QA\n<!-- project-meta: created=2026-12-25T12:00 archived=false -->\n\n## 任务大纲\n- [ ] original <!-- id:task_a -->\n");
    for(let i=0;i<2;i++){
      const c=new Client({name:"parallel-qa",version:"1"});
      await c.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL("./index.js",import.meta.url))],env:{...Object.fromEntries(Object.entries(process.env).filter((v):v is [string,string]=>typeof v[1]==="string")),FLOWNOTE_DIR:root,FLOWNOTE_READONLY:"false"}}));
      clients.push(c);
    }
    const appends=await Promise.all(Array.from({length:12},(_,i)=>clients[i%2].callTool({name:"add_project_item",arguments:{project_id_or_title:"p_test",content:"concurrent_record_"+i,item_type:"todo"}})));
    assert.ok(appends.every(x=>!x.isError));
    const file=path.join(root,"projects","p_test.md");
    let raw=fs.readFileSync(file,"utf8");
    for(let i=0;i<12;i++)assert.ok(raw.includes("concurrent_record_"+i));
    const first=await clients[0].callTool({name:"update_project_item",arguments:{project_id_or_title:"p_test",line_id:"task_a",expected_text:"original",new_text:"first update"}});
    assert.ok(!first.isError);
    const second=await clients[1].callTool({name:"update_project_item",arguments:{project_id_or_title:"p_test",line_id:"task_a",expected_text:"original",new_text:"stale update"}});
    assert.ok(second.isError);
    raw=fs.readFileSync(file,"utf8");assert.ok(raw.includes("first update"));assert.ok(!raw.includes("stale update"));
    const conflicts=fs.readdirSync(path.join(root,".flownote","conflicts"));assert.equal(conflicts.length,1);assert.ok(fs.readFileSync(path.join(root,".flownote","conflicts",conflicts[0]),"utf8").includes("stale update"));
  }finally{for(const c of clients)await c.close();fs.rmSync(root,{recursive:true,force:true});}
});
test("v2.9.7: crashed lock owner can be recovered without deleting the next lock",async()=>{
 const {withDataLock}=await import("./dataLock.js");
 const {spawn}=await import("node:child_process");
 const {pathToFileURL}=await import("node:url");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"flownote-dead-lock-"));
 let child:ReturnType<typeof spawn>|undefined;
 try{
  const moduleUrl=new URL("./dataLock.js",import.meta.url).href;
  const js="import {withDataLock} from "+JSON.stringify(moduleUrl)+";withDataLock("+JSON.stringify(root)+",()=>{console.log('LOCKED');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,30000);});";
  child=spawn(process.execPath,["--input-type=module","-e",js],{stdio:["ignore","pipe","pipe"]});
  await new Promise<void>((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error("child not locked")),6000);child!.stdout!.on("data",b=>{if(String(b).includes("LOCKED")){clearTimeout(timeout);resolve()}});child!.on("error",reject)});
  const exited=new Promise<void>(resolve=>child!.once("exit",()=>resolve()));child.kill();await exited;
  withDataLock(root,()=>fs.writeFileSync(path.join(root,"after.txt"),"durable"));
  assert.equal(fs.readFileSync(path.join(root,"after.txt"),"utf8"),"durable");
  assert.ok(!fs.existsSync(path.join(root,".flownote",".write-lock")));
  assert.equal(fs.readdirSync(path.join(root,".flownote")).filter(x=>x.startsWith(".write-lock-abandoned-")).length,1);
 }finally{child?.kill();fs.rmSync(root,{recursive:true,force:true});}
});

test("v2.9.9: MCP stage net-zero, independent receipt, stable move and removal",()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"flow-stage-"));
 try {
  let now=new Date(2026,11,24,21,22);
  const store=new FlowNoteStore(tmp,{now:()=>now});
  const a=store.createProject({title:"Planning"}).id,b=store.createProject({title:"Research"}).id;
  const lid=store.addProjectItem(a,{content:"QE 123456",status:"doing"}).lineId;
  const note=store.addProjectItem(a,{content:"Read a chapter",status:"doing"}).lineId;
  const run=store.recordTaskRun(a,{lineId:lid,jobId:"123456",status:"running",source:"ui_click"});
  const before=new Date(2026,11,26,9,0).toISOString();
  now=new Date(2026,11,26,10,35);
  const toggle=(lineId:string,status:"doing"|"done")=>store.updateProjectItem(a,{lineId,status});
  toggle(note,"done");toggle(note,"doing");
  const raw=JSON.parse(fs.readFileSync(store.footprintsPath,"utf8"));
  assert.ok(raw["2026-12-26"][a].netZeroLineIds[note]);
  assert.equal(raw["2026-12-26"][a].items[note],undefined);
  assert.ok(!store.getDayFull("2026-12-26").projectFootprints?.find(p=>p.projectId===a)?.items.find(i=>i.lineId===note));
  toggle(lid,"done");toggle(lid,"doing");
  store.recordTaskRun(a,{lineId:lid,jobId:"123456",status:"succeeded",artifactStatus:"complete",source:"mcp_receipt",receipt:"synthetic verification"});
  assert.equal(store.getProjectTaskRuns(a).summary.jobSummary.confirmedSuccess,1);
  const dest=path.join(store.projectsDir,b+".md"),src=path.join(store.projectsDir,a+".md");
  const lines=fs.readFileSync(src,"utf8").split(/\r?\n/);
  const row=lines.find(l=>l.includes("id:"+lid))!;
  assert.ok(row);
  fs.writeFileSync(src,lines.filter(l=>l!==row).join("\n"));
  fs.appendFileSync(dest,"\n"+row+"\n");
  store.recordMigration({ts:now.toISOString(),epochMs:now.getTime(),action:"move_to_project",sourceKind:"project",sourceId:a,targetKind:"project",targetId:b,items:[{id:lid,type:"todo",text:"QE 123456",indent:0,done:false,doing:true}]});
  assert.equal(store.getProjectTaskRuns(a).summary.jobSummary.registered,0);
  assert.equal(store.getProjectTaskRuns(b).summary.jobSummary.registered,1);
  assert.equal(store.getProjectTaskRuns(b).summary.jobSummary.confirmedSuccess,1);
  const again=store.recordTaskRun(b,{lineId:lid,jobId:"123456",status:"succeeded",artifactStatus:"complete",source:"mcp_receipt",receipt:"synthetic verification"});
  assert.equal(again.attempt.attemptId,run.attempt.attemptId);
  now=new Date(2026,11,26,10,40);
  store.deleteProjectItem(a,{lineId:note});
  const changes=store.getChangesReportSince(before);
  assert.ok(changes.items.some(i=>i.events?.some(e=>e.kind==="lifecycle"&&e.lineId===note&&e.state==="removed")));
  assert.equal(store.getProjectTaskRuns(b).summary.jobSummary.verified,1);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});

test("project board is readable without polluting task counts or losing cards on append",()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"fn-board-"));
 try{
  const store=new FlowNoteStore(tmp);
  const token=Buffer.from(JSON.stringify({n1:{id:"n1",title:"Demo",body:"- [x] inside card\n![pic](assets/img_demo.png)"}})).toString("base64");
  const raw="# Example\n<!-- project-meta: created=2026-01-02 archived=false boardV1="+token+" -->\n\n## 任务大纲\n- [ ] Item\n";
  fs.mkdirSync(path.join(tmp,"projects"),{recursive:true});
  fs.writeFileSync(path.join(tmp,"projects","sample.md"),raw);
  store.appendProjectNote("sample","primary");
  const saved=store.getProject("sample").content;
  assert.ok(saved.includes(token));assert.ok(saved.includes("primary"));
  assert.ok(!presentProject(saved).includes(token));
  assert.ok(presentProject(saved).includes("inside card"));
  assert.ok(extractAssetPaths(saved).some(p=>p.includes("img_demo.png")));
  assert.equal(store.listProjects()[0].totalTodos,1);
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
});

import { classifyLineJobEvidence, extractDependencyJobIds } from "./jobEvidence.js";

test("v2.10.1 P0 & P2: get_project and get_changes_since share unified NoteBoard presentation, exclude archived bodies/assets, preserve file bytes, and emit changedCards", async () => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const { fileURLToPath } = await import("node:url");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fn-v2101-p0-p2-"));
  let client: InstanceType<typeof Client> | undefined;
  try {
    fs.mkdirSync(path.join(tmp, "projects"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "assets"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "assets", "active_card.png"), "png-active");
    fs.writeFileSync(path.join(tmp, "assets", "archived_secret.png"), "png-archived");

    // Linked target project
    const pTargetPath = path.join(tmp, "projects", "p_example.md");
    fs.writeFileSync(
      pTargetPath,
      "# Target Project\n<!-- project-meta: created=2026-12-20T10:00 archived=false -->\n\n## 任务大纲\n- [-] Linked task <!-- id:l_unique --> <!-- doing:2026-12-25 10:00 -->\n",
      "utf8"
    );

    // Exact report §2 board object (+ multi-level child, empty title, Chinese & LaTeX formula, archived parent with active child, and unsaved summary check)
    const boardObj = {
      main: { id: "main", title: "main", x: 0, y: 0 },
      n1: {
        id: "n1",
        title: "n1",
        x: 0,
        y: 0,
        parent: "main",
        body: "CHILD_CONTENT 中文与公式 $\\Sigma(\\omega) = iGW$ ![fig](assets/active_card.png)",
        links: [
          { project: "p_example", line: "l_unique" },
          { project: "p_missing", line: "l_ghost" }
        ]
      },
      n1_sub: { id: "n1_sub", title: "", x: 10, y: 40, parent: "n1", body: "DEEP_NESTED_CONTENT" },
      nArchivedParent: { id: "nArchivedParent", title: "HiddenParentTitle", x: 0, y: 0, body: "HIDDEN_PARENT_BODY", archived: true },
      nOrphanActive: { id: "nOrphanActive", title: "ActiveChildOfArchived", x: 20, y: 80, parent: "nArchivedParent", body: "PROMOTED_ACTIVE_CHILD" },
      nSummary: { id: "nSummary", title: "nSummary", x: 0, y: 0, body: "SUMMARY_CONTENT" },
      n2: {
        id: "n2",
        title: "n2",
        x: 0,
        y: 0,
        body: "HIDDEN_CONTENT ![secret](assets/archived_secret.png)",
        archived: true
      }
    };
    const token = Buffer.from(JSON.stringify(boardObj), "utf8").toString("base64");
    // Flush `-->` without trailing space to verify regex boundary resilience
    const pBoardPath = path.join(tmp, "projects", "p_board.md");
    const pBoardRaw = `# Board Project\n<!-- project-meta: created=2026-12-25T10:00 updated=2026-12-27T18:00 archived=false boardV1=${token}-->\n\n## 任务大纲\n- [ ] Outline item <!-- id:l_item1 -->\n\n<!-- flownote:notes-start -->\n## 任务笔记\n\nMAIN_CONTENT\n`;
    fs.writeFileSync(pBoardPath, pBoardRaw, "utf8");

    // Legacy boardless project + main-only board + corrupt board project
    const pLegacyPath = path.join(tmp, "projects", "p_legacy.md");
    fs.writeFileSync(
      pLegacyPath,
      "# Legacy Project\n<!-- project-meta: created=2026-12-20T09:00 archived=false -->\n\n## 任务大纲\n- [ ] Legacy todo <!-- id:l_leg -->\n\n<!-- flownote:notes-start -->\n## 任务笔记\n\nLEGACY_NOTE_ONLY\n",
      "utf8"
    );
    const mainOnlyToken = Buffer.from(
      JSON.stringify({
        main: { id: "main", title: "", x: 0, y: 0 },
        nSummary: { id: "nSummary", title: "总结笔记", x: 322, y: 0, body: "" }
      }),
      "utf8"
    ).toString("base64");
    const pMainOnlyPath = path.join(tmp, "projects", "p_main_only.md");
    fs.writeFileSync(
      pMainOnlyPath,
      `# Main Only\n<!-- project-meta: created=2026-12-25T11:00 archived=false boardV1=${mainOnlyToken} -->\n\n## 任务大纲\n- [ ] Item <!-- id:l_m1 -->\n\n<!-- flownote:notes-start -->\n## 任务笔记\n\nONLY_MAIN_TEXT\n`,
      "utf8"
    );
    const pCorruptPath = path.join(tmp, "projects", "p_corrupt.md");
    const corruptRaw =
      "# Corrupt Board\n<!-- project-meta: created=2026-12-25T12:00 archived=false boardV1=!!!NOT_VALID_BASE64!!! -->\n\n## 任务大纲\n- [ ] Item <!-- id:l_c1 -->\n\n<!-- flownote:notes-start -->\n## 任务笔记\n\nSAFE_MAIN_BODY\n";
    fs.writeFileSync(pCorruptPath, corruptRaw, "utf8");

    const bytesBeforeBoard = fs.readFileSync(pBoardPath);
    const bytesBeforeCorrupt = fs.readFileSync(pCorruptPath);

    client = new Client({ name: "v2101-qa", version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [fileURLToPath(new URL("./index.js", import.meta.url))],
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter((v): v is [string, string] => typeof v[1] === "string")
          ),
          FLOWNOTE_DIR: tmp,
          FLOWNOTE_READONLY: "false"
        }
      })
    );

    const countOccurrences = (haystack: string, needle: string) =>
      haystack.split(needle).length - 1;

    const singleReadRes = await client.callTool({
      name: "get_project",
      arguments: { project_id_or_title: "p_board" }
    });
    const singleText = (singleReadRes.content as Array<{ text: string }>)[0].text;

    const sinceIso = "2026-12-25T00:00:00+08:00";
    const changesFullRes = await client.callTool({
      name: "get_changes_since",
      arguments: { since_iso: sinceIso, summary_only: false, include_archived: false }
    });
    const changesFullText = (changesFullRes.content as Array<{ text: string }>)[0].text;

    // 1. Both single read and incremental full-text expose identical active card set & bodies once
    for (const out of [singleText, changesFullText]) {
      assert.equal(countOccurrences(out, "MAIN_CONTENT"), 1);
      assert.equal(countOccurrences(out, "CHILD_CONTENT"), 1);
      assert.equal(countOccurrences(out, "DEEP_NESTED_CONTENT"), 1);
      assert.equal(countOccurrences(out, "PROMOTED_ACTIVE_CHILD"), 1);
      assert.equal(countOccurrences(out, "SUMMARY_CONTENT"), 1);
      assert.ok(out.includes("$\\Sigma(\\omega) = iGW$"));
      assert.ok(out.includes("未命名笔记 [n1_sub] · 上级 n1"));
      assert.ok(out.includes("关联待办: `p_example#l_unique`（来源=直接关联 · 当前状态=doing）"));
      assert.ok(out.includes("关联待核: `p_missing#l_ghost`"));
      // Zero leakage of raw boardV1, Base64 token, archived card body, archived parent body/title, or archived-only asset
      assert.ok(!out.includes("boardV1"));
      assert.ok(!out.includes(token));
      assert.ok(!out.includes("HIDDEN_CONTENT"));
      assert.ok(!out.includes("HIDDEN_PARENT_BODY"));
      assert.ok(!out.includes("HiddenParentTitle"));
      assert.ok(!out.includes("nArchivedParent"));
      assert.ok(!out.includes("archived_secret.png"));
    }

    // Extract p_board section from get_changes_since and compare body directly to get_project
    const rawSections = changesFullText.replace(/^[^\n]*\n\n/, "").split("\n\n---\n\n");
    const boardSection = rawSections.find((s) => s.includes("(p_board，"))!;
    assert.ok(boardSection);
    const boardSectionBody = boardSection.slice(boardSection.indexOf("\n") + 1).trim();
    assert.equal(boardSectionBody, singleText.trim());

    // 2. Main-only board with empty unsaved nSummary placeholder does not materialize fake summary text
    const mainOnlyText = (
      (
        await client.callTool({
          name: "get_project",
          arguments: { project_id_or_title: "p_main_only" }
        })
      ).content as Array<{ text: string }>
    )[0].text;
    assert.equal(countOccurrences(mainOnlyText, "ONLY_MAIN_TEXT"), 1);
    assert.ok(!mainOnlyText.includes("[nSummary]"));

    // 3. Legacy boardless project still works identically
    const legacyText = (
      (
        await client.callTool({
          name: "get_project",
          arguments: { project_id_or_title: "p_legacy" }
        })
      ).content as Array<{ text: string }>
    )[0].text;
    assert.ok(legacyText.includes("LEGACY_NOTE_ONLY"));
    assert.ok(!legacyText.includes("白板笔记"));

    // 4. Corrupt boardV1 returns project ID + explicit warning without echoing raw token or mutating disk
    const corruptText = (
      (
        await client.callTool({
          name: "get_project",
          arguments: { project_id_or_title: "p_corrupt" }
        })
      ).content as Array<{ text: string }>
    )[0].text;
    assert.ok(corruptText.includes("p_corrupt"));
    assert.ok(corruptText.includes("白板无法解析"));
    assert.ok(!corruptText.includes("!!!NOT_VALID_BASE64!!!"));
    assert.ok(!corruptText.includes("boardV1="));

    // 5. Original project files on disk are byte-for-byte untouched after reads
    assert.equal(Buffer.compare(bytesBeforeBoard, fs.readFileSync(pBoardPath)), 0);
    assert.equal(Buffer.compare(bytesBeforeCorrupt, fs.readFileSync(pCorruptPath)), 0);

    // 6. P2 incremental manifest: changedCards, pure (x,y) drag, single child edit, archive retraction, restore once, link migration, cursor idempotency
    const manifest1 = JSON.parse(
      (
        (
          await client.callTool({
            name: "get_changes_since",
            arguments: { since_iso: sinceIso, summary_only: true, include_archived: false }
          })
        ).content as Array<{ text: string }>
      )[0].text
    );
    const boardItem1 = manifest1.items.find((i: any) => i.id === "p_board");
    assert.ok(boardItem1);
    assert.deepEqual(boardItem1.assetPaths, ["assets/active_card.png"]);
    assert.ok(!JSON.stringify(boardItem1).includes("HIDDEN_CONTENT"));
    assert.ok(!JSON.stringify(boardItem1).includes("archived_secret.png"));
    let cursor = manifest1.nextCursor;

    // Immediate repeat with nextCursor -> empty
    const repeatEmpty = JSON.parse(
      (
        (
          await client.callTool({
            name: "get_changes_since",
            arguments: { since_iso: sinceIso, cursor, summary_only: true, include_archived: false }
          })
        ).content as Array<{ text: string }>
      )[0].text
    );
    assert.equal(repeatEmpty.items.length, 0);

    // 6a. Pure (x, y) drag on n1 -> no changedCards, boardLayoutOnly=true, zero daily progress events
    boardObj.n1.x = 280;
    boardObj.n1.y = 160;
    const writeBoard = (b: typeof boardObj, updated = "2026-12-27T18:05") => {
      const tok = Buffer.from(JSON.stringify(b), "utf8").toString("base64");
      fs.writeFileSync(
        pBoardPath,
        `# Board Project\n<!-- project-meta: created=2026-12-25T10:00 updated=${updated} archived=false boardV1=${tok} -->\n\n## 任务大纲\n- [ ] Outline item <!-- id:l_item1 -->\n\n<!-- flownote:notes-start -->\n## 任务笔记\n\nMAIN_CONTENT\n`,
        "utf8"
      );
    };
    writeBoard(boardObj, "2026-12-27T18:05");
    const dragManifest = JSON.parse(
      (
        (
          await client.callTool({
            name: "get_changes_since",
            arguments: { since_iso: sinceIso, cursor, summary_only: true, include_archived: false }
          })
        ).content as Array<{ text: string }>
      )[0].text
    );
    const dragProj = dragManifest.items.find((i: any) => i.id === "p_board");
    assert.ok(dragProj);
    assert.equal(dragProj.boardLayoutChanged, true);
    assert.equal(dragProj.boardLayoutOnly, true);
    assert.equal(dragProj.changedCards, undefined);
    assert.equal(dragManifest.items.filter((i: any) => i.kind === "daily").length, 0);
    cursor = dragManifest.nextCursor;

    // 6b. Edit ONLY child card n1 -> changedCards contains ONLY n1
    boardObj.n1.body = "CHILD_CONTENT_V2";
    writeBoard(boardObj, "2026-12-27T18:10");
    const editOneManifest = JSON.parse(
      (
        (
          await client.callTool({
            name: "get_changes_since",
            arguments: { since_iso: sinceIso, cursor, summary_only: true, include_archived: false }
          })
        ).content as Array<{ text: string }>
      )[0].text
    );
    const editOneProj = editOneManifest.items.find((i: any) => i.id === "p_board");
    assert.equal(editOneProj.changedCards.length, 1);
    assert.equal(editOneProj.changedCards[0].cardId, "n1");
    assert.equal(editOneProj.changedCards[0].kind, "note");
    assert.equal(editOneProj.changedCards[0].changeType, "updated");
    assert.equal(editOneProj.changedCards[0].parent, "main");
    assert.ok(editOneProj.changedCards[0].contentSha256);
    cursor = editOneManifest.nextCursor;

    // 6c. Archive n1_sub -> body-free retraction signal
    (boardObj.n1_sub as any).archived = true;
    writeBoard(boardObj, "2026-12-27T18:15");
    const archManifest = JSON.parse(
      (
        (
          await client.callTool({
            name: "get_changes_since",
            arguments: { since_iso: sinceIso, cursor, summary_only: true, include_archived: false }
          })
        ).content as Array<{ text: string }>
      )[0].text
    );
    const archProj = archManifest.items.find((i: any) => i.id === "p_board");
    assert.equal(archProj.changedCards.length, 1);
    assert.deepEqual(archProj.changedCards[0], {
      cardId: "n1_sub",
      kind: "note",
      changeType: "archived",
      version: 2
    });
    assert.ok(!JSON.stringify(archManifest).includes("DEEP_NESTED_CONTENT"));
    cursor = archManifest.nextCursor;

    // 6d. Restore n1_sub -> emits restored once, then nextCursor returns 0 items
    (boardObj.n1_sub as any).archived = false;
    writeBoard(boardObj, "2026-12-27T18:20");
    const restManifest = JSON.parse(
      (
        (
          await client.callTool({
            name: "get_changes_since",
            arguments: { since_iso: sinceIso, cursor, summary_only: true, include_archived: false }
          })
        ).content as Array<{ text: string }>
      )[0].text
    );
    const restProj = restManifest.items.find((i: any) => i.id === "p_board");
    assert.equal(restProj.changedCards.length, 1);
    assert.equal(restProj.changedCards[0].cardId, "n1_sub");
    assert.equal(restProj.changedCards[0].changeType, "restored");
    cursor = restManifest.nextCursor;

    const afterRestEmpty = JSON.parse(
      (
        (
          await client.callTool({
            name: "get_changes_since",
            arguments: { since_iso: sinceIso, cursor, summary_only: true, include_archived: false }
          })
        ).content as Array<{ text: string }>
      )[0].text
    );
    assert.equal(afterRestEmpty.items.length, 0);

    // 6e. Migrate linked line l_unique from p_example -> p_migrated: unique match continues association; duplicate becomes needs_review
    fs.writeFileSync(
      pTargetPath,
      "# Target Project\n<!-- project-meta: created=2026-12-20T10:00 archived=false -->\n\n## 任务大纲\n",
      "utf8"
    );
    const pMigratedPath = path.join(tmp, "projects", "p_migrated.md");
    fs.writeFileSync(
      pMigratedPath,
      "# Migrated Destination\n<!-- project-meta: created=2026-12-21T10:00 archived=false -->\n\n## 任务大纲\n- [-] Linked task <!-- id:l_unique -->\n",
      "utf8"
    );
    const afterMigRead = (
      (
        await client.callTool({
          name: "get_project",
          arguments: { project_id_or_title: "p_board" }
        })
      ).content as Array<{ text: string }>
    )[0].text;
    assert.ok(afterMigRead.includes("关联待办: `p_migrated#l_unique`（来源=迁移唯一匹配，原 p_example#l_unique"));

    // Duplicate l_unique in a second project -> becomes ambiguous needs_review ("关联待核")
    fs.writeFileSync(
      path.join(tmp, "projects", "p_dup.md"),
      "# Duplicate ID\n<!-- project-meta: created=2026-12-21T10:00 archived=false -->\n\n## 任务大纲\n- [ ] Dup <!-- id:l_unique -->\n",
      "utf8"
    );
    const afterDupRead = (
      (
        await client.callTool({
          name: "get_project",
          arguments: { project_id_or_title: "p_board" }
        })
      ).content as Array<{ text: string }>
    )[0].text;
    assert.ok(afterDupRead.includes("关联待核: `p_example#l_unique`（来源=多处重号未消歧"));

    // 7. Seamless upgrade from v2.10.0 digest index without boardCards -> untouched old projects do NOT re-import
    const digestPath = path.join(tmp, ".flownote", "footprint-digest-index.json");
    const rawDigest = JSON.parse(fs.readFileSync(digestPath, "utf8"));
    delete rawDigest.projectFileMeta.p_board.boardCards;
    delete rawDigest.projectFileMeta.p_board.nonBoardSha256;
    fs.writeFileSync(digestPath, JSON.stringify(rawDigest, null, 2), "utf8");
    const postUpgradeCheck = JSON.parse(
      (
        (
          await client.callTool({
            name: "get_changes_since",
            arguments: { since_iso: sinceIso, cursor, summary_only: true, include_archived: false }
          })
        ).content as Array<{ text: string }>
      )[0].text
    );
    assert.equal(
      postUpgradeCheck.items.filter((i: any) => i.id === "p_board").length,
      0,
      "Upgrading from v2.10.0 index must not re-import untouched board projects"
    );
  } finally {
    await client?.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.10.1 P1-1: dependency flags and unit-suffixed numbers never miscount as jobs, while preserving learning footprints and real jobs", () => {
  // Exact report §3 table + extended boundary cases
  assert.equal(candidateJob("#SBATCH --dependency=afterok:109851", "QE"), undefined);
  assert.deepEqual(extractDependencyJobIds("#SBATCH --dependency=afterok:109851"), ["109851"]);
  assert.equal(candidateJob("#SBATCH --dependency=afterany:109851:109852,afternotok:109853", "QE"), undefined);
  assert.deepEqual(
    extractDependencyJobIds("#SBATCH --dependency=afterany:109851:109852,afternotok:109853"),
    ["109851", "109852", "109853"]
  );
  assert.equal(candidateJob("BSE03 46656 维", "QE"), undefined);
  assert.equal(candidateJob("BSE03 46656维", "QE"), undefined);
  assert.equal(candidateJob("QE 100000 次", "QE"), undefined);
  assert.equal(candidateJob("QE 100000次", "QE"), undefined);
  assert.equal(candidateJob("31104 态", "QE"), undefined);
  assert.equal(candidateJob("3.2.1 模型设置", "QE"), undefined);
  assert.equal(
    candidateJob("JobID 110407 https://example.com/3111026.html", "QE"),
    "110407"
  );
  assert.equal(candidateJob("110407", "QE"), "110407");

  // Same line containing BOTH new submission receipt/JobID AND dependency -> extracts ONLY the new job ID
  const mixed1 = classifyLineJobEvidence(
    "sbatch --dependency=afterok:109851 run.slurm -> Submitted batch job 110500",
    "QE"
  );
  assert.equal(mixed1.submittedJobId, "110500");
  assert.deepEqual(mixed1.dependencyJobIds, ["109851"]);

  const mixed2 = classifyLineJobEvidence("JobID 110501 #SBATCH -d afterany:109851", "QE");
  assert.equal(mixed2.submittedJobId, "110501");
  assert.deepEqual(mixed2.dependencyJobIds, ["109851"]);

  // Ensure compound word "次日" after a real job ID is NOT mis-masked as a unit
  assert.equal(candidateJob("QE 108001 次日检查收敛", "QE"), "108001");

  // Store integration: tutorial project registers 0 jobs & keeps learning footprint, while real project with same job number stays intact
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fn-v2101-p1-1-"));
  try {
    const now = new Date("2026-12-25T16:00:00+08:00");
    const store = new FlowNoteStore(tmp, { now: () => now });

    const realProj = store.createProject({ title: "GW 实算", id: "p_real" }).id;
    const realLine = store.addProjectItem(realProj, { content: "GW 109851", status: "done" }).lineId;
    store.recordTaskRun(realProj, {
      lineId: realLine,
      jobId: "109851",
      cluster: "acctA",
      status: "succeeded",
      source: "mcp_receipt",
      receipt: "slurm-109851.out",
      artifactStatus: "complete"
    });
    // Same job number under a different account/cluster + resubmission two numbers
    const otherAcctLine = store.addProjectItem(realProj, { content: "GW 109851", status: "running" as any }).lineId;
    store.recordTaskRun(realProj, {
      lineId: otherAcctLine,
      jobId: "109851",
      cluster: "acctB",
      status: "running",
      source: "mcp_receipt"
    });
    const retryLine = store.addProjectItem(realProj, { content: "BSE 108001 重提 108302", status: "doing" }).lineId;
    store.recordTaskRun(realProj, { lineId: retryLine, jobId: "108001", status: "failed", source: "mcp_receipt" });
    store.recordTaskRun(realProj, { lineId: retryLine, jobId: "108302", status: "running", source: "mcp_receipt" });

    const tutProj = store.createProject({ title: "集群调度教程", id: "p_tutorial" }).id;
    const tutLine = store.addProjectItem(tutProj, {
      content: "设置任务依赖 #SBATCH --dependency=afterok:109851",
      status: "done"
    }).lineId;
    // Simulate legacy ui_click record written by v2.10.0 before fix
    store.recordTaskRun(tutProj, {
      lineId: tutLine,
      jobId: "109851",
      status: "succeeded",
      source: "ui_click"
    });

    const tutSummary = store.getProjectTaskRuns(tutProj).summary.jobSummary;
    assert.equal(tutSummary.registered, 0);
    assert.equal(tutSummary.confirmedSuccess, 0);
    assert.equal(tutSummary.verified, 0);

    const day25 = store.getDayFull("2026-12-25");
    const tutFp = day25.projectFootprints?.find((p) => p.projectId === tutProj);
    assert.ok(tutFp, "Tutorial learning footprint must be preserved");
    assert.equal(tutFp!.items[0].state, "done");
    assert.equal(tutFp!.items[0].runs, undefined, "Tutorial dependency line must not emit fake job run");

    const realSummary = store.getProjectTaskRuns(realProj).summary.jobSummary;
    assert.equal(realSummary.registered, 4, "acctA 109851 + acctB 109851 + 108001 + 108302 = 4 real submissions");
    assert.equal(realSummary.confirmedSuccess, 1);
    assert.equal(realSummary.verified, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("v2.10.1 P1-2: next-day checkbox completion never pollutes prior-day footprints, covers all 7 temporal cases, and emits 待核 only once", async () => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const { fileURLToPath } = await import("node:url");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fn-v2101-p1-2-"));
  let client: InstanceType<typeof Client> | undefined;
  try {
    let now = new Date("2026-12-25T14:42:00+08:00");
    const makeStore = () => new FlowNoteStore(tmp, { now: () => now });

    // 1. Minimal replay from report §4 (Dec 25 14:42 doing+running -> Dec 26 12:28 done+succeeded)
    const store1 = makeStore();
    const projId = store1.createProject({ title: "BSE Project", id: "p_bse" }).id;
    const line110550 = store1.addProjectItem(projId, { content: "BSE02 110550", status: "doing" }).lineId;
    store1.recordTaskRun(projId, {
      lineId: line110550,
      jobId: "110550",
      status: "running",
      startedAt: "2026-12-25 14:42",
      source: "ui_click"
    });
    const d25Initial = store1.getDayFull("2026-12-25").projectFootprints?.find((p) => p.projectId === projId)?.items.find((i) => i.lineId === line110550);
    assert.equal(d25Initial?.state, "doing");
    assert.equal(d25Initial?.userChecked, false);
    assert.equal(d25Initial?.runStatus, "running");
    assert.equal(Boolean(d25Initial?.statusConflict), false);

    // Next day Dec 26 12:28 check [x] + record succeeded
    now = new Date("2026-12-26T12:28:00+08:00");
    store1.updateProjectItem(projId, {
      lineId: line110550,
      status: "done",
      expectedStatus: "doing"
    });
    store1.recordTaskRun(projId, {
      lineId: line110550,
      jobId: "110550",
      status: "succeeded",
      endedAt: "2026-12-26 12:28",
      source: "ui_click"
    });

    // Reopen Store and re-query Dec 25 -> MUST remain doing / false / running with NO conflict!
    const reopened = makeStore();
    const d25After = reopened.getDayFull("2026-12-25").projectFootprints?.find((p) => p.projectId === projId)?.items.find((i) => i.lineId === line110550);
    assert.equal(d25After?.state, "doing");
    assert.equal(d25After?.userChecked, false);
    assert.equal(d25After?.runStatus, "running");
    assert.equal(Boolean(d25After?.statusConflict), false);
    assert.equal(d25After?.reviewHint, undefined);
    assert.equal(d25After?.currentLiveState, "done");

    const d26After = reopened.getDayFull("2026-12-26").projectFootprints?.find((p) => p.projectId === projId)?.items.find((i) => i.lineId === line110550);
    assert.equal(d26After?.state, "done");
    assert.equal(d26After?.userChecked, true);
    assert.equal(d26After?.runStatus, "succeeded");
    assert.equal(d26After?.succeededJobCount, 0, "UI click without scheduler receipt keeps confirmed succeededJobCount=0");

    // 2. True same-day conflict on Dec 25 (checked done while job still running)
    now = new Date("2026-12-25T16:10:00+08:00");
    const lineTrueConflict = makeStore().addProjectItem(projId, {
      content: "BSE03 110551 运行中",
      status: "done"
    }).lineId;
    makeStore().recordTaskRun(projId, {
      lineId: lineTrueConflict,
      jobId: "110551",
      status: "running",
      occurredDate: "2026-12-25",
      source: "mcp_receipt"
    });
    const conflictItem = makeStore().getDayFull("2026-12-25").projectFootprints?.find((p) => p.projectId === projId)?.items.find((i) => i.lineId === lineTrueConflict);
    assert.equal(conflictItem?.statusConflict, true);
    assert.equal((conflictItem?.reviewHint?.match(/待核/g) || []).length, 1, "reviewHint itself must contain 待核 only once even with multiple reasons");

    // 3. Next-day uncheck (checked on Dec 25, unchecked to doing on Dec 26)
    now = new Date("2026-12-25T18:00:00+08:00");
    const lineUncheck = makeStore().addProjectItem(projId, { content: "QE 110552", status: "done" }).lineId;
    makeStore().recordTaskRun(projId, { lineId: lineUncheck, jobId: "110552", status: "succeeded", occurredDate: "2026-12-25", source: "ui_click" });
    now = new Date("2026-12-26T09:15:00+08:00");
    makeStore().updateProjectItem(projId, { lineId: lineUncheck, status: "doing", expectedStatus: "done" });
    assert.equal(
      makeStore().getDayFull("2026-12-25").projectFootprints?.find((p) => p.projectId === projId)?.items.find((i) => i.lineId === lineUncheck)?.userChecked,
      true
    );
    assert.equal(
      makeStore().getDayFull("2026-12-26").projectFootprints?.find((p) => p.projectId === projId)?.items.find((i) => i.lineId === lineUncheck)?.userChecked,
      false
    );

    // 4. Cross-midnight job (Dec 25 23:50 running -> Dec 26 02:15 succeeded + checked)
    now = new Date("2026-12-25T23:50:00+08:00");
    const lineMidnight = makeStore().addProjectItem(projId, { content: "GW 110600", status: "doing" }).lineId;
    makeStore().recordTaskRun(projId, {
      lineId: lineMidnight,
      jobId: "110600",
      status: "running",
      startedAt: "2026-12-25 23:50",
      occurredDate: "2026-12-25",
      source: "mcp_receipt"
    });
    now = new Date("2026-12-26T09:00:00+08:00");
    makeStore().recordTaskRun(projId, {
      lineId: lineMidnight,
      jobId: "110600",
      status: "succeeded",
      startedAt: "2026-12-25 23:50",
      endedAt: "2026-12-26 02:15",
      occurredDate: "2026-12-26",
      artifactStatus: "complete",
      receipt: "slurm-110600.out",
      source: "mcp_receipt"
    });
    makeStore().updateProjectItem(projId, { lineId: lineMidnight, status: "done", expectedStatus: "doing" });
    const mid25 = makeStore().getDayFull("2026-12-25").projectFootprints?.find((p) => p.projectId === projId)?.items.find((i) => i.lineId === lineMidnight);
    const mid26 = makeStore().getDayFull("2026-12-26").projectFootprints?.find((p) => p.projectId === projId)?.items.find((i) => i.lineId === lineMidnight);
    assert.equal(mid25?.runStatus, "running");
    assert.equal(mid25?.userChecked, false);
    assert.equal(Boolean(mid25?.statusConflict), false);
    assert.equal(mid26?.runStatus, "succeeded");
    assert.equal(mid26?.durationMinutes, 145);

    // 5. Resubmission with new job ID on next day (Dec 25 108001 failed -> Dec 26 edited to 108302 + done)
    now = new Date("2026-12-25T11:00:00+08:00");
    const lineResub = makeStore().addProjectItem(projId, { content: "GW 108001", status: "doing" }).lineId;
    makeStore().recordTaskRun(projId, { lineId: lineResub, jobId: "108001", status: "failed", occurredDate: "2026-12-25", source: "mcp_receipt" });
    now = new Date("2026-12-26T10:00:00+08:00");
    makeStore().updateProjectItem(projId, { lineId: lineResub, newText: "GW 108302", expectedText: "GW 108001", status: "done", expectedStatus: "doing" });
    makeStore().recordTaskRun(projId, { lineId: lineResub, jobId: "108302", status: "succeeded", occurredDate: "2026-12-26", source: "mcp_receipt", receipt: "108302.out" });
    const resub25 = makeStore().getDayFull("2026-12-25").projectFootprints?.find((p) => p.projectId === projId)?.items.find((i) => i.lineId === lineResub);
    assert.equal(resub25?.userChecked, false);
    assert.equal(resub25?.runStatus, "failed");
    assert.equal(Boolean(resub25?.statusConflict), false);

    // 6. Snapshot-only undated [x] line (no footprints.json entry, no doneStamp) + historical running on Dec 20 -> unknown check, zero fake conflict
    const pSnapPath = path.join(tmp, "projects", "p_snap.md");
    fs.writeFileSync(
      pSnapPath,
      "# Snapshot Only\n<!-- project-meta: created=2026-12-15T10:00 archived=false -->\n\n## 任务大纲\n- [x] GW 110700 <!-- id:l_snap -->\n",
      "utf8"
    );
    makeStore().recordTaskRun("p_snap", {
      lineId: "l_snap",
      jobId: "110700",
      status: "running",
      occurredDate: "2026-12-20",
      source: "mcp_receipt"
    });
    const snap20 = makeStore().getDayFull("2026-12-20").projectFootprints?.find((p) => p.projectId === "p_snap")?.items.find((i) => i.lineId === "l_snap");
    assert.equal(snap20?.userChecked, undefined);
    assert.equal(snap20?.historicalCheckKnown, false);
    assert.equal(snap20?.currentLiveState, "done");
    assert.equal(Boolean(snap20?.statusConflict), false);

    // 7. Backfilled historical run recorded on Dec 27 for effective date Dec 24
    now = new Date("2026-12-27T09:00:00+08:00");
    makeStore().recordTaskRun("p_snap", {
      lineId: "l_snap",
      jobId: "110700",
      status: "succeeded",
      startedAt: "2026-12-24 08:00",
      endedAt: "2026-12-24 11:30",
      occurredDate: "2026-12-24",
      artifactStatus: "complete",
      receipt: "110700.out",
      source: "mcp_receipt"
    });
    const snap20AfterBackfill = makeStore().getDayFull("2026-12-20").projectFootprints?.find((p) => p.projectId === "p_snap")?.items.find((i) => i.lineId === "l_snap");
    assert.equal(snap20AfterBackfill?.runStatus, "running", "Dec 20 must remain running even after Dec 24 completion backfill");
    const backfilled24 = makeStore().getDayFull("2026-12-24").projectFootprints?.find((p) => p.projectId === "p_snap")?.items.find((i) => i.lineId === "l_snap");
    assert.equal(backfilled24?.runStatus, "succeeded");
    assert.equal(backfilled24?.durationMinutes, 210);

    // Verify rendered MCP get_day_full and get_project output never contain duplicate "待核 · 待核"
    client = new Client({ name: "v2101-p12", version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [fileURLToPath(new URL("./index.js", import.meta.url))],
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter((v): v is [string, string] => typeof v[1] === "string")
          ),
          FLOWNOTE_DIR: tmp,
          FLOWNOTE_READONLY: "true"
        }
      })
    );
    const day25McpText = (
      (
        await client.callTool({
          name: "get_day_full",
          arguments: { date: "2026-12-25" }
        })
      ).content as Array<{ text: string }>
    )[0].text;
    assert.ok(!day25McpText.includes("待核 · 待核"));
    const conflictLineRendered = day25McpText
      .split("\n")
      .find((l) => l.includes("事项已处理，但作业仍在进行中"));
    assert.ok(conflictLineRendered);
    assert.equal((conflictLineRendered!.match(/待核/g) || []).length, 1);

    const projMcpText = (
      (
        await client.callTool({
          name: "get_project",
          arguments: { project_id_or_title: projId }
        })
      ).content as Array<{ text: string }>
    )[0].text;
    assert.ok(!projMcpText.includes("待核 · 待核"));
    for (const ln of projMcpText.split("\n")) {
      if (ln.trimStart().startsWith("- 待核 ")) {
        assert.equal((ln.match(/待核/g) || []).length, 1);
      }
    }
  } finally {
    await client?.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});


// Artificial fixtures only; no user notebook is opened by these tests.
test("v2.11.5: outline completion is not a job result, historical reads and cursor agree",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"fn-scope-"));
 try{
  let now=new Date(2025,0,2,10); const s=new FlowNoteStore(dir,{now:()=>now});
  const p=s.createProject({title:"Fixture process"}).id, q=s.createProject({title:"Fixture retry"}).id;
  const a=s.addProjectItem(p,{content:"JobID 810001",status:"doing"}).lineId;
  const b=s.addProjectItem(q,{content:"JobID 810002",status:"doing"}).lineId;
  s.recordTaskRun(p,{lineId:a,jobId:"810001",status:"failed",source:"ui_click",summary:"Launch failed"});
  now=new Date(2025,0,3,11);
  s.recordTaskRun(q,{lineId:b,jobId:"810002",status:"succeeded",source:"mcp_receipt",artifactStatus:"complete",receipt:"Synthetic completed output"});
  now=new Date(2025,0,4,12,30);
  s.updateProjectItem(p,{lineId:a,status:"done"});
  s.recordTaskRun(p,{lineId:a,jobId:"810001",status:"succeeded",source:"ui_click",summary:"任务状态联动（非作业回执）"});
  const bytes=fs.readFileSync(s.taskRunsPath);
  const run=s.getProjectTaskRuns(p), line=run.lines.find(l=>l.lineId===a)!;
  assert.equal(line.userChecked,true);assert.equal(line.runStatus,"failed");
  assert.equal(line.jobStatus,"failed");assert.equal(line.hasIndependentReceipt,false);
  assert.equal(line.attempts.at(-1)?.statusHistory?.at(-1)?.status,"succeeded","raw observation retained");
  assert.equal(run.summary.succeededJobCount,0);assert.equal(s.getProjectTaskRuns(q).summary.succeededJobCount,1);
  const item=(d:string)=>s.getDayFull(d).projectFootprints?.flatMap(g=>g.items).find(i=>i.lineId===a);
  assert.equal(item("2025-01-02")?.runStatus,"failed");
  assert.equal(item("2025-01-04")?.jobStatus,"failed");assert.equal(item("2025-01-04")?.state,"done");
  const delta=s.getChangesReportSince("2025-01-04T00:00:00").items.flatMap(g=>g.events||[]).filter(e=>e.lineId===a&&e.occurredDate==="2025-01-04"&&e.changeType!=="retracted");
  assert.equal(delta.length,1);assert.equal(delta[0].statusScope,"task");assert.equal(delta[0].jobStatus,"failed");assert.equal(delta[0].hasIndependentReceipt,false);
  assert.deepEqual(fs.readFileSync(s.taskRunsPath),bytes);
  now=new Date(2025,0,5,13);
  s.recordTaskRun(p,{lineId:a,jobId:"810001",status:"succeeded",source:"mcp_receipt",artifactStatus:"complete",receipt:"Synthetic correction valid today only"});
  assert.equal(s.getProjectTaskRuns(p).summary.succeededJobCount,1);
  assert.equal(item("2025-01-04")?.jobStatus,"failed","no future receipt rewrites a prior day");
 }finally{fs.rmSync(dir,{force:true,recursive:true});}
});
test("v2.11.5: dated migrations, returning and forwarding, archived owner, and distinct duplicate IDs",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"fn-owner-"));
 try{
  let now=new Date(2025,1,1,8);const s=new FlowNoteStore(dir,{now:()=>now});
  const a=s.createProject({title:"Origin"}).id,b=s.createProject({title:"Destination"}).id,c=s.createProject({title:"Later"}).id;
  const lid=s.addProjectItem(a,{content:"JobID 820001"}).lineId;
  s.recordTaskRun(a,{lineId:lid,status:"running",jobId:"820001",source:"ui_click"});
  const file=(id:string)=>path.join(s.projectsDir,id+".md");
  const move=(src:string,dst:string)=>{
   const srcText=fs.readFileSync(file(src),"utf8"), dstText=fs.readFileSync(file(dst),"utf8");
   const row=srcText.split(/\r?\n/).find(l=>l.includes("id:"+lid))!;
   fs.writeFileSync(file(src),srcText.replace(row,""));
   fs.writeFileSync(file(dst),dstText.replace("## 任务大纲","## 任务大纲\n"+row.replace(/<!-- from:project:[^>]+-->/g,"")+" <!-- from:project:"+src+" -->"));
   s.recordMigration({ts:now.toISOString(),epochMs:+now,action:"move_to_project",sourceKind:"project",sourceId:src,targetKind:"project",targetId:dst,items:[{id:lid,text:"JobID 820001",type:"todo",indent:0,done:false}]});
  };
  now=new Date(2025,1,2,9);move(a,b);
  now=new Date(2025,1,3,10);
  s.recordTaskRun(b,{lineId:lid,jobId:"820001",status:"succeeded",source:"mcp_receipt",receipt:"Synthetic result",artifactStatus:"complete"});
  assert.equal(s.getProjectTaskRuns(a).lines[0].referenceOnly,true);
  assert.equal(s.getProjectTaskRuns(a).summary.rawAttemptCount,0);assert.equal(s.getProjectTaskRuns(b).summary.jobSummary.verified,1);
  const owners=(d:string)=>s.getDayFull(d).projectFootprints?.filter(p=>p.items.some(i=>i.lineId===lid&&i.runs?.length)).map(p=>p.projectId);
  assert.deepEqual(owners("2025-02-01"),[a]);assert.deepEqual(owners("2025-02-03"),[b]);
  const report=s.getChangesReportSince("2025-01-01T00:00:00");
  assert.deepEqual(report.items.flatMap(i=>i.events||[]).filter(e=>e.lineId===lid&&e.kind==="run"&&e.occurredDate==="2025-02-03").map(e=>e.projectId),[b]);
  const repeated=s.getChangesReportSince("",{cursor:report.nextCursor});
  assert.equal(repeated.items.flatMap(i=>i.events||[]).length,0);
  now=new Date(2025,1,4,8);move(b,a);now=new Date(2025,1,4,9);move(a,c);
  assert.equal(s.getProjectTaskRuns(a).lines[0].currentOwnerProjectId,c);
  s.archiveProject(c,true);assert.equal(s.getProjectTaskRuns(c).summary.jobSummary.registered,1);
  assert.deepEqual(owners("2025-02-03"),[b]);
  const imp=s.createProject({title:"Unrelated"}).id;
  const text=fs.readFileSync(file(imp),"utf8");fs.writeFileSync(file(imp),text.replace("## 任务大纲","## 任务大纲\n- [ ] JobID 820099 <!-- id:"+lid+" -->"));
  assert.equal(s.getProjectTaskRuns(imp).lines.length,0);
  s.recordTaskRun(imp,{lineId:lid,jobId:"820099",status:"failed",source:"ui_click"});
  assert.equal(s.getProjectTaskRuns(imp).lines[0].attempts.length,1);assert.equal(s.getProjectTaskRuns(c).summary.jobSummary.verified,1);
 }finally{fs.rmSync(dir,{force:true,recursive:true});}
});

test("v2.12.0: bulk carry history references do not turn same-text distinct tasks into completions",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"fn-bulk-carry-"));
 try{
  const now=new Date(2025,1,4,12),s=new FlowNoteStore(dir,{now:()=>now}),source="2025-02-02",target="2025-02-04";
  const src=path.join(s.dailyDir,source+".md"),dst=path.join(s.dailyDir,target+".md");
  fs.writeFileSync(src,"↗ 已迁移至 2025-02-04 · 同文事项 <!-- id:carryref_a -->\n↗ 已迁移至 2025-02-04 · 同文事项 <!-- id:carryref_b -->\n");
  fs.writeFileSync(dst,"- [ ] 同文事项 <!-- id:daily_existing -->\n- [ ] 同文事项 <!-- id:old_a --> <!-- from:daily:2025-02-02 -->\n- [ ] 同文事项 <!-- id:old_b --> <!-- from:daily:2025-02-02 -->\n");
  s.recordMigration({ts:now.toISOString(),epochMs:+now,action:"carry_over",sourceKind:"daily",sourceId:source,targetKind:"daily",targetId:target,
    items:["old_a","old_b"].map(id=>({id,text:"同文事项",type:"todo",indent:0,done:false}))});
  const old=s.getDayFull(source),today=s.getDayFull(target);
  assert.ok(old.lines.every(l=>!l.startsWith("- [x]")));assert.equal(old.lines.length,2);
  assert.equal(today.lines.length,3);assert.ok(today.lines.every(l=>l.startsWith("- [ ]")));
  assert.deepEqual(old.migratedOut?.[0].items.map(i=>i.id),["old_a","old_b"]);assert.ok(old.migratedOut?.[0].items.every(i=>!i.done));
  const delta=s.getChangesReportSince("2025-02-04T00:00:00");
  assert.equal(delta.migrations.filter(m=>m.action==="carry_over").length,1);
  const next=s.getChangesReportSince("",{cursor:delta.nextCursor});assert.equal(next.migrations.filter(m=>m.action==="carry_over").length,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("v2.15.0: archive distinguishes a heading/path from a real checkbox or tracked ordered row",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"fn-valid-outline-"));
 try {
   const s=new FlowNoteStore(dir,{now:()=>new Date(2025,0,1,9)});
   const id=s.createProject({title:"Synthetic outline"}).id, filename=path.join(s.projectsDir,id+".md");
   const rows=[
     "1. Results <!-- id:group -->",
     "  - /scratch/work <!-- id:plainpath -->",
     "  - [ ] /scratch/work <!-- id:todo -->",
     "2. Ordinary title <!-- id:ordinary -->",
     "3. Explicit task <!-- id:legacy --> <!-- status:running --> <!-- doing:2025-01-02 12:00 -->",
   ].map(r=>r+" <!-- created:2025-01-02 09:00 -->").join("\n");
   fs.writeFileSync(filename,fs.readFileSync(filename,"utf8").replace("## 任务大纲","## 任务大纲\n"+rows));
   const noteBytes=fs.readFileSync(filename);
   const sum=s.listProjects().find(p=>p.id===id)!;
   assert.equal(sum.totalTodos,2);assert.equal(sum.doingCount,1);
   const live=s.getDayFull("2025-01-02").projectFootprints?.find(p=>p.projectId===id)?.items||[];
   assert.deepEqual(live.map(i=>i.lineId).sort(),["legacy","todo"]);
   const r=s.getChangesReportSince("2025-01-01T00:00:00");
   assert.deepEqual(r.items.flatMap(g=>g.events||[]).filter(e=>e.kind==="task"&&e.projectId===id).map(e=>[e.lineId,e.state]).sort(),[["legacy","doing"],["todo","todo"]]);
   assert.deepEqual(s.getChangesReportSince("",{cursor:r.nextCursor}).items.flatMap(g=>g.events||[]),[]);
   assert.deepEqual(fs.readFileSync(filename),noteBytes);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("v2.15.0: legacy withdrawn runs serialize null current state, retain prior state and stable identity, independent of a valid new run",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"fn-archive-retracted-"));
 try{
   const s=new FlowNoteStore(dir,{now:()=>new Date(2025,0,3,12)});
   const id=s.createProject({title:"Synthetic receipts"}).id;
   const lineId=s.addProjectItem(id,{content:"new run",status:"doing"}).lineId;
   s.recordTaskRun(id,{lineId,jobId:"823456",status:"running",source:"mcp_receipt",receipt:"Synthetic receipt"});
   s.getChangesReportSince("2024-12-01T00:00:00");
   const idx=JSON.parse(fs.readFileSync(s.footprintDigestIndexPath,"utf8")),day="2025-01-02",ms=+new Date(2025,0,3,11);
   const events=Object.fromEntries(["queued","running","succeeded",undefined].map((state,k)=>["r_"+k,{kind:"run",lineId,attemptId:"old_"+k,state,changeType:"retracted",changeReason:"retracted",version:2,recordedAtMs:ms,detectedAtMs:ms,occurredAt:day,seq:++idx.lastSeq}]));
   idx.byProjectDate[id+":"+day]={cleared:true,changedAtMs:ms,maxStampMs:0,sha256:"empty",seq:idx.lastSeq,events};
   fs.writeFileSync(s.footprintDigestIndexPath,JSON.stringify(idx));
   const r=s.getChangesReportSince("2024-12-01T00:00:00"),out=JSON.parse(JSON.stringify(r.items.flatMap(i=>i.events||[])));
   for(const [k,state] of ["queued","running","succeeded",undefined].entries()){
     const e=out.find((e:any)=>e.attemptId==="old_"+k);
     assert.ok(e);assert.equal(e.eventInstanceId,"r_"+k+"@"+day);assert.equal(e.version,2);
     assert.equal(e.state,null);assert.equal(e.previousState,state);assert.equal(e.jobStatus,undefined);
   }
   assert.ok(out.some((e:any)=>e.kind==="run" && e.jobId==="823456" && e.state==="running" && e.changeType!=="retracted"));
   assert.equal(s.getChangesReportSince("",{cursor:r.nextCursor}).items.flatMap(i=>i.events||[]).length,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
