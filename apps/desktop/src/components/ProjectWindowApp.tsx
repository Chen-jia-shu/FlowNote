import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { AppSettings, FontProfile, ProjectFootprintsMap, ProjectTask } from "../types";
import {
  BUILTIN_FONTS,
  buildEffectiveFontFamily,
  buildUnifiedUiFontFamily,
  computeEffectiveNoteFontSize,
  computeEffectiveUiScale,
  getCuratedThemeTokens
} from "../themes";
import {
  DEFAULT_SETTINGS,
  closeProjectWindow,
  deleteProject,
  emitSettingsPatch,
  getFlowNoteDir,
  isTauriRuntime,
  listenDataDirChanged,
  listenFootprintsChanges,
  listenMaximizeChanged,
  listenProjectChanges,
  listenProjectDeleted,
  listenSettingsSync,
  loadAllProjects,
  loadFootprints,
  loadSettings,
  loadUserCustomFonts,
  saveFootprints,
  saveProject,
  startNativeResize,
  toggleMaximizeWindow
} from "../storage";
import { getTodayYMD, hexToRgba, isLightColor } from "../utils";
import { computeProjectStats, markdownToProject, nowProjectStamp, projectToMarkdown } from "../projectUtils";
import { extractProjectFootprintSlice, recordProjectDiffFootprints } from "../projectFootprints";
import { DoneStampFilterDefs } from "./DoneStamp";
import { ProjectView } from "./ProjectView";
import { CloseIcon, MaximizeIcon, PinIcon, RestoreIcon } from "./Icons";

interface ProjectWindowAppProps {
  projectId: string;
}

export const ProjectWindowApp: React.FC<ProjectWindowAppProps> = ({ projectId }) => {
  const [project, setProject] = useState<ProjectTask | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [customFonts, setCustomFonts] = useState<FontProfile[]>([]);
  const [flowNoteDir, setFlowNoteDir] = useState("");
  const [pinned, setPinned] = useState(true);
  const [isMaximized, setIsMaximized] = useState(false);
  const [statusText, setStatusText] = useState("独立长任务窗");
  const saveTimerRef = useRef<number | null>(null);
  const selfSavedAtRef = useRef<number>(0);
  const lastSelfContentRef = useRef<string>("");
  const footprintsRef = useRef<ProjectFootprintsMap>({});
  const footprintsDirtyRef = useRef<boolean>(false);
  const selfFootprintAtRef = useRef<number>(0);
  const windowLabel = `proj-${projectId}`;

  useEffect(() => {
    let active = true;
    (async () => {
      const [allProjs, loadedSettings, fonts, dir, loadedFp] = await Promise.all([
        loadAllProjects(),
        loadSettings(),
        loadUserCustomFonts(),
        getFlowNoteDir(),
        loadFootprints()
      ]);
      if (!active) return;
      setSettings(loadedSettings);
      setCustomFonts(fonts);
      setFlowNoteDir(dir);
      footprintsRef.current = loadedFp;
      if (allProjs[projectId]) {
        setProject(allProjs[projectId]);
        lastSelfContentRef.current = projectToMarkdown(allProjs[projectId]).trim();
      }
    })();
    return () => {
      active = false;
    };
  }, [projectId]);

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    listenSettingsSync((next) => setSettings(next)).then((u) => u && cleanups.push(u));
    listenDataDirChanged(async (nextDir) => {
      setFlowNoteDir(nextDir);
      const [fonts, loadedFp] = await Promise.all([
        loadUserCustomFonts(),
        loadFootprints()
      ]);
      setCustomFonts(fonts);
      footprintsRef.current = loadedFp;
      footprintsDirtyRef.current = false;
    }).then((u) => u && cleanups.push(u));
    listenFootprintsChanges((nextFp) => {
      if (Date.now() - selfFootprintAtRef.current < 500) return;
      footprintsRef.current = nextFp;
    }).then((u) => u && cleanups.push(u));
    listenMaximizeChanged(({ label, maximized }) => {
      if (label === windowLabel) setIsMaximized(maximized);
    }).then((u) => u && cleanups.push(u));
    listenProjectChanges(({ id, content }) => {
      if (id !== projectId) return;
      const incomingTrimmed = (content || "").replace(/\r\n/g, "\n").trim();
      if (incomingTrimmed === lastSelfContentRef.current) return;
      if (Date.now() - selfSavedAtRef.current < 900) return;
      const extVer = Date.now();
      const parsed = markdownToProject(id, content);
      parsed.lines = parsed.lines.map((l) => ({ ...l, syncVersion: extVer }));
      lastSelfContentRef.current = incomingTrimmed;
      setProject(parsed);
    }).then((u) => u && cleanups.push(u));
    listenProjectDeleted((id) => {
      if (id === projectId) {
        closeProjectWindow(projectId, false);
      }
    }).then((u) => u && cleanups.push(u));
    return () => {
      cleanups.forEach((fn) => fn());
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [projectId, windowLabel]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F11" && isTauriRuntime()) {
        e.preventDefault();
        toggleMaximizeWindow(windowLabel).then(setIsMaximized).catch(() => {});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [windowLabel]);

  const handleUpdateProject = useCallback((updater: (prev: ProjectTask) => ProjectTask) => {
    setProject((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      const nextFp = recordProjectDiffFootprints(
        prev,
        next,
        footprintsRef.current,
        getTodayYMD(),
        nowProjectStamp()
      );
      if (nextFp !== footprintsRef.current) {
        footprintsRef.current = nextFp;
        footprintsDirtyRef.current = true;
      }
      setStatusText("保存中…");
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(async () => {
        selfSavedAtRef.current = Date.now();
        lastSelfContentRef.current = projectToMarkdown(next).trim();
        await saveProject(next);
        if (footprintsDirtyRef.current) {
          footprintsDirtyRef.current = false;
          selfFootprintAtRef.current = Date.now();
          await saveFootprints(footprintsRef.current);
        }
        setStatusText("已同步落盘");
      }, 240);
      return next;
    });
  }, []);

  const togglePin = async () => {
    const next = !pinned;
    setPinned(next);
    if (isTauriRuntime()) {
      await getCurrentWindow().setAlwaysOnTop(next);
    }
  };

  const handleToggleMaximize = async () => {
    if (!isTauriRuntime()) return;
    try {
      const next = await toggleMaximizeWindow(windowLabel);
      setIsMaximized(next);
    } catch {
      // ignore
    }
  };

  const allFonts = useMemo(() => [...customFonts, ...BUILTIN_FONTS], [customFonts]);
  const activeFont = useMemo(
    () =>
      allFonts.find((f) => f.id === settings.fontId) ||
      BUILTIN_FONTS.find((f) => f.id === "std-kai") ||
      BUILTIN_FONTS[0],
    [allFonts, settings.fontId]
  );
  const effectiveFontFamily = useMemo(
    () => buildEffectiveFontFamily(activeFont, settings.latinTimesNewRoman),
    [activeFont, settings.latinTimesNewRoman]
  );
  const unifiedUiFontFamily = useMemo(
    () => buildUnifiedUiFontFamily(activeFont, settings.latinTimesNewRoman),
    [activeFont, settings.latinTimesNewRoman]
  );

  const [windowWidth, setWindowWidth] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 720
  );
  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const effectiveUiScale = useMemo(
    () =>
      computeEffectiveUiScale(
        settings.uiFontScale,
        settings.uiFontScaleWide,
        settings.uiFontAutoScale,
        windowWidth
      ),
    [settings.uiFontScale, settings.uiFontScaleWide, settings.uiFontAutoScale, windowWidth]
  );

  const effectiveNoteFontSize = useMemo(
    () =>
      computeEffectiveNoteFontSize(
        settings.fontSize,
        settings.fontSizeWide,
        settings.noteFontAutoScale,
        windowWidth
      ),
    [settings.fontSize, settings.fontSizeWide, settings.noteFontAutoScale, windowWidth]
  );

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--fn-font-ui", unifiedUiFontFamily);
    root.style.setProperty("--fn-font-content", effectiveFontFamily);
    root.style.setProperty("--fn-ui-scale", String(effectiveUiScale));
  }, [unifiedUiFontFamily, effectiveFontFamily, effectiveUiScale]);

  const bgIsLight = isLightColor(settings.bgColor);
  const tokens = getCuratedThemeTokens(
    settings.uiTheme,
    bgIsLight,
    settings.bgOpacity,
    settings.frostedGlass
  );
  const headerIsLight = isLightColor(settings.headerColor);
  const effectiveTextColor = settings.textColor || tokens.text;
  const stats = useMemo(
    () => computeProjectStats(project?.lines || []),
    [project?.lines]
  );

  return (
    <div
      className={`flex flex-col overflow-hidden select-text ${
        isMaximized ? "relative w-full h-full rounded-none" : "absolute inset-2 rounded-[18px]"
      }`}
      style={{
        color: effectiveTextColor,
        backgroundColor: "transparent",
        backdropFilter: tokens.backdropBlurCss,
        WebkitBackdropFilter: tokens.backdropBlurCss,
        border: isMaximized ? "none" : `1px solid ${tokens.border}`,
        boxShadow: isMaximized
          ? "none"
          : bgIsLight
            ? `0 10px 24px rgba(20,20,30,0.16), 0 2px 6px rgba(20,20,30,0.08), ${tokens.glassRimShadow}`
            : `0 12px 28px rgba(0,0,0,0.42), 0 2px 6px rgba(0,0,0,0.24), ${tokens.glassRimShadow}`,
        ["--tf-canvas" as any]: tokens.canvasBg,
        ["--tf-card" as any]: tokens.cardBg,
        ["--tf-border" as any]: tokens.border,
        ["--tf-accent" as any]: tokens.accent,
        ["--tf-accent-soft" as any]: tokens.accentSoft,
        ["--tf-muted" as any]: tokens.muted
      }}
    >
      <DoneStampFilterDefs />

      {settings.bgImage ? (
        <>
          <div
            className="absolute inset-0 bg-cover bg-center pointer-events-none"
            style={{ backgroundImage: `url("${settings.bgImage}")`, zIndex: 0 }}
          />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{ backgroundColor: hexToRgba(settings.bgColor, settings.bgOpacity / 100), zIndex: 1 }}
          />
        </>
      ) : (
        <>
          <div
            className="absolute inset-0 z-0 pointer-events-none"
            style={{ background: tokens.shellBg, opacity: tokens.shellOpacity }}
          />
          {tokens.ambientGlowCss !== "none" && (
            <div
              className="absolute inset-0 z-0 pointer-events-none"
              style={{ background: tokens.ambientGlowCss, opacity: tokens.shellOpacity }}
            />
          )}
          {tokens.frostGrainOpacity > 0 && (
            <div
              className="frost-grain absolute inset-0 z-0"
              style={{ opacity: tokens.frostGrainOpacity }}
            />
          )}
        </>
      )}

      {/* Native Resize Handles */}
      {isTauriRuntime() && !isMaximized && (
        <>
          <div onMouseDown={() => startNativeResize("West")} className="absolute top-10 bottom-3 left-0 w-1.5 z-40 cursor-ew-resize" />
          <div onMouseDown={() => startNativeResize("East")} className="absolute top-10 bottom-3 right-0 w-1.5 z-40 cursor-ew-resize" />
          <div onMouseDown={() => startNativeResize("South")} className="absolute left-3 right-3 bottom-0 h-1.5 z-40 cursor-ns-resize" />
          <div onMouseDown={() => startNativeResize("SouthEast")} className="absolute bottom-0 right-0 w-3.5 h-3.5 z-50 cursor-nwse-resize" />
          <div onMouseDown={() => startNativeResize("SouthWest")} className="absolute bottom-0 left-0 w-3.5 h-3.5 z-50 cursor-nesw-resize" />
        </>
      )}

      {/* Draggable Header Bar */}
      <header
        data-tauri-drag-region
        onDoubleClick={handleToggleMaximize}
        className="relative z-20 h-9 px-3 flex items-center justify-between gap-2 shrink-0 select-none font-ui"
        style={{
          background: `linear-gradient(180deg, ${settings.headerColor}, ${hexToRgba(settings.headerColor, 0.92)})`,
          color: headerIsLight ? "#151916" : "#f4f6f8"
        }}
      >
        <div data-tauri-drag-region className="flex items-center gap-1.5 min-w-0">
          <span
            data-tauri-drag-region
            className="text-[0.625rem] px-1.5 py-0.5 rounded bg-black/15 font-semibold shrink-0"
          >
            长任务
          </span>
          <span data-tauri-drag-region className="text-xs font-semibold truncate">
            {project?.title || "加载中…"}
          </span>
          <span data-tauri-drag-region className="text-[0.65625rem] opacity-80 tabular-nums shrink-0">
            {stats.percent}%
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => closeProjectWindow(projectId, true)}
            title="收回至主便签窗口的顶部标签页"
            className="icon-btn px-1.5 h-6 text-[0.65625rem] font-medium"
          >
            ↙ 收回标签
          </button>
          <button
            type="button"
            onClick={togglePin}
            title={pinned ? "当前：始终置顶" : "当前：未置顶"}
            className="icon-btn w-6 h-6"
            style={{ opacity: pinned ? 1 : 0.45 }}
          >
            <PinIcon size={13} />
          </button>
          {isTauriRuntime() && (
            <button
              type="button"
              onClick={handleToggleMaximize}
              title={isMaximized ? "还原小窗 (F11)" : "最大化全屏写作 (F11)"}
              className="icon-btn w-6 h-6"
            >
              {isMaximized ? <RestoreIcon size={11} /> : <MaximizeIcon size={11} />}
            </button>
          )}
          <button
            type="button"
            onClick={() => closeProjectWindow(projectId, false)}
            title="关闭此独立窗口（数据已自动保存在长任务标签中）"
            className="icon-btn w-6 h-6"
          >
            <CloseIcon size={12} />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main
        className="relative z-10 flex-1 overflow-y-auto fine-scroll px-3.5 py-3"
        style={{
          fontFamily: effectiveFontFamily,
          fontSize: `${effectiveNoteFontSize}px`,
          lineHeight: settings.lineHeight
        }}
      >
        {project ? (
          <ProjectView
            standalone
            flowNoteDir={flowNoteDir}
            project={project}
            settings={settings}
            bgIsLight={bgIsLight}
            headerIsLight={headerIsLight}
            uiScale={effectiveUiScale}
            onUpdateProject={handleUpdateProject}
            onToggleNotesFirstLineIndent={() => {
              const nextVal = !settings.notesFirstLineIndent;
              setSettings((prev) => ({ ...prev, notesFirstLineIndent: nextVal }));
              emitSettingsPatch({ notesFirstLineIndent: nextVal });
            }}
            onDeleteProject={async (id) => {
              const fpSlice = extractProjectFootprintSlice(footprintsRef.current, id);
              await deleteProject(id, project.title, fpSlice);
              await closeProjectWindow(id, false);
            }}
          />
        ) : (
          <div className="text-xs opacity-60 py-6 text-center font-ui">正在加载长任务数据…</div>
        )}
      </main>

      {/* Minimal Status Footer */}
      <footer
        className="relative z-10 h-7 px-3 flex items-center justify-between text-[0.65625rem] font-ui opacity-70 border-t border-current/10 shrink-0 select-none"
        style={{ backgroundColor: bgIsLight ? "rgba(0,0,0,0.03)" : "rgba(0,0,0,0.20)" }}
      >
        <span>独立长任务便签 · 不随周归档</span>
        <span>{statusText}</span>
      </footer>
    </div>
  );
};
