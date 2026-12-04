import React, { useState } from "react";
import type { AppSettings, FontProfile, ThemePreset } from "../types";
import type { TextSelectionState } from "../inlineFormat";
import { THEME_PRESETS, buildEffectiveFontFamily } from "../themes";
import { isLightColor } from "../utils";
import { isTauriRuntime, startNativeResize } from "../storage";
import {
  DONE_STAMP_COLORS,
  DONE_STAMP_STYLES,
  DONE_TIME_LAYOUTS,
  DoneStamp,
  DoneStampFilterDefs
} from "./DoneStamp";
import { CloseIcon } from "./Icons";

interface AppearancePopoverProps {
  settings: AppSettings;
  allFonts: FontProfile[];
  flowNoteDir: string;
  standalone?: boolean;
  selectionState?: TextSelectionState;
  focusTabSignal?: { tab: "header" | "bg" | "text"; seq: number } | null;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onApplySelectionColor?: (hex: string | null) => void;
  onClearSelection?: () => void;
  onOpenFolder: () => void;
  onTestNotification: () => void;
  onClose: () => void;
}

export const AppearancePopover: React.FC<AppearancePopoverProps> = ({
  settings,
  allFonts,
  flowNoteDir,
  standalone = false,
  onUpdate,
  onOpenFolder,
  onTestNotification,
  onClose
}) => {
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const inferredMode: "light" | "dark" =
    settings.uiMode ?? (isLightColor(settings.bgColor) ? "light" : "dark");
  const activePreset =
    THEME_PRESETS.find(
      (p) =>
        p.num === settings.uiTheme &&
        p.mode === inferredMode
    ) ||
    THEME_PRESETS.find(
      (p) =>
        p.headerColor.toLowerCase() === settings.headerColor.toLowerCase() &&
        p.bgColor.toLowerCase() === settings.bgColor.toLowerCase()
    );
  const currentNum: "1" | "2" | "3" = activePreset?.num ?? settings.uiTheme ?? "1";
  const currentMode: "light" | "dark" = activePreset?.mode ?? inferredMode;

  const applyCuratedTheme = (num: "1" | "2" | "3", mode: "light" | "dark") => {
    const preset: ThemePreset | undefined = THEME_PRESETS.find(
      (p) => p.num === num && p.mode === mode
    );
    if (!preset) return;
    onUpdate({
      uiTheme: preset.num,
      uiMode: preset.mode,
      headerColor: preset.headerColor,
      bgColor: preset.bgColor,
      textColor: null,
      bgOpacity: preset.bgOpacity,
      bgImage: null
    });
  };

  const startWebDrag = (ev: React.MouseEvent) => {
    if (standalone) return;
    if ((ev.target as HTMLElement).closest("button")) return;
    ev.preventDefault();
    const startX = ev.clientX - dragOffset.x;
    const startY = ev.clientY - dragOffset.y;
    const onMove = (e: MouseEvent) => {
      setDragOffset({ x: e.clientX - startX, y: e.clientY - startY });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const containerClass = standalone
    ? "relative w-full h-full flex flex-col rounded-xl overflow-hidden text-xs font-ui text-[#f0f2f4] border border-white/15 bg-[#1b1d20]/96 shadow-2xl select-none"
    : "glass-popover absolute top-11 right-2.5 w-[312px] max-h-[calc(100%-56px)] flex flex-col z-30 rounded-xl overflow-hidden text-xs font-ui";

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={containerClass}
      style={
        !standalone && (dragOffset.x !== 0 || dragOffset.y !== 0)
          ? { transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)` }
          : undefined
      }
    >
      {/* Native Resize Handles when rendered as standalone floating Tauri window */}
      {standalone && isTauriRuntime() && (
        <>
          <div onMouseDown={() => startNativeResize("West")} className="absolute top-9 bottom-3 left-0 w-1.5 z-40 cursor-ew-resize" />
          <div onMouseDown={() => startNativeResize("East")} className="absolute top-9 bottom-3 right-0 w-1.5 z-40 cursor-ew-resize" />
          <div onMouseDown={() => startNativeResize("South")} className="absolute left-3 right-3 bottom-0 h-1.5 z-40 cursor-ns-resize" />
          <div onMouseDown={() => startNativeResize("SouthEast")} className="absolute bottom-0 right-0 w-3.5 h-3.5 z-50 cursor-nwse-resize" />
          <div onMouseDown={() => startNativeResize("SouthWest")} className="absolute bottom-0 left-0 w-3.5 h-3.5 z-50 cursor-nesw-resize" />
        </>
      )}

      {/* Draggable Header Bar */}
      <div
        data-tauri-drag-region={standalone ? true : undefined}
        onMouseDown={startWebDrag}
        onDoubleClick={() => !standalone && setDragOffset({ x: 0, y: 0 })}
        title={standalone ? "拖动移动窗口" : "拖动移动 · 双击复位"}
        className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 bg-white/[0.04] shrink-0 cursor-move select-none"
      >
        <span data-tauri-drag-region={standalone ? true : undefined} className="font-semibold tracking-tight leading-tight">
          外观
        </span>
        <button type="button" onClick={onClose} className="icon-btn w-6 h-6 text-white/60 hover:text-white shrink-0">
          <CloseIcon size={13} />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto fine-scroll p-4 space-y-4">
        {/* 1. Curated Themes: 1 / 2 / 3 + Light / Dark */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-white/55 font-medium">主题</span>
            <div className="inline-flex rounded-md border border-white/12 bg-white/5 p-0.5 text-[10.5px]">
              {(
                [
                  { id: "light", label: "浅色" },
                  { id: "dark", label: "深色" }
                ] as const
              ).map((m) => {
                const active = currentMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => applyCuratedTheme(currentNum, m.id)}
                    className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                      active
                        ? "bg-white/20 text-white font-medium"
                        : "text-white/55 hover:text-white/85"
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(["1", "2", "3"] as const).map((num) => {
              const preset = THEME_PRESETS.find((p) => p.num === num && p.mode === currentMode)!;
              const active =
                activePreset?.num === num && activePreset?.mode === currentMode;
              return (
                <button
                  key={num}
                  type="button"
                  onClick={() => applyCuratedTheme(num, currentMode)}
                  className={`flex items-center justify-center gap-2 py-2 px-2 rounded-lg border cursor-pointer transition-colors ${
                    active
                      ? "border-[#63c76a] bg-white/14 text-white font-semibold"
                      : "border-white/10 bg-white/5 text-white/75 hover:bg-white/10"
                  }`}
                >
                  <span
                    className="w-4 h-4 rounded-full shrink-0 border border-white/25"
                    style={{
                      background: `linear-gradient(135deg, ${preset.headerColor} 48%, ${preset.bgColor} 48%)`
                    }}
                  />
                  <span className="text-xs font-mono-code leading-none">{num}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Unified Font Library (pure font names only) */}
        <div className="space-y-2 pt-2 border-t border-white/10">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-white/55 font-medium">字体</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {allFonts.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onUpdate({ fontId: f.id })}
                className={`text-left px-2.5 py-2 rounded-lg border cursor-pointer transition-colors ${
                  settings.fontId === f.id
                    ? "border-[#63c76a] bg-white/14 text-white"
                    : "border-white/10 bg-white/5 text-white/85 hover:bg-white/10"
                }`}
              >
                <div
                  className="text-[13px] leading-snug truncate"
                  style={{ fontFamily: buildEffectiveFontFamily(f, settings.latinTimesNewRoman) }}
                >
                  {f.label}
                </div>
              </button>
            ))}
          </div>

          <label className="flex items-center justify-between pt-1 cursor-pointer text-white/85">
            <span className="flex flex-col">
              <span>英文与数字使用新罗马字体</span>
              <span className="text-[10px] text-white/45" style={{ fontFamily: '"Times New Roman", serif' }}>
                Times New Roman · 2026.12.03
              </span>
            </span>
            <input
              type="checkbox"
              checked={settings.latinTimesNewRoman}
              onChange={(e) => onUpdate({ latinTimesNewRoman: e.target.checked })}
              className="cursor-pointer"
            />
          </label>
        </div>

        {/* 3. Completion Seal & Timestamp Position */}
        <div className="space-y-2 pt-2 border-t border-white/10">
          <DoneStampFilterDefs />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-white/55 font-medium">完成印章</span>
            <div className="flex items-center gap-1.5">
              {DONE_STAMP_COLORS.map((c) => {
                const active = settings.doneStampColor === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onUpdate({ doneStampColor: c.id })}
                    title={c.label}
                    className={`flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] cursor-pointer transition-colors ${
                      active
                        ? "border-white/65 bg-white/18 text-white font-medium"
                        : "border-white/12 bg-white/5 text-white/60 hover:bg-white/10"
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: c.dark }} />
                    <span>{c.label.slice(0, 2)}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {DONE_STAMP_STYLES.map((st) => {
              const active = settings.doneStampStyle === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onUpdate({ doneStampStyle: st.id })}
                  className={`flex flex-col items-center justify-center gap-1.5 py-2 px-1.5 rounded-lg border cursor-pointer transition-colors ${
                    active
                      ? "border-[#63c76a] bg-white/14"
                      : "border-white/10 bg-white/5 hover:bg-white/10"
                  }`}
                >
                  <div className="h-5 flex items-center justify-center">
                    <DoneStamp
                      styleType={st.id}
                      colorKey={settings.doneStampColor}
                      bgIsLight={false}
                      doneAt="2026-11-24 18:37"
                      dayYmd="2026-11-24"
                      layout={settings.doneTimeLayout}
                      animate={false}
                    />
                  </div>
                  <div className="text-[10.5px] leading-none text-white/80">{st.label}</div>
                </button>
              );
            })}
          </div>

          <div className="pt-1 space-y-1.5">
            <span className="text-[11px] text-white/55 font-medium block">完成时间位置</span>
            <div className="grid grid-cols-2 gap-1.5">
              {DONE_TIME_LAYOUTS.map((opt) => {
                const active = settings.doneTimeLayout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ doneTimeLayout: opt.id })}
                    className={`flex flex-col items-start px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                      active
                        ? "border-[#63c76a] bg-white/14"
                        : "border-white/10 bg-white/5 hover:bg-white/10"
                    }`}
                  >
                    <span className="text-[11px] font-medium text-white/90 leading-tight">{opt.label}</span>
                    <span className="text-[10px] text-white/45 leading-tight mt-0.5">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 4. Top Tab Bar Size & Style */}
        <div className="space-y-2 pt-2 border-t border-white/10">
          <span className="text-[11px] text-white/55 font-medium block">顶部标签栏</span>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-white/50 shrink-0">尺寸</span>
              <div className="grid grid-cols-3 gap-1 flex-1 max-w-[186px]">
                {(
                  [
                    { id: "sm", label: "S" },
                    { id: "md", label: "M" },
                    { id: "lg", label: "L" }
                  ] as const
                ).map((opt) => {
                  const active = (settings.projectBarSize || "sm") === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdate({ projectBarSize: opt.id })}
                      className={`py-1 px-1.5 rounded-md border text-[10.5px] cursor-pointer transition-colors ${
                        active
                          ? "border-[#63c76a] bg-white/16 text-white font-medium"
                          : "border-white/10 bg-white/5 text-white/65 hover:bg-white/10"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-white/50 shrink-0">宽度</span>
              <div className="grid grid-cols-3 gap-1 flex-1 max-w-[186px]">
                {(
                  [
                    { id: "short", label: "短" },
                    { id: "med", label: "适中" },
                    { id: "full", label: "完整" }
                  ] as const
                ).map((opt) => {
                  const active = (settings.projectBarTitleWidth || "med") === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdate({ projectBarTitleWidth: opt.id })}
                      className={`py-1 px-1 rounded-md border text-[10.5px] cursor-pointer transition-colors ${
                        active
                          ? "border-[#63c76a] bg-white/16 text-white font-medium"
                          : "border-white/10 bg-white/5 text-white/65 hover:bg-white/10"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-white/50 shrink-0">排布</span>
              <div className="grid grid-cols-2 gap-1 flex-1 max-w-[186px]">
                {(
                  [
                    { id: "scroll", label: "单行横滚" },
                    { id: "wrap", label: "多行折行" }
                  ] as const
                ).map((opt) => {
                  const active = (settings.projectBarLayout || "scroll") === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdate({ projectBarLayout: opt.id })}
                      className={`py-1 px-1.5 rounded-md border text-[10.5px] cursor-pointer transition-colors ${
                        active
                          ? "border-[#63c76a] bg-white/16 text-white font-medium"
                          : "border-white/10 bg-white/5 text-white/65 hover:bg-white/10"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-white/50 shrink-0">样式</span>
              <div className="grid grid-cols-3 gap-1 flex-1 max-w-[186px]">
                {(
                  [
                    { id: "pill", label: "胶囊" },
                    { id: "bar", label: "进度条" },
                    { id: "line", label: "下划线" }
                  ] as const
                ).map((opt) => {
                  const active = (settings.projectBarStyle || "pill") === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdate({ projectBarStyle: opt.id })}
                      className={`py-1 px-1 rounded-md border text-[10.5px] cursor-pointer transition-colors ${
                        active
                          ? "border-[#63c76a] bg-white/16 text-white font-medium"
                          : "border-white/10 bg-white/5 text-white/65 hover:bg-white/10"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* 5. Typography & Opacity Sliders */}
        <div className="space-y-2.5 pt-2 border-t border-white/10">
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-white/65">
              <span>字号</span>
              <span className="font-mono-code">{settings.fontSize}px</span>
            </div>
            <input
              type="range"
              min={12}
              max={20}
              step={1}
              value={settings.fontSize}
              onChange={(e) => onUpdate({ fontSize: Number(e.target.value) })}
              className="slim-range w-full"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-white/65">
              <span>行距</span>
              <span className="font-mono-code">{settings.lineHeight.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={1.35}
              max={2.1}
              step={0.05}
              value={settings.lineHeight}
              onChange={(e) => onUpdate({ lineHeight: Number(e.target.value) })}
              className="slim-range w-full"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-white/65">
              <span>背景不透明度</span>
              <span className="font-mono-code">{settings.bgOpacity}%</span>
            </div>
            <input
              type="range"
              min={55}
              max={100}
              step={1}
              value={settings.bgOpacity}
              onChange={(e) => onUpdate({ bgOpacity: Number(e.target.value) })}
              className="slim-range w-full"
            />
          </label>
        </div>

        {/* 6. Behavior & Data Directory */}
        <div className="space-y-2 pt-2 border-t border-white/10">
          <span className="text-[11px] text-white/55 font-medium block">层级导轨</span>
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                { id: "rounded", label: "圆角" },
                { id: "minimal", label: "竖线" },
                { id: "classic", label: "直角" },
                { id: "off", label: "关闭" }
              ] as const
            ).map((opt) => {
              const curStyle = settings.treeGuideStyle ?? "rounded";
              const active = curStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdate({ treeGuideStyle: opt.id })}
                  className={`py-1 px-1 rounded-md border text-[11px] cursor-pointer transition-colors ${
                    active
                      ? "border-[#63c76a] bg-white/14 font-semibold text-white"
                      : "border-white/12 text-white/65 hover:bg-white/8"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="text-[11px] text-white/55 font-medium pt-1">周视图与窗口</div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onUpdate({ weekMode: "rolling" })}
              className={`py-1.5 px-2 rounded-lg border cursor-pointer ${
                settings.weekMode === "rolling"
                  ? "border-[#63c76a] bg-white/14 font-semibold"
                  : "border-white/12 text-white/65"
              }`}
            >
              今天起 7 天
            </button>
            <button
              type="button"
              onClick={() => onUpdate({ weekMode: "natural" })}
              className={`py-1.5 px-2 rounded-lg border cursor-pointer ${
                settings.weekMode === "natural"
                  ? "border-[#63c76a] bg-white/14 font-semibold"
                  : "border-white/12 text-white/65"
              }`}
            >
              自然周 一~日
            </button>
          </div>

          <label className="flex items-center justify-between pt-1 cursor-pointer text-white/80">
            <span>空日期单行紧凑</span>
            <input
              type="checkbox"
              checked={settings.compactEmpty}
              onChange={(e) => onUpdate({ compactEmpty: e.target.checked })}
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer text-white/80">
            <span>贴边自动折叠</span>
            <input
              type="checkbox"
              checked={settings.edgeAutoFold}
              onChange={(e) => onUpdate({ edgeAutoFold: e.target.checked })}
            />
          </label>

          <div className="pt-2 border-t border-white/10 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-white/55 font-medium">日程提醒</span>
              <button
                type="button"
                onClick={onTestNotification}
                className="text-[10px] px-2 py-0.5 rounded bg-white/10 hover:bg-white/18 text-white/85 cursor-pointer"
              >
                测试
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[
                { val: 0, label: "关闭" },
                { val: 10, label: "10分前" },
                { val: 15, label: "15分前" },
                { val: 30, label: "30分前" }
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => onUpdate({ reminderLeadMinutes: opt.val })}
                  className={`py-1 rounded-md border text-[11px] cursor-pointer ${
                    settings.reminderLeadMinutes === opt.val
                      ? "border-[#63c76a] bg-white/14 font-semibold"
                      : "border-white/12 text-white/65"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <label className="flex items-center justify-between cursor-pointer text-white/80">
              <span>顶部显示近期日程条</span>
              <input
                type="checkbox"
                checked={settings.showUpcomingBar}
                onChange={(e) => onUpdate({ showUpcomingBar: e.target.checked })}
              />
            </label>
          </div>

          <div className="pt-1.5 border-t border-white/10 space-y-1.5">
            <div className="text-[10px] text-white/45 font-mono-code truncate" title={flowNoteDir}>
              {flowNoteDir}
            </div>
            <button
              type="button"
              onClick={onOpenFolder}
              className="w-full py-1.5 rounded-lg bg-white/8 hover:bg-white/14 border border-white/10 text-white/85 cursor-pointer"
            >
              打开数据目录
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
