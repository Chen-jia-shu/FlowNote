import React, { useState } from "react";
import type { AppSettings, FontProfile } from "../types";
import type { TextSelectionState } from "../inlineFormat";
import {
  CURATED_THEMES,
  THEME_PRESETS,
  buildEffectiveFontFamily,
  getCuratedThemeTokens,
  resolveCuratedTheme
} from "../themes";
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

  const bgIsLight = isLightColor(settings.bgColor);
  const currentMode: "light" | "dark" = settings.uiMode ?? (bgIsLight ? "light" : "dark");
  const currentTheme = resolveCuratedTheme(settings.uiTheme);
  const tokens = getCuratedThemeTokens(currentTheme.id, bgIsLight);

  const applyCuratedTheme = (themeId: string, mode: "light" | "dark") => {
    const preset = THEME_PRESETS.find((p) => p.num === themeId && p.mode === mode);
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
    ? "ap-panel relative w-full h-full flex flex-col rounded-[18px] overflow-hidden text-xs font-ui select-none"
    : "ap-panel absolute top-11 right-2.5 w-[320px] max-h-[calc(100%-56px)] flex flex-col z-30 rounded-2xl overflow-hidden text-xs font-ui";

  const panelStyle: React.CSSProperties = {
    background: tokens.popoverBg,
    border: `1px solid ${tokens.border}`,
    color: tokens.text,
    boxShadow:
      tokens.mode === "light"
        ? "0 14px 36px rgba(20, 20, 30, 0.14), 0 2px 6px rgba(20, 20, 30, 0.06)"
        : "0 18px 44px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.3)",
    backdropFilter: "blur(20px)",
    WebkitBackdropFilter: "blur(20px)",
    ["--ap-text" as any]: tokens.text,
    ["--ap-muted" as any]: tokens.muted,
    ["--ap-border" as any]: tokens.border,
    ["--ap-card" as any]: tokens.cardBg,
    ["--ap-accent" as any]: tokens.accent,
    ["--ap-soft" as any]: tokens.accentSoft,
    ...(!standalone && (dragOffset.x !== 0 || dragOffset.y !== 0)
      ? { transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)` }
      : undefined)
  };

  const btn = (active: boolean) => `ap-btn ${active ? "is-active" : ""}`;

  return (
    <div onClick={(e) => e.stopPropagation()} className={containerClass} style={panelStyle}>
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
        className="ap-divide flex items-center justify-between px-4 py-2.5 border-b shrink-0 cursor-move select-none"
      >
        <span data-tauri-drag-region={standalone ? true : undefined} className="font-semibold tracking-tight leading-tight">
          外观
        </span>
        <button type="button" onClick={onClose} className="icon-btn w-6 h-6 ap-muted shrink-0">
          <CloseIcon size={13} />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto fine-scroll p-4 space-y-4">
        {/* 1. Curated Named Themes + Light / Dark */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] ap-muted font-medium">主题</span>
            <div className="ap-btn inline-flex rounded-md p-0.5 text-[10.5px]">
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
                    onClick={() => applyCuratedTheme(currentTheme.id, m.id)}
                    className="px-2 py-0.5 rounded cursor-pointer transition-colors"
                    style={
                      active
                        ? { backgroundColor: tokens.accentSoft, color: tokens.accent, fontWeight: 600 }
                        : { color: tokens.muted }
                    }
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {CURATED_THEMES.map((t) => {
              const pal = currentMode === "light" ? t.light : t.dark;
              const active = currentTheme.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => applyCuratedTheme(t.id, currentMode)}
                  className={`${btn(active)} flex items-center gap-2 py-1.5 px-2 rounded-lg cursor-pointer`}
                >
                  <span
                    className="relative w-5 h-5 rounded-md shrink-0 overflow-hidden"
                    style={{
                      background: pal.shell.startsWith("linear-gradient") ? pal.shell : pal.solid,
                      border: `1px solid ${pal.border}`
                    }}
                  >
                    <span
                      className="absolute right-[3px] bottom-[3px] w-2 h-2 rounded-full"
                      style={{ backgroundColor: pal.accent }}
                    />
                  </span>
                  <span className="text-[12px] leading-none truncate">{t.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Unified Font Library (pure font names only) */}
        <div className="ap-divide space-y-2 pt-2 border-t">
          <div className="flex items-center justify-between">
            <span className="text-[11px] ap-muted font-medium">字体</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {allFonts.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onUpdate({ fontId: f.id })}
                className={`${btn(settings.fontId === f.id)} text-left px-2.5 py-2 rounded-lg cursor-pointer`}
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

          <label className="flex items-center justify-between pt-1 cursor-pointer">
            <span className="flex flex-col">
              <span>英文与数字使用新罗马字体</span>
              <span className="text-[10px] ap-muted" style={{ fontFamily: '"Times New Roman", serif' }}>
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
        <div className="ap-divide space-y-2 pt-2 border-t">
          <DoneStampFilterDefs />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] ap-muted font-medium">完成印章</span>
            <div className="flex items-center gap-1.5">
              {DONE_STAMP_COLORS.map((c) => {
                const active = settings.doneStampColor === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onUpdate({ doneStampColor: c.id })}
                    title={c.label}
                    className={`${btn(active)} flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] cursor-pointer`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: tokens.mode === "light" ? c.light : c.dark }}
                    />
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
                  className={`${btn(active)} flex flex-col items-center justify-center gap-1.5 py-2 px-1.5 rounded-lg cursor-pointer`}
                >
                  <div className="h-5 flex items-center justify-center">
                    <DoneStamp
                      styleType={st.id}
                      colorKey={settings.doneStampColor}
                      bgIsLight={tokens.mode === "light"}
                      doneAt="2026-11-24 18:37"
                      dayYmd="2026-11-24"
                      layout={settings.doneTimeLayout}
                      animate={false}
                    />
                  </div>
                  <div className="text-[10.5px] leading-none">{st.label}</div>
                </button>
              );
            })}
          </div>

          <div className="pt-1 space-y-1.5">
            <span className="text-[11px] ap-muted font-medium block">完成时间位置</span>
            <div className="grid grid-cols-2 gap-1.5">
              {DONE_TIME_LAYOUTS.map((opt) => {
                const active = settings.doneTimeLayout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ doneTimeLayout: opt.id })}
                    className={`${btn(active)} flex flex-col items-start px-2.5 py-1.5 rounded-lg cursor-pointer`}
                  >
                    <span className="text-[11px] font-medium leading-tight">{opt.label}</span>
                    <span className="text-[10px] ap-muted leading-tight mt-0.5 font-normal">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 4. Unified Navigation Bar (Mode + Shared Size + Sidebar & Topbar Styles) */}
        <div className="ap-divide space-y-2 pt-2 border-t">
          <div className="flex items-center justify-between">
            <span className="text-[11px] ap-muted font-medium">导航栏</span>
            <span className="text-[10px] ap-muted">
              {(settings.navLayoutMode || "auto") === "auto"
                ? "大窗侧栏 · 小中窗顶栏"
                : settings.navLayoutMode === "sidebar"
                  ? "已固定左侧边栏"
                  : "已固定顶部标签"}
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] ap-muted shrink-0">模式</span>
              <div className="grid grid-cols-3 gap-1 flex-1 max-w-[186px]">
                {(
                  [
                    { id: "auto", label: "自动" },
                    { id: "sidebar", label: "侧边栏" },
                    { id: "topbar", label: "顶部标签" }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ navLayoutMode: opt.id })}
                    className={`${btn((settings.navLayoutMode || "auto") === opt.id)} py-1 px-1 rounded-md text-[10.5px] cursor-pointer`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] ap-muted shrink-0">尺寸</span>
              <div className="grid grid-cols-3 gap-1 flex-1 max-w-[186px]">
                {(
                  [
                    { id: "sm", label: "S" },
                    { id: "md", label: "M" },
                    { id: "lg", label: "L" }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ projectBarSize: opt.id })}
                    className={`${btn((settings.projectBarSize || "sm") === opt.id)} py-1 px-1 rounded-md text-[10.5px] cursor-pointer`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {(settings.navLayoutMode || "auto") !== "topbar" && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] ap-muted shrink-0">侧栏宽度</span>
                <div className="grid grid-cols-3 gap-1 flex-1 max-w-[186px]">
                  {(
                    [
                      { id: "compact", label: "窄" },
                      { id: "normal", label: "标准" },
                      { id: "wide", label: "宽" }
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdate({ sidebarWidth: opt.id })}
                      className={`${btn((settings.sidebarWidth || "normal") === opt.id)} py-1 px-1 rounded-md text-[10.5px] cursor-pointer`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(settings.navLayoutMode || "auto") !== "sidebar" &&
              (
                [
                  {
                    label: "顶栏宽度",
                    cols: 3,
                    current: settings.projectBarTitleWidth || "med",
                    key: "projectBarTitleWidth",
                    opts: [
                      { id: "short", label: "短" },
                      { id: "med", label: "适中" },
                      { id: "full", label: "完整" }
                    ]
                  },
                  {
                    label: "顶栏排布",
                    cols: 2,
                    current: settings.projectBarLayout || "scroll",
                    key: "projectBarLayout",
                    opts: [
                      { id: "scroll", label: "单行横滚" },
                      { id: "wrap", label: "多行折行" }
                    ]
                  },
                  {
                    label: "顶栏样式",
                    cols: 3,
                    current: settings.projectBarStyle || "pill",
                    key: "projectBarStyle",
                    opts: [
                      { id: "pill", label: "胶囊" },
                      { id: "bar", label: "进度条" },
                      { id: "line", label: "下划线" }
                    ]
                  }
                ] as const
              ).map((row) => (
                <div key={row.key} className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] ap-muted shrink-0">{row.label}</span>
                  <div
                    className={`grid ${row.cols === 2 ? "grid-cols-2" : "grid-cols-3"} gap-1 flex-1 max-w-[186px]`}
                  >
                    {row.opts.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdate({ [row.key]: opt.id } as Partial<AppSettings>)}
                        className={`${btn(row.current === opt.id)} py-1 px-1 rounded-md text-[10.5px] cursor-pointer`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        </div>

        {/* 5. Typography & Opacity Sliders */}
        <div className="ap-divide space-y-2.5 pt-2 border-t">
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] ap-muted">
              <span>字号</span>
              <span className="tabular-nums">{settings.fontSize}px</span>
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
            <div className="flex justify-between text-[11px] ap-muted">
              <span>行距</span>
              <span className="tabular-nums">{settings.lineHeight.toFixed(2)}</span>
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
            <div className="flex justify-between text-[11px] ap-muted">
              <span>背景不透明度</span>
              <span className="tabular-nums">{settings.bgOpacity}%</span>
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
        <div className="ap-divide space-y-2 pt-2 border-t">
          <span className="text-[11px] ap-muted font-medium block">层级导轨</span>
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                { id: "rounded", label: "圆角" },
                { id: "minimal", label: "竖线" },
                { id: "classic", label: "直角" },
                { id: "off", label: "关闭" }
              ] as const
            ).map((opt) => {
              const active = (settings.treeGuideStyle ?? "rounded") === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdate({ treeGuideStyle: opt.id })}
                  className={`${btn(active)} py-1 px-1 rounded-md text-[11px] cursor-pointer`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="text-[11px] ap-muted font-medium pt-1">周视图与窗口</div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onUpdate({ weekMode: "rolling" })}
              className={`${btn(settings.weekMode === "rolling")} py-1.5 px-2 rounded-lg cursor-pointer`}
            >
              今天起 7 天
            </button>
            <button
              type="button"
              onClick={() => onUpdate({ weekMode: "natural" })}
              className={`${btn(settings.weekMode === "natural")} py-1.5 px-2 rounded-lg cursor-pointer`}
            >
              自然周 一~日
            </button>
          </div>

          <label className="flex items-center justify-between pt-1 cursor-pointer">
            <span>空日期单行紧凑</span>
            <input
              type="checkbox"
              checked={settings.compactEmpty}
              onChange={(e) => onUpdate({ compactEmpty: e.target.checked })}
            />
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <span>贴边自动折叠</span>
            <input
              type="checkbox"
              checked={settings.edgeAutoFold}
              onChange={(e) => onUpdate({ edgeAutoFold: e.target.checked })}
            />
          </label>

          <div className="ap-divide pt-2 border-t space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] ap-muted font-medium">日程提醒</span>
              <button
                type="button"
                onClick={onTestNotification}
                className="ap-btn text-[10px] px-2 py-0.5 rounded cursor-pointer"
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
                  className={`${btn(settings.reminderLeadMinutes === opt.val)} py-1 rounded-md text-[11px] cursor-pointer`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <label className="flex items-center justify-between cursor-pointer">
              <span>顶部显示近期日程条</span>
              <input
                type="checkbox"
                checked={settings.showUpcomingBar}
                onChange={(e) => onUpdate({ showUpcomingBar: e.target.checked })}
              />
            </label>
          </div>

          <div className="ap-divide pt-1.5 border-t space-y-1.5">
            <div className="text-[10px] ap-muted font-mono-code truncate" title={flowNoteDir}>
              {flowNoteDir}
            </div>
            <button
              type="button"
              onClick={onOpenFolder}
              className="ap-btn w-full py-1.5 rounded-lg cursor-pointer"
            >
              打开数据目录
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
