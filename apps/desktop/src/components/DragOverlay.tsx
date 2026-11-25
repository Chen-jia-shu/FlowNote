import React from "react";
import type { DropPlacement } from "../outlineDrag";
import { hexToRgba } from "../utils";

const UNIFIED_BADGE_FONT = '"Microsoft YaHei UI", "PingFang SC", "Segoe UI", sans-serif';

interface DragGripProps {
  onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
  isChild?: boolean;
}

/**
 * Notion-style 6-dot block grip handle.
 * Absolutely positioned in the row's left gutter (row must be `relative`) so hovering never shifts text.
 */
export const DragGrip: React.FC<DragGripProps> = ({ onPointerDown }) => {
  return (
    <button
      type="button"
      data-drag-grip="true"
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={onPointerDown}
      title="拖动改位置/改层级（按 Alt 单行）· 单击选中该行（Shift 连选 / Ctrl 多选）"
      className="absolute -left-[14px] top-[0.15em] w-3.5 h-[18px] z-10 inline-flex items-center justify-center rounded opacity-0 group-hover/line:opacity-40 hover:!opacity-95 hover:bg-current/10 cursor-grab active:cursor-grabbing select-none transition-opacity"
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
        fontFamily: UNIFIED_BADGE_FONT,
        fontSize: "10px",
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
      ? `归入「${placement.targetParentTitle.slice(0, 11)}${placement.targetParentTitle.length > 11 ? "…" : ""}」`
      : "顶层独立项";
    const crossPart = placement.crossDayLabel ? `${placement.crossDayLabel} · ` : "";
    const outdentPart = placement.smartMoved && !placement.targetParentTitle ? " (拖出子项)" : "";
    lineBadge = `${crossPart}${lv} · ${parentPart}${outdentPart}`;
  }

  return (
    <div className="fixed inset-0 z-50 pointer-events-none select-none" style={{ fontFamily: UNIFIED_BADGE_FONT }}>
      {/* 1. 2D Stepped Notion Drop Indicator Line */}
      {placement && placement.kind === "lines" && (
        <div
          style={{
            position: "fixed",
            top: `${Math.round(placement.indicatorTop) - 1}px`,
            left: `${Math.round(placement.indicatorLeft)}px`,
            width: `${Math.max(28, Math.round(placement.indicatorRight - placement.indicatorLeft))}px`,
            height: "2px",
            backgroundColor: lineAccent,
            boxShadow: `0 0 6px ${hexToRgba(lineAccent, 0.55)}`
          }}
        >
          {/* Leading Notion dot */}
          <span
            style={{
              position: "absolute",
              left: "-5px",
              top: "-3px",
              width: "8px",
              height: "8px",
              borderRadius: "9999px",
              backgroundColor: lineAccent
            }}
          />

          {/* Available horizontal indent level ticks */}
          {Array.from(
            { length: Math.max(0, placement.maxIndent - placement.minIndent + 1) },
            (_, idx) => placement.minIndent + idx
          ).map((lv) => {
            if (lv === placement.targetIndent) return null;
            const lvLeft =
              placement.indicatorBaseLeft + lv * 14 + (lv > 0 ? 10 : 0) - placement.indicatorLeft;
            return (
              <span
                key={lv}
                style={{
                  position: "absolute",
                  left: `${Math.round(lvLeft)}px`,
                  top: "-3px",
                  width: "2px",
                  height: "8px",
                  borderRadius: "1px",
                  backgroundColor: lineAccent,
                  opacity: 0.42
                }}
              />
            );
          })}

          {/* Right-aligned target level & parent pill */}
          <span
            className="px-1.5 py-0.5 rounded shadow-md whitespace-nowrap font-medium"
            style={{
              position: "absolute",
              right: "0px",
              top: "-19px",
              fontSize: "10px",
              lineHeight: 1.15,
              backgroundColor: pillBg,
              color: pillFg,
              fontVariantNumeric: "tabular-nums"
            }}
          >
            {lineBadge}
          </span>
        </div>
      )}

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
              fontSize: "10px",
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
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg shadow-xl border max-w-[250px]"
        style={{
          position: "fixed",
          left: `${Math.min(window.innerWidth - 180, pointerX + 12)}px`,
          top: `${Math.max(6, pointerY - 14)}px`,
          backgroundColor: bgIsLight ? "rgba(252, 250, 245, 0.96)" : "rgba(30, 33, 38, 0.96)",
          color: bgIsLight ? "#1e2022" : "#f1f5f9",
          borderColor: hexToRgba(lineAccent, 0.65),
          fontSize: "11.5px",
          lineHeight: 1.25
        }}
      >
        <span className="truncate font-medium">{titlePreview || "空条目"}</span>
        {childCount > 0 && !singleOnly && (
          <span
            className="px-1 py-0.5 rounded text-[10px] font-semibold shrink-0"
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
            className="px-1 py-0.5 rounded text-[10px] font-semibold shrink-0"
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
