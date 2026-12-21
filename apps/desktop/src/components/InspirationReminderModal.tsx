import React from "react";
import type { InspirationItem, InspirationReminderMode } from "../types";
import type { InspirationDigest } from "../inspirationUtils";
import { computeQuickRemindStamp } from "../inspirationUtils";
import { hexToRgba } from "../utils";

interface InspirationReminderModalProps {
  open: boolean;
  reason: "first_open" | "fixed_time" | "due" | "manual";
  digest: InspirationDigest;
  reminderMode: InspirationReminderMode;
  reminderTime: string;
  accentColor: string;
  bgIsLight: boolean;
  onSnoozeItem: (id: string, remindAt: string) => void;
  onDismissTracking: (id: string) => void;
  onMarkDone: (id: string) => void;
  onJumpToProject: (projectId: string, lineId?: string) => void;
  onOpenPool: () => void;
  onChangeReminderConfig: (patch: {
    inspirationReminderMode?: InspirationReminderMode;
    inspirationReminderTime?: string;
  }) => void;
  onClose: () => void;
}

export const InspirationReminderModal: React.FC<InspirationReminderModalProps> = ({
  open,
  reason,
  digest,
  reminderMode,
  reminderTime,
  accentColor,
  bgIsLight,
  onSnoozeItem,
  onDismissTracking,
  onMarkDone,
  onJumpToProject,
  onOpenPool,
  onChangeReminderConfig,
  onClose
}) => {
  if (!open) return null;

  const surfaceBg = bgIsLight ? "rgba(253, 251, 247, 0.98)" : "rgba(26, 30, 38, 0.98)";
  const cardBg = bgIsLight ? "rgba(255, 255, 255, 0.84)" : "rgba(255, 255, 255, 0.055)";
  const borderCol = bgIsLight ? "rgba(0,0,0,0.11)" : "rgba(255,255,255,0.13)";
  const textCol = bgIsLight ? "#222428" : "#ebe9e4";

  const title =
    reason === "due"
      ? "⏰ 灵感池定时提醒"
      : reason === "fixed_time"
        ? `✦ 每日灵感池定时回顾（${reminderTime}）`
        : "✦ 今日灵感池晨间回顾";

  const renderSection = (
    heading: string,
    badgeColor: string,
    list: InspirationItem[],
    kind: "due" | "inbox" | "tracked"
  ) => {
    if (list.length === 0) return null;
    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-[0.71875rem] font-semibold">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: badgeColor }} />
          <span>{heading}</span>
          <span className="opacity-55 font-mono-code">({list.length})</span>
        </div>
        <div className="space-y-1.5">
          {list.map((it) => (
            <div
              key={it.id}
              className="rounded-xl border px-2.5 py-2 space-y-1.5"
              style={{ backgroundColor: cardBg, borderColor: borderCol }}
            >
              <div className="text-[0.78125rem] leading-relaxed whitespace-pre-wrap break-words">
                {it.content}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[0.625rem]">
                {kind === "due" && it.remindAt && (
                  <span
                    className="px-1.5 py-[1px] rounded-full font-medium"
                    style={{ backgroundColor: "rgba(217,130,24,0.16)", color: "#d98218" }}
                  >
                    ⏰ {it.remindAt.slice(5)}
                  </span>
                )}
                {kind === "tracked" && it.targetProjectId && (
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToProject(it.targetProjectId!, it.targetLineId);
                      onClose();
                    }}
                    className="px-2 py-[1px] rounded-full font-medium cursor-pointer"
                    style={{ backgroundColor: "rgba(31,157,85,0.14)", color: "#1f9d55" }}
                  >
                    ↗ 打开「{it.targetProjectTitle || "目标长任务"}」
                  </button>
                )}

                <span className="ml-auto inline-flex items-center gap-1">
                  {kind === "tracked" ? (
                    <button
                      type="button"
                      onClick={() => onDismissTracking(it.id)}
                      className="px-2 py-0.5 rounded-md border border-current/15 hover:bg-current/10 cursor-pointer font-medium"
                      style={{ color: "#1f9d55" }}
                    >
                      ✓ 已知晓 / 不再提醒
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onSnoozeItem(it.id, computeQuickRemindStamp("tomorrow"))}
                        className="px-1.5 py-0.5 rounded-md border border-current/15 hover:bg-current/10 cursor-pointer"
                      >
                        明早再提醒
                      </button>
                      <button
                        type="button"
                        onClick={() => onMarkDone(it.id)}
                        className="px-1.5 py-0.5 rounded-md border border-current/15 hover:bg-current/10 cursor-pointer"
                      >
                        ✓ 已消化
                      </button>
                    </>
                  )}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[98] flex items-center justify-center p-4 font-ui"
      style={{ backgroundColor: bgIsLight ? "rgba(15,23,42,0.28)" : "rgba(0,0,0,0.56)" }}
      onClick={onClose}
    >
      <div
        className="w-[480px] max-w-[calc(100vw-24px)] max-h-[82vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden"
        style={{
          backgroundColor: surfaceBg,
          borderColor: hexToRgba(accentColor, 0.42),
          color: textCol,
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)"
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-2"
          style={{
            borderColor: borderCol,
            background: `linear-gradient(135deg, ${hexToRgba(accentColor, bgIsLight ? 0.12 : 0.24)}, transparent)`
          }}
        >
          <div>
            <div className="text-sm font-semibold">{title}</div>
            <div className="text-[0.6875rem] opacity-65 mt-0.5">
              共 {digest.totalActiveCount} 项待关注 · 零碎想法与近期归属任务不遗漏
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs opacity-65 hover:opacity-100 cursor-pointer px-1.5 py-1"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto fine-scroll p-4 space-y-4">
          {renderSection("今日到期备忘", "#d98218", digest.dueItems, "due")}
          {renderSection("近期未确认的零碎事项", "#5b6ee1", digest.inboxItems, "inbox")}
          {renderSection(
            "近期已归属 / 新建追踪（点「已知晓」或目标完成后自动停止提醒）",
            "#1f9d55",
            digest.trackedLinkedItems,
            "tracked"
          )}
          {digest.totalActiveCount === 0 && (
            <div className="text-center py-6 text-xs opacity-55">当前所有灵感备忘均已处理完毕 ✓</div>
          )}
        </div>

        <div
          className="px-4 py-2.5 border-t flex flex-wrap items-center justify-between gap-2 text-[0.6875rem]"
          style={{ borderColor: borderCol }}
        >
          <div className="flex items-center gap-1.5">
            <span className="opacity-65">提醒策略：</span>
            <select
              value={reminderMode}
              onChange={(e) =>
                onChangeReminderConfig({
                  inspirationReminderMode: e.target.value as InspirationReminderMode
                })
              }
              className="px-1.5 py-0.5 rounded border bg-transparent outline-none text-[0.65625rem]"
              style={{ borderColor: borderCol }}
            >
              <option value="first_open">每天首次打开</option>
              <option value="fixed_time">每天固定时间</option>
              <option value="both">首次 + 定时</option>
              <option value="off">暂不提醒</option>
            </select>
            {(reminderMode === "fixed_time" || reminderMode === "both") && (
              <input
                type="time"
                value={reminderTime}
                onChange={(e) =>
                  onChangeReminderConfig({ inspirationReminderTime: e.target.value || "09:30" })
                }
                className="px-1.5 py-0.5 rounded border bg-transparent font-mono-code text-[0.65625rem] outline-none"
                style={{ borderColor: borderCol }}
              />
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPool();
              }}
              className="px-2.5 py-1 rounded-lg border border-current/20 hover:bg-current/10 cursor-pointer font-medium"
            >
              打开灵感池处理
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded-lg text-white font-semibold cursor-pointer"
              style={{ backgroundColor: accentColor }}
            >
              知道了
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
