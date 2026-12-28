import React, { useEffect, useRef, useState } from "react";
import type { AiApiConfig, AppSettings, FontProfile, ThemeCategory } from "../types";
import type { TextSelectionState } from "../inlineFormat";
import {
  CURATED_THEMES,
  DEFAULT_NOTE_FONT_SIZE,
  DEFAULT_NOTE_FONT_SIZE_WIDE,
  DEFAULT_UI_FONT_SCALE,
  DEFAULT_UI_FONT_SCALE_WIDE,
  MAX_NOTE_FONT_SIZE,
  MAX_UI_FONT_SCALE,
  MIN_NOTE_FONT_SIZE,
  MIN_UI_FONT_SCALE,
  normalizeFrostedGlassPercent,
  THEME_CATEGORIES,
  THEME_PRESETS,
  buildEffectiveFontFamily,
  LATIN_FONT_OPTIONS,
  resolveLatinFontId,
  getCuratedThemeTokens,
  resolveCuratedTheme
} from "../themes";
import { isLightColor } from "../utils";
import {
  SIDEBAR_WIDTH_MAX_PX,
  SIDEBAR_WIDTH_MIN_PX,
  SIDEBAR_WIDTH_PRESET_PX,
  matchSidebarWidthPreset,
  resolveSidebarWidthPx
} from "../sidebarWidthUtils";
import {
  formatNotesTimestamp,
  normalizeNotesTimestampConfig
} from "../timestampUtils";
import {
  AI_PROVIDER_PRESETS,
  type TrashItem,
  type UpdateCheckResult,
  callAiChatCompletion,
  checkGithubUpdate,
  createBackupNow,
  restoreLatestCompleteBackup,
  downloadAndInstallUpdate,
  emitAppearanceBusy,
  emitDemoWorkspaceAction,
  emptyTrash,
  getAppVersion,
  isAiApiReady,
  isLocalAiEndpoint,
  isTauriRuntime,
  listBackups,
  listTrashItems,
  listenDataDirChanged,
  listenProjectDeleted,
  listenUpdateProgress,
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
import {
  addCustomAiProfile,
  deleteCustomAiProfile,
  isBuiltInProviderConfigured,
  normalizeAiSettings,
  patchActiveAiConfig,
  selectCustomAiProfile,
  switchAiProvider
} from "../aiApiUtils";

interface AppearancePopoverProps {
  settings: AppSettings;
  allFonts: FontProfile[];
  flowNoteDir: string;
  standalone?: boolean;
  selectionState?: TextSelectionState;
  focusTabSignal?: { tab: "header" | "bg" | "text" | "ai"; seq: number } | null;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onApplySelectionColor?: (hex: string | null) => void;
  onClearSelection?: () => void;
  onOpenFolder: () => void;
  onTestNotification: () => void;
  onDemoAction?: (action: "load" | "clear") => void;
  onClose: () => void;
}

type FoldSection =
  | "theme"
  | "font"
  | "typo"
  | "stamp"
  | "memo"
  | "notesTimestamp"
  | "navDetail"
  | "reminder"
  | "ai"
  | "guide";

export const AppearancePopover: React.FC<AppearancePopoverProps> = ({
  settings,
  allFonts,
  flowNoteDir,
  standalone = false,
  focusTabSignal,
  onUpdate,
  onOpenFolder,
  onTestNotification,
  onDemoAction,
  onClose
}) => {
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [appVersion, setAppVersion] = useState<string>("2.11.2");
  const [pendingDir, setPendingDir] = useState<string | null>(null);
  const [dirBusy, setDirBusy] = useState(false);
  const [dataToast, setDataToast] = useState<string | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [backupCount, setBackupCount] = useState<number>(0);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgressMsg, setUpdateProgressMsg] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateErr, setUpdateErr] = useState<string | null>(null);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [openThemeFolder, setOpenThemeFolder] = useState<ThemeCategory | null>(null);
  const folderCloseTimerRef = useRef<number | null>(null);
  const [openFold, setOpenFold] = useState<Record<FoldSection, boolean>>({
    theme: false,
    font: false,
    typo: false,
    stamp: false,
    memo: false,
    notesTimestamp: false,
    navDetail: false,
    reminder: false,
    ai: false,
    guide: false
  });

  const cancelFolderClose = () => {
    if (folderCloseTimerRef.current !== null) {
      window.clearTimeout(folderCloseTimerRef.current);
      folderCloseTimerRef.current = null;
    }
  };

  const scheduleFolderClose = () => {
    cancelFolderClose();
    folderCloseTimerRef.current = window.setTimeout(() => {
      setOpenThemeFolder(null);
      folderCloseTimerRef.current = null;
    }, 150);
  };

  useEffect(() => {
    return () => cancelFolderClose();
  }, []);

  const isBusyModal = installingUpdate || dirBusy || Boolean(pendingDir);

  useEffect(() => {
    void emitAppearanceBusy(isBusyModal);
    return () => {
      void emitAppearanceBusy(false);
    };
  }, [isBusyModal]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isBusyModal && settings.settingsCloseOnOutsideClick !== false) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isBusyModal, settings.settingsCloseOnOutsideClick, onClose]);

  useEffect(() => {
    if (!focusTabSignal) return;
    if (focusTabSignal.tab === "ai") {
      setOpenFold((prev) => ({ ...prev, ai: true }));
      window.setTimeout(() => {
        document
          .getElementById("ap-ai-section")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    } else if (focusTabSignal.tab === "header" || focusTabSignal.tab === "bg" || focusTabSignal.tab === "text") {
      setOpenThemeFolder(resolveCuratedTheme(settings.uiTheme).category);
    }
  }, [focusTabSignal, settings.uiTheme]);

  const toggleFold = (key: FoldSection) => {
    setOpenFold((prev) => ({ ...prev, [key]: !prev[key] }));
  };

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
    let disposed = false;
    const cleanups: Array<() => void> = [];
    listenUpdateProgress((payload) => {
      setUpdateProgressMsg(payload.message);
    }).then((fn) => {
      if (!fn) return;
      if (disposed) fn();
      else cleanups.push(fn);
    });
    listenProjectDeleted(() => {
      refreshSafetyCounts();
    }).then((fn) => {
      if (!fn) return;
      if (disposed) fn();
      else cleanups.push(fn);
    });
    listenDataDirChanged(() => {
      refreshSafetyCounts();
    }).then((fn) => {
      if (!fn) return;
      if (disposed) fn();
      else cleanups.push(fn);
    });
    return () => {
      disposed = true;
      cleanups.forEach((fn) => fn());
    };
  }, []);

  const bgIsLight = isLightColor(settings.bgColor);
  const currentMode: "light" | "dark" = settings.uiMode ?? (bgIsLight ? "light" : "dark");
  const currentTheme = resolveCuratedTheme(settings.uiTheme);
  const frostPct = normalizeFrostedGlassPercent(settings.frostedGlass);
  const currentFrost = frostPct;
  const tokens = getCuratedThemeTokens(
    currentTheme.id,
    bgIsLight,
    settings.bgOpacity,
    currentFrost
  );
  const currentFont =
    allFonts.find((f) => f.id === settings.fontId) ||
    allFonts.find((f) => f.id === "std-kai") ||
    allFonts[0];
  const currentStampStyle =
    DONE_STAMP_STYLES.find((s) => s.id === settings.doneStampStyle)?.label || "方印";
  const currentStampColor =
    DONE_STAMP_COLORS.find((c) => c.id === settings.doneStampColor)?.label.slice(0, 2) || "翠玉";

  const normAi = normalizeAiSettings(settings);
  const aiCfg: AiApiConfig = normAi.aiApi;
  const activeCustomProfile =
    aiCfg.provider === "custom"
      ? normAi.aiCustomProfiles.find((p) => p.id === normAi.aiActiveCustomProfileId) ||
        normAi.aiCustomProfiles[0] ||
        null
      : null;
  const activeAiPreset =
    AI_PROVIDER_PRESETS.find((p) => p.id === aiCfg.provider) || AI_PROVIDER_PRESETS[0];

  const patchAiCfg = (patch: Partial<{ baseUrl: string; apiKey: string; model: string; customName: string }>) => {
    onUpdate(patchActiveAiConfig(settings, patch));
  };

  const applyCuratedTheme = (themeId: string, mode: "light" | "dark") => {
    const preset = THEME_PRESETS.find((p) => p.num === themeId && p.mode === mode);
    if (!preset) return;
    onUpdate({
      uiTheme: preset.num,
      uiMode: preset.mode,
      headerColor: preset.headerColor,
      bgColor: preset.bgColor,
      textColor: null,
      bgImage: null
    });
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
    const cleanDir = flowNoteDir.replace(/[\\/]+$/, "");
    const sep = cleanDir.includes("\\") ? "\\" : "/";
    const stableMcpPath = `${cleanDir}${sep}mcp${sep}flownote-mcp.mjs`;
    const escapedDir = cleanDir.split("\\").join("\\\\");
    const escapedMcp = stableMcpPath.split("\\").join("\\\\");
    const snippet =
      client === "codex"
        ? `[mcp_servers.flownote]\ncommand = "node"\nargs = ["${escapedMcp}"]\n\n[mcp_servers.flownote.env]\nFLOWNOTE_DIR = "${escapedDir}"`
        : JSON.stringify(
            {
              mcpServers: {
                flownote: {
                  command: "node",
                  args: [stableMcpPath],
                  env: { FLOWNOTE_DIR: cleanDir }
                }
              }
            },
            null,
            2
          );
    try {
      await navigator.clipboard.writeText(snippet);
      flashDataToast(
        client === "codex"
          ? "已复制 Codex MCP 固定路径配置 ✓"
          : client === "claude"
            ? "已复制 Claude MCP 固定路径配置 ✓"
            : "已复制 Cursor MCP 固定路径配置 ✓"
      );
    } catch {
      flashDataToast("复制失败，请手动复制");
    }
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

  const renderSwatch = (shell: string, canvas: string, border: string, accent: string) => (
    <span
      className="w-[20px] h-[16px] rounded-[6px] p-[2px] inline-flex items-center justify-center shrink-0 overflow-hidden"
      style={{
        background: shell,
        border: `1px solid ${border}`
      }}
    >
      <span
        className="w-full h-full rounded-[3.5px] inline-flex items-center justify-center"
        style={{ background: canvas }}
      >
        <span
          className="w-[6px] h-[6px] rounded-full"
          style={{ backgroundColor: accent }}
        />
      </span>
    </span>
  );

  const renderFolderIcon2x2 = (catId: ThemeCategory) => {
    const sampleThemes = CURATED_THEMES.filter((t) => t.category === catId).slice(0, 4);
    return (
      <span
        className="w-[24px] h-[24px] rounded-[7.5px] p-[2.5px] grid grid-cols-2 grid-rows-2 gap-[2px] shrink-0"
        style={{
          backgroundColor: tokens.cardBg,
          border: `1px solid ${tokens.border}`
        }}
      >
        {sampleThemes.map((t) => {
          const p = currentMode === "light" ? t.light : t.dark;
          return (
            <span
              key={t.id}
              className="rounded-[3px] flex items-center justify-center overflow-hidden"
              style={{
                background: p.shell,
                border: `0.5px solid ${p.border}`
              }}
            >
              <span
                className="w-[4.5px] h-[4.5px] rounded-full"
                style={{ backgroundColor: p.accent }}
              />
            </span>
          );
        })}
      </span>
    );
  };

  const renderSwitch = (checked: boolean, onToggle: () => void) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="ap-switch"
      style={{ backgroundColor: checked ? tokens.accent : tokens.border }}
    >
      <span
        className="ap-switch-dot"
        style={{ left: checked ? "15px" : "2px" }}
      />
    </button>
  );

  const containerClass = standalone
    ? "ap-panel relative w-full h-full flex flex-col rounded-[18px] overflow-hidden text-xs font-ui select-none"
    : "ap-panel absolute top-11 right-2.5 w-[21rem] max-w-[calc(100vw-20px)] max-h-[calc(100%-56px)] flex flex-col z-30 rounded-2xl overflow-hidden text-xs font-ui";

  const panelStyle: React.CSSProperties = {
    background: tokens.popoverBg,
    border: `1px solid ${tokens.border}`,
    color: tokens.text,
    boxShadow:
      tokens.mode === "light"
        ? `0 14px 36px rgba(20, 20, 30, 0.14), 0 2px 6px rgba(20, 20, 30, 0.06), ${tokens.glassRimShadow}`
        : `0 18px 44px rgba(0, 0, 0, 0.52), 0 2px 8px rgba(0, 0, 0, 0.32), ${tokens.glassRimShadow}`,
    backdropFilter: tokens.backdropBlurCss,
    WebkitBackdropFilter: tokens.backdropBlurCss,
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
  const activePal = currentMode === "light" ? currentTheme.light : currentTheme.dark;

  return (
    <div
      data-appearance-popover="true"
      onClick={(e) => e.stopPropagation()}
      className={containerClass}
      style={panelStyle}
    >
      {tokens.frostGrainOpacity > 0 && (
        <div
          className="frost-grain absolute inset-0 z-0"
          style={{ opacity: tokens.frostGrainOpacity }}
        />
      )}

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
        className="relative z-10 ap-divide flex items-center justify-between px-4 py-2.5 border-b shrink-0 cursor-move select-none"
      >
        <span data-tauri-drag-region={standalone ? true : undefined} className="font-semibold text-[0.8125rem] tracking-tight leading-tight">
          设置
        </span>
        <button type="button" onClick={onClose} className="icon-btn w-6 h-6 ap-muted shrink-0">
          <CloseIcon size={13} />
        </button>
      </div>

      {/* Grouped Card Settings Body */}
      <div className="relative z-10 flex-1 overflow-y-auto fine-scroll p-3.5 space-y-3.5">
        <DoneStampFilterDefs />

        {/* Group 1: 外观与排版 */}
        <div className="space-y-1.5">
          <div className="px-1 text-[0.65625rem] font-medium ap-muted">外观与排版</div>
          <div className="ap-group ap-group-open">
            {/* Light / Dark Mode */}
            <div className="ap-row">
              <span>配色模式</span>
              <div
                className="inline-flex rounded-lg p-0.5 text-[0.65625rem]"
                style={{ backgroundColor: tokens.popoverBg, border: `1px solid ${tokens.border}` }}
              >
                {(
                  [
                    { id: "light", label: "浅色" },
                    { id: "dark", label: "深色" }
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => applyCuratedTheme(currentTheme.id, m.id)}
                    className="px-2.5 py-0.5 rounded-md cursor-pointer transition-colors"
                    style={
                      currentMode === m.id
                        ? { backgroundColor: tokens.accentSoft, color: tokens.accent, fontWeight: 600 }
                        : { color: tokens.muted }
                    }
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Phone-App Folder Style Hover Theme Picker (流光 / 臻彩 / 素雅) */}
            <div
              className="ap-row-border relative px-3 py-2.5"
              onMouseEnter={cancelFolderClose}
              onMouseLeave={scheduleFolderClose}
            >
              <div className="flex items-center justify-between mb-2">
                <span>主题</span>
                <span className="inline-flex items-center gap-1.5">
                  {renderSwatch(activePal.shell, activePal.canvas, activePal.border, activePal.accent)}
                  <span className="text-[0.71875rem] font-medium">{currentTheme.name}</span>
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {THEME_CATEGORIES.map((cat) => {
                  const hasActive = currentTheme.category === cat.id;
                  const isOpen = openThemeFolder === cat.id;
                  const highlight = isOpen || hasActive;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onMouseEnter={() => {
                        cancelFolderClose();
                        setOpenThemeFolder(cat.id);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        cancelFolderClose();
                        setOpenThemeFolder((prev) => (prev === cat.id ? null : cat.id));
                      }}
                      className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl cursor-pointer transition-all text-left"
                      style={{
                        backgroundColor: highlight ? tokens.accentSoft : tokens.popoverBg,
                        border: `1px solid ${highlight ? tokens.accent : tokens.border}`,
                        color: highlight ? tokens.accent : tokens.text,
                        fontWeight: highlight ? 600 : 500
                      }}
                    >
                      {renderFolderIcon2x2(cat.id)}
                      <span className="text-[0.71875rem] leading-none">{cat.name}</span>
                    </button>
                  );
                })}
              </div>

              {openThemeFolder && (
                <div
                  className="absolute left-2 right-2 top-full -mt-0.5 pt-1.5 z-50"
                  onMouseEnter={cancelFolderClose}
                  onMouseLeave={scheduleFolderClose}
                >
                  <div
                    className="tf-folder-pop rounded-2xl p-2 shadow-2xl"
                    style={{
                      backgroundColor:
                        currentMode === "light"
                          ? "rgba(255, 255, 255, 0.94)"
                          : "rgba(22, 26, 36, 0.95)",
                      border: `1px solid ${tokens.border}`,
                      backdropFilter: "blur(26px) saturate(180%)",
                      WebkitBackdropFilter: "blur(26px) saturate(180%)",
                      boxShadow:
                        currentMode === "light"
                          ? "0 18px 40px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.08)"
                          : "0 22px 48px rgba(0, 0, 0, 0.62), 0 2px 8px rgba(0, 0, 0, 0.36)"
                    }}
                  >
                    <div className="grid grid-cols-3 gap-1.5">
                      {CURATED_THEMES.filter((t) => t.category === openThemeFolder).map((t) => {
                        const pal = currentMode === "light" ? t.light : t.dark;
                        const active = currentTheme.id === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              applyCuratedTheme(t.id, currentMode);
                              setOpenThemeFolder(null);
                            }}
                            className="flex items-center gap-1.5 py-1.5 px-2 rounded-xl cursor-pointer transition-all text-left hover:scale-[1.02]"
                            style={{
                              backgroundColor: active ? pal.soft : tokens.cardBg,
                              border: `1px solid ${active ? pal.accent : tokens.border}`,
                              color: active ? pal.accent : tokens.text,
                              fontWeight: active ? 600 : 400
                            }}
                          >
                            {renderSwatch(pal.shell, pal.canvas, pal.border, pal.accent)}
                            <span className="text-[0.71875rem] leading-none truncate">{t.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Global Opacity Slider & Adjustable Frosted Glass Level */}
            <div className="ap-row-border px-3 py-2.5 space-y-2.5">
              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[0.71875rem]">
                  <span>全局透明度</span>
                  <span className="tabular-nums font-semibold text-[0.6875rem]" style={{ color: tokens.accent }}>
                    {settings.bgOpacity}%
                  </span>
                </div>
                <input
                  type="range"
                  min={45}
                  max={100}
                  step={1}
                  value={settings.bgOpacity}
                  onChange={(e) => onUpdate({ bgOpacity: Number(e.target.value) })}
                  className="slim-range w-full"
                />
              </label>

              <label className="block space-y-1 pt-0.5">
                <div className="flex items-center justify-between text-[0.71875rem]">
                  <span>磨砂玻璃</span>
                  <span className="tabular-nums font-semibold text-[0.6875rem]" style={{ color: frostPct === 0 ? tokens.muted : tokens.accent }}>
                    {frostPct === 0 ? "关闭" : `${frostPct}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={frostPct}
                  onChange={(e) => onUpdate({ frostedGlass: Number(e.target.value) })}
                  onDoubleClick={() => onUpdate({ frostedGlass: 60 })}
                  title="无极调节磨砂强度（双击复位 60%）"
                  className="slim-range w-full"
                />
                <div className="flex justify-between text-[0.59375rem] leading-none" style={{ color: tokens.muted }}>
                  <span>清透</span>
                  <span>浓雾</span>
                </div>
              </label>
            </div>

            {/* Collapsible Font Selector (3 Curated Fonts + Custom Fonts) */}
            <div className="ap-row-border">
              <button
                type="button"
                onClick={() => toggleFold("font")}
                className="ap-row ap-row-btn"
              >
                <span>全局字体</span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="text-[0.71875rem] font-medium truncate max-w-[120px]"
                    style={{
                      fontFamily: currentFont
                        ? buildEffectiveFontFamily(currentFont, settings.latinTimesNewRoman, settings.latinFontId)
                        : undefined
                    }}
                  >
                    {currentFont?.label || "系统默认"}
                  </span>
                  <span className="text-[0.625rem] ap-muted">{openFold.font ? "▾" : "▸"}</span>
                </span>
              </button>
              {openFold.font && (
                <div
                  className="px-2.5 pb-2.5 pt-2 border-t ap-divide space-y-2"
                  style={{ backgroundColor: tokens.popoverBg }}
                >
                  <div className="grid grid-cols-3 gap-1.5">
                    {allFonts.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => onUpdate({ fontId: f.id })}
                        className={`${btn(settings.fontId === f.id)} text-center px-2 py-2 rounded-lg cursor-pointer`}
                      >
                        <div
                          className="text-[0.8125rem] leading-snug truncate"
                          style={{ fontFamily: buildEffectiveFontFamily(f, settings.latinTimesNewRoman, settings.latinFontId) }}
                        >
                          {f.label}
                        </div>
                      </button>
                    ))}
                  </div>
                  <label className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
                    <span className="flex flex-col min-w-0">
                      <span className="text-[0.6875rem]">英文与数字字体（全局）</span>
                      <span className="text-[0.59375rem] ap-muted">FlowNote · 2026.12.28 · 字体预览</span>
                    </span>
                    <select aria-label="英文与数字字体"
                      className="min-w-0 max-w-full px-1.5 py-1 border rounded-md bg-transparent"
                      value={resolveLatinFontId(settings.latinTimesNewRoman, settings.latinFontId)}
                      onChange={(e) => {
                        const selected = LATIN_FONT_OPTIONS.find((f) => f.id === e.target.value);
                        if (selected) onUpdate({ latinFontId: selected.id, latinTimesNewRoman: selected.id === "times" });
                      }}>
                      {LATIN_FONT_OPTIONS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                    </select>
                  </label>
                </div>
              )}
            </div>

            {/* Collapsible Sliders: Dual-Endpoint UI Scale & Note FontSize + LineHeight */}
            <div className="ap-row-border">
              {(() => {
                const uiCompact = settings.uiFontScale ?? DEFAULT_UI_FONT_SCALE;
                const uiWide = settings.uiFontScaleWide ?? DEFAULT_UI_FONT_SCALE_WIDE;
                const uiAuto = settings.uiFontAutoScale !== false;
                const noteCompact = settings.fontSize ?? DEFAULT_NOTE_FONT_SIZE;
                const noteWide =
                  settings.fontSizeWide ??
                  Math.min(MAX_NOTE_FONT_SIZE, Math.max(noteCompact, DEFAULT_NOTE_FONT_SIZE_WIDE));
                const noteAuto = settings.noteFontAutoScale !== false;
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => toggleFold("typo")}
                      className="ap-row ap-row-btn"
                    >
                      <span>字号 · 行距</span>
                      <span className="inline-flex items-center gap-1.5 text-[0.6875rem] ap-muted tabular-nums">
                        <span>
                          {uiAuto ? `界面 ${uiCompact}→${uiWide}%` : `界面 ${uiCompact}%`} ·{" "}
                          {noteAuto ? `笔记 ${noteCompact}→${noteWide}` : `笔记 ${noteCompact}px`}
                        </span>
                        <span className="text-[0.625rem]">{openFold.typo ? "▾" : "▸"}</span>
                      </span>
                    </button>
                    {openFold.typo && (
                      <div
                        className="px-3 pb-3 pt-2 border-t ap-divide space-y-3"
                        style={{ backgroundColor: tokens.popoverBg }}
                      >
                        {/* 1. UI Chrome Font Scale (Independent Compact / Wide Endpoints) */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-col">
                              <span className="text-[0.71875rem] font-medium">界面字号</span>
                              <span className="text-[0.59375rem] ap-muted">
                                {uiAuto ? "小窗与全屏双端独立，拖拽窗口平滑过渡" : "全局固定比例，不随窗口变化"}
                              </span>
                            </div>
                            <div className="inline-flex items-center gap-1.5 shrink-0">
                              <span className="text-[0.59375rem] ap-muted">双端自适应</span>
                              {renderSwitch(uiAuto, () => onUpdate({ uiFontAutoScale: !uiAuto }))}
                            </div>
                          </div>

                          <label className="block space-y-1">
                            <div className="flex justify-between items-center text-[0.65625rem] ap-muted">
                              <span>{uiAuto ? "小窗界面 (≤600px)" : "全局界面字号"}</span>
                              <span style={{ color: tokens.accent }} className="font-semibold tabular-nums">
                                {uiCompact}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={MIN_UI_FONT_SCALE}
                              max={MAX_UI_FONT_SCALE}
                              step={1}
                              value={uiCompact}
                              onChange={(e) => onUpdate({ uiFontScale: Number(e.target.value) })}
                              onDoubleClick={() => onUpdate({ uiFontScale: DEFAULT_UI_FONT_SCALE })}
                              title="双击复位 100%"
                              className="slim-range w-full"
                            />
                          </label>

                          {uiAuto && (
                            <label className="block space-y-1">
                              <div className="flex justify-between items-center text-[0.65625rem] ap-muted">
                                <span>全屏 / 大窗界面 (≥1280px)</span>
                                <span style={{ color: tokens.accent }} className="font-semibold tabular-nums">
                                  {uiWide}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={MIN_UI_FONT_SCALE}
                                max={MAX_UI_FONT_SCALE}
                                step={1}
                                value={uiWide}
                                onChange={(e) => onUpdate({ uiFontScaleWide: Number(e.target.value) })}
                                onDoubleClick={() => onUpdate({ uiFontScaleWide: DEFAULT_UI_FONT_SCALE_WIDE })}
                                title="双击复位 110%"
                                className="slim-range w-full"
                              />
                            </label>
                          )}
                        </div>

                        {/* 2. Note Body Font Size (Independent Compact / Wide Endpoints) + LineHeight */}
                        <div className="border-t ap-divide pt-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-col">
                              <span className="text-[0.71875rem] font-medium">笔记字号</span>
                              <span className="text-[0.59375rem] ap-muted">
                                {noteAuto ? "小窗紧凑防频换行，全屏舒展更护眼" : "正文与大纲字号固定不变"}
                              </span>
                            </div>
                            <div className="inline-flex items-center gap-1.5 shrink-0">
                              <span className="text-[0.59375rem] ap-muted">双端自适应</span>
                              {renderSwitch(noteAuto, () => onUpdate({ noteFontAutoScale: !noteAuto }))}
                            </div>
                          </div>

                          <label className="block space-y-1">
                            <div className="flex justify-between text-[0.65625rem] ap-muted">
                              <span>{noteAuto ? "小窗笔记 (≤600px)" : "全局笔记字号"}</span>
                              <span className="tabular-nums font-medium">{noteCompact}px</span>
                            </div>
                            <input
                              type="range"
                              min={MIN_NOTE_FONT_SIZE}
                              max={MAX_NOTE_FONT_SIZE}
                              step={1}
                              value={noteCompact}
                              onChange={(e) => onUpdate({ fontSize: Number(e.target.value) })}
                              onDoubleClick={() => onUpdate({ fontSize: DEFAULT_NOTE_FONT_SIZE })}
                              title="双击复位 15px"
                              className="slim-range w-full"
                            />
                          </label>

                          {noteAuto && (
                            <label className="block space-y-1">
                              <div className="flex justify-between text-[0.65625rem] ap-muted">
                                <span>全屏 / 大窗笔记 (≥1280px)</span>
                                <span className="tabular-nums font-medium">{noteWide}px</span>
                              </div>
                              <input
                                type="range"
                                min={MIN_NOTE_FONT_SIZE}
                                max={MAX_NOTE_FONT_SIZE}
                                step={1}
                                value={noteWide}
                                onChange={(e) => onUpdate({ fontSizeWide: Number(e.target.value) })}
                                onDoubleClick={() => onUpdate({ fontSizeWide: DEFAULT_NOTE_FONT_SIZE_WIDE })}
                                title="双击复位 18px"
                                className="slim-range w-full"
                              />
                            </label>
                          )}

                          <label className="block space-y-1 pt-1">
                            <div className="flex justify-between text-[0.65625rem] ap-muted">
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
                              onDoubleClick={() => onUpdate({ lineHeight: 1.65 })}
                              title="双击复位 1.65"
                              className="slim-range w-full"
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Collapsible Completion Stamp */}
            <div className="ap-row-border">
              <button
                type="button"
                onClick={() => toggleFold("stamp")}
                className="ap-row ap-row-btn"
              >
                <span>完成印章</span>
                <span className="inline-flex items-center gap-1.5 text-[0.6875rem] ap-muted">
                  <span>
                    {currentStampStyle} · {currentStampColor}
                  </span>
                  <span className="text-[0.625rem]">{openFold.stamp ? "▾" : "▸"}</span>
                </span>
              </button>
              {openFold.stamp && (
                <div
                  className="px-2.5 pb-2.5 pt-2 border-t ap-divide space-y-2"
                  style={{ backgroundColor: tokens.popoverBg }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[0.65625rem] ap-muted">印泥色</span>
                    <div className="flex items-center gap-1">
                      {DONE_STAMP_COLORS.map((c) => {
                        const effectiveColor =
                          settings.doneStampColor === "cinnabar" ? "cinnabar" : "jade";
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => onUpdate({ doneStampColor: c.id })}
                            className={`${btn(effectiveColor === c.id)} flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.625rem] cursor-pointer`}
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: tokens.mode === "light" ? c.light : c.dark }}
                            />
                            <span>{c.label.slice(0, 2)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {DONE_STAMP_STYLES.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => onUpdate({ doneStampStyle: st.id })}
                        className={`${btn(settings.doneStampStyle === st.id)} flex flex-col items-center justify-center gap-1.5 py-2 px-1.5 rounded-lg cursor-pointer overflow-hidden`}
                      >
                        <div className="h-[22px] w-full flex items-center justify-center">
                          <DoneStamp
                            styleType={st.id}
                            colorKey={settings.doneStampColor}
                            bgIsLight={tokens.mode === "light"}
                            layout="subline"
                            animate={false}
                          />
                        </div>
                        <div className="text-[0.625rem] leading-none">{st.label}</div>
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {DONE_TIME_LAYOUTS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdate({ doneTimeLayout: opt.id })}
                        className={`${btn(settings.doneTimeLayout === opt.id)} flex flex-col items-start px-2 py-1.5 rounded-lg cursor-pointer`}
                      >
                        <span className="text-[0.65625rem] font-medium leading-tight">{opt.label}</span>
                        <span className="text-[0.59375rem] ap-muted leading-tight mt-0.5 font-normal">{opt.desc}</span>
                      </button>
                    ))}
                  </div>
                  <div
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg"
                    style={{
                      backgroundColor: tokens.cardBg,
                      border: `1px solid ${tokens.border}`
                    }}
                  >
                    <span className="text-[0.625rem] ap-muted shrink-0">实时效果</span>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <DoneStamp
                        styleType={settings.doneStampStyle}
                        colorKey={settings.doneStampColor}
                        bgIsLight={tokens.mode === "light"}
                        doneAt="2026-11-24 18:37"
                        dayYmd="2026-11-24"
                        layout={settings.doneTimeLayout}
                        animate={false}
                      />
                      {settings.doneTimeLayout === "subline" && (
                        <span className="text-[0.625rem] ap-muted tabular-nums">18:37</span>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible: 待办随记交互设置 */}
            <div className="ap-row-border">
              <button
                type="button"
                onClick={() => toggleFold("memo")}
                className="ap-row ap-row-btn"
              >
                <span>待办随记</span>
                <span className="inline-flex items-center gap-1.5 text-[0.6875rem] ap-muted">
                  <span>
                    {(settings.memoOpenMode || "inline") === "inline" ? "行内折叠" : "悬浮便签"} ·{" "}
                    {(settings.memoContentStyle || "freeform") === "freeform" ? "单块" : "时间戳"}
                  </span>
                  <span className="text-[0.625rem]">{openFold.memo ? "▾" : "▸"}</span>
                </span>
              </button>
              {openFold.memo && (
                <div
                  className="px-3 pb-3 pt-2 border-t ap-divide space-y-2.5 text-[0.6875rem]"
                  style={{ backgroundColor: tokens.popoverBg }}
                >
                  <div className="space-y-1">
                    <div className="text-[0.65625rem] ap-muted">展开形态</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdate({ memoOpenMode: "inline" })}
                        className={`${btn((settings.memoOpenMode || "inline") === "inline")} py-1.5 px-2 rounded-lg text-left cursor-pointer`}
                      >
                        <div className="font-medium text-[0.6875rem]">行内折叠</div>
                        <div className="text-[0.59375rem] opacity-65">待办正下方展开</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdate({ memoOpenMode: "popover" })}
                        className={`${btn((settings.memoOpenMode || "inline") === "popover")} py-1.5 px-2 rounded-lg text-left cursor-pointer`}
                      >
                        <div className="font-medium text-[0.6875rem]">悬浮便签</div>
                        <div className="text-[0.59375rem] opacity-65">行旁浮卡，零位移</div>
                      </button>
                    </div>
                    <label className="flex items-center gap-1.5 pt-1 cursor-pointer select-none text-[0.65625rem] opacity-85">
                      <input
                        type="checkbox"
                        checked={settings.memoWeekForcePopover !== false}
                        onChange={(e) => onUpdate({ memoWeekForcePopover: e.target.checked })}
                        className="accent-current"
                      />
                      <span>周视图栏宽较窄，默认单独使用悬浮便签</span>
                    </label>
                    <div className="pt-1.5 space-y-1">
                      <label className="flex items-center gap-1.5 cursor-pointer select-none text-[0.65625rem] opacity-90">
                        <input
                          type="checkbox"
                          checked={settings.memoPopoverAutoClose !== false}
                          onChange={(e) => onUpdate({ memoPopoverAutoClose: e.target.checked })}
                          className="accent-current"
                        />
                        <span>鼠标离开随记浮窗后自动 Q 弹收起（输入期间暂停计时）</span>
                      </label>
                      {settings.memoPopoverAutoClose !== false && (
                        <div className="flex items-center gap-1.5 pl-4 text-[0.625rem]">
                          <span className="ap-muted">离开延迟：</span>
                          {[
                            { ms: 1500, label: "1.5 秒" },
                            { ms: 2500, label: "2.5 秒" },
                            { ms: 4000, label: "4 秒" }
                          ].map((opt) => (
                            <button
                              key={opt.ms}
                              type="button"
                              onClick={() => onUpdate({ memoPopoverAutoCloseMs: opt.ms })}
                              className={`${btn((settings.memoPopoverAutoCloseMs ?? 2500) === opt.ms)} px-2 py-0.5 rounded-md cursor-pointer`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="pt-2 mt-1 border-t border-current/10 space-y-1.5">
                      <div className="text-[0.65625rem] ap-muted">✦ 灵感池（Inspiration Pool）每日提醒策略</div>
                      <div className="grid grid-cols-2 gap-1.5 text-[0.625rem]">
                        {(
                          [
                            { id: "first_open", label: "每日首次打开提醒" },
                            { id: "fixed_time", label: "每日固定时间提醒" },
                            { id: "both", label: "首次 + 定时双提醒" },
                            { id: "off", label: "关闭每日汇总弹窗" }
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onUpdate({ inspirationReminderMode: opt.id })}
                            className={`${btn((settings.inspirationReminderMode || "first_open") === opt.id)} py-1 px-2 rounded-md cursor-pointer`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      {((settings.inspirationReminderMode || "first_open") === "fixed_time" ||
                        settings.inspirationReminderMode === "both") && (
                        <div className="flex items-center gap-2 text-[0.65625rem] pt-0.5">
                          <span className="ap-muted">每日提醒时刻：</span>
                          <input
                            type="time"
                            value={settings.inspirationReminderTime || "09:30"}
                            onChange={(e) =>
                              onUpdate({ inspirationReminderTime: e.target.value || "09:30" })
                            }
                            className="px-2 py-0.5 rounded-md border border-current/20 bg-transparent text-[0.6875rem] font-mono-code outline-none"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[0.65625rem] ap-muted">收起态展示</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdate({ memoCollapsedStyle: "badge" })}
                        className={`${btn((settings.memoCollapsedStyle || "badge") === "badge")} py-1 px-2 rounded-md text-[0.65625rem] cursor-pointer`}
                      >
                        仅图标（悬停速览）
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdate({ memoCollapsedStyle: "snippet" })}
                        className={`${btn((settings.memoCollapsedStyle || "badge") === "snippet")} py-1 px-2 rounded-md text-[0.65625rem] cursor-pointer`}
                      >
                        图标 + 1行摘要
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[0.65625rem] ap-muted">记录形态</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdate({ memoContentStyle: "freeform" })}
                        className={`${btn((settings.memoContentStyle || "freeform") === "freeform")} py-1 px-2 rounded-md text-[0.65625rem] cursor-pointer`}
                      >
                        单块自由随记
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdate({ memoContentStyle: "timeline" })}
                        className={`${btn((settings.memoContentStyle || "freeform") === "timeline")} py-1 px-2 rounded-md text-[0.65625rem] cursor-pointer`}
                      >
                        时间戳多条随记
                      </button>
                    </div>
                    <div className="text-[0.59375rem] ap-muted leading-relaxed">
                      单块自由随记同样会在底层写入隐藏时间戳（created / updated），方便知识库与外部 AI 精准增量归纳。
                    </div>
                  </div>

                  <div className="space-y-1 pt-1 border-t border-current/10">
                    <div className="text-[0.65625rem] ap-muted">AI 整理随记 / 课题梳理附加要求（选填）</div>
                    <textarea
                      rows={2}
                      value={settings.memoAiCustomPrompt || ""}
                      onChange={(e) => onUpdate({ memoAiCustomPrompt: e.target.value })}
                      placeholder="留空即用通用高质量默认提示词；也可按需补充个人写作风格要求…"
                      className="w-full rounded-lg border border-current/15 bg-transparent px-2 py-1.5 text-[0.65625rem] leading-relaxed outline-none resize-y"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Group 2: 导航与窗口 */}
        <div className="space-y-1.5">
          <div className="px-1 text-[0.65625rem] font-medium ap-muted">导航与窗口</div>
          <div className="ap-group">
            <div className="ap-row">
              <span>导航模式</span>
              <div className="grid grid-cols-3 gap-1 w-[11.25rem] shrink-0">
                {(
                  [
                    { id: "auto", label: "自动" },
                    { id: "sidebar", label: "侧边栏" },
                    { id: "topbar", label: "顶部" }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ navLayoutMode: opt.id })}
                    className={`${btn((settings.navLayoutMode || "auto") === opt.id)} py-1 px-1 rounded-md text-[0.65625rem] cursor-pointer whitespace-nowrap`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Word-like Smooth Caret Toggle */}
            <div className="ap-row ap-row-border" title="开启后在大纲与笔记打字/退格时呈现微软 Word 风格的丝滑滑动光标（中文输入法组字期间自动退让）">
              <span>平滑光标（Word 手感）</span>
              <button
                type="button"
                onClick={() => onUpdate({ smoothCaret: settings.smoothCaret === false })}
                className="w-8 h-[18px] rounded-full p-0.5 transition-colors cursor-pointer flex items-center shrink-0"
                style={{
                  backgroundColor: settings.smoothCaret !== false ? tokens.accent : "rgba(128,128,128,0.28)"
                }}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full bg-white shadow transition-transform"
                  style={{
                    transform: settings.smoothCaret !== false ? "translateX(14px)" : "translateX(0px)"
                  }}
                />
              </button>
            </div>

            {/* Inline Row Copy Button Mode (Full line vs After colon) */}
            <div
              className="ap-row ap-row-border"
              title="控制点击任务行内「复制」按钮时的默认内容：例「02：109838」选择「仅冒号后」将直接复制「109838」（兼容中英文冒号，无冒号自动回退整行）"
            >
              <div className="min-w-0 pr-2">
                <div>行内「复制」内容</div>
                <div className="text-[0.59375rem] ap-muted leading-tight mt-0.5">
                  {(settings.rowCopyMode || "full") === "after-colon"
                    ? "仅复制冒号后内容（如 02：109838 → 109838）"
                    : "复制整行纯文本（如 02：109838）"}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1 w-[9.8rem] shrink-0">
                {(
                  [
                    { id: "full", label: "整行内容" },
                    { id: "after-colon", label: "仅冒号后" }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-row-copy-mode={opt.id}
                    onClick={() => onUpdate({ rowCopyMode: opt.id })}
                    className={`${btn((settings.rowCopyMode || "full") === opt.id)} py-1 px-1.5 rounded-md text-[0.65625rem] cursor-pointer whitespace-nowrap`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Configurable Notes Timestamp Format (Solar YMD/MD + Ganzhi + Lunar Date + Shichen) */}
            {(() => {
              const tsCfg = normalizeNotesTimestampConfig(settings.notesTimestamp);
              const tsPreview = formatNotesTimestamp(new Date(), tsCfg);
              const patchTs = (patch: Partial<typeof tsCfg>) =>
                onUpdate({ notesTimestamp: { ...tsCfg, ...patch } });
              return (
                <div className="ap-row-border">
                  <button
                    type="button"
                    data-notes-ts-toggle="true"
                    onClick={() => toggleFold("notesTimestamp")}
                    className="ap-row ap-row-btn"
                    title="自定义任务笔记 / 每日笔记 / 随记中「时间」按钮与 /time 插入的时间戳格式（支持公历年月日/月日、农历天干地支纪年、农历月日与十二时辰）"
                  >
                    <span className="shrink-0">笔记时间戳格式</span>
                    <span className="inline-flex items-center gap-1.5 text-[0.65625rem] ap-muted min-w-0 ml-2">
                      <span className="truncate max-w-[10.5rem] font-ui tabular-nums">
                        {tsPreview}
                      </span>
                      <span className="text-[0.625rem] shrink-0">
                        {openFold.notesTimestamp ? "▾" : "▸"}
                      </span>
                    </span>
                  </button>
                  {openFold.notesTimestamp && (
                    <div
                      className="px-3 pb-2.5 pt-2 border-t ap-divide space-y-2"
                      style={{ backgroundColor: tokens.popoverBg }}
                    >
                      {/* Live inserted Markdown preview */}
                      <div
                        data-notes-ts-preview="true"
                        className="px-2 py-1.5 rounded-lg text-[0.65625rem] font-ui tabular-nums break-all"
                        style={{
                          backgroundColor: bgIsLight
                            ? "rgba(0,0,0,0.038)"
                            : "rgba(255,255,255,0.055)",
                          borderLeft: `2.5px solid ${tokens.accent}`
                        }}
                      >
                        {tsPreview}
                      </div>

                      {/* 1. Gregorian Solar Format */}
                      <div className="flex items-center justify-between gap-2.5">
                        <span className="text-[0.65625rem] ap-muted shrink-0">公历格式</span>
                        <div className="flex-1 min-w-0 grid grid-cols-[minmax(0,1.45fr)_minmax(0,1.15fr)_minmax(0,0.75fr)] gap-1">
                          {(
                            [
                              { id: "ymd-hm", label: "年月日时间" },
                              { id: "md-hm", label: "月日时间" },
                              { id: "off", label: "关闭" }
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              data-ts-solar={opt.id}
                              onClick={() => patchTs({ solarMode: opt.id })}
                              className={`${btn(tsCfg.solarMode === opt.id)} py-1 px-1 rounded text-[0.625rem] cursor-pointer whitespace-nowrap text-center min-w-0`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 2. Heavenly Stems & Earthly Branches (天干地支纪年法) */}
                      <div className="flex items-center justify-between gap-2.5">
                        <span className="text-[0.65625rem] ap-muted shrink-0">天干地支</span>
                        <div className="flex-1 min-w-0 grid grid-cols-[minmax(0,0.75fr)_minmax(0,1.15fr)_minmax(0,1.45fr)] gap-1">
                          {(
                            [
                              { id: "off", label: "关闭" },
                              { id: "year", label: "干支纪年" },
                              { id: "ymd", label: "干支年月日" }
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              data-ts-ganzhi={opt.id}
                              onClick={() => patchTs({ ganzhiMode: opt.id })}
                              className={`${btn(tsCfg.ganzhiMode === opt.id)} py-1 px-1 rounded text-[0.625rem] cursor-pointer whitespace-nowrap text-center min-w-0`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 3. Lunar Month & Day */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[0.65625rem] ap-muted shrink-0">
                          农历月日（如 冬月十六）
                        </span>
                        <button
                          type="button"
                          data-ts-lunar-date="true"
                          onClick={() => patchTs({ showLunarDate: !tsCfg.showLunarDate })}
                          className="w-8 h-[18px] rounded-full p-0.5 transition-colors cursor-pointer flex items-center shrink-0"
                          style={{
                            backgroundColor: tsCfg.showLunarDate
                              ? tokens.accent
                              : "rgba(128,128,128,0.28)"
                          }}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full bg-white shadow transition-transform"
                            style={{
                              transform: tsCfg.showLunarDate
                                ? "translateX(14px)"
                                : "translateX(0px)"
                            }}
                          />
                        </button>
                      </div>

                      {/* 4. Lunar Time (十二时辰 / 初正刻分 / 干支时辰) */}
                      <div className="flex items-center justify-between gap-2.5">
                        <span className="text-[0.65625rem] ap-muted shrink-0">农历时间</span>
                        <div className="flex-1 min-w-0 grid grid-cols-[minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.2fr)] gap-1">
                          {(
                            [
                              { id: "off", label: "关闭" },
                              { id: "shichen", label: "时辰" },
                              { id: "shichen-ke", label: "刻分" },
                              { id: "ganzhi", label: "干支时" }
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              data-ts-lunar-time={opt.id}
                              onClick={() => patchTs({ lunarTimeMode: opt.id })}
                              className={`${btn(tsCfg.lunarTimeMode === opt.id)} py-1 px-1 rounded text-[0.625rem] cursor-pointer whitespace-nowrap text-center min-w-0`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Collapsible Nav Size & Style Details */}
            <div className="ap-row-border">
              <button
                type="button"
                onClick={() => toggleFold("navDetail")}
                className="ap-row ap-row-btn"
              >
                <span>导航尺寸与样式</span>
                <span className="inline-flex items-center gap-1.5 text-[0.6875rem] ap-muted">
                  <span>
                    {(settings.projectBarSize || "sm").toUpperCase()} ·{" "}
                    {(() => {
                      const px = resolveSidebarWidthPx(settings.sidebarWidth, settings.sidebarWidthPx);
                      const matched = matchSidebarWidthPreset(px);
                      return matched === "compact"
                        ? "窄"
                        : matched === "wide"
                          ? "宽"
                          : matched === "normal"
                            ? "标准"
                            : `${px}px`;
                    })()}
                  </span>
                  <span className="text-[0.625rem]">{openFold.navDetail ? "▾" : "▸"}</span>
                </span>
              </button>
              {openFold.navDetail && (
                <div
                  className="px-3 pb-2.5 pt-2 border-t ap-divide space-y-1.5"
                  style={{ backgroundColor: tokens.popoverBg }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[0.65625rem] ap-muted shrink-0">共用尺寸</span>
                    <div className="grid grid-cols-3 gap-1 w-[11.25rem] shrink-0">
                      {(["sm", "md", "lg"] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => onUpdate({ projectBarSize: sz })}
                          className={`${btn((settings.projectBarSize || "sm") === sz)} py-0.5 rounded text-[0.65625rem] cursor-pointer`}
                        >
                          {sz.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                  {(settings.navLayoutMode || "auto") !== "topbar" && (() => {
                    const currentSidebarPx = resolveSidebarWidthPx(
                      settings.sidebarWidth,
                      settings.sidebarWidthPx
                    );
                    const matchedPreset = matchSidebarWidthPreset(currentSidebarPx);
                    return (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[0.65625rem] ap-muted shrink-0">侧栏宽度</span>
                          <div className="grid grid-cols-3 gap-1 w-[11.25rem] shrink-0">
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
                                onClick={() =>
                                  onUpdate({
                                    sidebarWidth: opt.id,
                                    sidebarWidthPx: SIDEBAR_WIDTH_PRESET_PX[opt.id]
                                  })
                                }
                                className={`${btn(matchedPreset === opt.id)} py-0.5 rounded text-[0.65625rem] cursor-pointer`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[0.625rem] ap-muted shrink-0">无级调节</span>
                          <div className="flex items-center gap-2 w-[11.25rem] shrink-0">
                            <input
                              type="range"
                              min={SIDEBAR_WIDTH_MIN_PX}
                              max={SIDEBAR_WIDTH_MAX_PX}
                              step={1}
                              value={currentSidebarPx}
                              onChange={(e) => {
                                const px = Number(e.target.value);
                                const preset = matchSidebarWidthPreset(px);
                                if (typeof document !== "undefined") {
                                  document
                                    .querySelector<HTMLElement>(".fn-workspace-shell")
                                    ?.style.setProperty("--fn-sidebar-w", `${px}px`);
                                }
                                onUpdate({
                                  sidebarWidthPx: px,
                                  ...(preset ? { sidebarWidth: preset } : {})
                                });
                              }}
                              onPointerUp={() => {
                                if (typeof document !== "undefined") {
                                  window.setTimeout(() => {
                                    document
                                      .querySelector<HTMLElement>(".fn-workspace-shell")
                                      ?.style.removeProperty("--fn-sidebar-w");
                                  }, 80);
                                }
                              }}
                              className="flex-1 h-1.5 cursor-pointer accent-current"
                              style={{ accentColor: tokens.accent }}
                              title="无级调节侧边栏宽度（也可直接在主界面侧栏右缘拖动调节）"
                            />
                            <span className="text-[0.625rem] tabular-nums ap-muted w-[2.5rem] text-right shrink-0">
                              {currentSidebarPx}px
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[0.65625rem] ap-muted shrink-0"
                      title="手动固定：保留你在侧栏和课题看板中拖动的顺序；刚用置顶：自动把刚刚打开的长任务浮到同分类最上方"
                    >
                      侧栏任务排序
                    </span>
                    <div className="grid grid-cols-2 gap-1 w-[11.25rem] shrink-0">
                      {(
                        [
                          { id: "manual", label: "手动固定" },
                          { id: "recent", label: "刚用置顶" }
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdate({ sidebarTaskSortMode: opt.id })}
                          className={`${btn((settings.sidebarTaskSortMode || "manual") === opt.id)} py-0.5 rounded text-[0.65625rem] cursor-pointer whitespace-nowrap`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {(settings.navLayoutMode || "auto") !== "sidebar" && (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[0.65625rem] ap-muted shrink-0">顶栏宽度</span>
                        <div className="grid grid-cols-3 gap-1 w-[11.25rem] shrink-0">
                          {(
                            [
                              { id: "short", label: "短" },
                              { id: "med", label: "适中" },
                              { id: "full", label: "完整" }
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => onUpdate({ projectBarTitleWidth: opt.id })}
                              className={`${btn((settings.projectBarTitleWidth || "med") === opt.id)} py-0.5 rounded text-[0.65625rem] cursor-pointer whitespace-nowrap`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[0.65625rem] ap-muted shrink-0">顶栏排布</span>
                        <div className="grid grid-cols-2 gap-1 w-[11.25rem] shrink-0">
                          {(
                            [
                              { id: "scroll", label: "单行横滚" },
                              { id: "wrap", label: "多行折行" }
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => onUpdate({ projectBarLayout: opt.id })}
                              className={`${btn((settings.projectBarLayout || "scroll") === opt.id)} py-0.5 rounded text-[0.65625rem] cursor-pointer whitespace-nowrap`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[0.65625rem] ap-muted shrink-0">顶栏样式</span>
                        <div className="grid grid-cols-3 gap-1 w-[11.25rem] shrink-0">
                          {(
                            [
                              { id: "pill", label: "胶囊" },
                              { id: "bar", label: "进度条" },
                              { id: "line", label: "下划线" }
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => onUpdate({ projectBarStyle: opt.id })}
                              className={`${btn((settings.projectBarStyle || "pill") === opt.id)} py-0.5 rounded text-[0.65625rem] cursor-pointer whitespace-nowrap`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[0.65625rem] ap-muted shrink-0">层级导轨</span>
                    <div className="grid grid-cols-4 gap-1 w-[11.25rem] shrink-0">
                      {(
                        [
                          { id: "rounded", label: "圆角" },
                          { id: "minimal", label: "竖线" },
                          { id: "classic", label: "直角" },
                          { id: "off", label: "关闭" }
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdate({ treeGuideStyle: opt.id })}
                          className={`${btn((settings.treeGuideStyle ?? "rounded") === opt.id)} py-0.5 rounded text-[0.625rem] cursor-pointer whitespace-nowrap`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="ap-row ap-row-border">
              <span>周视图</span>
              <div className="grid grid-cols-2 gap-1 w-[11.6rem] shrink-0">
                <button
                  type="button"
                  onClick={() => onUpdate({ weekMode: "rolling" })}
                  className={`${btn(settings.weekMode === "rolling")} py-1 px-1 rounded-md text-[0.65625rem] cursor-pointer whitespace-nowrap`}
                >
                  今天起 7 天
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ weekMode: "natural" })}
                  className={`${btn(settings.weekMode === "natural")} py-1 px-1 rounded-md text-[0.65625rem] cursor-pointer whitespace-nowrap`}
                >
                  自然周 一~日
                </button>
              </div>
            </div>

            <div className="ap-row ap-row-border">
              <span>空日期单行紧凑</span>
              {renderSwitch(settings.compactEmpty, () =>
                onUpdate({ compactEmpty: !settings.compactEmpty })
              )}
            </div>

            <div className="ap-row ap-row-border">
              <span>贴边自动折叠</span>
              {renderSwitch(settings.edgeAutoFold, () =>
                onUpdate({ edgeAutoFold: !settings.edgeAutoFold })
              )}
            </div>

            <div className="ap-row ap-row-border">
              <span>设置窗口</span>
              <div className="grid grid-cols-2 gap-1 w-[11.6rem] shrink-0">
                <button
                  type="button"
                  title="点击 FlowNote 主窗空白/内容区或按 Esc 自动收起设置；切去浏览器或弹系统选框不会误关"
                  onClick={() => onUpdate({ settingsCloseOnOutsideClick: true })}
                  className={`${btn(settings.settingsCloseOnOutsideClick !== false)} py-1 px-1 rounded-md text-[0.65625rem] cursor-pointer whitespace-nowrap`}
                >
                  点主窗关闭
                </button>
                <button
                  type="button"
                  title="设置窗口始终保持浮于 FlowNote 主窗上方，仅手动点击右上角 × 或设置按钮关闭"
                  onClick={() => onUpdate({ settingsCloseOnOutsideClick: false })}
                  className={`${btn(settings.settingsCloseOnOutsideClick === false)} py-1 px-1 rounded-md text-[0.65625rem] cursor-pointer whitespace-nowrap`}
                >
                  始终常驻
                </button>
              </div>
            </div>

            {/* Collapsible Reminders */}
            <div className="ap-row-border">
              <button
                type="button"
                onClick={() => toggleFold("reminder")}
                className="ap-row ap-row-btn"
              >
                <span>日程提醒</span>
                <span className="inline-flex items-center gap-1.5 text-[0.6875rem] ap-muted">
                  <span>
                    {settings.reminderLeadMinutes === 0
                      ? "已关闭"
                      : `提前 ${settings.reminderLeadMinutes} 分钟`}
                  </span>
                  <span className="text-[0.625rem]">{openFold.reminder ? "▾" : "▸"}</span>
                </span>
              </button>
              {openFold.reminder && (
                <div
                  className="px-3 pb-2.5 pt-2 border-t ap-divide space-y-2"
                  style={{ backgroundColor: tokens.popoverBg }}
                >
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
                        className={`${btn(settings.reminderLeadMinutes === opt.val)} py-1 rounded-md text-[0.65625rem] cursor-pointer`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[0.6875rem]">顶部显示近期日程条</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={onTestNotification}
                        className="ap-btn text-[0.625rem] px-2 py-0.5 rounded cursor-pointer"
                      >
                        测试
                      </button>
                      {renderSwitch(settings.showUpcomingBar, () =>
                        onUpdate({ showUpcomingBar: !settings.showUpcomingBar })
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Group 3: 数据与安全 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between px-1">
            <span className="text-[0.65625rem] font-medium ap-muted">数据与安全</span>
            <span className="text-[0.625rem] ap-muted tabular-nums">近 {backupCount} 份自动快照</span>
          </div>
          <div className="ap-group p-3 space-y-2">
            <div
              className="px-2 py-1 rounded-lg text-[0.625rem] ap-muted font-mono-code truncate"
              style={{ backgroundColor: tokens.popoverBg, border: `1px solid ${tokens.border}` }}
              title={`${flowNoteDir}\n数据独立存于该目录，便携版覆盖更新不会清空笔记；换电脑时整文件夹拷贝过去即可完整恢复。`}
            >
              {flowNoteDir}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onOpenFolder}
                title="打开本地数据目录。所有笔记、行级随记、足迹与图片均明文存于此；换机或重装时整文件夹复制过去即可完整恢复。"
                className="ap-btn py-1.5 rounded-lg cursor-pointer text-[0.6875rem]"
              >
                打开目录
              </button>
              <button
                type="button"
                onClick={handlePickDir}
                title="迁移全部数据（含笔记、随记、图片、足迹、备份与回收站）至新目录，或直接挂载已有目录（如 OneDrive / 坚果云同步目录）；便携版升级只需覆盖程序文件，不会影响数据目录。"
                className="ap-btn py-1.5 rounded-lg cursor-pointer text-[0.6875rem]"
              >
                更改目录…
              </button>
            </div>

            {pendingDir && (
              <div
                className="p-2.5 rounded-lg space-y-2 text-[0.6875rem]"
                style={{
                  backgroundColor: tokens.accentSoft,
                  border: `1px solid ${tokens.accent}`
                }}
              >
                <div className="font-medium leading-snug">
                  切换到新目录：
                  <div className="font-mono-code text-[0.625rem] opacity-80 break-all mt-0.5">
                    {pendingDir}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={dirBusy}
                    onClick={() => handleSwitchDir("migrate")}
                    className="ap-btn is-active py-1 px-1.5 rounded-md cursor-pointer text-[0.65625rem] disabled:opacity-50"
                  >
                    {dirBusy ? "处理中…" : "迁移数据过去"}
                  </button>
                  <button
                    type="button"
                    disabled={dirBusy}
                    onClick={() => handleSwitchDir("mount")}
                    className="ap-btn py-1 px-1.5 rounded-md cursor-pointer text-[0.65625rem] disabled:opacity-50"
                  >
                    直接挂载已有
                  </button>
                </div>
                <button
                  type="button"
                  disabled={dirBusy}
                  onClick={() => setPendingDir(null)}
                  className="w-full text-center text-[0.625rem] ap-muted hover:opacity-100 cursor-pointer"
                >
                  取消
                </button>
              </div>
            )}

            <div className="grid grid-cols-3 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={handleBackupNow}
                title="立即生成一份完整数据快照到 .flownote/backups/（每日首次启动也会静默自动备份，按内容哈希去重，包含实际附件）。"
                className="ap-btn py-1 rounded-lg text-[0.65625rem] cursor-pointer"
              >
                完整备份
              </button>
              <button type="button" title="校验最近快照所有文件与附件后恢复到同级独立目录，绝不覆盖当前数据。" className="ap-btn py-1 rounded-lg text-[0.65625rem] cursor-pointer" onClick={async()=>{try{const r=await restoreLatestCompleteBackup();flashDataToast('已核验并恢复 '+r.fileCount+' 项到新目录：'+r.path);window.alert('已核验快照 '+r.name+'，恢复副本已生成，原目录未修改。\n'+r.path+'\n可使用数据目录切换功能挂载核验。');}catch(e){flashDataToast('恢复失败：'+String(e));}}}>核验与恢复副本</button>
              <button
                type="button"
                onClick={() => openBackupsDir()}
                title="打开自动与手动快照目录，可随时取回历史版本数据。"
                className="ap-btn py-1 rounded-lg text-[0.65625rem] cursor-pointer"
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
                title="误删的课题/长任务会保留 30 天并支持一键恢复；软删除同步保存该项的时间流足迹，且原图片附件保持完整不丢失。"
                className={`${btn(trashOpen)} py-1 rounded-lg text-[0.65625rem] cursor-pointer tabular-nums`}
              >
                回收站{trashItems.length > 0 ? ` (${trashItems.length})` : ""}
              </button>
            </div>

            {trashOpen && (
              <div
                className="p-2 rounded-lg space-y-1.5 text-[0.6875rem]"
                style={{ backgroundColor: tokens.popoverBg, border: `1px solid ${tokens.border}` }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[0.625rem] ap-muted">已删除课题/长任务（保留 30 天）</span>
                  {trashItems.length > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        await emptyTrash();
                        setTrashItems([]);
                        flashDataToast("回收站已清空 ✓");
                      }}
                      className="text-[0.625rem] text-red-500/80 hover:text-red-500 cursor-pointer"
                    >
                      清空
                    </button>
                  )}
                </div>
                {trashItems.length === 0 ? (
                  <div className="text-[0.65625rem] ap-muted py-1.5 text-center">回收站为空</div>
                ) : (
                  <div className="max-h-36 overflow-y-auto fine-scroll space-y-1">
                    {trashItems.map((item) => (
                      <div
                        key={item.trashKey}
                        className="p-1.5 rounded-md flex items-center justify-between gap-2"
                        style={{ border: `1px solid ${tokens.border}` }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-medium truncate text-[0.6875rem]">{item.title}</div>
                          <div className="text-[0.59375rem] ap-muted truncate">{item.deletedAt}</div>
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
                            className="ap-btn is-active px-1.5 py-0.5 rounded text-[0.625rem] cursor-pointer"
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
                            className="ap-btn px-1.5 py-0.5 rounded text-[0.625rem] ap-muted cursor-pointer"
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

            <div className="flex items-center justify-between pt-1.5 border-t ap-divide">
              <span className="text-[0.65625rem] ap-muted">示范工作区</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => triggerDemo("load")}
                  className="ap-btn px-2 py-0.5 rounded-md text-[0.625rem] cursor-pointer"
                >
                  加载示例
                </button>
                <button
                  type="button"
                  onClick={() => triggerDemo("clear")}
                  className="ap-btn px-2 py-0.5 rounded-md text-[0.625rem] cursor-pointer"
                >
                  清理示例
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Group 4: 扩展与关于 */}
        <div className="space-y-1.5">
          <div className="px-1 text-[0.65625rem] font-medium ap-muted">扩展与关于</div>
          <div className="ap-group">
            {/* Collapsible: 接入 AI 助手 (API + MCP) */}
            <div id="ap-ai-section">
              <button
                type="button"
                onClick={() => toggleFold("ai")}
                title="隐私边界：① 本地汇总与本地周报 100% 离线运行；② 点击「AI 梳理 / AI 周报 / AI 总结」时，仅把当前选定内容发往你自配的 API（用本地 Ollama 亦可全程离线）；③ MCP 仅在本机连接 AI 客户端，并支持 FLOWNOTE_READONLY=true 严格只读模式。"
                className="ap-row ap-row-btn"
              >
                <span>接入 AI 助手</span>
                <span className="inline-flex items-center gap-1 text-[0.65625rem] ap-muted">
                  <span>{isAiApiReady(aiCfg) ? "API 已就绪" : "周报润色 / MCP"}</span>
                  <span>{openFold.ai ? "▾" : "▸"}</span>
                </span>
              </button>
              {openFold.ai && (
                <div
                  className="px-3 pb-3 pt-2 border-t ap-divide space-y-2.5 text-[0.65625rem]"
                  style={{ backgroundColor: tokens.popoverBg }}
                >
                  {/* Part A: AI Weekly Report API (Multi-Provider Memory + Multi-Custom Profiles) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[0.6875rem]">AI 接口配置（各平台独立记忆）</span>
                      <span className="text-[0.59375rem] ap-muted">切换不覆盖 · 不串 Key</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {AI_PROVIDER_PRESETS.map((pr) => {
                        const configured = isBuiltInProviderConfigured(settings, pr.id);
                        return (
                          <button
                            key={pr.id}
                            type="button"
                            onClick={() => {
                              onUpdate(switchAiProvider(settings, pr.id));
                              setAiStatus(null);
                            }}
                            title={configured ? `${pr.label}：已记住配置，点击直接切换` : pr.hint}
                            className={`${btn(aiCfg.provider === pr.id)} py-1 px-1.5 rounded text-[0.625rem] cursor-pointer flex items-center justify-between gap-1`}
                          >
                            <span className="inline-flex items-center gap-1 min-w-0">
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{
                                  backgroundColor: configured ? "#2f855a" : "transparent",
                                  border: configured ? "none" : "1px solid rgba(128,128,128,0.28)"
                                }}
                              />
                              <span className="truncate">{pr.label}</span>
                            </span>
                            {pr.free && (
                              <span
                                className="px-1 py-[0.5px] rounded text-[0.53125rem] shrink-0 font-medium"
                                style={{
                                  backgroundColor: tokens.accentSoft,
                                  color: tokens.accent
                                }}
                              >
                                免费
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Multi-profile manager when "custom" provider is active */}
                    {aiCfg.provider === "custom" && (
                      <div
                        className="p-1.5 rounded-lg space-y-1.5"
                        style={{
                          backgroundColor: tokens.cardBg,
                          border: `1px solid ${tokens.border}`
                        }}
                      >
                        <div className="flex items-center gap-1 flex-wrap">
                          {normAi.aiCustomProfiles.map((cp) => {
                            const isCur = cp.id === activeCustomProfile?.id;
                            const cpReady = isAiApiReady(cp);
                            return (
                              <div key={cp.id} className="inline-flex items-center">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdate(selectCustomAiProfile(settings, cp.id));
                                    setAiStatus(null);
                                  }}
                                  className={`${btn(isCur)} px-1.5 py-0.5 rounded text-[0.59375rem] cursor-pointer inline-flex items-center gap-1 max-w-[115px]`}
                                >
                                  {cpReady && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" />
                                  )}
                                  <span className="truncate">{cp.name || "未命名"}</span>
                                </button>
                                {normAi.aiCustomProfiles.length > 1 && isCur && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onUpdate(deleteCustomAiProfile(settings, cp.id));
                                      setAiStatus(null);
                                    }}
                                    title="删除当前自定义接口"
                                    className="ml-0.5 px-1 py-0.5 text-[0.59375rem] opacity-55 hover:opacity-100 hover:text-red-500 cursor-pointer"
                                  >
                                    ×
                                  </button>
                                )}
                              </div>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() => {
                              onUpdate(addCustomAiProfile(settings));
                              setAiStatus(null);
                            }}
                            className="px-1.5 py-0.5 rounded border border-dashed text-[0.59375rem] opacity-75 hover:opacity-100 cursor-pointer"
                            style={{ borderColor: tokens.border }}
                            title="新增一套独立的自定义 OpenAI 兼容接口"
                          >
                            + 新增
                          </button>
                        </div>
                        {activeCustomProfile && (
                          <input
                            type="text"
                            value={activeCustomProfile.name}
                            onChange={(e) => patchAiCfg({ customName: e.target.value })}
                            placeholder="自定义接口名称（如：OpenRouter / 中转 Gemini / 实验室 vLLM）"
                            className="w-full px-2 py-0.5 rounded text-[0.625rem] outline-none"
                            style={{
                              backgroundColor: tokens.popoverBg,
                              border: `1px solid ${tokens.border}`,
                              color: tokens.text
                            }}
                          />
                        )}
                      </div>
                    )}

                    <div className="text-[0.59375rem] ap-muted leading-snug">{activeAiPreset.hint}</div>
                    <input
                      type="text"
                      value={aiCfg.baseUrl}
                      onChange={(e) => patchAiCfg({ baseUrl: e.target.value })}
                      placeholder="Base URL（如 https://open.bigmodel.cn/api/paas/v4）"
                      className="w-full px-2 py-1 rounded-md text-[0.65625rem] outline-none font-mono-code"
                      style={{
                        backgroundColor: tokens.cardBg,
                        border: `1px solid ${tokens.border}`,
                        color: tokens.text
                      }}
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="relative flex items-center">
                        <input
                          type={showApiKey ? "text" : "password"}
                          value={aiCfg.apiKey}
                          onChange={(e) => patchAiCfg({ apiKey: e.target.value })}
                          placeholder={
                            isLocalAiEndpoint(aiCfg.baseUrl)
                              ? "本地模型可留空"
                              : "API Key（仅存本机）"
                          }
                          className="w-full pl-2 pr-6 py-1 rounded-md text-[0.65625rem] outline-none font-mono-code"
                          style={{
                            backgroundColor: tokens.cardBg,
                            border: `1px solid ${tokens.border}`,
                            color: tokens.text
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => setShowApiKey((v) => !v)}
                          title={showApiKey ? "隐藏 API Key" : "显示 API Key"}
                          className="absolute right-1.5 text-[0.625rem] opacity-55 hover:opacity-100 cursor-pointer select-none"
                        >
                          {showApiKey ? "🙈" : "👁"}
                        </button>
                      </div>
                      <input
                        type="text"
                        value={aiCfg.model}
                        onChange={(e) => {
                          patchAiCfg({ model: e.target.value });
                          setAiStatus(null);
                        }}
                        placeholder="模型名（如 glm-4-flash）"
                        className="w-full px-2 py-1 rounded-md text-[0.65625rem] outline-none font-mono-code"
                        style={{
                          backgroundColor: tokens.cardBg,
                          border: `1px solid ${tokens.border}`,
                          color: tokens.text
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        disabled={aiTesting}
                        onClick={async () => {
                          const syncedPatch = patchActiveAiConfig(settings, {
                            baseUrl: aiCfg.baseUrl.trim(),
                            apiKey: aiCfg.apiKey.trim(),
                            model: aiCfg.model.trim()
                          });
                          onUpdate(syncedPatch);
                          const normalized = syncedPatch.aiApi!;
                          if (!isAiApiReady(normalized)) {
                            setAiStatus({ ok: false, msg: "请先填写 API Key（本地 Ollama 可留空）与模型名" });
                            return;
                          }
                          setAiTesting(true);
                          setAiStatus(null);
                          const t0 = Date.now();
                          try {
                            await callAiChatCompletion({
                              baseUrl: normalized.baseUrl,
                              apiKey: normalized.apiKey,
                              model: normalized.model,
                              systemPrompt: "请仅回复 OK",
                              userPrompt: "ping"
                            });
                            const ms = Date.now() - t0;
                            setAiStatus({ ok: true, msg: `✓ 连接正常 (${ms}ms) · 已独立保存` });
                          } catch (err) {
                            setAiStatus({ ok: false, msg: String(err) });
                          } finally {
                            setAiTesting(false);
                          }
                        }}
                        className="ap-btn flex-1 py-1 rounded-md text-[0.65625rem] cursor-pointer disabled:opacity-50"
                      >
                        {aiTesting ? "测试中…" : "测试连接"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const syncedPatch = patchActiveAiConfig(settings, {
                            baseUrl: aiCfg.baseUrl.trim(),
                            apiKey: aiCfg.apiKey.trim(),
                            model: aiCfg.model.trim()
                          });
                          onUpdate(syncedPatch);
                          const normalized = syncedPatch.aiApi!;
                          if (!isAiApiReady(normalized)) {
                            setAiStatus({ ok: false, msg: "配置已保存（待填写 API Key 后即可启用）" });
                          } else {
                            setAiStatus({
                              ok: true,
                              msg: `✓ 已保存并激活（${normalized.model || activeAiPreset.model}）`
                            });
                          }
                        }}
                        className="flex-1 py-1 rounded-md text-[0.65625rem] font-medium text-white cursor-pointer"
                        style={{ backgroundColor: tokens.accent }}
                      >
                        确认并刷新
                      </button>
                    </div>
                    {aiStatus && (
                      <div
                        className="text-[0.625rem] leading-snug break-all"
                        style={{ color: aiStatus.ok ? "#2f855a" : "#d97706" }}
                      >
                        {aiStatus.msg}
                      </div>
                    )}
                  </div>

                  {/* Part B: Local MCP */}
                  <div className="pt-2 border-t ap-divide space-y-1.5">
                    <div className="ap-muted leading-snug">
                      本地 MCP 固定路径配置（已自动同步到数据目录 mcp/，移动便携包不会断连）：
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => copyAiConfig("codex")}
                        className="ap-btn py-1 rounded text-[0.625rem] cursor-pointer"
                      >
                        复制 Codex
                      </button>
                      <button
                        type="button"
                        onClick={() => copyAiConfig("claude")}
                        className="ap-btn py-1 rounded text-[0.625rem] cursor-pointer"
                      >
                        复制 Claude
                      </button>
                      <button
                        type="button"
                        onClick={() => copyAiConfig("cursor")}
                        className="ap-btn py-1 rounded text-[0.625rem] cursor-pointer"
                      >
                        复制 Cursor
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Quick-Start Onboarding Guide (always accessible to both new & existing users) */}
            <div className="ap-row-border">
              <button
                type="button"
                onClick={() => toggleFold("guide")}
                title="该记在哪儿？临时琐事记 Time Flow · 跨天项目建课题/长任务 · 过程参数记行级随记（点此展开速览与 30 秒示范工作区）"
                className="ap-row ap-row-btn"
              >
                <span>新手快速上手</span>
                <span className="inline-flex items-center gap-1.5 text-[0.65625rem] ap-muted">
                  <span>核心功能速览</span>
                  <span className="text-[0.625rem]">{openFold.guide ? "▾" : "▸"}</span>
                </span>
              </button>
              {openFold.guide && (
                <div
                  className="px-3 pb-3 pt-2 border-t ap-divide space-y-2 text-[0.65625rem] leading-relaxed"
                  style={{ backgroundColor: tokens.popoverBg }}
                >
                  <div className="space-y-1.5">
                    <div>
                      <b style={{ color: tokens.accent }}>该记在哪儿？</b>临时琐事记 Time Flow · 跨天项目建课题/长任务 · 过程参数记行级随记。
                    </div>
                    <div>
                      <b style={{ color: tokens.accent }}>1. 时间流 & 每日足迹</b>：日常事项按天记录，复选框点击循环「未开始 → 推进中 → 已完成」；在长任务里推进任意一条，都会自动沉淀到当天的 Time Flow 足迹中。
                    </div>
                    <div>
                      <b style={{ color: tokens.accent }}>2. 课题与长任务分类看板</b>：用「课题」收纳多条长任务，默认按近 7/28 天真实推进记录自动分为「最活跃 / 一般活跃 / 待启动」；整卡直接拖拽跨类排序，点列标题内联改名、拖边界无极调列宽与高度，并支持「全展 / 滚动」切换与 🔍 关键字筛选。
                    </div>
                    <div>
                      <b style={{ color: tokens.accent }}>3. 行级随记 & 课题汇总 / AI 梳理</b>：每条大纲均可添加行级「随记」与时间轴；在课题页可直接「汇总长任务」或「AI 梳理课题」，将分散笔记一键整合，长任务页顶部支持「同课题速切 ▾」。
                    </div>
                    <div>
                      <b style={{ color: tokens.accent }}>4. 主题磨砂 & 小窗/全屏双端字号</b>：悬停「流光 / 臻彩 / 素雅」切换 23 套主题，支持 0–100% 无极磨砂；「界面字号」与「笔记字号」均支持小窗/全屏双端独立自适应。
                    </div>
                    <div>
                      <b style={{ color: tokens.accent }}>5. 本地 Markdown & AI 接入</b>：所有笔记明文存储在本地目录，内置 MCP 服务端一键配置，支持 Codex / Claude / Cursor 直接读写知识库。
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => triggerDemo("load")}
                      className="px-2.5 py-1 rounded-md text-[0.65625rem] font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: tokens.accent }}
                    >
                      加载 30 秒示范工作区
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerDemo("clear")}
                      className="ap-btn px-2 py-1 rounded-md text-[0.65625rem] cursor-pointer"
                    >
                      清理示例
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Version & Auto-Update */}
            <div className="ap-row ap-row-border">
              <span className="tabular-nums">
                FlowNote <span className="ap-muted">v{appVersion}</span>
              </span>
              <button
                type="button"
                disabled={checkingUpdate || installingUpdate}
                onClick={handleCheckUpdate}
                className="ap-btn px-2.5 py-1 rounded-lg text-[0.65625rem] cursor-pointer disabled:opacity-50"
              >
                {checkingUpdate ? "检查中…" : "检查更新"}
              </button>
            </div>

            {(updateProgressMsg || updateErr || updateInfo?.hasUpdate) && (
              <div
                className="px-3 pb-3 pt-2 border-t ap-divide space-y-1.5"
                style={{ backgroundColor: tokens.popoverBg }}
              >
                {updateProgressMsg && (
                  <div
                    className="px-2 py-1 rounded-md text-[0.65625rem] font-medium"
                    style={{ backgroundColor: tokens.accentSoft, color: tokens.accent }}
                  >
                    {updateProgressMsg}
                  </div>
                )}
                {updateErr && (
                  <div className="flex items-center justify-between gap-2 text-[0.625rem] text-amber-600 leading-snug">
                    <span className="min-w-0 break-all">{updateErr}</span>
                    <button
                      type="button"
                      onClick={() => openExternalUrl("https://github.com/Chen-jia-shu/FlowNote/releases/latest")}
                      className="shrink-0 underline cursor-pointer font-medium"
                    >
                      打开发布页 ↗
                    </button>
                  </div>
                )}
                {updateInfo?.hasUpdate && (
                  <div
                    className="p-2 rounded-lg space-y-1.5 text-[0.65625rem]"
                    style={{
                      backgroundColor: tokens.accentSoft,
                      border: `1px solid ${tokens.accent}`
                    }}
                  >
                    <div className="font-semibold" style={{ color: tokens.accent }}>
                      发现新版本 v{updateInfo.latestVersion}
                    </div>
                    {updateInfo.notes && (
                      <div className="text-[0.625rem] ap-muted line-clamp-3 whitespace-pre-wrap">
                        {updateInfo.notes.slice(0, 180)}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {isTauriRuntime() && (
                        <button
                          type="button"
                          disabled={installingUpdate}
                          onClick={handleInstallUpdateNow}
                          className="px-2.5 py-1 rounded text-[0.65625rem] font-semibold cursor-pointer text-white disabled:opacity-50"
                          style={{ backgroundColor: tokens.accent }}
                        >
                          {installingUpdate ? "更新中…" : "下载并覆盖更新"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openExternalUrl(updateInfo.releaseUrl)}
                        className="ap-btn px-2 py-1 rounded text-[0.625rem] cursor-pointer"
                      >
                        发布页 ↗
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {dataToast && (
          <div
            className="px-3 py-1.5 rounded-xl text-[0.6875rem] font-medium text-center"
            style={{ backgroundColor: tokens.accentSoft, color: tokens.accent }}
          >
            {dataToast}
          </div>
        )}
      </div>
    </div>
  );
};
