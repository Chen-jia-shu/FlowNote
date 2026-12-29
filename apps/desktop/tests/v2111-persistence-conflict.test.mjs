import assert from "node:assert/strict";
import { test, after } from "node:test";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }
});
after(() => server.close());

const { executeCrossDateMove, prepareCrossDateTarget, crossDateTargetContains, matchesCrossDateOperation } = await server.ssrLoadModule("/src/crossDateMove.ts");

function createDailyHarness(initialFiles = {}, opts = {}) {
  const disk = new Map();
  for (const [date, raw] of Object.entries(initialFiles)) {
    if (raw !== null && raw !== undefined) disk.set(date, raw);
  }
  const jsonDisk = new Map(Object.entries(opts.jsonFiles || {}));
  const conflictFiles = new Map();
  let conflictCreateCount = 0;
  let conflictUpdateCount = 0;
  const writeLog = [];
  const notices = [];
  const rootDir = "mock-root";
  const normalizeEol = (s) => s.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  const invoke = async (cmd, arg) => {
    if (cmd === "get_flownote_dir") return rootDir;
    if (cmd === "load_all_notes") {
      const out = {};
      for (const [date, raw] of disk.entries()) {
        if (raw.trim()) out[date] = raw;
      }
      return out;
    }
    if (cmd === "load_settings") return jsonDisk.get("settings") ?? null;
    if (cmd === "read_persistence_document") {
      if (arg.kind !== "daily") return jsonDisk.get(arg.kind) ?? null;
      return disk.has(arg.id) ? disk.get(arg.id) : null;
    }
    if (cmd === "save_day_note") {
      writeLog.push({ date: arg.date, content: arg.content, expected: arg.expected });
      const cur = disk.has(arg.date) ? disk.get(arg.date) : null;
      if (cur !== arg.expected) {
        throw new Error("STALE_WRITE: document changed");
      }
      if (opts.onBeforeWrite) opts.onBeforeWrite(arg.date, arg.content);
      if (arg.content.trim() === "") {
        if (!opts.pretendDeleteSuccess) disk.delete(arg.date);
        return null;
      }
      const normalized = `${normalizeEol(arg.content).trimEnd()}\n`;
      disk.set(arg.date, normalized);
      return normalized;
    }
    if (["save_settings", "save_footprints", "save_snippets", "save_inspiration_pool", "save_task_runs"].includes(cmd)) {
      const kind = cmd.slice(5).replaceAll("_", "-");
      const cur = jsonDisk.get(kind) ?? null;
      if (cur !== arg.expected) throw new Error("STALE_WRITE: document changed");
      jsonDisk.set(kind, arg.content);
      return opts.jsonReturnUnit ? null : arg.content; // legacy Rust () or explicit committed content
    }
    if (cmd === "record_persistence_conflict") {
      let targetPath = arg.reusePath;
      if (targetPath && conflictFiles.has(targetPath)) {
        conflictUpdateCount++;
      } else {
        conflictCreateCount++;
        targetPath = `${rootDir}/.flownote/conflicts/c-${conflictCreateCount}.json`;
      }
      conflictFiles.set(targetPath, {
        kind: arg.kind,
        id: arg.id,
        base: arg.base,
        current: arg.kind === "daily" ? (disk.get(arg.id) ?? null) : (jsonDisk.get(arg.kind) ?? null),
        attempted: arg.attempted,
        reason: arg.reason,
        operation: arg.operation
      });
      return targetPath;
    }
    throw new Error(`Unexpected command: ${cmd}`);
  };

  const mods = {};
  const win = {
    __TAURI_INTERNALS__: {},
    dispatchEvent: (ev) => {
      notices.push(ev.detail);
      return false;
    }
  };
  const FakeCustomEvent = class {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
      this.cancelable = Boolean(init.cancelable);
    }
  };
  function load(name) {
    if (mods[name]) return mods[name];
    const ex = {};
    mods[name] = ex;
    const src = fs.readFileSync(path.join(root, "src", `${name}.ts`), "utf8");
    const js = ts.transpileModule(src, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText;
    const req = (k) => {
      if (k === "@tauri-apps/api/core") return { invoke };
      if (["./concurrentMerge", "./persistenceTransactions", "./crossDateMove", "./utils", "./projectUtils", "./numberStyles", "./inlineFormat", "./taskStatusUtils"].includes(k)) {
        return load(k.slice(2));
      }
      return {};
    };
    vm.runInNewContext(js, {
      exports: ex,
      module: { exports: ex },
      require: req,
      window: win,
      CustomEvent: FakeCustomEvent,
      localStorage: { setItem() {}, getItem() { return null; } },
      console,
      Date,
      setTimeout,
      Map,
      Set,
      Symbol,
      Math,
      JSON,
      Object,
      Array,
      String,
      RegExp,
      Error,
      Promise,
      Number,
      Boolean
    });
    return ex;
  }

  return {
    api: load("storage"),
    tx: load("persistenceTransactions"),
    disk,
    jsonDisk,
    conflictFiles,
    notices,
    writeLog,
    stats: () => ({ conflictCreateCount, conflictUpdateCount })
  };
}

const todo = (id, html, extra = {}) => ({
  id,
  type: "todo",
  done: false,
  html,
  indent: 0,
  ...extra
});

test("1. blank day adds empty todo placeholder, pauses, then types real text without false conflict", async () => {
  const h = createDailyHarness();
  await h.api.loadAllDayData();

  // First autosave: blank placeholder todo serializes to empty string -> disk stays null, baseline stays null.
  await h.api.saveDayNote("2026-12-28", [todo("l_blank", "")], "");
  assert.equal(h.disk.has("2026-12-28"), false);
  assert.equal(h.tx.baseline("daily", "2026-12-28").raw, null);
  assert.equal(h.writeLog.length, 0);

  // User types real content and pauses again -> saves cleanly with zero conflicts!
  await h.api.saveDayNote("2026-12-28", [todo("l_meet", "明天中午会议安排")], "");
  assert.equal(h.notices.length, 0);
  assert.equal(h.stats().conflictCreateCount, 0);
  assert.match(h.disk.get("2026-12-28"), /明天中午会议安排 <!-- id:l_meet -->\n$/);
  assert.equal(h.tx.baseline("daily", "2026-12-28").raw, h.disk.get("2026-12-28"));

  // Next edit keeps exact baseline match (no unnecessary merge or conflict).
  await h.api.saveDayNote("2026-12-28", [todo("l_meet", "明天中午会议安排（更新）")], "");
  assert.equal(h.notices.length, 0);
  assert.match(h.disk.get("2026-12-28"), /明天中午会议安排（更新）/);
});

test("2. clear entire day then retype creates cleanly without conflict", async () => {
  const h = createDailyHarness({
    "2026-12-28": "- [ ] 旧任务 <!-- id:l_old -->\n"
  });
  await h.api.loadAllDayData();

  await h.api.saveDayNote("2026-12-28", [], "");
  assert.equal(h.disk.has("2026-12-28"), false);
  assert.equal(h.tx.baseline("daily", "2026-12-28").raw, null);

  await h.api.saveDayNote("2026-12-28", [todo("l_new", "新任务")], "");
  assert.equal(h.notices.length, 0);
  assert.match(h.disk.get("2026-12-28"), /新任务 <!-- id:l_new -->\n$/);
});

test("3. daily note only (no todos) saves and edits cleanly", async () => {
  const h = createDailyHarness();
  await h.api.loadAllDayData();

  await h.api.saveDayNote("2026-12-28", [], "今日随记第一段");
  assert.equal(h.notices.length, 0);
  assert.match(h.disk.get("2026-12-28"), /<!-- flownote:day-note -->/);
  assert.match(h.disk.get("2026-12-28"), /今日随记第一段\n$/);

  await h.api.saveDayNote("2026-12-28", [], "今日随记第一段\n第二段");
  assert.equal(h.notices.length, 0);
  assert.match(h.disk.get("2026-12-28"), /第二段\n$/);
});

test("4. two windows edit different todos -> safe 3-way merge preserves both", async () => {
  const h = createDailyHarness({
    "2026-12-28": "- [ ] A <!-- id:id_a -->\n- [ ] B <!-- id:id_b -->\n"
  });
  const loaded = await h.api.loadAllDayData();
  const baseRef = h.api.captureDayBaseline("2026-12-28");

  // External window edits task id_a while this window edits task id_b.
  h.disk.set("2026-12-28", "- [ ] A-from-other <!-- id:id_a -->\n- [ ] B <!-- id:id_b -->\n");
  await h.api.saveDayNote(
    "2026-12-28",
    [loaded.notes["2026-12-28"][0], { ...loaded.notes["2026-12-28"][1], html: "B-from-local" }],
    "",
    baseRef
  );

  const merged = h.disk.get("2026-12-28");
  assert.match(merged, /A-from-other <!-- id:id_a -->/);
  assert.match(merged, /B-from-local <!-- id:id_b -->/);
  assert.equal(h.notices.length, 0);

  // Subsequent local edit before watcher adoption must NOT revert remote-only task id_a!
  await h.api.saveDayNote(
    "2026-12-28",
    [loaded.notes["2026-12-28"][0], { ...loaded.notes["2026-12-28"][1], html: "B-from-local-2" }],
    "",
    baseRef
  );
  assert.match(h.disk.get("2026-12-28"), /A-from-other <!-- id:id_a -->/);
  assert.match(h.disk.get("2026-12-28"), /B-from-local-2 <!-- id:id_b -->/);
});

test("4b. two windows concurrently create distinct todos on a blank day -> both merged", async () => {
  const h = createDailyHarness();
  await h.api.loadAllDayData();
  const baseRef = h.api.captureDayBaseline("2026-12-29");

  // Window 1 creates l_win1 while Window 2 still thinks 2026-12-29 is blank.
  h.disk.set("2026-12-29", "- [ ] 窗口1事项 <!-- id:l_win1 -->\n");
  await h.api.saveDayNote("2026-12-29", [todo("l_win2", "窗口2事项")], "", baseRef);

  const merged = h.disk.get("2026-12-29");
  assert.match(merged, /窗口1事项 <!-- id:l_win1 -->/);
  assert.match(merged, /窗口2事项 <!-- id:l_win2 -->/);
  assert.equal(h.notices.length, 0);
});

test("5. two windows edit same todo -> raises real conflict and preserves remote", async () => {
  const h = createDailyHarness({
    "2026-12-28": "- [ ] 初始 <!-- id:id_a -->\n"
  });
  const loaded = await h.api.loadAllDayData();
  const baseRef = h.api.captureDayBaseline("2026-12-28");

  h.disk.set("2026-12-28", "- [ ] 他人修改 <!-- id:id_a -->\n");
  await assert.rejects(
    h.api.saveDayNote("2026-12-28", [{ ...loaded.notes["2026-12-28"][0], html: "本地修改" }], "", baseRef)
  );
  assert.equal(h.disk.get("2026-12-28"), "- [ ] 他人修改 <!-- id:id_a -->\n");
  assert.equal(h.notices.length, 1);
  assert.equal(h.stats().conflictCreateCount, 1);
  assert.match([...h.conflictFiles.values()][0].attempted, /本地修改/);
});

test("6. external deletion of existing record is NOT silently resurrected", async () => {
  const h = createDailyHarness({
    "2026-12-28": "- [ ] 原有重要记录 <!-- id:keep1 -->\n"
  });
  const loaded = await h.api.loadAllDayData();
  const baseRef = h.api.captureDayBaseline("2026-12-28");

  // External process deletes the existing file.
  h.disk.delete("2026-12-28");
  await assert.rejects(
    h.api.saveDayNote("2026-12-28", [{ ...loaded.notes["2026-12-28"][0], html: "旧窗口编辑" }], "", baseRef)
  );
  assert.equal(h.disk.has("2026-12-28"), false);
  assert.equal(h.stats().conflictCreateCount, 1);
});

test("7. move todo to blank day saves target FIRST, preserves stable ID, emits audit once", async () => {
  const h = createDailyHarness({
    "2026-12-28": "- [ ] 移至明天事项 <!-- id:move_1 -->\n"
  });
  const loaded = await h.api.loadAllDayData();
  const item = loaded.notes["2026-12-28"][0];
  const order = [];
  const audits = [];

  const res = await executeCrossDateMove({
    saveTarget: async () => {
      order.push("saveTarget");
      await h.api.saveDayNote("2026-12-29", [{ ...item, migratedFrom: "daily:2026-12-28" }], "");
    },
    onTargetCommitted: () => order.push("onTargetCommitted"),
    sourceSteps: [
      {
        sourceYmd: "2026-12-28",
        saveSource: async () => {
          order.push("saveSource");
          await h.api.saveDayNote("2026-12-28", [], "");
        },
        onSourceCommitted: () => order.push("onSourceCommitted"),
        onAudit: () => {
          order.push("onAudit");
          audits.push({ from: "2026-12-28", to: "2026-12-29", id: item.id });
        }
      }
    ]
  });

  assert.equal(res.ok, true);
  assert.deepEqual(order, ["saveTarget", "onTargetCommitted", "saveSource", "onSourceCommitted", "onAudit"]);
  assert.equal(h.disk.has("2026-12-28"), false);
  assert.match(h.disk.get("2026-12-29"), /<!-- id:move_1 -->/);
  assert.equal(audits.length, 1);
});

test("8. cross-date move failure preserves source record and emits no false audit", async () => {
  // Case A: target save fails -> source untouched, no audit.
  let sourceCalled = false;
  let auditCalled = false;
  const resTargetFail = await executeCrossDateMove({
    saveTarget: async () => {
      throw new Error("TARGET_SAVE_FAILED");
    },
    sourceSteps: [
      {
        sourceYmd: "2026-12-28",
        saveSource: async () => { sourceCalled = true; },
        onAudit: () => { auditCalled = true; }
      }
    ]
  });
  assert.equal(resTargetFail.ok, false);
  assert.equal(resTargetFail.stage, "target");
  assert.equal(resTargetFail.targetCommitted, false);
  assert.equal(sourceCalled, false);
  assert.equal(auditCalled, false);

  // Case B: target succeeded but source removal failed -> honest partial failure, no false audit.
  let sourceCommitted = false;
  const resSourceFail = await executeCrossDateMove({
    saveTarget: async () => "ok",
    sourceSteps: [
      {
        sourceYmd: "2026-12-28",
        saveSource: async () => { throw new Error("SOURCE_REMOVE_FAILED"); },
        onSourceCommitted: () => { sourceCommitted = true; },
        onAudit: () => { auditCalled = true; }
      }
    ]
  });
  assert.equal(resSourceFail.ok, false);
  assert.equal(resSourceFail.stage, "source");
  assert.equal(resSourceFail.targetCommitted, true);
  assert.deepEqual(resSourceFail.failedSources, ["2026-12-28"]);
  assert.equal(sourceCommitted, false);
  assert.equal(auditCalled, false);
});

test("9. reload after save with CRLF disk file keeps content, status, and baseline consistent", async () => {
  const h = createDailyHarness({
    "2026-12-28": "- [x] 已完成任务 <!-- id:d1 --> <!-- done:2026-12-28 09:00 -->\r\n"
  });
  const loaded = await h.api.loadAllDayData();
  assert.equal(loaded.notes["2026-12-28"][0].done, true);
  assert.equal(loaded.notes["2026-12-28"][0].doneAt, "2026-12-28 09:00");
  // Baseline is normalized to LF immediately on load.
  assert.equal(
    h.tx.baseline("daily", "2026-12-28").raw,
    "- [x] 已完成任务 <!-- id:d1 --> <!-- done:2026-12-28 09:00 -->\n"
  );

  // Editing and saving replaces cleanly with zero false conflict.
  await h.api.saveDayNote("2026-12-28", [{ ...loaded.notes["2026-12-28"][0], html: "已完成任务（复核）" }], "");
  const reloaded = await h.api.loadAllDayData();
  assert.equal(reloaded.notes["2026-12-28"][0].html, "已完成任务（复核）");
  assert.equal(reloaded.notes["2026-12-28"][0].done, true);
  assert.equal(h.notices.length, 0);
});

test("10. MCP store & desktop concurrent writes merge disjoint todos and reject competing edits", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flownote-mcp-desktop-"));
  try {
    fs.mkdirSync(path.join(tmpDir, "daily"), { recursive: true });
    const dayPath = path.join(tmpDir, "daily", "2026-12-28.md");
    fs.writeFileSync(dayPath, "- [ ] 初始事项 <!-- id:id_a -->\n", "utf8");

    const h = createDailyHarness({
      "2026-12-28": fs.readFileSync(dayPath, "utf8")
    });
    const loaded = await h.api.loadAllDayData();
    const baseRef = h.api.captureDayBaseline("2026-12-28");

    // Simulate MCP appending an independent todo line to the same day file on disk.
    const mcpAppended = "- [ ] 初始事项 <!-- id:id_a -->\n- [ ] MCP新增事项 <!-- id:mcp_1 -->\n";
    fs.writeFileSync(dayPath, mcpAppended, "utf8");
    h.disk.set("2026-12-28", mcpAppended);

    // Desktop concurrently edits task id_a -> safe 3-way merge preserves both!
    await h.api.saveDayNote(
      "2026-12-28",
      [{ ...loaded.notes["2026-12-28"][0], html: "桌面修改事项" }],
      "",
      baseRef
    );
    const merged = h.disk.get("2026-12-28");
    assert.match(merged, /桌面修改事项 <!-- id:id_a -->/);
    assert.match(merged, /MCP新增事项 <!-- id:mcp_1 -->/);
    assert.equal(h.notices.length, 0);

    // Competing MCP edit to the same line triggers real conflict protection.
    h.disk.set("2026-12-28", "- [ ] MCP冲突改写 <!-- id:id_a -->\n- [ ] MCP新增事项 <!-- id:mcp_1 -->\n");
    await assert.rejects(
      h.api.saveDayNote(
        "2026-12-28",
        [{ ...loaded.notes["2026-12-28"][0], html: "桌面再改写" }],
        "",
        baseRef
      )
    );
    assert.match(h.disk.get("2026-12-28"), /MCP冲突改写 <!-- id:id_a -->/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("11. repeated autosaves on the same unresolved conflict reuse ONE conflict copy instead of spamming 19", async () => {
  const h = createDailyHarness({
    "2026-12-28": "- [ ] 原内容 <!-- id:id_a -->\n"
  });
  const loaded = await h.api.loadAllDayData();
  const baseRef = h.api.captureDayBaseline("2026-12-28");
  h.disk.set("2026-12-28", "- [ ] 他人改写 <!-- id:id_a -->\n");

  for (let i = 0; i < 6; i++) {
    await assert.rejects(
      h.api.saveDayNote("2026-12-28", [{ ...loaded.notes["2026-12-28"][0], html: "同一草稿" }], "", baseRef)
    );
  }
  assert.equal(h.conflictFiles.size, 1);
  assert.equal(h.stats().conflictCreateCount, 1);
  assert.equal(h.notices.at(-1).count, 6);

  // Continuing to type in the same unresolved conflict updates that single copy in place!
  await assert.rejects(
    h.api.saveDayNote("2026-12-28", [{ ...loaded.notes["2026-12-28"][0], html: "同一草稿继续输入" }], "", baseRef)
  );
  assert.equal(h.conflictFiles.size, 1);
  assert.equal(h.stats().conflictCreateCount, 1);
  assert.equal(h.stats().conflictUpdateCount, 1);
  assert.match([...h.conflictFiles.values()][0].attempted, /同一草稿继续输入/);
  assert.equal(h.notices.at(-1).count, 7);
});

test("v2.11.2 retry uses the failed snapshot even after the watcher adopts the winning disk", async () => {
  const date = "2026-12-29";
  const initial = "- [ ] original <!-- id:aa1 -->\n";
  const other = "- [ ] other <!-- id:aa1 -->\n";
  const h = createDailyHarness({ [date]: initial });
  h.tx.setPersistenceRoot("mock-root");
  await h.api.loadAllDayData();
  const base = h.api.captureDayBaseline(date);
  h.disk.set(date, other);
  await assert.rejects(h.api.saveDayNote(date, [todo("aa1", "mine")], "", base));
  const conflict = h.notices.at(-1);
  h.api.adoptDayBaseline(date, other);
  await assert.rejects(h.api.retryDayConflict(conflict));
  assert.equal(h.disk.get(date), other);
  assert.equal(h.conflictFiles.size, 1);
  assert.match(h.notices.at(-1).attempted, /mine/);
  // Once the conflicting remote field is deliberately reverted, the original edit really writes.
  h.disk.set(date, initial);
  const saved = await h.api.retryDayConflict(conflict);
  assert.match(h.disk.get(date), /mine/);
  assert.equal(saved.lines[0].html, "mine");
  h.tx.setPersistenceRoot("elsewhere");
  await assert.rejects(h.api.retryDayConflict(conflict));
});
test("v2.11.2 moved relative date retains the absolute day after markdown round-trip, including edited time", async () => {
  const dates = await server.ssrLoadModule("/src/dateParser.ts");
  const utils = await server.ssrLoadModule("/src/utils.ts");
  const from = "2026-12-28", to = "2026-12-29";
  const orig = todo("meeting1", "明天中午12:40，会议");
  const moved = { ...dates.freezeScheduleOnMove(orig, from), migratedFrom: "daily:" + from };
  const raw = utils.serializeDayFile([moved], "");
  assert.match(raw, /<!-- sched:2026-12-29:/);
  const persisted = utils.parseDayFile(raw).lines[0];
  assert.equal(persisted.html, orig.html);
  assert.equal(dates.parseNoteLineSchedule(persisted, to).effectiveDate, to);
  const events = dates.collectUpcomingEvents({[to]:[persisted]}, from, new Date(2026,11,28,9).getTime());
  assert.equal(events[0].eventDate, to);
  assert.equal(events[0].timeHHMM, "12:40");
  assert.equal(dates.parseNoteLineSchedule({...persisted,html:"明天13:30，会议"}, to).effectiveDate,to);
  assert.equal(dates.parseNoteLineSchedule({...persisted,html:"后天13:30，会议"}, to).effectiveDate,"2026-12-31");
  assert.equal(dates.parseNoteLineSchedule({...persisted,scheduleRef:undefined},to).effectiveDate,to);
  const next = dates.freezeScheduleOnMove(todo("year1","明天9:00"),"2026-12-31");
  assert.equal(dates.parseNoteLineSchedule(next,"2027-01-01").effectiveDate,"2027-01-01");
});

test("v2.11.2 concurrent first settings creation merges default-based independent fields and preserves actual conflicts", async () => {
  const h = createDailyHarness();
  const s = h.api.DEFAULT_SETTINGS;
  const local = JSON.stringify({...s, fontId:"std-fangsong", latinTimesNewRoman:false, latinFontId:"arial"});
  const remote = JSON.stringify({...s, sidebarWidth:"wide"});
  const merged = JSON.parse(h.api.mergeSettingsRaw(null,local,remote));
  assert.equal(merged.sidebarWidth,"wide");
  assert.equal(merged.fontId,"std-fangsong");
  assert.equal(merged.latinFontId,"arial");
  assert.throws(()=>h.api.mergeSettingsRaw(null,local,JSON.stringify({...s,fontId:"cal-wang"})));
  assert.throws(()=>h.api.mergeSettingsRaw(JSON.stringify(s),local,null));
});

test("v2.11.3 existing settings survive successive startup observations for both Tauri result contracts", async () => {
  for (const jsonReturnUnit of [true, false]) {
    const initial = JSON.stringify({
      fontId:"std-fangsong", latinTimesNewRoman:false, latinFontId:"arial",
      lastSeenAppVersion:"2.11.2", inspirationLastDailyDigestDate:"2026-12-28",
      recentTaskUsedAt:{first:100}, uiFontScale:115, customLegacyField:"preserve"
    });
    const h = createDailyHarness({}, {jsonFiles:{settings:initial}, jsonReturnUnit});
    h.tx.setPersistenceRoot("mock-root");
    let settings = await h.api.loadSettings();
    for (const patch of [{uiFontScale:120}, {inspirationLastDailyDigestDate:"2026-12-29"}, {lastSeenAppVersion:"2.11.3"}, {recentTaskUsedAt:{first:200,second:300}}]) {
      settings = h.api.applySettingsPatch(settings, patch);
      const committed = await h.api.saveSettings(settings);
      assert.equal(committed, h.jsonDisk.get("settings"));
      assert.equal(h.tx.baseline("settings").raw, committed);
    }
    const actual = JSON.parse(h.jsonDisk.get("settings"));
    assert.equal(actual.lastSeenAppVersion,"2.11.3");
    assert.equal(actual.inspirationLastDailyDigestDate,"2026-12-29");
    assert.equal(actual.recentTaskUsedAt.second,300);
    assert.equal(actual.latinFontId,"arial");
    assert.equal(actual.customLegacyField,"preserve");
    assert.equal(actual.uiFontScale,120);
    assert.equal(h.conflictFiles.size,0);
  }
});

test("v2.11.3 null unit responses cannot reset other guarded JSON document baselines", async () => {
  for (const kind of ["footprints","snippets","inspiration-pool","task-runs"]) {
    const h = createDailyHarness({}, {jsonFiles:{[kind]:'{"value":1}'},jsonReturnUnit:true});
    h.tx.setPersistenceRoot("mock-root");
    const ref = h.tx.rememberBaseline(kind,"",'{"value":1}');
    const merge = () => assert.fail("unexpected merge after successful JSON commit");
    for (const value of [2,3,4]) {
      const raw=JSON.stringify({value});
      assert.equal(await h.tx.persistGuarded(kind,"","save_"+kind.replaceAll("-","_"),{},raw,ref,merge),raw);
      assert.equal(ref.raw,raw);
    }
    assert.equal(h.conflictFiles.size,0);
  }
});

test("v2.11.3 real independent settings changes merge, true same-preference conflict does not overwrite", async () => {
  const h=createDailyHarness({}, {jsonFiles:{settings:JSON.stringify({fontId:"std-kai",latinFontId:"times",lastSeenAppVersion:"2.11.2"})},jsonReturnUnit:true});
  h.tx.setPersistenceRoot("mock-root");
  let s=await h.api.loadSettings();
  s=h.api.applySettingsPatch(s,{fontId:"std-fangsong"});
  const other=JSON.stringify({fontId:"std-kai",latinFontId:"arial",lastSeenAppVersion:"2.11.2"});
  h.jsonDisk.set("settings",other);
  await h.api.saveSettings(s);
  const combined=JSON.parse(h.jsonDisk.get("settings"));
  assert.equal(combined.fontId,"std-fangsong");
  assert.equal(combined.latinFontId,"arial");
  s=h.api.applySettingsPatch(s,{fontId:"std-song"});
  combined.fontId="std-hei";
  h.jsonDisk.set("settings",JSON.stringify(combined));
  await assert.rejects(h.api.saveSettings(s));
  assert.equal(JSON.parse(h.jsonDisk.get("settings")).fontId,"std-hei");
  const notice=h.notices.at(-1);
  assert.equal(notice.kind,"settings");
  assert.equal(h.api.settingsConflictResolved(notice,h.jsonDisk.get("settings")),false);
  combined.fontId="std-song";
  assert.equal(h.api.settingsConflictResolved(notice,JSON.stringify(combined)),true);
  assert.equal(h.conflictFiles.size,1);
});

test("v2.11.3 only monotonic automatic settings observations merge same field", () => {
  const h=createDailyHarness();
  const b=JSON.stringify({lastSeenAppVersion:"2.9.9",inspirationLastDailyDigestDate:"2026-12-27"});
  const l=JSON.stringify({lastSeenAppVersion:"2.11.3",inspirationLastDailyDigestDate:"2026-12-28",recentTaskUsedAt:{one:10,two:20}});
  const r=JSON.stringify({lastSeenAppVersion:"2.10.2",inspirationLastDailyDigestDate:"2026-12-29",recentTaskUsedAt:{one:30,three:40}});
  const m=JSON.parse(h.api.mergeSettingsRaw(b,l,r));
  assert.equal(m.lastSeenAppVersion,"2.11.3");
  assert.equal(m.inspirationLastDailyDigestDate,"2026-12-29");
  assert.deepEqual(m.recentTaskUsedAt,{one:30,two:20,three:40});
  assert.throws(()=>h.api.mergeSettingsRaw(b,JSON.stringify({fontId:"std-fangsong"}),JSON.stringify({fontId:"std-song"})));
  assert.throws(()=>h.api.mergeSettingsRaw(b,l,null));
});

test("v2.11.3 settings restore scope and no decorative font preview subtext", () => {
  const source=fs.readFileSync(path.join(root,"src","components","AppearancePopover.tsx"),"utf8");
  assert.match(source,/英文与数字字体（全局）/);
  assert.doesNotMatch(source,/FlowNote · 20\d{2}\.\d{2}\.\d{2} · 字体预览/);
  assert.match(source,/aria-label="英文与数字字体"/);
  const app=fs.readFileSync(path.join(root,"src","App.tsx"),"utf8");
  assert.match(app,/设置保存冲突/);
  assert.match(app,/重复提示/);
});

test("v2.11.3 transaction recovery cannot replay a target leg as ordinary daily edit", async () => {
  const source="2026-12-29", target="2026-12-30";
  const h=createDailyHarness({[source]:"- [ ] source <!-- id:move1 -->\n",[target]:"- [ ] original <!-- id:move1 -->\n"});
  h.tx.setPersistenceRoot("mock-root");
  const loaded=await h.api.loadAllDayData(); const targetBase=h.api.captureDayBaseline(target);
  const moved=todo("move1","source",{migratedFrom:"daily:"+source});
  const operation={scope:"cross-date-target",mode:"move",targetDate:target,sourceDates:[source],itemIds:["move1"]};
  h.disk.set(target,"- [ ] other edit <!-- id:move1 -->\n");
  await assert.rejects(h.api.saveDayNote(target,[moved],"",targetBase,{operation,requiredMoved:[moved]}));
  const notice=h.notices.at(-1);
  assert.equal(notice.operation.scope,"cross-date-target");
  assert.equal([...h.conflictFiles.values()][0].operation.scope,"cross-date-target");
  assert.equal(h.conflictFiles.size,1);
  h.disk.set(target,"- [ ] original <!-- id:move1 -->\n");
  await assert.rejects(h.api.retryDayConflict(notice),/Cross-date transaction/);
  const original=h.disk.get(source);
  assert.match(original,/source/);
  assert.match(h.disk.get(target),/original/);
  // Existing ordinary copy lacking operation metadata still supports safe retry.
  const ordinary={...notice,operation:undefined};
  await h.api.retryDayConflict(ordinary);
  assert.match(h.disk.get(target),/source/);
  assert.equal(h.disk.get(source),original);
});

test("v2.11.3 cross-date reentry reuses exact stable rows without duplication and rejects different or partial copies", async () => {
  const a=todo("move1","line A",{migratedFrom:"daily:2026-12-29",origin:"2026-12-29 08:00",memo:"memo"});
  const b=todo("move2","line B",{migratedFrom:"daily:2026-12-29"});
  const prior={...a,origin:"2026-12-29 07:00",syncVersion:4};
  const reused=prepareCrossDateTarget([todo("other","unrelated"),prior,b],[a,b]);
  assert.equal(reused.reused,true);
  assert.equal(reused.lines.length,3);
  assert.equal(reused.lines.filter(l=>l.id==="move1").length,1);
  assert.equal(prepareCrossDateTarget([prior],[a,b]),null);
  assert.equal(prepareCrossDateTarget([{...prior,memo:"external edit"},b],[a,b]),null);
  assert.equal(prepareCrossDateTarget([prior,prior,b],[a,b]),null);
  assert.equal(prepareCrossDateTarget([], [a,b]).reused,false);
  const utils=await server.ssrLoadModule("/src/utils.ts");
  assert.equal(crossDateTargetContains(utils.serializeDayFile([prior,b]),[a,b]),true);
  assert.equal(crossDateTargetContains(utils.serializeDayFile([prior]),[a,b]),false);
  assert.equal(matchesCrossDateOperation({scope:"cross-date-source",mode:"move",targetDate:"2026-12-30",sourceDates:["2026-12-29"],itemIds:["a"]},{scope:"cross-date-target",mode:"move",targetDate:"2026-12-30",sourceDates:["2026-12-29"],itemIds:["a"]}),true);
});

test("v2.11.3 target row removed by competing writer cannot silently delete original during move reentry", async () => {
  const target="2026-12-30",source="2026-12-29";
  const utils=await server.ssrLoadModule("/src/utils.ts");
  const moved=todo("move1","line A",{migratedFrom:"daily:"+source}), other=todo("other","unrelated");
  const h=createDailyHarness({[target]:utils.serializeDayFile([other,moved]),[source]:utils.serializeDayFile([todo("move1","line A")])});
  h.tx.setPersistenceRoot("mock-root");
  const loaded=await h.api.loadAllDayData(), tbase=h.api.captureDayBaseline(target), sbase=h.api.captureDayBaseline(source);
  h.disk.set(target,utils.serializeDayFile([other])); // remove target row after initial load
  const operation={scope:"cross-date-target",mode:"move",sourceDates:[source],targetDate:target,itemIds:["move1"]};
  let audited=0;
  const res=await executeCrossDateMove({
    saveTarget:()=>h.api.saveDayNote(target,loaded.notes[target],"",tbase,{operation,requiredMoved:[moved]}),
    sourceSteps:[{sourceYmd:source,saveSource:()=>h.api.saveDayNote(source,[],"",sbase),onAudit:()=>audited++}]
  });
  assert.equal(res.stage,"target");
  assert.equal(audited,0);
  assert.match(h.disk.get(source),/move1/);
  assert.doesNotMatch(h.disk.get(target),/move1/);
  assert.equal(h.notices.at(-1).operation.scope,"cross-date-target");
});

test("v2.11.3 cross-date source result is verified from disk before any success or audit", async () => {
  const source="2026-12-29",target="2026-12-30";
  const utils=await server.ssrLoadModule("/src/utils.ts");
  const sourceRow=todo("moving","line A"), moved={...sourceRow,migratedFrom:"daily:"+source};
  const operation={scope:"cross-date-target",mode:"move",sourceDates:[source],targetDate:target,itemIds:["moving"]};
  for(const scenario of ["remote-insert-after-empty-base","false-null-delete-result"]){
    const initial=scenario==="false-null-delete-result"?{[source]:utils.serializeDayFile([sourceRow])}:{};
    const h=createDailyHarness(initial,{pretendDeleteSuccess:scenario==="false-null-delete-result"});
    h.tx.setPersistenceRoot("mock-root");await h.api.loadAllDayData();
    const sbase=h.api.captureDayBaseline(source),tbase=h.api.captureDayBaseline(target);
    if(scenario==="remote-insert-after-empty-base") h.disk.set(source,utils.serializeDayFile([sourceRow]));
    let audited=0;
    const res=await executeCrossDateMove({
      saveTarget:()=>h.api.saveDayNote(target,[moved],"",tbase,{operation,requiredMoved:[moved]}),
      sourceSteps:[{sourceYmd:source,saveSource:()=>h.api.saveDayNote(source,[],"",sbase,{operation:{...operation,scope:"cross-date-source"}}),onAudit:()=>audited++}]
    });
    assert.equal(res.stage,"source",scenario);
    assert.equal(res.targetCommitted,true);
    assert.equal(audited,0);
    assert.match(h.disk.get(source),/moving/);
    assert.match(h.disk.get(target),/moving/);
    assert.equal(h.notices.at(-1).operation.scope,"cross-date-source");
  }
});
