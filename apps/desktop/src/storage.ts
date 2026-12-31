import { guardBoardGeometryMerge } from "./boardInteraction";
import { attachRef, baseOf, BaseRef, clean, equals, merge3, mergeDerivedFootprints, MergeConflict, currentRoot } from "./concurrentMerge";
import {
  baseline,
  rememberBaseline,
  persistGuarded,
  setPersistenceRoot,
  normalizeMarkdownRaw,
  type PersistenceConflictDetail
} from "./persistenceTransactions";
export type { PersistenceConflictDetail };
import { crossDateTargetContains, type CrossDateOperation } from "./crossDateMove";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview, type DragDropEvent } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  AppSettings,
  DockedSide,
  FontProfile,
  InspirationItem,
  LocationCoords,
  NoteLine,
  ProjectFootprintsMap,
  ProjectTask,
  SnippetItem,
  TaskMigrationRecord,
  TaskRunLedger
} from "./types";
import type { TextSelectionState } from "./inlineFormat";
import { parseDayFile, serializeDayFile, getTodayYMD, uid } from "./utils";
import { markdownToProject, projectToMarkdown } from "./projectUtils";


function mergeJson(base:string|null,local:string,remote:string|null):string {
  if(base===null||remote===null)throw new MergeConflict("document creation/deletion");
  return JSON.stringify(merge3(JSON.parse(base),JSON.parse(local),JSON.parse(remote)),null,2);
}
function mergeFootprints(base:string|null,local:string,remote:string|null):string{
  return JSON.stringify(mergeDerivedFootprints(base?JSON.parse(base):{},JSON.parse(local),remote?JSON.parse(remote):{}),null,2);
}
export async function readCommittedProject(id:string,expectedRoot:string):Promise<ProjectTask|null>{
  const raw=await invoke<string|null>("read_persistence_document",{kind:"project",id,expectedRoot});return raw===null?null:markdownToProject(id,raw);
}
export function mergeDay(base:string|null,local:string,remote:string|null):string{
  if(remote===null){
    // Preserve genuine external-deletion protection: never resurrect a deleted record.
    if(base!==null && base.trim()!=="") throw new MergeConflict("daily deleted externally");
    return local;
  }
  const parse=(v:string|null)=>v===null||v.trim()===""?{lines:[],dailyNote:""}:clean(parseDayFile(v));
  const merged=merge3(parse(base),parse(local),parse(remote));
  return serializeDayFile(merged.lines,merged.dailyNote);
}
function mergeProject(id:string,base:string|null,local:string,remote:string|null):string{
  if(base===null||remote===null)throw new MergeConflict("project creation/deletion");
  const parse=(v:string)=>{
    const p=clean(markdownToProject(id,v));
    // Logs' ids are generated on reading old Markdown; compare the actual persisted fields.
    return {...p,board:p.board||{},logs:p.logs.map(l=>({ts:l.ts,text:l.text}))};
  };
  const b=parse(base),l=parse(local),r=parse(remote);
  guardBoardGeometryMerge(b,l,r);
  const merged=merge3(b,l,r);
  return projectToMarkdown(merged);
}
/** Retry the original failed document with its original base, never a current preview. */
export async function retryDayConflict(detail: Pick<PersistenceConflictDetail, "kind" | "root" | "id" | "base" | "attempted" | "operation">): Promise<ReturnType<typeof parseDayFile>> {
  if (detail.operation) throw new Error("Cross-date transaction cannot be replayed as a single daily document");
  if (detail.kind !== "daily" || !detail.id || !detail.root || currentRoot() !== detail.root) throw new Error("Conflict belongs to another data directory");
  const raw = await persistGuarded("daily", detail.id, "save_day_note", { date: detail.id },
    detail.attempted, { key: "daily:" + detail.id, raw: detail.base, root: detail.root }, mergeDay, { emptyAsNull: true });
  rememberBaseline("daily", detail.id, normalizeMarkdownRaw(raw, true));
  return parseDayFile(raw || "");
}
export const captureDayBaseline=(id:string)=>baseline("daily",id);
export const adoptDayBaseline=(id:string,raw:string|null)=>rememberBaseline("daily",id,normalizeMarkdownRaw(raw,true));

const WEB_PROJECTS_KEY = "flownote_desktop_web_projects_v1";

const WEB_NOTES_KEY = "flownote_desktop_web_notes_v1";
const WEB_DAILY_NOTES_KEY = "flownote_desktop_web_daily_notes_v1";
const WEB_SETTINGS_KEY = "flownote_desktop_web_settings_v1";
const WEB_FOOTPRINTS_KEY = "flownote_desktop_web_footprints_v1";
const WEB_SNIPPETS_KEY = "flownote_desktop_web_snippets_v1";
const WEB_INSPIRATION_KEY = "flownote_desktop_web_inspiration_v1";
const WEB_TASK_RUNS_KEY = "flownote_desktop_web_task_runs_v1";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export const DEFAULT_SETTINGS: AppSettings = {
  weekMode: "rolling",
  fontId: "std-kai",
  latinTimesNewRoman: true,
  fontSize: 15,
  fontSizeWide: 18,
  noteFontAutoScale: true,
  lineHeight: 1.65,
  uiFontScale: 100,
  uiFontScaleWide: 110,
  uiFontAutoScale: true,
  uiTheme: "1",
  uiMode: "light",
  headerColor: "#9E3B33",
  bgColor: "#FAF8F3",
  textColor: null,
  doneStampStyle: "seal-rect",
  doneStampColor: "jade",
  doneTimeLayout: "subline",
  originStampStyle: "stamp-postmark",
  bgOpacity: 97,
  frostedGlass: 60,
  topicQueueLayouts: {},
  bgImage: null,
  pinned: true,
  compactEmpty: true,
  edgeAutoFold: true,
  reminderLeadMinutes: 15,
  showUpcomingBar: true,
  expandedArchives: {},
  collapsedDays: {},
  collapsedParents: {},
  collapsedProjectParents: {},
  archivesSectionCollapsed: false,
  locationCoords: null,
  notesFirstLineIndent: false,
  timelineCustomLabels: {},
  projectTabOrder: [],
  treeGuideStyle: "rounded",
  collapsedFootprintProjects: {},
  expandedFootprintProjects: {},
  collapsedFootprintDays: {},
  projectBarSize: "sm",
  projectBarTitleWidth: "med",
  projectBarLayout: "scroll",
  projectBarStyle: "pill",
  navLayoutMode: "auto",
  sidebarWidth: "normal",
  sidebarHierarchy: "tree",
  workspaceOverview: true,
  smoothCaret: true,
  notesSplitRatio: 0.5,
  geoRefreshMinutes: 3,
  settingsCloseOnOutsideClick: true,
  memoOpenMode: "inline",
  memoWeekForcePopover: true,
  memoCollapsedStyle: "badge",
  memoContentStyle: "freeform",
  memoAiCustomPrompt: "",
  memoPopoverAutoClose: true,
  memoPopoverAutoCloseMs: 2500,
  inspirationReminderMode: "first_open",
  inspirationReminderTime: "09:30",
  rowCopyMode: "full",
  notesTimestamp: {
    solarMode: "ymd-hm",
    ganzhiMode: "off",
    showLunarDate: false,
    lunarTimeMode: "off"
  }
};

let cachedFlowNoteDir = "";

function createStarterNotes(): Record<string, NoteLine[]> {
  const today = getTodayYMD();
  return {
    [today]: [
      { id: uid(), type: "todo", done: false, html: "欢迎使用 FlowNote！点击左下角「设置」可切换 23 套主题（流光 / 臻彩 / 素雅）、书法字体与云盘同步目录" },
      { id: uid(), type: "bullet", done: false, html: "英文与数字如 2026.12.08 / v2.7 默认以 Times New Roman（新罗马字体）渲染" },
      { id: uid(), type: "bullet", done: false, html: "拖动顶栏贴近屏幕左右边缘会自动折叠收起，鼠标移上去即可滑出" }
    ]
  };
}

export async function loadAllDayData(): Promise<{
  notes: Record<string, NoteLine[]>;
  dailyNotes: Record<string, string>;
}> {
  if (isTauriRuntime()) {
    const rawMap = await invoke<Record<string, string>>("load_all_notes");
    const notes: Record<string, NoteLine[]> = {};
    const dailyNotes: Record<string, string> = {};
    for (const [date, md] of Object.entries(rawMap)) {
      rememberBaseline("daily", date, normalizeMarkdownRaw(md, true));
      const parsed = parseDayFile(md);
      notes[date] = parsed.lines;
      if (parsed.dailyNote) {
        dailyNotes[date] = parsed.dailyNote;
      }
    }
    return { notes, dailyNotes };
  }
  let notes: Record<string, NoteLine[]> = createStarterNotes();
  let dailyNotes: Record<string, string> = {};
  try {
    const raw = localStorage.getItem(WEB_NOTES_KEY);
    if (raw) notes = JSON.parse(raw);
    const rawDaily = localStorage.getItem(WEB_DAILY_NOTES_KEY);
    if (rawDaily) dailyNotes = JSON.parse(rawDaily);
  } catch {
    // ignore storage errors
  }
  return { notes, dailyNotes };
}

export async function loadAllNotes(): Promise<Record<string, NoteLine[]>> {
  const { notes } = await loadAllDayData();
  return notes;
}

export async function saveDayNote(
  date: string,
  lines: NoteLine[],
  dailyNote?: string, dayBase?:BaseRef,
  transaction?: { operation: CrossDateOperation; requiredMoved?: NoteLine[] }
): Promise<void> {
  if (isTauriRuntime()) {
    const md = serializeDayFile(lines, dailyNote);
    const required = transaction?.requiredMoved;
    const verifyTransaction = (raw: string | null): void => {
      if (required?.length && !crossDateTargetContains(raw, required)) throw new MergeConflict("cross-date target rows changed");
      if (transaction?.operation.scope === "cross-date-source" && raw !== null) {
        const ids = new Set(transaction.operation.itemIds);
        if (parseDayFile(raw).lines.some((line) => ids.has(line.id))) {
          throw new MergeConflict("cross-date source rows remain");
        }
      }
    };
    await persistGuarded(
      "daily",
      date,
      "save_day_note",
      { date },
      md,
      dayBase || baseline("daily", date),
      (b, l, r) => {
        const merged = mergeDay(b, l, r);
        verifyTransaction(merged);
        return merged;
      },
      { emptyAsNull: true, operation: transaction?.operation, validateCommitted: transaction ? verifyTransaction : undefined }
    );
    return;
  }
  try {
    const raw = localStorage.getItem(WEB_NOTES_KEY);
    const map: Record<string, NoteLine[]> = raw ? JSON.parse(raw) : {};
    map[date] = lines;
    localStorage.setItem(WEB_NOTES_KEY, JSON.stringify(map));

    if (dailyNote !== undefined) {
      const rawD = localStorage.getItem(WEB_DAILY_NOTES_KEY);
      const dMap: Record<string, string> = rawD ? JSON.parse(rawD) : {};
      if (dailyNote.trim()) dMap[date] = dailyNote;
      else delete dMap[date];
      localStorage.setItem(WEB_DAILY_NOTES_KEY, JSON.stringify(dMap));
    }
  } catch (error) {
    if(transaction)throw error;
  }
}

export async function loadSettings(): Promise<AppSettings> {
  if (isTauriRuntime()) {
    try {
      const raw = await invoke<string | null>("load_settings");
      rememberBaseline("settings","",raw);
      if (raw) {
        return attachRef({...DEFAULT_SETTINGS,...JSON.parse(raw)},baseline("settings"));
      }
    } catch {
      // fall through
    }
    return attachRef({ ...DEFAULT_SETTINGS }, baseline("settings"));
  }
  try {
    const raw = localStorage.getItem(WEB_SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return DEFAULT_SETTINGS;
}

/** Two fresh windows can each start from implicit defaults before settings.json exists.
 * Use conceptual defaults for the missing base, while retaining real deletion/field conflicts.
 */
export function mergeSettingsRaw(base: string | null, local: string, remote: string | null): string {
  if (remote === null) {
    if (base !== null) throw new MergeConflict("settings deleted externally");
    return local;
  }
  const parse = (raw: string | null): AppSettings => ({ ...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {}) });
  const b = parse(base), l = parse(local), r = parse(remote);
  // These fields are machine-generated observations, not preferences. If two
  // windows observe the same thing, keep the newer date/version/time, never
  // treat it as a lost user edit. Ordinary preferences still use merge3.
  for (const key of ["inspirationLastDailyDigestDate", "inspirationLastFixedDigestDate", "lastSeenAppVersion"] as const) {
    const a = l[key], z = r[key], prior = b[key];
    if (equals(a, z) || equals(a, prior) || equals(z, prior)) continue;
    if (typeof a !== "string" || typeof z !== "string") continue;
    if (key === "lastSeenAppVersion") {
      if (!/^v?\d+\.\d+\.\d+$/.test(a) || !/^v?\d+\.\d+\.\d+$/.test(z)) continue;
      const av = a.replace(/^v/, "").split(".").map(Number), zv = z.replace(/^v/, "").split(".").map(Number);
      const idx = av.findIndex((n, i) => n !== zv[i]);
      l[key] = r[key] = idx < 0 || av[idx] > zv[idx] ? a : z;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(a) && /^\d{4}-\d{2}-\d{2}$/.test(z)) {
      l[key] = r[key] = a > z ? a : z;
    }
  }
  const bm = b.recentTaskUsedAt || {}, lm = {...l.recentTaskUsedAt}, rm = {...r.recentTaskUsedAt};
  for (const id of Object.keys(lm)) {
    if (Number.isFinite(lm[id]) && Number.isFinite(rm[id]) &&
        lm[id] !== bm[id] && rm[id] !== bm[id]) lm[id] = rm[id] = Math.max(lm[id], rm[id]);
  }
  if (b.recentTaskUsedAt || l.recentTaskUsedAt || r.recentTaskUsedAt) {
    b.recentTaskUsedAt = bm;
    l.recentTaskUsedAt = lm;
    r.recentTaskUsedAt = rm;
  }
  // Older files omit the map. Give concurrent first pins a common empty base;
  // merge disjoint IDs, preserve real divergent edits on one ID as conflicts.
  if (b.sidebarPinnedTaskRanks || l.sidebarPinnedTaskRanks || r.sidebarPinnedTaskRanks) {
    b.sidebarPinnedTaskRanks ??= {}; l.sidebarPinnedTaskRanks ??= {}; r.sidebarPinnedTaskRanks ??= {};
  }
  return JSON.stringify(merge3(b, l, r), null, 2);
}

/** Apply a settings patch without replacing/losing the editor's real base ref. */
export function applySettingsPatch(current: AppSettings, patch: Partial<AppSettings>): AppSettings {
  const next = { ...current, ...patch };
  return attachRef(next, baseOf(current, "settings:") || baseline("settings"));
}

/** Only dismiss a settings conflict if its original intent is present on disk. */
export function settingsConflictResolved(notice: Partial<PersistenceConflictDetail>, committed: string | null): boolean {
  if (notice.kind !== "settings" || notice.root !== currentRoot() ||
      notice.base === undefined || notice.attempted === undefined || committed === null) return false;
  try {
    return equals(JSON.parse(mergeSettingsRaw(notice.base, notice.attempted, committed)), JSON.parse(committed));
  } catch { return false; }
}

export async function saveSettings(settings: AppSettings): Promise<string | null> {
  const json = JSON.stringify(settings, null, 2);
  if (isTauriRuntime()) {
    return await persistGuarded("settings","","save_settings",{},json,baseOf(settings,"settings:")||baseline("settings"),mergeSettingsRaw);
  }
  try {
    localStorage.setItem(WEB_SETTINGS_KEY, json);
    return json;
  } catch {
    return null;
  }
}

export async function getFlowNoteDir(): Promise<string> {
  if (isTauriRuntime()) {
    const dir = await invoke<string>("get_flownote_dir");
    cachedFlowNoteDir = dir;setPersistenceRoot(dir);
    return dir;
  }
  return "~/Timeflow (Web 预览模式)";
}

/**
 * Save a pasted/uploaded image file to `%USERPROFILE%/FlowNote/assets/img_xxx.png`
 * in Tauri mode (returning clean relative path `assets/img_xxx.png`), or data URL in web preview.
 */
export async function saveImageAsset(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("Failed to read image"));
    reader.readAsDataURL(file);
  });
  if (!isTauriRuntime()) {
    return dataUrl;
  }
  const mimeExt = file.type.split("/")[1]?.replace("jpeg", "jpg") || "";
  const nameExt = file.name.includes(".") ? file.name.split(".").pop() || "" : "";
  const ext = (mimeExt || nameExt || "png").toLowerCase();
  try {
    if (!cachedFlowNoteDir) {
      await getFlowNoteDir();
    }
    const relPath = await invoke<string>("save_image_asset", {
      dataBase64: dataUrl,
      ext
    });
    return relPath;
  } catch {
    return dataUrl;
  }
}

/** Resolve relative `assets/img_xxx.png` paths to Tauri asset protocol URLs while keeping data/http URLs intact */
export function resolveAssetUrl(src: string | undefined, baseDir?: string): string {
  if (!src) return "";
  const trimmed = src.trim();
  if (
    trimmed.startsWith("data:") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("asset:") ||
    trimmed.startsWith("blob:")
  ) {
    return trimmed;
  }
  const cleanRel = trimmed.replace(/^\.\/+/, "").replace(/^\\+/, "");
  const dir = baseDir || cachedFlowNoteDir;
  if (isTauriRuntime() && dir && !dir.startsWith("~")) {
    const sep = dir.includes("\\") ? "\\" : "/";
    const full = `${dir.replace(/[\\/]+$/, "")}${sep}${cleanRel.replace(/[\\/]/g, sep)}`;
    return convertFileSrc(full);
  }
  return trimmed;
}

/**
 * Discovers user-installed custom .ttf/.otf fonts dropped into ~/FlowNote/fonts/
 * (for example, genuine local 黄庭坚.ttf / 毛体.ttf / 欧阳询.ttf files).
 */
export async function loadUserCustomFonts(): Promise<FontProfile[]> {
  if (!isTauriRuntime()) return [];
  try {
    const files = await invoke<Array<{ name: string; path: string }>>("list_custom_fonts");
    const profiles: FontProfile[] = [];
    for (const f of files) {
      const familyName = `UserFont_${f.name.replace(/[^a-zA-Z0-9_\u4e00-\u9fff]/g, "_")}`;
      const url = convertFileSrc(f.path);
      const face = new FontFace(familyName, `url("${url}")`, {
        unicodeRange: "U+3000-303F, U+3400-4DBF, U+4E00-9FFF, U+F900-FAFF, U+FF00-FFEF"
      });
      await face.load();
      document.fonts.add(face);
      profiles.push({
        id: `user-${familyName}`,
        label: f.name,
        sample: "本地导入字体",
        category: "calligraphy",
        cjkStack: `"${familyName}", serif`,
        customUrl: url
      });
    }
    return profiles;
  } catch {
    return [];
  }
}

export async function setWindowAlwaysOnTop(pinned: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("set_always_on_top", { pinned });
  }
}

export async function setEdgeAutoFoldEnabled(enabled: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("set_edge_auto_fold", { enabled });
  }
}

export async function dockWindowToEdge(side: "left" | "right" | "top"): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("dock_window_edge", { side });
  }
}

export async function peekDockedWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("peek_docked_window");
  }
}

export async function unpeekDockedWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("unpeek_docked_window");
  }
}

export async function undockWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("undock_window");
  }
}

export async function hideWindowToTray(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("hide_to_tray");
  }
}

export async function openDataFolder(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("open_flownote_dir");
  }
}

export async function listenExternalNoteChanges(
  handler: (payload: { date: string; content: string }) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<{ date: string; content: string }>("flownote://file-changed", (ev) => {
    handler(ev.payload);
  });
}

export async function listenDockStateChanges(
  handler: (payload: { dockedSide: DockedSide; peeking: boolean }) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<{ dockedSide: DockedSide; peeking: boolean }>("flownote://dock-state", (ev) => {
    handler(ev.payload);
  });
}

export type NativeResizeDir =
  | "East"
  | "North"
  | "NorthEast"
  | "NorthWest"
  | "South"
  | "SouthEast"
  | "SouthWest"
  | "West";

export async function startNativeResize(direction: NativeResizeDir): Promise<void> {
  if (isTauriRuntime()) {
    await getCurrentWindow().startResizeDragging(direction);
  }
}

export async function sendDesktopNotification(title: string, body: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("send_windows_notification", { title, body });
    return;
  }
  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    new Notification(title, { body });
  }
}

export async function openAppearanceWindow(focusTab?: "header" | "bg" | "text" | "ai"): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("open_appearance_window", { focusTab: focusTab ?? null });
  }
}

export async function toggleAppearanceWindow(): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("toggle_appearance_window");
  }
  return false;
}

export async function closeAppearanceWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("close_appearance_window");
  }
}

export async function emitSettingsSync(settings: AppSettings): Promise<void> {
  if (isTauriRuntime()) await emit("flownote://settings-sync", settings);
}

export async function listenSettingsSync(handler: (settings: AppSettings) => void): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<AppSettings>("flownote://settings-sync", (ev) => handler(ev.payload));
}

export async function emitSettingsPatch(patch: Partial<AppSettings>): Promise<void> {
  if (isTauriRuntime()) await emit("flownote://settings-patch", patch);
}

export async function listenSettingsPatch(handler: (patch: Partial<AppSettings>) => void): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<Partial<AppSettings>>("flownote://settings-patch", (ev) => handler(ev.payload));
}

export async function listenExternalSettingsFileChange(
  handler: (rawSettings: Partial<AppSettings>) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<string>("flownote://settings-file-changed", (ev) => {
    try {
      const parsed = JSON.parse(ev.payload);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        handler(attachRef(parsed as Partial<AppSettings>,rememberBaseline("settings","",ev.payload)));
      }
    } catch {
      // ignore malformed external edit
    }
  });
}

export async function emitSelectionState(state: TextSelectionState): Promise<void> {
  if (isTauriRuntime()) await emit("flownote://selection-state", state);
}

export async function listenSelectionState(handler: (state: TextSelectionState) => void): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<TextSelectionState>("flownote://selection-state", (ev) => handler(ev.payload));
}

export async function emitApplySelectionColor(color: string | null): Promise<void> {
  if (isTauriRuntime()) await emit("flownote://apply-selection-color", { color });
}

export async function listenApplySelectionColor(
  handler: (payload: { color: string | null }) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<{ color: string | null }>("flownote://apply-selection-color", (ev) => handler(ev.payload));
}

export async function emitClearSelection(): Promise<void> {
  if (isTauriRuntime()) await emit("flownote://clear-selection", {});
}

export async function listenClearSelection(handler: () => void): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen("flownote://clear-selection", () => handler());
}

export async function emitAppearanceReady(): Promise<void> {
  if (isTauriRuntime()) await emit("flownote://appearance-ready", {});
}

export async function listenAppearanceReady(handler: () => void): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen("flownote://appearance-ready", () => handler());
}

export async function listenAppearanceFocusTab(
  handler: (tab: "header" | "bg" | "text" | "ai") => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<"header" | "bg" | "text" | "ai">("flownote://appearance-focus-tab", (ev) => handler(ev.payload));
}

export async function listenAppearanceVisibility(
  handler: (visible: boolean) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<boolean>("flownote://appearance-visibility", (ev) => handler(Boolean(ev.payload)));
}

export async function emitAppearanceBusy(busy: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await emit("flownote://appearance-busy", busy);
  }
}

export async function listenAppearanceBusy(
  handler: (busy: boolean) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<boolean>("flownote://appearance-busy", (ev) => handler(Boolean(ev.payload)));
}

export function adoptCommittedProject(id:string,raw:string):ProjectTask {
  return attachRef(markdownToProject(id,raw),rememberBaseline("project",id,normalizeMarkdownRaw(raw,false)));
}
export async function loadAllProjects(): Promise<Record<string, ProjectTask>> {
  if (isTauriRuntime()) {
    const rawMap = await invoke<Record<string, string>>("load_all_projects");
    const parsed: Record<string, ProjectTask> = {};
    for (const [id, md] of Object.entries(rawMap)) {
      parsed[id] = adoptCommittedProject(id,md);
    }
    return parsed;
  }
  try {
    const raw = localStorage.getItem(WEB_PROJECTS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {};
}

export async function saveProject(project: ProjectTask): Promise<void> {
  if (isTauriRuntime()) {
    const md = projectToMarkdown(project);
    const ref=baseOf(project,"project:"+project.id)||baseline("project",project.id);
    await persistGuarded("project",project.id,"save_project_file",{id:project.id},md,ref,(b,l,r)=>mergeProject(project.id,b,l,r),{normalize:(raw)=>normalizeMarkdownRaw(raw,false)});
    return;
  }
  try {
    const raw = localStorage.getItem(WEB_PROJECTS_KEY);
    const map: Record<string, ProjectTask> = raw ? JSON.parse(raw) : {};
    map[project.id] = project;
    localStorage.setItem(WEB_PROJECTS_KEY, JSON.stringify(map));
  } catch (error) {
    throw error;
  }
}

const WEB_MIGRATIONS_KEY = "flownote_desktop_web_migrations_v1";

export async function deleteProject(
  id: string,
  title?: string,
  footprintsSnapshot?: Record<string, ProjectFootprintsMap[string][string]>
): Promise<void> {
  if (isTauriRuntime()) {
    const serializedSlice =
      footprintsSnapshot && Object.keys(footprintsSnapshot).length > 0
        ? JSON.stringify(footprintsSnapshot)
        : null;
    await invoke("delete_project_file", {
      id,
      title: title ?? null,
      deletedAt: new Date().toISOString(),
      footprintsSnapshot: serializedSlice
    });
    return;
  }
  try {
    const raw = localStorage.getItem(WEB_PROJECTS_KEY);
    if (!raw) return;
    const map: Record<string, ProjectTask> = JSON.parse(raw);
    delete map[id];
    localStorage.setItem(WEB_PROJECTS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export async function recordTaskMigration(record: TaskMigrationRecord): Promise<void> {
  if (!record.items || record.items.length === 0) return;
  if (isTauriRuntime()) {
    try {
      await invoke("append_meta_log", {
        logName: "migrations.jsonl",
        entryJson: JSON.stringify(record)
      });
    } catch {
      // ignore non-fatal audit failure
    }
    return;
  }
  try {
    const raw = localStorage.getItem(WEB_MIGRATIONS_KEY);
    const arr: TaskMigrationRecord[] = raw ? JSON.parse(raw) : [];
    arr.push(record);
    localStorage.setItem(WEB_MIGRATIONS_KEY, JSON.stringify(arr.slice(-500)));
  } catch {
    // ignore
  }
}

export async function loadFootprints(): Promise<ProjectFootprintsMap> {
  if (isTauriRuntime()) {
    try {
      const raw = await invoke<string | null>("load_footprints");
      rememberBaseline("footprints","",raw);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return attachRef(parsed && typeof parsed === "object" ? (parsed as ProjectFootprintsMap) : {},baseline("footprints"));
    } catch {
      return {};
    }
  }
  try {
    const raw = localStorage.getItem(WEB_FOOTPRINTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as ProjectFootprintsMap) : {};
  } catch {
    return {};
  }
}

export async function saveFootprints(map: ProjectFootprintsMap): Promise<void> {
  const serialized = JSON.stringify(map, null, 2);
  if (isTauriRuntime()) {
    try {
      await persistGuarded("footprints","","save_footprints",{},serialized,baseOf(map,"footprints:")||baseline("footprints"),mergeFootprints);
    } catch {
      // ignore non-fatal footprint write error
    }
    return;
  }
  try {
    localStorage.setItem(WEB_FOOTPRINTS_KEY, serialized);
  } catch {
    // ignore
  }
}

export async function listenFootprintsChanges(
  handler: (nextMap: ProjectFootprintsMap, rawPayload: string) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<string>("flownote://footprints-changed", (ev) => {
    try {
      const parsed = JSON.parse(ev.payload);
      if (parsed && typeof parsed === "object") {
        handler(attachRef(parsed as ProjectFootprintsMap,rememberBaseline("footprints","",ev.payload)), ev.payload);
      }
    } catch {
      // ignore
    }
  });
}

export async function openProjectWindow(projectId: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("open_project_window", { projectId });
  }
}

export async function closeProjectWindow(projectId: string, focusInMain = false): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("close_project_window", { projectId, focusInMain });
  }
}

export async function listenProjectChanges(
  handler: (payload: { id: string; content: string }) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<{ id: string; content: string }>("flownote://project-changed", (ev) => handler(ev.payload));
}

export async function listenProjectDeleted(handler: (id: string) => void): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<string>("flownote://project-deleted", (ev) => handler(ev.payload));
}

export async function listenFocusProjectTab(handler: (projectId: string) => void): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<string>("flownote://focus-project-tab", (ev) => handler(ev.payload));
}

export async function toggleMaximizeWindow(windowLabel?: string): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("toggle_maximize_window", { windowLabel: windowLabel ?? null });
  }
  return false;
}

export async function listenMaximizeChanged(
  handler: (payload: { label: string; maximized: boolean }) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<{ label: string; maximized: boolean }>("flownote://maximize-changed", (ev) =>
    handler(ev.payload)
  );
}

export type WindowMorphKind = "restore" | "maximize" | "float" | "undock" | "peek";

export async function listenWindowMorph(
  handler: (kind: WindowMorphKind) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<WindowMorphKind>("flownote://window-morph", (ev) => handler(ev.payload));
}

export async function detectLocalCoordinatesNative(): Promise<LocationCoords | null> {
  if (!isTauriRuntime()) return null;
  try {
    const res = await invoke<{ lat: number; lon: number; label?: string | null } | null>(
      "detect_local_coordinates"
    );
    if (!res) return null;
    if (
      !Number.isFinite(res.lat) ||
      !Number.isFinite(res.lon) ||
      res.lat < -90 ||
      res.lat > 90 ||
      res.lon < -180 ||
      res.lon > 180
    ) {
      return null;
    }
    return {
      lat: Number(res.lat.toFixed(4)),
      lon: Number(res.lon.toFixed(4)),
      label: res.label?.trim() || undefined
    };
  } catch {
    return null;
  }
}






export interface TrashItem {
  trashKey: string;
  id: string;
  title: string;
  deletedAt: string;
  epochMs: number;
  preview: string;
}

export interface BackupInfo {
  name: string;
  fileCount: number;
  path: string;
}

export interface ReleaseAssetInfo {
  name: string;
  downloadUrl: string;
  size: number;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  notes: string;
  publishedAt: string;
  assets: ReleaseAssetInfo[];
}

export async function pickDataDir(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>("pick_data_dir");
}

export async function switchDataDir(
  targetDir: string,
  mode: "migrate" | "mount"
): Promise<string> {
  if (!isTauriRuntime()) return targetDir;
  return invoke<string>("switch_data_dir", { targetDir, mode });
}

export async function listenDataDirChanged(
  handler: (nextDir: string) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<string>("flownote://data-dir-changed", (ev) => {setPersistenceRoot(ev.payload);handler(ev.payload);});
}

export async function listTrashItems(): Promise<TrashItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<TrashItem[]>("list_trash_items");
}

export async function restoreTrashItem(
  trashKey: string
): Promise<{ id: string; title: string }> {
  if (!isTauriRuntime()) return { id: "", title: "" };
  return invoke<{ id: string; title: string }>("restore_trash_item", { trashKey });
}

export async function purgeTrashItem(trashKey: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("purge_trash_item", { trashKey });
  }
}

export async function emptyTrash(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("empty_trash");
}

export async function createBackupNow(): Promise<BackupInfo | null> {
  if (!isTauriRuntime()) return null;
  return invoke<BackupInfo>("create_backup_now");
}

export async function ensureDailyBackup(): Promise<BackupInfo | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<BackupInfo | null>("ensure_daily_backup");
  } catch {
    return null;
  }
}

export async function listBackups(): Promise<BackupInfo[]> {
  if (!isTauriRuntime()) return [];
  return invoke<BackupInfo[]>("list_backups");
}

export async function restoreLatestCompleteBackup():Promise<BackupInfo>{
  return invoke<BackupInfo>("restore_latest_complete_backup");
}

export async function openBackupsDir(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("open_backups_dir");
  }
}

export async function getAppVersion(): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("get_app_version");
  }
  return "2.15.0";
}

function compareSemverStr(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

export async function checkGithubUpdate(): Promise<UpdateCheckResult> {
  const current = await getAppVersion().catch(() => "2.11.4");
  if (isTauriRuntime()) {
    try {
      return await invoke<UpdateCheckResult>("check_github_update");
    } catch (nativeErr) {
      // Fallback: WebView2 Chromium network stack natively honors Windows PAC/SOCKS5 proxies
      try {
        const ctrl = new AbortController();
        const tid = window.setTimeout(() => ctrl.abort(), 10000);
        const res = await fetch(
          "https://api.github.com/repos/Chen-jia-shu/FlowNote/releases/latest",
          {
            headers: { Accept: "application/vnd.github+json" },
            signal: ctrl.signal,
            cache: "no-store"
          }
        );
        window.clearTimeout(tid);
        if (res.ok) {
          const j = (await res.json()) as {
            tag_name?: string;
            html_url?: string;
            body?: string;
            published_at?: string;
            assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
          };
          const tag = j.tag_name || `v${current}`;
          const latest = tag.replace(/^v/i, "");
          const assets = (j.assets || [])
            .filter((a) => a.name && a.browser_download_url)
            .map((a) => ({
              name: String(a.name),
              downloadUrl: String(a.browser_download_url),
              size: Number(a.size || 0)
            }));
          return {
            currentVersion: current,
            latestVersion: latest,
            hasUpdate: compareSemverStr(latest, current) > 0,
            releaseUrl: j.html_url || `https://github.com/Chen-jia-shu/FlowNote/releases/tag/${tag}`,
            notes: j.body || "",
            publishedAt: j.published_at || "",
            assets
          };
        }
      } catch {
        // fall through to throw native error
      }
      throw nativeErr;
    }
  }
  return {
    currentVersion: current,
    latestVersion: current,
    hasUpdate: false,
    releaseUrl: "https://github.com/Chen-jia-shu/FlowNote/releases",
    notes: "",
    publishedAt: "",
    assets: []
  };
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("open_external_url", { url });
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

export interface UpdateProgressPayload {
  stage: "downloading" | "verifying" | "installing" | "error" | string;
  message: string;
}

export async function downloadAndInstallUpdate(update: UpdateCheckResult): Promise<void> {
  if (!isTauriRuntime()) {
    window.open(update.releaseUrl, "_blank", "noopener,noreferrer");
    return;
  }
  const portable = update.assets.find((a) => a.name.toLowerCase().endsWith(".zip"));
  const installer = update.assets.find((a) => a.name.toLowerCase().endsWith(".exe"));
  const sums = update.assets.find((a) => a.name.toUpperCase() === "SHA256SUMS.TXT");
  await invoke("download_and_install_update", {
    portableUrl: portable?.downloadUrl ?? null,
    portableName: portable?.name ?? null,
    installerUrl: installer?.downloadUrl ?? null,
    installerName: installer?.name ?? null,
    sumsUrl: sums?.downloadUrl ?? null
  });
}

export async function listenUpdateProgress(
  handler: (payload: UpdateProgressPayload) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<UpdateProgressPayload>("flownote://update-progress", (ev) => handler(ev.payload));
}

export async function emitDemoWorkspaceAction(action: "load" | "clear"): Promise<void> {
  if (isTauriRuntime()) {
    await emit("flownote://demo-workspace", action);
  }
}

export async function listenDemoWorkspaceAction(
  handler: (action: "load" | "clear") => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<"load" | "clear">("flownote://demo-workspace", (ev) => handler(ev.payload));
}

export const AI_PROVIDER_PRESETS: Array<{
  id: "zhipu" | "siliconflow" | "ollama" | "deepseek" | "qwen" | "kimi" | "openai" | "custom";
  label: string;
  baseUrl: string;
  model: string;
  free?: boolean;
  hint: string;
}> = [
  {
    id: "zhipu",
    label: "智谱 GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-flash",
    free: true,
    hint: "glm-4-flash 官方免费不限量，前往 open.bigmodel.cn 注册领 Key 即可"
  },
  {
    id: "siliconflow",
    label: "硅基流动",
    baseUrl: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen2.5-7B-Instruct",
    free: true,
    hint: "提供多款免费开源模型（如 Qwen2.5-7B / GLM-4-9B），国内直连快"
  },
  {
    id: "ollama",
    label: "本地 Ollama",
    baseUrl: "http://localhost:11434/v1",
    model: "qwen2.5:7b",
    free: true,
    hint: "完全离线免费，无需填写 API Key（需本机已启动 Ollama）"
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    hint: "按量付费（极低单价），中文提炼质量高"
  },
  {
    id: "qwen",
    label: "通义千问",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
    hint: "阿里云百炼平台（新用户含免费试用额度）"
  },
  {
    id: "kimi",
    label: "Kimi",
    baseUrl: "https://api.moonshot.cn/v1",
    model: "moonshot-v1-8k",
    hint: "月之暗面开放平台"
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    hint: "官方 OpenAI 接口"
  },
  {
    id: "custom",
    label: "自定义",
    baseUrl: "",
    model: "",
    hint: "任意 OpenAI 兼容接口（如 Groq / OpenRouter / Gemini / 自建中转）"
  }
];

export function isLocalAiEndpoint(baseUrl?: string): boolean {
  const b = (baseUrl || "").trim().toLowerCase();
  return (
    b.startsWith("http://localhost") ||
    b.startsWith("http://127.0.0.1") ||
    b.startsWith("http://[::1]") ||
    b.startsWith("https://localhost") ||
    b.startsWith("https://127.0.0.1")
  );
}

export function isAiApiReady(cfg?: { baseUrl?: string; apiKey?: string; model?: string }): boolean {
  if (!cfg) return false;
  if (cfg.apiKey && cfg.apiKey.trim().length > 0) return true;
  return isLocalAiEndpoint(cfg.baseUrl) && Boolean(cfg.model?.trim());
}

export async function callAiChatCompletion(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>("call_ai_chat_completion", {
      baseUrl: params.baseUrl,
      apiKey: params.apiKey,
      model: params.model,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt
    });
  }
  const base = params.baseUrl.trim().replace(/\/+$/, "");
  const endpoint = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };
  if (params.apiKey.trim()) {
    headers.Authorization = `Bearer ${params.apiKey.trim()}`;
  }
  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: params.model.trim(),
      temperature: 0.45,
      messages: [
        { role: "system", content: params.systemPrompt },
        { role: "user", content: params.userPrompt }
      ]
    })
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (json.error?.message) throw new Error(json.error.message);
  const content = json.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error("AI 未返回有效内容");
  return content;
}

export async function minimizeWindow(windowLabel?: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("minimize_window", { windowLabel: windowLabel ?? null });
  } catch {
    try {
      await getCurrentWindow().minimize();
    } catch {
      // ignore
    }
  }
}

export async function saveFileAsset(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
  if (isTauriRuntime()) {
    return invoke<string>("save_file_asset", {
      dataBase64: dataUrl,
      fileName: file.name || "attachment.bin"
    });
  }
  return dataUrl;
}

export interface ImportedFileAsset {
  relPath: string;
  fileName: string;
  isImage: boolean;
  sizeBytes: number;
}

export async function importFileAssetFromPath(filePath: string): Promise<ImportedFileAsset> {
  if (!isTauriRuntime()) {
    throw new Error("仅桌面端支持直接拖入本地文件路径");
  }
  return invoke<ImportedFileAsset>("import_file_asset_from_path", { filePath });
}

export async function listenNativeFileDrop(
  handler: (ev: DragDropEvent) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await getCurrentWebview().onDragDropEvent((event) => {
      handler(event.payload);
    });
  } catch {
    return null;
  }
}

export async function openAssetFile(relPath: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_asset_file", { relPath });
}

export async function revealAssetFile(relPath: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("reveal_asset_file", { relPath });
}

export async function readTextAsset(relPath: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("仅桌面端支持读取本地脚本附件内容");
  }
  return invoke<string>("read_text_asset", { relPath });
}

export async function loadSnippets(): Promise<SnippetItem[]> {
  if (isTauriRuntime()) {
    try {
      const raw = await invoke<string | null>("load_snippets");
      rememberBaseline("snippets","",raw);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return attachRef(parsed,baseline("snippets"));
        if (parsed && typeof parsed === "object" && Array.isArray(parsed.items)) return attachRef(parsed.items,baseline("snippets"));
      }
    } catch {
      // ignore
    }
    return [];
  }
  try {
    const raw = localStorage.getItem(WEB_SNIPPETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.items)) return parsed.items;
    }
  } catch {
    // ignore
  }
  return [];
}

export const DEFAULT_SNIPPET_CATEGORIES: Array<{ label: string; color: string }> = [
  { label: "集群路径", color: "#3b82f6" },
  { label: "计算命令", color: "#10b981" },
  { label: "常用语", color: "#f59e0b" },
  { label: "账号配置", color: "#ec4899" },
  { label: "论文公式", color: "#8b5cf6" },
  { label: "脚本片段", color: "#06b6d4" }
];

function parseSnippetStorePayload(raw: string | null): {
  items: SnippetItem[];
  categories: Array<{ label: string; color: string }>;
} {
  const fallback = { items: [] as SnippetItem[], categories: [...DEFAULT_SNIPPET_CATEGORIES] };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return { items: parsed, categories: [...DEFAULT_SNIPPET_CATEGORIES] };
    }
    if (parsed && typeof parsed === "object") {
      const items = Array.isArray(parsed.items) ? (parsed.items as SnippetItem[]) : [];
      const categories =
        Array.isArray(parsed.categories) && parsed.categories.length > 0
          ? (parsed.categories as Array<{ label: string; color: string }>)
          : [...DEFAULT_SNIPPET_CATEGORIES];
      return { items, categories };
    }
  } catch {
    // ignore
  }
  return fallback;
}

export async function loadSnippetStore(): Promise<{
  items: SnippetItem[];
  categories: Array<{ label: string; color: string }>;
}> {
  if (isTauriRuntime()) {
    try {
      const raw = await invoke<string | null>("load_snippets");
      const data=parseSnippetStorePayload(raw);attachRef(data.items,rememberBaseline("snippets","",raw));return data;
    } catch {
      return { items: [], categories: [...DEFAULT_SNIPPET_CATEGORIES] };
    }
  }
  try {
    return parseSnippetStorePayload(localStorage.getItem(WEB_SNIPPETS_KEY));
  } catch {
    return { items: [], categories: [...DEFAULT_SNIPPET_CATEGORIES] };
  }
}

// Usage is a counter, not snippet content. Concurrent positive increments are additive.
export function mergeSnippetStore(base:string|null,local:string,remote:string|null):string {
  if(base===null||remote===null)throw new MergeConflict("document creation/deletion");
  const parse=(raw:string)=>{
    const p=JSON.parse(raw);
    if(!Array.isArray(p)&&!(p&&Array.isArray(p.items)))throw new MergeConflict("invalid snippet store");
    return {schemaVersion:1,...parseSnippetStorePayload(raw)};
  };
  const b=parse(base),l=parse(local),r=parse(remote);
  const bm=new Map(b.items.map(x=>[x.id,x])),rm=new Map(r.items.map(x=>[x.id,x]));
  const counts=new Map<string,number>();
  for(const x of l.items){
    const original=bm.get(x.id),other=rm.get(x.id);
    if(!original||!other)continue;
    const old=original.useCount||0,a=x.useCount||0,z=other.useCount||0;
    if(a>old&&z>old){counts.set(x.id,a+z-old);x.useCount=original.useCount;}
  }
  const merged=merge3(b,l,r);
  for(const x of merged.items)if(counts.has(x.id))x.useCount=counts.get(x.id)!;
  return JSON.stringify(merged,null,2);
}

export async function saveSnippetStore(
  items: SnippetItem[],
  categories: Array<{ label: string; color: string }>, previousItems?:SnippetItem[]
): Promise<void> {
  const json = JSON.stringify({ schemaVersion: 1, items, categories }, null, 2);
  if (isTauriRuntime()) {
    const ref=baseOf(previousItems,"snippets:")||baseOf(items,"snippets:")||baseline("snippets");attachRef(items,ref);
    await persistGuarded("snippets","","save_snippets",{},json,ref,mergeSnippetStore);
    return;
  }
  try {
    localStorage.setItem(WEB_SNIPPETS_KEY, json);
  } catch {
    // ignore
  }
}

export async function saveSnippets(items: SnippetItem[]): Promise<void> {
  const existing = await loadSnippetStore();
  await saveSnippetStore(items, existing.categories);
}

export async function listenSnippetsChanges(
  handler: (items: SnippetItem[], categories?: Array<{ label: string; color: string }>) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<string>("flownote://snippets-changed", (ev) => {
    const data = parseSnippetStorePayload(ev.payload);
    handler(attachRef(data.items,rememberBaseline("snippets","",ev.payload)), data.categories);
  });
}

export async function openSnippetsWindow(draftText?: string | null): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  await invoke("open_snippets_window", { draftText: draftText || null });
  return true;
}

export async function closeSnippetsWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("close_snippets_window");
}

export async function emitInsertSnippetText(text: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("emit_insert_snippet_text", { text });
}

export async function listenInsertSnippetText(
  handler: (text: string) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<string>("flownote://insert-snippet-text", (ev) => {
    if (typeof ev.payload === "string" && ev.payload.length > 0) {
      handler(ev.payload);
    }
  });
}

export async function listenSnippetsDraft(
  handler: (text: string) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<string>("flownote://snippets-draft", (ev) => {
    if (typeof ev.payload === "string" && ev.payload.trim().length > 0) {
      handler(ev.payload);
    }
  });
}

function parseInspirationPoolPayload(raw: string | null | undefined): InspirationItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as InspirationItem[];
    if (parsed && Array.isArray(parsed.items)) return parsed.items as InspirationItem[];
  } catch {
    // ignore
  }
  return [];
}

export async function loadInspirationPool(): Promise<InspirationItem[]> {
  if (isTauriRuntime()) {
    try {
      const raw = await invoke<string | null>("load_inspiration_pool");
      rememberBaseline("inspiration-pool","",raw);
      return attachRef(parseInspirationPoolPayload(raw),baseline("inspiration-pool"));
    } catch {
      return [];
    }
  }
  try {
    return parseInspirationPoolPayload(localStorage.getItem(WEB_INSPIRATION_KEY));
  } catch {
    return [];
  }
}

export async function saveInspirationPool(items: InspirationItem[],previousItems?:InspirationItem[]): Promise<void> {
  const json = JSON.stringify({ schemaVersion: 1, items }, null, 2);
  if (isTauriRuntime()) {
    const ref=baseOf(previousItems,"inspiration-pool:")||baseOf(items,"inspiration-pool:")||baseline("inspiration-pool");attachRef(items,ref);
    await persistGuarded("inspiration-pool","","save_inspiration_pool",{},json,ref,mergeJson);
    return;
  }
  try {
    localStorage.setItem(WEB_INSPIRATION_KEY, json);
  } catch {
    // ignore
  }
}

export async function listenInspirationChanges(
  handler: (items: InspirationItem[]) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<string>("flownote://inspiration-changed", (ev) => {
    handler(attachRef(parseInspirationPoolPayload(ev.payload),rememberBaseline("inspiration-pool","",ev.payload)));
  });
}

export async function openInspirationWindow(draftText?: string | null): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  await invoke("open_inspiration_window", { draftText: draftText || null });
  return true;
}

export async function closeInspirationWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("close_inspiration_window");
}

export async function listenInspirationDraft(
  handler: (text: string) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<string>("flownote://inspiration-draft", (ev) => {
    if (typeof ev.payload === "string" && ev.payload.trim().length > 0) {
      handler(ev.payload);
    }
  });
}

export async function emitFocusProject(projectId: string, lineId?: string | null): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("emit_focus_project", { projectId, lineId: lineId || null });
}

export async function listenFocusProject(
  handler: (payload: { projectId: string; lineId?: string | null }) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<{ projectId: string; lineId?: string | null }>("flownote://focus-project", (ev) => {
    if (ev.payload && typeof ev.payload.projectId === "string" && ev.payload.projectId) {
      handler(ev.payload);
    }
  });
}

// Do not replace a damaged/unreadable ledger with a fresh empty one on the next click.
let taskLedgerReadable = true;
let ledgerWarning = "";
export const readLedgerWarning = () => ledgerWarning;
function setLedgerWarning(message: string) {
  if (message === ledgerWarning) return;
  ledgerWarning = message;
  window.dispatchEvent(new Event("flownote:ledger-warning"));
}
export async function loadTaskRuns(): Promise<TaskRunLedger> {
  const empty: TaskRunLedger = { schemaVersion: 1, byLine: {} };
  if (isTauriRuntime()) {
    try {
      const raw = await invoke<string | null>("load_task_runs");
      rememberBaseline("task-runs","",raw);
      const parsed = raw === null ? empty : JSON.parse(raw);
      if (!parsed?.byLine || typeof parsed.byLine !== "object" || Array.isArray(parsed.byLine)) throw new Error("Invalid task-runs.json");
      taskLedgerReadable = true;
      setLedgerWarning("");
      return { schemaVersion: 1, byLine: attachRef(parsed.byLine,baseline("task-runs")) };
    } catch (err) {
      taskLedgerReadable = false;
      setLedgerWarning("作业台账无法读取，已暂停写入。请检查 task-runs.json 和备份。");
      console.error("读取作业台账失败，已暂停覆盖写入", err);
      return empty;
    }
  }
  try {
    const raw = localStorage.getItem(WEB_TASK_RUNS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && parsed.byLine) {
        return { schemaVersion: 1, byLine: parsed.byLine };
      }
    }
  } catch {
    // ignore
  }
  return empty;
}

export async function saveTaskRuns(ledger: TaskRunLedger): Promise<void> {
  const json = JSON.stringify({ ...ledger, schemaVersion: 1 }, null, 2);
  if (isTauriRuntime()) {
    if (!taskLedgerReadable) return;
    try {
      await persistGuarded("task-runs","","save_task_runs",{},json,baseOf(ledger.byLine,"task-runs:")||baseline("task-runs"),mergeJson);
      setLedgerWarning("");
    } catch {
      setLedgerWarning("本次作业记录未保存，请检查数据目录是否可写。");
    }
    return;
  }
  try {
    localStorage.setItem(WEB_TASK_RUNS_KEY, json);
  } catch {
    // ignore
  }
}

export async function listenTaskRunsChanges(
  handler: (ledger: TaskRunLedger) => void
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<string>("flownote://task-runs-changed", (ev) => {
    try {
      const parsed = JSON.parse(ev.payload);
      if (parsed && typeof parsed === "object" && parsed.byLine) {
        handler({ schemaVersion: 1, byLine: attachRef(parsed.byLine,rememberBaseline("task-runs","",ev.payload)) });
      }
    } catch {
      // ignore
    }
  });
}

