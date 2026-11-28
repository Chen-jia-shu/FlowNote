import React from "react";
import type { AppSettings } from "../types";
import type { DayProjectFootprintGroup } from "../projectFootprints";
import { hexToRgba } from "../utils";
import { DoneStamp } from "./DoneStamp";
import { resolveTreeThreadColor } from "./OutlineTreeGuides";
import { TriStateCheckbox } from "./TriStateCheckbox";

interface DailyProjectFootprintCardProps {
  ymd: string;
  isToday: boolean;
  groups: DayProjectFootprintGroup[];
  settings: AppSettings;
  bgIsLight: boolean;
  headerIsLight: boolean;
  cardCollapsed: boolean;
  collapsedProjectMap: Record<string, boolean>;
  onToggleCardCollapse: () => void;
  onToggleProjectGroupCollapse: (projectId: string) => void;
  onCycleProjectLine: (projectId: string, lineId: string) => void;
  onJumpToProject: (projectId: string, lineId?: string, focusNotes?: boolean) => void;
}

export const DailyProjectFootprintCard: React.FC<DailyProjectFootprintCardProps> = ({
  ymd,
  isToday,
  groups,
  settings,
  bgIsLight,
  headerIsLight,
  cardCollapsed,
  collapsedProjectMap,
  onToggleCardCollapse,
  onToggleProjectGroupCollapse,
  onCycleProjectLine,
  onJumpToProject
}) => {
  if (groups.length === 0) return null;

  const accentText = resolveTreeThreadColor(settings.headerColor, bgIsLight);
  const treeStyle = settings.treeGuideStyle ?? "rounded";
  const showConnectors = treeStyle !== "off";
  const cornerRadius = treeStyle === "classic" ? "0px" : "5px";

  let totalDone = 0;
  let totalDoing = 0;
  let totalAdded = 0;
  let totalLogs = 0;
  let totalNotes = 0;
  for (const g of groups) {
    totalDone += g.doneCountToday;
    totalDoing += g.doingCountToday;
    totalAdded += g.addedCountToday;
    totalLogs += g.logsToday.length;
    if (g.noteUpdate) totalNotes += 1;
  }

  const statSegments: string[] = [`${groups.length} 课题`];
  if (totalDone > 0) statSegments.push(`完成 ${totalDone}`);
  if (totalDoing > 0) statSegments.push(`运行中 ${totalDoing}`);
  if (totalAdded > 0) statSegments.push(`新增 ${totalAdded}`);
  if (totalLogs > 0) statSegments.push(`手记 ${totalLogs}`);
  if (totalNotes > 0 && totalDone === 0 && totalDoing === 0) statSegments.push(`笔记更新 ${totalNotes}`);

  const connectorColor = bgIsLight
    ? "rgba(32, 30, 26, 0.20)"
    : "rgba(235, 238, 242, 0.20)";
  const amberText = bgIsLight ? "#b4690e" : "#f2b45a";
  const amberBg = bgIsLight ? "rgba(180, 105, 14, 0.11)" : "rgba(242, 180, 90, 0.15)";

  return (
    <div
      className="rounded-xl border px-2.5 py-2 space-y-1.5 transition-colors"
      style={{
        backgroundColor: hexToRgba(settings.headerColor, bgIsLight ? 0.055 : 0.095),
        borderColor: hexToRgba(settings.headerColor, bgIsLight ? 0.21 : 0.28)
      }}
    >
      {/* Top Module Header */}
      <div className="flex items-center justify-between gap-2 text-[11px] font-ui select-none">
        <button
          type="button"
          onClick={onToggleCardCollapse}
          title={cardCollapsed ? "展开长任务推进明细" : "收起长任务推进明细"}
          className="flex items-center gap-1.5 min-w-0 cursor-pointer hover:opacity-85 text-left"
        >
          <span className="opacity-65 text-[10.5px]">{cardCollapsed ? "▸" : "▾"}</span>
          <span className="font-semibold shrink-0" style={{ color: accentText }}>
            ◈ {isToday ? "长任务今日推进" : "长任务当日推进"}
          </span>
          <span className="opacity-65 tabular-nums truncate">
            {statSegments.join(" · ")}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleCardCollapse}
          className="text-[10px] opacity-50 hover:opacity-90 cursor-pointer shrink-0"
        >
          {cardCollapsed ? "展开" : "收起"}
        </button>
      </div>

      {/* Per-Project Classified Groups */}
      {!cardCollapsed && (
        <div className="space-y-1.5">
          {groups.map((g) => {
            const groupFoldKey = `${ymd}:${g.projectId}`;
            const isGroupFolded = Boolean(collapsedProjectMap[groupFoldKey]);

            // Count total child rows rendered inside this project group so the last row gets a clean `╰─` cap
            const totalRows =
              g.items.length + g.logsToday.length + (g.noteUpdate ? 1 : 0);
            let rowCursor = 0;

            const groupMiniStats: string[] = [];
            if (g.doneCountToday > 0) groupMiniStats.push(`完 ${g.doneCountToday}`);
            if (g.doingCountToday > 0) groupMiniStats.push(`跑 ${g.doingCountToday}`);
            if (g.addedCountToday > 0) groupMiniStats.push(`新 ${g.addedCountToday}`);
            if (g.logsToday.length > 0) groupMiniStats.push(`记 ${g.logsToday.length}`);
            if (g.noteUpdate && groupMiniStats.length === 0) groupMiniStats.push("笔记已更新");

            return (
              <div
                key={g.projectId}
                className="rounded-lg border px-2 py-1.5"
                style={{
                  backgroundColor: bgIsLight
                    ? "rgba(255, 255, 255, 0.52)"
                    : "rgba(0, 0, 0, 0.20)",
                  borderColor: bgIsLight
                    ? "rgba(0, 0, 0, 0.075)"
                    : "rgba(255, 255, 255, 0.08)"
                }}
              >
                {/* Project Group Title Bar */}
                <div className="flex items-center justify-between gap-2 text-xs font-ui select-none">
                  <button
                    type="button"
                    onClick={() => onToggleProjectGroupCollapse(g.projectId)}
                    title={isGroupFolded ? "展开该课题当日条目" : "折叠该课题当日条目"}
                    className="flex items-center gap-1.5 min-w-0 cursor-pointer hover:opacity-85 text-left"
                  >
                    <span className="w-3 text-center opacity-60 text-[10.5px] shrink-0">
                      {isGroupFolded ? "▸" : "▾"}
                    </span>
                    <span className="font-semibold truncate">{g.projectTitle}</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-current/10 opacity-70 tabular-nums shrink-0">
                      {g.percent}%
                    </span>
                    {g.archived && (
                      <span className="text-[9.5px] px-1 rounded border border-current/20 opacity-55 shrink-0">
                        已归档
                      </span>
                    )}
                    {isGroupFolded && groupMiniStats.length > 0 && (
                      <span className="text-[10px] opacity-55 tabular-nums shrink-0">
                        ({groupMiniStats.join(" · ")})
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onJumpToProject(g.projectId)}
                    title={`切换到长任务「${g.projectTitle}」`}
                    className="text-[10.5px] opacity-55 hover:opacity-100 cursor-pointer shrink-0"
                  >
                    跳转课题 ↗
                  </button>
                </div>

                {/* Project Group Rows with Plan A Rounded Tree Connectors */}
                {!isGroupFolded && totalRows > 0 && (
                  <div className="pt-0.5">
                    {g.items.map((it) => {
                      rowCursor += 1;
                      const isLast = rowCursor === totalRows;
                      const canLiveCycle = Boolean(it.liveLine && it.liveLine.type === "todo");
                      // On today (or when live state hasn't superseded a past day's state), reflect live checkbox;
                      // on a past day where the task was "doing" that day and later finished, keep historical clarity
                      const supersededOnLaterDay =
                        !isToday &&
                        it.recordedState !== "done" &&
                        Boolean(it.liveLine?.done);

                      const displayBoxLine = canLiveCycle
                        ? isToday || !supersededOnLaterDay
                          ? it.liveLine!
                          : {
                              ...it.liveLine!,
                              done: it.recordedState === "done",
                              doing: it.recordedState === "doing"
                            }
                        : null;

                      return (
                        <div
                          key={it.lineId}
                          className="relative flex items-start justify-between gap-2 pl-[22px] pr-1 py-[2.5px] rounded-md hover:bg-current/[0.045] transition-colors"
                        >
                          {showConnectors && (
                            <>
                              {!isLast && (
                                <span
                                  className="pointer-events-none absolute left-[6px] top-0 bottom-0 w-[1px]"
                                  style={{ backgroundColor: connectorColor }}
                                />
                              )}
                              <span
                                className="pointer-events-none absolute left-[6px] top-0 w-[11px] h-[13px]"
                                style={{
                                  borderLeft: `1px solid ${connectorColor}`,
                                  borderBottom: `1px solid ${connectorColor}`,
                                  borderBottomLeftRadius: cornerRadius
                                }}
                              />
                            </>
                          )}

                          <div className="flex items-start gap-1.5 min-w-0 flex-1">
                            <span className="w-[15px] shrink-0 inline-flex items-start justify-center">
                              {displayBoxLine ? (
                                <TriStateCheckbox
                                  line={displayBoxLine}
                                  isChild={true}
                                  accentColor={settings.headerColor}
                                  accentIsLight={headerIsLight}
                                  bgIsLight={bgIsLight}
                                  onCycle={() => onCycleProjectLine(g.projectId, it.lineId)}
                                />
                              ) : (
                                <span className="mt-[0.58em] w-[4.5px] h-[4.5px] rounded-full bg-current opacity-45" />
                              )}
                            </span>

                            <button
                              type="button"
                              onClick={() => onJumpToProject(g.projectId, it.lineId)}
                              title={`点击定位到「${g.projectTitle}」中的原任务行`}
                              className="text-left min-w-0 flex-1 text-[0.93em] leading-[1.52] cursor-pointer hover:underline decoration-current/30 underline-offset-2 break-words"
                            >
                              {it.ancestorPath && (
                                <span className="opacity-60">{it.ancestorPath} › </span>
                              )}
                              <span className="opacity-95">{it.leafText}</span>
                            </button>
                          </div>

                          {/* Right Status / Seal Badge */}
                          <div className="shrink-0 flex items-center gap-1 pt-[1px] font-ui select-none">
                            {it.recordedState === "done" ? (
                              <DoneStamp
                                styleType={settings.doneStampStyle}
                                colorKey={settings.doneStampColor}
                                bgIsLight={bgIsLight}
                                doneAt={it.fullStamp}
                                dayYmd={ymd}
                                layout="merged"
                                animate={false}
                              />
                            ) : it.recordedState === "doing" ? (
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[10px] font-medium tabular-nums"
                                style={{ color: amberText, backgroundColor: amberBg }}
                              >
                                <span>◐ 运行中{it.timeHHMM ? ` ${it.timeHHMM}` : ""}</span>
                                {supersededOnLaterDay && (
                                  <span className="opacity-75">· 现已完</span>
                                )}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-1.5 py-[1px] rounded text-[10px] border border-current/15 opacity-65 tabular-nums">
                                ＋ 新增{it.timeHHMM ? ` ${it.timeHHMM}` : ""}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {/* Progress Journal Entries on `ymd` */}
                    {g.logsToday.map((lg) => {
                      rowCursor += 1;
                      const isLast = rowCursor === totalRows;
                      return (
                        <div
                          key={lg.id}
                          onClick={() => onJumpToProject(g.projectId)}
                          title="点击进入长任务查看完整进展手记"
                          className="relative flex items-start justify-between gap-2 pl-[22px] pr-1 py-[2px] rounded-md hover:bg-current/[0.045] cursor-pointer text-[0.88em] opacity-85"
                        >
                          {showConnectors && (
                            <>
                              {!isLast && (
                                <span
                                  className="pointer-events-none absolute left-[6px] top-0 bottom-0 w-[1px]"
                                  style={{ backgroundColor: connectorColor }}
                                />
                              )}
                              <span
                                className="pointer-events-none absolute left-[6px] top-0 w-[11px] h-[12px]"
                                style={{
                                  borderLeft: `1px solid ${connectorColor}`,
                                  borderBottom: `1px solid ${connectorColor}`,
                                  borderBottomLeftRadius: cornerRadius
                                }}
                              />
                            </>
                          )}
                          <div className="min-w-0 flex-1 break-words">
                            <span className="font-ui text-[10.5px] opacity-65 mr-1 tabular-nums">
                              📝 手记{lg.timeHHMM ? ` ${lg.timeHHMM}` : ""}：
                            </span>
                            <span>{lg.text}</span>
                          </div>
                        </div>
                      );
                    })}

                    {/* Single Compact Pill for Project Research Notes Update */}
                    {g.noteUpdate && (
                      <div
                        onClick={() => onJumpToProject(g.projectId, undefined, true)}
                        title="点击直达该长任务的「任务笔记」区域"
                        className="relative flex items-center justify-between gap-2 pl-[22px] pr-1 py-[2px] rounded-md hover:bg-current/[0.045] cursor-pointer text-[11px] font-ui opacity-80 hover:opacity-100"
                      >
                        {showConnectors && (
                          <span
                            className="pointer-events-none absolute left-[6px] top-0 w-[11px] h-[11px]"
                            style={{
                              borderLeft: `1px solid ${connectorColor}`,
                              borderBottom: `1px solid ${connectorColor}`,
                              borderBottomLeftRadius: cornerRadius
                            }}
                          />
                        )}
                        <span className="truncate">
                          📄 任务笔记已更新
                          {g.noteUpdate.heading ? `：${g.noteUpdate.heading}` : ""}
                        </span>
                        <span className="text-[10px] opacity-65 shrink-0 tabular-nums">
                          {g.noteUpdate.timeHHMM ? `${g.noteUpdate.timeHHMM} · ` : ""}看笔记 ↗
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
