import {usePageScene} from "../useReadingScene";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  AppSettings,
  FontProfile,
  ProjectFootprintsMap,
  ProjectTask,
  TaskRunAttempt,
  TaskRunLedger,
  TaskRunStatus,
  TopicQueueLayout
} from "../types";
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
  listenInsertSnippetText,
  listenMaximizeChanged,
  listenProjectChanges,
  listenProjectDeleted,
  openSnippetsWindow,
  listenSettingsSync,
  listenTaskRunsChanges,
  loadAllProjects,
  loadFootprints,
  loadSettings,
  loadTaskRuns,
  loadUserCustomFonts,
  minimizeWindow,
  openInspirationWindow,
  openProjectWindow,
  saveFootprints,
  saveProject,
  adoptCommittedProject,
  saveTaskRuns,
  recordTaskMigration,
  startNativeResize,
  toggleMaximizeWindow
} from "../storage";
import { getTodayYMD, hexToRgba, isLightColor, normalizeLineIndents, stripHtml, uid } from "../utils";
import { normalizeSelectionSlice } from "../outlineDrag";
import { stripOriginTag } from "../dateParser";
import {
  computeProjectStats,
  computeTopicAggregateStats,
  isTopicProject,
  markdownToProject,
  nowProjectStamp,
  projectToMarkdown,
  resolveTopicColor
} from "../projectUtils";
import {
  extractProjectFootprintSlice,
  recordCrossDayLineRevisions,
  recordProjectDiffFootprints
} from "../projectFootprints";
import {
  deleteTaskRunAttemptFromLedger,
  recordTaskRunInLedger,
  updateTaskRunAttemptInLedger,
  type TaskRunAttemptEditPatch
} from "../taskStatusUtils";
import { getTopicActivity } from "../topicActivity";
import { pinNewCategoryTask } from "../topicQueueUtils";
import { DoneStampFilterDefs } from "./DoneStamp";
import { ProjectView } from "./ProjectView";
import { SmoothCaretController } from "./SmoothCaret";
import { SnippetClipboardPanel, useLastEditableInserter } from "./SnippetClipboardPanel";
import { ClipboardIcon, CloseIcon, MaximizeIcon, MinimizeIcon, PinIcon, RestoreIcon } from "./Icons";

interface ProjectWindowAppProps {
  projectId: string;
}

export const ProjectWindowApp: React.FC<ProjectWindowAppProps> = ({ projectId }) => {
  const [allProjects, setAllProjects] = useState<Record<string, ProjectTask>>({});
  const [boardJump,setBoardJump] = useState<{projectId:string;lineId:string;seq:number}|null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string>(projectId);
  const [footprints, setFootprints] = useState<ProjectFootprintsMap>({});
  const [taskRunLedger, setTaskRunLedger] = useState<TaskRunLedger>({ schemaVersion: 1, byLine: {} });
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [customFonts, setCustomFonts] = useState<FontProfile[]>([]);
  const [flowNoteDir, setFlowNoteDir] = useState("");
  const [pinned, setPinned] = useState(true);
  const [isMaximized, setIsMaximized] = useState(false);
  const [statusText, setStatusText] = useState("独立窗口");
  const [persistenceNotice,setPersistenceNotice]=useState<{message:string;path:string}|null>(null);
  useEffect(()=>{const onConflict=(event:Event)=>{const e=event as CustomEvent<{message:string;path:string}>;e.preventDefault();setPersistenceNotice(e.detail);setStatusText("保存冲突，未覆盖原记录");};window.addEventListener("flownote-persistence-conflict",onConflict);return()=>window.removeEventListener("flownote-persistence-conflict",onConflict);},[]);
  const [snippetsOpen, setSnippetsOpen] = useState(false);
  const [pendingSnippetDraft, setPendingSnippetDraft] = useState<string | null>(null);
  const [todayYMD, setTodayYMD] = useState<string>(() => getTodayYMD());

  const saveTimersRef = useRef<Map<string, number>>(new Map());
  const pendingProjectsRef = useRef<Map<string, ProjectTask>>(new Map());
  const selfSavedAtRef = useRef<Record<string, number>>({});
  const lastSelfContentRef = useRef<Record<string, string>>({});
  const footprintsRef = useRef<ProjectFootprintsMap>({});
  const footprintsDirtyRef = useRef<boolean>(false);
  const selfFootprintAtRef = useRef<number>(0);
  const taskRunLedgerRef = useRef<TaskRunLedger>(taskRunLedger);
  taskRunLedgerRef.current = taskRunLedger;
  const selfRunsAtRef = useRef<number>(0);
  const allProjectsRef = useRef<Record<string, ProjectTask>>({});
  allProjectsRef.current = allProjects;
  const activeProjectIdRef = useRef<string>(activeProjectId);
  activeProjectIdRef.current = activeProjectId;

  const insertAtLastEditable = useLastEditableInserter();
  const windowLabel = `proj-${projectId}`;

  // Reactive todayYMD across midnight
  useEffect(() => {
    const syncToday = () => {
      const live = getTodayYMD();
      setTodayYMD((prev) => (prev === live ? prev : live));
    };
    const id = window.setInterval(syncToday, 15_000);
    window.addEventListener("focus", syncToday);
    document.addEventListener("visibilitychange", syncToday);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", syncToday);
      document.removeEventListener("visibilitychange", syncToday);
    };
  }, []);

  const flushAllPendingSaves = useCallback(async () => {
    for (const timer of saveTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    saveTimersRef.current.clear();

    const dirtyList = Array.from(pendingProjectsRef.current.values());
    pendingProjectsRef.current.clear();

    for (const proj of dirtyList) {
      selfSavedAtRef.current[proj.id] = Date.now();
      lastSelfContentRef.current[proj.id] = projectToMarkdown(proj).trim();
      await saveProject(proj);
    }
    if (footprintsDirtyRef.current) {
      footprintsDirtyRef.current = false;
      selfFootprintAtRef.current = Date.now();
      await saveFootprints(footprintsRef.current);
    }
    if (dirtyList.length > 0) {
      setStatusText("已同步落盘");
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const [allProjs, loadedSettings, fonts, dir, loadedFp, loadedRuns] = await Promise.all([
        loadAllProjects(),
        loadSettings(),
        loadUserCustomFonts(),
        getFlowNoteDir(),
        loadFootprints(),
        loadTaskRuns()
      ]);
      if (!active) return;
      setAllProjects(allProjs);
      setSettings(loadedSettings);
      setCustomFonts(fonts);
      setFlowNoteDir(dir);
      footprintsRef.current = loadedFp;
      setFootprints(loadedFp);
      setTaskRunLedger(loadedRuns);
      for (const p of Object.values(allProjs)) {
        lastSelfContentRef.current[p.id] = projectToMarkdown(p).trim();
      }
      if (allProjs[projectId] && isTopicProject(allProjs[projectId])) {
        setStatusText("课题独立窗");
      } else {
        setStatusText("独立长任务窗");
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
      const [allProjs, fonts, loadedFp, loadedRuns] = await Promise.all([
        loadAllProjects(),
        loadUserCustomFonts(),
        loadFootprints(),
        loadTaskRuns()
      ]);
      setAllProjects(allProjs);
      setCustomFonts(fonts);
      footprintsRef.current = loadedFp;
      setFootprints(loadedFp);
      footprintsDirtyRef.current = false;
      setTaskRunLedger(loadedRuns);
    }).then((u) => u && cleanups.push(u));
    listenFootprintsChanges((nextFp) => {
      if (footprintsDirtyRef.current) return;
      footprintsRef.current = nextFp;
      setFootprints(nextFp);
    }).then((u) => u && cleanups.push(u));
    listenTaskRunsChanges((ledger) => {
      // The merged committed ledger is authoritative even immediately after another window write.
      setTaskRunLedger(ledger);
    }).then((u) => u && cleanups.push(u));
    listenMaximizeChanged(({ label, maximized }) => {
      if (label === windowLabel) setIsMaximized(maximized);
    }).then((u) => u && cleanups.push(u));
    listenProjectChanges(({ id, content }) => {
      const incomingTrimmed = (content || "").replace(/\r\n/g, "\n").trim();
      if (incomingTrimmed === lastSelfContentRef.current[id]) return;
      if (pendingProjectsRef.current.has(id)) return;
      const extVer = Date.now();
      const parsed = adoptCommittedProject(id,content);
      parsed.lines = parsed.lines.map((l) => ({ ...l, syncVersion: extVer }));
      lastSelfContentRef.current[id] = incomingTrimmed;
      setAllProjects((prev) => ({ ...prev, [id]: parsed }));
    }).then((u) => u && cleanups.push(u));
    listenProjectDeleted((id) => {
      if (id === projectId) {
        void closeProjectWindow(projectId, false);
        return;
      }
      setAllProjects((prev) => {
        if (!prev[id]) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (activeProjectIdRef.current === id) {
        setActiveProjectId(projectId);
      }
    }).then((u) => u && cleanups.push(u));
    return () => {
      cleanups.forEach((fn) => fn());
      void flushAllPendingSaves();
    };
  }, [projectId, windowLabel, flushAllPendingSaves]);

  // Flush pending saves on beforeunload / pagehide
  useEffect(() => {
    const onFlush = () => {
      void flushAllPendingSaves();
    };
    window.addEventListener("beforeunload", onFlush);
    window.addEventListener("pagehide", onFlush);
    return () => {
      window.removeEventListener("beforeunload", onFlush);
      window.removeEventListener("pagehide", onFlush);
    };
  }, [flushAllPendingSaves]);

  useEffect(() => {
    let unlistenInsert: (() => void) | null = null;
    listenInsertSnippetText((text) => {
      insertAtLastEditable(text);
    }).then((fn) => {
      unlistenInsert = fn;
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F11" && isTauriRuntime()) {
        e.preventDefault();
        toggleMaximizeWindow(windowLabel).then(setIsMaximized).catch(() => {});
      } else if (e.altKey && e.shiftKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        if (isTauriRuntime()) void openSnippetsWindow();
        else setSnippetsOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      unlistenInsert?.();
      window.removeEventListener("keydown", onKey);
    };
  }, [windowLabel, insertAtLastEditable]);

  const scheduleProjectSave = useCallback((next: ProjectTask) => {
    pendingProjectsRef.current.set(next.id, next);
    setStatusText("保存中…");
    const existingTimer = saveTimersRef.current.get(next.id);
    if (existingTimer) window.clearTimeout(existingTimer);
    const timer = window.setTimeout(async () => {
      saveTimersRef.current.delete(next.id);
      const latest = pendingProjectsRef.current.get(next.id) || next;
      pendingProjectsRef.current.delete(next.id);
      selfSavedAtRef.current[latest.id] = Date.now();
      lastSelfContentRef.current[latest.id] = projectToMarkdown(latest).trim();
      try{
        await saveProject(latest);
        if (footprintsDirtyRef.current) {
          footprintsDirtyRef.current = false;
          selfFootprintAtRef.current = Date.now();
          await saveFootprints(footprintsRef.current);
        }
        setStatusText("已同步落盘");
      }catch{setStatusText("保存冲突，未覆盖原记录");}
    }, 240);
    saveTimersRef.current.set(next.id, timer);
  }, []);

  const handleUpdateProjectById = useCallback(
    (targetId: string, updater: (prev: ProjectTask) => ProjectTask) => {
      setAllProjects((prevMap) => {
        const prev = prevMap[targetId];
        if (!prev) return prevMap;
        const next = updater(prev);
        if(next===prev)return prevMap;
        if(!isTauriRuntime()){
        const today = getTodayYMD();
        const nextFp = recordProjectDiffFootprints(
          prev,
          next,
          footprintsRef.current,
          today,
          nowProjectStamp()
        );
        if (nextFp !== footprintsRef.current) {
          footprintsRef.current = nextFp;
          footprintsDirtyRef.current = true;
          setFootprints(nextFp);
        }
        const nextLedger = recordCrossDayLineRevisions(
          prev,
          next,
          taskRunLedgerRef.current,
          today
        );
        if (nextLedger !== taskRunLedgerRef.current) {
          taskRunLedgerRef.current = nextLedger;
          setTaskRunLedger(nextLedger);
          selfRunsAtRef.current = Date.now();
          void saveTaskRuns(nextLedger);
        }
        }
        scheduleProjectSave(next);
        return { ...prevMap, [targetId]: next };
      });
    },
    [scheduleProjectSave]
  );

  const handleUpdateActiveProject = useCallback(
    (updater: (prev: ProjectTask) => ProjectTask) => {
      handleUpdateProjectById(activeProjectIdRef.current, updater);
    },
    [handleUpdateProjectById]
  );

  const handleOpenProjectInWindow = useCallback(
    (targetId: string) => {
      if (!allProjectsRef.current[targetId]) return;
      void flushAllPendingSaves();
      setActiveProjectId(targetId);
    },
    [flushAllPendingSaves]
  );

  const handleCreateTaskInTopic = useCallback(
    (topicId: string, queueId?: string) => {
      const stamp = nowProjectStamp();
      const newId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      const newTask: ProjectTask = {
        id: newId,
        title: "新建长任务",
        kind: "task",
        topicId,
        archived: false,
        createdAt: stamp,
        updatedAt: stamp,
        lines: [
          {
            id: uid(),
            type: "todo",
            done: false,
            doing: false,
            html: "",
            indent: 0,
            syncVersion: 1
          }
        ],
        logs: [],
        notes: ""
      };
      setAllProjects((prev) => ({ ...prev, [newId]: newTask }));
      selfSavedAtRef.current[newId] = Date.now();
      lastSelfContentRef.current[newId] = projectToMarkdown(newTask).trim();
      void saveProject(newTask);

      if (queueId) {
        const layouts = settings.topicQueueLayouts || {};
        const siblings = Object.values(allProjectsRef.current).filter(
          (p) => p.topicId === topicId && !p.archived && !isTopicProject(p)
        );
        const topicObj = allProjectsRef.current[topicId];
        const act = getTopicActivity(siblings, footprintsRef.current, getTodayYMD());
        const nextLayout = pinNewCategoryTask(
          siblings,
          layouts[topicId],
          resolveTopicColor(topicObj, settings.headerColor),
          newId,
          queueId,
          act
        );
        if (nextLayout) {
          const nextLayouts = { ...layouts, [topicId]: nextLayout };
          setSettings((prev) => ({ ...prev, topicQueueLayouts: nextLayouts }));
          emitSettingsPatch({ topicQueueLayouts: nextLayouts });
        }
      }
      setActiveProjectId(newId);
    },
    [settings.topicQueueLayouts, settings.headerColor]
  );

  const handleAssignTaskToTopic = useCallback(
    (taskId: string, topicId: string | null) => {
      handleUpdateProjectById(taskId, (prev) => ({
        ...prev,
        topicId: topicId || undefined,
        updatedAt: nowProjectStamp()
      }));
    },
    [handleUpdateProjectById]
  );

  const handleSetTopicColor = useCallback(
    (topicId: string, colorHex: string) => {
      handleUpdateProjectById(topicId, (prev) => ({
        ...prev,
        topicColor: colorHex,
        updatedAt: nowProjectStamp()
      }));
    },
    [handleUpdateProjectById]
  );

  const handleUpdateTopicQueueLayout = useCallback(
    (topicId: string, nextLayout: TopicQueueLayout) => {
      setSettings((prev) => {
        const nextLayouts = { ...(prev.topicQueueLayouts || {}), [topicId]: nextLayout };
        emitSettingsPatch({ topicQueueLayouts: nextLayouts });
        return { ...prev, topicQueueLayouts: nextLayouts };
      });
    },
    []
  );

  const handleRecordTaskRun = useCallback(
    (
      targetProjectId: string,
      lineId: string,
      patch: {
        jobId?: string;
        status: TaskRunStatus;
        summary?: string;
        receipt?: string;
      }
    ) => {
      const nowMs = Date.now();
      const nowStamp = nowProjectStamp();
      const today = getTodayYMD();
      const safeStatus: import("../types").TaskStatusKey =
        patch.status === "unknown" ? "not_started" : patch.status;
      setTaskRunLedger((prev) => {
        const res = recordTaskRunInLedger(
          prev,
          targetProjectId,
          lineId,
          {
            jobId: patch.jobId,
            status: safeStatus,
            summary: patch.summary,
            receipt: patch.receipt,
            source: "ui_click",
            attemptIdGenerator: () => `run_${uid()}`
          },
          nowStamp,
          nowMs,
          today, Object.values(allProjectsRef.current)
        );
        selfRunsAtRef.current = Date.now();
        void saveTaskRuns(res.nextLedger);
        return res.nextLedger;
      });
    },
    []
  );

  const handleUpdateTaskRun = useCallback(
    (
      targetProjectId: string,
      lineId: string,
      attemptId: string,
      patch: TaskRunAttemptEditPatch
    ) => {
      const nowStamp = nowProjectStamp();
      const nowMs = Date.now();
      setTaskRunLedger((prev) => {
        const res = updateTaskRunAttemptInLedger(
          prev,
          targetProjectId,
          lineId,
          attemptId,
          patch,
          nowStamp,
          nowMs, Object.values(allProjectsRef.current)
        );
        if (!res.changed) return prev;
        selfRunsAtRef.current = Date.now();
        void saveTaskRuns(res.nextLedger);
        return res.nextLedger;
      });
    },
    []
  );

  const handleDeleteTaskRun = useCallback(
    (targetProjectId: string, lineId: string, attemptId: string) => {
      setTaskRunLedger((prev) => {
        const res = deleteTaskRunAttemptFromLedger(prev, targetProjectId, lineId, attemptId,Object.values(allProjectsRef.current));
        if (!res.changed) return prev;
        selfRunsAtRef.current = Date.now();
        void saveTaskRuns(res.nextLedger);
        return res.nextLedger;
      });
    },
    []
  );

  const handleTransferToProject = useCallback(
    (
      sourceProjectId: string,
      selectedLines: import("../types").NoteLine[],
      targetProjectId: string | "__new__",
      keepOriginal: boolean
    ) => {
      if (selectedLines.length === 0) return;
      const stamp = nowProjectStamp();
      const normalized = normalizeSelectionSlice(selectedLines, keepOriginal).map((l) => {
        const migratedFrom = l.migratedFrom || `project:${sourceProjectId}`;
        return l.type !== "image" && stripHtml(l.html) !== ""
          ? { ...l, createdAt: l.createdAt || stamp, migratedFrom }
          : { ...l, migratedFrom };
      });
      let finalTargetId:string=targetProjectId;
      let finalTargetTitle=allProjectsRef.current[targetProjectId]?.title;
      if (targetProjectId === "__new__") {
        const first = normalized[0];
        const firstText =
          first && first.type !== "image" ? stripOriginTag(stripHtml(first.html)).trim() : "";
        const isSingleRootWithChildren =
          normalized.length > 1 &&
          first.type !== "image" &&
          (first.indent ?? 0) === 0 &&
          normalized.slice(1).every((l) => l.type !== "image" && (l.indent ?? 0) > 0);
        const title = firstText.slice(0, 32) || "长期任务清单";
        const initLines = isSingleRootWithChildren
          ? normalizeSelectionSlice(normalized.slice(1), false)
          : normalized;
        const newId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
        finalTargetId=newId;
        finalTargetTitle=title;
        const newProj: ProjectTask = {
          id: newId,
          title,
          kind: "task",
          createdAt: stamp,
          updatedAt: stamp,
          archived: false,
          lines: normalizeLineIndents(initLines),
          logs: [],
          notes: ""
        };
        setAllProjects((prev) => ({ ...prev, [newId]: newProj }));
        selfSavedAtRef.current[newId] = Date.now();
        lastSelfContentRef.current[newId] = projectToMarkdown(newProj).trim();
        void saveProject(newProj);
      } else {
        handleUpdateProjectById(targetProjectId, (prev) => ({
          ...prev,
          updatedAt: stamp,
          lines: normalizeLineIndents([...prev.lines, ...normalized])
        }));
      }
      if(!keepOriginal){
        const now=new Date();
        void recordTaskMigration({
          ts:now.toISOString(),epochMs:now.getTime(),
          action:targetProjectId==="__new__"?"promote_to_project":"move_to_project",
          sourceKind:"project",sourceId:sourceProjectId,sourceTitle:allProjectsRef.current[sourceProjectId]?.title,
          targetKind:"project",targetId:finalTargetId,targetTitle:finalTargetTitle,
          items:normalized.filter(l=>l.type==="image"||stripHtml(l.html).trim()!=="").map(l=>({
            id:l.id,text:l.type==="image"?"[图片] "+(l.name||""):stripOriginTag(stripHtml(l.html)).trim(),
            type:l.type,indent:l.indent??0,done:Boolean(l.done),...(l.doing?{doing:true}:{})
          }))
        });
      }
    },
    [handleUpdateProjectById]
  );

  const handleCloseWindow = async (focusInMain: boolean) => {
    await flushAllPendingSaves();
    await closeProjectWindow(projectId, focusInMain);
  };

  const togglePin = async () => {
    const next = !pinned;
    setPinned(next);
    if (isTauriRuntime()) {
      await getCurrentWindow().setAlwaysOnTop(next);
    }
  };

  const handleMinimize = async () => {
    if (!isTauriRuntime()) return;
    await flushAllPendingSaves();
    await minimizeWindow(windowLabel);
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
    () => buildEffectiveFontFamily(activeFont, settings.latinTimesNewRoman, settings.latinFontId),
    [activeFont, settings.latinTimesNewRoman, settings.latinFontId]
  );
  const unifiedUiFontFamily = useMemo(
    () => buildUnifiedUiFontFamily(activeFont, settings.latinTimesNewRoman, settings.latinFontId),
    [activeFont, settings.latinTimesNewRoman, settings.latinFontId]
  );

  const [windowWidth, setWindowWidth] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 780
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

  const projectList = useMemo(() => Object.values(allProjects), [allProjects]);
  const rootProject = allProjects[projectId] || null;
  const activeProject = allProjects[activeProjectId] || rootProject;
  const sceneMain=useRef<HTMLElement>(null);
  usePageScene(sceneMain,flowNoteDir,activeProject?"page:"+activeProject.id:"",boardJump?.projectId===activeProjectId);
  useEffect(()=>{if(boardJump && boardJump.projectId!==activeProjectId)setBoardJump(null);},[activeProjectId,boardJump]);
  const isTopicWindow = isTopicProject(rootProject);
  const isViewingChildInTopic = Boolean(
    isTopicWindow && rootProject && activeProject && activeProject.id !== rootProject.id
  );
  const topicChildTasks = useMemo(() => {
    if (!rootProject || !isTopicWindow) return [];
    return projectList.filter((p) => !isTopicProject(p) && p.topicId === rootProject.id);
  }, [projectList, rootProject, isTopicWindow]);

  const categoryActivity = useMemo(
    () => (isTopicWindow ? getTopicActivity(topicChildTasks, footprints, todayYMD) : undefined),
    [isTopicWindow, topicChildTasks, footprints, todayYMD]
  );

  const headerStats = useMemo(() => {
    if (!activeProject) return { percent: 0 };
    if (isTopicProject(activeProject)) {
      const children = projectList.filter(
        (p) => !isTopicProject(p) && p.topicId === activeProject.id
      );
      return computeTopicAggregateStats(activeProject, children);
    }
    return computeProjectStats(activeProject.lines || []);
  }, [activeProject, projectList]);

  const topicAccentColor =
    isTopicWindow && rootProject ? resolveTopicColor(rootProject, settings.headerColor) : settings.headerColor;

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
      <SmoothCaretController
        enabled={settings.smoothCaret !== false}
        accentColor={settings.headerColor}
      />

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

      {/* Draggable Header Bar (blends seamlessly into outer shell — matches main window v2.11 design system) */}
      <header
        data-tauri-drag-region
        onDoubleClick={handleToggleMaximize}
        className="relative z-20 h-9 px-3 flex items-center justify-between gap-2 shrink-0 select-none font-ui border-b"
        style={{
          background: "transparent",
          borderColor: tokens.border,
          color: effectiveTextColor
        }}
      >
        <div data-tauri-drag-region className="flex items-center gap-1.5 min-w-0">
          {isViewingChildInTopic && rootProject ? (
            <button
              type="button"
              onClick={() => handleOpenProjectInWindow(rootProject.id)}
              title={`返回课题「${rootProject.title}」总览`}
              className="px-1.5 py-0.5 rounded-[6px] border border-current/15 hover:bg-current/8 text-[0.65625rem] font-semibold cursor-pointer shrink-0 transition-colors"
            >
              ← 课题
            </button>
          ) : (
            <span
              data-tauri-drag-region
              className="text-[0.625rem] px-1.5 py-0.5 rounded-[5px] font-semibold shrink-0 inline-flex items-center gap-1"
              style={{
                backgroundColor: hexToRgba(topicAccentColor, bgIsLight ? 0.13 : 0.22),
                color: topicAccentColor
              }}
            >
              {isTopicWindow && (
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: topicAccentColor }}
                />
              )}
              {isTopicWindow ? "课题" : "长任务"}
            </span>
          )}
          <span data-tauri-drag-region className="text-xs font-semibold truncate font-content">
            {activeProject?.title || "加载中…"}
          </span>
          <span data-tauri-drag-region className="text-[0.65625rem] opacity-65 tabular-nums shrink-0">
            {headerStats.percent}%
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleCloseWindow(true)}
            title="收回至主便签窗口的顶部标签页"
            className="icon-btn px-1.5 h-6 text-[0.65625rem] font-medium"
          >
            ↙ 收回标签
          </button>
          <button
            type="button"
            onClick={() => {
              if (isTauriRuntime()) void openSnippetsWindow();
              else setSnippetsOpen((v) => !v);
            }}
            title="常用片段与剪贴板 (Alt+Shift+C，独立窗口可跨屏)"
            className="icon-btn w-6 h-6"
            style={{ opacity: snippetsOpen ? 1 : 0.78 }}
          >
            <ClipboardIcon size={13} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (isTauriRuntime()) void openInspirationWindow();
            }}
            title="灵感池 Inspiration Pool (独立悬浮窗可跨屏)"
            className="icon-btn w-6 h-6"
            style={{ opacity: 0.85 }}
          >
            <span className="text-[0.8rem] leading-none">✦</span>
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
              onClick={handleMinimize}
              title="最小化到任务栏"
              className="icon-btn w-6 h-6"
            >
              <MinimizeIcon size={11} />
            </button>
          )}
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
            onClick={() => void handleCloseWindow(false)}
            title="关闭此独立窗口（数据已自动保存）"
            className="icon-btn w-6 h-6"
          >
            <CloseIcon size={12} />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main ref={sceneMain}
        className="relative z-10 flex-1 overflow-y-auto fine-scroll px-3.5 py-3"
        style={{
          fontFamily: effectiveFontFamily,
          fontSize: `${effectiveNoteFontSize}px`,
          lineHeight: settings.lineHeight
        }}
      >
        {activeProject ? (
          <ProjectView
            standalone
            flowNoteDir={flowNoteDir}
            project={activeProject}
            allProjects={projectList}
            categoryActivity={categoryActivity}
            todayYMD={todayYMD}
            settings={settings}
            bgIsLight={bgIsLight}
            headerIsLight={headerIsLight}
            uiScale={effectiveUiScale}
            taskRunsByLine={taskRunLedger.byLine}
            onRecordTaskRun={(lineId, patch) =>
              handleRecordTaskRun(activeProject.id, lineId, patch)
            }
            onUpdateTaskRun={(lineId, attemptId, patch) =>
              handleUpdateTaskRun(activeProject.id, lineId, attemptId, patch)
            }
            onDeleteTaskRun={(lineId, attemptId) =>
              handleDeleteTaskRun(activeProject.id, lineId, attemptId)
            }
            onTransferToProject={(selLines, targetPid, keepOrig) =>
              handleTransferToProject(activeProject.id, selLines, targetPid, keepOrig)
            }
            onUpdateProject={handleUpdateActiveProject}
            onOpenProject={handleOpenProjectInWindow}
            jumpTargetSignal={boardJump?.projectId===activeProjectId?boardJump:null}
            onBoardLine={(projectId,lineId)=>{
              handleOpenProjectInWindow(projectId);
              setBoardJump(prev=>({projectId,lineId,seq:(prev?.seq??0)+1}));
            }}
            onCreateTaskInTopic={handleCreateTaskInTopic}
            onAssignTaskToTopic={handleAssignTaskToTopic}
            onSetTopicColor={handleSetTopicColor}
            onUpdateTopicQueueLayout={handleUpdateTopicQueueLayout}
            onDetachWindow={(id) => {
              void openProjectWindow(id);
            }}
            onToggleNotesFirstLineIndent={() => {
              const nextVal = !settings.notesFirstLineIndent;
              setSettings((prev) => ({ ...prev, notesFirstLineIndent: nextVal }));
              emitSettingsPatch({ notesFirstLineIndent: nextVal });
            }}
            onSplitRatioChange={(ratio) => {
              setSettings((prev) => ({ ...prev, notesSplitRatio: ratio }));
              emitSettingsPatch({ notesSplitRatio: ratio });
            }}
            onUpdateCollapsedParents={(pid, serializedMap) => {
              const nextAll = { ...(settings.collapsedProjectParents || {}) };
              if (Object.keys(serializedMap).length === 0) {
                delete nextAll[pid];
              } else {
                nextAll[pid] = serializedMap;
              }
              setSettings((prev) => ({ ...prev, collapsedProjectParents: nextAll }));
              emitSettingsPatch({ collapsedProjectParents: nextAll });
            }}
            onSaveSnippet={(text) => {
              setPendingSnippetDraft(text);
              setSnippetsOpen(true);
            }}
            onDeleteProject={async (id) => {
              const target = allProjectsRef.current[id];
              const fpSlice = extractProjectFootprintSlice(footprintsRef.current, id);
              await deleteProject(id, target?.title || "", fpSlice);
              if (id === projectId) {
                await closeProjectWindow(id, false);
              } else {
                setAllProjects((prev) => {
                  const next = { ...prev };
                  delete next[id];
                  return next;
                });
                setActiveProjectId(projectId);
              }
            }}
          />
        ) : (
          <div className="text-xs opacity-60 py-6 text-center font-ui">正在加载数据…</div>
        )}
      </main>

      <SnippetClipboardPanel
        open={snippetsOpen}
        onClose={() => setSnippetsOpen(false)}
        accentColor={settings.headerColor}
        bgIsLight={bgIsLight}
        onInsertText={(text) => {
          insertAtLastEditable(text);
        }}
        pendingDraftText={pendingSnippetDraft}
        onClearPendingDraft={() => setPendingSnippetDraft(null)}
      />

      {/* Minimal Status Footer */}
      {persistenceNotice && <div role="alert" className="mx-2 my-1 px-2 py-1 rounded text-[0.6875rem] bg-amber-100/90 text-amber-950 border border-amber-300 flex flex-wrap gap-1 items-center" title={persistenceNotice.message}><span className="flex-1 min-w-0 break-words">保存冲突：原记录未覆盖。{persistenceNotice.path?"待处理副本："+persistenceNotice.path:"恢复副本未建立，请保持窗口并复制修改。"}</span><button type="button" className="px-1 rounded border border-amber-400" onClick={()=>setPersistenceNotice(null)}>知道了</button></div>}
      <footer
        className="relative z-10 h-7 px-3 flex items-center justify-between text-[0.65625rem] font-ui opacity-70 border-t border-current/10 shrink-0 select-none"
        style={{ backgroundColor: bgIsLight ? "rgba(0,0,0,0.03)" : "rgba(0,0,0,0.20)" }}
      >
        <span>
          {isTopicWindow
            ? isViewingChildInTopic && rootProject
              ? `课题「${rootProject.title}」独立窗 · 点击左上角可返回总览`
              : `课题独立窗 · 共 ${topicChildTasks.length} 个长任务 · 点击卡片即可在窗内切换`
            : "独立长任务便签 · 不随周归档"}
        </span>
        <span>{statusText}</span>
      </footer>
    </div>
  );
};
