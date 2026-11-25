import React from "react";
import type { NoteLine } from "../types";

interface TriStateCheckboxProps {
  line: NoteLine;
  isChild: boolean;
  accentColor: string;
  accentIsLight: boolean;
  bgIsLight: boolean;
  onCycle: () => void;
}

/**
 * Tri-state Todo Checkbox:
 * - State 0 (未开始 [ ]): empty rounded square -> click once -> 运行中
 * - State 1 (运行中 [-]): warm amber badge with pulsing/solid core -> click again -> 已完成
 * - State 2 (已完成 [x]): accent-filled checkmark -> click again -> 取消回未开始
 */
export const TriStateCheckbox: React.FC<TriStateCheckboxProps> = ({
  line,
  isChild,
  accentColor,
  accentIsLight,
  bgIsLight,
  onCycle
}) => {
  const sizeClass = isChild
    ? "mt-[4.5px] w-[13.5px] h-[13.5px] rounded-[3.5px]"
    : "mt-[4px] w-[15px] h-[15px] rounded-[4px]";

  if (line.done) {
    return (
      <button
        type="button"
        onClick={onCycle}
        title="已完成（再次点击可取消重置）"
        className={`${sizeClass} border flex items-center justify-center shrink-0 cursor-pointer transition-all`}
        style={{
          backgroundColor: accentColor,
          borderColor: accentColor,
          color: accentIsLight ? "#151916" : "#ffffff"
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

  if (line.doing) {
    const amber = bgIsLight ? "#c67a12" : "#f0ad4e";
    const amberBg = bgIsLight ? "rgba(198, 122, 18, 0.16)" : "rgba(240, 173, 78, 0.22)";
    return (
      <button
        type="button"
        onClick={onCycle}
        title="运行中 / 进行中（再点一下标记为已完成）"
        className={`${sizeClass} border flex items-center justify-center shrink-0 cursor-pointer transition-all`}
        style={{
          backgroundColor: amberBg,
          borderColor: amber,
          color: amber
        }}
      >
        <span
          className={`${isChild ? "w-[5.5px] h-[5.5px]" : "w-[6.5px] h-[6.5px]"} rounded-full animate-pulse`}
          style={{ backgroundColor: amber }}
        />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onCycle}
      title="未开始（点第1下：运行中 · 点第2下：已完成）"
      className={`${sizeClass} border flex items-center justify-center shrink-0 cursor-pointer transition-all hover:opacity-85`}
      style={{ borderColor: "currentColor", opacity: 0.48 }}
    />
  );
};
