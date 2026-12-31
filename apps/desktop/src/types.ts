export type LineType = "bullet" | "todo" | "numbered" | "plain" | "image";
export type NumberStyle = "arabic" | "chinese" | "circled" | "paren" | "roman" | "alpha";
export type ProjectRootLineMode = "todo" | "numbered";
export type ProjectBarSize = "sm" | "md" | "lg";
export type ProjectBarTitleWidth = "short" | "med" | "full";
export type ProjectBarLayout = "scroll" | "wrap";
export type ProjectBarStyle = "pill" | "bar" | "line";
export type NavLayoutMode = "auto" | "sidebar" | "topbar";
export type SidebarWidthMode = "compact" | "normal" | "wide";
export type TodoStatus = "todo" | "doing" | "done";
export type WeekMode = "rolling" | "natural";
export type DockedSide = "left" | "right" | "top" | null;
export type DoneStampStyle = "seal-rect" | "seal-oval" | "seal-check";
export type DoneStampColor = "jade" | "cinnabar";
export type DoneTimeLayout = "subline" | "merged";
export type OriginStampStyle = "stamp-seal" | "stamp-postmark";
export type MemoOpenMode = "inline" | "popover";
export type MemoCollapsedStyle = "badge" | "snippet";
export type MemoContentStyle = "freeform" | "timeline";

export interface LineMemoLogEntry {
  id: string;
  /** Timestamp "YYYY-MM-DD HH:mm" */
  ts: string;
  /** Markdown content (supports multi-line text, formulas, code, images) */
  text: string;
}

export const MAX_INDENT = 9; // 10 levels total: 0 (Level 1) .. 9 (Level 10)

export interface NoteLine {
  id: string;
  type: LineType;
  done: boolean;
  /** Tri-state middle state: true when actively queued/running/failed ([-]) */
  doing?: boolean;
  /** Unified 6-state task status (synchronized with checkbox/ordered marker & task-runs.json) */
  taskStatus?: TaskStatusKey;
  /** Optional numbering format when `type === "numbered"` (falls back to project rootNumberStyle or "arabic") */
  numberStyle?: NumberStyle;
  html: string;
  /** Nesting level 0..9 (up to 10 levels: 0 = top-level, 1..9 = nested subtasks) */
  indent?: number;
  /** Original draft/source timestamp "YYYY-MM-DD HH:mm" shown as an independent visual stamp */
  origin?: string;
  /** Item creation/draft timestamp "YYYY-MM-DD HH:mm" (used on Long-Term Task items) */
  createdAt?: string;
  /** Item last update timestamp "YYYY-MM-DD HH:mm" (used on Long-Term Task items) */
  updatedAt?: string;
  /** Timestamp "YYYY-MM-DD HH:mm" recorded when a todo transitions into doing [-] */
  doingAt?: string;
  /** Completion timestamp "YYYY-MM-DD HH:mm" recorded when a todo is checked off */
  doneAt?: string;
  /** Persistent provenance pointer when moved across pages, e.g. "daily:2026-11-25" or "project:proj_xxx" */
  migratedFrom?: string;
  /** True when user clicked × on the suggested "↪ 移至 MM.DD" badge so it stays hidden */
  moveDismissed?: boolean;
  /** Absolute date frozen on a move, bound to the unchanged explicit date phrase. */
  scheduleRef?: string;
  /** Free-form Markdown memo ("随记") attached to this outline item */
  memo?: string;
  /** Hidden memo creation timestamp "YYYY-MM-DD HH:mm" (always stored on disk for knowledge-base / MCP incremental indexing) */
  memoCreatedAt?: string;
  /** Hidden memo last-update timestamp "YYYY-MM-DD HH:mm" (always stored on disk for knowledge-base / MCP incremental indexing) */
  memoUpdatedAt?: string;
  /** Optional timestamped multi-entry memo timeline attached to this item */
  memoLogs?: LineMemoLogEntry[];
  src?: string;
  name?: string;
  /** Incremented ONLY on external/programmatic updates so React never resets caret or kills IME composition */
  syncVersion?: number;
}

export interface TaskMigrationItem {
  id: string;
  text: string;
  type: LineType;
  indent: number;
  done: boolean;
  doing?: boolean;
}

export interface TaskMigrationRecord {
  ts: string;
  epochMs: number;
  action: "promote_to_project" | "move_to_project" | "move_to_date" | "carry_over";
  sourceKind: "daily" | "project";
  sourceId: string;
  sourceTitle?: string;
  targetKind: "daily" | "project";
  targetId: string;
  targetTitle?: string;
  items: TaskMigrationItem[];
}

export interface ProjectLogEntry {
  id: string;
  ts: string;
  text: string;
}

export type ProjectKind = "task" | "topic";

export interface ProjectTask {
  board?: import("./noteBoard").Board;
  boardRaw?: string;
  id: string;
  title: string;
  /** "topic" = 课题收纳容器（可配细色条+分栏进度总览+总笔记）；默认 "task" = 具体长任务 */
  kind?: ProjectKind;
  /** Parent topic ID when this Long-Term Task belongs to a 课题 */
  topicId?: string;
  /** Optional fine stripe accent color (e.g. "#3f8f63") for a 课题 */
  color?: string;
  /** Project creation timestamp "YYYY-MM-DD HH:mm" (backward-compatible with "YYYY-MM-DD") */
  createdAt: string;
  /** Project last update timestamp "YYYY-MM-DD HH:mm" */
  updatedAt?: string;
  archived: boolean;
  /** Default mode for Level-1 (root) items in this project ("todo" | "numbered", default "todo") */
  rootLineMode?: ProjectRootLineMode;
  /** Preferred numbering style for ordered root headings in this project (default "arabic") */
  rootNumberStyle?: NumberStyle;
  lines: NoteLine[];
  logs: ProjectLogEntry[];
  /** Free-form Notion-style Markdown research/project notes stored under `## 任务笔记` */
  notes?: string;
}

export interface FontProfile {
  id: string;
  label: string;
  sample: string;
  category: "calligraphy" | "classic";
  /** CJK font family list (Latin & digits automatically prefer Times New Roman when latinTimesNewRoman is enabled) */
  cjkStack: string;
  /** Optional custom font URL loaded from ~/FlowNote/fonts/ */
  customUrl?: string;
}

export type ThemeCategory = "liuguang" | "zhencai" | "suya";
export type FrostedGlassLevel = "off" | "soft" | "medium" | "heavy";

export type TopicQueueHorizontalMode = "fit" | "scroll";

export type TopicActivityRule = "sustained" | "recent" | "quiet";

export interface TopicQueueSpec {
  id: string;
  /** Custom queue name; empty string = auto-named from contained tasks */
  name: string;
  color: string;
  /** Stable automatic rule, independent of a customized label or its position. */
  activityRule?: TopicActivityRule;
  /** Desired lane width in px; narrower boards scroll instead of crushing controls. */
  width?: number;
  /** Ordered Long-Term Task IDs inside this queue */
  taskIds: string[];
}

export interface TopicQueueLayout {
  queues: TopicQueueSpec[];
  /** All v1 taskIds are ordering hints; only explicit moves pin category membership. */
  categoryVersion?: 1;
  manualAssignments?: Record<string, string>;
  /** Optional per-task color override (taskId -> hex) */
  cardColors?: Record<string, string>;
  /** Lane body height in px (stepless, 120–520) */
  laneHeight?: number;
  horizontalMode?: TopicQueueHorizontalMode;
}

export interface ThemePreset {
  id: string;
  num: string;
  category?: ThemeCategory;
  mode: "light" | "dark";
  name: string;
  tag: string;
  headerColor: string;
  bgColor: string;
  bgOpacity: number;
  shellGradient?: string;
  recommendedFont?: string;
}

export interface LocationCoords {
  lat: number;
  lon: number;
  label?: string;
}

export interface AppSettings {
  weekMode: WeekMode;
  fontId: string;
  latinTimesNewRoman: boolean;
  latinFontId?: "times" | "matching" | "arial" | "cambria" | "georgia" | "segoe";
  fontSize: number;
  /** Wide / full-screen note editor font size in px (12–24, default 18) when noteFontAutoScale is enabled */
  fontSizeWide?: number;
  /** Automatically interpolate note font size between compact (fontSize) and wide (fontSizeWide) windows (default true) */
  noteFontAutoScale?: boolean;
  lineHeight: number;
  /** Compact-window (and global when auto off) UI font scale percentage (85–130, default 100) */
  uiFontScale?: number;
  /** Wide / full-screen UI font scale percentage (85–130, default 110) when uiFontAutoScale is enabled */
  uiFontScaleWide?: number;
  /** Automatically interpolate UI font scale between compact (uiFontScale) and wide (uiFontScaleWide) windows (default true) */
  uiFontAutoScale?: boolean;
  uiTheme?: string;
  uiMode?: "light" | "dark";
  headerColor: string;
  bgColor: string;
  /** Custom text color hex, or null to auto-adapt to background luminance */
  textColor: string | null;
  doneStampStyle: DoneStampStyle;
  doneStampColor: DoneStampColor;
  doneTimeLayout: DoneTimeLayout;
  originStampStyle: OriginStampStyle;
  bgOpacity: number;
  /** Stepless frosted glass intensity 0–100 (legacy "off" | "soft" | "medium" | "heavy" still accepted, default 60) */
  frostedGlass?: FrostedGlassLevel | number;
  /** Per-topic swimlane queue layouts (topicId -> layout), kept in settings so project Markdown stays clean */
  topicQueueLayouts?: Record<string, TopicQueueLayout>;
  bgImage: string | null;
  pinned: boolean;
  compactEmpty: boolean;
  edgeAutoFold: boolean;
  reminderLeadMinutes: number;
  showUpcomingBar: boolean;
  expandedArchives: Record<string, boolean>;
  /** Persisted folded days in Time Flow (YYYY-MM-DD -> true) */
  collapsedDays: Record<string, boolean>;
  /** Persisted folded parent task trees (`${ymd}:${lineId}` -> true) */
  collapsedParents: Record<string, boolean>;
  /** True when the entire past-weeks archive drawer is collapsed/hidden */
  archivesSectionCollapsed: boolean;
  /** Cached or custom local coordinates displayed in the header clock bar */
  locationCoords: LocationCoords | null;
  /** Auto 2-character first-line indent for prose paragraphs in Markdown notes preview (default false) */
  notesFirstLineIndent: boolean;
  /** User-customized short labels for Timeline Overview calendar cards (YYYY-MM-DD -> custom text) */
  timelineCustomLabels?: Record<string, string>;
  /** User-defined display order of top Long-Term Task tabs (array of project IDs) */
  projectTabOrder?: string[];
  /** Visual tree indentation guide style for multi-level outline items (default "rounded") */
  treeGuideStyle?: TreeGuideStyle;
  /** Persisted folded state for individual project groups inside Time Flow's Daily Long-Term Footprint (`${ymd}:${projectId}` -> true) */
  collapsedFootprintProjects?: Record<string, boolean>;
  /** Persisted folded state for an entire day's Long-Term Footprint card (`${ymd}` -> true) */
  collapsedFootprintDays?: Record<string, boolean>;
  /** Top Long-Term Task navigation bar font/padding size ("sm" | "md" | "lg") */
  projectBarSize?: ProjectBarSize;
  /** Top Long-Term Task tab max title width ("short" | "med" | "full") */
  projectBarTitleWidth?: ProjectBarTitleWidth;
  /** Top Long-Term Task strip wrapping mode ("scroll" | "wrap") */
  projectBarLayout?: ProjectBarLayout;
  /** Top Long-Term Task tab visual style ("pill" | "bar" | "line") */
  projectBarStyle?: ProjectBarStyle;
  /** Navigation layout mode: "auto" (wide=sidebar, medium/small=topbar) | "sidebar" | "topbar" */
  navLayoutMode?: NavLayoutMode;
  /** Left sidebar width preset ("compact" | "normal" | "wide") */
  sidebarWidth?: SidebarWidthMode;
  /** Optional stepless custom left sidebar width in px (156–420); overrides preset when set */
  sidebarWidthPx?: number;
  sidebarHierarchy?: "tree"|"split";
  workspaceOverview?: boolean;
  /** Optional OpenAI-compatible AI API settings (active slot synced with aiProviderConfigs / aiCustomProfiles) */
  aiApi?: AiApiConfig;
  /** Per-provider remembered API credentials/models so switching providers never overwrites or leaks keys */
  aiProviderConfigs?: Partial<Record<BuiltInAiProvider, AiProviderSlot>>;
  /** Named custom OpenAI-compatible profiles (e.g. OpenRouter, Gemini relay, lab vLLM) */
  aiCustomProfiles?: AiCustomProfile[];
  /** Currently selected custom profile ID when aiApi.provider === "custom" */
  aiActiveCustomProfileId?: string;
  /** Persisted explicitly expanded project groups inside Time Flow's compact Daily Footprint (`${ymd}:${projectId}` -> true) */
  expandedFootprintProjects?: Record<string, boolean>;
  /** Word-like smooth gliding text caret across outlines & Markdown note editors (default true) */
  smoothCaret?: boolean;
  /** Persisted split-pane left editor ratio in ProjectNotesEditor (0.25 - 0.75, default 0.5) */
  notesSplitRatio?: number;
  /** Auto-refresh interval in minutes for header geolocation coordinates (1 | 3 | 10 | 0=manual, default 3) */
  geoRefreshMinutes?: number;
  /** Local save timestamp ("YYYY-MM-DD HH:mm") per daily note date so UI can display snapshot cutoff & post-cutoff progress */
  dailyNoteSavedAt?: Record<string, string>;
  /** When true (default), clicking back onto FlowNote main window or pressing Esc closes Settings; when false, Settings stays pinned open until manually closed */
  settingsCloseOnOutsideClick?: boolean;
  /** How item-level "随记" cards open: "inline" (Plan A fold) or "popover" (Plan B floating sticky) */
  memoOpenMode?: MemoOpenMode;
  /** When true (default), narrow Weekly View columns use floating popover for item memos independently */
  memoWeekForcePopover?: boolean;
  /** How collapsed item memos display next to tasks: "badge" (icon + hover peek) or "snippet" (icon + 1-line preview) */
  memoCollapsedStyle?: MemoCollapsedStyle;
  /** Item memo editing mode: "freeform" (single block with hidden timestamps) or "timeline" (multi-entry with visible timestamps) */
  memoContentStyle?: MemoContentStyle;
  /** Optional custom extra instruction appended to universal AI memo summarization prompts */
  memoAiCustomPrompt?: string;
  /** Auto-collapse floating memo popover after mouse leaves (default true) */
  memoPopoverAutoClose?: boolean;
  /** Delay in ms before auto-collapsing floating memo popover after mouse leaves (default 2500) */
  memoPopoverAutoCloseMs?: number;
  /** Inspiration Pool daily reminder mode: "first_open" | "fixed_time" | "both" | "off" (default "first_open") */
  inspirationReminderMode?: InspirationReminderMode;
  /** Daily fixed reminder time in "HH:mm" when mode is "fixed_time" or "both" (default "09:30") */
  inspirationReminderTime?: string;
  /** YYYY-MM-DD when the daily Inspiration Pool digest was last shown on first open */
  inspirationLastDailyDigestDate?: string;
  /** YYYY-MM-DD when the fixed-time Inspiration Pool digest was last shown */
  inspirationLastFixedDigestDate?: string;
  /** Periodically check GitHub Releases for new FlowNote versions (default true) */
  autoCheckUpdates?: boolean;
  /** Version tag the user chose to skip update prompts for */
  ignoredUpdateVersion?: string;
  /** Last app version whose post-update "What's New" modal the user has seen */
  lastSeenAppVersion?: string;
  /** Sidebar long-term task sorting mode: "manual" (drag-ordered) or "recent" (float most recently used to top) */
  sidebarTaskSortMode?: "manual" | "recent";
  /** Epoch ms timestamps when each project/task was last opened or edited (used when sidebarTaskSortMode === "recent") */
  recentTaskUsedAt?: Record<string, number>;
  /** Per-stable-ID navigation preference; higher ranks first within each lane. */
  sidebarPinnedTaskRanks?: Record<string, number>;
  /** Persisted collapsed parent outline nodes per Long-Term Task (`projectId -> key -> true`) */
  collapsedProjectParents?: Record<string, Record<string, boolean>>;
  /** What the inline row「复制」button copies: "full" (entire row) or "after-colon" (text after `:`/`：`, fallback to full) */
  rowCopyMode?: RowCopyMode;
  /** Configurable format for the Markdown notes editor「时间」timestamp button & `/time` slash command */
  notesTimestamp?: NotesTimestampConfig;
}

export type RowCopyMode = "full" | "after-colon";

export type NotesTimestampSolarMode = "ymd-hm" | "md-hm" | "off";
export type NotesTimestampGanzhiMode = "off" | "year" | "ymd";
export type NotesTimestampLunarTimeMode = "off" | "shichen" | "shichen-ke" | "ganzhi";

export interface NotesTimestampConfig {
  solarMode: NotesTimestampSolarMode;
  ganzhiMode: NotesTimestampGanzhiMode;
  showLunarDate: boolean;
  lunarTimeMode: NotesTimestampLunarTimeMode;
}

export type BuiltInAiProvider =
  | "zhipu"
  | "siliconflow"
  | "ollama"
  | "deepseek"
  | "qwen"
  | "kimi"
  | "openai";

export type AiProviderId = BuiltInAiProvider | "custom";

export interface AiProviderSlot {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AiCustomProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AiApiConfig {
  provider: AiProviderId;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface SnippetItem {
  id: string;
  title?: string;
  content: string;
  category: string;
  tagColor?: string;
  pinned?: boolean;
  masked?: boolean;
  useCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type InspirationItemStatus = "inbox" | "snoozed" | "linked" | "done";
export type InspirationReminderMode = "first_open" | "fixed_time" | "both" | "off";

export interface InspirationItem {
  id: string;
  content: string;
  status: InspirationItemStatus;
  createdAt: string;
  updatedAt: string;
  /** Optional custom reminder timestamp "YYYY-MM-DD HH:mm" */
  remindAt?: string;
  /** Last timestamp when an individual reminder fired for `remindAt` */
  remindedAt?: string;
  /** Linked target project/topic ID once assigned or promoted */
  targetProjectId?: string;
  /** Snapshot title of linked target project/topic */
  targetProjectTitle?: string;
  /** Linked outline line ID (if appended into a task outline) */
  targetLineId?: string;
  /** How this item was routed */
  targetAction?: "assign_task" | "create_topic" | "create_task";
  /** True once user clicks "✓ 已知晓/不再提醒" on a linked/promoted item */
  trackingDismissed?: boolean;
}

export type TaskStatusKey =
  | "not_started"
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "canceled";
export type TaskRunStatus = TaskStatusKey | "unknown";
export type TaskArtifactStatus = "complete" | "partial" | "missing" | "unknown";

export interface TaskRunStatusEvent {
  at?: string;
  occurredDate?: string;
  startedAt?: string;
  endedAt?: string;
  artifactStatus?: TaskArtifactStatus;
  receipt?: string;
  status: TaskRunStatus;
  ts: string;
  recordedAtMs: number;
  seq?: number;
  source?: "ui_click" | "mcp_receipt" | "manual_edit";
  summary?: string;
}

export interface TaskRunAttempt {
  attemptId: string;
  jobId?: string;
  scheduler?: string;
  cluster?: string;
  arrayIndex?: string;
  submissionKey?: string;
  startedAt?: string;
  endedAt?: string;
  occurredDate: string;
  status: TaskRunStatus;
  artifactStatus: TaskArtifactStatus;
  summary?: string;
  failureReason?: string;
  receipt?: string;
  continuedFromAttemptId?: string;
  sourceText?: string;
  idempotencyKey?: string;
  source?: "ui_click" | "mcp_receipt" | "manual_edit";
  statusHistory?: TaskRunStatusEvent[];
  recordedAt: string;
  recordedAtMs: number;
  seq?: number;
}

export interface TaskLineRevision {
  date: string;
  ts: string;
  text: string;
  recordedAtMs: number;
}

export interface TaskLineRunRecord {
  projectId: string;
  lineId: string;
  currentAttemptId?: string;
  attempts: TaskRunAttempt[];
  revisions?: TaskLineRevision[];
}

export interface TaskRunLedger {
  schemaVersion: 1;
  byLine: Record<string, TaskLineRunRecord>;
}

export type TreeGuideStyle = "rounded" | "minimal" | "classic" | "off";

export type FootprintBaselineState = "todo" | "doing" | "done" | "absent";
export type FootprintCurrentState = "todo" | "doing" | "done";

export interface ProjectLineFootprint {
  lineId: string;
  /** True only for explicitly tracked rows at capture time; absent in older snapshots. */
  taskIdentity?: boolean;
  baselineState: FootprintBaselineState;
  state: FootprintCurrentState;
  /** Preserve a real queued/running/failed transition within the doing display state. */
  baselineTaskStatus?: TaskStatusKey;
  taskStatus?: TaskStatusKey;
  /** Full ancestor path + leaf label, e.g. "S1 体系 › GW+BSE01：103121" */
  label: string;
  /** Leaf task text without ancestor prefix */
  leafText: string;
  /** Start-of-day leaf text when a line's text was updated on this date (supports same-day net-zero revert & diffing) */
  prevLeafText?: string;
  /** Ancestor path joined with " › ", if nested */
  ancestorPath?: string;
  /** Timestamp "YYYY-MM-DD HH:mm" when this state or text revision was recorded on that day */
  ts: string;
  /** Original creation timestamp captured at event time so removing the live line preserves re-entry history */
  createdAt?: string;
  /** True when an older task (created before the footprint date) re-entered this project on that day */
  isReentered?: boolean;
  /** True when this entry represents a text-only revision on a non-active (`todo`) line */
  textEdited?: boolean;
  /** Epoch milliseconds when this footprint entry was last mutated (used by MCP get_changes_since) */
  updatedAtMs?: number;
  /** Monotonic intra-millisecond sequence for deterministic same-minute ordering */
  seq?: number;
}

export interface ProjectDayFootprintEntry {
  projectId: string;
  projectTitle: string;
  items: Record<string, ProjectLineFootprint>;
  /** A daily net-zero edit must not be recreated by legacy timestamp inference. */
  netZeroLineIds?: Record<string, number>;
  /** Removed row identity only, not deleted text; ordinary removal is not a job cancellation. */
  removedLineIds?: Record<string, number>;
  noteUpdate?: {
    ts: string;
    heading?: string;
    /** True when `heading` originated from a heading newly added/edited on this day */
    fromNewHeading?: boolean;
    updatedAtMs?: number;
  };
  /** Epoch milliseconds when this project's day footprint entry was last mutated (including net-zero clears) */
  updatedAtMs?: number;
}

/** Keyed by YYYY-MM-DD -> projectId -> ProjectDayFootprintEntry */
export type ProjectFootprintsMap = Record<string, Record<string, ProjectDayFootprintEntry>>;

export interface ArchivedWeekGroup {
  key: string;
  start: string;
  end: string;
  label: string;
  days: string[];
  itemCount: number;
  openTodos: number;
}
