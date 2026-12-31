import {clampSidebarWidthPx} from "./sidebarWidthUtils";
import {resolveWorkspacePresentation} from "./layoutHarmonyUtils";
import {usePageScene} from "./useReadingScene";
import { planCarryOver } from "./bulkCarry";
import { readCommittedProject, adoptCommittedProject, adoptDayBaseline, captureDayBaseline, type PersistenceConflictDetail } from "./storage";
import { executeCrossDateMove, prepareCrossDateTarget, matchesCrossDateOperation, type CrossDateOperation } from "./crossDateMove";
import { ancestorIds, buildSearchHits, validateSearchHit, searchLocationParts, previewSearchText, revealSearchElement, type SearchHit, type SearchJump, type NoteSearchJump } from "./searchNavigation";
import { serializeDayFile as serializeDayForSync } from "./utils";
import type { BaseRef } from "./concurrentMerge";
import { outlineJobId, TASK_STATUS_SPECS } from "./taskStatusUtils";
import { useDayStatusWheel } from "./components/useDayStatusWheel";
import { RadialStatusPicker } from "./components/RadialStatusPicker";
import { isFormatCapsuleEditableTarget, resolveEffectiveNavChrome } from "./layoutHarmonyUtils";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  MAX_INDENT,
  type AppSettings,
  type DockedSide,
  type FontProfile,
  type LineType,
  type NoteLine,
  type NumberStyle,
  type ProjectFootprintsMap,
  type ProjectTask,
  type TaskMigrationItem,
  type TaskMigrationRecord,
  type TaskRunAttempt,
  type TaskRunLedger,
  type TaskRunStatus
} from "./types";
import { computeOrderedLineNumbers, formatOrderedMarker, inferSiblingTemplate } from "./numberStyles";
import { type CaretPlacementOptions, placeCaretInEditable } from "./caretUtils";
import {
  BUILTIN_FONTS,
  TEXT_SWATCHES,
  buildClockFontFamily,
  buildEffectiveFontFamily,
  buildUnifiedUiFontFamily,
  computeEffectiveNoteFontSize,
  computeEffectiveUiScale,
  getCuratedThemeTokens
} from "./themes";
import { AppSidebar } from "./components/AppSidebar";
import {
  DEFAULT_SETTINGS,
  deleteProject,
  dockWindowToEdge,
  emitSelectionState,
  emitSettingsSync,
  ensureDailyBackup,
  getFlowNoteDir,
  type UpdateCheckResult,
  checkGithubUpdate,
  closeAppearanceWindow,
  downloadAndInstallUpdate,
  hideWindowToTray,
  listenDataDirChanged,
  listenDemoWorkspaceAction,
  listenUpdateProgress,
  openExternalUrl,
  isTauriRuntime,
  listenAppearanceBusy,
  listenAppearanceReady,
  listenAppearanceVisibility,
  listenApplySelectionColor,
  listenClearSelection,
  listenDockStateChanges,
  listenExternalNoteChanges,
  listenFocusProjectTab,
  listenFootprintsChanges,
  listenMaximizeChanged,
  listenProjectChanges,
  listenExternalSettingsFileChange,
  listenProjectDeleted,
  listenSettingsPatch,
  listenTaskRunsChanges,
  listenWindowMorph,
  type WindowMorphKind,
  loadAllDayData,
  loadAllProjects,
  loadFootprints,
  loadSettings,
  applySettingsPatch,
  settingsConflictResolved,
  loadTaskRuns,
  loadUserCustomFonts,
  minimizeWindow,
  openAppearanceWindow,
  openDataFolder,
  openProjectWindow,
  peekDockedWindow,
  recordTaskMigration,
  resolveAssetUrl,
  saveDayNote,
  retryDayConflict,
  saveFootprints,
  saveImageAsset,
  saveProject,
  saveSettings,
  saveTaskRuns,
  sendDesktopNotification,
  setEdgeAutoFoldEnabled,
  setWindowAlwaysOnTop,
  startNativeResize,
  toggleAppearanceWindow,
  toggleMaximizeWindow,
  undockWindow,
  unpeekDockedWindow
} from "./storage";
import {
  selectCustomAiProfile,
  switchAiProvider,
  type ReadyAiProfileItem
} from "./aiApiUtils";
import {
  applyColorToElementRange,
  getSelectionInElement,
  type SavedTextSelection
} from "./inlineFormat";
import {
  SIDEBAR_WIDTH_PRESET_PX,
  computeRubberBandSidebarWidth,
  matchSidebarWidthPreset,
  resolveSidebarWidthPx,
  stepSpringSidebarWidth
} from "./sidebarWidthUtils";
import {
  TOPIC_COLOR_PALETTE,
  computeProjectStats,
  computeTopicAggregateStats,
  cycleTodoLineState,
  importMarkdownAsProject,
  isTopicProject,
  markdownToProject,
  nowProjectStamp,
  projectToMarkdown,
  projectUid,
  resolveTopicColor
} from "./projectUtils";
import {
  buildDayProjectFootprintGroups,
  extractProjectFootprintSlice,
  recordCrossDayLineRevisions,
  recordProjectDiffFootprints,
  removeProjectFromFootprints
} from "./projectFootprints";
import {
  collectRolledUpParentChanges,
  deleteTaskRunAttemptFromLedger,
  recordTaskRunInLedger,
  resolveLineTaskStatus,
  rollupParentTaskStatuses,
  applyExplicitOutlineStatus,
  shouldSyncOutlineObservation,
  findTaskRunLedgerKey,
  updateTaskRunAttemptInLedger,
  type TaskRunAttemptEditPatch
} from "./taskStatusUtils";
import { getTopicActivity } from "./topicActivity";
import { pinNewCategoryTask, resolveEffectiveTopicQueues } from "./topicQueueUtils";
import { changedSidebarPins, orderedSidebarTasks, pinRank, type PinAction } from "./sidebarTaskOrder";
import { DEMO_PROJECT_IDS, buildDemoWorkspace, hasDemoWorkspace } from "./demoWorkspace";
import {
  applySameListDrop,
  collectRowKeyRange,
  computeDesiredIndentFromDrag,
  computeListDropPlacement,
  findClosestRowKeyByY,
  getDragSliceRange,
  moveBlockByKeyboard,
  normalizeSelectionSlice,
  removeDragSlice,
  shiftSliceToIndent,
  type DropPlacement
} from "./outlineDrag";
import {
  WEEKDAYS_SHORT,
  computeArchivedWeeks,
  copyTextToClipboard,
  dayHasContent,
  extractAfterColonText,
  extractCopyableSnippet,
  getTodayYMD,
  getWeekRange,
  hexToRgba,
  isLightColor,
  linesToMarkdown,
  normalizeLineIndents,
  parseDayFile,
  parseYMD,
  resolveRowCopyText,
  shortMD,
  stripHtml,
  uid
} from "./utils";
import { ProjectBarContextMenu } from "./components/ProjectBarContextMenu";
import { TopicHoverDrawer } from "./components/TopicHoverDrawer";
import {
  collectUpcomingEvents,
  formatMoveBadgeLabel,
  formatOriginValue,
  parseNoteLineSchedule,
  freezeScheduleOnMove,
  freezeScheduleGroup,
  stripOriginTag,
  type UpcomingEvent
} from "./dateParser";
import {
  ArchiveIcon,
  CalendarIcon,
  CheckSquareIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClipboardIcon,
  CloseIcon,
  DockRightIcon,
  DownloadIcon,
  ImageIcon,
  ImportFileIcon,
  IndentDecreaseIcon,
  IndentIncreaseIcon,
  JournalIcon,
  ListIcon,
  MaximizeIcon,
  MinimizeIcon,
  MoreHorizontalIcon,
  PinIcon,
  PlusIcon,
  RestoreIcon,
  SearchIcon,
  SettingsIcon,
  TimelineGridIcon
} from "./components/Icons";
import { CalendarPopover } from "./components/CalendarPopover";
import { AppearancePopover } from "./components/AppearancePopover";
const ExportModal = React.lazy(() =>
  import("./components/ExportModal").then((m) => ({ default: m.ExportModal }))
);
import { EditableLine } from "./components/EditableLine";
import { DoneStamp, DoneStampFilterDefs, DoneTimeStamp } from "./components/DoneStamp";
import { OriginStamp } from "./components/OriginStamp";
import { TriStateCheckbox } from "./components/TriStateCheckbox";
import { ProjectView } from "./components/ProjectView";
import { DailyProjectFootprintCard } from "./components/DailyProjectFootprintCard";
import {
  DragGrip,
  NotionDragOverlay,
  type ActiveDragVisualState
} from "./components/DragOverlay";
import {
  OutlineFoldChevron,
  OutlineRowTreeGuides,
  computeOutlineTree,
  getMarkerLeftPx,
  resolveTreeThreadColor
} from "./components/OutlineTreeGuides";
import { SelectionActionBar } from "./components/SelectionActionBar";
import { HeaderGeoClock, formatCompactHM, formatCoordPair } from "./components/HeaderGeoClock";
import { DailyNotesView } from "./components/DailyNotesView";
const TimelineOverviewView = React.lazy(() =>
  import("./components/TimelineOverviewView").then((m) => ({ default: m.TimelineOverviewView }))
);
import { ContextMenu, type ContextMenuItem } from "./components/ContextMenu";
import {
  LineMemoBadge,
  LineMemoCard,
  LineMemoFocusModal,
  LineMemoSnippet,
  type LineMemoPatch
} from "./components/LineMemoControls";
import { SmoothCaretController } from "./components/SmoothCaret";
import { SnippetClipboardPanel, useLastEditableInserter } from "./components/SnippetClipboardPanel";
import { InspirationPoolPanel } from "./components/InspirationPoolPanel";
import { InspirationReminderModal } from "./components/InspirationReminderModal";
import {
  computeInspirationDigest,
  evaluateDailyInspirationTrigger,
  findNewlyDueInspirationItems
} from "./inspirationUtils";
import { buildOutlineBreadcrumb } from "./lineMemoUtils";
import {
  getAppVersion,
  listenFocusProject,
  listenInsertSnippetText,
  listenInspirationChanges,
  loadInspirationPool,
  openInspirationWindow,
  openSnippetsWindow,
  saveInspirationPool
} from "./storage";
import { ScopedUndoManager } from "./undoHistory";
import { UndoRedoToolbar } from "./components/UndoRedoToolbar";
import { getReleaseNotesForVersion } from "./releaseNotes";
import { NewVersionPromptModal, WhatsNewModal } from "./components/UpdateNotificationModal";

export default function App() {
  const [todayYMD, setTodayYMD] = useState<string>(() => getTodayYMD());
  const todayYMDRef = useRef<string>(todayYMD);
  todayYMDRef.current = todayYMD;
  const [notes, setNotes] = useState<Record<string, NoteLine[]>>({});
  const [dailyNotes, setDailyNotes] = useState<Record<string, string>>({});
  const [selectedDailyNoteYmd, setSelectedDailyNoteYmd] = useState(() => getTodayYMD());
  const [snippetsOpen, setSnippetsOpen] = useState(false);
  const [pendingSnippetDraft, setPendingSnippetDraft] = useState<string | null>(null);
  const [inspirationItems, setInspirationItems] = useState<import("./types").InspirationItem[]>([]);
  const inspirationItemsRef = useRef<import("./types").InspirationItem[]>(inspirationItems);
  inspirationItemsRef.current = inspirationItems;
  const [inspirationLoaded, setInspirationLoaded] = useState(false);
  const [inspirationOpen, setInspirationOpen] = useState(false);
  const [pendingInspirationDraft, setPendingInspirationDraft] = useState<string | null>(null);
  const [inspirationReminderReason, setInspirationReminderReason] = useState<
    "first_open" | "fixed_time" | "due" | "manual" | null
  >(null);
  const [updatePromptDismissed, setUpdatePromptDismissed] = useState(false);
  const [whatsNewVersion, setWhatsNewVersion] = useState<string | null>(null);
  const weeklyUndoMgrRef = useRef<ScopedUndoManager | null>(null);
  if (!weeklyUndoMgrRef.current) weeklyUndoMgrRef.current = new ScopedUndoManager();
  const [, setWeeklyUndoTick] = useState(0);
  const [taskRunLedger, setTaskRunLedger] = useState<TaskRunLedger>({ schemaVersion: 1, byLine: {} });
  const taskRunLedgerRef = useRef<TaskRunLedger>(taskRunLedger);
  taskRunLedgerRef.current = taskRunLedger;
  const selfRunsAtRef = useRef<number>(0);
  const insertAtLastEditable = useLastEditableInserter();
  const [footerFocusRegion, setFooterFocusRegion] = useState<"outline" | "notes">("outline");
  const footerFocusRegionRef = useRef<"outline" | "notes">("outline");
  footerFocusRegionRef.current = footerFocusRegion;
  const [formatBarActive, setFormatBarActive] = useState(false);
  const formatBarBlurTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearBlurTimer = () => {
      if (formatBarBlurTimerRef.current !== null) {
        window.clearTimeout(formatBarBlurTimerRef.current);
        formatBarBlurTimerRef.current = null;
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.closest !== "function") return;
      if (target.closest('[data-fn-notes-editor="true"]')) {
        setFooterFocusRegion("notes");
      } else if (
        target.closest("[data-outline-row-id]") ||
        target.closest("[data-line-id]") ||
        target.closest('[contenteditable="true"]')
      ) {
        setFooterFocusRegion("outline");
      }
      if (isFormatCapsuleEditableTarget(target)) {
        clearBlurTimer();
        setFormatBarActive(true);
      } else {
        clearBlurTimer();
        formatBarBlurTimerRef.current = window.setTimeout(() => {
          const cur = document.activeElement as HTMLElement | null;
          if (!isFormatCapsuleEditableTarget(cur)) {
            setFormatBarActive(false);
          }
        }, 120);
      }
    };
    const onFocusOut = () => {
      clearBlurTimer();
      formatBarBlurTimerRef.current = window.setTimeout(() => {
        const cur = document.activeElement as HTMLElement | null;
        if (!isFormatCapsuleEditableTarget(cur)) {
          setFormatBarActive(false);
        }
      }, 150);
    };
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    return () => {
      clearBlurTimer();
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
    };
  }, []);

  const dispatchNotesFormatIfFocused = useCallback((cmd: string): boolean => {
    const activeEl = document.activeElement as HTMLElement | null;
    const activeInNotes = Boolean(
      activeEl && typeof activeEl.closest === "function" && activeEl.closest('[data-fn-notes-editor="true"]')
    );
    if (!activeInNotes && footerFocusRegionRef.current !== "notes") return false;
    const detail = { cmd, handled: false };
    window.dispatchEvent(new CustomEvent("flownote:notes-format-cmd", { detail }));
    return detail.handled;
  }, []);

  const openSnippets = useCallback((draftText?: string | null) => {
    if (isTauriRuntime()) {
      void openSnippetsWindow(draftText);
    } else {
      if (draftText) setPendingSnippetDraft(draftText);
      setSnippetsOpen((v) => (draftText ? true : !v));
    }
  }, []);

  const openInspiration = useCallback((draftText?: string | null) => {
    if (isTauriRuntime()) {
      void openInspirationWindow(draftText);
    } else {
      if (draftText) setPendingInspirationDraft(draftText);
      setInspirationOpen((v) => (draftText ? true : !v));
    }
  }, []);

  const updateInspirationItems = useCallback((next: import("./types").InspirationItem[]) => {
    const previous=inspirationItemsRef.current;
    inspirationItemsRef.current = next;
    setInspirationItems(next);
    void saveInspirationPool(next,previous);
  }, []);
  const [isMaximized, setIsMaximized] = useState(false);
  const [winMorphClass, setWinMorphClass] = useState<string>("");
  const winMorphTimerRef = useRef<number | null>(null);
  const winMorphRafRef = useRef<number | null>(null);
  const triggerWindowMorph = useCallback((kind: WindowMorphKind) => {
    const cls =
      kind === "restore"
        ? "tf-win-restore"
        : kind === "maximize"
          ? "tf-win-maximize"
          : kind === "float"
            ? "tf-win-float"
            : kind === "undock"
              ? "tf-win-undock"
              : "tf-win-peek";
    if (winMorphTimerRef.current !== null) {
      window.clearTimeout(winMorphTimerRef.current);
      winMorphTimerRef.current = null;
    }
    if (winMorphRafRef.current !== null) {
      window.cancelAnimationFrame(winMorphRafRef.current);
      winMorphRafRef.current = null;
    }
    // Clear first so consecutive transitions cleanly re-trigger the CSS keyframe without remounting React
    setWinMorphClass("");
    winMorphRafRef.current = window.requestAnimationFrame(() => {
      winMorphRafRef.current = null;
      setWinMorphClass(cls);
      winMorphTimerRef.current = window.setTimeout(() => {
        winMorphTimerRef.current = null;
        setWinMorphClass("");
      }, 320);
    });
  }, []);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [userFonts, setUserFonts] = useState<FontProfile[]>([]);
  const [flowNoteDir, setFlowNoteDir] = useState("~/Timeflow");
  const [loaded, setLoaded] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);
  const [activeDay, setActiveDay] = useState(todayYMD);
  const [activeLineId, setActiveLineId] = useState<string | null>(null);
  const [popover, setPopover] = useState<"calendar" | "appearance" | "more" | null>(null);
  const [windowWidth, setWindowWidth] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 800
  );
  const workspaceShellRef = useRef<HTMLDivElement>(null);
  const sidebarWidthBadgeRef = useRef<HTMLDivElement>(null);
  const sidebarSpringClearTimerRef = useRef<number | null>(null);
  const [geoOpenTick, setGeoOpenTick] = useState(0);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSearchKey,setSelectedSearchKey]=useState("");
  const searchResultsRef=useRef<HTMLDivElement>(null);
  const searchScrollRef=useRef(0);
  const focusSearchReturn=useRef(false);
  const carryBusy=useRef(false);
  const [carryBusyUi,setCarryBusyUi]=useState(false);
  const [searchJump, setSearchJump] = useState<SearchJump | null>(null);
  const searchSeq = useRef(0);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const searchNoticeTimer = useRef<number | undefined>(undefined);
  const onSearchMiss = useCallback(() => {
    setSearchNotice("这条内容已变化或暂时无法定位，请重新搜索。");
    window.clearTimeout(searchNoticeTimer.current);
    searchNoticeTimer.current = window.setTimeout(() => setSearchNotice(null), 4800);
  }, []);
  useEffect(() => () => window.clearTimeout(searchNoticeTimer.current), []);
  const [showExport, setShowExport] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgressMsg, setUpdateProgressMsg] = useState<string | null>(null);
  const [updateInstallErr, setUpdateInstallErr] = useState<string | null>(null);
  const [welcomeDismissed, setWelcomeDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("timeflow:welcome-dismissed") === "1";
    } catch {
      return false;
    }
  });
  const weeklyUndoRef = useRef<Array<{ ymd: string; lines: NoteLine[] }>>([]);
  const weeklyRedoRef = useRef<Array<{ ymd: string; lines: NoteLine[] }>>([]);
  const lastWeeklyStructuralAtRef = useRef<number>(0);
  const lastWeeklyTypingAtRef = useRef<number>(0);
  const [statusText, setStatusText] = useState("已保存");
  const [persistenceNotice, setPersistenceNotice] = useState<Partial<PersistenceConflictDetail> & { message: string; path: string } | null>(null);
  const [conflictDiffOpen, setConflictDiffOpen] = useState(false);
  // A resolved/dismissed conflict must not leave a stale status-dot or toast.
  useEffect(() => {
    if (!persistenceNotice) setStatusText((current) => current.startsWith("保存冲突") ? "已就绪" : current);
  }, [persistenceNotice]);
  useEffect(() => {
    const onConflict = (event: Event) => {
      const e = event as CustomEvent<Partial<PersistenceConflictDetail> & { message: string; path: string }>;
      e.preventDefault();
      setPersistenceNotice(e.detail);
      setStatusText(e.detail.count && e.detail.count > 1 ? `保存冲突（${e.detail.count}次），未覆盖原记录` : "保存冲突，未覆盖原记录");
    };
    window.addEventListener("flownote-persistence-conflict", onConflict);
    return () => window.removeEventListener("flownote-persistence-conflict", onConflict);
  }, []);
  const [flashedDay, setFlashedDay] = useState<string | null>(null);
  const [upcomingCollapsed, setUpcomingCollapsed] = useState(false);
  const [collapsedParents, setCollapsedParents] = useState<Record<string, boolean>>({});
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [activeReminder, setActiveReminder] = useState<UpcomingEvent | null>(null);
  const [dockState, setDockState] = useState<{ dockedSide: DockedSide; peeking: boolean }>({
    dockedSide: null,
    peeking: false
  });
  const [savedSelection, setSavedSelection] = useState<SavedTextSelection | null>(null);
  const [showQuickColorBar, setShowQuickColorBar] = useState(false);
  const paletteLeaveTimer = useRef<number | undefined>(undefined);
  const clearPaletteTimer = () => window.clearTimeout(paletteLeaveTimer.current);
  const hoverPalette = () => { clearPaletteTimer(); setShowQuickColorBar(true); };
  const leavePalette = () => { clearPaletteTimer(); paletteLeaveTimer.current = window.setTimeout(() => setShowQuickColorBar(false), 320); };
  useEffect(() => () => window.clearTimeout(paletteLeaveTimer.current), []);
  const [lastInlineColor, setLastInlineColor] = useState("#b84336");
  const [projects, setProjects] = useState<Record<string, ProjectTask>>({});
  const [footprints, setFootprints] = useState<ProjectFootprintsMap>({});
  const [projectJumpSignal, setProjectJumpSignal] = useState<{
    projectId: string;
    lineId?: string;
    focusNotes?: boolean;
    seq: number;
  } | null>(null);
  const [activePageTab, setActivePageTab] = useState<string>("weekly");
  const dayWheel = useDayStatusWheel(activePageTab);
  const [showArchivedProjects, setShowArchivedProjects] = useState(false);
  const [weeklyDrag, setWeeklyDrag] = useState<{
    sourceYmd: string;
    rootLineId: string;
    singleOnly: boolean;
    visual: ActiveDragVisualState;
  } | null>(null);
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [keepOriginalOnTransfer, setKeepOriginalOnTransfer] = useState(false);
  const [weeklyRowContextMenu, setWeeklyRowContextMenu] = useState<{
    x: number;
    y: number;
    targetKeys: string[];
    expandedKeys: string[];
  } | null>(null);
  const [projectTabContextMenu, setProjectTabContextMenu] = useState<{
    x: number;
    y: number;
    projectId: string | null;
  } | null>(null);
  const [copiedWeeklyRowId, setCopiedWeeklyRowId] = useState<string | null>(null);
  const copiedWeeklyTimerRef = useRef<number | null>(null);
  const [weeklyExpandedMemoKeys, setWeeklyExpandedMemoKeys] = useState<Record<string, boolean>>({});
  const [weeklyActivePopoverKey, setWeeklyActivePopoverKey] = useState<string | null>(null);
  const [weeklyFocusMemo, setWeeklyFocusMemo] = useState<{
    ymd: string;
    lineId: string;
    logId?: string;
    search?: NoteSearchJump;
  } | null>(null);
  useEffect(() => {if(showSearch){setWeeklyFocusMemo(null);setWeeklyActivePopoverKey(null);}},[showSearch]);
  const weeklyMemoOpenMode =
    settings.memoWeekForcePopover !== false ? "popover" : settings.memoOpenMode ?? "inline";
  const memoCollapsedStyle = settings.memoCollapsedStyle ?? "badge";
  const memoContentStyle = settings.memoContentStyle ?? "freeform";
  const toggleWeeklyLineMemo = useCallback(
    (ymd: string, lineId: string) => {
      const key = `${ymd}:${lineId}`;
      if (weeklyMemoOpenMode === "inline") {
        setWeeklyExpandedMemoKeys((prev) => ({ ...prev, [key]: !prev[key] }));
      } else {
        setWeeklyActivePopoverKey((prev) => (prev === key ? null : key));
      }
    },
    [weeklyMemoOpenMode]
  );
  const appearanceOpenRef = useRef<boolean>(false);
  const appearanceBusyRef = useRef<boolean>(false);
  const popoverRef = useRef(popover);
  popoverRef.current = popover;
  const triggerCopyWeeklyPlain = useCallback((lineId: string | null, text: string) => {
    const clean = (text || "").trim();
    if (!clean) return;
    void copyTextToClipboard(clean).then((ok) => {
      if (!ok || !lineId) return;
      setCopiedWeeklyRowId(lineId);
      if (copiedWeeklyTimerRef.current !== null) window.clearTimeout(copiedWeeklyTimerRef.current);
      copiedWeeklyTimerRef.current = window.setTimeout(() => {
        setCopiedWeeklyRowId((cur) => (cur === lineId ? null : cur));
      }, 1400);
    });
  }, []);
  const [draggingProjectTabId, setDraggingProjectTabId] = useState<string | null>(null);
  const [projectTabDropIndicator, setProjectTabDropIndicator] = useState<{
    targetId: string;
    position: "before" | "after";
  } | null>(null);
  const [projectTabDragGhost, setProjectTabDragGhost] = useState<{
    title: string;
    x: number;
    y: number;
    outsideWindow: boolean;
  } | null>(null);
  const suppressNextTabClickRef = useRef(false);
  const tabStripRef = useRef<HTMLDivElement>(null);
  const [hoveredWeeklyRow, setHoveredWeeklyRow] = useState<{ ymd: string; lineId: string } | null>(null);
  const [hoveredWeeklySpine, setHoveredWeeklySpine] = useState<{ ymd: string; ownerId: string } | null>(null);

  const saveTimersRef = useRef<Record<string, number>>({});
  const pendingDaySavesRef = useRef<Map<string, { lines: NoteLine[]; dailyNote?: string; base:BaseRef }>>(new Map());
  const projSaveTimersRef = useRef<Record<string, number>>({});
  const pendingProjSavesRef = useRef<Map<string, ProjectTask>>(new Map());
  const derivedCommittedProjectsRef=useRef<Record<string,ProjectTask>>({});
  const derivedRootRef=useRef("");
  const derivedQueueRef=useRef<Promise<void>>(Promise.resolve());
  const projSelfSavedAtRef = useRef<Record<string, number>>({});
  const projLastSelfContentRef = useRef<Record<string, string>>({});
  const footprintSaveTimerRef = useRef<number | null>(null);
  const pendingFootprintsDirtyRef = useRef<boolean>(false);
  const selfFootprintAtRef = useRef<number>(0);
  const lastSelfFootprintsRawRef = useRef<string>("");
  const unpeekTimerRef = useRef<number | null>(null);
  const notifiedIdsRef = useRef<Set<string>>(new Set());
  const imageInputRef = useRef<HTMLInputElement>(null);
  const mdImportInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mainScrollRef = useRef<HTMLElement>(null);
  const lastSelectedAnchorRef = useRef<string | null>(null);
  const savedSelectionRef = useRef<SavedTextSelection | null>(null);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  const settingsReadyRef = useRef(false);
  const preLoadSettingsPatchRef = useRef<Partial<AppSettings>>({});
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const dailyNotesRef = useRef(dailyNotes);
  dailyNotesRef.current = dailyNotes;
  const collapsedParentsRef = useRef(collapsedParents);
  collapsedParentsRef.current = collapsedParents;
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const footprintsRef = useRef<ProjectFootprintsMap>(footprints);
  footprintsRef.current = footprints;

  // Reactive midnight / multi-day rollover so "今天" NEVER freezes when minimized to tray for days
  useEffect(() => {
    const syncToday = () => {
      const live = getTodayYMD();
      const prev = todayYMDRef.current;
      if (live === prev) return;
      todayYMDRef.current = live;
      setTodayYMD(live);
      setActiveDay((cur) => (cur === prev ? live : cur));
      setSelectedDailyNoteYmd((cur) => (cur === prev ? live : cur));
      void ensureDailyBackup();
    };
    const intervalId = window.setInterval(syncToday, 15_000);
    window.addEventListener("focus", syncToday);
    document.addEventListener("visibilitychange", syncToday);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", syncToday);
      document.removeEventListener("visibilitychange", syncToday);
    };
  }, []);

  // Global Alt+Shift+C (Clipboard) & Alt+Shift+I (Inspiration Pool) shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        openSnippets();
      } else if (e.altKey && e.shiftKey && e.key.toLowerCase() === "i") {
        e.preventDefault();
        openInspiration();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openSnippets, openInspiration]);

  // Load Inspiration Pool & subscribe to cross-window changes + focus-project jumps
  useEffect(() => {
    let active = true;
    loadInspirationPool().then((list) => {
      if (!active) return;
      inspirationItemsRef.current = list;
      setInspirationItems(list);
      setInspirationLoaded(true);
    });
    let unlistenInsp: (() => void) | null = null;
    let unlistenFocus: (() => void) | null = null;
    listenInspirationChanges((list) => {
      inspirationItemsRef.current = list;
      setInspirationItems(list);
    }).then((fn) => {
      unlistenInsp = fn;
    });
    listenFocusProject(({ projectId, lineId }) => {
      if (!projectId) return;
      setActivePageTab(projectId);
      if (lineId) {
        setProjectJumpSignal((prev) => ({
          projectId,
          lineId,
          seq: (prev?.seq ?? 0) + 1
        }));
      }
    }).then((fn) => {
      unlistenFocus = fn;
    });
    return () => {
      active = false;
      unlistenInsp?.();
      unlistenFocus?.();
    };
  }, []);

  const allFonts = useMemo(() => [...userFonts, ...BUILTIN_FONTS], [userFonts]);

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

  // Initial load & Tauri listeners
  useEffect(() => {
    const cleanups: Array<() => void> = [];

    (async () => {
      const [
        loadedDayData,
        loadedProjects,
        loadedFootprints,
        loadedSettings,
        dir,
        customFonts,
        loadedRuns
      ] = await Promise.all([
        loadAllDayData(),
        loadAllProjects(),
        loadFootprints(),
        loadSettings(),
        getFlowNoteDir(),
        loadUserCustomFonts(),
        loadTaskRuns()
      ]);
      const loadedNotes = loadedDayData.notes;
      setNotes(loadedNotes);
      setDailyNotes(loadedDayData.dailyNotes);
      setProjects(loadedProjects);
      derivedCommittedProjectsRef.current={...loadedProjects};derivedRootRef.current=dir;
      setFootprints(loadedFootprints);
      footprintsRef.current = loadedFootprints;
      setTaskRunLedger(loadedRuns);
      Object.values(loadedProjects).forEach((p) => {
        projLastSelfContentRef.current[p.id] = projectToMarkdown(p).trim();
      });
      const queued = preLoadSettingsPatchRef.current;
      preLoadSettingsPatchRef.current = {};
      const hydratedSettings = Object.keys(queued).length ? applySettingsPatch(loadedSettings, queued) : loadedSettings;
      settingsRef.current = hydratedSettings;
      settingsReadyRef.current = true;
      setSettings(hydratedSettings);
      if (hydratedSettings !== loadedSettings) void saveSettings(hydratedSettings).catch(() => {});
      // Restore persisted collapsed parent tasks by date + text signature (stable across restarts!)
      const persistedParents = loadedSettings.collapsedParents || {};
      if (Object.keys(persistedParents).length > 0) {
        const restored: Record<string, boolean> = {};
        for (const [ymd, dayLines] of Object.entries(loadedNotes)) {
          for (const ln of dayLines) {
            if (ln.type === "image") continue;
            const sig = `${ymd}:${stripHtml(ln.html).trim().slice(0, 60)}`;
            if (persistedParents[sig]) {
              restored[`${ymd}:${ln.id}`] = true;
            }
          }
        }
        setCollapsedParents(restored);
      }
      emitSettingsSync(hydratedSettings);
      setFlowNoteDir(dir);
      setUserFonts(customFonts);
      setLoaded(true);
      await setWindowAlwaysOnTop(hydratedSettings.pinned);
      await setEdgeAutoFoldEnabled(hydratedSettings.edgeAutoFold);

      const uRuns = await listenTaskRunsChanges((ledger) => {
        setTaskRunLedger(ledger);
      });
      if (uRuns) cleanups.push(uRuns);

      const uNotes = await listenExternalNoteChanges(({ date, content }) => {
        if (pendingDaySavesRef.current.has(date)) return;
        const local = serializeDayForSync(notesRef.current[date] || [], dailyNotesRef.current[date]);
        if (local.trim() === content.trim()) {
          adoptDayBaseline(date, content);
          return;
        }
        adoptDayBaseline(date, content);
        const externalVersion = Date.now();
        const { lines: parsedLines, dailyNote: parsedDailyNote } = parseDayFile(content);
        const parsed = parsedLines.map((l) => ({ ...l, syncVersion: externalVersion }));
        setNotes((prev) => ({ ...prev, [date]: parsed }));
        setDailyNotes((prev) => {
          if (parsedDailyNote) return { ...prev, [date]: parsedDailyNote };
          if (!(date in prev)) return prev;
          const next = { ...prev };
          delete next[date];
          return next;
        });
        setFlashedDay(date);
        setStatusText("Codex 已更新");
        window.setTimeout(() => {
          setFlashedDay(null);
          setStatusText("已保存");
        }, 1500);
      });
      if (uNotes) cleanups.push(uNotes);

      const uDock = await listenDockStateChanges((payload) => {
        setDockState(payload);
      });
      if (uDock) cleanups.push(uDock);

      const uMax = await listenMaximizeChanged(({ label, maximized }) => {
        if (label === "main") setIsMaximized(maximized);
      });
      if (uMax) cleanups.push(uMax);

      const uMorph = await listenWindowMorph((kind) => {
        triggerWindowMorph(kind);
      });
      if (uMorph) cleanups.push(uMorph);
      cleanups.push(() => {
        if (winMorphTimerRef.current !== null) {
          window.clearTimeout(winMorphTimerRef.current);
          winMorphTimerRef.current = null;
        }
        if (winMorphRafRef.current !== null) {
          window.cancelAnimationFrame(winMorphRafRef.current);
          winMorphRafRef.current = null;
        }
      });

      const uDataDir = await listenDataDirChanged(async (nextDir) => {
        settingsReadyRef.current = false;
        preLoadSettingsPatchRef.current = {};
        derivedRootRef.current="";
        const [reDay, reProjs, reFp, reSet, reFonts, reRuns] = await Promise.all([
          loadAllDayData(),
          loadAllProjects(),
          loadFootprints(),
          loadSettings(),
          loadUserCustomFonts(),
          loadTaskRuns()
        ]);
        const extVer = Date.now();
        const bumpedNotes: Record<string, NoteLine[]> = {};
        for (const [k, list] of Object.entries(reDay.notes)) {
          bumpedNotes[k] = list.map((l) => ({ ...l, syncVersion: extVer }));
        }
        const bumpedProjs: Record<string, ProjectTask> = {};
        for (const [k, proj] of Object.entries(reProjs)) {
          bumpedProjs[k] = {
            ...proj,
            lines: proj.lines.map((l) => ({ ...l, syncVersion: extVer }))
          };
          projLastSelfContentRef.current[k] = projectToMarkdown(proj).trim();
        }
        setFlowNoteDir(nextDir);
        setNotes(bumpedNotes);
        setDailyNotes(reDay.dailyNotes);
        setProjects(bumpedProjs);
        derivedCommittedProjectsRef.current={...reProjs};derivedRootRef.current=nextDir;
        setFootprints(reFp);
        footprintsRef.current = reFp;
        setTaskRunLedger(reRuns);
        const queued = preLoadSettingsPatchRef.current;
        preLoadSettingsPatchRef.current = {};
        const hydrated = Object.keys(queued).length ? applySettingsPatch(reSet, queued) : reSet;
        settingsRef.current = hydrated;
        settingsReadyRef.current = true;
        setSettings(hydrated);
        if (hydrated !== reSet) void saveSettings(hydrated).catch(() => {});
        setUserFonts(reFonts);
        setActivePageTab("weekly");
        weeklyUndoRef.current = [];
        weeklyRedoRef.current = [];
        emitSettingsSync(hydrated);
        setStatusText("已切换数据目录 ✓");
        window.setTimeout(() => setStatusText("已保存"), 2400);
      });
      if (uDataDir) cleanups.push(uDataDir);

      const uUpdateProg = await listenUpdateProgress((payload) => {
        setUpdateProgressMsg(payload.message);
      });
      if (uUpdateProg) cleanups.push(uUpdateProg);

      // Listen for cross-window "↵ 插入" from standalone Snippets window
      const uInsertSnippet = await listenInsertSnippetText((text) => {
        insertAtLastEditable(text);
      });
      if (uInsertSnippet) cleanups.push(uInsertSnippet);

      // Post-update "What's New" modal check on launch
      getAppVersion()
        .then((ver) => {
          const cleanVer = ver.replace(/^v/i, "").trim();
          const seen = (settingsRef.current.lastSeenAppVersion || "").replace(/^v/i, "").trim();
          if (cleanVer && seen !== cleanVer) {
            setWhatsNewVersion(cleanVer);
          }
        })
        .catch(() => {});

      // Quietly check for a newer GitHub release 6s after launch and every 6 hours
      const runPeriodicUpdateCheck = () => {
        if (!isTauriRuntime()) return;
        if (settingsRef.current.autoCheckUpdates === false) return;
        checkGithubUpdate()
          .then((res) => {
            if (res.hasUpdate) {
              setAvailableUpdate(res);
              if (res.latestVersion !== settingsRef.current.ignoredUpdateVersion) {
                setUpdatePromptDismissed(false);
              }
            }
          })
          .catch(() => {});
      };
      const updateTimer = window.setTimeout(runPeriodicUpdateCheck, 6000);
      const updateInterval = window.setInterval(runPeriodicUpdateCheck, 6 * 60 * 60 * 1000);
      cleanups.push(() => {
        window.clearTimeout(updateTimer);
        window.clearInterval(updateInterval);
      });

      const uFp = await listenFootprintsChanges((incoming, rawPayload) => {
        if (
          Date.now() - selfFootprintAtRef.current < 1000 &&
          rawPayload === lastSelfFootprintsRawRef.current
        ) {
          return;
        }
        if (pendingFootprintsDirtyRef.current) return;
        footprintsRef.current = incoming;
        setFootprints(incoming);
      });
      if (uFp) cleanups.push(uFp);

      const uProj = await listenProjectChanges(({ id, content }) => {
        // Only main materializes footprints for successfully committed native project
        // changes. Read latest authoritative data AFTER the cross-process transaction;
        // independent windows never race to write another copy of the same observation.
        const scope=derivedRootRef.current;
        derivedQueueRef.current=derivedQueueRef.current.catch(()=>{}).then(async()=>{
          if(!scope||scope!==derivedRootRef.current)return;
          const latest=await readCommittedProject(id,scope);
          if(scope!==derivedRootRef.current)return;
          if(!latest){delete derivedCommittedProjectsRef.current[id];return;}
          const previous=derivedCommittedProjectsRef.current[id];
          if(previous&&projectToMarkdown(previous).trim()===projectToMarkdown(latest).trim())return;
          const today=getTodayYMD(),stamp=nowProjectStamp();
          const freshFp=await loadFootprints();
          if(scope!==derivedRootRef.current)return;
          const nextFp=recordProjectDiffFootprints(previous,latest,freshFp,today,stamp);
          if(nextFp!==freshFp){footprintsRef.current=nextFp;setFootprints(nextFp);await saveFootprints(nextFp);}
          const freshLedger=await loadTaskRuns();
          if(scope!==derivedRootRef.current)return;
          const nextLedger=recordCrossDayLineRevisions(previous,latest,freshLedger,today);
          if(nextLedger!==freshLedger){taskRunLedgerRef.current=nextLedger;setTaskRunLedger(nextLedger);await saveTaskRuns(nextLedger);}
          derivedCommittedProjectsRef.current[id]=latest;
        }).catch(e=>console.warn("Committed footprint refresh failed",e));
        const incomingTrimmed=(content||"").replace(/\r\n/g,"\n").trim();
        if(incomingTrimmed===projLastSelfContentRef.current[id]||pendingProjSavesRef.current.has(id))return;
        const extVer=Date.now(),parsed=adoptCommittedProject(id,content);
        parsed.lines=parsed.lines.map(l=>({...l,syncVersion:extVer}));
        projLastSelfContentRef.current[id]=incomingTrimmed;
        setProjects(prev=>({...prev,[id]:parsed}));
      });
      if (uProj) cleanups.push(uProj);

      const uProjDel = await listenProjectDeleted((id) => {
        delete derivedCommittedProjectsRef.current[id];
        delete projLastSelfContentRef.current[id];
        delete projSelfSavedAtRef.current[id];
        setProjects((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setActivePageTab((cur) => (cur === id ? "weekly" : cur));
      });
      if (uProjDel) cleanups.push(uProjDel);

      const uExtSettings = await listenExternalSettingsFileChange((incoming) => {
        if (incoming.topicQueueLayouts && typeof incoming.topicQueueLayouts === "object") {
          const next = applySettingsPatch(settingsRef.current, { topicQueueLayouts: incoming.topicQueueLayouts });
          settingsRef.current = next;
          setSettings(next);
        }
      });
      if (uExtSettings) cleanups.push(uExtSettings);

      const uFocusTab = await listenFocusProjectTab((id) => {
        setActivePageTab(id);
      });
      if (uFocusTab) cleanups.push(uFocusTab);

      const uAppVis = await listenAppearanceVisibility((visible) => {
        appearanceOpenRef.current = visible;
        if (!visible) appearanceBusyRef.current = false;
      });
      if (uAppVis) cleanups.push(uAppVis);

      const uAppBusy = await listenAppearanceBusy((busy) => {
        appearanceBusyRef.current = busy;
      });
      if (uAppBusy) cleanups.push(uAppBusy);
    })();

    return () => {
      cleanups.forEach((fn) => fn());
      if (unpeekTimerRef.current) window.clearTimeout(unpeekTimerRef.current);
      if (footprintSaveTimerRef.current) window.clearTimeout(footprintSaveTimerRef.current);
    };
  }, []);

  // Close Settings cleanly when user clicks back onto the FlowNote main window (or presses Esc)
  // while leaving external apps / OS folder dialogs / active updates completely unaffected.
  useEffect(() => {
    const closeIfAllowed = (target: HTMLElement | null) => {
      if (settingsRef.current.settingsCloseOnOutsideClick === false) return;
      if (appearanceBusyRef.current) return;
      if (target?.closest('[data-settings-trigger="true"]')) return;
      if (isTauriRuntime()) {
        if (!appearanceOpenRef.current) return;
        appearanceOpenRef.current = false;
        closeAppearanceWindow().catch(() => {});
      } else if (popoverRef.current === "appearance") {
        if (target?.closest('[data-appearance-popover="true"]')) return;
        setPopover(null);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      closeIfAllowed(e.target as HTMLElement | null);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeIfAllowed(null);
      }
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const handleToggleMaximize = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const next = await toggleMaximizeWindow("main");
      setIsMaximized(next);
    } catch {
      // ignore
    }
  }, []);

  // Global keyboard shortcuts (Ctrl+F search, F11 maximize/restore, Esc close overlays)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setShowSearch(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 20);
      }
      if (e.key === "F11" && isTauriRuntime()) {
        e.preventDefault();
        handleToggleMaximize();
      }
      if (e.key === "Escape"&&!e.defaultPrevented&&!e.isComposing&&(popover||showQuickColorBar||showSearch||showExport)) {
        e.preventDefault();setPopover(null);setShowQuickColorBar(false);setShowSearch(false);setShowExport(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleToggleMaximize,popover,showQuickColorBar,showSearch,showExport]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    if (!settingsReadyRef.current) {
      preLoadSettingsPatchRef.current = { ...preLoadSettingsPatchRef.current, ...patch };
      return;
    }
    const next = applySettingsPatch(settingsRef.current, patch);
    settingsRef.current = next;
    setSettings(next);
    // Side effects outside the React state updater: the updater can be invoked
    // more than once, while each patch should be persisted once.
    void saveSettings(next).then((committed) => {
      setPersistenceNotice((notice) => notice && settingsConflictResolved(notice, committed) ? null : notice);
    }).catch(() => {}); // persistGuarded already reports the recoverable conflict.
    emitSettingsSync(next);
    if (patch.pinned !== undefined) setWindowAlwaysOnTop(patch.pinned);
    if (patch.edgeAutoFold !== undefined) setEdgeAutoFoldEnabled(patch.edgeAutoFold);
  }, []);

  // Only explicit navigation updates recents; not startup restoration, preview, or hover.
  const openTaskTab = useCallback((id: string) => {
    setActivePageTab(id);
    const task=projectsRef.current[id];
    if (task && !task.archived && !isTopicProject(task)) {
      updateSettings({recentTaskUsedAt:{...settingsRef.current.recentTaskUsedAt,[id]:Date.now()}});
    }
  }, [updateSettings]);

  const inspirationDigest = useMemo(
    () => computeInspirationDigest(inspirationItems, projects),
    [inspirationItems, projects]
  );

  useEffect(() => {
    if (!loaded || !inspirationLoaded) return;
    const runCheck = () => {
      const now = new Date();
      const today = getTodayYMD();
      const currentItems = inspirationItemsRef.current;
      const digest = computeInspirationDigest(currentItems, projects, now);

      const newlyDue = findNewlyDueInspirationItems(currentItems, now);
      if (newlyDue.length > 0) {
        const dueIdSet = new Set(newlyDue.map((x) => x.id));
        const stamped = currentItems.map((it) =>
          dueIdSet.has(it.id) ? { ...it, remindedAt: it.remindAt } : it
        );
        updateInspirationItems(stamped);
        setInspirationReminderReason("due");
        return;
      }

      const trigger = evaluateDailyInspirationTrigger(settingsRef.current, digest, now);
      if (trigger === "first_open") {
        updateSettings({ inspirationLastDailyDigestDate: today });
        setInspirationReminderReason("first_open");
      } else if (trigger === "fixed_time") {
        updateSettings({ inspirationLastFixedDigestDate: today });
        setInspirationReminderReason("fixed_time");
      }
    };

    const initialTimer = window.setTimeout(runCheck, 1600);
    const intervalId = window.setInterval(runCheck, 30_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [loaded, inspirationLoaded, projects, updateInspirationItems, updateSettings]);

  // Track window width for 3-tier responsive header collapsing (wide / standard / narrow)
  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const headerTier: "wide" | "standard" | "narrow" =
    windowWidth / Math.max(1, effectiveUiScale) >= 1040 ? "wide" : windowWidth / Math.max(1, effectiveUiScale) >= 440 ? "standard" : "narrow";
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [floatDrawerOpen, setFloatDrawerOpen] = useState(false);

  // The same overflow menu is available in all window sizes.

  useEffect(()=>{if(projectJumpSignal && projectJumpSignal.projectId!==activePageTab)setProjectJumpSignal(null);},[activePageTab,projectJumpSignal]);
  // Weekly owns its date navigation. Other pages restore only ordinary reading scroll.
  const pageSceneId=activePageTab==="weekly"?"":"page:"+JSON.stringify([activePageTab,activePageTab==="daily-notes"?selectedDailyNoteYmd:""]);
  usePageScene(mainScrollRef,flowNoteDir,pageSceneId,Boolean(searchJump || projectJumpSignal?.projectId === activePageTab));
  // Dismiss any active floating format capsule on tab switch
  useEffect(() => {
    setShowQuickColorBar(false);
    setFormatBarActive(false);
    if (searchJump || projectJumpSignal?.projectId === activePageTab) return;
    if (activePageTab==="weekly" && mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [activePageTab]);

  // Sort Long-Term Tasks by persisted user drag order (`settings.projectTabOrder`), falling back to createdAt
  const sortedProjects = useMemo(() => {
    const order = settings.projectTabOrder || [];
    const orderMap = new Map<string, number>();
    order.forEach((id, idx) => orderMap.set(id, idx));
    return Object.values(projects).sort((a, b) => {
      const ia = orderMap.get(a.id);
      const ib = orderMap.get(b.id);
      if (ia !== undefined && ib !== undefined) return ia - ib;
      if (ia !== undefined) return -1;
      if (ib !== undefined) return 1;
      return a.createdAt.localeCompare(b.createdAt);
    });
  }, [projects, settings.projectTabOrder]);

  // A desktop sticky can remain open for days. Reclassify at the local date rollover,
  // including after sleep, without touching project metadata or the user's manual pins.
  const [activityDay, setActivityDay] = useState(getTodayYMD);
  useEffect(() => {
    const refresh = () => setActivityDay(getTodayYMD());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, []);
  const categoryActivity = useMemo(() => getTopicActivity(
    sortedProjects.filter(p => p.topicId && !p.archived && !isTopicProject(p)), footprints, activityDay
  ), [sortedProjects, footprints, activityDay]);

  const reorderProjectTabs = useCallback(
    (sourceId: string, targetId: string, position: "before" | "after"): boolean => {
      if (!sourceId || !targetId || sourceId === targetId) return false;
      const baseIds = sortedProjects.map((p) => p.id);
      if (!baseIds.includes(sourceId) || !baseIds.includes(targetId)) return false;
      const withoutSource = baseIds.filter((id) => id !== sourceId);
      const targetIdx = withoutSource.indexOf(targetId);
      if (targetIdx === -1) return false;
      const insertIdx = position === "before" ? targetIdx : targetIdx + 1;
      withoutSource.splice(insertIdx, 0, sourceId);
      const changed = withoutSource.some((id, idx) => id !== baseIds[idx]);
      if (!changed) return false;
      updateSettings({ projectTabOrder: withoutSource });
      return true;
    },
    [sortedProjects, updateSettings]
  );

  const scheduleDaySave = useCallback((ymd: string, lines: NoteLine[], dailyNoteOverride?: string) => {
    setStatusText("保存中…");
    const previous = pendingDaySavesRef.current.get(ymd);
    pendingDaySavesRef.current.set(ymd, {
      lines,
      dailyNote: dailyNoteOverride,
      base: previous?.base || captureDayBaseline(ymd)
    });
    if (saveTimersRef.current[ymd]) {
      window.clearTimeout(saveTimersRef.current[ymd]);
    }
    saveTimersRef.current[ymd] = window.setTimeout(async () => {
      delete saveTimersRef.current[ymd];
      const payload = pendingDaySavesRef.current.get(ymd);
      pendingDaySavesRef.current.delete(ymd);
      const targetLines = payload?.lines ?? lines;
      const noteMd =
        payload?.dailyNote !== undefined
          ? payload.dailyNote
          : dailyNoteOverride !== undefined
            ? dailyNoteOverride
            : dailyNotesRef.current[ymd];
      try {
        await saveDayNote(ymd, targetLines, noteMd, payload?.base);
        if (pendingDaySavesRef.current.size === 0) {
          setStatusText("已保存");
        }
      } catch {
        setStatusText("保存冲突，未覆盖原记录");
      }
    }, 240);
  }, []);

  const isWeeklyStructuralDiff = (a: NoteLine[], b: NoteLine[]): boolean => {
    if (a.length !== b.length) return true;
    for (let i = 0; i < a.length; i++) {
      if (
        a[i].id !== b[i].id ||
        (a[i].indent ?? 0) !== (b[i].indent ?? 0) ||
        a[i].type !== b[i].type ||
        a[i].done !== b[i].done ||
        a[i].taskStatus !== b[i].taskStatus ||
        Boolean(a[i].doing) !== Boolean(b[i].doing) ||
        a[i].numberStyle !== b[i].numberStyle
      ) {
        return true;
      }
    }
    return false;
  };

  const mutateDay = useCallback(
    (ymd: string, updater: (prevLines: NoteLine[]) => NoteLine[]) => {
      setNotes((prev) => {
        const prevLines = prev[ymd] || [];
        const nextLines = normalizeLineIndents(updater(prevLines));
        const structural = isWeeklyStructuralDiff(prevLines, nextLines);
        const textChanged =
          !structural &&
          prevLines.some((l, idx) => l.html !== nextLines[idx]?.html || l.memo !== nextLines[idx]?.memo);
        if (structural) {
          weeklyUndoRef.current.push({ ymd, lines: prevLines.map((l) => ({ ...l })) });
          if (weeklyUndoRef.current.length > 40) weeklyUndoRef.current.shift();
          weeklyRedoRef.current = [];
          lastWeeklyStructuralAtRef.current = Date.now();
        }
        if (structural || textChanged) {
          weeklyUndoMgrRef.current!.push<{ ymd: string; lines: NoteLine[] }>({
            scope: "weekly",
            actionLabel: structural ? `${ymd.slice(5)} 待办结构/状态` : `${ymd.slice(5)} 编辑待办`,
            before: { ymd, lines: prevLines.map((l) => ({ ...l })) },
            after: { ymd, lines: nextLines.map((l) => ({ ...l })) },
            coalesceKey: structural ? undefined : `day:${ymd}`
          });
          window.setTimeout(() => setWeeklyUndoTick((t) => t + 1), 0);
        }
        scheduleDaySave(ymd, nextLines);
        return { ...prev, [ymd]: nextLines };
      });
    },
    [scheduleDaySave]
  );

  const performWeeklyUndo = useCallback(() => {
    const entry = weeklyUndoMgrRef.current!.undo<{ ymd: string; lines: NoteLine[] }>("weekly");
    if (!entry) return;
    const ver = Date.now();
    lastWeeklyStructuralAtRef.current = ver;
    setWeeklyUndoTick((t) => t + 1);
    setNotes((prev) => {
      const restored = entry.before.lines.map((l) => ({ ...l, syncVersion: ver }));
      scheduleDaySave(entry.before.ymd, restored);
      return { ...prev, [entry.before.ymd]: restored };
    });
  }, [scheduleDaySave]);

  const performWeeklyRedo = useCallback(() => {
    const entry = weeklyUndoMgrRef.current!.redo<{ ymd: string; lines: NoteLine[] }>("weekly");
    if (!entry) return;
    const ver = Date.now();
    lastWeeklyStructuralAtRef.current = ver;
    setWeeklyUndoTick((t) => t + 1);
    setNotes((prev) => {
      const restored = entry.after.lines.map((l) => ({ ...l, syncVersion: ver }));
      scheduleDaySave(entry.after.ymd, restored);
      return { ...prev, [entry.after.ymd]: restored };
    });
  }, [scheduleDaySave]);

  const performWeeklyUndoTo = useCallback(
    (entryId: string) => {
      const entry = weeklyUndoMgrRef.current!.undoToEntry<{ ymd: string; lines: NoteLine[] }>(
        "weekly",
        entryId
      );
      if (!entry) return;
      const ver = Date.now();
      lastWeeklyStructuralAtRef.current = ver;
      setWeeklyUndoTick((t) => t + 1);
      setNotes((prev) => {
        const restored = entry.before.lines.map((l) => ({ ...l, syncVersion: ver }));
        scheduleDaySave(entry.before.ymd, restored);
        return { ...prev, [entry.before.ymd]: restored };
      });
    },
    [scheduleDaySave]
  );

  useEffect(() => {
    const onInput = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest(".line-editor")) {
        lastWeeklyTypingAtRef.current = Date.now();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (activePageTab !== "weekly") return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      const isUndo = key === "z" && !e.shiftKey;
      const isRedo = (key === "z" && e.shiftKey) || key === "y";
      if (!isUndo && !isRedo) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (t?.closest(".line-editor") && lastWeeklyTypingAtRef.current > lastWeeklyStructuralAtRef.current) {
        return;
      }
      if (isUndo && weeklyUndoRef.current.length > 0) {
        e.preventDefault();
        const entry = weeklyUndoRef.current.pop()!;
        const ver = Date.now();
        lastWeeklyStructuralAtRef.current = ver;
        setNotes((prev) => {
          weeklyRedoRef.current.push({
            ymd: entry.ymd,
            lines: (prev[entry.ymd] || []).map((l) => ({ ...l }))
          });
          if (weeklyRedoRef.current.length > 40) weeklyRedoRef.current.shift();
          const restored = entry.lines.map((l) => ({ ...l, syncVersion: ver }));
          scheduleDaySave(entry.ymd, restored);
          return { ...prev, [entry.ymd]: restored };
        });
        setStatusText("已撤销时间流操作");
        window.setTimeout(() => setStatusText("已保存"), 1500);
      } else if (isRedo && weeklyRedoRef.current.length > 0) {
        e.preventDefault();
        const entry = weeklyRedoRef.current.pop()!;
        const ver = Date.now();
        lastWeeklyStructuralAtRef.current = ver;
        setNotes((prev) => {
          weeklyUndoRef.current.push({
            ymd: entry.ymd,
            lines: (prev[entry.ymd] || []).map((l) => ({ ...l }))
          });
          if (weeklyUndoRef.current.length > 40) weeklyUndoRef.current.shift();
          const restored = entry.lines.map((l) => ({ ...l, syncVersion: ver }));
          scheduleDaySave(entry.ymd, restored);
          return { ...prev, [entry.ymd]: restored };
        });
        setStatusText("已重做时间流操作");
        window.setTimeout(() => setStatusText("已保存"), 1500);
      }
    };
    window.addEventListener("input", onInput, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("input", onInput, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [activePageTab, scheduleDaySave]);

  const mutateDailyNote = useCallback(
    (ymd: string, nextMarkdown: string) => {
      setDailyNotes((prev) => {
        const next = { ...prev, [ymd]: nextMarkdown };
        dailyNotesRef.current = next;
        scheduleDaySave(ymd, notesRef.current[ymd] || [], nextMarkdown);
        return next;
      });
      const hasText = nextMarkdown.trim().length > 0;
      const curMap = settingsRef.current.dailyNoteSavedAt || {};
      if (hasText) {
        const stamp = nowProjectStamp();
        if (curMap[ymd] !== stamp) {
          updateSettings({ dailyNoteSavedAt: { ...curMap, [ymd]: stamp } });
        }
      } else if (curMap[ymd]) {
        const nextMap = { ...curMap };
        delete nextMap[ymd];
        updateSettings({ dailyNoteSavedAt: nextMap });
      }
    },
    [scheduleDaySave, updateSettings]
  );

  const scheduleFootprintsSave = useCallback((nextFp: ProjectFootprintsMap) => {
    pendingFootprintsDirtyRef.current = true;
    if (footprintSaveTimerRef.current) {
      window.clearTimeout(footprintSaveTimerRef.current);
    }
    footprintSaveTimerRef.current = window.setTimeout(() => {
      footprintSaveTimerRef.current = null;
      pendingFootprintsDirtyRef.current = false;
      selfFootprintAtRef.current = Date.now();
      lastSelfFootprintsRawRef.current = JSON.stringify(nextFp, null, 2);
      void saveFootprints(nextFp);
    }, 220);
  }, []);

  const commitProjectFootprintDiff = useCallback(
    (prevProj: ProjectTask | undefined, nextProj: ProjectTask) => {
      if(isTauriRuntime())return; // native committed events materialize progress only once
      const today = getTodayYMD();
      const nextFp = recordProjectDiffFootprints(
        prevProj,
        nextProj,
        footprintsRef.current,
        today,
        nowProjectStamp()
      );
      if (nextFp !== footprintsRef.current) {
        footprintsRef.current = nextFp;
        setFootprints(nextFp);
        scheduleFootprintsSave(nextFp);
      }
      const nextLedger = recordCrossDayLineRevisions(
        prevProj,
        nextProj,
        taskRunLedgerRef.current,
        today
      );
      if (nextLedger !== taskRunLedgerRef.current) {
        taskRunLedgerRef.current = nextLedger;
        setTaskRunLedger(nextLedger);
        selfRunsAtRef.current = Date.now();
        void saveTaskRuns(nextLedger);
      }
    },
    [scheduleFootprintsSave]
  );

  const scheduleProjectSave = useCallback((proj: ProjectTask) => {
    setStatusText("保存中…");
    pendingProjSavesRef.current.set(proj.id, proj);
    if (projSaveTimersRef.current[proj.id]) {
      window.clearTimeout(projSaveTimersRef.current[proj.id]);
    }
    projSaveTimersRef.current[proj.id] = window.setTimeout(async () => {
      delete projSaveTimersRef.current[proj.id];
      const latest = pendingProjSavesRef.current.get(proj.id) || proj;
      pendingProjSavesRef.current.delete(proj.id);
      projSelfSavedAtRef.current[latest.id] = Date.now();
      projLastSelfContentRef.current[latest.id] = projectToMarkdown(latest).trim();
      try{await saveProject(latest);setStatusText("已保存");}
      catch{setStatusText("保存冲突，未覆盖原记录");}
    }, 240);
  }, []);

  const cancelPendingDaySave = useCallback((ymd: string): BaseRef => {
    const existing = pendingDaySavesRef.current.get(ymd);
    if (saveTimersRef.current[ymd]) {
      window.clearTimeout(saveTimersRef.current[ymd]);
      delete saveTimersRef.current[ymd];
    }
    pendingDaySavesRef.current.delete(ymd);
    return existing?.base || captureDayBaseline(ymd);
  }, []);

  const flushAllPendingSaves = useCallback(async () => {
    for (const [ymd, tid] of Object.entries(saveTimersRef.current)) {
      window.clearTimeout(tid);
      delete saveTimersRef.current[ymd];
    }
    const dayEntries = Array.from(pendingDaySavesRef.current.entries());
    pendingDaySavesRef.current.clear();
    let hadError = false;
    for (const [ymd, payload] of dayEntries) {
      const noteMd =
        payload.dailyNote !== undefined ? payload.dailyNote : dailyNotesRef.current[ymd];
      try {
        await saveDayNote(ymd, payload.lines, noteMd, payload.base);
      } catch {
        hadError = true;
      }
    }

    for (const [pid, tid] of Object.entries(projSaveTimersRef.current)) {
      window.clearTimeout(tid);
      delete projSaveTimersRef.current[pid];
    }
    const projEntries = Array.from(pendingProjSavesRef.current.values());
    pendingProjSavesRef.current.clear();
    for (const proj of projEntries) {
      projSelfSavedAtRef.current[proj.id] = Date.now();
      projLastSelfContentRef.current[proj.id] = projectToMarkdown(proj).trim();
      try {
        await saveProject(proj);
      } catch {
        hadError = true;
      }
    }

    if (footprintSaveTimerRef.current) {
      window.clearTimeout(footprintSaveTimerRef.current);
      footprintSaveTimerRef.current = null;
    }
    if (pendingFootprintsDirtyRef.current) {
      pendingFootprintsDirtyRef.current = false;
      selfFootprintAtRef.current = Date.now();
      lastSelfFootprintsRawRef.current = JSON.stringify(footprintsRef.current, null, 2);
      try {
        await saveFootprints(footprintsRef.current);
      } catch {
        hadError = true;
      }
    }
    if (hadError) {
      setStatusText("保存冲突，未覆盖原记录");
    } else if (dayEntries.length > 0 || projEntries.length > 0) {
      setStatusText("已保存");
    }
  }, []);

  // Flush pending debounced edits on pagehide/beforeunload/visibility hidden or tab switch
  useEffect(() => {
    const onFlush = () => {
      void flushAllPendingSaves();
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") void flushAllPendingSaves();
    };
    window.addEventListener("beforeunload", onFlush);
    window.addEventListener("pagehide", onFlush);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("beforeunload", onFlush);
      window.removeEventListener("pagehide", onFlush);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [flushAllPendingSaves]);

  useEffect(() => {
    void flushAllPendingSaves();
  }, [activePageTab, flushAllPendingSaves]);

  const handleRecordTaskRun = useCallback(
    (
      projectId: string,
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
      const safeStatus: import("./types").TaskStatusKey =
        patch.status === "unknown" ? "not_started" : patch.status;
      setTaskRunLedger((prev) => {
        const res = recordTaskRunInLedger(
          prev,
          projectId,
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
          today, Object.values(projectsRef.current)
        );
        selfRunsAtRef.current = Date.now();
        void saveTaskRuns(res.nextLedger);
        return res.nextLedger;
      });
    },
    []
  );

  const handleUpdateTaskRun = useCallback(
    (projectId: string, lineId: string, attemptId: string, patch: TaskRunAttemptEditPatch) => {
      const nowStamp = nowProjectStamp();
      const nowMs = Date.now();
      setTaskRunLedger((prev) => {
        const res = updateTaskRunAttemptInLedger(
          prev,
          projectId,
          lineId,
          attemptId,
          patch,
          nowStamp,
          nowMs, Object.values(projectsRef.current)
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
    (projectId: string, lineId: string, attemptId: string) => {
      setTaskRunLedger((prev) => {
        const res = deleteTaskRunAttemptFromLedger(prev, projectId, lineId, attemptId,Object.values(projectsRef.current));
        if (!res.changed) return prev;
        selfRunsAtRef.current = Date.now();
        void saveTaskRuns(res.nextLedger);
        return res.nextLedger;
      });
    },
    []
  );

  const handleQuickSwitchAiProfile = useCallback(
    (item: ReadyAiProfileItem) => {
      const patch =
        item.provider === "custom" && item.customProfileId
          ? selectCustomAiProfile(settingsRef.current, item.customProfileId)
          : switchAiProvider(settingsRef.current, item.provider);
      updateSettings(patch);
    },
    [updateSettings]
  );

  const mutateProject = useCallback(
    (id: string, updater: (prev: ProjectTask) => ProjectTask) => {
      setProjects((prev) => {
        const cur = prev[id];
        if (!cur) return prev;
        const next = updater(cur);
        if(next===cur)return prev;
        scheduleProjectSave(next);
        commitProjectFootprintDiff(cur, next);
        return { ...prev, [id]: next };
      });
    },
    [scheduleProjectSave, commitProjectFootprintDiff]
  );

  const toggleDayCollapse = useCallback(
    (ymd: string) => {
      const cur = Boolean(settingsRef.current.collapsedDays?.[ymd]);
      const nextMap = { ...(settingsRef.current.collapsedDays || {}) };
      if (cur) delete nextMap[ymd];
      else nextMap[ymd] = true;
      updateSettings({ collapsedDays: nextMap });
    },
    [updateSettings]
  );

  const toggleFootprintCardCollapse = useCallback(
    (ymd: string) => {
      const cur = Boolean(settingsRef.current.collapsedFootprintDays?.[ymd]);
      const nextMap = { ...(settingsRef.current.collapsedFootprintDays || {}) };
      if (cur) delete nextMap[ymd];
      else nextMap[ymd] = true;
      updateSettings({ collapsedFootprintDays: nextMap });
    },
    [updateSettings]
  );

  const toggleFootprintProjectCollapse = useCallback(
    (ymd: string, projectId: string) => {
      const key = `${ymd}:${projectId}`;
      const isExpanded = Boolean(settingsRef.current.expandedFootprintProjects?.[key]);
      const nextMap = { ...(settingsRef.current.expandedFootprintProjects || {}) };
      if (isExpanded) delete nextMap[key];
      else nextMap[key] = true;
      updateSettings({ expandedFootprintProjects: nextMap });
    },
    [updateSettings]
  );

  const setFootprintProjectsCollapsedBatch = useCallback(
    (ymd: string, projectIds: string[], collapsed: boolean) => {
      if (projectIds.length === 0) return;
      const nextMap = { ...(settingsRef.current.expandedFootprintProjects || {}) };
      for (const pid of projectIds) {
        const key = `${ymd}:${pid}`;
        if (collapsed) delete nextMap[key];
        else nextMap[key] = true;
      }
      updateSettings({ expandedFootprintProjects: nextMap });
    },
    [updateSettings]
  );

  const handleCycleProjectLineFromDaily = useCallback(
    (projectId: string, lineId: string) => {
      const stamp = nowProjectStamp();
      const latestRunByLineId = new Map<string, import("./types").TaskRunAttempt>();
      const ledger=taskRunLedgerRef.current;
      for (const line of projectsRef.current[projectId]?.lines||[]) {
        const key=findTaskRunLedgerKey(ledger,projectId,line.id,Object.values(projectsRef.current));
        const rec=key?ledger.byLine[key]:undefined;
        const latest=rec?.attempts.find(a=>a.attemptId===rec.currentAttemptId)||rec?.attempts.at(-1);
        if(latest)latestRunByLineId.set(line.id,latest);
      }
      let didScheduleSync = false;
      mutateProject(projectId, (prev) => {
        let toggledNextStatus: import("./types").TaskStatusKey | null = null;
        const target=prev.lines.find(l=>l.id===lineId);
        if(!target)return prev;
        const current=resolveLineTaskStatus(target,latestRunByLineId.get(lineId));
        toggledNextStatus=current==="not_started"?"running":current==="succeeded"?"not_started":"succeeded";
        const cycled=applyExplicitOutlineStatus(prev.lines,lineId,toggledNextStatus,stamp,latestRunByLineId,prev.createdAt);
        const statusOverrides = toggledNextStatus ? { [lineId]: toggledNextStatus } : undefined;
        const rolled = rollupParentTaskStatuses(cycled, stamp, {
          prevLines: prev.lines,
          skipLineId: lineId,
          defaultCreatedAt: prev.createdAt || stamp,
          latestRunByLineId,
          forceAffectedLineIds: [lineId],
          statusOverrides
        });
        const changes = collectRolledUpParentChanges(
          prev.lines,
          rolled,
          lineId,
          latestRunByLineId,
          statusOverrides
        );
        if (!didScheduleSync) {
          didScheduleSync = true;
          const selfStatus = toggledNextStatus;
          queueMicrotask(() => {
            if (selfStatus) {
              const existingSelf = latestRunByLineId.get(lineId);
              handleRecordTaskRun(projectId, lineId, {
                jobId: outlineJobId(prev.lines, prev.lines.find(l => l.id === lineId)!, existingSelf),
                status: selfStatus
              });
            }
            for (const ch of changes) {
              const existingRun = latestRunByLineId.get(ch.lineId);
              if (existingRun && shouldSyncOutlineObservation(prev.lines,lineId,ch.lineId,ch.nextStatus,existingRun,selfStatus==="succeeded")) {
                handleRecordTaskRun(projectId, ch.lineId, {
                  jobId: existingRun.jobId,
                  status: ch.nextStatus,
                  summary: existingRun.jobId ? "任务状态联动（非作业回执）" : "任务状态联动"
                });
              }
            }
          });
        }
        return {
          ...prev,
          updatedAt: stamp,
          lines: rolled
        };
      });
    },
    [mutateProject, handleRecordTaskRun]
  );

  const handleJumpToProjectFromDaily = useCallback(
    (projectId: string, lineId?: string, focusNotes?: boolean) => {
      openTaskTab(projectId);
      setProjectJumpSignal({
        projectId,
        lineId,
        focusNotes,
        seq: Date.now()
      });
    },
    [openTaskTab]
  );

  const toggleParentCollapse = useCallback(
    (ymd: string, line: NoteLine) => {
      const runtimeKey = `${ymd}:${line.id}`;
      const nextCollapsed = !collapsedParentsRef.current[runtimeKey];
      setCollapsedParents((prev) => ({ ...prev, [runtimeKey]: nextCollapsed }));
      const sig = `${ymd}:${stripHtml(line.html).trim().slice(0, 60)}`;
      if (sig.length > ymd.length + 1) {
        const nextPersisted = { ...(settingsRef.current.collapsedParents || {}) };
        if (nextCollapsed) nextPersisted[sig] = true;
        else delete nextPersisted[sig];
        updateSettings({ collapsedParents: nextPersisted });
      }
    },
    [updateSettings]
  );

  const [hoveredTopicDrawer, setHoveredTopicDrawer] = useState<{
    topicId: string;
    leftPx: number;
  } | null>(null);
  const [newCreateMenuOpen, setNewCreateMenuOpen] = useState(false);
  const drawerOpenTimerRef = useRef<number | null>(null);
  const drawerCloseTimerRef = useRef<number | null>(null);

  const cancelTopicDrawerClose = useCallback(() => {
    if (drawerCloseTimerRef.current !== null) {
      window.clearTimeout(drawerCloseTimerRef.current);
      drawerCloseTimerRef.current = null;
    }
  }, []);

  const cancelTopicDrawerOpen = useCallback(() => {
    if (drawerOpenTimerRef.current !== null) {
      window.clearTimeout(drawerOpenTimerRef.current);
      drawerOpenTimerRef.current = null;
    }
  }, []);

  const closeTopicDrawerImmediately = useCallback(() => {
    cancelTopicDrawerOpen();
    cancelTopicDrawerClose();
    setHoveredTopicDrawer(null);
  }, [cancelTopicDrawerOpen, cancelTopicDrawerClose]);

  const scheduleTopicDrawerClose = useCallback(() => {
    cancelTopicDrawerOpen();
    cancelTopicDrawerClose();
    drawerCloseTimerRef.current = window.setTimeout(() => {
      setHoveredTopicDrawer(null);
    }, 180);
  }, [cancelTopicDrawerOpen, cancelTopicDrawerClose]);

  const scheduleTopicDrawerOpen = useCallback(
    (topicId: string, tabEl: HTMLElement) => {
      cancelTopicDrawerClose();
      cancelTopicDrawerOpen();
      const stripEl = tabStripRef.current;
      const stripRect = stripEl?.getBoundingClientRect();
      const tabRect = tabEl.getBoundingClientRect();
      const rawLeft = stripRect ? tabRect.left - stripRect.left : tabRect.left;
      const maxLeft = Math.max(8, (stripRect?.width ?? window.innerWidth) - 364);
      const clampedLeft = Math.max(8, Math.min(rawLeft, maxLeft));
      drawerOpenTimerRef.current = window.setTimeout(() => {
        setHoveredTopicDrawer({ topicId, leftPx: clampedLeft });
      }, 95);
    },
    [cancelTopicDrawerClose, cancelTopicDrawerOpen]
  );

  const createNewTopic = useCallback(
    (initialTitle = "新建课题") => {
      const id = projectUid();
      const stamp = nowProjectStamp();
      const existingTopicCount = Object.values(projectsRef.current).filter((p) =>
        isTopicProject(p)
      ).length;
      const color = TOPIC_COLOR_PALETTE[existingTopicCount % TOPIC_COLOR_PALETTE.length].hex;
      const created: ProjectTask = {
        id,
        title: initialTitle,
        kind: "topic",
        color,
        createdAt: stamp,
        archived: false,
        lines: [],
        logs: [],
        notes: ""
      };
      setProjects((prev) => ({ ...prev, [id]: created }));
      projSelfSavedAtRef.current[id] = Date.now();
      projLastSelfContentRef.current[id] = projectToMarkdown(created).trim();
      saveProject(created);
      setActivePageTab(id);
      return id;
    },
    []
  );

  const createNewProject = useCallback(
    (initialTitle = "新建长任务", initialLines?: NoteLine[], topicId?: string) => {
      const id = projectUid();
      const stamp = nowProjectStamp();
      const lines: NoteLine[] =
        initialLines && initialLines.length > 0
          ? initialLines.map((l) =>
              l.type !== "image" && stripHtml(l.html) !== ""
                ? { ...l, createdAt: l.createdAt || l.origin || stamp }
                : l
            )
          : [{ id: uid(), type: "todo", done: false, doing: false, html: "", indent: 0, syncVersion: 1 }];
      const created: ProjectTask = {
        id,
        title: initialTitle,
        ...(topicId ? { topicId } : {}),
        createdAt: stamp,
        archived: false,
        lines: normalizeLineIndents(lines),
        logs: [],
        notes: ""
      };
      setProjects((prev) => ({ ...prev, [id]: created }));
      projSelfSavedAtRef.current[id] = Date.now();
      projLastSelfContentRef.current[id] = projectToMarkdown(created).trim();
      saveProject(created);
      commitProjectFootprintDiff(undefined, created);
      setActivePageTab(id);
      return id;
    },
    [commitProjectFootprintDiff]
  );

  const handleAssignTaskToTopic = useCallback(
    (taskId: string, topicId: string | null) => {
      const target = projectsRef.current[taskId];
      if (!target || isTopicProject(target)) return;
      const stamp = nowProjectStamp();
      mutateProject(taskId, (prev) => ({
        ...prev,
        topicId: topicId || undefined,
        updatedAt: stamp
      }));
      const topicTitle = topicId ? projectsRef.current[topicId]?.title || "课题" : "";
      setStatusText(topicId ? `已归入课题「${topicTitle.slice(0, 12)}」✓` : "已移出课题（独立显示）✓");
      window.setTimeout(() => setStatusText("已保存"), 1600);
    },
    [mutateProject]
  );

  const handleCreateTopicAndAssign = useCallback(
    (taskId: string) => {
      const newTopicId = createNewTopic("新建课题");
      handleAssignTaskToTopic(taskId, newTopicId);
    },
    [createNewTopic, handleAssignTaskToTopic]
  );

  const handleSetTopicColor = useCallback(
    (topicId: string, colorHex: string) => {
      mutateProject(topicId, (prev) => ({
        ...prev,
        color: colorHex,
        updatedAt: nowProjectStamp()
      }));
    },
    [mutateProject]
  );

  const handleImportMdFile = useCallback(async (file: File) => {
    try {
      const rawText = await file.text();
      const imported = importMarkdownAsProject(file.name, rawText);
      setProjects((prev) => ({ ...prev, [imported.id]: imported }));
      projSelfSavedAtRef.current[imported.id] = Date.now();
      projLastSelfContentRef.current[imported.id] = projectToMarkdown(imported).trim();
      await saveProject(imported);
      setActivePageTab(imported.id);
      setStatusText(`已导入长任务「${imported.title.slice(0, 14)}」✓`);
      window.setTimeout(() => setStatusText("已保存"), 2200);
    } catch {
      setStatusText("导入 Markdown 失败");
      window.setTimeout(() => setStatusText("已保存"), 2000);
    }
  }, []);

  const emitMigrationAudit = useCallback(
    (params: {
      action: TaskMigrationRecord["action"];
      sourceKind: "daily" | "project";
      sourceId: string;
      sourceTitle?: string;
      targetKind: "daily" | "project";
      targetId: string;
      targetTitle?: string;
      lines: NoteLine[];
    }) => {
      const items: TaskMigrationItem[] = params.lines
        .filter((l) => l.type === "image" || stripHtml(l.html).trim() !== "")
        .map((l) => ({
          id: l.id,
          text:
            l.type === "image"
              ? `[图片] ${l.name || l.src || "image"}`
              : stripOriginTag(stripHtml(l.html)).trim(),
          type: l.type,
          indent: l.indent ?? 0,
          done: Boolean(l.done),
          doing: l.doing ? true : undefined
        }));
      if (items.length === 0) return;
      const now = new Date();
      void recordTaskMigration({
        ts: now.toISOString(),
        epochMs: now.getTime(),
        action: params.action,
        sourceKind: params.sourceKind,
        sourceId: params.sourceId,
        sourceTitle: params.sourceTitle,
        targetKind: params.targetKind,
        targetId: params.targetId,
        targetTitle: params.targetTitle,
        items
      });
    },
    []
  );

  const handleDeleteProject = useCallback(
    async (id: string) => {
      const deletedObj = projectsRef.current[id];
      const deletedTitle = deletedObj?.title;
      const wasTopic = isTopicProject(deletedObj);
      const detachedChildren: ProjectTask[] = [];
      setProjects((prev) => {
        const next = { ...prev };
        delete next[id];
        if (wasTopic) {
          const stamp = nowProjectStamp();
          for (const [cid, cp] of Object.entries(next)) {
            if (cp.topicId === id) {
              const updatedChild: ProjectTask = { ...cp, topicId: undefined, updatedAt: stamp };
              next[cid] = updatedChild;
              detachedChildren.push(updatedChild);
            }
          }
        }
        return next;
      });
      for (const child of detachedChildren) {
        projSelfSavedAtRef.current[child.id] = Date.now();
        projLastSelfContentRef.current[child.id] = projectToMarkdown(child).trim();
        void saveProject(child);
      }
      if (footprintSaveTimerRef.current) {
        window.clearTimeout(footprintSaveTimerRef.current);
        footprintSaveTimerRef.current = null;
      }
      const deletedFpSlice = extractProjectFootprintSlice(footprintsRef.current, id);
      const { next: nextFp, changed: fpChanged } = removeProjectFromFootprints(
        footprintsRef.current,
        id
      );
      if (fpChanged) {
        footprintsRef.current = nextFp;
        setFootprints(nextFp);
        if (!isTauriRuntime()) {
          scheduleFootprintsSave(nextFp);
        }
      }
      delete projLastSelfContentRef.current[id];
      delete projSelfSavedAtRef.current[id];
      setHoveredTopicDrawer((cur) => (cur?.topicId === id ? null : cur));
      setActivePageTab((cur) => (cur === id ? "weekly" : cur));
      await deleteProject(id, deletedTitle, deletedFpSlice);
      const prefs=settingsRef.current;
      if (pinRank(prefs.sidebarPinnedTaskRanks,id)) {
        const pins={...prefs.sidebarPinnedTaskRanks}; delete pins[id];
        updateSettings({sidebarPinnedTaskRanks:pins});
      }
    },
    [scheduleFootprintsSave,updateSettings]
  );

  const handleDetachProjectWindow = useCallback(async (id: string) => {
    if (!isTauriRuntime()) return;
    await flushAllPendingSaves();
    await openProjectWindow(id);
    setActivePageTab((cur) => (cur === id ? "weekly" : cur));
  }, [flushAllPendingSaves]);

  // Pointer-event drag-to-reorder for top Long-Term Task tabs.
  // Uses pointer events instead of HTML5 draggable because Tauri v2 Windows WebView2 intercepts
  // native dragover/drop events when dragDropEnabled is active. Preserves drag-outside-window
  // to detach a standalone sticky window and does not conflict with weekly todo pointer dragging.
  const startProjectTabPointerDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, projId: string, projTitle: string) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement).closest("button")) return;
      e.preventDefault();

      const captureEl = e.currentTarget;
      const pointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      let lastX = startX;
      let lastY = startY;
      let started = false;
      let outsideWindow = false;
      let currentIndicator: { targetId: string; position: "before" | "after" } | null = null;
      let autoScrollRaf: number | null = null;
      const prevUserSelect = document.body.style.userSelect;

      const computeDropTarget = (cx: number, cy: number) => {
        const isOutside =
          isTauriRuntime() &&
          (cx < -16 || cx > window.innerWidth + 16 || cy < -16 || cy > window.innerHeight + 16);
        if (isOutside) {
          return { outside: true, indicator: null as typeof currentIndicator };
        }
        const strip = tabStripRef.current;
        if (!strip) return { outside: false, indicator: null as typeof currentIndicator };
        const stripRect = strip.getBoundingClientRect();
        if (cy < stripRect.top - 56 || cy > stripRect.bottom + 56) {
          return { outside: false, indicator: null as typeof currentIndicator };
        }
        const tabs = Array.from(strip.querySelectorAll<HTMLElement>("[data-project-tab]"));
        let best: { targetId: string; position: "before" | "after"; dist: number } | null = null;
        for (const el of tabs) {
          const id = el.dataset.projectTab;
          if (!id || id === "__new__" || id === projId) continue;
          const rect = el.getBoundingClientRect();
          const dist = cx < rect.left ? rect.left - cx : cx > rect.right ? cx - rect.right : 0;
          const position: "before" | "after" =
            cx < rect.left + rect.width / 2 ? "before" : "after";
          if (!best || dist < best.dist) {
            best = { targetId: id, position, dist };
          }
        }
        return {
          outside: false,
          indicator: best ? { targetId: best.targetId, position: best.position } : null
        };
      };

      const applyDropPreview = (cx: number, cy: number) => {
        const res = computeDropTarget(cx, cy);
        outsideWindow = res.outside;
        currentIndicator = res.indicator;
        setProjectTabDropIndicator((prev) => {
          if (!res.indicator) return prev ? null : prev;
          if (
            prev &&
            prev.targetId === res.indicator.targetId &&
            prev.position === res.indicator.position
          ) {
            return prev;
          }
          return res.indicator;
        });
        setProjectTabDragGhost({
          title: projTitle,
          x: cx,
          y: cy,
          outsideWindow: res.outside
        });
      };

      const tickAutoScroll = () => {
        if (!started) return;
        const strip = tabStripRef.current;
        if (strip && !outsideWindow && strip.scrollWidth > strip.clientWidth) {
          const rect = strip.getBoundingClientRect();
          const edge = 28;
          if (lastX < rect.left + edge && strip.scrollLeft > 0) {
            strip.scrollLeft = Math.max(0, strip.scrollLeft - 6);
            applyDropPreview(lastX, lastY);
          } else if (
            lastX > rect.right - edge &&
            strip.scrollLeft + strip.clientWidth < strip.scrollWidth
          ) {
            strip.scrollLeft = Math.min(strip.scrollWidth - strip.clientWidth, strip.scrollLeft + 6);
            applyDropPreview(lastX, lastY);
          }
        }
        autoScrollRaf = window.requestAnimationFrame(tickAutoScroll);
      };

      const cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKeyDown);
        if (autoScrollRaf !== null) {
          window.cancelAnimationFrame(autoScrollRaf);
          autoScrollRaf = null;
        }
        document.body.style.userSelect = prevUserSelect;
        try {
          if (captureEl.hasPointerCapture(pointerId)) {
            captureEl.releasePointerCapture(pointerId);
          }
        } catch {
          // ignore if element was unmounted or capture already released
        }
        setDraggingProjectTabId(null);
        setProjectTabDropIndicator(null);
        setProjectTabDragGhost(null);
      };

      const onMove = (ev: PointerEvent) => {
        lastX = ev.clientX;
        lastY = ev.clientY;
        if (!started) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return;
          started = true;
          document.body.style.userSelect = "none";
          setDraggingProjectTabId(projId);
          try {
            captureEl.setPointerCapture(pointerId);
          } catch {
            // ignore
          }
          autoScrollRaf = window.requestAnimationFrame(tickAutoScroll);
        }
        applyDropPreview(ev.clientX, ev.clientY);
      };

      const onUp = (ev: PointerEvent) => {
        if (started) {
          const finalRes = computeDropTarget(ev.clientX, ev.clientY);
          outsideWindow = finalRes.outside;
          currentIndicator = finalRes.indicator;
        }
        const wasStarted = started;
        const shouldDetach = outsideWindow;
        const dropTarget = currentIndicator;
        cleanup();

        if (!wasStarted) return;
        suppressNextTabClickRef.current = true;
        window.setTimeout(() => {
          suppressNextTabClickRef.current = false;
        }, 140);

        if (shouldDetach && isTauriRuntime()) {
          handleDetachProjectWindow(projId);
        } else if (dropTarget) {
          const moved = reorderProjectTabs(projId, dropTarget.targetId, dropTarget.position);
          if (moved) {
            setStatusText("已调整长任务顺序 ✓");
            window.setTimeout(() => setStatusText("已保存"), 1500);
          }
        }
      };

      const onCancel = () => {
        const wasStarted = started;
        cleanup();
        if (wasStarted) {
          suppressNextTabClickRef.current = true;
          window.setTimeout(() => {
            suppressNextTabClickRef.current = false;
          }, 140);
        }
      };

      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === "Escape") {
          ev.preventDefault();
          onCancel();
        }
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKeyDown);
    },
    [handleDetachProjectWindow, reorderProjectTabs]
  );

  const [pastWeeksCount, setPastWeeksCount] = useState(2);
  const [futureWeeksCount, setFutureWeeksCount] = useState(2);
  const [collapsedWeekBlocks, setCollapsedWeekBlocks] = useState<Record<number, boolean>>({});
  const [tfDateJumpOpen, setTfDateJumpOpen] = useState(false);
  const [tfJumpDateValue, setTfJumpDateValue] = useState(todayYMD);
  const didAutoScrollTodayRef = useRef(false);

  const currentWeekDates = useMemo(
    () => getWeekRange(todayYMD, settings.weekMode, weekOffset),
    [todayYMD, settings.weekMode, weekOffset]
  );

  const visibleWeekBlocks = useMemo(() => {
    const startOff = weekOffset - pastWeeksCount;
    const endOff = weekOffset + futureWeeksCount;
    const formatRelLabel = (off: number): string => {
      if (off === 0) return "本周";
      if (off === -1) return "上周";
      if (off === -2) return "上上周";
      if (off < -2) return `${Math.abs(off)}周前`;
      if (off === 1) return "下周";
      if (off === 2) return "下下周";
      return `${off}周后`;
    };
    const blocks: Array<{
      offset: number;
      dates: string[];
      kind: "past" | "current" | "future";
      label: string;
      rangeLabel: string;
    }> = [];
    for (let off = startOff; off <= endOff; off++) {
      const dates = getWeekRange(todayYMD, settings.weekMode, off);
      blocks.push({
        offset: off,
        dates,
        kind: off < 0 ? "past" : off === 0 ? "current" : "future",
        label: formatRelLabel(off),
        rangeLabel: `${shortMD(dates[0])} – ${shortMD(dates[6])}`
      });
    }
    return blocks;
  }, [todayYMD, settings.weekMode, weekOffset, pastWeeksCount, futureWeeksCount]);

  const visibleDateSet = useMemo(() => {
    const s = new Set<string>();
    for (const blk of visibleWeekBlocks) {
      for (const d of blk.dates) s.add(d);
    }
    return s;
  }, [visibleWeekBlocks]);

  const archivedWeeks = useMemo(
    () => computeArchivedWeeks(notes, todayYMD, settings.weekMode),
    [notes, todayYMD, settings.weekMode]
  );

  const olderArchivedWeeks = useMemo(
    () => archivedWeeks.filter((g) => g.days.some((d) => !visibleDateSet.has(d))),
    [archivedWeeks, visibleDateSet]
  );

  // Pixel-exact flush-top scroll right underneath the sticky bar (zero previous-day lines peeking above)
  const scrollDayFlushTop = useCallback((ymd: string, smooth = true) => {
    const run = () => {
      const mainEl = mainScrollRef.current;
      const target =
        document.getElementById(`day-block-${ymd}`) ||
        document.getElementById("week-block-0");
      if (!mainEl || !target) return;
      const stickyBar = mainEl.querySelector<HTMLElement>("[data-tf-sticky-bar]");
      const stickyHeight = stickyBar ? stickyBar.getBoundingClientRect().height : 42;
      const mainRect = mainEl.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const desiredTop = Math.max(
        0,
        mainEl.scrollTop + (targetRect.top - mainRect.top) - stickyHeight - 6
      );
      mainEl.scrollTo({ top: desiredTop, behavior: smooth ? "smooth" : "auto" });
    };
    window.requestAnimationFrame(() => {
      run();
      window.setTimeout(run, 55);
    });
  }, []);

  const jumpToLiveToday = useCallback(
    (opts?: { closePopover?: boolean; flash?: boolean }) => {
      const liveToday = getTodayYMD();
      if (liveToday !== todayYMDRef.current) {
        todayYMDRef.current = liveToday;
        setTodayYMD(liveToday);
        void ensureDailyBackup();
      }
      setWeekOffset(0);
      setActiveDay(liveToday);
      setSelectedDailyNoteYmd(liveToday);
      setCollapsedWeekBlocks((prev) => (prev[0] ? { ...prev, 0: false } : prev));
      if (settingsRef.current.collapsedDays?.[liveToday]) {
        const nextMap = { ...settingsRef.current.collapsedDays };
        delete nextMap[liveToday];
        updateSettings({ collapsedDays: nextMap });
      }
      if (opts?.closePopover) setPopover(null);
      if (opts?.flash) {
        setFlashedDay(liveToday);
        window.setTimeout(() => setFlashedDay((c) => (c === liveToday ? null : c)), 1300);
      }
      // Wait an extra frame if todayYMD just rolled over so the new week block DOM mounts first
      window.requestAnimationFrame(() => scrollDayFlushTop(liveToday, true));
    },
    [scrollDayFlushTop, updateSettings]
  );

  // Always default-focus Today flush-top whenever launching or returning to Time Flow from any other page
  // (skipped only when user explicitly jumped to a specific other date via jumpToDate)
  useEffect(() => {
    if (!loaded || activePageTab !== "weekly") return;
    if (didAutoScrollTodayRef.current) {
      didAutoScrollTodayRef.current = false;
      return;
    }
    setWeekOffset(0);
    setActiveDay(todayYMD);
    setCollapsedWeekBlocks((prev) => (prev[0] ? { ...prev, 0: false } : prev));
    if (settingsRef.current.collapsedDays?.[todayYMD]) {
      const nextMap = { ...settingsRef.current.collapsedDays };
      delete nextMap[todayYMD];
      updateSettings({ collapsedDays: nextMap });
    }
    scrollDayFlushTop(todayYMD, false);
  }, [loaded, activePageTab, todayYMD, scrollDayFlushTop, updateSettings]);

  const focusLineEl = useCallback(
    (lineId: string, positionOrOpts: "end" | "start" | CaretPlacementOptions = "end") => {
      const opts: CaretPlacementOptions =
        typeof positionOrOpts === "string"
          ? { position: positionOrOpts }
          : positionOrOpts;
      const placeCaret = (el: HTMLElement) => {
        placeCaretInEditable(el, opts);
      };
      if (opts.immediate) {
        const existing = document.querySelector<HTMLElement>(`[data-line-id="${lineId}"]`);
        if (existing) {
          placeCaret(existing);
          return;
        }
      }
      window.requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(`[data-line-id="${lineId}"]`);
        if (el) {
          placeCaret(el);
          return;
        }
        window.setTimeout(() => {
          const retryEl = document.querySelector<HTMLElement>(`[data-line-id="${lineId}"]`);
          if (retryEl) placeCaret(retryEl);
        }, 24);
      });
    },
    []
  );

  const activateDay = (ymd: string) => {
    setActiveDay(ymd);
    const existing = notes[ymd] || [];
    if (existing.length === 0) {
      const newLine: NoteLine = { id: uid(), type: "todo", done: false, html: "", syncVersion: 1 };
      mutateDay(ymd, () => [newLine]);
      setActiveLineId(newLine.id);
      focusLineEl(newLine.id, "end");
    } else {
      const last = existing[existing.length - 1];
      setActiveLineId(last.id);
      focusLineEl(last.id, "end");
    }
  };

  const addQuickLineToToday = () => {
    setWeekOffset(0);
    setCollapsedWeekBlocks((prev) => (prev[0] ? { ...prev, 0: false } : prev));
    setActiveDay(todayYMD);
    const existing = notes[todayYMD] || [];
    const last = existing[existing.length - 1];
    if (!last || last.type === "image" || stripHtml(last.html) !== "") {
      const newLine: NoteLine = { id: uid(), type: "todo", done: false, html: "", syncVersion: 1 };
      mutateDay(todayYMD, (prev) => [...prev, newLine]);
      setActiveLineId(newLine.id);
      focusLineEl(newLine.id, "end");
    } else {
      setActiveLineId(last.id);
      focusLineEl(last.id, "end");
    }
  };

  const jumpToDate = (ymd: string, preciseSearch = false) => {
    if (preciseSearch ? activePageTab !== "weekly" : ymd !== todayYMD) {
      didAutoScrollTodayRef.current = true;
    }
    const target = parseYMD(ymd);
    const base = parseYMD(todayYMD);
    let offset = 0;
    if (settings.weekMode === "rolling") {
      offset = Math.floor((target.getTime() - base.getTime()) / (7 * 86400000));
    } else {
      const getMon = (dt: Date) => {
        const c = new Date(dt);
        const dow = c.getDay();
        c.setDate(c.getDate() + (dow === 0 ? -6 : 1 - dow));
        return c;
      };
      offset = Math.round((getMon(target).getTime() - getMon(base).getTime()) / (7 * 86400000));
    }
    const minVisible = weekOffset - pastWeeksCount;
    const maxVisible = weekOffset + futureWeeksCount;
    if (offset < minVisible || offset > maxVisible) {
      setWeekOffset(offset);
    }
    setCollapsedWeekBlocks((prev) => (prev[offset] ? { ...prev, [offset]: false } : prev));
    setActiveDay(ymd);
    setPopover(null);
    if (!preciseSearch) {
      setFlashedDay(ymd);
      window.setTimeout(() => scrollDayFlushTop(ymd, true), 45);
      window.setTimeout(() => setFlashedDay(null), 1400);
    }
  };

  // --- IME-Safe Line Callbacks ---
  const handleFocusLine = useCallback((ymd: string, lineId: string) => {
    setActiveDay(ymd);
    setActiveLineId(lineId);
  }, []);

  const handleCommitHtml = useCallback(
    (ymd: string, lineId: string, html: string) => {
      if (ymd.startsWith("proj:")) {
        const projId = ymd.slice(5);
        const nowStamp = nowProjectStamp();
        mutateProject(projId, (prev) => ({
          ...prev,
          updatedAt: nowStamp,
          lines: prev.lines.map((l) => (l.id === lineId ? { ...l, html } : l))
        }));
        return;
      }
      mutateDay(ymd, (prev) =>
        prev.map((l) => {
          if (l.id !== lineId) return l;
          if (!l.origin && ymd !== todayYMD && stripHtml(l.html) === "" && stripHtml(html) !== "") {
            return { ...l, html, origin: formatOriginValue(todayYMD) };
          }
          return { ...l, html };
        })
      );
    },
    [mutateDay, mutateProject, todayYMD]
  );

  const clearSavedSelection = useCallback(() => {
    savedSelectionRef.current = null;
    setSavedSelection(null);
    emitSelectionState({ active: false, preview: "", currentColor: null });
  }, []);

  const applyColorToSavedSelection = useCallback(
    (hex: string | null): boolean => {
      const saved = savedSelectionRef.current;
      if (!saved) return false;
      const el = document.querySelector<HTMLDivElement>(`[data-line-id="${saved.lineId}"]`);
      if (!el) return false;

      const nextHtml = applyColorToElementRange(el, saved.start, saved.end, hex);
      handleCommitHtml(saved.ymd, saved.lineId, nextHtml);

      const updated: SavedTextSelection = { ...saved, currentColor: hex };
      savedSelectionRef.current = updated;
      setSavedSelection(updated);
      if (hex) setLastInlineColor(hex);
      emitSelectionState({ active: true, preview: updated.preview, currentColor: hex });
      return true;
    },
    [handleCommitHtml]
  );

  // Track mouse text selection inside EditableLine so partial coloring works seamlessly across windows
  useEffect(() => {
    const syncSelection = () => {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
        const anchor = sel.anchorNode;
        const anchorEl = anchor
          ? anchor.nodeType === Node.ELEMENT_NODE
            ? (anchor as HTMLElement)
            : anchor.parentElement
          : null;
        const lineEl = anchorEl?.closest<HTMLDivElement>("[data-line-id]");
        const ymd = lineEl?.dataset.ymd;
        const lineId = lineEl?.dataset.lineId;
        if (lineEl && ymd && lineId) {
          const info = getSelectionInElement(lineEl);
          if (info) {
            const next: SavedTextSelection = {
              active: true,
              ymd,
              lineId,
              start: info.start,
              end: info.end,
              preview: info.preview,
              currentColor: info.currentColor
            };
            savedSelectionRef.current = next;
            setSavedSelection(next);
            emitSelectionState({
              active: true,
              preview: next.preview,
              currentColor: next.currentColor
            });
            return;
          }
        }
      }

      // Only clear saved selection when main window actually has focus and user isn't interacting with inline color controls
      if (!document.hasFocus()) return;
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl?.closest("[data-inline-color-control]")) return;
      if (savedSelectionRef.current) {
        clearSavedSelection();
      }
    };

    document.addEventListener("selectionchange", syncSelection);
    return () => document.removeEventListener("selectionchange", syncSelection);
  }, [clearSavedSelection]);

  // Listen to commands emitted from the independent floating Appearance window
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    listenSettingsPatch((patch) => updateSettings(patch)).then((u) => u && cleanups.push(u));
    listenApplySelectionColor(({ color }) => {
      applyColorToSavedSelection(color);
    }).then((u) => u && cleanups.push(u));
    listenClearSelection(() => clearSavedSelection()).then((u) => u && cleanups.push(u));
    listenAppearanceReady(() => {
      emitSettingsSync(settingsRef.current);
      const s = savedSelectionRef.current;
      emitSelectionState(
        s
          ? { active: true, preview: s.preview, currentColor: s.currentColor }
          : { active: false, preview: "", currentColor: null }
      );
    }).then((u) => u && cleanups.push(u));
    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [updateSettings, applyColorToSavedSelection, clearSavedSelection]);

  const handleConvertPrefix = useCallback(
    (
      ymd: string,
      lineId: string,
      newType: "todo" | "bullet" | "numbered",
      cleanedHtml: string,
      numberStyle?: NumberStyle
    ) => {
      mutateDay(ymd, (prev) =>
        prev.map((l) =>
          l.id === lineId
            ? {
                ...l,
                type: newType,
                done: false,
                doing: false,
                numberStyle: newType === "numbered" ? numberStyle || "arabic" : undefined,
                html: cleanedHtml,
                syncVersion: (l.syncVersion ?? 0) + 1
              }
            : l
        )
      );
      focusLineEl(lineId, "end");
    },
    [mutateDay, focusLineEl]
  );

  const getSubtreeEnd = (list: NoteLine[], rootIdx: number): number => {
    const rootIndent = list[rootIdx]?.indent ?? 0;
    let end = rootIdx + 1;
    while (end < list.length && list[end].type !== "image" && (list[end].indent ?? 0) > rootIndent) {
      end++;
    }
    return end;
  };

  const outdentDaySubtreeSafely = useCallback((prev: NoteLine[], i: number): NoteLine[] => {
    const curIndent = Math.max(0, Math.min(MAX_INDENT, prev[i].indent ?? 0));
    if (curIndent <= 0) return prev;
    const ownSubEnd = getSubtreeEnd(prev, i);
    let parentSubEnd = ownSubEnd;
    while (
      parentSubEnd < prev.length &&
      prev[parentSubEnd].type !== "image" &&
      (prev[parentSubEnd].indent ?? 0) >= curIndent
    ) {
      parentSubEnd++;
    }
    const targetParentIndent = Math.max(0, curIndent - 1);
    const parentSiblingTpl = inferSiblingTemplate(prev, targetParentIndent, i - 1, prev[i].id);
    const moved = prev.slice(i, ownSubEnd).map((l, relIdx) => {
      let nextType = l.type;
      let nextNumStyle = l.numberStyle;
      if (relIdx === 0) {
        const isEmpty = stripHtml(l.html) === "";
        if (parentSiblingTpl?.type === "todo" && parentSiblingTpl.numberStyle) {
          if (l.type === "todo") {
            nextNumStyle = parentSiblingTpl.numberStyle;
          } else if (l.type === "numbered" && isEmpty) {
            nextType = "todo";
            nextNumStyle = parentSiblingTpl.numberStyle;
          }
        } else if (parentSiblingTpl?.type === "numbered") {
          if (l.type === "todo" && !l.numberStyle && isEmpty) {
            nextType = "numbered";
            nextNumStyle = parentSiblingTpl.numberStyle;
          } else if (l.type === "numbered") {
            nextNumStyle = parentSiblingTpl.numberStyle;
          }
        } else if (
          parentSiblingTpl?.type === "todo" &&
          !parentSiblingTpl.numberStyle &&
          l.type === "todo" &&
          l.numberStyle &&
          isEmpty
        ) {
          nextNumStyle = undefined;
        }
      }
      return {
        ...l,
        type: nextType,
        numberStyle: nextNumStyle,
        indent: Math.max(0, (l.indent ?? 0) - 1)
      };
    });
    const next = [...prev];
    if (parentSubEnd > ownSubEnd) {
      const siblingsAfter = prev.slice(ownSubEnd, parentSubEnd);
      next.splice(i, parentSubEnd - i, ...siblingsAfter, ...moved);
    } else {
      next.splice(i, ownSubEnd - i, ...moved);
    }
    return next;
  }, []);

  const handleIndentChange = useCallback(
    (ymd: string, lineId: string, delta: 1 | -1) => {
      const list = notes[ymd] || [];
      const idx = list.findIndex((l) => l.id === lineId);
      if (idx === -1) return;
      const cur = list[idx];
      if (cur.type === "image") return;
      const curIndent = Math.max(0, Math.min(MAX_INDENT, cur.indent ?? 0));

      if (delta === 1) {
        let prevText: NoteLine | null = null;
        for (let p = idx - 1; p >= 0; p--) {
          if (list[p].type !== "image") {
            prevText = list[p];
            break;
          }
        }
        if (!prevText) return;
        const prevIndent = Math.max(0, Math.min(MAX_INDENT, prevText.indent ?? 0));
        const maxAllowed = Math.min(MAX_INDENT, prevIndent + 1);
        if (curIndent >= maxAllowed) return;

        // Uncollapse the new parent (indent === curIndent) so this line stays visible
        for (let p = idx - 1; p >= 0; p--) {
          if (list[p].type !== "image" && (list[p].indent ?? 0) === curIndent) {
            const collapseKey = `${ymd}:${list[p].id}`;
            setCollapsedParents((prev) => (prev[collapseKey] ? { ...prev, [collapseKey]: false } : prev));
            break;
          }
        }

        mutateDay(ymd, (prev) => {
          const i = prev.findIndex((l) => l.id === lineId);
          if (i === -1) return prev;
          const nextIndent = Math.min(MAX_INDENT, (prev[i].indent ?? 0) + 1);
          const targetSiblingTpl = inferSiblingTemplate(prev, nextIndent, i - 1, prev[i].id);
          const subEnd = getSubtreeEnd(prev, i);
          return prev.map((l, k) => {
            if (k < i || k >= subEnd) return l;
            let nextType = l.type;
            let nextNumStyle = l.numberStyle;
            if (k === i) {
              const isEmpty = stripHtml(l.html) === "";
              if (targetSiblingTpl?.type === "todo" && targetSiblingTpl.numberStyle) {
                if (l.type === "todo" || (l.type === "numbered" && isEmpty)) {
                  nextType = "todo";
                  nextNumStyle = targetSiblingTpl.numberStyle;
                }
              } else if (targetSiblingTpl?.type === "numbered") {
                if (l.type === "numbered" || (l.type === "todo" && isEmpty)) {
                  nextType = "numbered";
                  nextNumStyle = targetSiblingTpl.numberStyle;
                }
              } else if (
                l.type === "todo" &&
                l.numberStyle &&
                isEmpty &&
                targetSiblingTpl &&
                !targetSiblingTpl.numberStyle
              ) {
                nextNumStyle = undefined;
              }
            }
            return {
              ...l,
              type: nextType,
              numberStyle: nextNumStyle,
              indent: Math.min(MAX_INDENT, (l.indent ?? 0) + 1)
            };
          });
        });
      } else {
        if (curIndent <= 0) return;
        mutateDay(ymd, (prev) => {
          const i = prev.findIndex((l) => l.id === lineId);
          if (i === -1) return prev;
          return outdentDaySubtreeSafely(prev, i);
        });
        focusLineEl(lineId, "start");
      }
    },
    [notes, mutateDay, outdentDaySubtreeSafely, focusLineEl]
  );

  const addSubtaskUnder = useCallback(
    (ymd: string, parentLineId: string) => {
      const list = notes[ymd] || [];
      const pCheck = list.find((l) => l.id === parentLineId);
      if (!pCheck || pCheck.type === "image" || (pCheck.indent ?? 0) >= MAX_INDENT) return;

      const collapseKey = `${ymd}:${parentLineId}`;
      setCollapsedParents((prev) => (prev[collapseKey] ? { ...prev, [collapseKey]: false } : prev));

      const newLineId = uid();
      mutateDay(ymd, (prev) => {
        const parentIdx = prev.findIndex((l) => l.id === parentLineId);
        if (parentIdx === -1) return prev;
        const parent = prev[parentIdx];
        const parentIndent = Math.max(0, Math.min(MAX_INDENT, parent.indent ?? 0));
        if (parentIndent >= MAX_INDENT) return prev;
        const childIndent = parentIndent + 1;
        const insertAt = getSubtreeEnd(prev, parentIdx);
        const siblingTpl =
          insertAt > parentIdx + 1 ? inferSiblingTemplate(prev, childIndent, insertAt - 1) : null;
        const childLine: NoteLine = {
          id: newLineId,
          type: siblingTpl ? siblingTpl.type : parent.type === "todo" ? "todo" : "bullet",
          done: false,
          numberStyle: siblingTpl ? siblingTpl.numberStyle : undefined,
          html: "",
          indent: childIndent,
          syncVersion: 1
        };
        const copy = [...prev];
        copy.splice(insertAt, 0, childLine);
        return copy;
      });
      setActiveDay(ymd);
      setActiveLineId(newLineId);
      focusLineEl(newLineId, "end");
    },
    [notes, mutateDay, focusLineEl]
  );

  const handleSplitEnter = useCallback(
    (ymd: string, lineId: string, beforeHtml: string, afterHtml: string) => {
      const list = notes[ymd] || [];
      const snapCur = list.find((l) => l.id === lineId);
      // Pressing Enter on an empty indented line safely outdents 1 level (Word / Notion flow)
      if (
        snapCur &&
        stripHtml(beforeHtml) === "" &&
        stripHtml(afterHtml) === "" &&
        (snapCur.indent ?? 0) > 0
      ) {
        mutateDay(ymd, (prev) => {
          const i = prev.findIndex((l) => l.id === lineId);
          if (i === -1) return prev;
          return outdentDaySubtreeSafely(prev, i);
        });
        focusLineEl(lineId, "start");
        return;
      }

      const newLineId = uid();
      mutateDay(ymd, (prev) => {
        const idx = prev.findIndex((l) => l.id === lineId);
        if (idx === -1) return prev;
        const cur = prev[idx];
        const nextType: LineType =
          cur.type === "todo" || cur.type === "bullet" || cur.type === "numbered"
            ? cur.type
            : "bullet";
        const curIndent = Math.max(0, Math.min(MAX_INDENT, cur.indent ?? 0));
        const siblingTpl =
          nextType === "todo" && !cur.numberStyle
            ? inferSiblingTemplate(prev, curIndent, idx)
            : null;
        const newLine: NoteLine = {
          id: newLineId,
          type: nextType,
          done: false,
          numberStyle:
            nextType === "numbered"
              ? cur.numberStyle || "arabic"
              : nextType === "todo"
                ? cur.numberStyle ||
                  (siblingTpl?.type === "todo" ? siblingTpl.numberStyle : undefined)
                : undefined,
          html: afterHtml,
          indent: curIndent,
          syncVersion: 1
        };
        const copy = prev.map((l) =>
          l.id === lineId ? { ...l, html: beforeHtml, syncVersion: (l.syncVersion ?? 0) + 1 } : l
        );
        let insertAt = idx + 1;
        // When pressing Enter at the end of a parent that already has subtasks,
        // place the new sibling line after its entire subtree so children stay attached.
        if (stripHtml(afterHtml) === "" && copy[insertAt] && copy[insertAt].type !== "image" && (copy[insertAt].indent ?? 0) > curIndent) {
          insertAt = getSubtreeEnd(copy, idx);
        }
        copy.splice(insertAt, 0, newLine);
        return copy;
      });
      setActiveLineId(newLineId);
      focusLineEl(newLineId, "start");
    },
    [notes, mutateDay, outdentDaySubtreeSafely, focusLineEl]
  );

  const handleBackspaceEmptyOrStart = useCallback(
    (ymd: string, lineId: string, isEmpty: boolean, remainingHtml: string) => {
      const list = notes[ymd] || [];
      const idx = list.findIndex((l) => l.id === lineId);
      if (idx === -1) return;
      const cur = list[idx];
      const curIndent = Math.max(0, Math.min(MAX_INDENT, cur.indent ?? 0));

      // 1. Empty line: delete directly in 1 keypress regardless of indent; promote ONLY its own original children
      if (isEmpty) {
        if (list.length > 1) {
          const prevLine = idx > 0 ? list[idx - 1] : list[idx + 1];
          mutateDay(ymd, (prev) => {
            const pIdx = prev.findIndex((l) => l.id === lineId);
            if (pIdx === -1) return prev;
            const subEnd = getSubtreeEnd(prev, pIdx);
            const promoted = prev.map((l, k) =>
              k > pIdx && k < subEnd ? { ...l, indent: Math.max(0, (l.indent ?? 0) - 1) } : l
            );
            promoted.splice(pIdx, 1);
            return promoted;
          });
          if (prevLine && prevLine.type !== "image") {
            setActiveLineId(prevLine.id);
            focusLineEl(prevLine.id, idx > 0 ? "end" : "start");
          }
        }
        return;
      }

      // 2. Non-empty line with caret at start (offset 0):
      // Never outdent (prevents hijacking siblings); only merge upward into same-level previous leaf line
      const hasChildren = getSubtreeEnd(list, idx) > idx + 1;
      if (
        idx > 0 &&
        !hasChildren &&
        list[idx - 1].type !== "image" &&
        (list[idx - 1].indent ?? 0) === curIndent
      ) {
        const prevLine = list[idx - 1];
        const mergedHtml = (prevLine.html || "") + (remainingHtml || "");
        mutateDay(ymd, (prev) =>
          prev
            .filter((l) => l.id !== lineId)
            .map((l) =>
              l.id === prevLine.id
                ? { ...l, html: mergedHtml, syncVersion: (l.syncVersion ?? 0) + 1 }
                : l
            )
        );
        setActiveLineId(prevLine.id);
        focusLineEl(prevLine.id, "end");
      }
    },
    [notes, mutateDay, focusLineEl]
  );

  const handleNavigateArrow = useCallback(
    (ymd: string, lineId: string, dir: "up" | "down", preferredX?: number | null) => {
      const raw = notes[ymd] || [];
      const visible: NoteLine[] = [];
      const stack: Array<{ id: string; indent: number; collapsed: boolean }> = [];
      for (const l of raw) {
        if (l.type === "image") continue;
        const depth = Math.max(0, Math.min(MAX_INDENT, l.indent ?? 0));
        while (stack.length > 0 && stack[stack.length - 1].indent >= depth) {
          stack.pop();
        }
        const hiddenByAncestor = stack.some((anc) => anc.collapsed);
        if (!hiddenByAncestor) {
          visible.push(l);
        }
        stack.push({ id: l.id, indent: depth, collapsed: Boolean(collapsedParents[`${ymd}:${l.id}`]) });
      }
      const idx = visible.findIndex((l) => l.id === lineId);
      if (idx === -1) return;
      const target = dir === "up" ? visible[idx - 1] : visible[idx + 1];
      if (target) {
        setActiveLineId(target.id);
        focusLineEl(target.id, {
          position: dir === "up" ? "end" : "start",
          preferredX,
          edge: dir === "up" ? "bottom" : "top",
          immediate: true
        });
      }
    },
    [notes, collapsedParents, focusLineEl]
  );

  const insertImageFile = useCallback(
    async (ymd: string, file: File) => {
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl?.matches("[data-notes-textarea]")) {
        window.dispatchEvent(
          new CustomEvent("flownote:notes-format", { detail: { action: "image", file } })
        );
        return;
      }
      const assetSrc = await saveImageAsset(file);
      const imgLine: NoteLine = {
        id: uid(),
        type: "image",
        done: false,
        html: "",
        indent: 0,
        src: assetSrc,
        name: file.name || "pasted.png"
      };
      if (ymd.startsWith("proj:")) {
        const pid = ymd.slice(5);
        mutateProject(pid, (prev) => ({
          ...prev,
          updatedAt: nowProjectStamp(),
          lines: [...prev.lines, imgLine]
        }));
        return;
      }
      if (activePageTab !== "weekly" && projects[activePageTab]) {
        mutateProject(activePageTab, (prev) => ({
          ...prev,
          updatedAt: nowProjectStamp(),
          lines: [...prev.lines, imgLine]
        }));
        return;
      }
      mutateDay(ymd, (prev) => [...prev, imgLine]);
    },
    [mutateDay, mutateProject, activePageTab, projects]
  );

  const execInlineFormat = (cmd: string) => {
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl?.matches("[data-notes-textarea]")) {
      window.dispatchEvent(new CustomEvent("flownote:notes-format", { detail: { action: cmd } }));
      return;
    }
    document.execCommand(cmd, false, undefined);
    if (activeDay && activeLineId) {
      const el = document.querySelector<HTMLDivElement>(`[data-line-id="${activeLineId}"]`);
      if (el) handleCommitHtml(activeDay, activeLineId, el.innerHTML);
    }
  };

  const toggleActiveLineType = (targetType: "bullet" | "todo") => {
    if (activePageTab !== "weekly" && projects[activePageTab]) {
      const proj = projects[activePageTab];
      const target = proj.lines.find((l) => l.id === activeLineId) || proj.lines[proj.lines.length - 1];
      if (!target || target.type === "image") {
        const newLine: NoteLine = { id: uid(), type: targetType, done: false, html: "", indent: 0, syncVersion: 1 };
        mutateProject(proj.id, (prev) => ({
          ...prev,
          updatedAt: nowProjectStamp(),
          lines: normalizeLineIndents([...prev.lines, newLine])
        }));
        setActiveLineId(newLine.id);
        focusLineEl(newLine.id, "end");
      } else {
        mutateProject(proj.id, (prev) => ({
          ...prev,
          updatedAt: nowProjectStamp(),
          lines: prev.lines.map((l) =>
            l.id === target.id ? { ...l, type: l.type === targetType ? "plain" : targetType } : l
          )
        }));
        focusLineEl(target.id, "end");
      }
      return;
    }

    const ymd = activeDay || todayYMD;
    const list = notes[ymd] || [];
    const target = list.find((l) => l.id === activeLineId) || list[list.length - 1];
    if (!target || target.type === "image") {
      const newLine: NoteLine = { id: uid(), type: targetType, done: false, html: "", indent: 0, syncVersion: 1 };
      mutateDay(ymd, (prev) => [...prev, newLine]);
      setActiveLineId(newLine.id);
      focusLineEl(newLine.id, "end");
    } else {
      mutateDay(ymd, (prev) =>
        prev.map((l) =>
          l.id === target.id ? { ...l, type: l.type === targetType ? "plain" : targetType } : l
        )
      );
      focusLineEl(target.id, "end");
    }
  };

  const indentActiveLine = (delta: 1 | -1) => {
    if (activePageTab !== "weekly" && projects[activePageTab]) {
      const proj = projects[activePageTab];
      const target = proj.lines.find((l) => l.id === activeLineId) || proj.lines[proj.lines.length - 1];
      if (!target || target.type === "image") return;
      const stamp = nowProjectStamp();
      mutateProject(proj.id, (prev) => {
        const idx = prev.lines.findIndex((l) => l.id === target.id);
        if (idx === -1) return prev;
        const cur = prev.lines[idx].indent ?? 0;
        let prevIndent = -1;
        for (let p = idx - 1; p >= 0; p--) {
          if (prev.lines[p].type !== "image") {
            prevIndent = prev.lines[p].indent ?? 0;
            break;
          }
        }
        const maxAllowed = prevIndent < 0 ? 0 : Math.min(MAX_INDENT, prevIndent + 1);
        const nextIndent = Math.max(0, Math.min(maxAllowed, cur + delta));
        if (nextIndent === cur) return prev;
        const diff = nextIndent - cur;
        const subEnd = getSubtreeEnd(prev.lines, idx);
        return {
          ...prev,
          updatedAt: stamp,
          lines: normalizeLineIndents(
            prev.lines.map((l, k) =>
              k >= idx && k < subEnd
                ? { ...l, indent: Math.max(0, Math.min(MAX_INDENT, (l.indent ?? 0) + diff)) }
                : l
            )
          )
        };
      });
      return;
    }

    const ymd = activeDay || todayYMD;
    const list = notes[ymd] || [];
    const target = list.find((l) => l.id === activeLineId) || list[list.length - 1];
    if (!target || target.type === "image") return;
    handleIndentChange(ymd, target.id, delta);
  };

  const carryOverDaysToToday = async (days: string[]) => {
    if(carryBusy.current)return;
    const plan=planCarryOver(notesRef.current,days,todayYMD);
    if(!plan){setStatusText("存在不同记录使用相同身份，请核对；未搬运任何原记录");return;}
    if(!plan.moved.length){setStatusText("没有待搬运事项");return;}
    carryBusy.current=true;setCarryBusyUi(true);
    const operation:CrossDateOperation={scope:"cross-date-target",mode:"move",targetDate:todayYMD,sourceDates:plan.sources.map(x=>x.date),itemIds:plan.moved.map(l=>l.id)};
    const targetBase=cancelPendingDaySave(todayYMD);
    const targetNote=dailyNotesRef.current[todayYMD];
    const originals=new Map(plan.sources.map(x=>[x.date,serializeDayForSync(x.before,dailyNotesRef.current[x.date])]));
    const failed:string[]=[];
    try{
      setStatusText("先保存并核验今日目标…");
      await saveDayNote(todayYMD,plan.nextTarget,targetNote,targetBase,{operation,requiredMoved:plan.moved});
      // Preserve any distinct current edits made during IO; never replace an entire day with stale UI.
      setNotes(prev=>{
        const present=prev[todayYMD]||[];
        const ids=new Set(present.map(l=>l.id));
        return {...prev,[todayYMD]:[...present,...plan.moved.filter(l=>!ids.has(l.id))]};
      });
      for(const s of plan.sources){
        try{
          if(serializeDayForSync(notesRef.current[s.date]||[],dailyNotesRef.current[s.date])!==originals.get(s.date))throw Error("原日期在搬运期间已改变");
          const sourceBase=cancelPendingDaySave(s.date);
          const sourceOperation:CrossDateOperation={...operation,scope:"cross-date-source",sourceDates:[s.date],itemIds:s.moved.map(l=>l.id)};
          await saveDayNote(s.date,s.after,dailyNotesRef.current[s.date],sourceBase,{operation:sourceOperation,requiredMoved:s.refs});
          const refByOriginal=new Map(s.original.map((l,i)=>[l.id,s.refs[i]]));
          // Apply the completed source replacement without touching unrelated rows added meanwhile.
          setNotes(prev=>({...prev,[s.date]:normalizeLineIndents((prev[s.date]||[]).map(l=>refByOriginal.get(l.id)||l))}));
          emitMigrationAudit({action:"carry_over",sourceKind:"daily",sourceId:s.date,targetKind:"daily",targetId:todayYMD,lines:s.original});
        }catch{failed.push(s.date);}
      }
      if(failed.length){setStatusText("今日目标已保存，部分旧日迁移登记未确认；排除冲突后再次搬运，不会重复");return;}
      setPersistenceNotice(n=>n&&matchesCrossDateOperation(n.operation,operation)?null:n);
      setCollapsedWeekBlocks(prev=>prev[0]?{...prev,0:false}:prev);
      setFlashedDay(todayYMD);scrollDayFlushTop(todayYMD,true);setStatusText("已迁移 "+plan.moved.length+" 项（不是已完成） ✓");
      window.setTimeout(()=>setFlashedDay(null),1400);
    }catch{
      setStatusText("今日目标保存未确认，旧日原记录保留");
    }finally{carryBusy.current=false;setCarryBusyUi(false);}
  };

  const carryOverArchiveTodos = (archiveKey: string) => {
    const g = archivedWeeks.find((x) => x.key === archiveKey);
    if (!g) return;
    carryOverDaysToToday(g.days);
  };

  const sidebarLaneFor = (id: string) => {
    const project=projectsRef.current[id], tid=project?.topicId;
    if(!tid||project.archived||isTopicProject(project))return [];
    const topic=projectsRef.current[tid], prefs=settingsRef.current;
    if(!topic||topic.archived||!isTopicProject(topic))return [];
    const children=sortedProjects.filter(t=>!t.archived&&!isTopicProject(t)&&t.topicId===tid);
    return resolveEffectiveTopicQueues(children,prefs.topicQueueLayouts?.[tid],topic.color||prefs.headerColor,categoryActivity)
      .find(l=>l.tasks.some(t=>t.id===id))?.tasks || [];
  };
  const changeSidebarPin = (id: string, op: PinAction) => {
    const next=changedSidebarPins(settingsRef.current.sidebarPinnedTaskRanks,sidebarLaneFor(id),id,op);
    if(next)updateSettings({sidebarPinnedTaskRanks:next});
  };
  const menuLane=projectTabContextMenu?.projectId?sidebarLaneFor(projectTabContextMenu.projectId):[];
  const menuPinIds=orderedSidebarTasks(menuLane,"manual",undefined,settings.sidebarPinnedTaskRanks)
    .filter(t=>pinRank(settings.sidebarPinnedTaskRanks,t.id)).map(t=>t.id);
  const searchHits = useMemo(() => buildSearchHits(projects, notes, dailyNotes, searchQuery), [projects, notes, dailyNotes, searchQuery]);
  const openSearchHit = (hit: SearchHit) => {
    if (!validateSearchHit(hit, projects, notes, dailyNotes)) { onSearchMiss(); return; }
    if(searchResultsRef.current)searchScrollRef.current=searchResultsRef.current.scrollTop;
    setSelectedSearchKey(hit.key);setShowSearch(false);setSearchNotice(null);
    setWeeklyFocusMemo(null);
    setProjectJumpSignal(null);
    const seq = ++searchSeq.current;
    setSearchJump({hit, seq});
    if (hit.kind.startsWith("project-")) {
      openTaskTab(hit.ownerId);
      return;
    }
    if (hit.kind === "daily-note") {
      setSelectedDailyNoteYmd(hit.ownerId);
      setActivePageTab("daily-notes");
      return;
    }
    const ymd=hit.ownerId;
    setActivePageTab("weekly");
    jumpToDate(ymd, true);
    // Expand a day in the UI without writing an outline/task change.
    if (settingsRef.current.collapsedDays?.[ymd]) {
      const nextMap={...settingsRef.current.collapsedDays};delete nextMap[ymd];
      updateSettings({collapsedDays:nextMap});
    }
    const parentKeys=ancestorIds(notes[ymd]||[],hit.lineId||"").map(id=>ymd+":"+id);
    setCollapsedParents(prev=>{const next={...prev};parentKeys.forEach(key=>delete next[key]);return next;});
  };
  const returnSearchResults=()=>{focusSearchReturn.current=true;setShowSearch(true);};
  useLayoutEffect(()=>{
    if(!showSearch||!searchResultsRef.current)return;
    const list=searchResultsRef.current;list.scrollTop=searchScrollRef.current;
    if(focusSearchReturn.current){
      focusSearchReturn.current=false;
      const hit=Array.from(list.querySelectorAll<HTMLButtonElement>("[data-search-key]")).find(el=>el.dataset.searchKey===selectedSearchKey);
      hit?.focus({preventScroll:true});
    }
  },[showSearch,selectedSearchKey]);
  const selectedSearchIndex=searchHits.findIndex(h=>h.key===selectedSearchKey);
  useEffect(() => {
    const j=searchJump;
    if (!j) return;
    const expected=j.hit.kind.startsWith("project-")?j.hit.ownerId:j.hit.kind==="daily-note"?"daily-notes":"weekly";
    if (activePageTab!==expected) {setSearchJump(null);return;}
    const timer=window.setTimeout(()=>setSearchJump(cur=>cur?.seq===j.seq?null:cur), 6500);
    return ()=>window.clearTimeout(timer);
  }, [searchJump, activePageTab]);
  useEffect(() => {
    const j=searchJump;
    if (!j || activePageTab!=="weekly" || !["daily-line","daily-memo"].includes(j.hit.kind)) return;
    const h=j.hit;
    return revealSearchElement(
      ()=>mainScrollRef.current?.querySelector<HTMLElement>('[data-outline-row-key="'+CSS.escape(h.ownerId+":"+h.lineId)+'"]')??null,
      onSearchMiss,
      h.kind==="daily-memo"?()=>{if(h.anchor&&h.lineId)setWeeklyFocusMemo({ymd:h.ownerId,lineId:h.lineId,logId:h.logId,search:{anchor:h.anchor,seq:j.seq,onMiss:onSearchMiss}});}:undefined
    );
  }, [searchJump,activePageTab,onSearchMiss]);

  // 20-second ticker for meeting reminders & upcoming strip freshness
  useEffect(() => {
    const timer = window.setInterval(() => setClockTick(Date.now()), 20_000);
    return () => window.clearInterval(timer);
  }, []);

  const upcomingEvents = useMemo(
    () => collectUpcomingEvents(notes, todayYMD, clockTick),
    [notes, todayYMD, clockTick]
  );

  // Automatic pre-meeting Windows Toast Notification
  useEffect(() => {
    const leadMin = settings.reminderLeadMinutes;
    if (!leadMin || leadMin <= 0) return;
    const now = Date.now();
    const leadMs = leadMin * 60 * 1000;

    for (const ev of upcomingEvents) {
      const diff = ev.timestampMs - now;
      if (diff <= leadMs && diff >= -60_000 && !notifiedIdsRef.current.has(ev.id)) {
        notifiedIdsRef.current.add(ev.id);
        const minsLeft = Math.max(0, Math.round(diff / 60_000));
        const whenText = minsLeft <= 1 ? "即将开始" : `${minsLeft} 分钟后开始`;
        const body = `${ev.timeHHMM}（${whenText}）· ${ev.summary}`;
        setActiveReminder(ev);
        sendDesktopNotification("FlowNote 会议提醒", body);
      }
    }
  }, [upcomingEvents, settings.reminderLeadMinutes, clockTick]);

  // One-click move a line (and its entire subtree if it has children) from sourceYmd to its mentioned target date
  const moveLineToDate = useCallback(
    (sourceYmd: string, lineId: string, targetYmd: string) => {
      if (sourceYmd === targetYmd) return;
      const sourceList = notesRef.current[sourceYmd] || notes[sourceYmd] || [];
      const itemIdx = sourceList.findIndex((l) => l.id === lineId);
      if (itemIdx === -1) return;

      const rootIndent = Math.max(0, Math.min(MAX_INDENT, sourceList[itemIdx].indent ?? 0));
      const subEnd = getSubtreeEnd(sourceList, itemIdx);
      const group = sourceList.slice(itemIdx, subEnd);
      const groupIds = new Set(group.map((g) => g.id));
      const originVal = formatOriginValue(sourceYmd);
      const movedLines: NoteLine[] = freezeScheduleGroup(group, sourceYmd).map((g, idx) => ({
        ...g,
        migratedFrom: g.migratedFrom || `daily:${sourceYmd}`,
        origin: idx === 0 && g.type !== "image" ? g.origin || originVal : g.origin,
        indent: Math.max(0, Math.min(MAX_INDENT, (g.indent ?? 0) - rootIndent)),
        syncVersion: (g.syncVersion ?? 0) + 1
      }));

      const nextSource = normalizeLineIndents(sourceList.filter((l) => !groupIds.has(l.id)));
      const targetExisting = notesRef.current[targetYmd] || notes[targetYmd] || [];
      const prepared = prepareCrossDateTarget(targetExisting, movedLines);
      if (!prepared) {
        setStatusText("目标日期已有同 ID 的不同或不完整记录，请核对；原记录未移除");
        return;
      }
      const nextTarget = prepared.reused ? prepared.lines : normalizeLineIndents(prepared.lines);
      const operation: CrossDateOperation = { scope: "cross-date-target", mode: "move", targetDate: targetYmd, sourceDates: [sourceYmd], itemIds: [...groupIds] };
      const requiredMoved = nextTarget.filter((line) => groupIds.has(line.id));
      const targetBase = cancelPendingDaySave(targetYmd);
      const sourceBase = cancelPendingDaySave(sourceYmd);
      setStatusText(`正在移至 ${targetYmd.replace(/-/g, ".")}…`);

      void executeCrossDateMove({
        saveTarget: () => saveDayNote(targetYmd, nextTarget, dailyNotesRef.current[targetYmd], targetBase, { operation, requiredMoved }),
        onTargetCommitted: () => {
          setNotes((prev) => ({ ...prev, [targetYmd]: nextTarget }));
        },
        sourceSteps: [
          {
            sourceYmd,
            saveSource: () => saveDayNote(sourceYmd, nextSource, dailyNotesRef.current[sourceYmd], sourceBase, { operation: { ...operation, scope: "cross-date-source" } }),
            onSourceCommitted: () => {
              setNotes((prev) => ({
                ...prev,
                [sourceYmd]: normalizeLineIndents((prev[sourceYmd] || []).filter((l) => !groupIds.has(l.id)))
              }));
            },
            onAudit: () => {
              emitMigrationAudit({
                action: "move_to_date",
                sourceKind: "daily",
                sourceId: sourceYmd,
                targetKind: "daily",
                targetId: targetYmd,
                lines: group
              });
            }
          }
        ]
      }).then((res) => {
        if (!res.ok) {
          setStatusText(
            res.stage === "target"
              ? `移至 ${targetYmd.replace(/-/g, ".")} 失败，原记录已保留`
              : "目标日期已写入，但原日期移除未确认，请检查冲突提示避免重复"
          );
          return;
        }
        setPersistenceNotice((notice) => notice && matchesCrossDateOperation(notice.operation, operation) ? null : notice);
        const subCount = movedLines.length - 1;
        setStatusText(
          subCount > 0
            ? `已连同 ${subCount} 条子项移至 ${targetYmd.replace(/-/g, ".")} ✓`
            : `已移至 ${targetYmd.replace(/-/g, ".")} ✓`
        );
        setFlashedDay(targetYmd);
        window.setTimeout(() => {
          document.getElementById(`day-block-${targetYmd}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 30);
        window.setTimeout(() => {
          setFlashedDay(null);
          setStatusText("已保存");
        }, 1500);
      });
    },
    [notes, cancelPendingDaySave, emitMigrationAudit]
  );

  // One-click promote a line (and its entire subtree) from weekly notes into its own Long-Term Task page!
  const promoteSubtreeToProject = useCallback(
    (sourceYmd: string, lineId: string) => {
      const sourceList = notes[sourceYmd] || [];
      const itemIdx = sourceList.findIndex((l) => l.id === lineId);
      if (itemIdx === -1) return;

      const rootLine = sourceList[itemIdx];
      const rootIndent = Math.max(0, Math.min(MAX_INDENT, rootLine.indent ?? 0));
      const subEnd = getSubtreeEnd(sourceList, itemIdx);
      const group = sourceList.slice(itemIdx, subEnd);
      const groupIds = new Set(group.map((g) => g.id));

      const rawTitle = stripOriginTag(stripHtml(rootLine.html)).trim() || "长期任务清单";
      const children = group.slice(1);
      const originVal = formatOriginValue(sourceYmd);
      const initialLines: NoteLine[] =
        children.length > 0
          ? children.map((c) => ({
              ...c,
              migratedFrom: c.migratedFrom || `daily:${sourceYmd}`,
              createdAt: c.createdAt || c.origin || originVal,
              indent: Math.max(0, Math.min(MAX_INDENT, (c.indent ?? 0) - rootIndent - 1)),
              syncVersion: 1
            }))
          : [
              {
                ...rootLine,
                migratedFrom: rootLine.migratedFrom || `daily:${sourceYmd}`,
                createdAt: rootLine.createdAt || rootLine.origin || originVal,
                indent: 0,
                syncVersion: 1
              }
            ];

      // Remove migrated subtree from weekly day note so it lives cleanly on its own page
      setNotes((prev) => {
        const nextSource = normalizeLineIndents((prev[sourceYmd] || []).filter((l) => !groupIds.has(l.id)));
        scheduleDaySave(sourceYmd, nextSource);
        return { ...prev, [sourceYmd]: nextSource };
      });

      const createdProjId = createNewProject(rawTitle, initialLines);
      emitMigrationAudit({
        action: "promote_to_project",
        sourceKind: "daily",
        sourceId: sourceYmd,
        targetKind: "project",
        targetId: createdProjId,
        targetTitle: rawTitle,
        lines: group
      });
      setStatusText(`已独立为长任务「${rawTitle.slice(0, 12)}」✓`);
      window.setTimeout(() => setStatusText("已保存"), 1800);
    },
    [notes, createNewProject, scheduleDaySave, emitMigrationAudit]
  );

  // ---- Notion-style 2D block drag & drop for weekly notes ----
  const handleWeeklyMoveBlock = useCallback(
    (ymd: string, lineId: string, dir: "up" | "down") => {
      mutateDay(ymd, (prev) => moveBlockByKeyboard(prev, lineId, dir) || prev);
      focusLineEl(lineId, "end");
    },
    [mutateDay, focusLineEl]
  );

  const resolveWeeklyDropPlacement = (
    cx: number,
    cy: number,
    sourceYmd: string,
    rootLineId: string,
    singleOnly: boolean,
    desiredIndent: number,
    shiftLocked = false
  ): DropPlacement | null => {
    const hit = document.elementFromPoint(cx, cy) as HTMLElement | null;
    if (!hit) return null;
    const allNotes = notesRef.current;
    const srcLines = allNotes[sourceYmd] || [];
    const rootIdx = srcLines.findIndex((l) => l.id === rootLineId);
    if (rootIdx === -1) return null;
    const rootLine = srcLines[rootIdx];
    const range = getDragSliceRange(srcLines, rootIdx, singleOnly);

    // 1. Top long-term task tabs (merge into project / create new project)
    const tabEl = hit.closest<HTMLElement>("[data-project-tab]");
    if (tabEl) {
      const pid = tabEl.dataset.projectTab || "";
      const title = tabEl.dataset.projectTitle || "长任务";
      const r = tabEl.getBoundingClientRect();
      return {
        kind: "project-tab",
        targetId: pid,
        label: pid === "__new__" ? "松手 → 独立为新长任务页" : `松手 → 并入长任务「${title.slice(0, 10)}」`,
        rect: { top: r.top, left: r.left, width: r.width, height: r.height }
      };
    }

    // 2. Day sections (same-day or cross-day)
    const sec = hit.closest<HTMLElement>("[data-day-section]");
    if (!sec) return null;
    const targetYmd = sec.dataset.daySection || "";
    if (!targetYmd) return null;
    const listEl = sec.querySelector<HTMLElement>("[data-outline-list]");
    const hasRows = Boolean(listEl && listEl.querySelector("[data-outline-row-id]"));
    if (!listEl || !hasRows) {
      if (targetYmd === sourceYmd) return null;
      const r = sec.getBoundingClientRect();
      return {
        kind: "empty-day",
        targetId: targetYmd,
        label: `松手 → 移至 ${formatMoveBadgeLabel(targetYmd)}`,
        rect: { top: r.top, left: r.left, width: r.width, height: r.height }
      };
    }
    const prefix = `${targetYmd}:`;
    const collapsedIds = new Set(
      Object.entries(collapsedParentsRef.current)
        .filter(([k, v]) => v && k.startsWith(prefix))
        .map(([k]) => k.slice(prefix.length))
    );
    return computeListDropPlacement({
      containerKey: targetYmd,
      containerType: "day",
      targetId: targetYmd,
      lines: allNotes[targetYmd] || [],
      collapsedIds,
      excludeRange: targetYmd === sourceYmd ? range : null,
      isDraggingImage: rootLine.type === "image",
      singleOnly,
      listEl,
      clientX: cx,
      clientY: cy,
      desiredIndent,
      shiftLocked,
      crossDayLabel: targetYmd !== sourceYmd ? `移至 ${formatMoveBadgeLabel(targetYmd)}` : undefined
    });
  };

  const applyWeeklyDrop = (
    sourceYmd: string,
    rootLineId: string,
    singleOnly: boolean,
    placement: DropPlacement
  ) => {
    const allNotes = notesRef.current;
    const srcLines = allNotes[sourceYmd] || [];
    const rootIdx = srcLines.findIndex((l) => l.id === rootLineId);
    if (rootIdx === -1) return;
    const range = getDragSliceRange(srcLines, rootIdx, singleOnly);
    const slice = srcLines.slice(range[0], range[1]);
    const rootLine = slice[0];
    const rootText = rootLine.type === "image" ? "" : stripOriginTag(stripHtml(rootLine.html)).trim();

    const flashStatus = (txt: string) => {
      setStatusText(txt);
      window.setTimeout(() => setStatusText("已保存"), 1600);
    };

    // A. Same-day reorder / re-level
    if (placement.kind === "lines" && placement.targetId === sourceYmd) {
      if (placement.uncollapseLineId) {
        const key = `${sourceYmd}:${placement.uncollapseLineId}`;
        setCollapsedParents((prev) => ({ ...prev, [key]: false }));
      }
      mutateDay(sourceYmd, (prev) => {
        const i = prev.findIndex((l) => l.id === rootLineId);
        if (i === -1) return prev;
        return applySameListDrop(
          prev,
          getDragSliceRange(prev, i, singleOnly),
          singleOnly,
          placement.effectiveRemGap,
          placement.targetIndent
        );
      });
      return;
    }

    // B. Drop onto a long-term task tab
    if (placement.kind === "project-tab") {
      const nextSource = removeDragSlice(srcLines, range, singleOnly);
      setNotes((prev) => ({ ...prev, [sourceYmd]: nextSource }));
      scheduleDaySave(sourceYmd, nextSource);
      const originVal = formatOriginValue(sourceYmd);
      if (placement.targetId === "__new__") {
        const children = slice.slice(1);
        const title = rootText || "长期任务清单";
        const initLines = (
          children.length > 0
            ? shiftSliceToIndent(children, 0)
            : [{ ...rootLine, indent: 0, syncVersion: (rootLine.syncVersion ?? 0) + 1 }]
        ).map((l) =>
          l.type !== "image"
            ? {
                ...l,
                migratedFrom: l.migratedFrom || `daily:${sourceYmd}`,
                createdAt: l.createdAt || l.origin || originVal
              }
            : l
        );
        const createdProjId = createNewProject(title, initLines);
        emitMigrationAudit({
          action: "promote_to_project",
          sourceKind: "daily",
          sourceId: sourceYmd,
          targetKind: "project",
          targetId: createdProjId,
          targetTitle: title,
          lines: slice
        });
        flashStatus(`已独立为长任务「${title.slice(0, 12)}」✓`);
      } else {
        const stamp = nowProjectStamp();
        const moved = shiftSliceToIndent(slice, 0).map((l) =>
          l.type !== "image" && stripHtml(l.html) !== ""
            ? {
                ...l,
                migratedFrom: l.migratedFrom || `daily:${sourceYmd}`,
                createdAt: l.createdAt || l.origin || originVal
              }
            : l
        );
        mutateProject(placement.targetId, (prev) => ({
          ...prev,
          updatedAt: stamp,
          lines: normalizeLineIndents([...prev.lines, ...moved])
        }));
        const tTitle = projects[placement.targetId]?.title || "";
        emitMigrationAudit({
          action: "move_to_project",
          sourceKind: "daily",
          sourceId: sourceYmd,
          targetKind: "project",
          targetId: placement.targetId,
          targetTitle: tTitle,
          lines: slice
        });
        flashStatus(`已并入长任务「${tTitle.slice(0, 10)}」✓`);
      }
      return;
    }

    // C. Cross-day move (into a specific slot/level, or appended to an empty day)
    const targetYmd = placement.targetId;
    if (targetYmd === sourceYmd) return;
    const originVal = formatOriginValue(sourceYmd);
    const targetIndent = placement.kind === "lines" ? placement.targetIndent : 0;
    const moved = shiftSliceToIndent(freezeScheduleGroup(slice, sourceYmd), targetIndent).map((l, i) =>
      l.type !== "image"
        ? {
            ...l,
            migratedFrom: l.migratedFrom || `daily:${sourceYmd}`,
            origin: i === 0 ? l.origin || originVal : l.origin
          }
        : l
    );
    const nextSource = removeDragSlice(srcLines, range, singleOnly);
    const tgt = [...(allNotes[targetYmd] || [])];
    const gap = placement.kind === "lines" ? Math.min(tgt.length, placement.effectiveRemGap) : tgt.length;
    const prepared = prepareCrossDateTarget(tgt, moved, gap);
    if (!prepared) {
      setStatusText("目标日期已有同 ID 的不同或不完整记录，请核对；原记录未移除");
      return;
    }
    const nextTarget = prepared.reused ? prepared.lines : normalizeLineIndents(prepared.lines);
    const movedIds = new Set(slice.map((s) => s.id));
    const operation: CrossDateOperation = { scope: "cross-date-target", mode: "move", targetDate: targetYmd, sourceDates: [sourceYmd], itemIds: [...movedIds] };
    const requiredMoved = nextTarget.filter((line) => movedIds.has(line.id));
    const targetBase = cancelPendingDaySave(targetYmd);
    const sourceBase = cancelPendingDaySave(sourceYmd);
    setStatusText(`正在移至 ${shortMD(targetYmd)}…`);
    void executeCrossDateMove({
      saveTarget: () => saveDayNote(targetYmd, nextTarget, dailyNotesRef.current[targetYmd], targetBase, { operation, requiredMoved }),
      onTargetCommitted: () => {
        if (placement.kind === "lines" && placement.uncollapseLineId) {
          const key = `${targetYmd}:${placement.uncollapseLineId}`;
          setCollapsedParents((prev) => ({ ...prev, [key]: false }));
        }
        setNotes((prev) => ({ ...prev, [targetYmd]: nextTarget }));
      },
      sourceSteps: [
        {
          sourceYmd,
          saveSource: () => saveDayNote(sourceYmd, nextSource, dailyNotesRef.current[sourceYmd], sourceBase, { operation: { ...operation, scope: "cross-date-source" } }),
          onSourceCommitted: () => {
            setNotes((prev) => ({
              ...prev,
              [sourceYmd]: normalizeLineIndents((prev[sourceYmd] || []).filter((l) => !movedIds.has(l.id)))
            }));
          },
          onAudit: () => {
            emitMigrationAudit({
              action: "move_to_date",
              sourceKind: "daily",
              sourceId: sourceYmd,
              targetKind: "daily",
              targetId: targetYmd,
              lines: slice
            });
          }
        }
      ]
    }).then((res) => {
      if (!res.ok) {
        setStatusText(
          res.stage === "target"
            ? `移至 ${shortMD(targetYmd)} 失败，原记录已保留`
            : "目标日期已写入，但原日期移除未确认，请检查冲突提示避免重复"
        );
        return;
      }
      setPersistenceNotice((notice) => notice && matchesCrossDateOperation(notice.operation, operation) ? null : notice);
      setFlashedDay(targetYmd);
      window.setTimeout(() => setFlashedDay(null), 1300);
      const subCount = moved.length - 1;
      flashStatus(
        subCount > 0
          ? `已连同 ${subCount} 条子项移至 ${shortMD(targetYmd)} ✓`
          : `已移至 ${shortMD(targetYmd)} ✓`
      );
    });
  };

  const startWeeklyDrag = (
    e: React.PointerEvent<HTMLButtonElement>,
    sourceYmd: string,
    rootLineId: string
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    const startLine = (notesRef.current[sourceYmd] || []).find((l) => l.id === rootLineId);
    const startIndent = startLine?.indent ?? 0;
    let started = false;
    let placement: DropPlacement | null = null;
    let singleOnly = e.altKey;
    let shiftLocked = e.shiftKey;
    let hoverTimer: number | null = null;
    let lastHoverKey: string | null = null;
    let raf: number | null = null;
    let lastX = startX;
    let lastY = startY;
    const prevUserSelect = document.body.style.userSelect;

    const clearHover = () => {
      if (hoverTimer !== null) window.clearTimeout(hoverTimer);
      hoverTimer = null;
      lastHoverKey = null;
    };

    const recompute = (cx: number, cy: number, alt: boolean, shift: boolean) => {
      singleOnly = alt;
      shiftLocked = shift;
      const desired = computeDesiredIndentFromDrag(startIndent, cx - startX, shiftLocked);
      const p = resolveWeeklyDropPlacement(
        cx,
        cy,
        sourceYmd,
        rootLineId,
        singleOnly,
        desired,
        shiftLocked
      );
      if (p) placement = p;

      // 450ms hover over a collapsed parent auto-expands it
      const hoverKey =
        placement && placement.kind === "lines" && placement.hoverCollapsedLineId
          ? `${placement.targetId}:${placement.hoverCollapsedLineId}`
          : null;
      if (hoverKey !== lastHoverKey) {
        clearHover();
        if (hoverKey) {
          lastHoverKey = hoverKey;
          hoverTimer = window.setTimeout(() => {
            setCollapsedParents((prev) => ({ ...prev, [hoverKey]: false }));
            window.setTimeout(() => recompute(lastX, lastY, singleOnly, shiftLocked), 30);
          }, 450);
        }
      }

      const srcLines = notesRef.current[sourceYmd] || [];
      const idx = srcLines.findIndex((l) => l.id === rootLineId);
      if (idx === -1) return;
      const root = srcLines[idx];
      const range = getDragSliceRange(srcLines, idx, singleOnly);
      const preview =
        root.type === "image" ? `[图片] ${root.name || "截图"}` : stripHtml(root.html) || "空条目";
      setWeeklyDrag({
        sourceYmd,
        rootLineId,
        singleOnly,
        visual: {
          pointerX: cx,
          pointerY: cy,
          titlePreview: preview.slice(0, 22),
          childCount: Math.max(0, range[1] - range[0] - 1),
          singleOnly,
          placement
        }
      });
    };

    const autoScroll = () => {
      const scrollEl = mainScrollRef.current;
      if (scrollEl && started) {
        const r = scrollEl.getBoundingClientRect();
        const edge = 40;
        let delta = 0;
        if (lastY < r.top + edge) delta = -Math.ceil(((r.top + edge - lastY) / edge) * 8);
        else if (lastY > r.bottom - edge) delta = Math.ceil(((lastY - (r.bottom - edge)) / edge) * 8);
        if (delta !== 0) {
          scrollEl.scrollTop += delta;
          recompute(lastX, lastY, singleOnly, shiftLocked);
        }
      }
      raf = window.requestAnimationFrame(autoScroll);
    };

    const onMove = (ev: PointerEvent) => {
      lastX = ev.clientX;
      lastY = ev.clientY;
      if (!started) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 3) return;
        started = true;
        document.body.style.userSelect = "none";
        raf = window.requestAnimationFrame(autoScroll);
      }
      recompute(ev.clientX, ev.clientY, ev.altKey, ev.shiftKey);
    };

    const cleanup = () => {
      clearHover();
      if (raf !== null) window.cancelAnimationFrame(raf);
      raf = null;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      setWeeklyDrag(null);
    };

    const onKey = (ke: KeyboardEvent) => {
      if (ke.key === "Escape") cleanup();
      else if ((ke.key === "Alt" || ke.key === "Shift") && started) {
        recompute(lastX, lastY, ke.altKey, ke.shiftKey);
      }
    };

    const onKeyUp = (ke: KeyboardEvent) => {
      if ((ke.key === "Alt" || ke.key === "Shift") && started) {
        recompute(lastX, lastY, ke.altKey, ke.shiftKey);
      }
    };

    const onUp = (upEv: PointerEvent) => {
      const finalPlacement = placement;
      const finalSingle = singleOnly;
      const wasStarted = started;
      cleanup();
      if (wasStarted && finalPlacement) {
        applyWeeklyDrop(sourceYmd, rootLineId, finalSingle, finalPlacement);
      } else if (!wasStarted) {
        handleWeeklyGripClickSelect(sourceYmd, rootLineId, upEv);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
  };

  // ---- Multi-line Block Selection & Batch Actions (Weekly View + Cross-Page Transfer) ----
  useEffect(() => {
    setSelectedRowKeys([]);
    lastSelectedAnchorRef.current = null;
  }, [activePageTab, weekOffset]);

  useEffect(() => {
    if (selectedRowKeys.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedRowKeys([]);
        lastSelectedAnchorRef.current = null;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedRowKeys.length]);

  const handleWeeklyGripClickSelect = (
    ymd: string,
    lineId: string,
    ev: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }
  ) => {
    const key = `${ymd}:${lineId}`;
    window.getSelection()?.removeAllRanges();
    clearSavedSelection();

    if (ev.shiftKey && lastSelectedAnchorRef.current) {
      const rangeKeys = collectRowKeyRange(
        mainScrollRef.current,
        lastSelectedAnchorRef.current,
        key
      );
      setSelectedRowKeys(rangeKeys);
      return;
    }
    if (ev.ctrlKey || ev.metaKey) {
      lastSelectedAnchorRef.current = key;
      setSelectedRowKeys((prev) =>
        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
      );
      return;
    }
    setSelectedRowKeys((prev) => {
      if (prev.length === 1 && prev[0] === key) {
        lastSelectedAnchorRef.current = null;
        return [];
      }
      lastSelectedAnchorRef.current = key;
      return [key];
    });
  };

  // Seamless Notion-style cross-line sweep selection inside <main>:
  // Stays 100% passive while dragging inside ONE row (preserving native text selection),
  // and switches to multi-row block selection the instant pointer crosses into another row!
  const handleWeeklyMainPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (activePageTab !== "weekly" || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (
      target.closest(
        "button, input, textarea, [data-selection-bar], [data-drag-grip], [data-inline-color-control], [data-context-menu]"
      )
    ) {
      return;
    }

    const anchorRowEl = target.closest<HTMLElement>("[data-outline-row-key]");
    if (!anchorRowEl) {
      if (selectedRowKeys.length > 0) {
        setSelectedRowKeys([]);
        lastSelectedAnchorRef.current = null;
      }
      return;
    }

    const anchorKey = anchorRowEl.dataset.outlineRowKey || "";
    if (!anchorKey) return;

    if (selectedRowKeys.length > 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      setSelectedRowKeys([]);
      lastSelectedAnchorRef.current = null;
    }

    const anchorRect = anchorRowEl.getBoundingClientRect();
    let sweeping = false;
    let lastClientY = e.clientY;
    let rafId: number | null = null;
    const prevUserSelect = document.body.style.userSelect;

    const updateSweep = (cy: number) => {
      const hitKey = findClosestRowKeyByY(mainScrollRef.current, cy);
      if (!hitKey) return;
      const range = collectRowKeyRange(mainScrollRef.current, anchorKey, hitKey);
      lastSelectedAnchorRef.current = anchorKey;
      setSelectedRowKeys(range);
    };

    const tickAutoScroll = () => {
      const scrollEl = mainScrollRef.current;
      if (scrollEl && sweeping) {
        const r = scrollEl.getBoundingClientRect();
        const edge = 36;
        let delta = 0;
        if (lastClientY < r.top + edge) {
          delta = -Math.ceil(((r.top + edge - lastClientY) / edge) * 7);
        } else if (lastClientY > r.bottom - edge) {
          delta = Math.ceil(((lastClientY - (r.bottom - edge)) / edge) * 7);
        }
        if (delta !== 0) {
          scrollEl.scrollTop += delta;
          updateSweep(lastClientY);
        }
      }
      rafId = window.requestAnimationFrame(tickAutoScroll);
    };

    const onMove = (ev: PointerEvent) => {
      lastClientY = ev.clientY;
      if (!sweeping) {
        // Only engage block multi-select when cursor leaves the starting row vertically AND hits a different row
        if (ev.clientY >= anchorRect.top - 3 && ev.clientY <= anchorRect.bottom + 3) {
          return;
        }
        const hitKey = findClosestRowKeyByY(mainScrollRef.current, ev.clientY);
        if (!hitKey || hitKey === anchorKey) return;
        sweeping = true;
        window.getSelection()?.removeAllRanges();
        clearSavedSelection();
        (document.activeElement as HTMLElement | null)?.blur?.();
        document.body.style.userSelect = "none";
        rafId = window.requestAnimationFrame(tickAutoScroll);
      }
      updateSweep(ev.clientY);
    };

    const onUp = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (sweeping) {
        document.body.style.userSelect = prevUserSelect;
        window.getSelection()?.removeAllRanges();
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const selectedRowKeySet = useMemo(() => new Set(selectedRowKeys), [selectedRowKeys]);

  // Unified selection model for Weekly View: multi-block selection OR single-line text selection
  const effectiveWeeklySelection = useMemo(() => {
    if (activePageTab !== "weekly") {
      return {
        items: [] as Array<{ ymd: string; line: NoteLine; idx: number; key: string }>,
        expandedKeys: [] as string[],
        suggestedDate: null as string | null,
        hasDismissedSuggestedDate: false,
        singleSourceYmd: null as string | null
      };
    }

    const rawKeys =
      selectedRowKeys.length > 0
        ? selectedRowKeys
        : savedSelection && !savedSelection.ymd.startsWith("proj:")
          ? [`${savedSelection.ymd}:${savedSelection.lineId}`]
          : [];

    const seen = new Set<string>();
    const items: Array<{ ymd: string; line: NoteLine; idx: number; key: string }> = [];
    for (const key of rawKeys) {
      if (seen.has(key)) continue;
      const sep = key.indexOf(":");
      if (sep === -1) continue;
      const ymd = key.slice(0, sep);
      const lineId = key.slice(sep + 1);
      const list = notes[ymd] || [];
      const idx = list.findIndex((l) => l.id === lineId);
      if (idx === -1) continue;
      seen.add(key);
      items.push({ ymd, line: list[idx], idx, key });
    }

    // Compute subtree-expanded keys so user can 1-click "+含子项" when selecting a parent
    const expandedSet = new Set<string>();
    const expandedKeys: string[] = [];
    for (const item of items) {
      const list = notes[item.ymd] || [];
      const subEnd = getSubtreeEnd(list, item.idx);
      for (let k = item.idx; k < subEnd; k++) {
        const kStr = `${item.ymd}:${list[k].id}`;
        if (!expandedSet.has(kStr)) {
          expandedSet.add(kStr);
          expandedKeys.push(kStr);
        }
      }
    }

    let suggestedDate: string | null = null;
    let hasDismissedSuggestedDate = false;
    for (const item of items) {
      if (item.line.type === "image") continue;
      const parsed = parseNoteLineSchedule(item.line, item.ymd);
      if (parsed.explicitDate && parsed.explicitDate !== item.ymd) {
        if (!suggestedDate) suggestedDate = parsed.explicitDate;
        if (item.line.moveDismissed) hasDismissedSuggestedDate = true;
      }
    }

    const uniqueDays = new Set(items.map((it) => it.ymd));
    const singleSourceYmd = uniqueDays.size === 1 ? items[0].ymd : null;

    return { items, expandedKeys, suggestedDate, hasDismissedSuggestedDate, singleSourceYmd };
  }, [activePageTab, selectedRowKeys, savedSelection, notes]);

  const clearAllWeeklySelection = useCallback(() => {
    setSelectedRowKeys([]);
    lastSelectedAnchorRef.current = null;
    window.getSelection()?.removeAllRanges();
    clearSavedSelection();
  }, [clearSavedSelection]);

  const handleBatchSendToDate = useCallback(
    (targetYmd: string, keepOriginal: boolean) => {
      const { items } = effectiveWeeklySelection;
      if (items.length === 0) return;

      const rawLines = items.map((it) => it.line);
      const normalized = normalizeSelectionSlice(rawLines, keepOriginal);
      const prepared: NoteLine[] = normalized.map((line, i) => {
        const srcYmd = items[i]?.ymd || todayYMD;
        const migratedFrom = srcYmd !== targetYmd ? line.migratedFrom || `daily:${srcYmd}` : line.migratedFrom;
        if (line.type === "image") {
          return { ...line, migratedFrom };
        }
        const needOrigin = srcYmd !== targetYmd && (line.indent ?? 0) === 0;
        return {
          ...(srcYmd === targetYmd ? line : freezeScheduleOnMove(line, srcYmd)),
          origin: needOrigin ? line.origin || formatOriginValue(srcYmd) : line.origin,
          migratedFrom,
          moveDismissed: srcYmd !== targetYmd ? undefined : line.moveDismissed
        };
      });

      const removeByDay = new Map<string, Set<string>>();
      const movedLinesByDay = new Map<string, NoteLine[]>();
      if (!keepOriginal) {
        items.forEach((it, idx) => {
          if (it.ymd === targetYmd) return;
          const set = removeByDay.get(it.ymd) || new Set<string>();
          set.add(it.line.id);
          removeByDay.set(it.ymd, set);

          const bucket = movedLinesByDay.get(it.ymd) || [];
          bucket.push(prepared[idx] || it.line);
          movedLinesByDay.set(it.ymd, bucket);
        });
      }

      const itemsToAppend = keepOriginal
        ? prepared
        : prepared.filter((_, i) => items[i]?.ymd !== targetYmd);
      const targetExisting = notesRef.current[targetYmd] || [];
      const targetPrepared = prepareCrossDateTarget(targetExisting, itemsToAppend);
      if (!targetPrepared) {
        setStatusText("目标日期已有同 ID 的不同或不完整记录，请核对；原记录未移除");
        return;
      }
      const nextTarget = itemsToAppend.length > 0 && !targetPrepared.reused
        ? normalizeLineIndents(targetPrepared.lines) : targetPrepared.lines;
      const appendedIds = new Set(itemsToAppend.map((line) => line.id));
      const requiredMoved = nextTarget.filter((line) => appendedIds.has(line.id));
      const operation: CrossDateOperation = {
        scope: "cross-date-target", mode: keepOriginal ? "copy" : "move", targetDate: targetYmd,
        sourceDates: [...new Set(items.map((it) => it.ymd))], itemIds: items.map((it) => it.line.id)
      };
      const targetBase = cancelPendingDaySave(targetYmd);
      const sourceSteps = Array.from(removeByDay.entries()).map(([srcYmd, ids]) => {
        const cleaned = normalizeLineIndents((notesRef.current[srcYmd] || []).filter((l) => !ids.has(l.id)));
        const srcBase = cancelPendingDaySave(srcYmd);
        const movedLines = movedLinesByDay.get(srcYmd) || [];
        return {
          sourceYmd: srcYmd,
          saveSource: () => saveDayNote(srcYmd, cleaned, dailyNotesRef.current[srcYmd], srcBase, { operation: { ...operation, scope: "cross-date-source" } }),
          onSourceCommitted: () => {
            setNotes((prev) => ({
              ...prev,
              [srcYmd]: normalizeLineIndents((prev[srcYmd] || []).filter((l) => !ids.has(l.id)))
            }));
          },
          onAudit: () => {
            emitMigrationAudit({
              action: "move_to_date",
              sourceKind: "daily",
              sourceId: srcYmd,
              targetKind: "daily",
              targetId: targetYmd,
              lines: movedLines
            });
          }
        };
      });

      setStatusText(
        keepOriginal ? `正在复制至 ${shortMD(targetYmd)}…` : `正在移至 ${shortMD(targetYmd)}…`
      );
      void executeCrossDateMove({
        saveTarget: () =>
          itemsToAppend.length > 0
            ? saveDayNote(targetYmd, nextTarget, dailyNotesRef.current[targetYmd], targetBase, { operation, requiredMoved })
            : Promise.resolve(),
        onTargetCommitted: () => {
          if (itemsToAppend.length > 0) {
            setNotes((prev) => ({ ...prev, [targetYmd]: nextTarget }));
          }
        },
        sourceSteps
      }).then((res) => {
        if (!res.ok) {
          setStatusText(
            res.stage === "target"
              ? `${keepOriginal ? "复制" : "移"}至 ${shortMD(targetYmd)} 失败，原记录已保留`
              : "目标日期已写入，但部分原日期移除未确认，请检查冲突提示避免重复"
          );
          return;
        }
        setPersistenceNotice((notice) => notice && matchesCrossDateOperation(notice.operation, operation) ? null : notice);
        clearAllWeeklySelection();
        setFlashedDay(targetYmd);
        setStatusText(
          keepOriginal
            ? `已复制 ${items.length} 条至 ${shortMD(targetYmd)}（保留原处）✓`
            : `已将 ${items.length} 条移至 ${shortMD(targetYmd)} ✓`
        );
        window.setTimeout(() => {
          document.getElementById(`day-block-${targetYmd}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }, 30);
        window.setTimeout(() => {
          setFlashedDay(null);
          setStatusText("已保存");
        }, 1700);
      });
    },
    [effectiveWeeklySelection, todayYMD, cancelPendingDaySave, emitMigrationAudit, clearAllWeeklySelection]
  );

  const handleBatchSendToProject = useCallback(
    (projectId: string | "__new__", keepOriginal: boolean) => {
      const { items } = effectiveWeeklySelection;
      if (items.length === 0) return;

      const stamp = nowProjectStamp();
      const rawLines = items.map((it) => it.line);
      const normalized = normalizeSelectionSlice(rawLines, keepOriginal).map((line, i) => {
        const srcYmd = items[i]?.ymd || todayYMD;
        const migratedFrom = line.migratedFrom || `daily:${srcYmd}`;
        if (line.type === "image" || stripHtml(line.html) === "") {
          return { ...line, migratedFrom };
        }
        return {
          ...line,
          createdAt: line.createdAt || line.origin || formatOriginValue(srcYmd),
          migratedFrom,
          moveDismissed: undefined
        };
      });

      const movedLinesByDay = new Map<string, NoteLine[]>();
      if (!keepOriginal) {
        const removeByDay = new Map<string, Set<string>>();
        items.forEach((it, idx) => {
          const set = removeByDay.get(it.ymd) || new Set<string>();
          set.add(it.line.id);
          removeByDay.set(it.ymd, set);

          const bucket = movedLinesByDay.get(it.ymd) || [];
          bucket.push(normalized[idx] || it.line);
          movedLinesByDay.set(it.ymd, bucket);
        });
        setNotes((prev) => {
          const next = { ...prev };
          removeByDay.forEach((ids, srcYmd) => {
            const cleaned = normalizeLineIndents((next[srcYmd] || []).filter((l) => !ids.has(l.id)));
            next[srcYmd] = cleaned;
            scheduleDaySave(srcYmd, cleaned);
          });
          return next;
        });
      }

      let finalTargetId: string;
      let finalTargetTitle: string;
      if (projectId === "__new__") {
        const first = normalized[0];
        const firstText =
          first && first.type !== "image"
            ? stripOriginTag(stripHtml(first.html)).trim()
            : "";
        const isSingleRootWithChildren =
          normalized.length > 1 &&
          first.type !== "image" &&
          (first.indent ?? 0) === 0 &&
          normalized.slice(1).every((l) => l.type !== "image" && (l.indent ?? 0) > 0);
        const title = firstText.slice(0, 32) || "长期任务清单";
        const initLines = isSingleRootWithChildren
          ? normalizeSelectionSlice(normalized.slice(1), false)
          : normalized;
        finalTargetId = createNewProject(title, initLines);
        finalTargetTitle = title;
        setStatusText(
          keepOriginal
            ? `已复制 ${items.length} 条新建长任务「${title.slice(0, 10)}」（保留原处）✓`
            : `已将 ${items.length} 条独立为长任务「${title.slice(0, 10)}」✓`
        );
      } else {
        finalTargetId = projectId;
        finalTargetTitle = projects[projectId]?.title || "长任务";
        mutateProject(projectId, (prev) => ({
          ...prev,
          updatedAt: stamp,
          lines: normalizeLineIndents([...prev.lines, ...normalized])
        }));
        const projTitle = finalTargetTitle.slice(0, 10);
        setStatusText(
          keepOriginal
            ? `已复制 ${items.length} 条到「${projTitle}」（保留原处）✓`
            : `已将 ${items.length} 条并入「${projTitle}」✓`
        );
      }

      if (!keepOriginal) {
        movedLinesByDay.forEach((movedLines, srcYmd) => {
          emitMigrationAudit({
            action: projectId === "__new__" ? "promote_to_project" : "move_to_project",
            sourceKind: "daily",
            sourceId: srcYmd,
            targetKind: "project",
            targetId: finalTargetId,
            targetTitle: finalTargetTitle,
            lines: movedLines
          });
        });
      }

      clearAllWeeklySelection();
      window.setTimeout(() => setStatusText("已保存"), 1800);
    },
    [effectiveWeeklySelection, todayYMD, projects, scheduleDaySave, createNewProject, mutateProject, emitMigrationAudit, clearAllWeeklySelection]
  );

  const handleBatchCopyMarkdown = useCallback(() => {
    const { items } = effectiveWeeklySelection;
    if (items.length === 0) return;
    const md = linesToMarkdown(normalizeSelectionSlice(items.map((it) => it.line), false), {
      stripMeta: true
    });
    if (md) {
      navigator.clipboard?.writeText(md).catch(() => {});
      setStatusText(`已复制 ${items.length} 条 Markdown ✓`);
      window.setTimeout(() => setStatusText("已保存"), 1500);
    }
  }, [effectiveWeeklySelection]);

  const handleBatchDeleteWeeklyKeys = useCallback(
    (keys: string[]) => {
      if (keys.length === 0) return;
      const removeByDay = new Map<string, Set<string>>();
      let totalCount = 0;
      for (const key of keys) {
        const sep = key.indexOf(":");
        if (sep === -1) continue;
        const ymd = key.slice(0, sep);
        const lineId = key.slice(sep + 1);
        const set = removeByDay.get(ymd) || new Set<string>();
        if (!set.has(lineId)) {
          set.add(lineId);
          totalCount += 1;
        }
        removeByDay.set(ymd, set);
      }
      if (totalCount === 0) return;

      setNotes((prev) => {
        const next = { ...prev };
        removeByDay.forEach((ids, ymd) => {
          const cleaned = normalizeLineIndents((next[ymd] || []).filter((l) => !ids.has(l.id)));
          next[ymd] = cleaned;
          scheduleDaySave(ymd, cleaned);
        });
        return next;
      });
      clearAllWeeklySelection();
      setStatusText(`已删除 ${totalCount} 条任务 ✓`);
      window.setTimeout(() => setStatusText("已保存"), 1600);
    },
    [scheduleDaySave, clearAllWeeklySelection]
  );

  const handleWeeklyRowContextMenu = useCallback(
    (e: React.MouseEvent, ymd: string, lineId: string) => {
      const rowKey = `${ymd}:${lineId}`;
      const isInSelection = selectedRowKeySet.has(rowKey) && selectedRowKeys.length > 0;
      const activeTextSel = window.getSelection();
      const hasInlineTextSel = Boolean(activeTextSel && !activeTextSel.isCollapsed);
      if (!isInSelection && hasInlineTextSel) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();

      if (isInSelection) {
        setWeeklyRowContextMenu({
          x: e.clientX,
          y: e.clientY,
          targetKeys: effectiveWeeklySelection.items.map((it) => it.key),
          expandedKeys: effectiveWeeklySelection.expandedKeys
        });
        return;
      }

      const list = notes[ymd] || [];
      const idx = list.findIndex((l) => l.id === lineId);
      if (idx === -1) return;
      const subEnd = getSubtreeEnd(list, idx);
      const expandedKeys = list.slice(idx, subEnd).map((l) => `${ymd}:${l.id}`);
      window.getSelection()?.removeAllRanges();
      clearSavedSelection();
      setSelectedRowKeys([rowKey]);
      lastSelectedAnchorRef.current = rowKey;
      setWeeklyRowContextMenu({
        x: e.clientX,
        y: e.clientY,
        targetKeys: [rowKey],
        expandedKeys
      });
    },
    [selectedRowKeySet, selectedRowKeys.length, effectiveWeeklySelection, notes, clearSavedSelection]
  );

  const handleUpdateTimelineCustomLabel = useCallback(
    (ymd: string, label: string | null) => {
      const nextMap = { ...(settingsRef.current.timelineCustomLabels || {}) };
      const cleaned = (label || "").trim();
      if (cleaned) nextMap[ymd] = cleaned;
      else delete nextMap[ymd];
      updateSettings({ timelineCustomLabels: nextMap });
    },
    [updateSettings]
  );

  const handleBatchRestoreMoveBadge = useCallback(() => {
    const { items } = effectiveWeeklySelection;
    const byDay = new Map<string, Set<string>>();
    for (const it of items) {
      if (it.line.moveDismissed) {
        const set = byDay.get(it.ymd) || new Set<string>();
        set.add(it.line.id);
        byDay.set(it.ymd, set);
      }
    }
    if (byDay.size === 0) return;
    setNotes((prev) => {
      const next = { ...prev };
      byDay.forEach((ids, ymd) => {
        const updated = (next[ymd] || []).map((l) =>
          ids.has(l.id) ? { ...l, moveDismissed: undefined } : l
        );
        next[ymd] = updated;
        scheduleDaySave(ymd, updated);
      });
      return next;
    });
    setStatusText("已恢复日期移动提示标签 ✓");
    window.setTimeout(() => setStatusText("已保存"), 1400);
  }, [effectiveWeeklySelection, scheduleDaySave]);

  // Cross-page transfer handlers invoked when multi-selecting inside a Long-Term Task page
  const handleProjectTransferToDate = useCallback(
    (
      sourceProjectId: string,
      sourceProjectTitle: string,
      selectedLines: NoteLine[],
      targetYmd: string,
      keepOriginal: boolean
    ) => {
      if (selectedLines.length === 0) return;
      const normalized = normalizeSelectionSlice(selectedLines, keepOriginal).map((l) => {
        const migratedFrom = l.migratedFrom || `project:${sourceProjectId}`;
        return l.type !== "image" && (l.indent ?? 0) === 0
          ? {
              ...l,
              origin: l.origin || formatOriginValue(todayYMD),
              migratedFrom,
              moveDismissed: undefined
            }
          : { ...l, migratedFrom };
      });
      setNotes((prev) => {
        const merged = normalizeLineIndents([...(prev[targetYmd] || []), ...normalized]);
        scheduleDaySave(targetYmd, merged);
        return { ...prev, [targetYmd]: merged };
      });
      if (!keepOriginal) {
        emitMigrationAudit({
          action: "move_to_date",
          sourceKind: "project",
          sourceId: sourceProjectId,
          sourceTitle: sourceProjectTitle,
          targetKind: "daily",
          targetId: targetYmd,
          lines: normalized
        });
      }
      setStatusText(
        keepOriginal
          ? `已从「${sourceProjectTitle.slice(0, 8)}」复制 ${selectedLines.length} 条至 ${shortMD(targetYmd)} ✓`
          : `已将 ${selectedLines.length} 条移至 ${shortMD(targetYmd)} ✓`
      );
      window.setTimeout(() => setStatusText("已保存"), 1800);
    },
    [todayYMD, scheduleDaySave, emitMigrationAudit]
  );

  const handleProjectTransferToProject = useCallback(
    (
      sourceProjectId: string,
      sourceProjectTitle: string,
      selectedLines: NoteLine[],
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
      let finalTargetId: string;
      let finalTargetTitle: string;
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
        finalTargetId = createNewProject(title, initLines);
        finalTargetTitle = title;
        setStatusText(`已新建长任务「${title.slice(0, 10)}」✓`);
      } else {
        finalTargetId = targetProjectId;
        finalTargetTitle = projects[targetProjectId]?.title || "长任务";
        mutateProject(targetProjectId, (prev) => ({
          ...prev,
          updatedAt: stamp,
          lines: normalizeLineIndents([...prev.lines, ...normalized])
        }));
        const tTitle = finalTargetTitle.slice(0, 10);
        setStatusText(
          keepOriginal
            ? `已复制 ${selectedLines.length} 条至「${tTitle}」（保留原处）✓`
            : `已移入「${tTitle}」✓`
        );
      }
      if (!keepOriginal) {
        emitMigrationAudit({
          action: targetProjectId === "__new__" ? "promote_to_project" : "move_to_project",
          sourceKind: "project",
          sourceId: sourceProjectId,
          sourceTitle: sourceProjectTitle,
          targetKind: "project",
          targetId: finalTargetId,
          targetTitle: finalTargetTitle,
          lines: normalized
        });
      }
      window.setTimeout(() => setStatusText("已保存"), 1800);
    },
    [projects, createNewProject, mutateProject, emitMigrationAudit]
  );

  const handleLoadDemoWorkspace = useCallback(async () => {
    const demo = buildDemoWorkspace(todayYMD);
    const extVer = Date.now();
    const nextProjects: Record<string, ProjectTask> = { ...projectsRef.current };
    for (const proj of Object.values(demo.projects)) {
      const bumped: ProjectTask = {
        ...proj,
        lines: proj.lines.map((l) => ({ ...l, syncVersion: extVer }))
      };
      nextProjects[proj.id] = bumped;
      projSelfSavedAtRef.current[proj.id] = Date.now();
      projLastSelfContentRef.current[proj.id] = projectToMarkdown(bumped).trim();
      await saveProject(bumped);
    }
    setProjects(nextProjects);

    setNotes((prev) => {
      const existing = (prev[todayYMD] || []).filter((l) => !l.id.startsWith("demo_day_"));
      const merged = [
        ...demo.todayLines.map((l) => ({ ...l, syncVersion: extVer })),
        ...existing
      ];
      scheduleDaySave(todayYMD, merged);
      return { ...prev, [todayYMD]: merged };
    });

    const nextFp: ProjectFootprintsMap = {
      ...footprintsRef.current,
      [todayYMD]: {
        ...(footprintsRef.current[todayYMD] || {}),
        ...demo.dayFootprints
      }
    };
    footprintsRef.current = nextFp;
    selfFootprintAtRef.current = Date.now();
    lastSelfFootprintsRawRef.current = JSON.stringify(nextFp, null, 2);
    setFootprints(nextFp);
    await saveFootprints(nextFp);

    setWelcomeDismissed(true);
    try {
      localStorage.setItem("timeflow:welcome-dismissed", "1");
    } catch {
      // ignore
    }
    setStatusText("已加载示范工作区 ✓");
    window.setTimeout(() => setStatusText("已保存"), 2000);
  }, [todayYMD, scheduleDaySave]);

  const handleClearDemoWorkspace = useCallback(async () => {
    for (const demoId of DEMO_PROJECT_IDS) {
      if (projectsRef.current[demoId]) {
        await deleteProject(demoId, projectsRef.current[demoId].title);
      }
    }
    setProjects((prev) => {
      const next = { ...prev };
      for (const demoId of DEMO_PROJECT_IDS) delete next[demoId];
      return next;
    });
    setActivePageTab((cur) => (DEMO_PROJECT_IDS.has(cur) ? "weekly" : cur));

    setNotes((prev) => {
      const next = { ...prev };
      for (const [ymd, list] of Object.entries(prev)) {
        const filtered = list.filter(
          (l) => !l.id.startsWith("demo_day_") && !stripHtml(l.html).startsWith("[示例]")
        );
        if (filtered.length !== list.length) {
          next[ymd] = filtered;
          scheduleDaySave(ymd, filtered);
        }
      }
      return next;
    });

    const nextFp: ProjectFootprintsMap = { ...footprintsRef.current };
    for (const [ymd, dayMap] of Object.entries(nextFp)) {
      const cleanedDay = { ...dayMap };
      let changed = false;
      for (const demoId of DEMO_PROJECT_IDS) {
        if (demoId in cleanedDay) {
          delete cleanedDay[demoId];
          changed = true;
        }
      }
      if (changed) {
        if (Object.keys(cleanedDay).length === 0) delete nextFp[ymd];
        else nextFp[ymd] = cleanedDay;
      }
    }
    footprintsRef.current = nextFp;
    selfFootprintAtRef.current = Date.now();
    lastSelfFootprintsRawRef.current = JSON.stringify(nextFp, null, 2);
    setFootprints(nextFp);
    await saveFootprints(nextFp);
    setStatusText("已清理示范数据 ✓");
    window.setTimeout(() => setStatusText("已保存"), 2000);
  }, [scheduleDaySave]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    listenDemoWorkspaceAction((action) => {
      if (action === "load") handleLoadDemoWorkspace();
      else handleClearDemoWorkspace();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [handleLoadDemoWorkspace, handleClearDemoWorkspace]);

  const handleInstallUpdateFromModal = async () => {
    if (!availableUpdate || installingUpdate) return;
    setInstallingUpdate(true);
    setUpdateInstallErr(null);
    setUpdateProgressMsg("正在准备下载更新…");
    try {
      await downloadAndInstallUpdate(availableUpdate);
    } catch (e) {
      setUpdateInstallErr(String(e));
      setUpdateProgressMsg(null);
      setInstallingUpdate(false);
    }
  };

  // Debounced hover-leave for edge-docked peeking window (prevents flicker!)
  const handleWindowMouseEnter = () => {
    if (unpeekTimerRef.current) {
      window.clearTimeout(unpeekTimerRef.current);
      unpeekTimerRef.current = null;
    }
  };

  const handleWindowMouseLeave = () => {
    if (!dockState.dockedSide || !dockState.peeking) return;
    if (popover || showSearch || showExport) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && (active.isContentEditable || active.tagName === "INPUT")) return;

    if (unpeekTimerRef.current) window.clearTimeout(unpeekTimerRef.current);
    unpeekTimerRef.current = window.setTimeout(() => {
      const curActive = document.activeElement as HTMLElement | null;
      if (curActive && (curActive.isContentEditable || curActive.tagName === "INPUT")) return;
      unpeekDockedWindow();
    }, 360);
  };

  const bgIsLight = isLightColor(settings.bgColor);
  const tokens = getCuratedThemeTokens(
    settings.uiTheme,
    bgIsLight,
    settings.bgOpacity,
    settings.frostedGlass
  );
  const headerIsLight = bgIsLight;
  const effectiveTextColor = tokens.text;
  const navLayoutMode = settings.navLayoutMode || "auto";
  const {
    effectiveNavLayout,
    canDockSidebar,
    showTopTabBar,
    isCompactViewport
  } = resolveEffectiveNavChrome({
    navLayoutMode,
    headerTier,
    windowWidth,
    effectiveUiScale
  });
  const showSidebar = canDockSidebar && sidebarOpen;
  const scaledWorkspaceWidth=windowWidth/Math.max(1,effectiveUiScale);
  useEffect(()=>{
    if(!floatDrawerOpen)return;
    const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){setFloatDrawerOpen(false);document.querySelector<HTMLButtonElement>('[data-workspace-nav-toggle]')?.focus({preventScroll:true});}};
    window.addEventListener("keydown",escape);return ()=>window.removeEventListener("keydown",escape);
  },[floatDrawerOpen]);
  useEffect(()=>{if(showSidebar)setFloatDrawerOpen(false);},[showSidebar]);
  const showFormatCapsule = formatBarActive || showQuickColorBar;
  const activeHeaderProject =
    activePageTab !== "weekly" && activePageTab !== "daily-notes" && activePageTab !== "timeline"
      ? projects[activePageTab]
      : undefined;
  const activeHeaderLabel =
    activePageTab === "weekly"
      ? "Time Flow"
      : activePageTab === "daily-notes"
        ? "每日笔记"
        : activePageTab === "timeline"
          ? "时间线总览"
          : activeHeaderProject?.title || "FlowNote";
  const effectiveSidebarWidthPx = resolveSidebarWidthPx(
    settings.sidebarWidth,
    settings.sidebarWidthPx,
    windowWidth
  );
  const workspacePresentation=resolveWorkspacePresentation(windowWidth,effectiveUiScale,settings.sidebarHierarchy||"tree",showSidebar,settings.workspaceOverview!==false,effectiveSidebarWidthPx);
  const handleStartSidebarResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const handleEl = e.currentTarget;
    const pointerId = e.pointerId;
    const shellEl = workspaceShellRef.current;
    const badgeEl = sidebarWidthBadgeRef.current;
    if (sidebarSpringClearTimerRef.current !== null) {
      window.clearTimeout(sidebarSpringClearTimerRef.current);
      sidebarSpringClearTimerRef.current = null;
    }

    try {
      handleEl.setPointerCapture(pointerId);
    } catch {
      // Synthetic pointer events in automated tests may not have an active pointer
    }

    const startX = e.clientX;
    const startWidth = effectiveSidebarWidthPx;
    let targetDisplay = startWidth;
    let currentDisplay = startWidth;
    let latestClamped = startWidth;
    let latestEdge: "min" | "max" | null = null;
    let rafId: number | null = null;
    let lastTs = performance.now();
    let ended = false;

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const updateBadgeText = (clampedPx: number, edge: "min" | "max" | null) => {
      if (!badgeEl) return;
      if (edge === "min") {
        badgeEl.textContent = `${clampedPx}px · 最小`;
      } else if (edge === "max") {
        badgeEl.textContent = `${clampedPx}px · 最大`;
      } else if (Math.abs(clampedPx - SIDEBAR_WIDTH_PRESET_PX.normal) <= 1) {
        badgeEl.textContent = `${clampedPx}px · 标准`;
      } else {
        badgeEl.textContent = `${clampedPx}px`;
      }
    };

    if (shellEl) {
      shellEl.dataset.sidebarResizing = "true";
      delete shellEl.dataset.sidebarEdge;
      shellEl.style.setProperty("--fn-sidebar-w", `${startWidth}px`);
    }
    updateBadgeText(startWidth, null);

    const tick = (now: number) => {
      rafId = null;
      if (ended) return;
      const dtSec = (now - lastTs) / 1000;
      lastTs = now;
      currentDisplay = stepSpringSidebarWidth(currentDisplay, targetDisplay, dtSec);
      if (shellEl) {
        shellEl.style.setProperty("--fn-sidebar-w", `${currentDisplay.toFixed(2)}px`);
        if (latestEdge) {
          shellEl.dataset.sidebarEdge = latestEdge;
        } else {
          delete shellEl.dataset.sidebarEdge;
        }
      }
      updateBadgeText(latestClamped, latestEdge);
      if (Math.abs(targetDisplay - currentDisplay) >= 0.2) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const scheduleTick = () => {
      if (rafId === null && !ended) {
        lastTs = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onMove = (ev: PointerEvent) => {
      const rb = computeRubberBandSidebarWidth(
        startWidth + (ev.clientX - startX),
        window.innerWidth
      );
      targetDisplay = rb.displayPx;
      latestClamped = rb.clampedPx;
      latestEdge = rb.edge;
      scheduleTick();
    };

    const onEnd = () => {
      if (ended) return;
      ended = true;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      try {
        if (handleEl.hasPointerCapture(pointerId)) {
          handleEl.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore
      }
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;

      if (shellEl) {
        // Re-enable Q-bouncy spring transition before snapping to final clamped width
        delete shellEl.dataset.sidebarResizing;
        delete shellEl.dataset.sidebarEdge;
        if (Math.abs(currentDisplay - latestClamped) > 0.5) {
          // Force style commit at elastic overshoot so release bounces back smoothly
          void shellEl.offsetWidth;
        }
        shellEl.style.setProperty("--fn-sidebar-w", `${latestClamped}px`);
        sidebarSpringClearTimerRef.current = window.setTimeout(() => {
          shellEl.style.removeProperty("--fn-sidebar-w");
          sidebarSpringClearTimerRef.current = null;
        }, 420);
      }

      const matched = matchSidebarWidthPreset(latestClamped);
      updateSettings({
        sidebarWidthPx: latestClamped,
        ...(matched ? { sidebarWidth: matched } : {})
      });
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };
  const handleResetSidebarWidth = () => {
    if (sidebarSpringClearTimerRef.current !== null) {
      window.clearTimeout(sidebarSpringClearTimerRef.current);
      sidebarSpringClearTimerRef.current = null;
    }
    workspaceShellRef.current?.style.removeProperty("--fn-sidebar-w");
    updateSettings({
      sidebarWidth: "normal",
      sidebarWidthPx: SIDEBAR_WIDTH_PRESET_PX.normal
    });
  };
  const cycleNavLayoutMode = () => {
    const next =
      navLayoutMode === "auto"
        ? "sidebar"
        : navLayoutMode === "sidebar"
          ? "topbar"
          : "auto";
    updateSettings({ navLayoutMode: next });
    if (next === "sidebar") setSidebarOpen(true);
    setFloatDrawerOpen(false);
  };
  const navModeBadgeLabel =
    navLayoutMode === "auto"
      ? "自动"
      : navLayoutMode === "sidebar"
        ? "侧栏"
        : "顶栏";
  const navModeBadgeIcon =
    navLayoutMode === "auto"
      ? effectiveNavLayout === "sidebar"
        ? "◧"
        : "⬒"
      : navLayoutMode === "sidebar"
        ? "◧"
        : "⬒";
  const navModeBadgeTitle =
    navLayoutMode === "auto"
      ? "导航模式：自动（大窗侧栏 · 小/中窗顶栏）· 点击切换为固定侧边栏"
      : navLayoutMode === "sidebar"
        ? "导航模式：固定侧边栏 · 点击切换为固定顶部标签"
        : "导航模式：固定顶部标签 · 点击恢复自动";
  // Floating (not maximized / not edge-docked): render a genuine large-radius shell inside a
  // transparent 10px inset so our soft CSS shadow replaces the stiff Windows 11 DWM frame.
  const isFloatingShell = isTauriRuntime() && !isMaximized && !dockState.dockedSide;

  // Collapsed edge-dock handle (Windows native slim strip: horizontal for top, vertical for left/right)
  if (dockState.dockedSide && !dockState.peeking) {
    const isTop = dockState.dockedSide === "top";
    const borderRadius = isTop
      ? "0 0 11px 11px"
      : dockState.dockedSide === "left"
        ? "0 11px 11px 0"
        : "11px 0 0 11px";

    return (
      <div
        onMouseEnter={() => peekDockedWindow()}
        onClick={() => undockWindow()}
        title="鼠标移入滑出 · 单击取消贴边并居中"
        className={`tf-dock-handle-in w-full h-full flex items-center justify-center gap-2 cursor-pointer select-none ${
          isTop ? "flex-row px-3" : "flex-col"
        }`}
        style={{
          backgroundColor: bgIsLight ? "rgba(248, 247, 242, 0.94)" : "rgba(26, 28, 32, 0.94)",
          color: effectiveTextColor,
          border: bgIsLight ? "1px solid rgba(0,0,0,0.16)" : "1px solid rgba(255,255,255,0.18)",
          borderTop: isTop ? "none" : undefined,
          borderLeft: dockState.dockedSide === "left" ? "none" : undefined,
          borderRight: dockState.dockedSide === "right" ? "none" : undefined,
          borderRadius
        }}
      >
        <span
          className={isTop ? "h-1.5 w-8 rounded-full" : "w-1.5 h-8 rounded-full"}
          style={{ backgroundColor: settings.headerColor }}
        />
        <span className={`${isTop ? "tracking-wider" : "vertical-label"} text-[0.6875rem] font-semibold font-ui`}>
          FlowNote
        </span>
      </div>
    );
  }

  const renderDayLines = (ymd: string, lines: NoteLine[]) => {
    const treeStyleMode = settings.treeGuideStyle ?? "rounded";
    const treeThreadColor = resolveTreeThreadColor(settings.headerColor, bgIsLight);
    const activeThreadLineId =
      hoveredWeeklyRow?.ymd === ymd
        ? hoveredWeeklyRow.lineId
        : activeDay === ymd
          ? activeLineId
          : null;
    const dayHoveredSpineOwnerId =
      hoveredWeeklySpine?.ymd === ymd ? hoveredWeeklySpine.ownerId : null;

    const { rowInfoById, parentStats, hiddenIndices } = computeOutlineTree(
      lines,
      (line) => Boolean(collapsedParents[`${ymd}:${line.id}`]),
      activeThreadLineId,
      dayHoveredSpineOwnerId
    );

    const draggedIds = new Set<string>();
    if (weeklyDrag && weeklyDrag.sourceYmd === ymd) {
      const rootIdx = lines.findIndex((l) => l.id === weeklyDrag.rootLineId);
      if (rootIdx !== -1) {
        const [s, e] = getDragSliceRange(lines, rootIdx, weeklyDrag.singleOnly);
        for (let k = s; k < e; k++) {
          draggedIds.add(lines[k].id);
        }
      }
    }
    const targetParentHighlightId =
      weeklyDrag?.visual.placement?.kind === "lines" &&
      weeklyDrag.visual.placement.targetId === ymd
        ? weeklyDrag.visual.placement.targetParentId
        : null;

    return lines.map((line, idx) => {
      const rowKey = `${ymd}:${line.id}`;
      const isBeingDragged = draggedIds.has(line.id);
      const isTargetParent = targetParentHighlightId === line.id;
      const isBlockSelected = selectedRowKeySet.has(rowKey);

      if (line.type === "image") {
        return (
          <div
            key={line.id}
            data-outline-row-id={line.id}
            data-outline-row-key={rowKey}
            onContextMenu={(e) => handleWeeklyRowContextMenu(e, ymd, line.id)}
            style={{
              paddingLeft: `${getMarkerLeftPx(0)}px`,
              ...(isBlockSelected
                ? {
                    backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.14 : 0.22),
                    boxShadow: `inset 2px 0 0 ${hexToRgba(settings.headerColor, 0.78)}`
                  }
                : undefined)
            }}
            className={`relative flex items-start gap-1.5 rounded-md group/line my-1 ${
              isBeingDragged ? "opacity-30" : ""
            }`}
          >
            <DragGrip leftPx={1} onPointerDown={(e) => startWeeklyDrag(e, ymd, line.id)} />
            <div className="relative group inline-block max-w-full">
              <img src={resolveAssetUrl(line.src, flowNoteDir)} alt={line.name || "便签图片"} className="max-h-40 rounded-lg border border-current/15 shadow-sm" />
              <button
                type="button"
                onClick={() => mutateDay(ymd, (prev) => prev.filter((l) => l.id !== line.id))}
                className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 bg-black/75 text-white text-[0.6875rem] w-5 h-5 rounded-full cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>
        );
      }

      if (hiddenIndices.has(idx)) {
        return null;
      }

      const depth = Math.max(0, Math.min(MAX_INDENT, line.indent ?? 0));
      const isChild = depth > 0;
      const canAddSubtask = depth < MAX_INDENT;
      const canOutdent = depth > 0;
      const fullList = notes[ymd] || lines;
      const fullIdx = fullList.findIndex((l) => l.id === line.id);
      let prevNonImageIndent = -1;
      for (let p = (fullIdx !== -1 ? fullIdx : idx) - 1; p >= 0; p--) {
        if (fullList[p] && fullList[p].type !== "image") {
          prevNonImageIndent = Math.max(0, Math.min(MAX_INDENT, fullList[p].indent ?? 0));
          break;
        }
      }
      const canIndent =
        prevNonImageIndent >= 0 && depth < Math.min(MAX_INDENT, prevNonImageIndent + 1);
      const stat = parentStats.get(line.id);
      const hasSubtasks = Boolean(stat && stat.total > 0);
      const collapseKey = `${ymd}:${line.id}`;
      const isCollapsed = Boolean(collapsedParents[collapseKey]);
      const treeInfo = rowInfoById.get(line.id);
      const markerLeftPx = getMarkerLeftPx(depth);
      const gripLeftPx = 0;
      const parsed = !line.done ? parseNoteLineSchedule(line, ymd) : null;
      const canMoveDate = Boolean(parsed?.explicitDate && parsed.explicitDate !== ymd && !line.moveDismissed);
      const canPromote = stripHtml(line.html) !== "" && (depth === 0 || hasSubtasks);
      const hasRightBadges = Boolean(line.type === "todo" && (line.done || line.doing || line.taskStatus === "canceled"));

      return (
        <div
          key={line.id}
          data-outline-row-id={line.id}
          data-outline-row-key={rowKey}
          onMouseEnter={() => setHoveredWeeklyRow({ ymd, lineId: line.id })}
          onContextMenu={(e) => handleWeeklyRowContextMenu(e, ymd, line.id)}
          style={{
            paddingLeft: `${markerLeftPx}px`,
            ...(isChild
              ? {
                  fontSize: depth === 1 ? "0.94em" : "0.90em"
                }
              : undefined),
            ...(treeInfo?.inHoveredSpineSubtree && !isBlockSelected && !isTargetParent
              ? {
                  backgroundColor: hexToRgba(treeThreadColor, bgIsLight ? 0.055 : 0.085)
                }
              : undefined),
            ...(isBlockSelected
              ? {
                  backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.14 : 0.22),
                  boxShadow: `inset 2px 0 0 ${hexToRgba(settings.headerColor, 0.78)}`
                }
              : undefined),
            ...(isTargetParent
              ? {
                  backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.14 : 0.22),
                  boxShadow: `inset 3px 0 0 ${settings.headerColor}, 0 0 0 1px ${hexToRgba(
                    settings.headerColor,
                    0.55
                  )}`
                }
              : undefined)
          }}
          className={`relative flex items-start gap-1.5 rounded-md pr-1 py-[2.5px] transition-colors group/line ${
            isBeingDragged ? "opacity-30" : ""
          }`}
        >
          <OutlineRowTreeGuides
            info={treeInfo}
            styleMode={treeStyleMode}
            threadColor={treeThreadColor}
            bgIsLight={bgIsLight}
            hoveredSpineOwnerId={dayHoveredSpineOwnerId}
            onHoverSpineOwner={(ownerId) =>
              setHoveredWeeklySpine(ownerId ? { ymd, ownerId } : null)
            }
            onToggleCollapseById={(ownerId) => {
              const ownerLine = lines.find((l) => l.id === ownerId);
              if (ownerLine) toggleParentCollapse(ymd, ownerLine);
            }}
          />

          <DragGrip leftPx={gripLeftPx} onPointerDown={(e) => startWeeklyDrag(e, ymd, line.id)} />

          <OutlineFoldChevron
            depth={depth}
            hasSubtasks={hasSubtasks}
            isCollapsed={isCollapsed}
            accentColor={settings.headerColor}
            onToggle={() => toggleParentCollapse(ymd, line)}
          />

          <span
            data-checkbox-anchor
            className={`relative z-10 ${
              line.type === "numbered"
                ? "min-w-[15px]"
                : line.type === "todo" && line.numberStyle
                  ? "inline-flex items-center gap-1 shrink-0"
                  : "w-[15px]"
            } shrink-0 inline-flex items-center justify-center`}
            style={{ height: `${settings.lineHeight}em` }}
          >
            {line.type === "numbered" ? (
              <span
                className="font-semibold tabular-nums select-none whitespace-nowrap leading-[1.65em] text-[0.95em]"
                style={{ color: settings.headerColor }}
              >
                {formatOrderedMarker(
                  computeOrderedLineNumbers(fullList).get(line.id) ?? 1,
                  line.numberStyle || "arabic"
                )}
              </span>
            ) : line.type === "todo" ? (
              <>
                {line.numberStyle && (
                  <span
                    className={`tabular-nums whitespace-nowrap select-none leading-none ${
                      isChild ? "font-medium text-[0.94em]" : "font-semibold text-[0.98em]"
                    }`}
                    style={{ color: settings.headerColor }}
                  >
                    {formatOrderedMarker(
                      computeOrderedLineNumbers(fullList).get(line.id) ?? 1,
                      line.numberStyle
                    )}
                  </span>
                )}
                <TriStateCheckbox
                  line={line}
                  isChild={isChild}
                  accentColor={settings.headerColor}
                  accentIsLight={headerIsLight}
                  bgIsLight={bgIsLight}
                  radialActive={dayWheel.anchor?.ymd === ymd && dayWheel.anchor.lineId === line.id}
                  onMouseEnter={(e) => dayWheel.scheduleOpen(ymd, line, e.currentTarget)}
                  onMouseLeave={dayWheel.scheduleClose}
                  onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); dayWheel.open(ymd, line, e.currentTarget); }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") { e.preventDefault(); dayWheel.open(ymd, line, e.currentTarget, true); }
                  }}
                  onCycle={() => {
                    dayWheel.close();
                    const nowStamp = formatOriginValue(getTodayYMD());
                    mutateDay(ymd, (prev) => {
                      const target=prev.find(l=>l.id===line.id);
                      if(!target)return prev;
                      const updated=cycleTodoLineState(target,nowStamp);
                      const nextStatus=resolveLineTaskStatus(updated);
                      const next=applyExplicitOutlineStatus(prev,line.id,nextStatus,nowStamp,undefined,undefined,false);
                      return rollupParentTaskStatuses(next,nowStamp,{prevLines:prev,skipLineId:line.id,forceAffectedLineIds:[line.id]});
                    });
                  }}
                />
              </>
            ) : line.type === "bullet" ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  mutateDay(ymd, (prev) =>
                    prev.map((l) => (l.id === line.id ? { ...l, type: "todo", done: false, doing: false } : l))
                  );
                }}
                title="点击转为 ☐ 待办复选框"
                className="group/dot w-[15px] h-[1.55em] inline-flex items-center justify-center cursor-pointer select-none"
              >
                <span
                  className={`${
                    isChild ? "w-[4px] h-[4px] opacity-40" : "w-[5px] h-[5px] opacity-50"
                  } rounded-full bg-current group-hover/dot:hidden`}
                />
                <span className="hidden group-hover/dot:inline-block w-[11px] h-[11px] rounded-[3px] border border-current/60 opacity-85" />
              </button>
            ) : (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  mutateDay(ymd, (prev) =>
                    prev.map((l) => (l.id === line.id ? { ...l, type: "todo", done: false, doing: false } : l))
                  );
                }}
                title="点击转为 ☐ 待办复选框"
                className="group/plain w-[15px] h-[1.55em] inline-flex items-center justify-center cursor-pointer select-none"
              >
                <span className="w-[11px] h-[11px] rounded-[3px] border border-current/45 opacity-0 group-hover/line:opacity-45 group-hover/plain:opacity-90 transition-opacity" />
              </button>
            )}
          </span>

          <div className="flex-1 min-w-0">
            <div
              className="flex items-start justify-between gap-2 cursor-text"
              onClick={(e) => {
                if (e.target === e.currentTarget && !window.getSelection()?.toString()) {
                  setActiveDay(ymd);
                  setActiveLineId(line.id);
                  focusLineEl(line.id, "end");
                }
              }}
            >
              <div
                className="min-w-0 flex flex-wrap items-center gap-x-1.5 gap-y-0.5"
                onClick={(e) => {
                  if (e.target === e.currentTarget && !window.getSelection()?.toString()) {
                    setActiveDay(ymd);
                    setActiveLineId(line.id);
                    focusLineEl(line.id, "end");
                  }
                }}
              >
                <EditableLine
                  ymd={ymd}
                  line={line}
                  onFocusLine={handleFocusLine}
                  onCommitHtml={handleCommitHtml}
                  onConvertPrefix={handleConvertPrefix}
                  onIndentChange={handleIndentChange}
                  onSplitEnter={handleSplitEnter}
                  onBackspaceEmptyOrStart={handleBackspaceEmptyOrStart}
                  onNavigateArrow={handleNavigateArrow}
                  onMoveBlock={handleWeeklyMoveBlock}
                  onPasteImage={insertImageFile}
                />

                {stat && stat.total > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleParentCollapse(ymd, line)}
                    title={isCollapsed ? "展开子待办" : "折叠子待办"}
                    className={`inline-flex items-center gap-1 text-[0.65625rem] leading-none px-1.5 py-0.5 rounded-full border font-ui tabular-nums cursor-pointer select-none transition-all hover:bg-current/10 ${
                      isCollapsed
                        ? "font-semibold opacity-95"
                        : "border-current/15 opacity-70 hover:opacity-100"
                    }`}
                    style={
                      isCollapsed
                        ? {
                            borderColor: hexToRgba(settings.headerColor, 0.48),
                            backgroundColor: hexToRgba(
                              settings.headerColor,
                              bgIsLight ? 0.14 : 0.22
                            )
                          }
                        : undefined
                    }
                  >
                    <svg
                      width="9"
                      height="9"
                      viewBox="0 0 12 12"
                      fill="none"
                      className={`shrink-0 transition-transform duration-150 ${
                        isCollapsed ? "-rotate-90" : "rotate-0"
                      }`}
                    >
                      <path
                        d="M2.75 4.25L6 7.75L9.25 4.25"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span>
                      {stat.todoTotal > 0 ? `${stat.todoDone}/${stat.todoTotal}` : `${stat.total}项`}
                      {isCollapsed ? " 已折叠" : ""}
                    </span>
                  </button>
                )}

                <LineMemoBadge
                  line={line}
                  contentStyle={memoContentStyle}
                  isOpen={
                    weeklyMemoOpenMode === "inline"
                      ? Boolean(weeklyExpandedMemoKeys[`${ymd}:${line.id}`])
                      : weeklyActivePopoverKey === `${ymd}:${line.id}`
                  }
                  accentColor={settings.headerColor}
                  bgIsLight={bgIsLight}
                  flowNoteDir={flowNoteDir}
                  onToggle={() => toggleWeeklyLineMemo(ymd, line.id)}
                />

                {(() => {
                  const plainText = stripHtml(line.html);
                  const hasCopyable = plainText.length > 0;
                  const isJustCopied = copiedWeeklyRowId === line.id;
                  const okGreen = bgIsLight ? "#2d7d53" : "#5cc982";
                  if (!hasCopyable && !canOutdent && !canIndent && !canAddSubtask && !canPromote) {
                    return null;
                  }
                  return (
                    <span
                      className={`fn-row-tools inline-flex flex-wrap max-w-full min-w-0 items-center gap-1 transition-opacity font-ui select-none cursor-default ${
                        isJustCopied ? "opacity-100" : "opacity-0 group-hover/line:opacity-100"
                      }`}
                    >
                      {hasCopyable && (() => {
                        const rowCopyMode = settings.rowCopyMode || "full";
                        const afterColon =
                          rowCopyMode === "after-colon" ? extractAfterColonText(plainText) : null;
                        const copyPayload = resolveRowCopyText(plainText, rowCopyMode);
                        const copyPreview =
                          copyPayload.length > 32 ? `${copyPayload.slice(0, 32)}…` : copyPayload;
                        const copyTitle =
                          rowCopyMode === "after-colon"
                            ? afterColon
                              ? `一键复制冒号后内容：${copyPreview}（可在「设置 → 行内复制内容」切换整行）`
                              : "当前行无冒号，将复制整行纯文本内容（可在设置中切换）"
                            : "一键复制本行纯文本内容（可在「设置 → 行内复制内容」切换仅复制冒号后）";
                        return (
                          <button
                            type="button"
                            data-row-copy-btn="true"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerCopyWeeklyPlain(line.id, copyPayload);
                            }}
                            title={copyTitle}
                            className={`text-[0.625rem] leading-none px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                              isJustCopied
                                ? "font-semibold"
                                : "border-current/20 opacity-75 hover:opacity-100 hover:bg-current/10"
                            }`}
                            style={
                              isJustCopied
                                ? {
                                    color: okGreen,
                                    borderColor: hexToRgba(okGreen, 0.55),
                                    backgroundColor: hexToRgba(okGreen, bgIsLight ? 0.12 : 0.18)
                                  }
                                : undefined
                            }
                          >
                            {isJustCopied ? "✓ 已复制" : "复制"}
                          </button>
                        );
                      })()}
                      {canOutdent && (
                        <button
                          type="button"
                          onClick={() => {
                            handleIndentChange(ymd, line.id, -1);
                            focusLineEl(line.id, "end");
                          }}
                          title="向左升级一级（Shift+Tab）"
                          className="text-[0.625rem] leading-none px-1.5 py-0.5 rounded border border-current/15 opacity-70 hover:opacity-100 hover:bg-current/10 cursor-pointer"
                        >
                          ←升级
                        </button>
                      )}
                      {(() => {
                        const indentDisabledReason =
                          depth >= MAX_INDENT
                            ? `已达最大层级（第 ${MAX_INDENT + 1} 级），无法继续降级`
                            : prevNonImageIndent < 0
                              ? "第一项上方没有父级，无法降级"
                              : "已是上一项的直属子级，不能再跳级降级";
                        return (
                          <button
                            type="button"
                            aria-disabled={!canIndent}
                            onClick={(e) => {
                              if (!canIndent) {
                                e.preventDefault();
                                e.stopPropagation();
                                return;
                              }
                              handleIndentChange(ymd, line.id, 1);
                              focusLineEl(line.id, "end");
                            }}
                            title={canIndent ? "向右降为上一行子项（Tab）" : indentDisabledReason}
                            className={`text-[0.625rem] leading-none px-1.5 py-0.5 rounded border border-current/15 ${
                              canIndent
                                ? "opacity-70 hover:opacity-100 hover:bg-current/10 cursor-pointer"
                                : "opacity-30 cursor-not-allowed"
                            }`}
                          >
                            →降级
                          </button>
                        );
                      })()}
                      {canAddSubtask && (
                        <button
                          type="button"
                          onClick={() => addSubtaskUnder(ymd, line.id)}
                          title={`添加第 ${depth + 2} 级子待办（最高支持 10 级，也可用 Tab 缩进）`}
                          className="text-[0.65625rem] leading-none px-1.5 py-0.5 rounded-md opacity-70 hover:opacity-100 hover:bg-current/10 cursor-pointer"
                        >
                          +子项
                        </button>
                      )}
                      {canPromote && (
                        <button
                          type="button"
                          onClick={() => promoteSubtreeToProject(ymd, line.id)}
                          title="将此条目（连同全部子项）独立拆分为专属「长任务页」"
                          className="text-[0.625rem] leading-none px-1.5 py-0.5 rounded-md opacity-65 hover:opacity-100 hover:bg-current/10 cursor-pointer"
                        >
                          ↗长任务
                        </button>
                      )}
                    </span>
                  );
                })()}
              </div>

              {hasRightBadges && (
                <div className="shrink-0 flex items-center gap-1 pt-[1.5px] font-ui select-none cursor-default">
                  {line.type === "todo" && !line.done && (line.doing || line.taskStatus === "canceled") && (
                    <span
                      className="inline-flex items-center gap-1 px-1.5 min-h-[1.125rem] py-0.5 rounded-full text-[0.625rem] font-medium leading-none"
                      style={{
                        color: TASK_STATUS_SPECS[resolveLineTaskStatus(line)].color,
                        backgroundColor: TASK_STATUS_SPECS[resolveLineTaskStatus(line)][bgIsLight ? "bgLight" : "bgDark"]
                      }}
                    >
                      <span>●</span>
                      <span>{TASK_STATUS_SPECS[resolveLineTaskStatus(line)].label}</span>
                    </span>
                  )}
                  {line.type === "todo" && line.done && (
                    <DoneStamp
                      styleType={settings.doneStampStyle}
                      colorKey={settings.doneStampColor}
                      bgIsLight={bgIsLight}
                      doneAt={line.doneAt}
                      dayYmd={ymd}
                      layout={settings.doneTimeLayout}
                    />
                  )}
                </div>
              )}
            </div>

            {(line.origin ||
              (settings.doneTimeLayout === "subline" && line.type === "todo" && line.done && line.doneAt) ||
              (canMoveDate && parsed?.explicitDate)) && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5 select-none">
                {line.origin && (
                  <OriginStamp
                    styleType={settings.originStampStyle}
                    origin={line.origin}
                    targetYmd={ymd}
                    bgIsLight={bgIsLight}
                    onDismiss={() =>
                      mutateDay(ymd, (prev) =>
                        prev.map((l) => (l.id === line.id ? { ...l, origin: undefined } : l))
                      )
                    }
                  />
                )}
                {settings.doneTimeLayout === "subline" && line.type === "todo" && line.done && line.doneAt && (
                  <DoneTimeStamp
                    doneAt={line.doneAt}
                    dayYmd={ymd}
                    colorKey={settings.doneStampColor}
                    stampStyle={settings.originStampStyle}
                    bgIsLight={bgIsLight}
                  />
                )}
                {canMoveDate && parsed?.explicitDate && (
                  <span
                    className="inline-flex items-center rounded-full text-[0.6875rem] leading-tight font-ui transition-opacity opacity-78 hover:opacity-100 border overflow-hidden"
                    style={{
                      backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.14 : 0.2),
                      borderColor: hexToRgba(settings.headerColor, bgIsLight ? 0.35 : 0.4),
                      color: bgIsLight ? "#3a2e16" : "#e8f5e9"
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => moveLineToDate(ymd, line.id, parsed.explicitDate!)}
                      title={
                        stat && stat.total > 0
                          ? `将这条记录及 ${stat.total} 条子项一起挪到 ${parsed.explicitDate} 当天`
                          : `将这条记录直接挪到 ${parsed.explicitDate} 当天`
                      }
                      className="inline-flex items-center gap-1 pl-2 pr-1.5 py-0.5 cursor-pointer hover:bg-black/5"
                    >
                      <span>↪ 移至 {formatMoveBadgeLabel(parsed.explicitDate)}</span>
                      {parsed.timeHHMM && <span className="opacity-75 tabular-nums">{parsed.timeHHMM}</span>}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        mutateDay(ymd, (prev) =>
                          prev.map((l) => (l.id === line.id ? { ...l, moveDismissed: true } : l))
                        );
                      }}
                      title="关闭此移动建议（之后选中该行仍可重新移动）"
                      className="pl-1 pr-1.5 py-0.5 border-l border-current/20 opacity-55 hover:opacity-100 hover:bg-black/10 cursor-pointer leading-none text-[0.625rem]"
                    >
                      ✕
                    </button>
                  </span>
                )}
              </div>
            )}

            <LineMemoSnippet
              line={line}
              collapsedStyle={memoCollapsedStyle}
              contentStyle={memoContentStyle}
              isInlineOpen={
                weeklyMemoOpenMode === "inline" &&
                Boolean(weeklyExpandedMemoKeys[`${ymd}:${line.id}`])
              }
              accentColor={settings.headerColor}
              onOpen={() => toggleWeeklyLineMemo(ymd, line.id)}
            />

            {weeklyMemoOpenMode === "inline" &&
              Boolean(weeklyExpandedMemoKeys[`${ymd}:${line.id}`]) && (
                <LineMemoCard
                  line={line}
                  contentStyle={memoContentStyle}
                  variant="inline"
                  accentColor={settings.headerColor}
                  bgIsLight={bgIsLight}
                  onUpdateMemo={(patch: LineMemoPatch) =>
                    mutateDay(ymd, (prev) =>
                      prev.map((l) => (l.id === line.id ? { ...l, ...patch } : l))
                    )
                  }
                  onOpenFocus={(logId) => setWeeklyFocusMemo({ ymd, lineId: line.id, logId })}
                  onClose={() =>
                    setWeeklyExpandedMemoKeys((prev) => ({
                      ...prev,
                      [`${ymd}:${line.id}`]: false
                    }))
                  }
                />
              )}
          </div>

          {weeklyMemoOpenMode === "popover" &&
            weeklyActivePopoverKey === `${ymd}:${line.id}` && (
              <LineMemoCard
                line={line}
                contentStyle={memoContentStyle}
                variant="popover"
                popoverAlign="left"
                accentColor={settings.headerColor}
                bgIsLight={bgIsLight}
                autoCloseOnLeave={settings.memoPopoverAutoClose !== false}
                autoCloseDelayMs={settings.memoPopoverAutoCloseMs ?? 2500}
                onUpdateMemo={(patch: LineMemoPatch) =>
                  mutateDay(ymd, (prev) =>
                    prev.map((l) => (l.id === line.id ? { ...l, ...patch } : l))
                  )
                }
                onOpenFocus={(logId) => {
                  setWeeklyActivePopoverKey(null);
                  setWeeklyFocusMemo({ ymd, lineId: line.id, logId });
                }}
                onClose={() => setWeeklyActivePopoverKey(null)}
              />
            )}
        </div>
      );
    });
  };

  return (
    <div
      onMouseEnter={handleWindowMouseEnter}
      onMouseLeave={handleWindowMouseLeave}
      className={`tf-shell-smooth ${winMorphClass} flex flex-col overflow-hidden select-text ${
        isFloatingShell
          ? "absolute inset-[10px] rounded-[22px]"
          : isMaximized
            ? "relative w-full h-full rounded-none"
            : "relative w-full h-full rounded-[12px]"
      }`}
      style={{
        color: tokens.text,
        backgroundColor: "transparent",
        backdropFilter: tokens.backdropBlurCss,
        WebkitBackdropFilter: tokens.backdropBlurCss,
        border: isMaximized ? "none" : `1px solid ${tokens.border}`,
        boxShadow: isMaximized
          ? "none"
          : isFloatingShell
            ? bgIsLight
              ? `0 10px 26px rgba(20,20,30,0.16), 0 2px 6px rgba(20,20,30,0.08), ${tokens.glassRimShadow}`
              : `0 12px 30px rgba(0,0,0,0.42), 0 2px 6px rgba(0,0,0,0.24), ${tokens.glassRimShadow}`
            : tokens.glassRimShadow,
        ["--tf-canvas" as any]: tokens.canvasBg,
        ["--fn-main-header-height" as any]: workspacePresentation.chromeHeight+"px",
        ["--tf-card" as any]: tokens.cardBg,
        ["--tf-border" as any]: tokens.border,
        ["--tf-accent" as any]: tokens.accent,
        ["--tf-accent-soft" as any]: tokens.accentSoft,
        ["--tf-muted" as any]: tokens.muted
      }}
    >
      {/* Global-opacity shell background layer (supports multi-stop gradients & solid palettes uniformly) */}
      <div
        className="absolute inset-0 z-0 pointer-events-none"
        style={{
          background: tokens.shellBg,
          opacity: tokens.shellOpacity
        }}
      />
      {tokens.ambientGlowCss !== "none" && (
        <div
          className="absolute inset-0 z-0 pointer-events-none"
          style={{
            background: tokens.ambientGlowCss,
            opacity: tokens.shellOpacity
          }}
        />
      )}
      {tokens.frostGrainOpacity > 0 && (
        <div
          className="frost-grain absolute inset-0 z-0"
          style={{ opacity: tokens.frostGrainOpacity }}
        />
      )}

      <DoneStampFilterDefs />
      <SmoothCaretController
        enabled={settings.smoothCaret !== false}
        accentColor={settings.headerColor}
      />

      {/* Explicit Frameless Native Resize Handles (Windows smooth edge & corner resize) */}
      {isTauriRuntime() && !isMaximized && (
        <>
          <div
            onMouseDown={() => startNativeResize("West")}
            className="fn-header-resize-edge absolute bottom-3 left-0 w-1.5 z-40 cursor-ew-resize"
          />
          <div
            onMouseDown={() => startNativeResize("East")}
            className="fn-header-resize-edge absolute bottom-3 right-0 w-1.5 z-40 cursor-ew-resize"
          />
          <div
            onMouseDown={() => startNativeResize("South")}
            className="absolute left-3 right-3 bottom-0 h-1.5 z-40 cursor-ns-resize"
          />
          <div
            onMouseDown={() => startNativeResize("SouthWest")}
            className="absolute left-0 bottom-0 w-3 h-3 z-40 cursor-nesw-resize"
          />
          <div
            onMouseDown={() => startNativeResize("SouthEast")}
            className="absolute right-0 bottom-0 w-3.5 h-3.5 z-40 cursor-nwse-resize flex items-end justify-end p-0.5"
            title="拖拽调节窗口大小"
          >
            <svg width="8" height="8" viewBox="0 0 10 10" className="opacity-35 pointer-events-none">
              <path d="M9 1.5L1.5 9M9 5.5L5.5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </div>
        </>
      )}

      {/* 1. Frameless Draggable Header Bar (blends seamlessly into outer shell — no heavy solid color bar) */}
      <header
        data-tauri-drag-region
        onDoubleClick={handleToggleMaximize}
        className="fn-main-header relative z-20 flex items-center justify-between px-3 select-none shrink-0 font-ui" data-workspace-header="true"
        style={{
          background: "transparent",
          color: tokens.text
        }}
      >
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button" data-workspace-nav-toggle="true" aria-expanded={showSidebar||floatDrawerOpen}
            onClick={() => {
              if (canDockSidebar) {
                setSidebarOpen((v) => !v);
              } else {
                setFloatDrawerOpen((v) => !v);
              }
            }}
            title={canDockSidebar ? (sidebarOpen ? "收起侧边栏（专注模式）" : "展开侧边栏") : "导航"}
            className="icon-btn w-7 h-7 text-xs opacity-75 hover:opacity-100 shrink-0"
          >
            ☰
          </button>

          {headerTier === "wide" && (
            <div data-tauri-drag-region className="flex items-center gap-1.5 mr-1.5 select-none shrink-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: tokens.accent }}
              />
              <span data-tauri-drag-region className="text-[0.8125rem] font-semibold tracking-tight">
                FlowNote
              </span>
            </div>
          )}

          {activePageTab === "weekly" ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setActivePageTab("weekly");
                  addQuickLineToToday();
                }}
                title="在今天快速新增一行"
                className="icon-btn w-7 h-7 shrink-0"
              >
                <PlusIcon size={15} />
              </button>

              {headerTier !== "narrow" && (
                <button
                  type="button"
                  data-header-week-nav="prev"
                  onClick={() => setWeekOffset((w) => w - 1)}
                  title="上一周"
                  className="icon-btn w-6 h-7 shrink-0"
                >
                  <ChevronLeftIcon size={14} />
                </button>
              )}

              <button
                type="button"
                onClick={() => setPopover((p) => (p === "calendar" ? null : "calendar"))}
                title={
                  headerTier === "narrow"
                    ? `打开迷你月历（当前：${shortMD(currentWeekDates[0])} – ${shortMD(currentWeekDates[6])}）`
                    : "打开迷你月历"
                }
                className={`icon-btn h-7 text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                  headerTier === "narrow" ? "w-7 justify-center" : "px-2 gap-1.5"
                }`}
              >
                <CalendarIcon size={13} />
                {headerTier !== "narrow" && (
                  <span>
                    {shortMD(currentWeekDates[0])} – {shortMD(currentWeekDates[6])}
                  </span>
                )}
              </button>

              {headerTier !== "narrow" && (
                <button
                  type="button"
                  data-header-week-nav="next"
                  onClick={() => setWeekOffset((w) => w + 1)}
                  title="下一周"
                  className="icon-btn w-6 h-7 shrink-0"
                >
                  <ChevronRightIcon size={14} />
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              data-header-context-pill="true"
              onClick={() => {
                if (isCompactViewport || !canDockSidebar) {
                  setFloatDrawerOpen((v) => !v);
                } else {
                  setSidebarOpen((v) => !v);
                }
              }}
              title={
                isCompactViewport || !canDockSidebar
                  ? "点击切换课题、长任务或时间流"
                  : "当前所在页面（点击展开/收起侧边栏）"
              }
              className="icon-btn h-7 px-2 gap-1.5 text-xs font-semibold min-w-0 max-w-[16rem]"
              style={{
                backgroundColor: bgIsLight ? "rgba(0,0,0,0.045)" : "rgba(255,255,255,0.07)"
              }}
            >
              {activeHeaderProject && (
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: isTopicProject(activeHeaderProject)
                      ? resolveTopicColor(activeHeaderProject, settings.headerColor)
                      : settings.headerColor
                  }}
                />
              )}
              <span className="truncate">{activeHeaderLabel}</span>
              {(isCompactViewport || !canDockSidebar) && (
                <span className="text-[0.625rem] opacity-55 shrink-0">▾</span>
              )}
            </button>
          )}
        </div>

        <HeaderGeoClock
          coords={settings.locationCoords}
          onUpdateCoords={(c) => updateSettings({ locationCoords: c })}
          bgIsLight={bgIsLight}
          headerIsLight={headerIsLight}
          displayMode={
            headerTier === "wide" ? "full" : headerTier === "standard" ? "compact-hm" : "hidden"
          }
          openRequestTick={geoOpenTick}
          fontFamily={buildClockFontFamily(activeFont, settings.latinTimesNewRoman, settings.latinFontId)}
          isCalligraphyFont={activeFont.category === "calligraphy"}
          refreshMinutes={settings.geoRefreshMinutes ?? 3}
          onChangeRefreshMinutes={(mins) => updateSettings({ geoRefreshMinutes: mins })}
        />

        <div className="flex items-center gap-0.5 shrink-0">
          {activePageTab === "weekly" && (
            <UndoRedoToolbar
              canUndo={weeklyUndoMgrRef.current!.canUndo("weekly")}
              canRedo={weeklyUndoMgrRef.current!.canRedo("weekly")}
              undoLabel={weeklyUndoMgrRef.current!.peekUndo("weekly")?.actionLabel}
              redoLabel={weeklyUndoMgrRef.current!.peekRedo("weekly")?.actionLabel}
              historyItems={weeklyUndoMgrRef.current!.getUndoList("weekly")}
              onUndo={performWeeklyUndo}
              onRedo={performWeeklyRedo}
              onUndoToEntry={performWeeklyUndoTo}
              accentColor={settings.headerColor}
              bgIsLight={headerIsLight}
            />
          )}
          {headerTier === "wide" ? (
            <>
              <button
                type="button"
                onClick={() => openSnippets()}
                title="常用片段与剪贴板 (Alt+Shift+C，独立窗口可跨屏)"
                className="icon-btn w-7 h-7"
                style={snippetsOpen ? { backgroundColor: tokens.accentSoft, color: tokens.accent } : undefined}
              >
                <ClipboardIcon size={14} />
              </button>
              <button
                type="button"
                onClick={() => openInspiration()}
                title={`灵感池 Inspiration Pool (Alt+Shift+I，独立悬浮窗可跨屏${inspirationDigest.totalActiveCount > 0 ? ` · ${inspirationDigest.totalActiveCount} 项待关注` : ""})`}
                className="icon-btn relative w-7 h-7"
                style={inspirationOpen ? { backgroundColor: tokens.accentSoft, color: tokens.accent } : undefined}
              >
                <span className="text-[0.875rem] leading-none">✦</span>
                {inspirationDigest.totalActiveCount > 0 && (
                  <span
                    className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-1 rounded-full text-[0.55rem] font-bold leading-[14px] text-white text-center tabular-nums"
                    style={{
                      backgroundColor:
                        inspirationDigest.dueItems.length > 0 ? "#d98218" : settings.headerColor
                    }}
                  >
                    {inspirationDigest.totalActiveCount > 99 ? "99+" : inspirationDigest.totalActiveCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSearch((s) => !s);
                  window.setTimeout(() => searchInputRef.current?.focus(), 20);
                }}
                title="搜索所有便签、每日笔记与长任务 (Ctrl+F)"
                aria-label="搜索记录"
                className={`icon-btn h-7 ${scaledWorkspaceWidth>=1400?"fn-workspace-search px-2 gap-1.5":"w-7"}`}
              >
                <SearchIcon size={14} />{scaledWorkspaceWidth>=1400&&<span>搜索记录</span>}
              </button>
              <button
                type="button"
                data-settings-trigger="true"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (isTauriRuntime()) {
                    setPopover(null);
                    toggleAppearanceWindow();
                  } else {
                    setPopover((p) => (p === "appearance" ? null : "appearance"));
                  }
                }}
                title="设置"
                className="icon-btn w-7 h-7"
              >
                <SettingsIcon size={14} />
              </button>
              <button
                type="button"
                onClick={() => updateSettings({ pinned: !settings.pinned })}
                title={settings.pinned ? "取消置顶" : "始终置顶"}
                className="icon-btn w-7 h-7"
                style={{
                  opacity: settings.pinned ? 1 : 0.45,
                  backgroundColor: settings.pinned ? "rgba(0,0,0,0.14)" : "transparent"
                }}
              >
                <PinIcon size={14} />
              </button>
              {isTauriRuntime() && !isMaximized && (
                <button
                  type="button"
                  onClick={() => (dockState.dockedSide ? undockWindow() : dockWindowToEdge("right"))}
                  title={dockState.dockedSide ? "取消贴边" : "贴边折叠"}
                  className="icon-btn w-7 h-7"
                  style={dockState.dockedSide ? { backgroundColor: "rgba(0,0,0,0.18)" } : undefined}
                >
                  <DockRightIcon size={13} />
                </button>
              )}
              <button type="button" title="更多" aria-label="更多" className="icon-btn w-8 h-7" onClick={e=>{e.stopPropagation();setPopover(p=>p==="more"?null:"more");}}><MoreHorizontalIcon size={15}/></button>
            </>
          ) : (
            <>
              {scaledWorkspaceWidth>=560&&<button type="button" aria-label="搜索记录" title="搜索记录" className="icon-btn w-7 h-7" onClick={()=>{setShowSearch(v=>!v);window.setTimeout(()=>searchInputRef.current?.focus(),20);}}><SearchIcon size={14}/></button>}
              {headerTier === "standard" && (
                <button
                  type="button"
                  onClick={cycleNavLayoutMode}
                  title={navModeBadgeTitle}
                  className="icon-btn px-1.5 h-7 gap-0.5 text-[0.65625rem] font-medium"
                  style={{
                    backgroundColor: navLayoutMode === "auto" ? "transparent" : tokens.accentSoft,
                    color: navLayoutMode === "auto" ? "inherit" : tokens.accent
                  }}
                >
                  <span>{navModeBadgeIcon}</span>
                  <span>{navModeBadgeLabel}</span>
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPopover((p) => (p === "more" ? null : "more"));
                }}
                title="更多"
                className="icon-btn w-7 h-7"
                style={popover === "more" ? { backgroundColor: "rgba(0,0,0,0.18)" } : undefined}
              >
                <MoreHorizontalIcon size={14} />
              </button>
              {headerTier === "standard" && isTauriRuntime() && !isMaximized && (
                <button
                  type="button"
                  onClick={() => (dockState.dockedSide ? undockWindow() : dockWindowToEdge("right"))}
                  title={dockState.dockedSide ? "取消贴边并居中" : "手动贴右边缘折叠"}
                  className="icon-btn w-7 h-7"
                  style={dockState.dockedSide ? { backgroundColor: "rgba(0,0,0,0.18)" } : undefined}
                >
                  <DockRightIcon size={13} />
                </button>
              )}
            </>
          )}
          {isTauriRuntime() && (
            <button
              type="button"
              onClick={async () => {
                setPopover(null);
                await flushAllPendingSaves();
                await minimizeWindow("main");
              }}
              title="最小化到任务栏"
              className="icon-btn w-7 h-7"
            >
              <MinimizeIcon size={12} />
            </button>
          )}
          {isTauriRuntime() && (
            <button
              type="button"
              onClick={handleToggleMaximize}
              title={isMaximized ? "还原便签窗口 (F11)" : "最大化全屏写作 (F11)"}
              className="icon-btn w-7 h-7"
            >
              {isMaximized ? <RestoreIcon size={12} /> : <MaximizeIcon size={12} />}
            </button>
          )}
          {isTauriRuntime() && (
            <button
              type="button"
              onClick={async () => {
                setPopover(null);
                await flushAllPendingSaves();
                closeAppearanceWindow().catch(() => {});
                hideWindowToTray();
              }}
              title="隐藏到右下角托盘 (Alt+Shift+N 随时唤起)"
              className="icon-btn w-7 h-7"
            >
              <CloseIcon size={13} />
            </button>
          )}
        </div>
      </header>

      {/* Inline Search Drawer */}
      {showSearch && (
        <div className="relative z-10 px-3.5 py-2 border-b border-current/10 shrink-0 font-ui fn-search-drawer" data-search-theme={bgIsLight ? "light" : "dark"}>
          <div className="fn-search-field flex items-center gap-2 min-w-0">
            <SearchIcon size={15} className="shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {setSearchQuery(e.target.value);setSelectedSearchKey("");searchScrollRef.current=0;if(searchResultsRef.current)searchResultsRef.current.scrollTop=0;}}
              placeholder="搜索时间流、每日笔记、长任务与归档内容…"
              className="flex-1 min-w-0 bg-transparent text-xs outline-none fn-search-input"
            />
            {searchQuery && <span className="text-[0.6875rem] opacity-60 tabular-nums">{searchHits.length} 条</span>}
            <button
              type="button"
              onClick={() => {
                setShowSearch(false);
                setSearchQuery("");setSelectedSearchKey("");searchScrollRef.current=0;
              }}
              className="icon-btn w-5 h-5 opacity-70"
            >
              <CloseIcon size={11} />
            </button>
          </div>
          {searchQuery && (
            <div ref={searchResultsRef} data-search-list="true" className="mt-2 pt-2 border-t border-current/10 max-h-36 overflow-y-auto fine-scroll space-y-1">
              {searchHits.length === 0 ? (
                <div className="text-xs opacity-55 py-1">未找到匹配内容</div>
              ) : (
                searchHits.map((h) => (
                  <button
                    key={h.key}
                    data-search-result={h.kind}
                    data-search-key={h.key}
                    aria-current={selectedSearchKey===h.key||undefined}
                    type="button"
                    onClick={() => openSearchHit(h)}
                    className="fn-search-result w-full text-left px-2 py-1 rounded-md icon-btn text-xs min-w-0"
                    title={h.label+"\n"+h.text}
                  >
                    <div className="fn-search-location flex items-center gap-1.5 opacity-70 font-ui text-[0.6875rem] min-w-0">
                      <span className="truncate min-w-0 flex-1">{searchLocationParts(h).label}</span>
                      {searchLocationParts(h).hint && <span className="shrink-0 tabular-nums">{searchLocationParts(h).hint}</span>}
                    </div>
                    <div className="truncate">{(() => {
                      const snippet=previewSearchText(h.text,h.query);
                      const at=snippet.toLowerCase().indexOf(h.query);
                      return at<0?snippet:<>{snippet.slice(0,at)}<mark className="fn-search-match">{snippet.slice(at,at+h.query.length)}</mark>{snippet.slice(at+h.query.length)}</>;
                    })()}</div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {!showSearch&&searchQuery&&selectedSearchKey&&<div className="fn-search-return flex items-center flex-wrap gap-1 px-3 py-1 text-xs" data-search-return="true">
        <button className="icon-btn px-2 py-1" type="button" onClick={returnSearchResults}>← 返回搜索结果 · {searchHits.length} 条</button>
        <span className="truncate flex-1 opacity-65">{searchQuery}</span>
        <button className="icon-btn px-1" type="button" disabled={selectedSearchIndex<=0} onClick={()=>openSearchHit(searchHits[selectedSearchIndex-1])}>‹ 上一条</button>
        <button className="icon-btn px-1" type="button" disabled={selectedSearchIndex<0||selectedSearchIndex>=searchHits.length-1} onClick={()=>openSearchHit(searchHits[selectedSearchIndex+1])}>下一条 ›</button>
        <button className="icon-btn px-1" type="button" title="结束本次搜索" onClick={()=>{setSelectedSearchKey("");setSearchQuery("");searchScrollRef.current=0;}}>×</button>
      </div>}
      {searchNotice && <div role="status" className="relative z-10 shrink-0 px-3 py-1.5 text-xs fn-search-notice" style={{backgroundColor:bgIsLight?"#fff1cf":"#493913"}}>{searchNotice}</div>}
      {/* Floating Popovers */}
      {popover === "calendar" && (
        <CalendarPopover dailyNotes={dailyNotes} projects={sortedProjects} footprints={footprints}
          todayYMD={todayYMD}
          activeDay={activeDay}
          accentColor={settings.headerColor}
          notes={notes}
          onSelectDate={(ymd) => {
            if (activePageTab === "daily-notes") {
              setSelectedDailyNoteYmd(ymd);
              setPopover(null);
            } else {
              setActivePageTab("weekly");
              jumpToDate(ymd);
            }
          }}
          onJumpToday={() => jumpToLiveToday({ closePopover: true, flash: true })}
        />
      )}

      {popover === "appearance" && (
        <AppearancePopover
          settings={settings}
          allFonts={allFonts}
          flowNoteDir={flowNoteDir}
          selectionState={
            savedSelection
              ? {
                  active: true,
                  preview: savedSelection.preview,
                  currentColor: savedSelection.currentColor
                }
              : { active: false, preview: "", currentColor: null }
          }
          onUpdate={updateSettings}
          onApplySelectionColor={(hex) => applyColorToSavedSelection(hex)}
          onClearSelection={clearSavedSelection}
          onOpenFolder={() => openDataFolder()}
          onTestNotification={() => {
            sendDesktopNotification(
              "FlowNote 会议提醒测试",
              `提前 ${settings.reminderLeadMinutes || 15} 分钟自动提醒已就绪，贴边折叠时也会准时弹出！`
            );
            setStatusText("已发送测试通知 ✓");
            window.setTimeout(() => setStatusText("已保存"), 1800);
          }}
          onDemoAction={(action) => {
            if (action === "load") handleLoadDemoWorkspace();
            else handleClearDemoWorkspace();
          }}
          onClose={() => setPopover(null)}
        />
      )}

      {popover === "more" && (
        <>
          <div
            className="fixed inset-0 z-[98]"
            onClick={() => setPopover(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setPopover(null);
            }}
          />
          <div
            onClick={(e) => e.stopPropagation()}
            className="fn-header-popover fixed right-2.5 z-[100] w-56 max-w-[calc(100vw-16px)] rounded-xl p-1.5 font-ui text-[0.71875rem] select-none backdrop-blur-md space-y-0.5"
            style={{
              backgroundColor: bgIsLight ? "rgba(252, 250, 245, 0.98)" : "rgba(28, 31, 37, 0.98)",
              color: bgIsLight ? "#1e2022" : "#eceef0",
              border: bgIsLight ? "1px solid rgba(0,0,0,0.14)" : "1px solid rgba(255,255,255,0.16)",
              boxShadow: bgIsLight
                ? "0 12px 30px rgba(0,0,0,0.16), 0 2px 6px rgba(0,0,0,0.06)"
                : "0 14px 36px rgba(0,0,0,0.58), 0 2px 8px rgba(0,0,0,0.3)"
            }}
          >
            {headerTier === "narrow" && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPopover(null);
                    setGeoOpenTick((t) => t + 1);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="truncate text-[0.6875rem] opacity-85">
                    📍{" "}
                    {settings.locationCoords
                      ? `${settings.locationCoords.label ? `${settings.locationCoords.label} · ` : ""}${formatCoordPair(settings.locationCoords)}`
                      : "经纬度与时钟"}
                  </span>
                  <span
                    className="text-[0.75rem] font-semibold tabular-nums shrink-0"
                    style={{ fontFamily: buildClockFontFamily(activeFont, settings.latinTimesNewRoman, settings.latinFontId) }}
                  >
                    {formatCompactHM(new Date(clockTick))}
                  </span>
                </button>

                <div className="px-1.5 py-1 flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => setWeekOffset((w) => w - 1)}
                    className="flex-1 py-1 rounded-md border border-current/15 hover:bg-current/8 cursor-pointer text-[0.65625rem]"
                  >
                    ‹ 上周
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToLiveToday({ closePopover: true, flash: true })}
                    className="px-2.5 py-1 rounded-md border border-current/18 font-semibold hover:bg-current/8 cursor-pointer text-[0.65625rem]"
                  >
                    今天
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeekOffset((w) => w + 1)}
                    className="flex-1 py-1 rounded-md border border-current/15 hover:bg-current/8 cursor-pointer text-[0.65625rem]"
                  >
                    下周 ›
                  </button>
                </div>

                <div className="my-1 mx-1.5 h-px bg-current opacity-10" />
              </>
            )}

            {headerTier !== "narrow" && (
              <button
                type="button"
                onClick={() => jumpToLiveToday({ closePopover: true, flash: true })}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer flex items-center justify-between gap-2 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <span className="w-3.5 text-center font-semibold text-[0.6875rem]">今</span>
                  <span>回到今天</span>
                </span>
                <span className="text-[0.625rem] opacity-55 tabular-nums">{shortMD(todayYMD)}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setPopover(null);
                openSnippets();
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer flex items-center justify-between gap-2 transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <ClipboardIcon size={13} className="opacity-75" />
                <span>常用片段与剪贴板</span>
              </span>
              <span className="text-[0.625rem] opacity-50">Alt+Shift+C</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPopover(null);
                openInspiration();
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer flex items-center justify-between gap-2 transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <span className="text-[0.8rem] opacity-80">✦</span>
                <span>灵感池 Inspiration Pool</span>
                {inspirationDigest.totalActiveCount > 0 && (
                  <span
                    className="text-[0.58rem] px-1.5 rounded-full text-white font-semibold tabular-nums"
                    style={{ backgroundColor: settings.headerColor }}
                  >
                    {inspirationDigest.totalActiveCount}
                  </span>
                )}
              </span>
              <span className="text-[0.625rem] opacity-50">Alt+Shift+I</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPopover(null);
                setShowSearch((s) => !s);
                window.setTimeout(() => searchInputRef.current?.focus(), 20);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer flex items-center justify-between gap-2 transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <SearchIcon size={13} className="opacity-75" />
                <span>搜索记录</span>
              </span>
              <span className="text-[0.625rem] opacity-50">Ctrl+F</span>
            </button>

            <button
              type="button"
              onClick={cycleNavLayoutMode}
              title={navModeBadgeTitle}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer flex items-center justify-between gap-2 transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <span className="w-3.5 text-center text-[0.6875rem] opacity-80">{navModeBadgeIcon}</span>
                <span>导航模式</span>
              </span>
              <span className="text-[0.625rem] opacity-65">{navModeBadgeLabel}</span>
            </button>

            <button
              type="button"
              data-settings-trigger="true"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (isTauriRuntime()) {
                  setPopover(null);
                  toggleAppearanceWindow();
                } else {
                  setPopover("appearance");
                }
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer flex items-center justify-between gap-2 transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <SettingsIcon size={13} className="opacity-75" />
                <span>设置</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                updateSettings({ pinned: !settings.pinned });
                setPopover(null);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer flex items-center justify-between gap-2 transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <PinIcon size={13} className="opacity-75" />
                <span>始终置顶</span>
              </span>
              <span className="text-[0.625rem] opacity-65">{settings.pinned ? "已开启" : "已关闭"}</span>
            </button>

            {headerTier === "narrow" && isTauriRuntime() && !isMaximized && (
              <button
                type="button"
                onClick={() => {
                  setPopover(null);
                  if (dockState.dockedSide) undockWindow();
                  else dockWindowToEdge("right");
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer flex items-center justify-between gap-2 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <DockRightIcon size={13} className="opacity-75" />
                  <span>{dockState.dockedSide ? "取消贴边并居中" : "贴右边缘折叠"}</span>
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setPopover(null);
                setShowExport(true);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-current/8 cursor-pointer flex items-center justify-between gap-2 transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <DownloadIcon size={13} className="opacity-75" />
                <span>周期周报 / 导出</span>
              </span>
            </button>
          </div>
        </>
      )}

      {/* Active In-App Pre-Meeting Alert Banner */}
      {activeReminder && (
        <div
          className="relative z-10 px-3.5 py-2 border-b border-current/12 flex items-center justify-between gap-2 text-xs font-ui shrink-0"
          style={{
            backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.22 : 0.28)
          }}
        >
          <button
            type="button"
            onClick={() => {
              setActivePageTab("weekly");
              jumpToDate(activeReminder.sourceDate);
              setActiveReminder(null);
            }}
            className="flex-1 text-left truncate cursor-pointer font-medium"
          >
            ⏰ 即将开始 · {activeReminder.timeHHMM} {activeReminder.summary}
          </button>
          <button
            type="button"
            onClick={() => setActiveReminder(null)}
            className="icon-btn w-5 h-5 shrink-0 opacity-75"
          >
            <CloseIcon size={11} />
          </button>
        </div>
      )}

      {/* Workspace Shell: Left Sidebar (in wide mode) + Floating Rounded Main Content Canvas */}
      <div
        ref={workspaceShellRef}
        className={`fn-workspace-shell relative z-10 flex-1 flex min-h-0 ${
          showSidebar ? "px-2 pb-2 pt-0.5" : "px-1.5 pb-1.5 pt-0.5"
        }`}
        style={
          {
            "--fn-handle-accent": tokens.accent,
            "--fn-handle-muted": tokens.muted
          } as React.CSSProperties
        }
      >
        {showSidebar && (
          <>
            <AppSidebar
              tokens={tokens}
              activePageTab={activePageTab}
              todayYMD={todayYMD}
              sortedProjects={sortedProjects}
              topicQueueLayouts={settings.topicQueueLayouts}
              categoryActivity={categoryActivity}
              sidebarTaskSortMode={settings.sidebarTaskSortMode || "manual"}
              recentTaskUsedAt={settings.recentTaskUsedAt}
              pinnedRanks={settings.sidebarPinnedTaskRanks}
              onPinChange={changeSidebarPin}
              onOrderHint={setStatusText}
              onReorderTopicTask={(tid, nextLayout) =>
                updateSettings({

                  topicQueueLayouts: {
                    ...(settingsRef.current.topicQueueLayouts || {}),
                    [tid]: nextLayout
                  }
                })
              }
              onReorderTopProject={(src, dst, pos) => {
                reorderProjectTabs(src, dst, pos);
              }}
              navSize={settings.projectBarSize}
              sidebarWidth={settings.sidebarWidth}
              sidebarWidthPx={effectiveSidebarWidthPx}
              hierarchyMode={workspacePresentation.hierarchy}
              onHierarchyMode={workspacePresentation.offersSplit?mode=>updateSettings({sidebarHierarchy:mode}):undefined}
              statusText={statusText}
              availableUpdateVersion={availableUpdate?.hasUpdate ? availableUpdate.latestVersion : null}
              onOpenUpdateModal={() => setShowUpdateModal(true)}
              onSelectTab={openTaskTab}
              onCreateTopic={() => createNewTopic("新建课题")}
              onCreateTask={(tid) => createNewProject("新建长任务", undefined, tid)}
              onOpenImportMd={() => mdImportInputRef.current?.click()}
              onOpenWeeklyReport={() => setShowExport(true)}
              onOpenAppearance={() => {
                if (isTauriRuntime()) {
                  setPopover(null);
                  toggleAppearanceWindow();
                } else {
                  setPopover((p) => (p === "appearance" ? null : "appearance"));
                }
              }}
              onContextMenuProject={(e, proj) => {
                e.preventDefault();
                e.stopPropagation();
                closeTopicDrawerImmediately();
                setWeeklyRowContextMenu(null);
                setProjectTabContextMenu({ x: e.clientX, y: e.clientY, projectId: proj.id });
              }}
            />

            {/* Stepless Sidebar Width Drag Handle (Pointer Events, zero-render rAF + Q-bouncy spring) */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="无级调节侧边栏宽度" tabIndex={0}
              onKeyDown={e=>{if(e.key==="Home"){e.preventDefault();handleResetSidebarWidth();}else if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();updateSettings({sidebarWidthPx:clampSidebarWidthPx(effectiveSidebarWidthPx+(e.key==="ArrowLeft"?-12:12),windowWidth)});}}}
              title="左右拖动无级调节侧边栏宽度 · 双击恢复默认"
              onPointerDown={handleStartSidebarResize}
              onDoubleClick={handleResetSidebarWidth}
              className="fn-sidebar-handle group relative w-2.5 shrink-0 cursor-col-resize select-none touch-none flex items-center justify-center z-20"
            >
              {/* Full-height subtle guide line on hover/drag */}
              <div
                className="fn-sidebar-handle-guide w-[1.5px] h-[calc(100%-24px)] rounded-full"
                style={{ backgroundColor: tokens.accent }}
              />
              {/* Centered tactile pill knob */}
              <div className="fn-sidebar-handle-knob absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full" />
              {/* Live width readout badge (updated directly via ref, zero React re-renders) */}
              <div
                ref={sidebarWidthBadgeRef}
                className="fn-sidebar-width-badge pointer-events-none absolute left-3 top-1/2 px-2 py-0.5 rounded-md text-[0.65rem] font-ui tabular-nums whitespace-nowrap shadow-md"
                style={{
                  backgroundColor: tokens.popoverBg,
                  color: tokens.text,
                  border: `1px solid ${tokens.border}`
                }}
              >
                {effectiveSidebarWidthPx}px
              </div>
            </div>
          </>
        )}

        {/* Narrow/Floating mode slide-over navigation drawer */}
        {!showSidebar && floatDrawerOpen && (
          <>
            <div
              onClick={() => setFloatDrawerOpen(false)}
              className="fixed inset-0 z-30 bg-black/25 backdrop-blur-[2px]"
            />
            <div
              className="tf-drawer-in fixed left-1.5 bottom-1.5 z-40 rounded-[14px] overflow-hidden shadow-2xl"
              style={{
                background: tokens.shellBg,
                border: `1px solid ${tokens.border}`
              }}
            >
              <AppSidebar
                tokens={tokens}
                activePageTab={activePageTab}
                todayYMD={todayYMD}
                sortedProjects={sortedProjects}
                topicQueueLayouts={settings.topicQueueLayouts}
                categoryActivity={categoryActivity}
                sidebarTaskSortMode={settings.sidebarTaskSortMode || "manual"}
                recentTaskUsedAt={settings.recentTaskUsedAt}
                pinnedRanks={settings.sidebarPinnedTaskRanks}
                onPinChange={changeSidebarPin}
                onOrderHint={setStatusText}
                onReorderTopicTask={(tid, nextLayout) =>
                  updateSettings({

                    topicQueueLayouts: {
                      ...(settingsRef.current.topicQueueLayouts || {}),
                      [tid]: nextLayout
                    }
                  })
                }
                onReorderTopProject={(src, dst, pos) => {
                  reorderProjectTabs(src, dst, pos);
                }}
                navSize={settings.projectBarSize}
                sidebarWidth={settings.sidebarWidth}
                sidebarWidthPx={effectiveSidebarWidthPx}
                availableUpdateVersion={availableUpdate?.hasUpdate ? availableUpdate.latestVersion : null}
                onOpenUpdateModal={() => setShowUpdateModal(true)}
                onSelectTab={openTaskTab}
                onCreateTopic={() => createNewTopic("新建课题")}
                onCreateTask={(tid) => createNewProject("新建长任务", undefined, tid)}
                onOpenImportMd={() => mdImportInputRef.current?.click()}
                onOpenWeeklyReport={() => setShowExport(true)}
                onOpenAppearance={() => {
                  if (isTauriRuntime()) {
                    setPopover(null);
                    toggleAppearanceWindow();
                  } else {
                    setPopover((p) => (p === "appearance" ? null : "appearance"));
                  }
                }}
                onContextMenuProject={(e, proj) => {
                  e.preventDefault();
                  e.stopPropagation();
                  closeTopicDrawerImmediately();
                  setWeeklyRowContextMenu(null);
                  setProjectTabContextMenu({ x: e.clientX, y: e.clientY, projectId: proj.id });
                }}
                onCloseDrawer={() => setFloatDrawerOpen(false)}
              />
              {/* Right-edge resize handle for narrow slide-over drawer */}
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="无级调节抽屉侧栏宽度"
                title="左右拖动无级调节侧边栏宽度 · 双击恢复默认"
                onPointerDown={handleStartSidebarResize}
                onDoubleClick={handleResetSidebarWidth}
                className="fn-sidebar-handle group absolute top-0 right-0 bottom-0 w-2.5 cursor-col-resize select-none touch-none flex items-center justify-center"
              >
                <div className="fn-sidebar-handle-knob absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full" />
              </div>
            </div>
          </>
        )}

        {/* Floating Rounded Main Content Canvas (strictly concentric with outer window curvature) */}
        <div
          className={`fn-main-canvas relative flex-1 min-w-0 flex flex-col overflow-hidden ${
            isFloatingShell
              ? showSidebar
                ? "rounded-[14px]"
                : "rounded-[16px]"
              : showSidebar
                ? "rounded-[10px]"
                : "rounded-[8px]"
          }`}
          style={{
            backgroundColor: tokens.canvasBg,
            border: `1px solid ${tokens.border}`,
            boxShadow: tokens.canvasShadow,
            backdropFilter: tokens.canvasBlurCss,
            WebkitBackdropFilter: tokens.canvasBlurCss
          }}
        >
          {tokens.frostGrainOpacity > 0 && (
            <div
              className="frost-grain absolute inset-0 z-0"
              style={{ opacity: Number((tokens.frostGrainOpacity * 0.85).toFixed(3)) }}
            />
          )}
      {/* Page Mode Tab Strip (shown in topbar mode; wide sidebar collapse stays in focus mode) */}
      {showTopTabBar && (() => {
        const barSize = settings.projectBarSize || "sm";
        const barWidth = settings.projectBarTitleWidth || "med";
        const barLayout = settings.projectBarLayout || "scroll";
        const barStyle = settings.projectBarStyle || "pill";

        const stripTextCls =
          barSize === "lg"
            ? "text-[0.84375rem] py-2 gap-1.5"
            : barSize === "md"
              ? "text-[0.78125rem] py-1.5 gap-1.5"
              : "text-[0.6875rem] py-1.5 gap-1";
        const stripLayoutCls =
          barLayout === "wrap" ? "flex-wrap overflow-x-hidden" : "flex-nowrap overflow-x-auto";
        const tabPadCls =
          barSize === "lg"
            ? "px-3 py-1.5"
            : barSize === "md"
              ? "px-2.5 py-1"
              : "px-2 py-0.5";
        const corePadCls =
          barSize === "lg"
            ? "px-3 py-1.5"
            : barSize === "md"
              ? "px-2.5 py-1"
              : "px-2 py-1";
        const titleMaxWCls =
          barWidth === "full"
            ? "max-w-none"
            : barWidth === "short"
              ? "max-w-[105px] truncate"
              : "max-w-[175px] truncate";
        const pctCls =
          barSize === "lg" ? "text-[0.71875rem]" : barSize === "md" ? "text-[0.6875rem]" : "text-[0.625rem]";
        const iconSz = barSize === "lg" ? 13 : barSize === "md" ? 12 : 11;

        const getTabSurfaceStyle = (active: boolean): React.CSSProperties => {
          if (barStyle === "line") {
            return active
              ? {
                  borderBottom: `2px solid ${settings.headerColor}`,
                  borderRadius: "4px 4px 0 0",
                  backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.08 : 0.12)
                }
              : {
                  borderBottom: "2px solid transparent",
                  borderRadius: "4px 4px 0 0"
                };
          }
          if (barStyle === "bar") {
            return active
              ? {
                  backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.16 : 0.24),
                  border: `1px solid ${hexToRgba(settings.headerColor, 0.48)}`
                }
              : {
                  backgroundColor: bgIsLight ? "rgba(0,0,0,0.04)" : "rgba(255,255,255,0.045)",
                  border: `1px solid ${bgIsLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.08)"}`
                };
          }
          return active
            ? {
                backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.2 : 0.28),
                border: `1px solid ${hexToRgba(settings.headerColor, 0.45)}`
              }
            : { border: "1px solid transparent" };
        };

        const activeObj = activePageTab !== "weekly" && activePageTab !== "daily-notes" && activePageTab !== "timeline"
          ? projects[activePageTab]
          : undefined;
        const activeParentTopicId =
          activeObj && !isTopicProject(activeObj) && activeObj.topicId && isTopicProject(projects[activeObj.topicId])
            ? activeObj.topicId
            : null;

        const topLevelTabs = sortedProjects.filter((p) => {
          const belongsToValidTopic =
            !isTopicProject(p) && Boolean(p.topicId && isTopicProject(projects[p.topicId]));
          if (belongsToValidTopic) return false;
          return (
            showArchivedProjects ||
            !p.archived ||
            activePageTab === p.id ||
            activeParentTopicId === p.id
          );
        });

        const hoveredTopicObj =
          hoveredTopicDrawer && projects[hoveredTopicDrawer.topicId] && isTopicProject(projects[hoveredTopicDrawer.topicId])
            ? projects[hoveredTopicDrawer.topicId]
            : null;
        const hoveredTopicChildren = hoveredTopicObj
          ? sortedProjects.filter(
              (p) =>
                !isTopicProject(p) &&
                p.topicId === hoveredTopicObj.id &&
                (showArchivedProjects || !p.archived || activePageTab === p.id)
            )
          : [];

        return (
      <div className="relative z-20 shrink-0">
      <div
        ref={tabStripRef}
        onContextMenu={(e) => {
          e.preventDefault();
          closeTopicDrawerImmediately();
          setWeeklyRowContextMenu(null);
          setProjectTabContextMenu({
            x: e.clientX,
            y: e.clientY,
            projectId: null
          });
        }}
        title="右键长任务栏任意位置可快捷调整标签尺寸、标题宽度、多行折行与样式"
        className={`relative px-3 border-b border-current/10 flex items-center no-scrollbar font-ui select-none ${stripTextCls} ${stripLayoutCls}`}
        style={{
          backgroundColor: bgIsLight ? "rgba(0,0,0,0.02)" : "rgba(255,255,255,0.03)"
        }}
      >
        <button
          type="button"
          onMouseEnter={() => scheduleTopicDrawerClose()}
          onClick={() => {
            closeTopicDrawerImmediately();
            setActivePageTab("weekly");
          }}
          className={`${corePadCls} rounded-md cursor-pointer transition-colors shrink-0 tracking-wide ${
            activePageTab === "weekly" ? "font-semibold shadow-xs" : "opacity-68 hover:opacity-100"
          }`}
          style={getTabSurfaceStyle(activePageTab === "weekly")}
        >
          Time Flow
        </button>

        <button
          type="button"
          onMouseEnter={() => scheduleTopicDrawerClose()}
          onClick={() => {
            closeTopicDrawerImmediately();
            setActivePageTab("daily-notes");
          }}
          title="逐天笔记：自动从待办与长任务提炼今日脉络，支持切换历史日期查看当天待办摘要与 Markdown 随记"
          className={`inline-flex items-center gap-1 ${corePadCls} rounded-md cursor-pointer transition-colors shrink-0 ${
            activePageTab === "daily-notes" ? "font-semibold shadow-xs" : "opacity-68 hover:opacity-100"
          }`}
          style={getTabSurfaceStyle(activePageTab === "daily-notes")}
        >
          <JournalIcon size={iconSz} />
          <span>每日笔记</span>
        </button>

        <button
          type="button"
          onMouseEnter={() => scheduleTopicDrawerClose()}
          onClick={() => {
            closeTopicDrawerImmediately();
            setActivePageTab("timeline");
          }}
          title="时间线总览：默认展示当月表格总览，可切换近两周 / 近30天 / 全部记录"
          className={`inline-flex items-center gap-1 ${corePadCls} rounded-md cursor-pointer transition-colors shrink-0 ${
            activePageTab === "timeline" ? "font-semibold shadow-xs" : "opacity-68 hover:opacity-100"
          }`}
          style={getTabSurfaceStyle(activePageTab === "timeline")}
        >
          <TimelineGridIcon size={iconSz} />
          <span>时间线总览</span>
        </button>

        <span className="w-px h-3.5 bg-current opacity-15 mx-0.5 shrink-0" />

        {topLevelTabs.map((proj) => {
            const isTopic = isTopicProject(proj);
            const topicChildren = isTopic
              ? sortedProjects.filter(
                  (c) => !isTopicProject(c) && c.topicId === proj.id && (showArchivedProjects || !c.archived)
                )
              : [];
            const pStats = isTopic
              ? computeTopicAggregateStats(proj, topicChildren)
              : computeProjectStats(proj.lines);
            const stripeColor = isTopic
              ? resolveTopicColor(proj, settings.headerColor)
              : settings.headerColor;
            const active = activePageTab === proj.id || (isTopic && activeParentTopicId === proj.id);
            const isDrawerOpenHere = isTopic && hoveredTopicDrawer?.topicId === proj.id;
            const isDraggingThis = draggingProjectTabId === proj.id;
            const dropPos =
              projectTabDropIndicator?.targetId === proj.id
                ? projectTabDropIndicator.position
                : null;
            const customSurfaceStyle: React.CSSProperties = isTopic && (active || isDrawerOpenHere)
              ? barStyle === "line"
                ? {
                    borderBottom: `2px solid ${stripeColor}`,
                    borderRadius: "4px 4px 0 0",
                    backgroundColor: hexToRgba(stripeColor, bgIsLight ? 0.08 : 0.14)
                  }
                : {
                    backgroundColor: hexToRgba(stripeColor, bgIsLight ? 0.14 : 0.24),
                    border: `1px solid ${hexToRgba(stripeColor, 0.52)}`
                  }
              : getTabSurfaceStyle(active);

            return (
              <div
                key={proj.id}
                data-project-tab={proj.id}
                data-project-title={proj.title || "未命名"}
                onMouseEnter={(e) => {
                  if (isTopic) {
                    scheduleTopicDrawerOpen(proj.id, e.currentTarget);
                  } else {
                    scheduleTopicDrawerClose();
                  }
                }}
                onMouseLeave={() => {
                  if (isTopic) scheduleTopicDrawerClose();
                }}
                onPointerDown={(e) => {
                  if (isTopic) closeTopicDrawerImmediately();
                  startProjectTabPointerDrag(e, proj.id, proj.title || "未命名");
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  closeTopicDrawerImmediately();
                  setWeeklyRowContextMenu(null);
                  setProjectTabContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    projectId: proj.id
                  });
                }}
                title={
                  isTopic
                    ? `课题「${proj.title}」（收纳 ${topicChildren.length} 个长任务 · 汇总已完成 ${pStats.doneCount}/${pStats.totalTodos} · 悬停拉开长任务抽屉 · 点击进入课题总览 · 右键换细色条颜色/新建/归档）`
                    : `${proj.title}（已完成 ${pStats.doneCount}/${pStats.totalTodos} · 按住左右拖动可调序 · 右键可归入课题/归档/删除或调尺寸样式 · 拖出窗外或点 ↗ 可独立成置顶小窗）`
                }
                className={`group/ptab relative overflow-hidden inline-flex items-center gap-1 ${tabPadCls} rounded-md transition-all shrink-0 touch-none ${
                  isDraggingThis
                    ? "cursor-grabbing opacity-35 scale-[0.96]"
                    : "cursor-grab"
                } ${active || isDrawerOpenHere ? "font-semibold shadow-xs" : "opacity-75 hover:opacity-100"}`}
                style={customSurfaceStyle}
                onClick={() => {
                  if (suppressNextTabClickRef.current) return;
                  closeTopicDrawerImmediately();
                  openTaskTab(proj.id);
                }}
              >
                {dropPos && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0.5 bottom-0.5 w-[2.5px] rounded-full z-20"
                    style={{
                      backgroundColor: stripeColor,
                      boxShadow: `0 0 6px ${hexToRgba(stripeColor, 0.65)}`,
                      ...(dropPos === "before" ? { left: "0px" } : { right: "0px" })
                    }}
                  />
                )}
                {(barStyle === "bar" || isTopic) && pStats.totalTodos > 0 && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-0 right-0 bottom-0 h-[2px]"
                    style={{
                      backgroundColor: bgIsLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.1)"
                    }}
                  >
                    <span
                      className="block h-full transition-all"
                      style={{
                        width: `${Math.max(0, Math.min(100, pStats.percent))}%`,
                        backgroundColor: stripeColor
                      }}
                    />
                  </span>
                )}
                {isTopic && (
                  <span
                    aria-hidden="true"
                    className="w-[3px] h-3.5 rounded-full shrink-0"
                    style={{ backgroundColor: stripeColor }}
                  />
                )}
                <span className={titleMaxWCls}>{proj.title || (isTopic ? "未命名课题" : "未命名")}</span>
                {pStats.totalTodos > 0 && (
                  <span className={`${pctCls} opacity-70 tabular-nums`}>{pStats.percent}%</span>
                )}
                {isTopic && (
                  <span className="text-[0.625rem] opacity-60 leading-none">
                    {isDrawerOpenHere ? "▴" : "▾"}
                  </span>
                )}
                {!isTopic && isTauriRuntime() && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDetachProjectWindow(proj.id);
                    }}
                    title="弹出为独立置顶长任务窗口"
                    className="opacity-0 group-hover/ptab:opacity-75 hover:!opacity-100 px-0.5 text-[0.625rem] cursor-pointer"
                  >
                    ↗
                  </button>
                )}
              </div>
            );
          })}

        <button
          type="button"
          data-project-tab="__new__"
          onMouseEnter={() => scheduleTopicDrawerClose()}
          onClick={(e) => {
            e.stopPropagation();
            closeTopicDrawerImmediately();
            setNewCreateMenuOpen((v) => !v);
          }}
          title="点击选择新建「课题」（收纳多个长任务）或新建「长任务」（也可把周待办直接拖到此按钮独立成长任务）"
          className={`inline-flex items-center gap-0.5 ${tabPadCls} rounded-md border border-dashed border-current/25 opacity-75 hover:opacity-100 cursor-pointer shrink-0`}
        >
          <PlusIcon size={iconSz} />
          <span>新建 ▾</span>
        </button>

        <button
          type="button"
          onMouseEnter={() => scheduleTopicDrawerClose()}
          onClick={() => mdImportInputRef.current?.click()}
          title="导入本地 Markdown 文件（支持 Notion 导出的任务清单或 FlowNote 长任务 .md），自动生成长任务页"
          className={`inline-flex items-center gap-1 ${tabPadCls} rounded-md border border-dashed border-current/25 opacity-70 hover:opacity-100 cursor-pointer shrink-0`}
        >
          <ImportFileIcon size={iconSz} />
          <span>导入MD</span>
        </button>
        <input
          ref={mdImportInputRef}
          type="file"
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleImportMdFile(f);
            e.target.value = "";
          }}
        />

        {Object.values(projects).some((p) => p.archived) && (
          <button
            type="button"
            onClick={() => setShowArchivedProjects((v) => !v)}
            className="px-1.5 py-0.5 rounded text-[0.625rem] opacity-50 hover:opacity-90 cursor-pointer shrink-0 ml-auto"
          >
            {showArchivedProjects ? "隐藏已结项" : "已结项"}
          </button>
        )}
      </div>

      {/* New Topic / New Long-Term Task Picker Popover */}
      {newCreateMenuOpen && (
        <>
          <div className="fixed inset-0 z-[65]" onClick={() => setNewCreateMenuOpen(false)} />
          <div
            className="absolute right-3 top-full mt-1 z-[75] w-[14rem] max-w-[calc(100vw-16px)] rounded-xl border shadow-2xl backdrop-blur-md p-1.5 font-ui text-[0.75rem] select-none"
            style={{
              backgroundColor: bgIsLight ? "rgba(252,251,247,0.98)" : "rgba(24,27,31,0.98)",
              color: bgIsLight ? "#1f2328" : "#f0f2f5",
              borderColor: bgIsLight ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.14)"
            }}
          >
            <button
              type="button"
              onClick={() => {
                setNewCreateMenuOpen(false);
                createNewTopic("新建课题");
              }}
              className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-current/10 cursor-pointer transition-colors space-y-0.5"
            >
              <div className="font-semibold flex items-center gap-1.5">
                <span
                  className="w-[3px] h-3.5 rounded-full inline-block"
                  style={{ backgroundColor: settings.headerColor }}
                />
                <span>新建课题</span>
              </div>
              <div className="text-[0.65625rem] opacity-55 pl-2.5">
                收纳多个长任务 · 悬停树状抽屉 + 分栏进度总览
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                setNewCreateMenuOpen(false);
                createNewProject("新建长任务");
              }}
              className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-current/10 cursor-pointer transition-colors space-y-0.5"
            >
              <div className="font-semibold">📄 新建长任务</div>
              <div className="text-[0.65625rem] opacity-55 pl-4">
                独立长任务页（10 级待办大纲 + 笔记，可随时归入课题）
              </div>
            </button>
          </div>
        </>
      )}

      {/* Hover Tree Drawer anchored cleanly beneath hovered 课题 tab */}
      {hoveredTopicObj && hoveredTopicDrawer && (
        <TopicHoverDrawer
          topic={hoveredTopicObj}
          childTasks={hoveredTopicChildren}
          categoryActivity={categoryActivity}
          activePageTab={activePageTab}
          anchorLeftPx={hoveredTopicDrawer.leftPx}
          settings={settings}
          bgIsLight={bgIsLight}
          onMouseEnter={cancelTopicDrawerClose}
          onMouseLeave={scheduleTopicDrawerClose}
          onSelectTopicOverview={(tid) => {
            closeTopicDrawerImmediately();
            setActivePageTab(tid);
          }}
          onSelectTask={(taskId, lineId) => {
            closeTopicDrawerImmediately();
            openTaskTab(taskId);
            if (lineId) {
              setProjectJumpSignal((prev) => ({
                projectId: taskId,
                lineId,
                seq: (prev?.seq ?? 0) + 1
              }));
            }
          }}
          onCreateTaskInTopic={(tid) => {
            closeTopicDrawerImmediately();
            createNewProject("新建长任务", undefined, tid);
          }}
          onTaskContextMenu={(e, taskId) => {
            closeTopicDrawerImmediately();
            setWeeklyRowContextMenu(null);
            setProjectTabContextMenu({
              x: e.clientX,
              y: e.clientY,
              projectId: taskId
            });
          }}
        />
      )}
      </div>
        );
      })()}

      {/* Minimal Top Upcoming Meetings Strip (Next 3 Days Timed Uncompleted Items) */}
      {activePageTab === "weekly" && settings.showUpcomingBar && upcomingEvents.length > 0 && (
        <div
          className="relative z-10 px-3.5 py-1.5 border-b border-current/10 shrink-0 font-ui select-none"
          style={{
            backgroundColor: bgIsLight ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.035)"
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setUpcomingCollapsed((c) => !c)}
              className="flex items-center gap-1.5 text-[0.6875rem] opacity-70 hover:opacity-100 cursor-pointer"
            >
              <svg
                width="11"
                height="11"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              <span className="font-medium">近期日程 ({upcomingEvents.length})</span>
              <span className="opacity-65">{upcomingCollapsed ? "▸" : "▾"}</span>
            </button>
            {settings.reminderLeadMinutes > 0 && (
              <span className="text-[0.625rem] opacity-50 tabular-nums">
                会前 {settings.reminderLeadMinutes} 分钟提醒
              </span>
            )}
          </div>

          {!upcomingCollapsed && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {upcomingEvents.slice(0, 4).map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => jumpToDate(ev.sourceDate)}
                  title={`点击定位到 ${ev.sourceDate} 原记录`}
                  className="inline-flex items-center gap-1.5 max-w-full px-2 py-0.5 rounded-md text-[0.6875rem] border border-current/12 hover:border-current/30 transition-colors cursor-pointer"
                  style={{
                    backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.12 : 0.16)
                  }}
                >
                  <span className="font-semibold tabular-nums shrink-0">
                    {ev.relativeDayLabel} {ev.timeHHMM}
                  </span>
                  <span className="truncate opacity-85">{ev.summary}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. Main Editing Stream: Daily Notes | Timeline Overview | Long-Term Task | Weekly Time Flow */}
      <main
        ref={mainScrollRef}
        inert={carryBusyUi||undefined} aria-busy={carryBusyUi||undefined}
        data-reading-region={activePageTab==="weekly" || projects[activePageTab] ? "outline" : undefined}
        onPointerDown={handleWeeklyMainPointerDown}
        onClick={() => setPopover(null)}
        className={`relative z-10 flex-1 overflow-y-auto fine-scroll space-y-3 ${
          isCompactViewport ? "px-2.5 py-2.5" : "px-4 py-3.5"
        } ${showFormatCapsule ? "pb-16" : "pb-6"}`}
        style={{
          fontFamily: effectiveFontFamily,
          fontSize: `${effectiveNoteFontSize}px`,
          lineHeight: settings.lineHeight
        }}
      >
        {activePageTab === "daily-notes" ? (
          <DailyNotesView
            selectedYmd={selectedDailyNoteYmd}
            searchJump={searchJump?.hit.kind==="daily-note" && searchJump.hit.ownerId===selectedDailyNoteYmd && searchJump.hit.anchor ? {anchor:searchJump.hit.anchor,seq:searchJump.seq,onMiss:onSearchMiss} : null}
            todayYMD={todayYMD}
            notes={notes}
            dailyNotes={dailyNotes}
            projects={sortedProjects}
            footprints={footprints}
            settings={settings}
            flowNoteDir={flowNoteDir}
            bgIsLight={bgIsLight}
            onSelectDate={(ymd) => setSelectedDailyNoteYmd(ymd)}
            onUpdateDailyNote={mutateDailyNote}
            onJumpToTimeFlowDate={(ymd) => {
              setActivePageTab("weekly");
              jumpToDate(ymd);
            }}
            onOpenProjectTab={(pid) => handleJumpToProjectFromDaily(pid)}
            onOpenSettings={() => {
              if (isTauriRuntime()) {
                openAppearanceWindow("ai");
              } else {
                setPopover("appearance");
              }
            }}
            onQuickSwitchAiProfile={handleQuickSwitchAiProfile}
            onToggleNotesFirstLineIndent={() =>
              updateSettings({ notesFirstLineIndent: !settings.notesFirstLineIndent })
            }
            onSplitRatioChange={(ratio) => updateSettings({ notesSplitRatio: ratio })}
            onSaveSnippet={(text) => {
              openSnippets(text);
            }}
          />
        ) : activePageTab === "timeline" ? (
          <React.Suspense
            fallback={
              <div className="py-10 text-center text-xs opacity-60 font-ui">正在加载时间线总览…</div>
            }
          >
            <TimelineOverviewView
              todayYMD={todayYMD}
              notes={notes}
              dailyNotes={dailyNotes}
              projects={sortedProjects}
              footprints={footprints}
              customLabels={settings.timelineCustomLabels || {}}
              onUpdateCustomLabel={handleUpdateTimelineCustomLabel}
              doneStampStyle={settings.doneStampStyle}
              doneStampColor={settings.doneStampColor}
              accentColor={settings.headerColor}
              bgIsLight={bgIsLight}
              onOpenDailyNote={(ymd) => {
                setSelectedDailyNoteYmd(ymd);
                setActivePageTab("daily-notes");
              }}
              onJumpToTimeFlowDate={(ymd) => {
                setActivePageTab("weekly");
                jumpToDate(ymd);
              }}
            />
          </React.Suspense>
        ) : activePageTab !== "weekly" && projects[activePageTab] ? (
          <ProjectView
            project={projects[activePageTab]}
            searchJump={searchJump?.hit.kind.startsWith("project-") && searchJump.hit.ownerId===activePageTab ? searchJump : null}
            onSearchMiss={onSearchMiss}
            searchDrawerOpen={showSearch}
            categoryActivity={categoryActivity}
            settings={settings}
            bgIsLight={bgIsLight}
            headerIsLight={headerIsLight}
            uiScale={effectiveUiScale}
            flowNoteDir={flowNoteDir}
            allProjects={sortedProjects}
            weekDates={currentWeekDates}
            todayYMD={todayYMD}
            keepOriginal={keepOriginalOnTransfer}
            taskRunsByLine={taskRunLedger.byLine}
            onRecordTaskRun={(lineId, patch) =>
              handleRecordTaskRun(activePageTab, lineId, patch)
            }
            onUpdateTaskRun={(lineId, attemptId, patch) =>
              handleUpdateTaskRun(activePageTab, lineId, attemptId, patch)
            }
            onDeleteTaskRun={(lineId, attemptId) =>
              handleDeleteTaskRun(activePageTab, lineId, attemptId)
            }
            onToggleKeepOriginal={setKeepOriginalOnTransfer}
            onTransferToDate={(selLines, targetYmd, keepOrig) =>
              handleProjectTransferToDate(activePageTab, projects[activePageTab].title, selLines, targetYmd, keepOrig)
            }
            onTransferToProject={(selLines, targetPid, keepOrig) =>
              handleProjectTransferToProject(activePageTab, projects[activePageTab].title, selLines, targetPid, keepOrig)
            }
            onUpdateProject={(updater) => mutateProject(activePageTab, updater)}
            onDeleteProject={handleDeleteProject}
            onOpenProject={openTaskTab}
            onBoardLine={(projectId,lineId)=>{
              setSearchJump(null);openTaskTab(projectId);
              setProjectJumpSignal(prev=>({projectId,lineId,seq:(prev?.seq??0)+1}));
            }}
            onCreateTaskInTopic={(tid, qid) => {
              const newId = createNewProject("新建长任务", undefined, tid);
              const layouts = settingsRef.current.topicQueueLayouts || {};
              const lay = layouts[tid];
              if (qid) {
                // New topics have no saved layout yet. Explicit category creation must still pin the new task.
                const siblings = sortedProjects.filter(p => p.topicId === tid && !p.archived && !isTopicProject(p));
                const next = pinNewCategoryTask(siblings, lay, resolveTopicColor(projects[tid], settings.headerColor), newId, qid, categoryActivity);
                if (next) updateSettings({ topicQueueLayouts: { ...layouts, [tid]: next } });
              }
            }}
            onUpdateTopicQueueLayout={(tid, nextLayout) =>
              updateSettings({
                topicQueueLayouts: { ...(settingsRef.current.topicQueueLayouts || {}), [tid]: nextLayout }
              })
            }
            onAssignTaskToTopic={handleAssignTaskToTopic}
            onSetTopicColor={handleSetTopicColor}
            onDetachWindow={handleDetachProjectWindow}
            onFocusLine={(lid) => {
              setActiveDay(`proj:${activePageTab}`);
              setActiveLineId(lid);
            }}
            onToggleNotesFirstLineIndent={() =>
              updateSettings({ notesFirstLineIndent: !settings.notesFirstLineIndent })
            }
            onSplitRatioChange={(ratio) => updateSettings({ notesSplitRatio: ratio })}
            onUpdateCollapsedParents={(pid, serializedMap) => {
              const nextAll = { ...(settingsRef.current.collapsedProjectParents || {}) };
              if (Object.keys(serializedMap).length === 0) {
                delete nextAll[pid];
              } else {
                nextAll[pid] = serializedMap;
              }
              updateSettings({ collapsedProjectParents: nextAll });
            }}
            onSaveSnippet={(text) => {
              openSnippets(text);
            }}
            jumpTargetSignal={
              projectJumpSignal?.projectId === activePageTab ? projectJumpSignal : null
            }
          />
        ) : (
          <>
        {(() => {
          const prevWeekOff = weekOffset - pastWeeksCount - 1;
          const prevWeekDates = getWeekRange(todayYMD, settings.weekMode, prevWeekOff);
          const nextWeekOff = weekOffset + futureWeeksCount + 1;
          const nextWeekDates = getWeekRange(todayYMD, settings.weekMode, nextWeekOff);
          const scrollToTodayNow = () => {
            jumpToLiveToday({ flash: true });
          };
          const prevWeekFirstDay = getWeekRange(todayYMD, settings.weekMode, -1)[0];
          const nextWeekFirstDay = getWeekRange(todayYMD, settings.weekMode, 1)[0];

          return (
            <div className="space-y-3">
              {/* Sticky Quick-Navigation Bar (flush theme-matched header — zero peeking text above) */}
              <div
                data-tf-sticky-bar
                className="sticky -top-3.5 z-20 -mx-4 -mt-3.5 px-4 py-2 border-b backdrop-blur-md flex flex-wrap items-center justify-between gap-2 font-ui select-none"
                style={{
                  backgroundColor: tokens.canvasBg,
                  borderColor: tokens.border
                }}
              >
                <div className="relative flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setTfDateJumpOpen(false);
                      scrollToTodayNow();
                    }}
                    title="一键平滑定位并高亮今天"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[0.6875rem] font-semibold border cursor-pointer transition-colors"
                    style={{
                      backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.14 : 0.22),
                      borderColor: hexToRgba(settings.headerColor, bgIsLight ? 0.36 : 0.45),
                      color: resolveTreeThreadColor(settings.headerColor, bgIsLight)
                    }}
                  >
                    <span>◎</span>
                    <span>定位今日</span>
                    <span className="opacity-75 font-normal tabular-nums">{shortMD(todayYMD)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTfJumpDateValue(activeDay && /^\d{4}-\d{2}-\d{2}$/.test(activeDay) ? activeDay : todayYMD);
                      setTfDateJumpOpen((v) => !v);
                    }}
                    title="选择任意日期或前后周快速定位"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[0.6875rem] font-medium border border-current/15 hover:bg-current/8 cursor-pointer transition-colors"
                  >
                    <span>📅</span>
                    <span>跳转日期</span>
                    <span className="opacity-55 text-[0.625rem]">▾</span>
                  </button>

                  {tfDateJumpOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setTfDateJumpOpen(false)}
                      />
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute left-0 top-full mt-1.5 z-30 w-60 rounded-xl border p-2.5 space-y-2 shadow-xl"
                        style={{
                          backgroundColor: tokens.cardBg,
                          borderColor: tokens.border
                        }}
                      >
                        <div className="flex items-center justify-between text-[0.6875rem] font-semibold">
                          <span>快速跳转日期</span>
                          <button
                            type="button"
                            onClick={() => setTfDateJumpOpen(false)}
                            className="opacity-55 hover:opacity-100 cursor-pointer px-1"
                          >
                            ✕
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="date"
                            value={tfJumpDateValue}
                            onChange={(e) => setTfJumpDateValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && /^\d{4}-\d{2}-\d{2}$/.test(tfJumpDateValue)) {
                                setTfDateJumpOpen(false);
                                jumpToDate(tfJumpDateValue);
                              }
                            }}
                            className="flex-1 min-w-0 text-[0.6875rem] px-2 py-1 rounded-lg border border-current/20 bg-transparent outline-none tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (/^\d{4}-\d{2}-\d{2}$/.test(tfJumpDateValue)) {
                                setTfDateJumpOpen(false);
                                jumpToDate(tfJumpDateValue);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg text-[0.6875rem] font-semibold cursor-pointer shrink-0"
                            style={{
                              backgroundColor: settings.headerColor,
                              color: headerIsLight ? "#1b241c" : "#ffffff"
                            }}
                          >
                            前往
                          </button>
                        </div>
                        <div className="grid grid-cols-3 gap-1 pt-1 border-t border-current/10 text-[0.65625rem]">
                          <button
                            type="button"
                            onClick={() => {
                              setTfDateJumpOpen(false);
                              jumpToDate(prevWeekFirstDay);
                            }}
                            className="py-1 rounded-md border border-current/15 hover:bg-current/10 cursor-pointer"
                          >
                            上周
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTfDateJumpOpen(false);
                              scrollToTodayNow();
                            }}
                            className="py-1 rounded-md border font-semibold cursor-pointer"
                            style={{
                              borderColor: hexToRgba(settings.headerColor, 0.45),
                              backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.12 : 0.2)
                            }}
                          >
                            今天
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTfDateJumpOpen(false);
                              jumpToDate(nextWeekFirstDay);
                            }}
                            className="py-1 rounded-md border border-current/15 hover:bg-current/10 cursor-pointer"
                          >
                            下周
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <div className="hidden sm:flex items-center gap-2 text-[0.65625rem] opacity-60">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: bgIsLight ? "#78889e" : "#8ba0bc" }} />
                    往周
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: settings.headerColor }} />
                    本周
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: bgIsLight ? "#c98a2e" : "#e8ad4f" }} />
                    后续周
                  </span>
                </div>
              </div>

              <div className="fn-reading-measure space-y-3">
              {/* Welcome Card (shown ONLY for brand-new empty workspaces) */}
              {loaded &&
                !welcomeDismissed &&
                Object.keys(projects).length === 0 &&
                !Object.values(notes).some((arr) => dayHasContent(arr)) && (
                  <div
                    className="rounded-2xl p-4 space-y-2.5 font-ui text-xs"
                    style={{
                      backgroundColor: tokens.cardBg,
                      border: `1px solid ${tokens.border}`,
                      boxShadow: tokens.canvasShadow
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[0.84375rem]">欢迎使用 FlowNote</div>
                        <div className="text-[0.71875rem] mt-0.5 leading-relaxed" style={{ color: tokens.muted }}>
                          按时间流记录每日事项，用「课题泳道看板」管理长期任务与行级随记；自动沉淀当日足迹、支持课题笔记汇总与 AI 梳理，并提供流光磨砂主题与小窗/全屏双端字号自适应。
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={handleLoadDemoWorkspace}
                        className="px-3 py-1.5 rounded-lg text-[0.71875rem] font-semibold text-white cursor-pointer"
                        style={{ backgroundColor: tokens.accent }}
                      >
                        加载 30 秒示范工作区
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setWelcomeDismissed(true);
                          try {
                            localStorage.setItem("timeflow:welcome-dismissed", "1");
                          } catch {
                            // ignore
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg text-[0.71875rem] cursor-pointer"
                        style={{
                          border: `1px solid ${tokens.border}`,
                          color: tokens.muted
                        }}
                      >
                        直接空白开始
                      </button>
                    </div>
                  </div>
                )}

              {/* Subtle Demo Cleanup Banner */}
              {hasDemoWorkspace(projects) && (
                <div
                  className="rounded-xl px-3 py-1.5 flex items-center justify-between gap-2 font-ui text-[0.6875rem]"
                  style={{
                    backgroundColor: tokens.accentSoft,
                    border: `1px solid ${tokens.border}`,
                    color: tokens.accent
                  }}
                >
                  <span>当前工作区包含示范数据，可点击顶栏「示例课题」体验活跃度分类泳道、行级随记与课题汇总</span>
                  <button
                    type="button"
                    onClick={handleClearDemoWorkspace}
                    className="px-2 py-0.5 rounded-md font-semibold cursor-pointer shrink-0 hover:opacity-85"
                    style={{ border: `1px solid ${tokens.accent}` }}
                  >
                    一键清理示例
                  </button>
                </div>
              )}

              {/* Top Infinite Extension: Load Earlier Week */}
              <div className="flex justify-center pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setPastWeeksCount((c) => c + 1);
                    window.requestAnimationFrame(() => {
                      document
                        .getElementById(`week-block-${prevWeekOff}`)
                        ?.scrollIntoView({ behavior: "smooth", block: "start" });
                    });
                  }}
                  title="向上延展更早一周，可无限展开查看与补录"
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[0.6875rem] font-ui border border-dashed transition-all cursor-pointer opacity-65 hover:opacity-100"
                  style={{
                    borderColor: bgIsLight ? "rgba(120,136,158,0.42)" : "rgba(139,160,188,0.38)",
                    backgroundColor: bgIsLight ? "rgba(120,136,158,0.06)" : "rgba(139,160,188,0.09)"
                  }}
                >
                  <span>↑</span>
                  <span>展开更早一周</span>
                  <span className="opacity-70 tabular-nums">
                    （{shortMD(prevWeekDates[0])} – {shortMD(prevWeekDates[6])}）
                  </span>
                </button>
              </div>

              {/* Continuous Multi-Week Blocks (Past / Current / Future with Fine Left Color Stripes) */}
              {visibleWeekBlocks.map((blk) => {
                const isWeekCollapsed = Boolean(collapsedWeekBlocks[blk.offset]);
                const weekTheme =
                  blk.kind === "current"
                    ? {
                        stripe: settings.headerColor,
                        bg: hexToRgba(settings.headerColor, bgIsLight ? 0.06 : 0.095),
                        border: hexToRgba(settings.headerColor, bgIsLight ? 0.28 : 0.36),
                        badgeBg: hexToRgba(settings.headerColor, bgIsLight ? 0.18 : 0.26),
                        badgeColor: resolveTreeThreadColor(settings.headerColor, bgIsLight),
                        hint: "当前工作周"
                      }
                    : blk.kind === "past"
                      ? {
                          stripe: bgIsLight ? "#78889e" : "#8ba0bc",
                          bg: bgIsLight ? "rgba(120,136,158,0.055)" : "rgba(139,160,188,0.08)",
                          border: bgIsLight ? "rgba(120,136,158,0.18)" : "rgba(139,160,188,0.20)",
                          badgeBg: bgIsLight ? "rgba(120,136,158,0.16)" : "rgba(139,160,188,0.22)",
                          badgeColor: bgIsLight ? "#55647a" : "#b8c7dc",
                          hint: "往周 · 可回顾补录"
                        }
                      : {
                          stripe: bgIsLight ? "#c98a2e" : "#e8ad4f",
                          bg: bgIsLight ? "rgba(201,138,46,0.055)" : "rgba(232,173,79,0.08)",
                          border: bgIsLight ? "rgba(201,138,46,0.22)" : "rgba(232,173,79,0.24)",
                          badgeBg: bgIsLight ? "rgba(201,138,46,0.16)" : "rgba(232,173,79,0.22)",
                          badgeColor: bgIsLight ? "#9c6716" : "#f3c575",
                          hint: "后续周 · 可提前排期"
                        };

                let weekOpenPastTodos = 0;
                let weekActiveDays = 0;
                for (const d of blk.dates) {
                  const dLines = notes[d] || [];
                  const dHasFp = buildDayProjectFootprintGroups(d, sortedProjects, footprints[d]).length > 0;
                  if (dayHasContent(dLines) || dHasFp) weekActiveDays++;
                  if (blk.kind === "past" && d < todayYMD) {
                    for (const l of dLines) {
                      if (l.type === "todo" && !l.done && stripHtml(l.html) !== "") {
                        weekOpenPastTodos++;
                      }
                    }
                  }
                }

                return (
                  <div
                    key={blk.offset}
                    id={`week-block-${blk.offset}`}
                    className="relative pl-2.5 transition-colors"
                  >
                    {/* Fine Left Color Stripe (2.5px rounded) */}
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1 bottom-1 w-[2.5px] rounded-full"
                      style={{ backgroundColor: weekTheme.stripe }}
                    />

                    {/* Week Header Bar */}
                    <div
                      className={`pr-1 py-1.5 flex items-center justify-between gap-2 select-none font-ui ${
                        isWeekCollapsed ? "" : "border-b"
                      }`}
                      style={{ borderColor: isWeekCollapsed ? undefined : tokens.border }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedWeekBlocks((prev) => ({
                            ...prev,
                            [blk.offset]: !prev[blk.offset]
                          }))
                        }
                        title={isWeekCollapsed ? "展开这一周" : "折叠收起这一周"}
                        className="flex items-center gap-1.5 min-w-0 cursor-pointer group/wk text-left"
                      >
                        <span className="w-4 h-4 -ml-1 rounded inline-flex items-center justify-center text-[0.6875rem] opacity-55 group-hover/wk:opacity-100 group-hover/wk:bg-current/10 shrink-0">
                          {isWeekCollapsed ? "▸" : "▾"}
                        </span>
                        <span
                          className="text-[0.65625rem] font-semibold px-1.5 py-0.5 rounded-md leading-none shrink-0"
                          style={{
                            backgroundColor: weekTheme.badgeBg,
                            color: weekTheme.badgeColor
                          }}
                        >
                          {blk.kind === "current" ? `● ${blk.label}` : blk.label}
                        </span>
                        <span className="text-[0.6875rem] font-medium tabular-nums opacity-72 truncate">
                          {blk.rangeLabel}
                        </span>
                        {isWeekCollapsed && weekActiveDays > 0 && (
                          <span className="text-[0.625rem] opacity-52 tabular-nums shrink-0">
                            · {weekActiveDays} 天有记录
                          </span>
                        )}
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {blk.kind === "past" && weekOpenPastTodos > 0 && (
                          <button
                            type="button"
                            onClick={() => carryOverDaysToToday(blk.dates)}
                            title="将这一周未完成的日常待办一键搬运至今天"
                            className="text-[0.625rem] px-1.5 py-0.5 rounded-md border border-current/18 hover:bg-current/10 cursor-pointer opacity-80 hover:opacity-100 transition-opacity tabular-nums"
                          >
                            {weekOpenPastTodos} 未完 · 搬至今日
                          </button>
                        )}
                        <span className="hidden sm:inline text-[0.625rem] opacity-48">
                          {weekTheme.hint}
                        </span>
                        {blk.kind !== "current" && (
                          <button
                            type="button"
                            onClick={scrollToTodayNow}
                            title="平滑滚动定位回本周今日"
                            className="text-[0.625rem] px-1.5 py-0.5 rounded-md border border-current/12 opacity-55 hover:opacity-100 hover:bg-current/8 cursor-pointer transition-opacity"
                          >
                            回本周
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Days inside this week */}
                    {!isWeekCollapsed && (
                      <div className="pl-3.5 pr-3 pt-2 pb-1 space-y-2.5">
                        {blk.dates.map((ymd) => {
                          const wd = WEEKDAYS_SHORT[parseYMD(ymd).getDay()];
                          const isToday = ymd === todayYMD;
                          const lines = notes[ymd] || [];
                          const dayFpGroups = buildDayProjectFootprintGroups(ymd, sortedProjects, footprints[ymd]);
                          const hasFpGroups = dayFpGroups.length > 0;
                          const hasShortContent = dayHasContent(lines);
                          const hasContent = hasShortContent || hasFpGroups;
                          const isDayCollapsed = Boolean(settings.collapsedDays?.[ymd]);
                          const showEditor =
                            !isDayCollapsed && (hasContent || isToday || ymd === activeDay || !settings.compactEmpty);
                          const isFlashed = flashedDay === ymd;
                          const nonEmptyCount = lines.filter(
                            (l) => l.type === "image" || stripHtml(l.html) !== ""
                          ).length;
                          const todoCount = lines.filter(
                            (l) => l.type === "todo" && stripHtml(l.html) !== ""
                          ).length;
                          const doneTodoCount = lines.filter(
                            (l) => l.type === "todo" && l.done && stripHtml(l.html) !== ""
                          ).length;

                          let fpDoneCount = 0;
                          let fpDoingCount = 0;
                          let fpAddedCount = 0;
                          for (const fg of dayFpGroups) {
                            fpDoneCount += fg.doneCountToday;
                            fpDoingCount += fg.doingCountToday;
                            fpAddedCount += fg.addedCountToday;
                          }
                          const fpPillParts: string[] = [`${dayFpGroups.length} 课题`];
                          if (fpDoneCount > 0) fpPillParts.push(`完成 ${fpDoneCount}`);
                          if (fpDoingCount > 0) fpPillParts.push(`推进中 ${fpDoingCount}`);
                          if (fpDoneCount === 0 && fpDoingCount === 0 && fpAddedCount > 0) {
                            fpPillParts.push(`新增 ${fpAddedCount}`);
                          }

                          return (
                            <section
                              key={ymd}
                              id={`day-block-${ymd}`}
                              data-day-section={ymd}
                              className={`scroll-mt-12 pb-2.5 border-b border-current/8 last:border-b-0 last:pb-1.5 ${isFlashed ? "codex-flash" : ""}`}
                            >
                              <div
                                onClick={() => {
                                  if (isDayCollapsed) toggleDayCollapse(ymd);
                                  else activateDay(ymd);
                                }}
                                className="flex items-center justify-between cursor-pointer group py-0.5"
                              >
                                <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                  {hasContent && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleDayCollapse(ymd);
                                      }}
                                      title={isDayCollapsed ? "展开当天全部内容" : "折叠收起当天内容"}
                                      className="w-4 h-4 -ml-1 rounded inline-flex items-center justify-center text-[0.6875rem] opacity-45 hover:opacity-100 hover:bg-current/10 cursor-pointer shrink-0 select-none"
                                    >
                                      {isDayCollapsed ? "▸" : "▾"}
                                    </button>
                                  )}
                                  <span
                                    className={`tabular-nums tracking-tight leading-none ${
                                      isToday
                                        ? "text-[1.24em] font-bold"
                                        : hasContent
                                          ? "text-[1.14em] font-bold opacity-92"
                                          : "text-[1.06em] font-semibold opacity-52 group-hover:opacity-85"
                                    }`}
                                    style={
                                      isToday
                                        ? { color: resolveTreeThreadColor(settings.headerColor, bgIsLight) }
                                        : undefined
                                    }
                                  >
                                    {ymd.replace(/-/g, ".")}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded-md leading-none font-ui ${
                                      isToday
                                        ? "text-[0.78em] font-bold"
                                        : hasContent
                                          ? "text-[0.75em] font-semibold opacity-80"
                                          : "text-[0.72em] font-medium opacity-50"
                                    }`}
                                    style={{
                                      backgroundColor: isToday
                                        ? hexToRgba(settings.headerColor, bgIsLight ? 0.14 : 0.22)
                                        : bgIsLight
                                          ? "rgba(0,0,0,0.055)"
                                          : "rgba(255,255,255,0.08)"
                                    }}
                                  >
                                    {wd}
                                  </span>
                                  {isToday && (
                                    <span
                                      className="text-[0.65625rem] px-1.5 py-0.5 rounded-full font-semibold leading-none font-ui"
                                      style={{
                                        backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.2 : 0.28),
                                        color: bgIsLight ? "#1c4f21" : "#8ef096"
                                      }}
                                    >
                                      今天
                                    </span>
                                  )}
                                  {isDayCollapsed && hasFpGroups && (
                                    <span
                                      className="text-[0.65625rem] px-1.5 py-0.5 rounded-full font-medium font-ui tabular-nums"
                                      style={{
                                        backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.13 : 0.2),
                                        color: resolveTreeThreadColor(settings.headerColor, bgIsLight),
                                        border: `1px solid ${hexToRgba(settings.headerColor, bgIsLight ? 0.24 : 0.3)}`
                                      }}
                                    >
                                      ◈ 长任务 {fpPillParts.join(" · ")}
                                    </span>
                                  )}
                                  {isDayCollapsed && hasShortContent && (
                                    <span className="text-[0.65625rem] px-1.5 py-0.5 rounded-full border border-current/15 opacity-65 font-ui tabular-nums">
                                      日常 {todoCount > 0 ? `${doneTodoCount}/${todoCount} 已完成` : `${nonEmptyCount} 条`}
                                    </span>
                                  )}
                                </div>
                                {!showEditor && !isDayCollapsed && (
                                  <span className="text-[0.6875rem] opacity-0 group-hover:opacity-55 transition-opacity font-ui shrink-0">
                                    ＋ 记录
                                  </span>
                                )}
                                {isDayCollapsed && (
                                  <span className="text-[0.65625rem] opacity-45 group-hover:opacity-85 transition-opacity font-ui shrink-0">
                                    点击展开
                                  </span>
                                )}
                              </div>

                              {showEditor && (
                                <>
                                  {/* Module 1 (Top): Auto-Aggregated Long-Term Task Progress Grouped by Project */}
                                  {hasFpGroups && (
                                    <div className="mt-1.5">
                                      <DailyProjectFootprintCard
                                        ymd={ymd}
                                        isToday={isToday}
                                        groups={dayFpGroups}
                                        allProjects={projects}
                                        settings={settings}
                                        bgIsLight={bgIsLight}
                                        headerIsLight={headerIsLight}
                                        cardCollapsed={Boolean(settings.collapsedFootprintDays?.[ymd])}
                                        expandedProjectMap={settings.expandedFootprintProjects || {}}
                                        onToggleCardCollapse={() => toggleFootprintCardCollapse(ymd)}
                                        onToggleProjectGroupCollapse={(pid) => toggleFootprintProjectCollapse(ymd, pid)}
                                        onSetProjectGroupsCollapsed={(pids, collapsed) =>
                                          setFootprintProjectsCollapsedBatch(ymd, pids, collapsed)
                                        }
                                        onCycleProjectLine={handleCycleProjectLineFromDaily}
                                        onJumpToProject={handleJumpToProjectFromDaily}
                                      />
                                    </div>
                                  )}

                                  {/* Module 2 (Bottom): Manual Short Tasks (Meetings / Party & Admin / Quick Memos) */}
                                  <div
                                    data-outline-list={ymd}
                                    onMouseLeave={() => {
                                      setHoveredWeeklyRow((cur) => (cur?.ymd === ymd ? null : cur));
                                      setHoveredWeeklySpine((cur) => (cur?.ymd === ymd ? null : cur));
                                    }}
                                    className={
                                      hasFpGroups ? "mt-2 pt-1.5 border-t border-dashed border-current/10" : "mt-1.5"
                                    }
                                  >
                                    {hasFpGroups && (
                                      <div className="flex items-center justify-between gap-2 mb-1 px-0.5 select-none font-ui">
                                        <span className="inline-flex items-center gap-1 text-[0.65625rem] font-medium opacity-55 tracking-wide">
                                          <span>✎</span>
                                          <span>日常短事务（会议 · 党务教务 · 临时备忘）</span>
                                        </span>
                                        {hasShortContent && (
                                          <span className="text-[0.625rem] opacity-45 tabular-nums">
                                            {todoCount > 0 ? `${doneTodoCount}/${todoCount} 已完成` : `${nonEmptyCount} 条`}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                    {renderDayLines(ymd, lines)}
                                    {lines.length === 0 && (
                                      <button
                                        type="button"
                                        onClick={() => activateDay(ymd)}
                                        className="text-left w-full text-[0.9em] opacity-40 hover:opacity-70 py-0.5 cursor-text"
                                      >
                                        {hasFpGroups
                                          ? "• 点击此处记录会议、党务教务或临时短事项…"
                                          : "• 点击此处随手记录…"}
                                      </button>
                                    )}
                                  </div>
                                </>
                              )}
                            </section>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Bottom Infinite Extension: Load Later Week */}
              <div className="flex justify-center pb-1">
                <button
                  type="button"
                  onClick={() => {
                    setFutureWeeksCount((c) => c + 1);
                    window.requestAnimationFrame(() => {
                      document
                        .getElementById(`week-block-${nextWeekOff}`)
                        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                    });
                  }}
                  title="向下延展更晚一周，可无限展开提前排期"
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[0.6875rem] font-ui border border-dashed transition-all cursor-pointer opacity-65 hover:opacity-100"
                  style={{
                    borderColor: bgIsLight ? "rgba(201,138,46,0.45)" : "rgba(232,173,79,0.40)",
                    backgroundColor: bgIsLight ? "rgba(201,138,46,0.06)" : "rgba(232,173,79,0.09)"
                  }}
                >
                  <span>↓</span>
                  <span>延展更晚一周</span>
                  <span className="opacity-70 tabular-nums">
                    （{shortMD(nextWeekDates[0])} – {shortMD(nextWeekDates[6])}）
                  </span>
                </button>
              </div>
              </div>
            </div>
          );
        })()}

        {/* Auto-Archived Older Past Weeks Section (deduplicated against visible week blocks) */}
        {weekOffset === 0 && olderArchivedWeeks.length > 0 && (
          <div className="fn-reading-measure pt-3.5 mt-2 border-t border-dashed border-current/15 space-y-2 font-ui">
            <button
              type="button"
              onClick={() =>
                updateSettings({ archivesSectionCollapsed: !settings.archivesSectionCollapsed })
              }
              className="w-full flex items-center justify-between text-[0.6875rem] opacity-60 hover:opacity-100 cursor-pointer transition-opacity"
            >
              <span className="flex items-center gap-1.5 font-medium">
                <ChevronRightIcon
                  size={12}
                  className={`transition-transform ${settings.archivesSectionCollapsed ? "" : "rotate-90"}`}
                />
                <ArchiveIcon size={12} />
                <span>更早历史归档（{olderArchivedWeeks.length} 周）</span>
              </span>
              <span>{settings.archivesSectionCollapsed ? "已隐藏 · 点击展开" : "点击隐藏"}</span>
            </button>

            {!settings.archivesSectionCollapsed && olderArchivedWeeks.map((g) => {
              const isOpen = Boolean(settings.expandedArchives[g.key]);
              return (
                <div
                  key={g.key}
                  className="rounded-xl border border-current/10"
                  style={{ backgroundColor: bgIsLight ? "rgba(0,0,0,0.03)" : "rgba(255,255,255,0.035)" }}
                >
                  <div className="flex items-center justify-between px-3 py-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        updateSettings({
                          expandedArchives: { ...settings.expandedArchives, [g.key]: !isOpen }
                        })
                      }
                      className="flex-1 flex items-center gap-2 text-left cursor-pointer opacity-85 hover:opacity-100"
                    >
                      <ChevronRightIcon size={12} className={`transition-transform ${isOpen ? "rotate-90" : ""}`} />
                      <span className="font-medium tabular-nums">{g.label}</span>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      {g.openTodos > 0 && (
                        <button
                          type="button"
                          onClick={() => carryOverArchiveTodos(g.key)}
                          title="将这周未完成的待办搬运到今天"
                          className="text-[0.625rem] px-1.5 py-0.5 rounded-md border border-current/15 hover:bg-black/10 cursor-pointer opacity-80 hover:opacity-100"
                        >
                          {g.openTodos} 未完 · 搬至今日
                        </button>
                      )}
                      <span className="text-[0.6875rem] opacity-50 tabular-nums">{g.itemCount} 条</span>
                    </div>
                  </div>

                  {isOpen && (
                    <div
                      className="px-3.5 pb-3 pt-1.5 space-y-2.5 border-t border-current/8"
                      style={{
                        fontFamily: effectiveFontFamily,
                        fontSize: `${Math.max(12, Math.round(effectiveNoteFontSize - 1))}px`,
                        lineHeight: settings.lineHeight
                      }}
                    >
                      {g.days.map((d) => {
                        const wd = WEEKDAYS_SHORT[parseYMD(d).getDay()];
                        const dLines = (notes[d] || []).filter((l) => l.type === "image" || stripHtml(l.html) !== "");
                        const dFpGroups = buildDayProjectFootprintGroups(d, sortedProjects, footprints[d]);
                        return (
                          <div key={d} data-day-section={d} className="space-y-1.5">
                            <div className="flex items-center gap-1.5 tabular-nums">
                              <span className="text-[1.06em] font-bold opacity-85">{d.replace(/-/g, ".")}</span>
                              <span
                                className="text-[0.72em] font-semibold px-1.5 py-0.5 rounded font-ui opacity-75"
                                style={{
                                  backgroundColor: bgIsLight ? "rgba(0,0,0,0.055)" : "rgba(255,255,255,0.08)"
                                }}
                              >
                                {wd}
                              </span>
                            </div>
                            {dFpGroups.length > 0 && (
                              <DailyProjectFootprintCard
                                ymd={d}
                                isToday={false}
                                groups={dFpGroups}
                                allProjects={projects}
                                settings={settings}
                                bgIsLight={bgIsLight}
                                headerIsLight={headerIsLight}
                                cardCollapsed={Boolean(settings.collapsedFootprintDays?.[d])}
                                expandedProjectMap={settings.expandedFootprintProjects || {}}
                                onToggleCardCollapse={() => toggleFootprintCardCollapse(d)}
                                onToggleProjectGroupCollapse={(pid) => toggleFootprintProjectCollapse(d, pid)}
                                onSetProjectGroupsCollapsed={(pids, collapsed) =>
                                  setFootprintProjectsCollapsedBatch(d, pids, collapsed)
                                }
                                onCycleProjectLine={handleCycleProjectLineFromDaily}
                                onJumpToProject={handleJumpToProjectFromDaily}
                              />
                            )}
                            {dLines.length > 0 && (
                              <div
                                data-outline-list={d}
                                onMouseLeave={() => {
                                  setHoveredWeeklyRow((cur) => (cur?.ymd === d ? null : cur));
                                  setHoveredWeeklySpine((cur) => (cur?.ymd === d ? null : cur));
                                }}
                              >
                                {renderDayLines(d, dLines)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
          </>
        )}
      </main>

      {/* 3. On-Demand Floating Format Capsule (zero height when idle; unclipped upward color palette) */}
      {persistenceNotice && (
        <div
          role="alert"
          data-fn-persistence-conflict="true"
          className="relative z-20 mx-2 my-1 px-2.5 py-1.5 rounded text-[0.6875rem] bg-amber-100/95 text-amber-950 border border-amber-300 flex flex-col gap-1.5"
          title={persistenceNotice.message}
        >
          <div className="flex flex-wrap gap-1.5 items-center">
            <span className="flex-1 min-w-0 break-words" style={{ overflowWrap: "anywhere" }}>
              {persistenceNotice.operation ? "跨日事务保存冲突" : persistenceNotice.kind === "settings" ? "设置保存冲突" : "保存冲突"}{persistenceNotice.count && persistenceNotice.count > 1 ? `（重复提示 ${persistenceNotice.count} 次）` : ""}{persistenceNotice.operation ? "：事务提交未确认。" : "：原记录未覆盖。"}
              {persistenceNotice.operation && (persistenceNotice.operation.scope === "cross-date-target"
                ? "原记录仍在，请排除冲突后从原记录重新发起移动或复制。"
                : "目标已写入，原记录移除未确认；核对两处后从仍存在的原记录重新发起，目标同 ID 内容一致时仅续接，不重复插入。")}
              {persistenceNotice.path ? `待处理副本：${persistenceNotice.path}` : "恢复副本未建立，请保持窗口并复制修改。"}
            </span>
            {persistenceNotice.attempted !== undefined && (
              <button
                type="button"
                className="px-1.5 py-0.5 rounded border border-amber-400 bg-white/70 hover:bg-white cursor-pointer"
                onClick={() => {
                  const text = persistenceNotice.attempted || "";
                  void navigator.clipboard?.writeText(text).then(
                    () => setStatusText("已复制未保存内容 ✓"),
                    () => setStatusText("请手动展开差异复制内容")
                  );
                }}
              >
                复制修改
              </button>
            )}
            {(persistenceNotice.base !== undefined || persistenceNotice.remote !== undefined || persistenceNotice.attempted !== undefined) && (
              <button
                type="button"
                className="px-1.5 py-0.5 rounded border border-amber-400 bg-white/70 hover:bg-white cursor-pointer"
                onClick={() => setConflictDiffOpen((v) => !v)}
              >
                {conflictDiffOpen ? "收起差异" : "查看差异"}
              </button>
            )}
            {persistenceNotice.kind === "daily" && !persistenceNotice.operation && persistenceNotice.id && persistenceNotice.root && persistenceNotice.base !== undefined && persistenceNotice.attempted !== undefined && (
              <button
                type="button"
                className="px-1.5 py-0.5 rounded border border-amber-400 bg-white/70 hover:bg-white cursor-pointer"
                onClick={() => {
                  const targetYmd = persistenceNotice.id!;
                  const notice = persistenceNotice;
                  if (pendingDaySavesRef.current.has(targetYmd)) {
                    setStatusText("当前还有待保存编辑，请稍候再重试");
                    return;
                  }
                  const visibleLines = notesRef.current[targetYmd];
                  const visibleNote = dailyNotesRef.current[targetYmd];
                  void retryDayConflict({ kind: "daily", id: targetYmd, root: notice.root!, base: notice.base!, attempted: notice.attempted!, operation: notice.operation })
                    .then((committed) => {
                      // The watcher can replace the display objects when our OWN commit lands.
                      // A change in object identity does not mean the commit failed.
                      const pending = pendingDaySavesRef.current.has(targetYmd);
                      const displayChanged = notesRef.current[targetYmd] !== visibleLines || dailyNotesRef.current[targetYmd] !== visibleNote;
                      const displayMatches = serializeDayForSync(notesRef.current[targetYmd] || [], dailyNotesRef.current[targetYmd])
                        === serializeDayForSync(committed.lines, committed.dailyNote);
                      if (!pending && (!displayChanged || displayMatches)) {
                        setNotes((prev) => ({ ...prev, [targetYmd]: committed.lines }));
                        setDailyNotes((prev) => ({ ...prev, [targetYmd]: committed.dailyNote || "" }));
                      }
                      // Clear only THIS already-committed conflict; never a newer notice.
                      setPersistenceNotice((current) => current === notice ? null : current);
                      if (pending || (displayChanged && !displayMatches)) {
                        setStatusText("冲突副本已重试提交，当前另有编辑或刷新，请核对");
                      } else {
                        setStatusText("已安全重试并保存 ✓");
                      }
                    })
                    .catch(() => {
                      setStatusText("仍有并发冲突，已保留原记录和副本");
                    });
                }}
              >
                重试
              </button>
            )}
            <button
              type="button"
              className="px-1.5 py-0.5 rounded border border-amber-400 bg-amber-200/70 hover:bg-amber-200 cursor-pointer"
              onClick={() => {
                setPersistenceNotice(null);
                setConflictDiffOpen(false);
                setStatusText((current) => current.startsWith("保存冲突") ? "已就绪" : current);
              }}
            >
              知道了
            </button>
          </div>
          {conflictDiffOpen && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-1.5 pt-1 border-t border-amber-300/70 text-[0.625rem]">
              <div className="min-w-0">
                <div className="font-semibold mb-0.5">原基准 (base)</div>
                <pre className="p-1.5 rounded bg-white/80 border border-amber-200 max-h-28 overflow-auto whitespace-pre-wrap break-words">{persistenceNotice.base ?? "（不存在 / null）"}</pre>
              </div>
              <div className="min-w-0">
                <div className="font-semibold mb-0.5">当前磁盘 (remote)</div>
                <pre className="p-1.5 rounded bg-white/80 border border-amber-200 max-h-28 overflow-auto whitespace-pre-wrap break-words">{persistenceNotice.remote ?? "（不存在 / null）"}</pre>
              </div>
              <div className="min-w-0">
                <div className="font-semibold mb-0.5">本次未保存修改 (local)</div>
                <pre className="p-1.5 rounded bg-white/80 border border-amber-200 max-h-28 overflow-auto whitespace-pre-wrap break-words">{persistenceNotice.attempted ?? ""}</pre>
              </div>
            </div>
          )}
        </div>
      )}
      {!showFormatCapsule && statusText && statusText !== "已保存" && statusText !== "已就绪" && !statusText.startsWith("保存冲突") && (
        <div
          role="status"
          data-fn-status-toast="true"
          className="fn-status-toast font-ui flex items-center gap-1.5 border"
          style={{
            backgroundColor: bgIsLight ? "rgba(255, 253, 248, 0.94)" : "rgba(26, 30, 38, 0.94)",
            borderColor: tokens.border,
            color: tokens.text
          }}
        >
          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: tokens.accent }} />
          <span>{statusText}</span>
        </div>
      )}
      <RadialStatusPicker anchor={dayWheel.anchor} closing={false} bgIsLight={bgIsLight}
        onKeepOpen={dayWheel.keepOpen} onScheduleClose={dayWheel.scheduleClose} onCloseImmediate={dayWheel.close}
        onSelect={(lineId, status) => {
          const anchor = dayWheel.anchor;
          if (!anchor || anchor.lineId !== lineId) return;
          dayWheel.close();
          const stamp = formatOriginValue(getTodayYMD());
          mutateDay(anchor.ymd, prev => {
            const line = prev.find(l => l.id === lineId);
            if (!line || line.type !== "todo" || resolveLineTaskStatus(line) === status) return prev;
            const next = applyExplicitOutlineStatus(prev, lineId, status, stamp, undefined, undefined, false);
            return rollupParentTaskStatuses(next, stamp, {prevLines:prev, skipLineId:lineId, forceAffectedLineIds:[lineId]});
          });
        }}
      />
      {showFormatCapsule && (
      <footer
        data-fn-format-capsule="true"
        onMouseDown={(e) => {
          // Keep focus inside the active editor while interacting with capsule buttons
          if ((e.target as HTMLElement).closest("button")) {
            e.preventDefault();
          }
        }}
        className="fn-format-capsule flex items-center justify-between gap-1 h-9 shrink-0 select-none border font-ui"
        style={{
          borderColor: tokens.border,
          backgroundColor: bgIsLight ? "rgba(255, 253, 248, 0.97)" : "rgba(28, 32, 42, 0.97)",
          color: tokens.text
        }}
      >
        <div className="flex items-center gap-0.5">
          <span
            className="text-[0.5875rem] px-1.5 py-0.5 mr-0.5 rounded border font-medium opacity-75 shrink-0"
            style={{
              borderColor:
                footerFocusRegion === "notes" ? hexToRgba(tokens.accent, 0.45) : tokens.border,
              backgroundColor:
                footerFocusRegion === "notes"
                  ? hexToRgba(tokens.accent, bgIsLight ? 0.12 : 0.22)
                  : "transparent",
              color: footerFocusRegion === "notes" ? tokens.accent : undefined
            }}
            title={
              footerFocusRegion === "notes"
                ? "当前焦点在笔记区：下方格式与清单按钮将直接作用于笔记"
                : "当前焦点在大纲区：下方格式与待办按钮将作用于大纲行"
            }
          >
            {footerFocusRegion === "notes" ? "笔记" : "大纲"}
          </span>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              if (!dispatchNotesFormatIfFocused("bold")) execInlineFormat("bold");
            }}
            title="加粗 (Ctrl+B)"
            className="icon-btn w-7 h-7 font-bold text-xs"
          >
            B
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              if (!dispatchNotesFormatIfFocused("italic")) execInlineFormat("italic");
            }}
            title="斜体 (Ctrl+I)"
            className="icon-btn w-7 h-7 italic font-ui text-xs"
          >
            I
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              if (!dispatchNotesFormatIfFocused("underline")) execInlineFormat("underline");
            }}
            title="下划线 (Ctrl+U)"
            className="icon-btn w-7 h-7 underline text-xs"
          >
            U
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              if (!dispatchNotesFormatIfFocused("strikeThrough")) execInlineFormat("strikeThrough");
            }}
            title="删除线"
            className="icon-btn w-7 h-7 line-through text-xs"
          >
            S
          </button>
          <div className="relative" data-inline-color-control="true"
            onPointerEnter={(e) => { if (e.pointerType === "mouse") hoverPalette(); }}
            onPointerLeave={(e) => { if (e.pointerType === "mouse") leavePalette(); }}
            onFocusCapture={clearPaletteTimer}
            onBlurCapture={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) leavePalette(); }}>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
              }}
              onClick={hoverPalette}
              aria-haspopup="dialog" aria-expanded={showQuickColorBar}
              title={
                savedSelection
                  ? `为选中文字「${savedSelection.preview}」调色`
                  : "文字颜色"
              }
              className="icon-btn w-7 h-7 flex flex-col items-center justify-center leading-none"
            >
              <span className="text-[0.6875rem] font-semibold">A</span>
              <span
                className="w-3.5 h-[2.5px] rounded-full mt-[1px]"
                style={{ backgroundColor: savedSelection?.currentColor || lastInlineColor }}
              />
            </button>

            {showQuickColorBar && (
              <div
                data-inline-color-control="true"
                onMouseDown={(e) => e.preventDefault()}
                role="dialog" aria-label="文字颜色选项"
                className="glass-popover absolute bottom-9 left-0 z-40 rounded-lg px-2.5 py-2 flex items-center gap-1.5 shadow-xl whitespace-nowrap"
              >
                {TEXT_SWATCHES.map((sw) => (
                  <button
                    key={sw}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const ok = applyColorToSavedSelection(sw);
                      if (!ok) {
                        setStatusText("请先用鼠标选中要改色的文字");
                        window.setTimeout(() => setStatusText("已保存"), 1800);
                      } else {
                        setShowQuickColorBar(false);
                      }
                    }}
                    title={`设为 ${sw}`}
                    className="w-4 h-4 rounded-full border border-white/30 cursor-pointer transition-transform hover:scale-115"
                    style={{ backgroundColor: sw }}
                  />
                ))}
                <span className="w-px h-3.5 bg-white/15 mx-0.5" />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const ok = applyColorToSavedSelection(null);
                    if (!ok) {
                      setStatusText("请先用鼠标选中要还原颜色的文字");
                      window.setTimeout(() => setStatusText("已保存"), 1800);
                    } else {
                      setShowQuickColorBar(false);
                    }
                  }}
                  title="还原为默认字色"
                  className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[0.625rem] text-white/85 cursor-pointer"
                >
                  还原
                </button>
              </div>
            )}
          </div>
          <span className="w-px h-3.5 bg-current opacity-15 mx-1" />
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              if (!dispatchNotesFormatIfFocused("bullet")) toggleActiveLineType("bullet");
            }}
            title={footerFocusRegion === "notes" ? "在笔记中切换无序列表 (- )" : "切换圆点列表"}
            className="icon-btn w-7 h-7"
          >
            <ListIcon size={14} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              if (!dispatchNotesFormatIfFocused("todo")) toggleActiveLineType("todo");
            }}
            title={footerFocusRegion === "notes" ? "在笔记中插入/切换待办勾选框 (- [ ] )" : "切换待办勾选框"}
            className="icon-btn w-7 h-7"
          >
            <CheckSquareIcon size={14} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              if (!dispatchNotesFormatIfFocused("indent")) indentActiveLine(1);
            }}
            title="向右缩进一级 (Tab)"
            className="icon-btn w-7 h-7"
          >
            <IndentIncreaseIcon size={14} />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              if (!dispatchNotesFormatIfFocused("outdent")) indentActiveLine(-1);
            }}
            title="向左升级一级 (Shift+Tab)"
            className="icon-btn w-7 h-7"
          >
            <IndentDecreaseIcon size={14} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (!dispatchNotesFormatIfFocused("image")) imageInputRef.current?.click();
            }}
            title={footerFocusRegion === "notes" ? "向笔记插入图片 (Ctrl+V)" : "插入图片 (Ctrl+V)"}
            className="icon-btn w-7 h-7"
          >
            <ImageIcon size={14} />
          </button>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) insertImageFile(activeDay || todayYMD, f);
              e.target.value = "";
            }}
          />
        </div>

        {statusText && statusText !== "已保存" && statusText !== "已就绪" && (
          <div
            className="flex items-center gap-1 text-[0.65625rem] opacity-75 pl-1 pr-0.5 shrink-0 whitespace-nowrap"
            title={statusText}
          >
            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: tokens.accent }} />
            <span className="hidden min-[420px]:inline max-w-[130px] truncate">
              {statusText}
            </span>
          </div>
        )}
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            setShowQuickColorBar(false);
            setFormatBarActive(false);
          }}
          title="收起悬浮格式栏"
          aria-label="收起悬浮格式栏"
          className="icon-btn w-6 h-6 text-[0.65rem] opacity-50 hover:opacity-90 shrink-0"
        >
          ✕
        </button>
      </footer>
      )}
        </div>
        {workspacePresentation.overview&&activePageTab==="weekly"&&<aside data-workspace-overview="true" className="fn-workspace-overview font-ui fine-scroll" style={{color:tokens.text,borderColor:tokens.border}}>
          <div className="flex items-center justify-between gap-2"><b>课题速览</b><button type="button" title="隐藏速览" aria-label="隐藏课题速览" className="icon-btn" onClick={()=>updateSettings({workspaceOverview:false})}>×</button></div>
          <p className="text-xs opacity-70 pb-2">大纲进度</p>
          {sortedProjects.filter(p=>!p.archived&&isTopicProject(p)).map(topic=>{
            const children=sortedProjects.filter(p=>!p.archived&&!isTopicProject(p)&&p.topicId===topic.id);
            const st=computeTopicAggregateStats(topic,children);
            return <button type="button" key={topic.id} title={topic.title} className="fn-overview-topic" onClick={()=>setActivePageTab(topic.id)}><span>{topic.title}</span><span className="text-[0.7rem] tabular-nums opacity-75">{st.doneCount}/{st.totalTodos}</span></button>;
          })}
        </aside>}
      </div>

      {activePageTab === "weekly" && effectiveWeeklySelection.items.length > 0 && (
        <SelectionActionBar
          selectedCount={effectiveWeeklySelection.items.length}
          expandedSubtreeCount={effectiveWeeklySelection.expandedKeys.length}
          onExpandSubtrees={() => {
            window.getSelection()?.removeAllRanges();
            clearSavedSelection();
            setSelectedRowKeys(effectiveWeeklySelection.expandedKeys);
          }}
          suggestedDate={effectiveWeeklySelection.suggestedDate}
          hasDismissedSuggestedDate={effectiveWeeklySelection.hasDismissedSuggestedDate}
          onRestoreMoveBadge={handleBatchRestoreMoveBadge}
          weekDates={currentWeekDates}
          todayYMD={todayYMD}
          singleSourceYmd={effectiveWeeklySelection.singleSourceYmd}
          projects={sortedProjects}
          keepOriginal={keepOriginalOnTransfer}
          onToggleKeepOriginal={setKeepOriginalOnTransfer}
          onSendToDate={handleBatchSendToDate}
          onSendToProject={handleBatchSendToProject}
          onCopyMarkdown={handleBatchCopyMarkdown}
          onDeleteSelected={() =>
            handleBatchDeleteWeeklyKeys(effectiveWeeklySelection.items.map((it) => it.key))
          }
          onClear={clearAllWeeklySelection}
          accentColor={settings.headerColor}
          bgIsLight={bgIsLight}
        />
      )}

      {weeklyRowContextMenu && (
        <ContextMenu
          x={weeklyRowContextMenu.x}
          y={weeklyRowContextMenu.y}
          header={
            weeklyRowContextMenu.targetKeys.length > 1
              ? `已选 ${weeklyRowContextMenu.targetKeys.length} 条待办`
              : "待办快捷操作"
          }
          accentColor={settings.headerColor}
          bgIsLight={bgIsLight}
          onClose={() => setWeeklyRowContextMenu(null)}
          items={(() => {
            const hasExtraChildren =
              weeklyRowContextMenu.expandedKeys.length > weeklyRowContextMenu.targetKeys.length;
            const targetLines: NoteLine[] = [];
            for (const key of weeklyRowContextMenu.targetKeys) {
              const sep = key.indexOf(":");
              if (sep === -1) continue;
              const ymd = key.slice(0, sep);
              const lid = key.slice(sep + 1);
              const found = (notes[ymd] || []).find((l) => l.id === lid);
              if (found) targetLines.push(found);
            }
            const plainItems = targetLines
              .filter((l) => l.type !== "image")
              .map((l) => stripHtml(l.html))
              .filter(Boolean);
            const singlePlain = plainItems.length === 1 ? plainItems[0] : "";
            const smartSnippet = singlePlain ? extractCopyableSnippet(singlePlain) : null;
            const menuItems: ContextMenuItem[] = [];
            if (plainItems.length > 0) {
              menuItems.push({
                id: "copy-plain",
                label:
                  plainItems.length > 1
                    ? `复制已选 ${plainItems.length} 条纯文本`
                    : "复制纯文本内容",
                onClick: () => {
                  triggerCopyWeeklyPlain(
                    targetLines.length === 1 ? targetLines[0].id : null,
                    plainItems.join("\n")
                  );
                  setStatusText("已复制纯文本内容 ✓");
                  window.setTimeout(() => setStatusText("已保存"), 1400);
                }
              });
            }
            if (smartSnippet) {
              const shortPreview =
                smartSnippet.length > 26 ? `${smartSnippet.slice(0, 26)}…` : smartSnippet;
              menuItems.push({
                id: "copy-snippet",
                label: `仅复制值：${shortPreview}`,
                onClick: () => {
                  triggerCopyWeeklyPlain(targetLines[0]?.id ?? null, smartSnippet);
                  setStatusText("已复制路径/数值 ✓");
                  window.setTimeout(() => setStatusText("已保存"), 1400);
                }
              });
            }
            menuItems.push({
              id: "copy-md",
              label:
                weeklyRowContextMenu.targetKeys.length > 1
                  ? `复制已选 ${weeklyRowContextMenu.targetKeys.length} 条为 Markdown`
                  : "复制为 Markdown",
              onClick: () => {
                const md = linesToMarkdown(normalizeSelectionSlice(targetLines, false), {
                  stripMeta: true
                });
                if (md) {
                  void copyTextToClipboard(md);
                  setStatusText(`已复制 ${targetLines.length} 条 Markdown ✓`);
                  window.setTimeout(() => setStatusText("已保存"), 1500);
                }
              }
            });
            if (hasExtraChildren) {
              menuItems.push({
                id: "expand-subtrees",
                label: `选中含子项（共 ${weeklyRowContextMenu.expandedKeys.length} 条）`,
                onClick: () => {
                  window.getSelection()?.removeAllRanges();
                  clearSavedSelection();
                  setSelectedRowKeys(weeklyRowContextMenu.expandedKeys);
                }
              });
            }
            const convertibleLines = targetLines.filter((l) => l.type !== "image");
            if (convertibleLines.length > 0) {
              const allAreTodo = convertibleLines.every((l) => l.type === "todo");
              menuItems.push({
                id: "toggle-weekly-todo-type",
                label: allAreTodo
                  ? convertibleLines.length > 1
                    ? `• 转为普通圆点（${convertibleLines.length} 条）`
                    : "• 转为普通圆点"
                  : convertibleLines.length > 1
                    ? `☐ 转为待办（${convertibleLines.length} 条）`
                    : "☐ 转为待办",
                onClick: () => {
                  const byDay = new Map<string, Set<string>>();
                  for (const k of weeklyRowContextMenu.targetKeys) {
                    const sep = k.indexOf(":");
                    if (sep <= 0) continue;
                    const dayKey = k.slice(0, sep);
                    const lid = k.slice(sep + 1);
                    if (!byDay.has(dayKey)) byDay.set(dayKey, new Set());
                    byDay.get(dayKey)!.add(lid);
                  }
                  for (const [dayKey, ids] of byDay.entries()) {
                    mutateDay(dayKey, (prev) =>
                      prev.map((l) =>
                        ids.has(l.id) && l.type !== "image"
                          ? allAreTodo
                            ? { ...l, type: "bullet", done: false, doing: false }
                            : { ...l, type: "todo", done: false, doing: false }
                          : l
                      )
                    );
                  }
                }
              });
            }
            menuItems.push({ id: "div-1", divider: true });
            menuItems.push({
              id: "delete-selected",
              label:
                weeklyRowContextMenu.targetKeys.length > 1
                  ? `删除已选 ${weeklyRowContextMenu.targetKeys.length} 条`
                  : "删除该条",
              danger: true,
              onClick: () => handleBatchDeleteWeeklyKeys(weeklyRowContextMenu.targetKeys)
            });
            if (hasExtraChildren) {
              menuItems.push({
                id: "delete-subtrees",
                label: `连同子项一起删除（共 ${weeklyRowContextMenu.expandedKeys.length} 条）`,
                danger: true,
                onClick: () => handleBatchDeleteWeeklyKeys(weeklyRowContextMenu.expandedKeys)
              });
            }
            if (selectedRowKeys.length > 0) {
              menuItems.push({ id: "div-2", divider: true });
              menuItems.push({
                id: "clear-sel",
                label: "取消选中",
                hint: "Esc",
                onClick: clearAllWeeklySelection
              });
            }
            return menuItems;
          })()}
        />
      )}

      {projectTabContextMenu && (
        <ProjectBarContextMenu
          x={projectTabContextMenu.x}
          y={projectTabContextMenu.y}
          project={
            projectTabContextMenu.projectId
              ? projects[projectTabContextMenu.projectId] || null
              : null
          }
          topics={sortedProjects.filter((p) => isTopicProject(p))}
          pinOrder={menuPinIds}
          onPinChange={menuLane.length?changeSidebarPin:undefined}
          settings={settings}
          bgIsLight={bgIsLight}
          canDetachWindow={isTauriRuntime()}
          onUpdateSettings={updateSettings}
          onOpenOverview={(tid) => setActivePageTab(tid)}
          onCreateTaskInTopic={(tid) => createNewProject("新建长任务", undefined, tid)}
          onSetTopicColor={handleSetTopicColor}
          onAssignToTopic={handleAssignTaskToTopic}
          onCreateTopicAndAssign={handleCreateTopicAndAssign}
          onDetachWindow={(pid) => handleDetachProjectWindow(pid)}
          onToggleArchive={(pid) => {
            const proj = projects[pid];
            if (!proj) return;
            const stamp = nowProjectStamp();
            mutateProject(pid, (prev) => ({
              ...prev,
              archived: !prev.archived,
              updatedAt: stamp
            }));
            if (!proj.archived && activePageTab === pid) {
              setActivePageTab("weekly");
            }
          }}
          onDeleteProject={(pid) => {
            const target = projects[pid];
            const wasTopic = isTopicProject(target);
            const shortTitle = (target?.title || (wasTopic ? "未命名课题" : "未命名长任务")).slice(0, 14);
            handleDeleteProject(pid);
            setStatusText(
              wasTopic
                ? `已删除课题「${shortTitle}」（旗下长任务已保留为独立显示）`
                : `已删除长任务「${shortTitle}」`
            );
            window.setTimeout(() => setStatusText("已保存"), 2200);
          }}
          onClose={() => setProjectTabContextMenu(null)}
        />
      )}

      {/* Subtle Theme-Matched Update Modal */}
      {showUpdateModal && availableUpdate && (
        <div
          onClick={() => setShowUpdateModal(false)}
          className="fixed inset-0 z-[115] bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4 font-ui"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[22.5rem] rounded-2xl p-4 space-y-3 text-xs shadow-2xl"
            style={{
              background: tokens.popoverBg,
              color: tokens.text,
              border: `1px solid ${tokens.border}`
            }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className="px-2 py-0.5 rounded-full text-[0.65625rem] font-semibold"
                  style={{ backgroundColor: tokens.accentSoft, color: tokens.accent }}
                >
                  v{availableUpdate.latestVersion}
                </span>
                <span className="font-semibold text-[0.8125rem]">发现新版本</span>
              </div>
              <button
                type="button"
                onClick={() => setShowUpdateModal(false)}
                className="icon-btn w-6 h-6 opacity-65"
              >
                <CloseIcon size={12} />
              </button>
            </div>
            <div className="text-[0.6875rem]" style={{ color: tokens.muted }}>
              当前版本 v{availableUpdate.currentVersion} → 最新版本 v{availableUpdate.latestVersion}
            </div>
            {availableUpdate.notes && (
              <div
                className="max-h-40 overflow-y-auto fine-scroll p-2.5 rounded-xl text-[0.6875rem] whitespace-pre-wrap leading-relaxed"
                style={{
                  backgroundColor: tokens.cardBg,
                  border: `1px solid ${tokens.border}`,
                  color: tokens.text
                }}
              >
                {availableUpdate.notes}
              </div>
            )}
            {updateProgressMsg && (
              <div
                className="px-2.5 py-1.5 rounded-lg text-[0.6875rem] font-medium"
                style={{ backgroundColor: tokens.accentSoft, color: tokens.accent }}
              >
                {updateProgressMsg}
              </div>
            )}
            {updateInstallErr && (
              <div className="text-[0.6875rem] text-amber-600 leading-snug">{updateInstallErr}</div>
            )}
            <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
              {isTauriRuntime() && (
                <button
                  type="button"
                  disabled={installingUpdate}
                  onClick={handleInstallUpdateFromModal}
                  className="px-3 py-1.5 rounded-lg text-[0.6875rem] font-semibold text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: tokens.accent }}
                >
                  {installingUpdate ? "正在下载覆盖…" : "下载并覆盖更新"}
                </button>
              )}
              <button
                type="button"
                onClick={() => openExternalUrl(availableUpdate.releaseUrl)}
                className="px-2.5 py-1.5 rounded-lg text-[0.6875rem] cursor-pointer"
                style={{
                  backgroundColor: tokens.cardBg,
                  color: tokens.text,
                  border: `1px solid ${tokens.border}`
                }}
              >
                发布页 ↗
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Selective / Full Export Modal */}
      {showExport && (
        <React.Suspense fallback={null}>
          <ExportModal
            tokens={tokens}
            todayYMD={todayYMD}
            currentWeekDates={currentWeekDates}
            archivedWeeks={archivedWeeks}
            notes={notes}
            projects={sortedProjects}
            footprints={footprints}
            flowNoteDir={flowNoteDir}
            aiApi={settings.aiApi}
            onOpenSettings={() => {
              if (isTauriRuntime()) {
                openAppearanceWindow("ai");
              } else {
                setShowExport(false);
                setPopover("appearance");
              }
            }}
            onWriteToDailyNote={(ymd, md) => {
              const existing = dailyNotesRef.current[ymd] || "";
              const nextMd = existing.trim() ? `${existing.trim()}

---

${md}` : md;
              mutateDailyNote(ymd, nextMd);
            }}
            onClose={() => setShowExport(false)}
          />
        </React.Suspense>
      )}

      <NotionDragOverlay
        dragState={weeklyDrag?.visual || null}
        accentColor={settings.headerColor}
        bgIsLight={bgIsLight}
      />

      {projectTabDragGhost && (
        <div
          aria-hidden="true"
          className="fixed top-0 left-0 z-[120] pointer-events-none font-ui text-[0.6875rem] font-medium px-2.5 py-1 rounded-md shadow-lg flex items-center gap-1.5 whitespace-nowrap"
          style={{
            transform: `translate3d(${Math.max(8, Math.min(window.innerWidth - 180, projectTabDragGhost.x + 12))}px, ${Math.max(8, Math.min(window.innerHeight - 36, projectTabDragGhost.y + 12))}px, 0)`,
            backgroundColor: bgIsLight ? "rgba(255,255,255,0.96)" : "rgba(28,31,38,0.96)",
            color: bgIsLight ? "#1f2328" : "#f0f3f7",
            border: `1.5px solid ${settings.headerColor}`,
            boxShadow: `0 6px 18px rgba(0,0,0,0.22)`
          }}
        >
          <span style={{ color: settings.headerColor }} className="font-bold">
            {projectTabDragGhost.outsideWindow ? "↗" : "⋮⋮"}
          </span>
          <span className="max-w-[160px] truncate">
            {projectTabDragGhost.outsideWindow
              ? `松手弹出独立小窗：${projectTabDragGhost.title}`
              : projectTabDragGhost.title}
          </span>
        </div>
      )}
      {weeklyFocusMemo && (() => {
        const dayList = notes[weeklyFocusMemo.ymd] || [];
        const targetIdx = dayList.findIndex((l) => l.id === weeklyFocusMemo.lineId);
        const targetLine = targetIdx >= 0 ? dayList[targetIdx] : null;
        if (!targetLine) return null;
        return (
          <LineMemoFocusModal
            line={targetLine}
            ownerLabel={`每日待办 · ${weeklyFocusMemo.ymd}`}
            breadcrumbs={buildOutlineBreadcrumb(dayList, targetIdx)}
            key={weeklyFocusMemo.search?.seq ?? weeklyFocusMemo.lineId}
            contentStyle={weeklyFocusMemo.search ? (weeklyFocusMemo.logId?"timeline":"freeform") : memoContentStyle}
            searchJump={weeklyFocusMemo.search}
            initialLogId={weeklyFocusMemo.logId}
            flowNoteDir={flowNoteDir}
            accentColor={settings.headerColor}
            bgIsLight={bgIsLight}
            firstLineIndent={Boolean(settings.notesFirstLineIndent)}
            onToggleFirstLineIndent={() =>
              updateSettings({ notesFirstLineIndent: !settings.notesFirstLineIndent })
            }
            splitRatio={settings.notesSplitRatio}
            onSplitRatioChange={(ratio) => updateSettings({ notesSplitRatio: ratio })}
            onSaveSnippet={(text) => {
              openSnippets(text);
            }}
            timestampConfig={settings.notesTimestamp}
            onUpdateMemo={(patch: LineMemoPatch) =>
              mutateDay(weeklyFocusMemo.ymd, (prev) =>
                prev.map((l) => (l.id === targetLine.id ? { ...l, ...patch } : l))
              )
            }
            onClose={() => setWeeklyFocusMemo(null)}
          />
        );
      })()}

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

      <InspirationPoolPanel
        open={inspirationOpen}
        items={inspirationItems}
        projects={sortedProjects}
        accentColor={settings.headerColor}
        bgIsLight={bgIsLight}
        initialDraft={pendingInspirationDraft}
        onConsumeInitialDraft={() => setPendingInspirationDraft(null)}
        onChangeItems={updateInspirationItems}
        onMutateProject={(pid, updater) => mutateProject(pid, updater)}
        onCreateProject={(proj) => {
          setProjects((prev) => ({ ...prev, [proj.id]: proj }));
          scheduleProjectSave(proj);
        }}
        onJumpToProject={(pid, lineId) => {
          setInspirationOpen(false);
          openTaskTab(pid);
          if (lineId) {
            setProjectJumpSignal((prev) => ({
              projectId: pid,
              lineId,
              seq: (prev?.seq ?? 0) + 1
            }));
          }
        }}
        onClose={() => setInspirationOpen(false)}
      />

      <InspirationReminderModal
        open={inspirationReminderReason !== null}
        reason={inspirationReminderReason || "first_open"}
        digest={inspirationDigest}
        reminderMode={settings.inspirationReminderMode || "first_open"}
        reminderTime={settings.inspirationReminderTime || "09:30"}
        accentColor={settings.headerColor}
        bgIsLight={bgIsLight}
        onSnoozeItem={(id, remindAt) => {
          const stamp = nowProjectStamp();
          updateInspirationItems(
            inspirationItems.map((it) =>
              it.id === id
                ? { ...it, status: "snoozed", remindAt, remindedAt: undefined, updatedAt: stamp }
                : it
            )
          );
        }}
        onDismissTracking={(id) => {
          const stamp = nowProjectStamp();
          updateInspirationItems(
            inspirationItems.map((it) =>
              it.id === id ? { ...it, trackingDismissed: true, updatedAt: stamp } : it
            )
          );
        }}
        onMarkDone={(id) => {
          const stamp = nowProjectStamp();
          updateInspirationItems(
            inspirationItems.map((it) =>
              it.id === id ? { ...it, status: "done", remindAt: undefined, updatedAt: stamp } : it
            )
          );
        }}
        onJumpToProject={(pid, lineId) => {
          openTaskTab(pid);
          if (lineId) {
            setProjectJumpSignal((prev) => ({
              projectId: pid,
              lineId,
              seq: (prev?.seq ?? 0) + 1
            }));
          }
        }}
        onOpenPool={() => openInspiration()}
        onChangeReminderConfig={(patch) => updateSettings(patch)}
        onClose={() => setInspirationReminderReason(null)}
      />

      {availableUpdate &&
        availableUpdate.hasUpdate &&
        !updatePromptDismissed &&
        availableUpdate.latestVersion !== settings.ignoredUpdateVersion && (
          <NewVersionPromptModal
            update={availableUpdate}
            accentColor={settings.headerColor}
            bgIsLight={bgIsLight}
            onRemindLater={() => setUpdatePromptDismissed(true)}
            onIgnoreVersion={(ver) => {
              setUpdatePromptDismissed(true);
              updateSettings({ ignoredUpdateVersion: ver });
            }}
          />
        )}

      {whatsNewVersion && (
        <WhatsNewModal
          notes={getReleaseNotesForVersion(whatsNewVersion)}
          accentColor={settings.headerColor}
          bgIsLight={bgIsLight}
          onClose={() => {
            updateSettings({ lastSeenAppVersion: whatsNewVersion });
            setWhatsNewVersion(null);
          }}
        />
      )}
    </div>
  );
}
