import React from "react";
import type { NoteLine, TaskStatusKey } from "../types";
import { TASK_STATUS_SPECS, resolveLineTaskStatus } from "../taskStatusUtils";

interface TriStateCheckboxProps {
  line: NoteLine;
  isChild: boolean;
  accentColor: string;
  accentIsLight: boolean;
  bgIsLight: boolean;
  /** Optional explicit 6-state status (synced with task-runs.json) */
  resolvedStatus?: TaskStatusKey;
  /** Highlight subtly while radial status fan is open over this checkbox */
  radialActive?: boolean;
  /** When true, clicking opens the radial status fan instead of cycling */
  radialMode?: boolean;
  onCycle: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  onContextMenu?: React.MouseEventHandler<HTMLButtonElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLButtonElement>;
  onMouseEnter?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onMouseLeave?: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

/**
 * Unified 6-State Todo Checkbox:
 * - not_started: blank rounded square (未开始)
 * - queued: indigo three-dot badge (排队中)
 * - running: amber pulsing-dot badge (进行中)
 * - succeeded: jade-emerald checkmark (已完成)
 * - failed: coral alert badge (失败/阻塞)
 * - canceled: misty-gray dash badge (已取消)
 */
export const TriStateCheckbox: React.FC<TriStateCheckboxProps> = ({
  line,
  isChild,
  accentColor,
  accentIsLight,
  bgIsLight,
  resolvedStatus,
  radialActive = false,
  radialMode = false,
  onCycle,
  onContextMenu,
  onKeyDown,
  onMouseEnter,
  onMouseLeave
}) => {
  const status: TaskStatusKey = resolvedStatus ?? resolveLineTaskStatus(line);
  const spec = TASK_STATUS_SPECS[status];

  const sizeClass = isChild
    ? "w-[14px] h-[14px] rounded-[4px]"
    : "w-[16px] h-[16px] rounded-[4.5px]";
  const activeClass = radialActive ? "fn-radial-anchor-active" : "";

  const commonProps = {
    type: "button" as const,
    onMouseDown: radialMode
      ? (e: React.MouseEvent<HTMLButtonElement>) => {
          e.preventDefault();
          e.stopPropagation();
        }
      : undefined,
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => {
      if (radialMode) e.stopPropagation();
      onCycle(e);
    },
    onContextMenu,
    onKeyDown,
    "aria-haspopup": onContextMenu ? ("menu" as const) : undefined,
    "aria-expanded": onContextMenu ? radialActive : undefined,
    onMouseEnter,
    onMouseLeave
  };

  if (status === "succeeded") {
    const fill = radialMode ? spec.color : accentColor;
    const fg = radialMode ? "#ffffff" : accentIsLight ? "#151916" : "#ffffff";
    return (
      <button
        {...commonProps}
        title={radialMode ? "已完成（悬停或单击切换 6 态）" : "已完成（再次点击可取消重置）"}
        className={`${sizeClass} ${activeClass} flex items-center justify-center shrink-0 cursor-pointer transition-all duration-150`}
        style={{
          backgroundColor: fill,
          border: `1px solid ${fill}`,
          color: fg,
          boxShadow: radialMode ? `0 2px 6px ${spec.glow}` : undefined
        }}
      >
        <svg
          width={isChild ? "9" : "10"}
          height={isChild ? "9" : "10"}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
      </button>
    );
  }

  if (status === "running") {
    const bg = bgIsLight ? spec.bgLight : spec.bgDark;
    return (
      <button
        {...commonProps}
        title={radialMode ? "进行中（悬停或单击切换 6 态）" : "推进中（再点一下标记为已完成）"}
        className={`${sizeClass} ${activeClass} flex items-center justify-center shrink-0 cursor-pointer transition-all duration-150`}
        style={{
          backgroundColor: bg,
          boxShadow: `inset 0 0 0 1.3px ${spec.color}`,
          color: spec.color
        }}
      >
        <span
          className={`${isChild ? "w-[5.5px] h-[5.5px]" : "w-[6.5px] h-[6.5px]"} rounded-full fn-radial-pulse-dot`}
          style={{ backgroundColor: spec.color }}
        />
      </button>
    );
  }

  if (status === "queued") {
    const bg = bgIsLight ? spec.bgLight : spec.bgDark;
    return (
      <button
        {...commonProps}
        title="排队中（悬停或单击切换 6 态）"
        className={`${sizeClass} ${activeClass} flex items-center justify-center gap-[1.5px] shrink-0 cursor-pointer transition-all duration-150`}
        style={{
          backgroundColor: bg,
          boxShadow: `inset 0 0 0 1.3px ${spec.color}`,
          color: spec.color
        }}
      >
        <span className="w-[2.2px] h-[2.2px] rounded-full" style={{ backgroundColor: spec.color }} />
        <span className="w-[2.2px] h-[2.2px] rounded-full" style={{ backgroundColor: spec.color }} />
        <span className="w-[2.2px] h-[2.2px] rounded-full" style={{ backgroundColor: spec.color }} />
      </button>
    );
  }

  if (status === "failed") {
    const bg = bgIsLight ? spec.bgLight : spec.bgDark;
    return (
      <button
        {...commonProps}
        title="失败/阻塞（悬停或单击切换 6 态）"
        className={`${sizeClass} ${activeClass} flex items-center justify-center shrink-0 cursor-pointer font-bold leading-none transition-all duration-150`}
        style={{
          backgroundColor: bg,
          boxShadow: `inset 0 0 0 1.3px ${spec.color}`,
          color: spec.color,
          fontSize: isChild ? "9.5px" : "10.5px"
        }}
      >
        !
      </button>
    );
  }

  if (status === "canceled") {
    const bg = bgIsLight ? spec.bgLight : spec.bgDark;
    return (
      <button
        {...commonProps}
        title="已取消（不计入进度分母 · 悬停或单击切换 6 态）"
        className={`${sizeClass} ${activeClass} flex items-center justify-center shrink-0 cursor-pointer transition-all duration-150`}
        style={{
          backgroundColor: bg,
          boxShadow: `inset 0 0 0 1.3px ${spec.color}`,
          color: spec.color
        }}
      >
        <svg
          width={isChild ? "8" : "9"}
          height={isChild ? "8" : "9"}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        >
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
      </button>
    );
  }

  // not_started (blank)
  return (
    <button
      {...commonProps}
      title={
        radialMode
          ? "未开始（悬停或单击弹出 6 态扇形选择器）"
          : "未开始（点第1下：推进中 · 点第2下：已完成）"
      }
      className={`${sizeClass} ${activeClass} border-[1.4px] flex items-center justify-center shrink-0 cursor-pointer transition-all duration-150 hover:opacity-90`}
      style={{ borderColor: "currentColor", opacity: radialActive ? 0.85 : 0.48 }}
    />
  );
};
