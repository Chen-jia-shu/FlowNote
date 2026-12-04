import React, { useEffect, useState } from "react";
import type { AppSettings, FontProfile } from "../types";
import type { TextSelectionState } from "../inlineFormat";
import {
  CURATED_THEMES,
  THEME_PRESETS,
  buildEffectiveFontFamily,
  getCuratedThemeTokens,
  resolveCuratedTheme
} from "../themes";
import { isLightColor } from "../utils";
import {
  type TrashItem,
  type UpdateCheckResult,
  checkGithubUpdate,
  createBackupNow,
  downloadAndInstallUpdate,
  emitDemoWorkspaceAction,
  emptyTrash,
  getAppVersion,
  isTauriRuntime,
  listenUpdateProgress,
  listBackups,
  listTrashItems,
  openBackupsDir,
  openExternalUrl,
  pickDataDir,
  purgeTrashItem,
  restoreTrashItem,
  startNativeResize,
  switchDataDir
} from "../storage";
import {
  DONE_STAMP_COLORS,
  DONE_STAMP_STYLES,
  DONE_TIME_LAYOUTS,
  DoneStamp,
  DoneStampFilterDefs
} from "./DoneStamp";
import { CloseIcon } from "./Icons";

interface AppearancePopoverProps {
  settings: AppSettings;
  allFonts: FontProfile[];
  flowNoteDir: string;
  standalone?: boolean;
  selectionState?: TextSelectionState;
  focusTabSignal?: { tab: "header" | "bg" | "text"; seq: number } | null;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onApplySelectionColor?: (hex: string | null) => void;
  onClearSelection?: () => void;
  onOpenFolder: () => void;
  onTestNotification: () => void;
  onDemoAction?: (action: "load" | "clear") => void;
  onClose: () => void;
}

export const AppearancePopover: React.FC<AppearancePopoverProps> = ({
  settings,
  allFonts,
  flowNoteDir,
  standalone = false,
  onUpdate,
  onOpenFolder,
  onTestNotification,
  onDemoAction,
  onClose
}) => {
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [appVersion, setAppVersion] = useState<string>("2.6.1");
  const [aiBoxOpen, setAiBoxOpen] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgressMsg, setUpdateProgressMsg] = useState<string | null>(null);
  const [pendingDir, setPendingDir] = useState<string | null>(null);
  const [dirBusy, setDirBusy] = useState(false);
  const [dataToast, setDataToast] = useState<string | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [backupCount, setBackupCount] = useState<number>(0);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateErr, setUpdateErr] = useState<string | null>(null);

  const flashDataToast = (msg: string) => {
    setDataToast(msg);
    window.setTimeout(() => setDataToast((cur) => (cur === msg ? null : cur)), 3200);
  };

  const refreshSafetyCounts = () => {
    if (!isTauriRuntime()) return;
    listTrashItems().then(setTrashItems).catch(() => {});
    listBackups().then((b) => setBackupCount(b.length)).catch(() => {});
  };

  useEffect(() => {
    getAppVersion().then(setAppVersion).catch(() => {});
    refreshSafetyCounts();
  }, [flowNoteDir]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    listenUpdateProgress((payload) => {
      setUpdateProgressMsg(payload.message);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const handleInstallUpdateNow = async () => {
    if (!updateInfo || installingUpdate) return;
    setInstallingUpdate(true);
    setUpdateErr(null);
    setUpdateProgressMsg("正在准备下载更新…");
    try {
      await downloadAndInstallUpdate(updateInfo);
    } catch (e) {
      setUpdateErr(String(e));
      setUpdateProgressMsg(null);
      setInstallingUpdate(false);
    }
  };

  const triggerDemo = async (action: "load" | "clear") => {
    if (onDemoAction) {
      onDemoAction(action);
    } else {
      await emitDemoWorkspaceAction(action);
    }
    flashDataToast(action === "load" ? "已加载示范工作区 ✓" : "已清理示范数据 ✓");
  };

  const copyAiConfig = async (client: "codex" | "claude" | "cursor") => {
    const escapedDir = flowNoteDir.split("\\").join("\\\\");
    let snippet = "";
    if (client === "codex") {
      snippet = `[mcp_servers.timeflow]
command = "node"
args = ["<Timeflow 目录>/flownote-mcp.mjs"]

[mcp_servers.timeflow.env]
FLOWNOTE_DIR = "${escapedDir}"`;
    } else {
      snippet = JSON.stringify(
        {
          mcpServers: {
            timeflow: {
              command: "node",
              args: ["<Timeflow 目录>/flownote-mcp.mjs"],
              env: { FLOWNOTE_DIR: flowNoteDir }
            }
          }
        },
        null,
        2
      );
    }
    try {
      await navigator.clipboard.writeText(snippet);
      flashDataToast(
        client === "codex"
          ? "已复制 Codex 配置 ✓"
          : client === "claude"
            ? "已复制 Claude Desktop 配置 ✓"
            : "已复制 Cursor 配置 ✓"
      );
    } catch {
      flashDataToast("复制失败，请手动复制");
    }
  };

  const handlePickDir = async () => {
    if (!isTauriRuntime()) {
      flashDataToast("仅桌面端支持更改本地数据目录");
      return;
    }
    try {
      const picked = await pickDataDir();
      if (picked && picked.trim() && picked.trim() !== flowNoteDir) {
        setPendingDir(picked.trim());
      }
    } catch (e) {
      flashDataToast(`打开目录选择失败：${String(e)}`);
    }
  };

  const handleSwitchDir = async (mode: "migrate" | "mount") => {
    if (!pendingDir || dirBusy) return;
    setDirBusy(true);
    try {
      await switchDataDir(pendingDir, mode);
      setPendingDir(null);
      flashDataToast(
        mode === "migrate" ? "已迁移数据并切换目录 ✓（原目录已保留）" : "已切换至目标目录 ✓"
      );
      refreshSafetyCounts();
    } catch (e) {
      flashDataToast(`切换失败：${String(e)}`);
    } finally {
      setDirBusy(false);
    }
  };

  const handleBackupNow = async () => {
    if (!isTauriRuntime()) return;
    try {
      const res = await createBackupNow();
      if (res) {
        flashDataToast(`已创建快照 ${res.name}（${res.fileCount} 项）✓`);
        refreshSafetyCounts();
      }
    } catch (e) {
      flashDataToast(`备份失败：${String(e)}`);
    }
  };

  const handleCheckUpdate = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateErr(null);
    try {
      const res = await checkGithubUpdate();
      setUpdateInfo(res);
      if (!res.hasUpdate) {
        flashDataToast(`当前 v${res.currentVersion} 已是最新版 ✓`);
      }
    } catch (e) {
      setUpdateErr(String(e));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const bgIsLight = isLightColor(settings.bgColor);
  const currentMode: "light" | "dark" = settings.uiMode ?? (bgIsLight ? "light" : "dark");
  const currentTheme = resolveCuratedTheme(settings.uiTheme);
  const tokens = getCuratedThemeTokens(currentTheme.id, bgIsLight);

  const applyCuratedTheme = (themeId: string, mode: "light" | "dark") => {
    const preset = THEME_PRESETS.find((p) => p.num === themeId && p.mode === mode);
    if (!preset) return;
    onUpdate({
      uiTheme: preset.num,
      uiMode: preset.mode,
      headerColor: preset.headerColor,
      bgColor: preset.bgColor,
      textColor: null,
      bgOpacity: preset.bgOpacity,
      bgImage: null
    });
  };

  const startWebDrag = (ev: React.MouseEvent) => {
    if (standalone) return;
    if ((ev.target as HTMLElement).closest("button")) return;
    ev.preventDefault();
    const startX = ev.clientX - dragOffset.x;
    const startY = ev.clientY - dragOffset.y;
    const onMove = (e: MouseEvent) => {
      setDragOffset({ x: e.clientX - startX, y: e.clientY - startY });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const containerClass = standalone
    ? "ap-panel relative w-full h-full flex flex-col rounded-[18px] overflow-hidden text-xs font-ui select-none"
    : "ap-panel absolute top-11 right-2.5 w-[320px] max-h-[calc(100%-56px)] flex flex-col z-30 rounded-2xl overflow-hidden text-xs font-ui";

  const panelStyle: React.CSSProperties = {
    background: tokens.popoverBg,
    border: `1px solid ${tokens.border}`,
    color: tokens.text,
    boxShadow:
      tokens.mode === "light"
        ? "0 14px 36px rgba(20, 20, 30, 0.14), 0 2px 6px rgba(20, 20, 30, 0.06)"
        : "0 18px 44px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.3)",
    backdropFilter: "blur(20px)",
    WebkitBackdropFilter: "blur(20px)",
    ["--ap-text" as any]: tokens.text,
    ["--ap-muted" as any]: tokens.muted,
    ["--ap-border" as any]: tokens.border,
    ["--ap-card" as any]: tokens.cardBg,
    ["--ap-accent" as any]: tokens.accent,
    ["--ap-soft" as any]: tokens.accentSoft,
    ...(!standalone && (dragOffset.x !== 0 || dragOffset.y !== 0)
      ? { transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)` }
      : undefined)
  };

  const btn = (active: boolean) => `ap-btn ${active ? "is-active" : ""}`;

  return (
    <div onClick={(e) => e.stopPropagation()} className={containerClass} style={panelStyle}>
      {/* Native Resize Handles when rendered as standalone floating Tauri window */}
      {standalone && isTauriRuntime() && (
        <>
          <div onMouseDown={() => startNativeResize("West")} className="absolute top-9 bottom-3 left-0 w-1.5 z-40 cursor-ew-resize" />
          <div onMouseDown={() => startNativeResize("East")} className="absolute top-9 bottom-3 right-0 w-1.5 z-40 cursor-ew-resize" />
          <div onMouseDown={() => startNativeResize("South")} className="absolute left-3 right-3 bottom-0 h-1.5 z-40 cursor-ns-resize" />
          <div onMouseDown={() => startNativeResize("SouthEast")} className="absolute bottom-0 right-0 w-3.5 h-3.5 z-50 cursor-nwse-resize" />
          <div onMouseDown={() => startNativeResize("SouthWest")} className="absolute bottom-0 left-0 w-3.5 h-3.5 z-50 cursor-nesw-resize" />
        </>
      )}

      {/* Draggable Header Bar */}
      <div
        data-tauri-drag-region={standalone ? true : undefined}
        onMouseDown={startWebDrag}
        onDoubleClick={() => !standalone && setDragOffset({ x: 0, y: 0 })}
        title={standalone ? "拖动移动窗口" : "拖动移动 · 双击复位"}
        className="ap-divide flex items-center justify-between px-4 py-2.5 border-b shrink-0 cursor-move select-none"
      >
        <span data-tauri-drag-region={standalone ? true : undefined} className="font-semibold tracking-tight leading-tight">
          设置
        </span>
        <button type="button" onClick={onClose} className="icon-btn w-6 h-6 ap-muted shrink-0">
          <CloseIcon size={13} />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto fine-scroll p-4 space-y-4">
        {/* 1. Curated Named Themes + Light / Dark */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] ap-muted font-medium">主题</span>
            <div className="ap-btn inline-flex rounded-md p-0.5 text-[10.5px]">
              {(
                [
                  { id: "light", label: "浅色" },
                  { id: "dark", label: "深色" }
                ] as const
              ).map((m) => {
                const active = currentMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => applyCuratedTheme(currentTheme.id, m.id)}
                    className="px-2 py-0.5 rounded cursor-pointer transition-colors"
                    style={
                      active
                        ? { backgroundColor: tokens.accentSoft, color: tokens.accent, fontWeight: 600 }
                        : { color: tokens.muted }
                    }
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {CURATED_THEMES.map((t) => {
              const pal = currentMode === "light" ? t.light : t.dark;
              const active = currentTheme.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => applyCuratedTheme(t.id, currentMode)}
                  className={`${btn(active)} flex items-center gap-2 py-1.5 px-2 rounded-lg cursor-pointer`}
                >
                  <span
                    className="relative w-5 h-5 rounded-md shrink-0 overflow-hidden"
                    style={{
                      background: pal.shell.startsWith("linear-gradient") ? pal.shell : pal.solid,
                      border: `1px solid ${pal.border}`
                    }}
                  >
                    <span
                      className="absolute right-[3px] bottom-[3px] w-2 h-2 rounded-full"
                      style={{ backgroundColor: pal.accent }}
                    />
                  </span>
                  <span className="text-[12px] leading-none truncate">{t.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Unified Font Library (pure font names only) */}
        <div className="ap-divide space-y-2 pt-2 border-t">
          <div className="flex items-center justify-between">
            <span className="text-[11px] ap-muted font-medium">字体</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {allFonts.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onUpdate({ fontId: f.id })}
                className={`${btn(settings.fontId === f.id)} text-left px-2.5 py-2 rounded-lg cursor-pointer`}
              >
                <div
                  className="text-[13px] leading-snug truncate"
                  style={{ fontFamily: buildEffectiveFontFamily(f, settings.latinTimesNewRoman) }}
                >
                  {f.label}
                </div>
              </button>
            ))}
          </div>

          <label className="flex items-center justify-between pt-1 cursor-pointer">
            <span className="flex flex-col">
              <span>英文与数字使用新罗马字体</span>
              <span className="text-[10px] ap-muted" style={{ fontFamily: '"Times New Roman", serif' }}>
                Times New Roman · 2026.12.03
              </span>
            </span>
            <input
              type="checkbox"
              checked={settings.latinTimesNewRoman}
              onChange={(e) => onUpdate({ latinTimesNewRoman: e.target.checked })}
              className="cursor-pointer"
            />
          </label>
        </div>

        {/* 3. Completion Seal & Timestamp Position */}
        <div className="ap-divide space-y-2 pt-2 border-t">
          <DoneStampFilterDefs />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] ap-muted font-medium">完成印章</span>
            <div className="flex items-center gap-1.5">
              {DONE_STAMP_COLORS.map((c) => {
                const active = settings.doneStampColor === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onUpdate({ doneStampColor: c.id })}
                    title={c.label}
                    className={`${btn(active)} flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] cursor-pointer`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: tokens.mode === "light" ? c.light : c.dark }}
                    />
                    <span>{c.label.slice(0, 2)}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {DONE_STAMP_STYLES.map((st) => {
              const active = settings.doneStampStyle === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onUpdate({ doneStampStyle: st.id })}
                  className={`${btn(active)} flex flex-col items-center justify-center gap-1.5 py-2 px-1.5 rounded-lg cursor-pointer`}
                >
                  <div className="h-5 flex items-center justify-center">
                    <DoneStamp
                      styleType={st.id}
                      colorKey={settings.doneStampColor}
                      bgIsLight={tokens.mode === "light"}
                      doneAt="2026-11-24 18:37"
                      dayYmd="2026-11-24"
                      layout={settings.doneTimeLayout}
                      animate={false}
                    />
                  </div>
                  <div className="text-[10.5px] leading-none">{st.label}</div>
                </button>
              );
            })}
          </div>

          <div className="pt-1 space-y-1.5">
            <span className="text-[11px] ap-muted font-medium block">完成时间位置</span>
            <div className="grid grid-cols-2 gap-1.5">
              {DONE_TIME_LAYOUTS.map((opt) => {
                const active = settings.doneTimeLayout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ doneTimeLayout: opt.id })}
                    className={`${btn(active)} flex flex-col items-start px-2.5 py-1.5 rounded-lg cursor-pointer`}
                  >
                    <span className="text-[11px] font-medium leading-tight">{opt.label}</span>
                    <span className="text-[10px] ap-muted leading-tight mt-0.5 font-normal">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 4. Unified Navigation Bar (Mode + Shared Size + Sidebar & Topbar Styles) */}
        <div className="ap-divide space-y-2 pt-2 border-t">
          <div className="flex items-center justify-between">
            <span className="text-[11px] ap-muted font-medium">导航栏</span>
            <span className="text-[10px] ap-muted">
              {(settings.navLayoutMode || "auto") === "auto"
                ? "大窗侧栏 · 小中窗顶栏"
                : settings.navLayoutMode === "sidebar"
                  ? "已固定左侧边栏"
                  : "已固定顶部标签"}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] ap-muted shrink-0">模式</span>
              <div className="grid grid-cols-3 gap-1 flex-1 max-w-[186px]">
                {(
                  [
                    { id: "auto", label: "自动" },
                    { id: "sidebar", label: "侧边栏" },
                    { id: "topbar", label: "顶部标签" }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ navLayoutMode: opt.id })}
                    className={`${btn((settings.navLayoutMode || "auto") === opt.id)} py-1 px-1 rounded-md text-[10.5px] cursor-pointer`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] ap-muted shrink-0">尺寸</span>
              <div className="grid grid-cols-3 gap-1 flex-1 max-w-[186px]">
                {(
                  [
                    { id: "sm", label: "S" },
                    { id: "md", label: "M" },
                    { id: "lg", label: "L" }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ projectBarSize: opt.id })}
                    className={`${btn((settings.projectBarSize || "sm") === opt.id)} py-1 px-1 rounded-md text-[10.5px] cursor-pointer`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {(settings.navLayoutMode || "auto") !== "topbar" && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] ap-muted shrink-0">侧栏宽度</span>
                <div className="grid grid-cols-3 gap-1 flex-1 max-w-[186px]">
                  {(
                    [
                      { id: "compact", label: "窄" },
                      { id: "normal", label: "标准" },
                      { id: "wide", label: "宽" }
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdate({ sidebarWidth: opt.id })}
                      className={`${btn((settings.sidebarWidth || "normal") === opt.id)} py-1 px-1 rounded-md text-[10.5px] cursor-pointer`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(settings.navLayoutMode || "auto") !== "sidebar" &&
              (
                [
                  {
                    label: "顶栏宽度",
                    cols: 3,
                    current: settings.projectBarTitleWidth || "med",
                    key: "projectBarTitleWidth",
                    opts: [
                      { id: "short", label: "短" },
                      { id: "med", label: "适中" },
                      { id: "full", label: "完整" }
                    ]
                  },
                  {
                    label: "顶栏排布",
                    cols: 2,
                    current: settings.projectBarLayout || "scroll",
                    key: "projectBarLayout",
                    opts: [
                      { id: "scroll", label: "单行横滚" },
                      { id: "wrap", label: "多行折行" }
                    ]
                  },
                  {
                    label: "顶栏样式",
                    cols: 3,
                    current: settings.projectBarStyle || "pill",
                    key: "projectBarStyle",
                    opts: [
                      { id: "pill", label: "胶囊" },
                      { id: "bar", label: "进度条" },
                      { id: "line", label: "下划线" }
                    ]
                  }
                ] as const
              ).map((row) => (
                <div key={row.key} className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] ap-muted shrink-0">{row.label}</span>
                  <div
                    className={`grid ${row.cols === 2 ? "grid-cols-2" : "grid-cols-3"} gap-1 flex-1 max-w-[186px]`}
                  >
                    {row.opts.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdate({ [row.key]: opt.id } as Partial<AppSettings>)}
                        className={`${btn(row.current === opt.id)} py-1 px-1 rounded-md text-[10.5px] cursor-pointer`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        </div>

        {/* 5. Typography & Opacity Sliders */}
        <div className="ap-divide space-y-2.5 pt-2 border-t">
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] ap-muted">
              <span>字号</span>
              <span className="tabular-nums">{settings.fontSize}px</span>
            </div>
            <input
              type="range"
              min={12}
              max={20}
              step={1}
              value={settings.fontSize}
              onChange={(e) => onUpdate({ fontSize: Number(e.target.value) })}
              className="slim-range w-full"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] ap-muted">
              <span>行距</span>
              <span className="tabular-nums">{settings.lineHeight.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={1.35}
              max={2.1}
              step={0.05}
              value={settings.lineHeight}
              onChange={(e) => onUpdate({ lineHeight: Number(e.target.value) })}
              className="slim-range w-full"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] ap-muted">
              <span>背景不透明度</span>
              <span className="tabular-nums">{settings.bgOpacity}%</span>
            </div>
            <input
              type="range"
              min={55}
              max={100}
              step={1}
              value={settings.bgOpacity}
              onChange={(e) => onUpdate({ bgOpacity: Number(e.target.value) })}
              className="slim-range w-full"
            />
          </label>
        </div>

        {/* 6. Behavior & Data Directory */}
        <div className="ap-divide space-y-2 pt-2 border-t">
          <span className="text-[11px] ap-muted font-medium block">层级导轨</span>
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                { id: "rounded", label: "圆角" },
                { id: "minimal", label: "竖线" },
                { id: "classic", label: "直角" },
                { id: "off", label: "关闭" }
              ] as const
            ).map((opt) => {
              const active = (settings.treeGuideStyle ?? "rounded") === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdate({ treeGuideStyle: opt.id })}
                  className={`${btn(active)} py-1 px-1 rounded-md text-[11px] cursor-pointer`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="text-[11px] ap-muted font-medium pt-1">周视图与窗口</div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onUpdate({ weekMode: "rolling" })}
              className={`${btn(settings.weekMode === "rolling")} py-1.5 px-2 rounded-lg cursor-pointer`}
            >
              今天起 7 天
            </button>
            <button
              type="button"
              onClick={() => onUpdate({ weekMode: "natural" })}
              className={`${btn(settings.weekMode === "natural")} py-1.5 px-2 rounded-lg cursor-pointer`}
            >
              自然周 一~日
            </button>
          </div>

          <label className="flex items-center justify-between pt-1 cursor-pointer">
            <span>空日期单行紧凑</span>
            <input
              type="checkbox"
              checked={settings.compactEmpty}
              onChange={(e) => onUpdate({ compactEmpty: e.target.checked })}
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <span>贴边自动折叠</span>
            <input
              type="checkbox"
              checked={settings.edgeAutoFold}
              onChange={(e) => onUpdate({ edgeAutoFold: e.target.checked })}
            />
          </label>

          <div className="ap-divide pt-2 border-t space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] ap-muted font-medium">日程提醒</span>
              <button
                type="button"
                onClick={onTestNotification}
                className="ap-btn text-[10px] px-2 py-0.5 rounded cursor-pointer"
              >
                测试
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[
                { val: 0, label: "关闭" },
                { val: 10, label: "10分前" },
                { val: 15, label: "15分前" },
                { val: 30, label: "30分前" }
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => onUpdate({ reminderLeadMinutes: opt.val })}
                  className={`${btn(settings.reminderLeadMinutes === opt.val)} py-1 rounded-md text-[11px] cursor-pointer`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <label className="flex items-center justify-between cursor-pointer">
              <span>顶部显示近期日程条</span>
              <input
                type="checkbox"
                checked={settings.showUpcomingBar}
                onChange={(e) => onUpdate({ showUpcomingBar: e.target.checked })}
              />
            </label>
          </div>

          {/* 7. Data Directory & Cloud Sync */}
          <div className="ap-divide pt-2 border-t space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] ap-muted font-medium">数据目录与云同步</span>
              <span className="text-[10px] ap-muted">支持 OneDrive / 坚果云</span>
            </div>
            <div className="text-[10px] ap-muted font-mono-code truncate" title={flowNoteDir}>
              {flowNoteDir}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onOpenFolder}
                className="ap-btn py-1.5 rounded-lg cursor-pointer text-[11px]"
              >
                打开目录
              </button>
              <button
                type="button"
                onClick={handlePickDir}
                className="ap-btn py-1.5 rounded-lg cursor-pointer text-[11px]"
              >
                更改目录…
              </button>
            </div>

            {pendingDir && (
              <div
                className="p-2.5 rounded-lg space-y-2 text-[11px]"
                style={{
                  backgroundColor: tokens.accentSoft,
                  border: `1px solid ${tokens.accent}`
                }}
              >
                <div className="font-medium leading-snug">
                  切换到新目录：
                  <div className="font-mono-code text-[10px] opacity-80 break-all mt-0.5">
                    {pendingDir}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={dirBusy}
                    onClick={() => handleSwitchDir("migrate")}
                    className="ap-btn is-active py-1 px-1.5 rounded-md cursor-pointer text-[10.5px] disabled:opacity-50"
                    title="将当前数据复制到新目录（原目录保留作为备份）"
                  >
                    {dirBusy ? "处理中…" : "迁移数据过去"}
                  </button>
                  <button
                    type="button"
                    disabled={dirBusy}
                    onClick={() => handleSwitchDir("mount")}
                    className="ap-btn py-1 px-1.5 rounded-md cursor-pointer text-[10.5px] disabled:opacity-50"
                    title="直接读取目标目录已有数据（适合第二台电脑挂载云盘）"
                  >
                    直接挂载已有
                  </button>
                </div>
                <button
                  type="button"
                  disabled={dirBusy}
                  onClick={() => setPendingDir(null)}
                  className="w-full text-center text-[10px] ap-muted hover:opacity-100 cursor-pointer"
                >
                  取消
                </button>
              </div>
            )}

            {/* Safety: Snapshots & Soft-Delete Trash */}
            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] ap-muted font-medium">数据安全（每日自动快照）</span>
                <span className="text-[10px] ap-muted tabular-nums">
                  近 {backupCount} 份快照
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={handleBackupNow}
                  className="ap-btn py-1 px-1 rounded-md text-[10.5px] cursor-pointer"
                >
                  立即备份
                </button>
                <button
                  type="button"
                  onClick={() => openBackupsDir()}
                  className="ap-btn py-1 px-1 rounded-md text-[10.5px] cursor-pointer"
                >
                  备份目录
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !trashOpen;
                    setTrashOpen(next);
                    if (next) refreshSafetyCounts();
                  }}
                  className={`${btn(trashOpen)} py-1 px-1 rounded-md text-[10.5px] cursor-pointer tabular-nums`}
                >
                  回收站{trashItems.length > 0 ? ` (${trashItems.length})` : ""}
                </button>
              </div>

              {trashOpen && (
                <div
                  className="p-2 rounded-lg space-y-1.5 text-[11px]"
                  style={{
                    backgroundColor: tokens.cardBg,
                    border: `1px solid ${tokens.border}`
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] ap-muted">已删除课题/长任务（保留 30 天）</span>
                    {trashItems.length > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          await emptyTrash();
                          setTrashItems([]);
                          flashDataToast("回收站已清空 ✓");
                        }}
                        className="text-[10px] text-red-500/80 hover:text-red-500 cursor-pointer"
                      >
                        清空
                      </button>
                    )}
                  </div>
                  {trashItems.length === 0 ? (
                    <div className="text-[10.5px] ap-muted py-1.5 text-center">回收站为空</div>
                  ) : (
                    <div className="max-h-36 overflow-y-auto fine-scroll space-y-1">
                      {trashItems.map((item) => (
                        <div
                          key={item.trashKey}
                          className="p-1.5 rounded-md flex items-center justify-between gap-2"
                          style={{ border: `1px solid ${tokens.border}` }}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-medium truncate text-[11px]">{item.title}</div>
                            <div className="text-[9.5px] ap-muted truncate">
                              {item.deletedAt}
                              {item.preview ? ` · ${item.preview}` : ""}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                const restored = await restoreTrashItem(item.trashKey);
                                setTrashItems((prev) =>
                                  prev.filter((t) => t.trashKey !== item.trashKey)
                                );
                                flashDataToast(`已恢复「${restored.title}」✓`);
                              }}
                              className="ap-btn is-active px-1.5 py-0.5 rounded text-[10px] cursor-pointer"
                            >
                              恢复
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await purgeTrashItem(item.trashKey);
                                setTrashItems((prev) =>
                                  prev.filter((t) => t.trashKey !== item.trashKey)
                                );
                              }}
                              className="ap-btn px-1.5 py-0.5 rounded text-[10px] ap-muted cursor-pointer"
                              title="彻底删除"
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {dataToast && (
              <div
                className="px-2 py-1 rounded-md text-[10.5px] font-medium"
                style={{
                  backgroundColor: tokens.accentSoft,
                  color: tokens.accent
                }}
              >
                {dataToast}
              </div>
            )}

            {/* Demo Workspace Controls */}
            <div className="pt-1 flex items-center justify-between gap-2">
              <span className="text-[10.5px] ap-muted">示范工作区</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => triggerDemo("load")}
                  className="ap-btn px-2 py-0.5 rounded-md text-[10px] cursor-pointer"
                >
                  加载示例
                </button>
                <button
                  type="button"
                  onClick={() => triggerDemo("clear")}
                  className="ap-btn px-2 py-0.5 rounded-md text-[10px] cursor-pointer"
                >
                  清理示例
                </button>
              </div>
            </div>

            {/* Collapsible: Connect AI Assistant (MCP) */}
            <div className="ap-divide pt-2 border-t space-y-1.5">
              <button
                type="button"
                onClick={() => setAiBoxOpen((v) => !v)}
                className="w-full flex items-center justify-between text-[11px] font-medium cursor-pointer py-0.5"
              >
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-[10px] ap-muted">{aiBoxOpen ? "▾" : "▸"}</span>
                  <span>接入 AI 助手</span>
                </span>
                <span className="text-[10px] ap-muted">MCP 本地联动</span>
              </button>
              {aiBoxOpen && (
                <div
                  className="p-2.5 rounded-lg space-y-2 text-[10.5px]"
                  style={{
                    backgroundColor: tokens.cardBg,
                    border: `1px solid ${tokens.border}`
                  }}
                >
                  <div className="ap-muted leading-relaxed">
                    通过内置本地 MCP 接口，让 Claude / Cursor / Codex 直接读取你的进度、总结周报或写入待办，所有数据仅留在本地。
                  </div>
                  <div className="text-[10px] ap-muted font-mono-code truncate" title={flowNoteDir}>
                    目录：{flowNoteDir}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      onClick={() => copyAiConfig("codex")}
                      className="ap-btn py-1 px-1 rounded-md text-[10px] cursor-pointer"
                    >
                      复制 Codex
                    </button>
                    <button
                      type="button"
                      onClick={() => copyAiConfig("claude")}
                      className="ap-btn py-1 px-1 rounded-md text-[10px] cursor-pointer"
                    >
                      复制 Claude
                    </button>
                    <button
                      type="button"
                      onClick={() => copyAiConfig("cursor")}
                      className="ap-btn py-1 px-1 rounded-md text-[10px] cursor-pointer"
                    >
                      复制 Cursor
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Version & In-Place Auto-Update */}
            <div className="ap-divide pt-2 border-t space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] ap-muted tabular-nums">
                  Timeflow v{appVersion}
                </span>
                <button
                  type="button"
                  disabled={checkingUpdate || installingUpdate}
                  onClick={handleCheckUpdate}
                  className="ap-btn px-2 py-0.5 rounded-md text-[10.5px] cursor-pointer disabled:opacity-50"
                >
                  {checkingUpdate ? "检查中…" : "检查更新"}
                </button>
              </div>
              {updateProgressMsg && (
                <div
                  className="px-2 py-1 rounded-md text-[10.5px] font-medium"
                  style={{ backgroundColor: tokens.accentSoft, color: tokens.accent }}
                >
                  {updateProgressMsg}
                </div>
              )}
              {updateErr && (
                <div className="text-[10px] text-amber-600 leading-snug">{updateErr}</div>
              )}
              {updateInfo?.hasUpdate && (
                <div
                  className="p-2 rounded-lg space-y-1.5 text-[10.5px]"
                  style={{
                    backgroundColor: tokens.accentSoft,
                    border: `1px solid ${tokens.accent}`
                  }}
                >
                  <div className="font-semibold" style={{ color: tokens.accent }}>
                    发现新版本 v{updateInfo.latestVersion}
                  </div>
                  {updateInfo.notes && (
                    <div className="text-[10px] ap-muted line-clamp-3 whitespace-pre-wrap">
                      {updateInfo.notes.slice(0, 180)}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {isTauriRuntime() && (
                      <button
                        type="button"
                        disabled={installingUpdate}
                        onClick={handleInstallUpdateNow}
                        className="px-2.5 py-1 rounded text-[10.5px] font-semibold cursor-pointer text-white disabled:opacity-50"
                        style={{ backgroundColor: tokens.accent }}
                      >
                        {installingUpdate ? "更新中…" : "下载并覆盖更新"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openExternalUrl(updateInfo.releaseUrl)}
                      className="ap-btn px-2 py-1 rounded text-[10px] cursor-pointer"
                    >
                      发布页 ↗
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
