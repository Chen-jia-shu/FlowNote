import React, { useMemo, useState } from "react";
import type { ArchivedWeekGroup, NoteLine } from "../types";
import { WEEKDAYS_FULL, WEEKDAYS_SHORT, dayHasContent, parseYMD, shortMD, stripHtml } from "../utils";
import { CloseIcon } from "./Icons";

interface ExportModalProps {
  todayYMD: string;
  currentWeekDates: string[];
  archivedWeeks: ArchivedWeekGroup[];
  notes: Record<string, NoteLine[]>;
  onClose: () => void;
}

interface ExportGroup {
  key: string;
  label: string;
  days: string[];
}

export const ExportModal: React.FC<ExportModalProps> = ({
  todayYMD,
  currentWeekDates,
  archivedWeeks,
  notes,
  onClose
}) => {
  const groups = useMemo<ExportGroup[]>(() => {
    const list: ExportGroup[] = [];
    const curDays = currentWeekDates.filter((d) => dayHasContent(notes[d]));
    if (curDays.length > 0) {
      list.push({
        key: "current",
        label: `当前周 (${shortMD(currentWeekDates[0])} - ${shortMD(currentWeekDates[6])})`,
        days: curDays
      });
    }
    archivedWeeks.forEach((g) => {
      list.push({ key: g.key, label: g.label, days: g.days });
    });
    return list;
  }, [currentWeekDates, archivedWeeks, notes]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    const init = new Set<string>();
    const cur = groups.find((g) => g.key === "current");
    cur?.days.forEach((d) => {
      (notes[d] || []).forEach((l) => {
        if (l.type === "image" || stripHtml(l.html) !== "") init.add(l.id);
      });
    });
    return init;
  });

  const [copied, setCopied] = useState(false);

  const selectPreset = (preset: "all" | "current" | "todos" | "none") => {
    const next = new Set<string>();
    if (preset !== "none") {
      groups.forEach((g) => {
        if (preset === "current" && g.key !== "current") return;
        g.days.forEach((d) => {
          (notes[d] || []).forEach((l) => {
            if (l.type !== "image" && stripHtml(l.html) === "") return;
            if (preset === "todos" && l.type !== "todo") return;
            next.add(l.id);
          });
        });
      });
    }
    setSelectedIds(next);
  };

  const toggleLine = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleDay = (ymd: string) => {
    const ids = (notes[ymd] || [])
      .filter((l) => l.type === "image" || stripHtml(l.html) !== "")
      .map((l) => l.id);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const all = ids.every((id) => next.has(id));
      ids.forEach((id) => (all ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  const toggleGroup = (g: ExportGroup) => {
    const ids: string[] = [];
    g.days.forEach((d) => {
      (notes[d] || []).forEach((l) => {
        if (l.type === "image" || stripHtml(l.html) !== "") ids.push(l.id);
      });
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const all = ids.every((id) => next.has(id));
      ids.forEach((id) => (all ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  const markdown = useMemo(() => {
    const out: string[] = [];
    groups.forEach((g) => {
      const dayBlocks: string[] = [];
      g.days.forEach((d) => {
        const picked = (notes[d] || []).filter((l) => selectedIds.has(l.id));
        if (picked.length === 0) return;
        const wd = WEEKDAYS_FULL[parseYMD(d).getDay()];
        const linesMd = picked.map((l) => {
          if (l.type === "image") return `![${l.name || "image"}](assets/${l.name || "image.png"})`;
          const prefix = "  ".repeat(Math.max(0, Math.min(9, l.indent ?? 0)));
          const txt = stripHtml(l.html);
          if (l.type === "todo") return `${prefix}- [${l.done ? "x" : " "}] ${txt}`;
          if (l.type === "bullet") return `${prefix}- ${txt}`;
          return `${prefix}${txt}`;
        });
        dayBlocks.push(`### ${d} ${wd}\n${linesMd.join("\n")}`);
      });
      if (dayBlocks.length > 0) {
        out.push(`## ${g.label}\n\n${dayBlocks.join("\n\n")}`);
      }
    });
    return out.join("\n\n---\n\n");
  }, [groups, notes, selectedIds]);

  const handleCopy = async () => {
    if (!markdown) return;
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    if (!markdown) return;
    const blob = new Blob([markdown + "\n"], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `FlowNote_${todayYMD}_export.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 font-ui"
      style={{ background: "rgba(0,0,0,0.62)", backdropFilter: "blur(6px)" }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[680px] max-h-[88vh] rounded-2xl border border-white/15 bg-[#1d1f23] text-[#f0f2f4] shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between px-4 py-3 bg-white/4 border-b border-white/10">
          <div>
            <h2 className="text-sm font-semibold m-0">导出为 Markdown (.md)</h2>
            <p className="text-[11px] text-white/55 m-0 mt-0.5">支持按周、按天或按单条精细选择导出</p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn w-7 h-7 text-white/65">
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-white/10 text-xs">
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => selectPreset("all")} className="px-2 py-1 rounded-md bg-white/8 hover:bg-white/14 border border-white/10 cursor-pointer">全选</button>
            <button type="button" onClick={() => selectPreset("current")} className="px-2 py-1 rounded-md bg-white/8 hover:bg-white/14 border border-white/10 cursor-pointer">仅本周</button>
            <button type="button" onClick={() => selectPreset("todos")} className="px-2 py-1 rounded-md bg-white/8 hover:bg-white/14 border border-white/10 cursor-pointer">仅待办</button>
            <button type="button" onClick={() => selectPreset("none")} className="px-2 py-1 rounded-md bg-white/8 hover:bg-white/14 border border-white/10 cursor-pointer">清空</button>
          </div>
          <span className="text-[11px] text-white/55 tabular-nums">已选 {selectedIds.size} 条</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 flex-1 min-h-0 overflow-hidden">
          <div className="p-3.5 overflow-y-auto fine-scroll space-y-2.5 border-b sm:border-b-0 sm:border-r border-white/10 text-xs">
            {groups.length === 0 ? (
              <div className="text-center text-white/45 py-8">暂无可导出的便签内容</div>
            ) : (
              groups.map((g) => {
                const gIds: string[] = [];
                g.days.forEach((d) =>
                  (notes[d] || []).forEach((l) => {
                    if (l.type === "image" || stripHtml(l.html) !== "") gIds.push(l.id);
                  })
                );
                const gChecked = gIds.length > 0 && gIds.every((id) => selectedIds.has(id));
                return (
                  <div key={g.key} className="rounded-lg border border-white/10 bg-white/4 p-2.5 space-y-2">
                    <label className="flex items-center gap-2 font-semibold cursor-pointer">
                      <input type="checkbox" checked={gChecked} onChange={() => toggleGroup(g)} />
                      <span>{g.label}</span>
                    </label>
                    <div className="pl-4 space-y-2">
                      {g.days.map((d) => {
                        const valid = (notes[d] || []).filter((l) => l.type === "image" || stripHtml(l.html) !== "");
                        const dChecked = valid.every((l) => selectedIds.has(l.id));
                        return (
                          <div key={d} className="space-y-1">
                            <label className="flex items-center gap-2 text-white/65 font-medium cursor-pointer">
                              <input type="checkbox" checked={dChecked} onChange={() => toggleDay(d)} />
                              <span className="tabular-nums">
                                {d} {WEEKDAYS_SHORT[parseYMD(d).getDay()]}
                              </span>
                            </label>
                            <div className="pl-5 space-y-1">
                              {valid.map((l) => {
                                const depth = Math.max(0, Math.min(9, l.indent ?? 0));
                                return (
                                  <label
                                    key={l.id}
                                    style={depth > 0 ? { paddingLeft: `${depth * 14}px` } : undefined}
                                    className={`flex items-start gap-2 cursor-pointer ${depth > 0 ? "text-white/70" : "text-white/85"}`}
                                  >
                                  <input
                                    type="checkbox"
                                    checked={selectedIds.has(l.id)}
                                    onChange={() => toggleLine(l.id)}
                                    className="mt-0.5"
                                  />
                                    <span className="truncate">
                                      {l.type === "image" ? `[图片] ${l.name || "image.png"}` : stripHtml(l.html)}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex flex-col min-h-0 bg-black/25">
            <div className="px-3.5 py-2 border-b border-white/10 text-[11px] text-white/50 flex justify-between">
              <span>Markdown 预览</span>
              <span className="font-mono-code">FlowNote_export.md</span>
            </div>
            <pre className="flex-1 p-3.5 font-mono-code text-xs leading-relaxed whitespace-pre-wrap text-white/85 overflow-y-auto fine-scroll m-0">
              {markdown || "（请在左侧勾选至少一条记录）"}
            </pre>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-2.5 bg-white/4 border-t border-white/10 text-xs">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 cursor-pointer">
            取消
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="px-3.5 py-1.5 rounded-lg bg-white/12 hover:bg-white/18 border border-white/12 font-medium cursor-pointer"
          >
            {copied ? "已复制 ✓" : "复制 Markdown"}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="px-4 py-1.5 rounded-lg bg-[#63c76a] text-[#111d12] font-semibold hover:opacity-90 cursor-pointer"
          >
            下载 .md 文件
          </button>
        </div>
      </div>
    </div>
  );
};
