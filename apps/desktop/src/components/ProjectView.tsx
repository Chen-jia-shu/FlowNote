import React, { useMemo, useState } from "react";
import { MAX_INDENT, type AppSettings, type NoteLine, type ProjectTask } from "../types";
import { formatOriginValue } from "../dateParser";
import { buildAutoMatrix, computeProjectStats, cycleTodoLineState } from "../projectUtils";
import { escapeHtml, getTodayYMD, hexToRgba, normalizeLineIndents, stripHtml, uid } from "../utils";
import { EditableLine } from "./EditableLine";
import { TriStateCheckbox } from "./TriStateCheckbox";
import { DoneStamp, DoneTimeStamp } from "./DoneStamp";
import { OriginStamp } from "./OriginStamp";
import { PlusIcon } from "./Icons";

interface ProjectViewProps {
  project: ProjectTask;
  settings: AppSettings;
  bgIsLight: boolean;
  headerIsLight: boolean;
  standalone?: boolean;
  onUpdateProject: (updater: (prev: ProjectTask) => ProjectTask) => void;
  onDeleteProject: (id: string) => void;
  onDetachWindow?: (id: string) => void;
  onFocusLine?: (lineId: string) => void;
}

export const ProjectView: React.FC<ProjectViewProps> = ({
  project,
  settings,
  bgIsLight,
  headerIsLight,
  standalone = false,
  onUpdateProject,
  onDeleteProject,
  onDetachWindow,
  onFocusLine
}) => {
  const [showMatrix, setShowMatrix] = useState(false);
  const [logsExpanded, setLogsExpanded] = useState(true);
  const [logDraft, setLogDraft] = useState("");
  const [collapsedParents, setCollapsedParents] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const stats = useMemo(() => computeProjectStats(project.lines), [project.lines]);
  const matrix = useMemo(() => buildAutoMatrix(project.lines), [project.lines]);

  const focusLineEl = (lineId: string, toEnd = true) => {
    window.setTimeout(() => {
      const el = document.querySelector<HTMLDivElement>(`[data-line-id="${lineId}"]`);
      if (!el) return;
      el.focus();
      if (toEnd) {
        const range = document.createRange();
        range.selectNodeContents(el);
        range.collapse(false);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }, 15);
  };

  const mutateLines = (updater: (prev: NoteLine[]) => NoteLine[]) => {
    onUpdateProject((prev) => ({
      ...prev,
      lines: normalizeLineIndents(updater(prev.lines))
    }));
  };

  const addRootTodo = () => {
    const newLine: NoteLine = {
      id: uid(),
      type: "todo",
      done: false,
      doing: false,
      html: "",
      indent: 0,
      syncVersion: 1
    };
    mutateLines((prev) => [...prev, newLine]);
    focusLineEl(newLine.id);
  };

  const getSubtreeEnd = (list: NoteLine[], idx: number): number => {
    const baseIndent = list[idx]?.indent ?? 0;
    let end = idx + 1;
    while (end < list.length) {
      if (list[end].type === "image") break;
      if ((list[end].indent ?? 0) <= baseIndent) break;
      end += 1;
    }
    return end;
  };

  const addSubtaskUnder = (parentId: string) => {
    let createdId = "";
    mutateLines((prev) => {
      const idx = prev.findIndex((l) => l.id === parentId);
      if (idx === -1) return prev;
      const parentIndent = Math.max(0, Math.min(MAX_INDENT, prev[idx].indent ?? 0));
      if (parentIndent >= MAX_INDENT) return prev;
      const insertAt = getSubtreeEnd(prev, idx);
      const child: NoteLine = {
        id: uid(),
        type: "todo",
        done: false,
        doing: false,
        html: "",
        indent: parentIndent + 1,
        syncVersion: 1
      };
      createdId = child.id;
      setCollapsedParents((cp) => ({ ...cp, [parentId]: false }));
      const next = [...prev];
      next.splice(insertAt, 0, child);
      return next;
    });
    if (createdId) focusLineEl(createdId);
  };

  const handleCycleLine = (lineId: string) => {
    const nowStamp = formatOriginValue(getTodayYMD());
    mutateLines((prev) => prev.map((l) => (l.id === lineId ? cycleTodoLineState(l, nowStamp) : l)));
  };

  const handleIndentChange = (_ymd: string, lineId: string, delta: 1 | -1) => {
    mutateLines((prev) => {
      const idx = prev.findIndex((l) => l.id === lineId);
      if (idx === -1) return prev;
      const cur = prev[idx].indent ?? 0;
      const prevIndent = idx > 0 ? (prev[idx - 1].indent ?? 0) : -1;
      const maxAllowed = prevIndent < 0 ? 0 : Math.min(MAX_INDENT, prevIndent + 1);
      const nextIndent = Math.max(0, Math.min(maxAllowed, cur + delta));
      if (nextIndent === cur) return prev;
      const diff = nextIndent - cur;
      const end = getSubtreeEnd(prev, idx);
      return prev.map((l, i) =>
        i >= idx && i < end
          ? { ...l, indent: Math.max(0, Math.min(MAX_INDENT, (l.indent ?? 0) + diff)) }
          : l
      );
    });
  };

  const handleSplitEnter = (_ymd: string, lineId: string, beforeHtml: string, afterHtml: string) => {
    let newId = "";
    mutateLines((prev) => {
      const idx = prev.findIndex((l) => l.id === lineId);
      if (idx === -1) return prev;
      const cur = prev[idx];
      const nextLine: NoteLine = {
        id: uid(),
        type: cur.type === "image" ? "todo" : cur.type,
        done: false,
        doing: false,
        html: afterHtml,
        indent: cur.indent ?? 0,
        syncVersion: 1
      };
      newId = nextLine.id;
      const next = [...prev];
      next[idx] = { ...cur, html: beforeHtml, syncVersion: (cur.syncVersion ?? 0) + 1 };
      next.splice(idx + 1, 0, nextLine);
      return next;
    });
    if (newId) focusLineEl(newId, false);
  };

  const handleBackspace = (_ymd: string, lineId: string, isEmpty: boolean, remainingHtml: string) => {
    let focusTarget: string | null = null;
    mutateLines((prev) => {
      const idx = prev.findIndex((l) => l.id === lineId);
      if (idx === -1) return prev;
      const cur = prev[idx];
      if ((cur.indent ?? 0) > 0) {
        return prev.map((l, i) => (i === idx ? { ...l, indent: (l.indent ?? 0) - 1 } : l));
      }
      if (cur.type !== "plain" && isEmpty) {
        return prev.map((l, i) => (i === idx ? { ...l, type: "plain", done: false, doing: false } : l));
      }
      if (prev.length <= 1 && isEmpty) {
        return prev;
      }
      if (idx === 0) return prev;
      const prevLine = prev[idx - 1];
      focusTarget = prevLine.id;
      const mergedHtml = (prevLine.html || "") + (remainingHtml || "");
      const next = [...prev];
      next[idx - 1] = {
        ...prevLine,
        html: mergedHtml,
        syncVersion: (prevLine.syncVersion ?? 0) + 1
      };
      next.splice(idx, 1);
      return next;
    });
    if (focusTarget) focusLineEl(focusTarget);
  };

  const handleNavigateArrow = (_ymd: string, lineId: string, dir: "up" | "down") => {
    const idx = project.lines.findIndex((l) => l.id === lineId);
    if (idx === -1) return;
    const target = project.lines[dir === "up" ? idx - 1 : idx + 1];
    if (target && target.type !== "image") {
      focusLineEl(target.id, dir === "up");
    }
  };

  const handlePasteImage = (_ymd: string, file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const imgLine: NoteLine = {
        id: uid(),
        type: "image",
        done: false,
        html: "",
        indent: 0,
        name: file.name || "screenshot.png",
        src: String(reader.result || "")
      };
      mutateLines((prev) => [...prev, imgLine]);
    };
    reader.readAsDataURL(file);
  };

  const handleAddLog = () => {
    const txt = logDraft.trim();
    if (!txt) return;
    const ts = formatOriginValue(getTodayYMD()).slice(5).replace("-", ".");
    onUpdateProject((prev) => ({
      ...prev,
      logs: [{ id: uid(), ts, text: txt }, ...prev.logs]
    }));
    setLogDraft("");
  };

  // Compute parent subtree progress & collapsed visibility
  const { parentStats, hiddenIndices } = useMemo(() => {
    const pStats = new Map<string, { total: number; todoTotal: number; todoDone: number; todoDoing: number }>();
    const hidden = new Set<number>();
    const stack: Array<{ id: string; indent: number; collapsed: boolean }> = [];

    project.lines.forEach((line, idx) => {
      if (line.type === "image") return;
      const depth = Math.max(0, Math.min(MAX_INDENT, line.indent ?? 0));
      while (stack.length > 0 && stack[stack.length - 1].indent >= depth) {
        stack.pop();
      }
      if (stack.some((a) => a.collapsed)) {
        hidden.add(idx);
      }
      for (const anc of stack) {
        const s = pStats.get(anc.id) || { total: 0, todoTotal: 0, todoDone: 0, todoDoing: 0 };
        s.total += 1;
        if (line.type === "todo") {
          s.todoTotal += 1;
          if (line.done) s.todoDone += 1;
          else if (line.doing) s.todoDoing += 1;
        }
        pStats.set(anc.id, s);
      }
      stack.push({ id: line.id, indent: depth, collapsed: Boolean(collapsedParents[line.id]) });
    });

    return { parentStats: pStats, hiddenIndices: hidden };
  }, [project.lines, collapsedParents]);

  const progressGreen = bgIsLight ? "#2d7d53" : "#5cc982";
  const runningAmber = bgIsLight ? "#b86e0c" : "#f0ad4e";

  return (
    <div className="space-y-3">
      {/* 1. Project Header Card (Title + Progress Bar + Mode Toggles) */}
      <div
        className="rounded-xl p-3 border space-y-2"
        style={{
          backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.07 : 0.12),
          borderColor: hexToRgba(settings.headerColor, bgIsLight ? 0.24 : 0.30)
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <input
            type="text"
            value={project.title}
            onChange={(e) =>
              onUpdateProject((prev) => ({ ...prev, title: e.target.value }))
            }
            placeholder="输入长期任务名称…"
            className="flex-1 min-w-0 bg-transparent font-semibold text-[15px] outline-none border-b border-transparent focus:border-current/25 pb-0.5"
          />
          <div className="flex items-center gap-1 shrink-0 font-ui text-[10.5px] select-none">
            <button
              type="button"
              onClick={() => setShowMatrix((v) => !v)}
              title="将两级大纲自动投影为状态矩阵表（点击格子可直接切换状态）"
              className={`px-2 py-0.5 rounded-md border cursor-pointer transition-colors ${
                showMatrix
                  ? "font-semibold"
                  : "border-current/20 opacity-75 hover:opacity-100"
              }`}
              style={
                showMatrix
                  ? {
                      backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.2 : 0.28),
                      borderColor: settings.headerColor
                    }
                  : undefined
              }
            >
              {showMatrix ? "▾ 矩阵速览" : "⊞ 矩阵速览"}
            </button>
            {!standalone && onDetachWindow && (
              <button
                type="button"
                onClick={() => onDetachWindow(project.id)}
                title="作为独立置顶小便签窗口弹出（也可直接把顶部标签拖出窗外）"
                className="px-1.5 py-0.5 rounded-md border border-current/20 opacity-75 hover:opacity-100 cursor-pointer"
              >
                ↗ 独立窗
              </button>
            )}
          </div>
        </div>

        {/* Overall Progress Strip */}
        <div className="space-y-1 font-ui text-[11px] select-none">
          <div className="flex items-center justify-between gap-2 opacity-75 tabular-nums">
            <span>
              立项 {project.createdAt.replace(/-/g, ".")} · 已完成 {stats.doneCount}/{stats.totalTodos}
              {stats.doingCount > 0 && (
                <span style={{ color: runningAmber }} className="ml-1.5 font-medium">
                  ● 运行中 {stats.doingCount}
                </span>
              )}
            </span>
            <span className="font-semibold">{stats.percent}%</span>
          </div>
          <div className="h-1.5 rounded-full overflow-hidden bg-current/12 flex">
            <div
              className="h-full transition-all duration-300"
              style={{ width: `${stats.percent}%`, backgroundColor: progressGreen }}
            />
            {stats.totalTodos > 0 && stats.doingCount > 0 && (
              <div
                className="h-full transition-all duration-300 opacity-80"
                style={{
                  width: `${Math.round((stats.doingCount / stats.totalTodos) * 100)}%`,
                  backgroundColor: runningAmber
                }}
              />
            )}
          </div>
        </div>

        {/* Automatic Interactive Matrix Projection (Toggleable!) */}
        {showMatrix && (
          <div className="pt-1.5 font-ui select-none">
            {matrix ? (
              <div className="rounded-lg border border-current/15 overflow-x-auto fine-scroll bg-black/[0.03]">
                <table className="w-full text-[11px] border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b border-current/12 bg-current/[0.05]">
                      <th className="text-left px-2 py-1 font-semibold">分组 / 构型</th>
                      {matrix.columns.map((col) => (
                        <th key={col} className="text-center px-1.5 py-1 font-semibold whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.rows.map((row) => (
                      <tr key={row.rowId} className="border-b last:border-b-0 border-current/8">
                        <td
                          className="px-2 py-1 font-medium whitespace-nowrap max-w-[115px] truncate"
                          title={row.fullRowTitle}
                        >
                          {row.rowLabel}
                        </td>
                        {matrix.columns.map((col) => {
                          const cell = row.cells[col];
                          if (!cell) {
                            return (
                              <td key={col} className="text-center px-1 py-1 opacity-30">
                                —
                              </td>
                            );
                          }
                          const isDone = cell.status === "done";
                          const isDoing = cell.status === "doing";
                          return (
                            <td key={col} className="text-center px-1 py-1">
                              <button
                                type="button"
                                onClick={() => handleCycleLine(cell.lineId)}
                                title={`${cell.fullText}\n（点击直接切换：未开始 → 运行中 → 已完成）`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded cursor-pointer hover:bg-current/10 transition-colors whitespace-nowrap"
                                style={{
                                  color: isDone ? progressGreen : isDoing ? runningAmber : undefined,
                                  opacity: !isDone && !isDoing ? 0.6 : 1
                                }}
                              >
                                <span>{isDone ? "●" : isDoing ? "◐" : "○"}</span>
                                <span className="text-[10px]">
                                  {isDone ? "完" : isDoing ? cell.hint || "跑" : "待"}
                                </span>
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-[11px] opacity-60 py-1.5 px-2 rounded bg-current/5">
                按「一级标题（如 结构0）→ Tab 缩进二级步骤（如 GW：99451 / BSE01：...）」书写后，此处会自动生成交互式状态矩阵表。
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Form A: 10-Level Tri-State Task Outline */}
      <div className="space-y-1">
        <div className="flex items-center justify-between px-0.5 font-ui text-[11px] select-none">
          <span className="opacity-60 font-medium">
            任务大纲（点1下勾选框=运行中 · 点2下=已完成 · 再点重置）
          </span>
          <button
            type="button"
            onClick={addRootTodo}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-current/10 opacity-75 hover:opacity-100 cursor-pointer"
          >
            <PlusIcon size={11} />
            <span>新增项</span>
          </button>
        </div>

        {project.lines.length === 0 ? (
          <button
            type="button"
            onClick={addRootTodo}
            className="w-full text-left px-3 py-2.5 rounded-lg border border-dashed border-current/20 opacity-60 hover:opacity-90 text-xs cursor-pointer"
          >
            + 点击开始记录第一条长任务步骤（支持 Tab 最高 10 级子项）…
          </button>
        ) : (
          <div className="space-y-1">
            {project.lines.map((line, idx) => {
              if (line.type === "image") {
                return (
                  <div key={line.id} className="relative group inline-block max-w-full my-1">
                    <img
                      src={line.src}
                      alt={line.name || "长任务图片"}
                      className="max-h-40 rounded-lg border border-current/15 shadow-sm"
                    />
                    <button
                      type="button"
                      onClick={() => mutateLines((prev) => prev.filter((l) => l.id !== line.id))}
                      className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 bg-black/75 text-white text-[11px] w-5 h-5 rounded-full cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                );
              }

              if (hiddenIndices.has(idx)) return null;

              const depth = Math.max(0, Math.min(MAX_INDENT, line.indent ?? 0));
              const isChild = depth > 0;
              const canAddSubtask = depth < MAX_INDENT;
              const stat = parentStats.get(line.id);
              const isCollapsed = Boolean(collapsedParents[line.id]);

              return (
                <div
                  key={line.id}
                  style={
                    isChild
                      ? {
                          marginLeft: `${depth * 14}px`,
                          fontSize: depth === 1 ? "0.94em" : "0.90em"
                        }
                      : undefined
                  }
                  className={`flex items-start gap-2 group/line ${
                    isChild ? "pl-2.5 border-l border-current/15" : ""
                  }`}
                >
                  {line.type === "todo" ? (
                    <TriStateCheckbox
                      line={line}
                      isChild={isChild}
                      accentColor={settings.headerColor}
                      accentIsLight={headerIsLight}
                      bgIsLight={bgIsLight}
                      onCycle={() => handleCycleLine(line.id)}
                    />
                  ) : line.type === "bullet" ? (
                    <span
                      onClick={() =>
                        mutateLines((prev) =>
                          prev.map((l) => (l.id === line.id ? { ...l, type: "todo" } : l))
                        )
                      }
                      title="点击可转为三态待办勾选框"
                      className={`${
                        isChild ? "mt-[0.62em] w-[4px] h-[4px] opacity-40" : "mt-[0.58em] w-[5px] h-[5px] opacity-50"
                      } rounded-full bg-current shrink-0 select-none mx-[4px] cursor-pointer`}
                    />
                  ) : (
                    <span className="w-[4px] shrink-0" />
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start gap-1.5">
                      <EditableLine
                        ymd={`proj:${project.id}`}
                        line={line}
                        placeholder={isChild ? "写一条子步骤（如目录、作业号）…" : "写一条主阶段/构型…"}
                        onFocusLine={(_y, lid) => onFocusLine?.(lid)}
                        onCommitHtml={(_y, lid, html) =>
                          mutateLines((prev) => prev.map((l) => (l.id === lid ? { ...l, html } : l)))
                        }
                        onConvertPrefix={(_y, lid, newType, cleaned) => {
                          mutateLines((prev) =>
                            prev.map((l) =>
                              l.id === lid
                                ? {
                                    ...l,
                                    type: newType,
                                    done: false,
                                    doing: false,
                                    html: escapeHtml(cleaned),
                                    syncVersion: (l.syncVersion ?? 0) + 1
                                  }
                                : l
                            )
                          );
                          focusLineEl(lid);
                        }}
                        onIndentChange={handleIndentChange}
                        onSplitEnter={handleSplitEnter}
                        onBackspaceEmptyOrStart={handleBackspace}
                        onNavigateArrow={handleNavigateArrow}
                        onPasteImage={handlePasteImage}
                      />

                      {(line.type === "todo" && (line.done || line.doing) || canAddSubtask || (stat && stat.total > 0)) && (
                        <div className="shrink-0 flex items-center gap-1 pt-[1.5px] font-ui select-none">
                          {line.type === "todo" && line.doing && !line.done && (
                            <span
                              className="inline-flex items-center gap-1 px-1.5 h-[18px] rounded-full text-[10px] font-medium leading-none"
                              style={{
                                color: runningAmber,
                                backgroundColor: bgIsLight
                                  ? "rgba(198, 122, 18, 0.13)"
                                  : "rgba(240, 173, 78, 0.18)"
                              }}
                            >
                              <span>●</span>
                              <span>运行中</span>
                            </span>
                          )}
                          {line.type === "todo" && line.done && (
                            <DoneStamp
                              styleType={settings.doneStampStyle}
                              colorKey={settings.doneStampColor}
                              bgIsLight={bgIsLight}
                              doneAt={line.doneAt}
                              dayYmd={getTodayYMD()}
                              layout={settings.doneTimeLayout}
                            />
                          )}
                          {stat && stat.total > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setCollapsedParents((prev) => ({ ...prev, [line.id]: !prev[line.id] }))
                              }
                              className="inline-flex items-center gap-0.5 text-[10.5px] leading-none px-1.5 py-0.5 rounded-full border border-current/15 opacity-60 hover:opacity-100 tabular-nums cursor-pointer"
                            >
                              <span>{isCollapsed ? "▸" : "▾"}</span>
                              <span>
                                {stat.todoTotal > 0 ? `${stat.todoDone}/${stat.todoTotal}` : `${stat.total}项`}
                              </span>
                            </button>
                          )}
                          {canAddSubtask && (
                            <button
                              type="button"
                              onClick={() => addSubtaskUnder(line.id)}
                              className="opacity-0 group-hover/line:opacity-65 hover:!opacity-100 text-[10.5px] leading-none px-1.5 py-0.5 rounded-md hover:bg-current/10 cursor-pointer transition-opacity"
                            >
                              +子项
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {(line.origin ||
                      (settings.doneTimeLayout === "subline" && line.type === "todo" && line.done && line.doneAt)) && (
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 select-none">
                        {line.origin && (
                          <OriginStamp
                            styleType={settings.originStampStyle}
                            origin={line.origin}
                            bgIsLight={bgIsLight}
                            onDismiss={() =>
                              mutateLines((prev) =>
                                prev.map((l) => (l.id === line.id ? { ...l, origin: undefined } : l))
                              )
                            }
                          />
                        )}
                        {settings.doneTimeLayout === "subline" &&
                          line.type === "todo" &&
                          line.done &&
                          line.doneAt && (
                            <DoneTimeStamp
                              doneAt={line.doneAt}
                              colorKey={settings.doneStampColor}
                              stampStyle={settings.originStampStyle}
                              bgIsLight={bgIsLight}
                            />
                          )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Form C: Collapsible Timestamped Progress Journal (进展手记) */}
      <div className="pt-2.5 border-t border-current/12 space-y-2 font-ui">
        <button
          type="button"
          onClick={() => setLogsExpanded((v) => !v)}
          className="w-full flex items-center justify-between text-[11.5px] font-semibold opacity-75 hover:opacity-100 cursor-pointer select-none"
        >
          <span>
            {logsExpanded ? "▾" : "▸"} 进展手记（{project.logs.length} 条 · 按时间沉淀过程记录）
          </span>
          <span className="text-[10px] font-normal opacity-65">{logsExpanded ? "收起" : "展开"}</span>
        </button>

        {logsExpanded && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={logDraft}
                onChange={(e) => setLogDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    e.preventDefault();
                    handleAddLog();
                  }
                }}
                placeholder="随手记一条最新进展/参数变更（回车自动打时间戳）…"
                className="flex-1 px-2.5 py-1 rounded-lg bg-current/[0.05] border border-current/15 text-xs outline-none focus:border-current/35"
              />
              <button
                type="button"
                onClick={handleAddLog}
                className="px-2.5 py-1 rounded-lg text-[11px] font-medium border border-current/20 hover:bg-current/10 cursor-pointer shrink-0"
              >
                记一笔
              </button>
            </div>

            {project.logs.length > 0 && (
              <div className="space-y-1 pl-1">
                {project.logs.map((entry) => (
                  <div
                    key={entry.id}
                    className="group/log flex items-start gap-2 text-xs py-0.5 leading-snug"
                  >
                    <span className="font-mono-code text-[10.5px] opacity-55 shrink-0 pt-[1px]">
                      {entry.ts}
                    </span>
                    <span className="flex-1 min-w-0 break-words">{entry.text}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProject((prev) => ({
                          ...prev,
                          logs: prev.logs.filter((x) => x.id !== entry.id)
                        }))
                      }
                      title="删除此条手记"
                      className="opacity-0 group-hover/log:opacity-60 hover:!opacity-100 text-[10px] px-1 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4. Quiet Project Lifecycle Footer (Archive / Delete) */}
      <div className="pt-2 border-t border-current/10 flex items-center justify-between text-[10.5px] font-ui opacity-65 select-none">
        <button
          type="button"
          onClick={() =>
            onUpdateProject((prev) => ({ ...prev, archived: !prev.archived }))
          }
          className="px-2 py-0.5 rounded border border-current/20 hover:opacity-100 cursor-pointer"
        >
          {project.archived ? "重新激活此长任务" : "✓ 标记结项收起"}
        </button>

        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="px-2 py-0.5 rounded hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
          >
            删除此长任务页
          </button>
        ) : (
          <div className="flex items-center gap-1.5">
            <span className="text-red-500 font-medium">确认删除？</span>
            <button
              type="button"
              onClick={() => onDeleteProject(project.id)}
              className="px-1.5 py-0.5 rounded bg-red-500 text-white cursor-pointer"
            >
              确定
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-1.5 py-0.5 rounded border border-current/20 cursor-pointer"
            >
              取消
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
