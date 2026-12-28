import React from "react";
import type { DropPlacement } from "../outlineDrag";
import { hexToRgba } from "../utils";

const UNIFIED_BADGE_FONT = '"Microsoft YaHei UI", "PingFang SC", "Segoe UI", sans-serif';

interface DragGripProps {
  onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
  isChild?: boolean;
  leftPx?: number;
}

/**
 * Notion-style 6-dot block grip handle.
 * Absolutely positioned so hovering never shifts text or checkboxes.
 */
export const DragGrip: React.FC<DragGripProps> = ({ onPointerDown, leftPx = -14 }) => {
  return (
    <button
      type="button"
      data-drag-grip="true"
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={onPointerDown}
      style={{ left: `${leftPx}px` }}
      title="按住拖动改序/改层级（按住 Shift 锁原层级 · 按住 Alt 单行抽离）· 单击选中该行（Shift 连选 / Ctrl 多选）"
      className="absolute top-[0.22em] w-3.5 h-[18px] z-20 inline-flex items-center justify-center rounded opacity-0 group-hover/line:opacity-45 hover:!opacity-95 hover:bg-current/12 cursor-grab active:cursor-grabbing select-none transition-opacity"
    >
      <svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor" className="pointer-events-none">
        <circle cx="2.2" cy="2.2" r="1.05" />
        <circle cx="5.8" cy="2.2" r="1.05" />
        <circle cx="2.2" cy="6" r="1.05" />
        <circle cx="5.8" cy="6" r="1.05" />
        <circle cx="2.2" cy="9.8" r="1.05" />
        <circle cx="5.8" cy="9.8" r="1.05" />
      </svg>
    </button>
  );
};

interface ProjectItemTimeTagProps {
  shortText: string;
  isUpdated: boolean;
  tooltip: string;
  bgIsLight: boolean;
}

/**
 * Quiet, single-font unified-baseline timestamp badge displayed at the end of every
 * Long-Term Task item ("始 MM.DD HH:mm" or "始 MM.DD · 更 MM.DD HH:mm").
 */
export const ProjectItemTimeTag: React.FC<ProjectItemTimeTagProps> = ({
  shortText,
  isUpdated,
  tooltip,
  bgIsLight
}) => {
  const color = isUpdated
    ? bgIsLight
      ? "#2b6cb0"
      : "#7ec0f8"
    : bgIsLight
      ? "rgba(58, 52, 42, 0.58)"
      : "rgba(225, 228, 232, 0.52)";

  const bg = isUpdated
    ? bgIsLight
      ? "rgba(43, 108, 176, 0.08)"
      : "rgba(126, 192, 248, 0.12)"
    : bgIsLight
      ? "rgba(0, 0, 0, 0.04)"
      : "rgba(255, 255, 255, 0.055)";

  const border = isUpdated
    ? bgIsLight
      ? "rgba(43, 108, 176, 0.24)"
      : "rgba(126, 192, 248, 0.28)"
    : bgIsLight
      ? "rgba(0, 0, 0, 0.09)"
      : "rgba(255, 255, 255, 0.10)";

  return (
    <span
      title={tooltip}
      className="inline-flex items-center px-1.5 h-[18px] rounded select-none shrink-0 whitespace-nowrap"
      style={{
        color,
        backgroundColor: bg,
        border: `1px solid ${border}`,
        fontFamily: "var(--fn-font-ui, inherit)",
        fontSize: "0.625rem",
        lineHeight: 1,
        fontVariantNumeric: "tabular-nums"
      }}
    >
      {shortText}
    </span>
  );
};

export interface ActiveDragVisualState {
  pointerX: number;
  pointerY: number;
  titlePreview: string;
  childCount: number;
  singleOnly: boolean;
  placement: DropPlacement | null;
}

interface NotionDragOverlayProps {
  dragState: ActiveDragVisualState | null;
  accentColor: string;
  bgIsLight: boolean;
}

export const NotionDragOverlay: React.FC<NotionDragOverlayProps> = ({
  dragState,
  accentColor,
  bgIsLight
}) => {
  if (!dragState) return null;

  const { pointerX, pointerY, titlePreview, childCount, singleOnly, placement } = dragState;
  const lineAccent = bgIsLight ? accentColor : "#63b3ed";
  const pillBg = bgIsLight ? "#1f2937" : "#f8fafc";
  const pillFg = bgIsLight ? "#f9fafb" : "#0f172a";

  let lineBadge = "";
  if (placement && placement.kind === "lines") {
    const lv = `L${placement.targetIndent + 1}`;
    const parentPart = placement.targetParentTitle
      ? `↳ 归入「${placement.targetParentTitle.slice(0, 16)}${placement.targetParentTitle.length > 16 ? "…" : ""}」`
      : "顶层独立项";
    const crossPart = placement.crossDayLabel ? `${placement.crossDayLabel} · ` : "";
    const lockPart = placement.shiftLocked ? " · 🔒Shift锁层级" : "";
    const smartPart = placement.smartMoved
      ? placement.targetParentTitle
        ? " · 排在同组子项后"
        : " · 拖出子项组"
      : "";
    lineBadge = `${crossPart}${lv} · ${parentPart}${lockPart}${smartPart}`;
  }

  return (
    <div className="fixed inset-0 z-50 pointer-events-none select-none" style={{ fontFamily: "var(--fn-font-ui, inherit)" }}>
      {/* 1. L-Shaped Parent-Child Branch Connector + Level Ruler + In-Place Ghost Drop Slot */}
      {placement && placement.kind === "lines" && (() => {
        const slotCenterY = Math.round(placement.indicatorTop);
        const rawSlotLeft = Math.round(placement.indicatorLeft);
        const anchor = placement.parentAnchor;
        const slotLeft = anchor ? Math.max(Math.round(anchor.x) + 10, rawSlotLeft) : rawSlotLeft;
        const slotWidth = Math.min(
          460,
          Math.max(170, Math.round(placement.indicatorRight - slotLeft))
        );
        const showBranch = Boolean(anchor && slotCenterY > anchor.bottom + 2);
        const px = anchor ? Math.round(anchor.x) : 0;
        const py = anchor ? Math.round(anchor.bottom) : 0;

        return (
          <>
            {showBranch && (
              <svg className="fixed inset-0 w-full h-full pointer-events-none" style={{ zIndex: 51 }}>
                <path
                  d={`M ${px} ${py} L ${px} ${slotCenterY - 5} Q ${px} ${slotCenterY} ${px + 5} ${slotCenterY} L ${slotLeft} ${slotCenterY}`}
                  fill="none"
                  stroke={lineAccent}
                  strokeWidth="2.1"
                  strokeDasharray="4 2"
                />
                <circle cx={px} cy={py} r="3" fill={lineAccent} />
              </svg>
            )}

            {/* Available horizontal indent level stop pills */}
            {placement.maxIndent > placement.minIndent && (
              <div
                className="flex items-center gap-1"
                style={{
                  position: "fixed",
                  left: `${Math.round(placement.indicatorBaseLeft)}px`,
                  top: `${Math.max(4, slotCenterY - 26)}px`,
                  zIndex: 53
                }}
              >
                {Array.from(
                  { length: Math.max(0, placement.maxIndent - placement.minIndent + 1) },
                  (_, idx) => placement.minIndent + idx
                ).map((lv) => {
                  const active = lv === placement.targetIndent;
                  return (
                    <span
                      key={lv}
                      className="px-1 py-[1px] rounded font-semibold tabular-nums shadow-xs"
                      style={{
                        fontSize: "0.59375rem",
                        lineHeight: 1.15,
                        backgroundColor: active
                          ? lineAccent
                          : bgIsLight
                            ? "rgba(255,255,255,0.9)"
                            : "rgba(30,33,40,0.9)",
                        color: active ? "#ffffff" : bgIsLight ? "#4b5563" : "#cbd5e1",
                        border: `1px solid ${active ? lineAccent : hexToRgba(lineAccent, 0.35)}`
                      }}
                    >
                      L{lv + 1}
                    </span>
                  );
                })}
              </div>
            )}

            {/* In-place indented ghost preview slot + left-aligned target parent label */}
            <div
              className="flex items-center gap-1.5 px-2 shadow-sm"
              style={{
                position: "fixed",
                top: `${slotCenterY - 10}px`,
                left: `${slotLeft}px`,
                width: `${slotWidth}px`,
                height: "20px",
                zIndex: 52,
                borderRadius: "6px",
                border: `1.6px dashed ${lineAccent}`,
                backgroundColor: bgIsLight
                  ? "rgba(255, 253, 252, 0.92)"
                  : "rgba(26, 29, 36, 0.92)",
                boxShadow: `0 2px 8px ${hexToRgba(lineAccent, 0.22)}, inset 0 0 0 999px ${hexToRgba(
                  lineAccent,
                  bgIsLight ? 0.11 : 0.18
                )}`
              }}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: lineAccent }}
              />
              <span
                className="truncate font-semibold"
                style={{
                  fontSize: "0.65625rem",
                  lineHeight: 1.15,
                  color: bgIsLight ? "#1f2937" : "#f8fafc",
                  fontVariantNumeric: "tabular-nums"
                }}
              >
                {lineBadge}
              </span>
            </div>
          </>
        );
      })()}

      {/* 2. Box Drop Ring (Empty Day Header or Top Long-Term Project Tab) */}
      {placement && (placement.kind === "empty-day" || placement.kind === "project-tab") && (
        <div
          style={{
            position: "fixed",
            top: `${Math.round(placement.rect.top) - 2}px`,
            left: `${Math.round(placement.rect.left) - 2}px`,
            width: `${Math.round(placement.rect.width) + 4}px`,
            height: `${Math.round(placement.rect.height) + 4}px`,
            borderRadius: "8px",
            border: `2px solid ${lineAccent}`,
            backgroundColor: hexToRgba(lineAccent, 0.12)
          }}
        >
          <span
            className="px-1.5 py-0.5 rounded shadow-md whitespace-nowrap font-medium"
            style={{
              position: "absolute",
              right: "4px",
              bottom: "-20px",
              fontSize: "0.625rem",
              lineHeight: 1.15,
              backgroundColor: pillBg,
              color: pillFg
            }}
          >
            {placement.label}
          </span>
        </div>
      )}

      {/* 3. Floating Dragged Block Ghost Card */}
      <div
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg shadow-xl border max-w-[15.625rem]"
        style={{
          position: "fixed",
          left: `${Math.min(window.innerWidth - 180, pointerX + 12)}px`,
          top: `${Math.max(6, pointerY - 14)}px`,
          backgroundColor: bgIsLight ? "rgba(252, 250, 245, 0.96)" : "rgba(30, 33, 38, 0.96)",
          color: bgIsLight ? "#1e2022" : "#f1f5f9",
          borderColor: hexToRgba(lineAccent, 0.65),
          fontSize: "0.71875rem",
          lineHeight: 1.25
        }}
      >
        <span className="truncate font-medium">{titlePreview || "空条目"}</span>
        {childCount > 0 && !singleOnly && (
          <span
            className="px-1 py-0.5 rounded text-[0.625rem] font-semibold shrink-0"
            style={{
              backgroundColor: hexToRgba(lineAccent, 0.18),
              color: lineAccent,
              fontVariantNumeric: "tabular-nums"
            }}
          >
            +{childCount} 子项
          </span>
        )}
        {singleOnly && (
          <span
            className="px-1 py-0.5 rounded text-[0.625rem] font-semibold shrink-0"
            style={{
              backgroundColor: "rgba(234, 179, 8, 0.2)",
              color: bgIsLight ? "#92400e" : "#fde047"
            }}
          >
            Alt·单行
          </span>
        )}
      </div>
    </div>
  );
};
