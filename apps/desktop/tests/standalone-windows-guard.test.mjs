import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const srcDir = path.join(desktopDir, "src");
const tauriDir = path.join(desktopDir, "src-tauri");

function matchesWindowPattern(label, patterns) {
  return patterns.some((pat) => {
    if (pat === label) return true;
    if (pat.endsWith("*")) {
      return label.startsWith(pat.slice(0, -1));
    }
    return false;
  });
}

test("standalone windows guard: every WebviewWindow created in Rust/config is authorized in capabilities/default.json", () => {
  const capPath = path.join(tauriDir, "capabilities", "default.json");
  const cap = JSON.parse(fs.readFileSync(capPath, "utf8"));
  const capWindows = cap.windows || [];
  const capPerms = new Set(cap.permissions || []);

  // Verify core window permissions required by frameless standalone windows
  for (const requiredPerm of [
    "core:default",
    "core:window:allow-start-dragging",
    "core:window:allow-start-resize-dragging",
    "core:window:allow-set-always-on-top",
    "core:window:allow-show",
    "core:window:allow-hide",
    "core:window:allow-close",
    "core:window:allow-minimize",
    "core:window:allow-maximize",
    "core:window:allow-unmaximize",
    "core:event:default",
    "core:event:allow-emit"
  ]) {
    assert.ok(
      capPerms.has(requiredPerm),
      `capabilities/default.json missing required permission: ${requiredPerm}`
    );
  }

  // Check tauri.conf.json static windows
  const tauriConf = JSON.parse(
    fs.readFileSync(path.join(tauriDir, "tauri.conf.json"), "utf8")
  );
  for (const win of tauriConf.app?.windows || []) {
    assert.ok(
      matchesWindowPattern(win.label, capWindows),
      `Static window "${win.label}" is not covered by capabilities/default.json windows: ${JSON.stringify(capWindows)}`
    );
  }

  // Check every dynamic WebviewWindowBuilder in src-tauri/src/lib.rs
  const libRs = fs.readFileSync(path.join(tauriDir, "src", "lib.rs"), "utf8");
  const discoveredLabels = new Set();

  // Direct string literals in WebviewWindowBuilder::new(..., "label", ...)
  for (const m of libRs.matchAll(/WebviewWindowBuilder::new\([^,]+,\s*"([^"]+)"/g)) {
    discoveredLabels.add(m[1]);
  }
  // Indirect `let label = "...";` or `let label = format!("proj-{}", ...)` before WebviewWindowBuilder::new(..., label, ...)
  for (const m of libRs.matchAll(/let\s+label\s*=\s*"([^"]+)"\s*;/g)) {
    discoveredLabels.add(m[1]);
  }
  for (const m of libRs.matchAll(/let\s+label\s*=\s*format!\("([a-zA-Z0-9_-]+)\{\}"/g)) {
    discoveredLabels.add(`${m[1]}sample`);
  }

  assert.ok(discoveredLabels.size >= 4, `Expected >=4 dynamic window labels, got: ${[...discoveredLabels]}`);
  for (const label of discoveredLabels) {
    assert.ok(
      matchesWindowPattern(label, capWindows),
      `Dynamic Tauri window "${label}" is NOT authorized in capabilities/default.json windows: ${JSON.stringify(capWindows)}`
    );
  }
});

test("standalone windows guard: backend window commands default to caller window instead of hardcoded main", () => {
  const libRs = fs.readFileSync(path.join(tauriDir, "src", "lib.rs"), "utf8");
  const storageTs = fs.readFileSync(path.join(srcDir, "storage.ts"), "utf8");

  // toggle_maximize_window and minimize_window must take `caller: tauri::WebviewWindow` and fallback to caller.label()
  const maxFn = libRs.match(/fn toggle_maximize_window\([\s\S]*?\n\}/)?.[0] || "";
  assert.ok(maxFn.includes("caller: tauri::WebviewWindow"), "toggle_maximize_window must accept caller: tauri::WebviewWindow");
  assert.ok(maxFn.includes("caller.label()"), "toggle_maximize_window must default to caller.label(), not \"main\"");

  const minFn = libRs.match(/fn minimize_window\([\s\S]*?\n\}/)?.[0] || "";
  assert.ok(minFn.includes("caller: tauri::WebviewWindow"), "minimize_window must accept caller: tauri::WebviewWindow");
  assert.ok(minFn.includes("caller.label()"), "minimize_window must default to caller.label(), not \"main\"");

  const pinFn = libRs.match(/fn set_always_on_top\([\s\S]*?\n\}/)?.[0] || "";
  assert.ok(pinFn.includes("caller: tauri::WebviewWindow"), "set_always_on_top must accept caller: tauri::WebviewWindow");
  assert.ok(pinFn.includes("caller.set_always_on_top"), "set_always_on_top must scope non-main calls to caller window");

  // storage.ts minimizeWindow must not force fallback to "main"
  assert.ok(
    !storageTs.includes('windowLabel: windowLabel || "main"'),
    'storage.ts minimizeWindow must not hardcode fallback to "main"'
  );
});

test("standalone windows guard: child window components support native drag, resize, and self-scoped controls", () => {
  const childPanels = [
    { file: "components/InspirationPoolPanel.tsx", label: "inspiration", require8WayResize: true, requireExplicitStartDrag: true },
    { file: "components/SnippetClipboardPanel.tsx", label: "snippets", require8WayResize: true, requireExplicitStartDrag: true },
    { file: "components/ProjectWindowApp.tsx", label: "project", require8WayResize: false, requireExplicitStartDrag: false },
    { file: "components/AppearancePopover.tsx", label: "appearance", require8WayResize: false, requireExplicitStartDrag: false }
  ];

  for (const spec of childPanels) {
    const code = fs.readFileSync(path.join(srcDir, spec.file), "utf8");

    assert.ok(code.includes("data-tauri-drag-region"), `${spec.file} missing data-tauri-drag-region`);
    assert.ok(code.includes("startNativeResize"), `${spec.file} missing startNativeResize handles`);

    if (spec.requireExplicitStartDrag) {
      assert.ok(code.includes("startDragging()"), `${spec.file} must call getCurrentWindow().startDragging() for reliable WebView2 drag`);
    }
    if (spec.require8WayResize) {
      for (const dir of ["North", "South", "East", "West", "NorthWest", "NorthEast", "SouthWest", "SouthEast"]) {
        assert.ok(code.includes(`"${dir}"`), `${spec.file} missing resize handle direction "${dir}"`);
      }
    }

    // Never call parameterless minimizeWindow() or toggleMaximizeWindow() inside child window panels
    assert.ok(
      !/\bminimizeWindow\(\s*\)/.test(code),
      `${spec.file} must pass explicit window label to minimizeWindow(...)`
    );
    assert.ok(
      !/\btoggleMaximizeWindow\(\s*\)/.test(code),
      `${spec.file} must pass explicit window label to toggleMaximizeWindow(...)`
    );
    assert.ok(
      !/\bsetWindowAlwaysOnTop\s*\(/.test(code),
      `${spec.file} must use getCurrentWindow().setAlwaysOnTop(...) instead of main-window setWindowAlwaysOnTop(...)`
    );
  }
});
