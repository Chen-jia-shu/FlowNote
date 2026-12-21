import React, { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { InspirationItem, NoteLine, ProjectTask } from "../types";
import {
  computeInspirationDigest,
  computeQuickRemindStamp,
  createInspirationItem,
  formatShortInspirationTitle,
  isLinkedTargetCompleted,
  parseLocalStampMs
} from "../inspirationUtils";
import {
  TOPIC_COLOR_PALETTE,
  isTopicProject,
  nowProjectStamp,
  projectUid,
  resolveTopicColor
} from "../projectUtils";
import {
  closeInspirationWindow,
  emitFocusProject,
  isTauriRuntime,
  minimizeWindow,
  saveProject,
  startNativeResize,
  toggleMaximizeWindow
} from "../storage";
import { escapeHtml, hexToRgba, normalizeLineIndents, uid } from "../utils";
import { CloseIcon, MaximizeIcon, MinimizeIcon, PinIcon, RestoreIcon } from "./Icons";

type FilterTab = "active" | "inbox" | "snoozed" | "tracked" | "done";

interface InspirationPoolPanelProps {
  open: boolean;
  standaloneWindow?: boolean;
  isMaximized?: boolean;
  items: InspirationItem[];
  projects: ProjectTask[];
  accentColor: string;
  bgIsLight: boolean;
  initialDraft?: string | null;
  onConsumeInitialDraft?: () => void;
  onChangeItems: (next: InspirationItem[]) => void;
  onMutateProject?: (projectId: string, updater: (prev: ProjectTask) => ProjectTask) => void;
  onCreateProject?: (proj: ProjectTask) => void;
  onJumpToProject?: (projectId: string, lineId?: string) => void;
  onClose: () => void;
}

export const InspirationPoolPanel: React.FC<InspirationPoolPanelProps> = ({
  open,
  standaloneWindow = false,
  isMaximized = false,
  items,
  projects,
  accentColor,
  bgIsLight,
  initialDraft,
  onConsumeInitialDraft,
  onChangeItems,
  onMutateProject,
  onCreateProject,
  onJumpToProject,
  onClose
}) => {
  const [tab, setTab] = useState<FilterTab>("active");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [draftRemind, setDraftRemind] = useState<string>("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [actionMode, setActionMode] = useState<null | "assign" | "promote" | "remind">(null);
  const [actionTargetIds, setActionTargetIds] = useState<string[]>([]);
  const [assignDest, setAssignDest] = useState<"outline" | "notes">("outline");
  const [assignSearch, setAssignSearch] = useState("");
  const [promoteKind, setPromoteKind] = useState<"topic" | "task">("task");
  const [promoteTopicId, setPromoteTopicId] = useState<string>("");
  const [promoteTitle, setPromoteTitle] = useState("");
  const [customRemindInput, setCustomRemindInput] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [pinned, setPinned] = useState<boolean>(() => {
    if (!standaloneWindow) return false;
    try {
      const saved = localStorage.getItem("flownote_inspiration_always_on_top_v1");
      if (saved !== null) return saved === "true";
    } catch {
      // ignore
    }
    return true;
  });
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const draftRef = useRef<HTMLTextAreaElement>(null);

  const flashToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!standaloneWindow || !isTauriRuntime()) return;
    void getCurrentWindow().setAlwaysOnTop(pinned).catch(() => {});
    try {
      localStorage.setItem("flownote_inspiration_always_on_top_v1", String(pinned));
    } catch {
      // ignore
    }
  }, [standaloneWindow, pinned]);

  useEffect(() => {
    if (initialDraft && initialDraft.trim()) {
      setDraft(initialDraft.trim());
      onConsumeInitialDraft?.();
      window.requestAnimationFrame(() => draftRef.current?.focus());
    }
  }, [initialDraft, onConsumeInitialDraft]);

  const projectsById = useMemo(() => {
    const map: Record<string, ProjectTask> = {};
    for (const p of projects) map[p.id] = p;
    return map;
  }, [projects]);

  const topics = useMemo(
    () => projects.filter((p) => !p.archived && isTopicProject(p)),
    [projects]
  );

  const activeTasks = useMemo(
    () => projects.filter((p) => !p.archived && !isTopicProject(p)),
    [projects]
  );

  const digest = useMemo(() => computeInspirationDigest(items, projectsById), [items, projectsById]);

  const groupedTasks = useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    const groups: Array<{ topicId: string; topicTitle: string; color?: string; tasks: ProjectTask[] }> = [];
    const byKey = new Map<string, { topicId: string; topicTitle: string; color?: string; tasks: ProjectTask[] }>();
    for (const t of activeTasks) {
      const topic = t.topicId ? projectsById[t.topicId] : undefined;
      if (q) {
        const hit =
          (t.title || "").toLowerCase().includes(q) ||
          (topic?.title || "").toLowerCase().includes(q);
        if (!hit) continue;
      }
      const key = topic ? topic.id : "__standalone__";
      let g = byKey.get(key);
      if (!g) {
        g = {
          topicId: key,
          topicTitle: topic ? topic.title || "未命名课题" : "独立长任务",
          color: topic ? resolveTopicColor(topic, accentColor) : undefined,
          tasks: []
        };
        byKey.set(key, g);
        groups.push(g);
      }
      g.tasks.push(t);
    }
    return groups;
  }, [activeTasks, projectsById, assignSearch, accentColor]);

  const nowMs = Date.now();
  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (q && !it.content.toLowerCase().includes(q) && !(it.targetProjectTitle || "").toLowerCase().includes(q)) {
        return false;
      }
      const rMs = parseLocalStampMs(it.remindAt);
      const isDue = rMs !== null && rMs <= nowMs && it.status !== "done" && it.status !== "linked";
      const targetDone = isLinkedTargetCompleted(it, projectsById);
      const isTrackedLinked = it.status === "linked" && !it.trackingDismissed && !targetDone;

      if (tab === "active") {
        return it.status === "inbox" || it.status === "snoozed" || isTrackedLinked;
      }
      if (tab === "inbox") {
        return it.status === "inbox" || isDue;
      }
      if (tab === "snoozed") {
        return it.status === "snoozed" || Boolean(it.remindAt && it.status !== "done" && it.status !== "linked");
      }
      if (tab === "tracked") {
        return isTrackedLinked;
      }
      return it.status === "done" || (it.status === "linked" && (Boolean(it.trackingDismissed) || targetDone));
    });
  }, [items, search, tab, nowMs, projectsById]);

  if (!open) return null;

  const handleAddDraft = () => {
    const txt = draft.trim();
    if (!txt) return;
    const item = createInspirationItem(txt, draftRemind || undefined);
    onChangeItems([item, ...items]);
    setDraft("");
    setDraftRemind("");
    flashToast(draftRemind ? `✓ 已记入灵感池（提醒：${draftRemind}）` : "✓ 已记入灵感池");
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const openActionModal = (mode: "assign" | "promote" | "remind", ids: string[]) => {
    if (ids.length === 0) return;
    setActionTargetIds(ids);
    setActionMode(mode);
    setAssignSearch("");
    if (mode === "promote") {
      const first = items.find((x) => x.id === ids[0]);
      setPromoteTitle(formatShortInspirationTitle(first?.content || "", 32));
      setPromoteKind("task");
      setPromoteTopicId(topics[0]?.id || "");
    } else if (mode === "remind") {
      const first = items.find((x) => x.id === ids[0]);
      setCustomRemindInput(
        first?.remindAt
          ? first.remindAt.replace(" ", "T")
          : computeQuickRemindStamp("tomorrow").replace(" ", "T")
      );
    }
  };

  const commitAssignToTask = async (targetTaskId: string) => {
    const targetTask = projectsById[targetTaskId];
    if (!targetTask || actionTargetIds.length === 0) return;
    const picked = items.filter((it) => actionTargetIds.includes(it.id));
    if (picked.length === 0) return;

    const stamp = nowProjectStamp();
    const createdLineIds = new Map<string, string>();
    const newLines: NoteLine[] = picked.map((it) => {
      const lid = uid();
      createdLineIds.set(it.id, lid);
      return {
        id: lid,
        type: "todo",
        done: false,
        doing: false,
        html: escapeHtml(it.content.replace(/\r?\n/g, " ").trim()),
        indent: 0,
        createdAt: stamp,
        syncVersion: 1
      };
    });

    const updater = (prev: ProjectTask): ProjectTask => {
      if (assignDest === "notes") {
        const block = picked.map((it) => `- ${it.content.trim()}`).join("\n");
        const nextNotes = prev.notes?.trim()
          ? `${prev.notes.trimEnd()}\n\n${block}\n`
          : `${block}\n`;
        return { ...prev, updatedAt: stamp, notes: nextNotes };
      }
      return {
        ...prev,
        updatedAt: stamp,
        lines: normalizeLineIndents([...prev.lines, ...newLines])
      };
    };

    if (onMutateProject) {
      onMutateProject(targetTaskId, updater);
    } else {
      const updated = updater(targetTask);
      await saveProject(updated);
    }

    const nextItems: InspirationItem[] = items.map((it) =>
      actionTargetIds.includes(it.id)
        ? {
            ...it,
            status: "linked",
            updatedAt: stamp,
            remindAt: undefined,
            targetProjectId: targetTask.id,
            targetProjectTitle: targetTask.title || "未命名长任务",
            targetLineId: assignDest === "outline" ? createdLineIds.get(it.id) : undefined,
            targetAction: "assign_task",
            trackingDismissed: false
          }
        : it
    );
    onChangeItems(nextItems);
    setActionMode(null);
    setSelectedIds([]);
    flashToast(`✓ 已归入「${targetTask.title || "长任务"}」（已加入近期追踪）`);
  };

  const commitPromoteNew = async () => {
    const picked = items.filter((it) => actionTargetIds.includes(it.id));
    if (picked.length === 0) return;
    const stamp = nowProjectStamp();
    const title = promoteTitle.trim() || formatShortInspirationTitle(picked[0].content, 32);
    const newId = projectUid();

    const createdLineIds = new Map<string, string>();
    const initLines: NoteLine[] =
      picked.length === 1 && picked[0].content.trim() === title
        ? [{ id: uid(), type: "todo", done: false, doing: false, html: "", indent: 0, syncVersion: 1 }]
        : picked.map((it) => {
            const lid = uid();
            createdLineIds.set(it.id, lid);
            return {
              id: lid,
              type: "todo",
              done: false,
              doing: false,
              html: escapeHtml(it.content.replace(/\r?\n/g, " ").trim()),
              indent: 0,
              createdAt: stamp,
              syncVersion: 1
            };
          });

    const newProj: ProjectTask =
      promoteKind === "topic"
        ? {
            id: newId,
            title,
            kind: "topic",
            color: TOPIC_COLOR_PALETTE[topics.length % TOPIC_COLOR_PALETTE.length].hex,
            createdAt: stamp,
            updatedAt: stamp,
            archived: false,
            lines: normalizeLineIndents(initLines),
            logs: [],
            notes: picked.map((it) => `- ${it.content.trim()}`).join("\n") + "\n"
          }
        : {
            id: newId,
            title,
            kind: "task",
            topicId: promoteTopicId || undefined,
            createdAt: stamp,
            updatedAt: stamp,
            archived: false,
            lines: normalizeLineIndents(initLines),
            logs: [],
            notes: ""
          };

    if (onCreateProject) {
      onCreateProject(newProj);
    } else {
      await saveProject(newProj);
    }

    const nextItems: InspirationItem[] = items.map((it) =>
      actionTargetIds.includes(it.id)
        ? {
            ...it,
            status: "linked",
            updatedAt: stamp,
            remindAt: undefined,
            targetProjectId: newId,
            targetProjectTitle: title,
            targetLineId: createdLineIds.get(it.id),
            targetAction: promoteKind === "topic" ? "create_topic" : "create_task",
            trackingDismissed: false
          }
        : it
    );
    onChangeItems(nextItems);
    setActionMode(null);
    setSelectedIds([]);
    flashToast(
      promoteKind === "topic"
        ? `✓ 已单开新课题「${title}」（已加入近期追踪）`
        : `✓ 已新建长任务「${title}」（已加入近期追踪）`
    );
  };

  const commitReminder = (stampStr: string) => {
    const clean = stampStr.trim().replace("T", " ").slice(0, 16);
    if (!parseLocalStampMs(clean)) {
      flashToast("请选择有效的提醒时间");
      return;
    }
    const stamp = nowProjectStamp();
    const nextItems: InspirationItem[] = items.map((it) =>
      actionTargetIds.includes(it.id)
        ? {
            ...it,
            status: "snoozed",
            remindAt: clean,
            remindedAt: undefined,
            updatedAt: stamp
          }
        : it
    );
    onChangeItems(nextItems);
    setActionMode(null);
    setSelectedIds([]);
    flashToast(`⏰ 已设提醒：${clean}`);
  };

  const handleDismissTracking = (id: string) => {
    const stamp = nowProjectStamp();
    onChangeItems(
      items.map((it) =>
        it.id === id ? { ...it, trackingDismissed: true, updatedAt: stamp } : it
      )
    );
    flashToast("✓ 已移出每日提醒追踪");
  };

  const handleMarkDone = (id: string) => {
    const stamp = nowProjectStamp();
    onChangeItems(
      items.map((it) =>
        it.id === id
          ? { ...it, status: it.status === "done" ? "inbox" : "done", remindAt: undefined, updatedAt: stamp }
          : it
      )
    );
  };

  const handleDelete = (id: string) => {
    onChangeItems(items.filter((it) => it.id !== id));
    setSelectedIds((prev) => prev.filter((x) => x !== id));
  };

  const handleJump = (item: InspirationItem) => {
    if (!item.targetProjectId) return;
    if (onJumpToProject) {
      onJumpToProject(item.targetProjectId, item.targetLineId);
    } else if (isTauriRuntime()) {
      void emitFocusProject(item.targetProjectId, item.targetLineId);
    }
  };

  const surfaceBg = bgIsLight
    ? standaloneWindow
      ? "rgba(252, 250, 245, 0.988)"
      : "rgba(252, 250, 245, 0.97)"
    : standaloneWindow
      ? "rgba(24, 28, 35, 0.988)"
      : "rgba(24, 28, 35, 0.97)";
  const cardBg = bgIsLight ? "rgba(255, 255, 255, 0.84)" : "rgba(255, 255, 255, 0.05)";
  const borderCol = bgIsLight ? "rgba(0,0,0,0.11)" : "rgba(255,255,255,0.13)";
  const textCol = bgIsLight ? "#222428" : "#ebe9e4";

  const handleHeaderNativeMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    if (!standaloneWindow || !isTauriRuntime()) return;
    if (e.button !== 0 || e.detail !== 1) return;
    if ((e.target as HTMLElement | null)?.closest("button, input, textarea, a")) return;
    void getCurrentWindow().startDragging().catch(() => {});
  };

  const handleNativeResizeMouseDown = (
    e: React.MouseEvent<HTMLDivElement>,
    dir: "North" | "South" | "East" | "West" | "NorthWest" | "NorthEast" | "SouthWest" | "SouthEast"
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    void startNativeResize(dir).catch(() => {});
  };

  const handleClosePanel = () => {
    if (standaloneWindow && isTauriRuntime()) {
      void closeInspirationWindow().catch(() => {
        void getCurrentWindow().hide().catch(() => {});
      });
    } else {
      onClose();
    }
  };

  const panelInner = (
    <div
      className={`flex flex-col overflow-hidden font-ui select-text ${
        standaloneWindow
          ? `relative w-screen h-screen ${isMaximized ? "rounded-none" : "rounded-2xl"}`
          : "w-[440px] max-w-[calc(100vw-24px)] h-[580px] max-h-[calc(100vh-36px)] rounded-2xl shadow-2xl"
      }`}
      style={
        standaloneWindow
          ? {
              backgroundColor: surfaceBg,
              color: textCol,
              border: isMaximized ? "none" : `1px solid ${hexToRgba(accentColor, 0.36)}`
            }
          : {
              backgroundColor: surfaceBg,
              color: textCol,
              border: `1px solid ${borderCol}`,
              boxShadow: bgIsLight
                ? "0 14px 36px rgba(15,23,42,0.18)"
                : "0 18px 44px rgba(0,0,0,0.55)",
              backdropFilter: "blur(22px)",
              WebkitBackdropFilter: "blur(22px)"
            }
      }
    >
      {/* 8-way Native Resize Handles for standalone window */}
      {standaloneWindow && isTauriRuntime() && !isMaximized && (
        <>
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "North")} className="absolute top-0 left-3 right-3 h-1.5 z-50 cursor-ns-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "South")} className="absolute bottom-0 left-3 right-3 h-1.5 z-50 cursor-ns-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "West")} className="absolute top-3 bottom-3 left-0 w-1.5 z-50 cursor-ew-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "East")} className="absolute top-3 bottom-3 right-0 w-1.5 z-50 cursor-ew-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "NorthWest")} className="absolute top-0 left-0 w-3.5 h-3.5 z-50 cursor-nwse-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "NorthEast")} className="absolute top-0 right-0 w-3.5 h-3.5 z-50 cursor-nesw-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "SouthWest")} className="absolute bottom-0 left-0 w-3.5 h-3.5 z-50 cursor-nesw-resize" />
          <div onMouseDown={(e) => handleNativeResizeMouseDown(e, "SouthEast")} className="absolute bottom-0 right-0 w-3.5 h-3.5 z-50 cursor-nwse-resize" />
        </>
      )}

      {/* Draggable Header */}
      <header
        data-tauri-drag-region={standaloneWindow ? true : undefined}
        onMouseDown={handleHeaderNativeMouseDown}
        onDoubleClick={
          standaloneWindow && isTauriRuntime()
            ? () => void toggleMaximizeWindow("inspiration")
            : undefined
        }
        title={standaloneWindow ? "按住标题栏可跨屏自由拖动 · 双击放大/还原" : undefined}
        className={`h-9 px-3 flex items-center justify-between gap-2 shrink-0 select-none border-b ${
          standaloneWindow ? "cursor-move" : ""
        }`}
        style={{
          background: `linear-gradient(135deg, ${hexToRgba(accentColor, bgIsLight ? 0.14 : 0.28)}, ${hexToRgba(accentColor, bgIsLight ? 0.05 : 0.14)})`,
          borderColor: borderCol
        }}
      >
        <div
          data-tauri-drag-region={standaloneWindow ? true : undefined}
          className="flex items-center gap-1.5 min-w-0 flex-1"
        >
          <span
            data-tauri-drag-region={standaloneWindow ? true : undefined}
            className="opacity-45 text-[0.625rem]"
          >
            ⋮⋮
          </span>
          <span
            data-tauri-drag-region={standaloneWindow ? true : undefined}
            className="text-sm"
            style={{ color: accentColor }}
          >
            ✦
          </span>
          <span
            data-tauri-drag-region={standaloneWindow ? true : undefined}
            className="text-xs font-semibold truncate"
          >
            灵感池 Inspiration Pool
          </span>
          {digest.totalActiveCount > 0 && (
            <span
              data-tauri-drag-region={standaloneWindow ? true : undefined}
              className="text-[0.625rem] px-1.5 py-[1px] rounded-full font-semibold tabular-nums"
              style={{
                backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.16 : 0.3),
                color: accentColor
              }}
            >
              {digest.totalActiveCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {standaloneWindow && isTauriRuntime() && (
            <>
              <button
                type="button"
                onClick={() => {
                  setPinned((v) => {
                    const next = !v;
                    flashToast(next ? "已开启窗口置顶" : "已取消窗口置顶");
                    return next;
                  });
                }}
                title={pinned ? "当前：始终置顶（点击取消）" : "当前：未置顶（点击置顶）"}
                className="icon-btn w-6 h-6"
                style={{ opacity: pinned ? 1 : 0.45 }}
              >
                <PinIcon size={12} />
              </button>
              <button
                type="button"
                onClick={() => void minimizeWindow("inspiration")}
                title="最小化灵感池"
                className="icon-btn w-6 h-6"
              >
                <MinimizeIcon size={11} />
              </button>
              <button
                type="button"
                onClick={() => void toggleMaximizeWindow("inspiration")}
                title={isMaximized ? "还原窗口大小" : "最大化灵感池"}
                className="icon-btn w-6 h-6"
              >
                {isMaximized ? <RestoreIcon size={11} /> : <MaximizeIcon size={11} />}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleClosePanel}
            title="关闭灵感池（数据已自动保存）"
            className="icon-btn w-6 h-6"
          >
            <CloseIcon size={12} />
          </button>
        </div>
      </header>

      {/* Quick Capture Box */}
      <div className="p-2.5 border-b space-y-1.5 shrink-0" style={{ borderColor: borderCol }}>
        <textarea
          ref={draftRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              handleAddDraft();
            }
          }}
          rows={2}
          placeholder="随手记下一个零碎想法、临时交代的小事或待归属灵感…（Ctrl+Enter 入池）"
          className="w-full rounded-xl border px-2.5 py-1.5 text-[0.75rem] leading-relaxed bg-transparent outline-none resize-none fine-scroll"
          style={{ borderColor: borderCol }}
        />
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[0.65625rem]">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "2h", label: "2h后" },
                { id: "tonight", label: "今晚" },
                { id: "tomorrow", label: "明早" }
              ] as const
            ).map((p) => {
              const stamp = computeQuickRemindStamp(p.id);
              const active = draftRemind === stamp;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setDraftRemind((cur) => (cur === stamp ? "" : stamp))}
                  className="px-1.5 py-0.5 rounded-md border cursor-pointer transition-colors"
                  style={
                    active
                      ? {
                          borderColor: hexToRgba(accentColor, 0.6),
                          backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.14 : 0.26),
                          color: accentColor,
                          fontWeight: 600
                        }
                      : { borderColor: borderCol, opacity: 0.72 }
                  }
                >
                  ⏰ {p.label}
                </button>
              );
            })}
            {draftRemind && (
              <span className="font-mono-code opacity-65 text-[0.6rem]">{draftRemind.slice(5)}</span>
            )}
          </div>
          <button
            type="button"
            onClick={handleAddDraft}
            disabled={!draft.trim()}
            className="px-2.5 py-1 rounded-lg text-white text-[0.6875rem] font-semibold cursor-pointer disabled:opacity-40 transition-opacity"
            style={{ backgroundColor: accentColor }}
          >
            + 记入灵感池
          </button>
        </div>
      </div>

      {/* Filter Tabs + Search */}
      <div className="px-2.5 pt-2 pb-1.5 space-y-1.5 shrink-0 border-b" style={{ borderColor: borderCol }}>
        <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar text-[0.65625rem]">
          {(
            [
              { id: "active", label: `全部待办(${digest.totalActiveCount})` },
              { id: "inbox", label: `未确认(${digest.inboxItems.length + digest.dueItems.length})` },
              { id: "snoozed", label: "定时备忘" },
              { id: "tracked", label: `近期追踪(${digest.trackedLinkedItems.length})` },
              { id: "done", label: "已消化" }
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setSelectedIds([]);
              }}
              className="px-1.5 py-1 rounded-lg whitespace-nowrap cursor-pointer transition-colors"
              style={
                tab === t.id
                  ? {
                      backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.16 : 0.28),
                      color: accentColor,
                      fontWeight: 600
                    }
                  : { opacity: 0.72 }
              }
            >
              {t.label}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="搜索灵感或关联长任务…"
          className="w-full px-2.5 py-1 rounded-lg border text-[0.6875rem] bg-transparent outline-none"
          style={{ borderColor: borderCol }}
        />
      </div>

      {/* Batch Selection Toolbar */}
      {selectedIds.length > 0 && (
        <div
          className="px-2.5 py-1.5 border-b flex flex-wrap items-center gap-1.5 text-[0.65625rem] shrink-0"
          style={{
            backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.09 : 0.18),
            borderColor: borderCol
          }}
        >
          <span className="font-semibold">已选 {selectedIds.length} 项</span>
          <button
            type="button"
            onClick={() => openActionModal("assign", selectedIds)}
            className="px-2 py-0.5 rounded-md text-white font-medium cursor-pointer"
            style={{ backgroundColor: accentColor }}
          >
            → 归入长任务
          </button>
          <button
            type="button"
            onClick={() => openActionModal("promote", selectedIds)}
            className="px-2 py-0.5 rounded-md border border-current/20 hover:bg-current/10 cursor-pointer"
          >
            ＋ 单开课题/长任务
          </button>
          <button
            type="button"
            onClick={() => openActionModal("remind", selectedIds)}
            className="px-2 py-0.5 rounded-md border border-current/20 hover:bg-current/10 cursor-pointer"
          >
            ⏰ 设提醒
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="ml-auto opacity-70 hover:opacity-100 cursor-pointer px-1"
          >
            取消
          </button>
        </div>
      )}

      {/* Main Item List */}
      <div className="flex-1 min-h-0 overflow-y-auto fine-scroll p-2.5 space-y-2">
        {visibleItems.length === 0 ? (
          <div className="text-center py-10 text-xs opacity-50 space-y-1">
            <div>当前分类下暂无灵感备忘</div>
            <div className="text-[0.65625rem]">随时在上方输入框记下零碎想法或临时事项</div>
          </div>
        ) : (
          visibleItems.map((it) => {
            const checked = selectedIds.includes(it.id);
            const rMs = parseLocalStampMs(it.remindAt);
            const isDue = rMs !== null && rMs <= nowMs && it.status !== "done" && it.status !== "linked";
            const targetDone = isLinkedTargetCompleted(it, projectsById);
            const isTracked = it.status === "linked" && !it.trackingDismissed && !targetDone;

            return (
              <div
                key={it.id}
                className="rounded-xl border p-2.5 space-y-1.5 transition-colors"
                style={{
                  backgroundColor: cardBg,
                  borderColor: checked
                    ? hexToRgba(accentColor, 0.55)
                    : isDue
                      ? "rgba(217,130,24,0.55)"
                      : borderCol
                }}
              >
                <div className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelect(it.id)}
                    className="mt-0.5 accent-current cursor-pointer shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    {editingId === it.id ? (
                      <div className="space-y-1">
                        <textarea
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          rows={2}
                          autoFocus
                          className="w-full rounded-lg border px-2 py-1 text-[0.75rem] bg-transparent outline-none resize-none"
                          style={{ borderColor: hexToRgba(accentColor, 0.5) }}
                        />
                        <div className="flex items-center gap-1.5 text-[0.625rem]">
                          <button
                            type="button"
                            onClick={() => {
                              const clean = editingText.trim();
                              if (clean) {
                                onChangeItems(
                                  items.map((x) =>
                                    x.id === it.id
                                      ? { ...x, content: clean, updatedAt: nowProjectStamp() }
                                      : x
                                  )
                                );
                              }
                              setEditingId(null);
                            }}
                            className="px-2 py-0.5 rounded text-white font-semibold cursor-pointer"
                            style={{ backgroundColor: accentColor }}
                          >
                            保存
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-1.5 py-0.5 rounded border border-current/20 opacity-75 cursor-pointer"
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        onDoubleClick={() => {
                          setEditingId(it.id);
                          setEditingText(it.content);
                        }}
                        title="双击编辑内容"
                        className={`text-[0.78125rem] leading-relaxed whitespace-pre-wrap break-words ${
                          it.status === "done" ? "opacity-55" : ""
                        }`}
                      >
                        {it.content}
                      </div>
                    )}

                    {/* Status & Metadata Badges */}
                    <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[0.625rem]">
                      <span className="opacity-45 font-mono-code">{it.createdAt.slice(5, 16)}</span>
                      {it.remindAt && it.status !== "done" && it.status !== "linked" && (
                        <span
                          className="px-1.5 py-[1px] rounded-full font-medium"
                          style={{
                            backgroundColor: isDue
                              ? "rgba(217,130,24,0.18)"
                              : "rgba(91,110,225,0.14)",
                            color: isDue ? "#d98218" : "#5b6ee1"
                          }}
                        >
                          {isDue ? "⏰ 已到期" : "⏰ 提醒"} {it.remindAt.slice(5)}
                        </span>
                      )}
                      {it.status === "linked" && it.targetProjectId && (
                        <button
                          type="button"
                          onClick={() => handleJump(it)}
                          className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded-full font-medium cursor-pointer hover:opacity-100"
                          style={{
                            backgroundColor: "rgba(31,157,85,0.14)",
                            color: "#1f9d55"
                          }}
                        >
                          <span>
                            {it.targetAction === "create_topic"
                              ? "↗ 新课题："
                              : it.targetAction === "create_task"
                                ? "↗ 新长任务："
                                : "↗ 已归入："}
                            {it.targetProjectTitle || "查看目标"}
                          </span>
                        </button>
                      )}
                      {targetDone && it.status === "linked" && (
                        <span className="px-1.5 py-[1px] rounded-full bg-current/10 opacity-65">
                          目标已完成（自动免打扰）
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Per-item Action Row */}
                <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-current/8 text-[0.625rem] select-none">
                  {it.status !== "linked" && it.status !== "done" && (
                    <>
                      <button
                        type="button"
                        onClick={() => openActionModal("assign", [it.id])}
                        className="px-1.5 py-0.5 rounded hover:bg-current/10 cursor-pointer font-medium"
                        style={{ color: accentColor }}
                      >
                        → 归入长任务
                      </button>
                      <button
                        type="button"
                        onClick={() => openActionModal("promote", [it.id])}
                        className="px-1.5 py-0.5 rounded hover:bg-current/10 cursor-pointer opacity-80 hover:opacity-100"
                      >
                        ＋ 单开课题/任务
                      </button>
                      <button
                        type="button"
                        onClick={() => openActionModal("remind", [it.id])}
                        className="px-1.5 py-0.5 rounded hover:bg-current/10 cursor-pointer opacity-80 hover:opacity-100"
                      >
                        ⏰ 设提醒
                      </button>
                    </>
                  )}
                  {isTracked && (
                    <button
                      type="button"
                      onClick={() => handleDismissTracking(it.id)}
                      className="px-1.5 py-0.5 rounded hover:bg-current/10 cursor-pointer font-medium"
                      style={{ color: "#1f9d55" }}
                    >
                      ✓ 已知晓 / 不再提醒
                    </button>
                  )}
                  <span className="ml-auto inline-flex items-center gap-1">
                    {it.status !== "linked" && (
                      <button
                        type="button"
                        onClick={() => handleMarkDone(it.id)}
                        className="px-1.5 py-0.5 rounded hover:bg-current/10 cursor-pointer opacity-70 hover:opacity-100"
                      >
                        {it.status === "done" ? "还原" : "✓ 已消化"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(it.id)}
                      className="px-1 py-0.5 rounded hover:bg-[#d64545]/12 hover:text-[#d64545] cursor-pointer opacity-60 hover:opacity-100"
                    >
                      删除
                    </button>
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Inline Action Sheet Overlay (Assign / Promote / Remind) */}
      {actionMode && (
        <div
          className="absolute inset-0 z-30 flex items-end justify-center p-2.5"
          style={{ backgroundColor: bgIsLight ? "rgba(15,23,42,0.22)" : "rgba(0,0,0,0.52)" }}
          onClick={() => setActionMode(null)}
        >
          <div
            className="w-full rounded-2xl border p-3 space-y-2.5 shadow-2xl max-h-[82%] flex flex-col"
            style={{
              backgroundColor: bgIsLight ? "#fdfcf8" : "#1e222b",
              borderColor: hexToRgba(accentColor, 0.42)
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>
                {actionMode === "assign"
                  ? `→ 归入现有长任务（${actionTargetIds.length} 项）`
                  : actionMode === "promote"
                    ? `＋ 升格新建课题 / 长任务（${actionTargetIds.length} 项）`
                    : `⏰ 自定义下次提醒时间（${actionTargetIds.length} 项）`}
              </span>
              <button
                type="button"
                onClick={() => setActionMode(null)}
                className="opacity-65 hover:opacity-100 cursor-pointer px-1"
              >
                ✕
              </button>
            </div>

            {actionMode === "assign" && (
              <>
                <div className="flex items-center gap-1.5 text-[0.65625rem]">
                  <span className="opacity-65">写入位置：</span>
                  {(
                    [
                      { id: "outline", label: "任务大纲（待办项）" },
                      { id: "notes", label: "任务笔记末尾" }
                    ] as const
                  ).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => setAssignDest(d.id)}
                      className="px-2 py-0.5 rounded-md border cursor-pointer"
                      style={
                        assignDest === d.id
                          ? {
                              borderColor: hexToRgba(accentColor, 0.6),
                              backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.14 : 0.25),
                              color: accentColor,
                              fontWeight: 600
                            }
                          : { borderColor: borderCol, opacity: 0.72 }
                      }
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={assignSearch}
                  onChange={(e) => setAssignSearch(e.target.value)}
                  placeholder="搜索目标课题或长任务…"
                  className="w-full px-2.5 py-1 rounded-lg border text-[0.71875rem] bg-transparent outline-none"
                  style={{ borderColor: borderCol }}
                />
                <div className="flex-1 min-h-0 overflow-y-auto fine-scroll space-y-1.5">
                  {groupedTasks.map((grp) => (
                    <div key={grp.topicId} className="space-y-0.5">
                      <div className="flex items-center gap-1.5 px-1.5 pt-1 text-[0.625rem] font-semibold opacity-65">
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: grp.color || accentColor }}
                        />
                        <span>{grp.topicTitle}</span>
                      </div>
                      {grp.tasks.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => void commitAssignToTask(t.id)}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg text-[0.75rem] hover:bg-current/10 cursor-pointer flex items-center justify-between gap-2"
                        >
                          <span className="truncate font-medium">→ {t.title || "未命名长任务"}</span>
                        </button>
                      ))}
                    </div>
                  ))}
                  {groupedTasks.length === 0 && (
                    <div className="text-center text-xs opacity-50 py-4">暂无可选长任务</div>
                  )}
                </div>
              </>
            )}

            {actionMode === "promote" && (
              <div className="space-y-2.5 text-[0.71875rem]">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPromoteKind("task")}
                    className="py-1.5 px-2 rounded-lg border text-left cursor-pointer"
                    style={
                      promoteKind === "task"
                        ? {
                            borderColor: hexToRgba(accentColor, 0.65),
                            backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.14 : 0.24),
                            fontWeight: 600
                          }
                        : { borderColor: borderCol, opacity: 0.75 }
                    }
                  >
                    <div>新建长任务</div>
                    <div className="text-[0.6rem] opacity-65">可选归属到指定课题</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPromoteKind("topic")}
                    className="py-1.5 px-2 rounded-lg border text-left cursor-pointer"
                    style={
                      promoteKind === "topic"
                        ? {
                            borderColor: hexToRgba(accentColor, 0.65),
                            backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.14 : 0.24),
                            fontWeight: 600
                          }
                        : { borderColor: borderCol, opacity: 0.75 }
                    }
                  >
                    <div>单开独立课题</div>
                    <div className="text-[0.6rem] opacity-65">作为顶层新课题容器</div>
                  </button>
                </div>

                {promoteKind === "task" && (
                  <div className="space-y-1">
                    <div className="text-[0.65625rem] opacity-70">归属课题（可选）：</div>
                    <select
                      value={promoteTopicId}
                      onChange={(e) => setPromoteTopicId(e.target.value)}
                      className="w-full px-2 py-1 rounded-lg border text-[0.71875rem] bg-transparent outline-none"
                      style={{ borderColor: borderCol }}
                    >
                      <option value="">不归属课题（独立长任务）</option>
                      {topics.map((tp) => (
                        <option key={tp.id} value={tp.id}>
                          {tp.title || "未命名课题"}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-1">
                  <div className="text-[0.65625rem] opacity-70">
                    {promoteKind === "topic" ? "新课题名称：" : "新长任务名称："}
                  </div>
                  <input
                    type="text"
                    value={promoteTitle}
                    onChange={(e) => setPromoteTitle(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border text-[0.75rem] bg-transparent outline-none"
                    style={{ borderColor: borderCol }}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => void commitPromoteNew()}
                  className="w-full py-1.5 rounded-xl text-white font-semibold cursor-pointer"
                  style={{ backgroundColor: accentColor }}
                >
                  {promoteKind === "topic" ? "✓ 创建新课题并加入追踪" : "✓ 创建长任务并加入追踪"}
                </button>
              </div>
            )}

            {actionMode === "remind" && (
              <div className="space-y-2.5 text-[0.71875rem]">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "2h", label: "2 小时后" },
                      { id: "tonight", label: "今晚 20:00" },
                      { id: "tomorrow", label: "明早 09:00" },
                      { id: "3d", label: "3 天后" },
                      { id: "next_mon", label: "下周一 09:00" }
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => commitReminder(computeQuickRemindStamp(p.id))}
                      className="px-2.5 py-1 rounded-lg border hover:bg-current/10 cursor-pointer"
                      style={{ borderColor: borderCol }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 pt-1 border-t border-current/10">
                  <input
                    type="datetime-local"
                    value={customRemindInput}
                    onChange={(e) => setCustomRemindInput(e.target.value)}
                    className="flex-1 px-2 py-1 rounded-lg border bg-transparent text-[0.71875rem] font-mono-code outline-none"
                    style={{ borderColor: borderCol }}
                  />
                  <button
                    type="button"
                    onClick={() => commitReminder(customRemindInput)}
                    className="px-3 py-1 rounded-lg text-white font-semibold cursor-pointer"
                    style={{ backgroundColor: accentColor }}
                  >
                    确定
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer Toast */}
      {toast && (
        <div
          className="px-3 py-1.5 text-[0.6875rem] font-medium text-center border-t shrink-0"
          style={{
            backgroundColor: hexToRgba(accentColor, bgIsLight ? 0.1 : 0.2),
            borderColor: borderCol,
            color: accentColor
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );

  if (standaloneWindow) {
    return panelInner;
  }

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4"
      style={{ backgroundColor: bgIsLight ? "rgba(15,23,42,0.22)" : "rgba(0,0,0,0.48)" }}
      onClick={onClose}
    >
      <div onClick={(e) => e.stopPropagation()}>{panelInner}</div>
    </div>
  );
};
