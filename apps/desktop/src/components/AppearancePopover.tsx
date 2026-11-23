import React, { useRef } from "react";
import type { AppSettings, FontProfile, ThemePreset } from "../types";
import { THEME_PRESETS, buildEffectiveFontFamily } from "../themes";
import { isLightColor } from "../utils";
import { ColorPicker } from "./ColorPicker";
import { CloseIcon, ImageIcon } from "./Icons";

interface AppearancePopoverProps {
  settings: AppSettings;
  allFonts: FontProfile[];
  flowNoteDir: string;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onOpenFolder: () => void;
  onTestNotification: () => void;
  onClose: () => void;
}

export const AppearancePopover: React.FC<AppearancePopoverProps> = ({
  settings,
  allFonts,
  flowNoteDir,
  onUpdate,
  onOpenFolder,
  onTestNotification,
  onClose
}) => {
  const bgFileRef = useRef<HTMLInputElement>(null);

  const calligraphyFonts = allFonts.filter((f) => f.category === "calligraphy");
  const classicFonts = allFonts.filter((f) => f.category === "classic");

  const applyTheme = (preset: ThemePreset) => {
    const patch: Partial<AppSettings> = {
      headerColor: preset.headerColor,
      bgColor: preset.bgColor,
      textColor: null,
      bgOpacity: preset.bgOpacity,
      bgImage: null
    };
    if (preset.recommendedFont) {
      patch.fontId = preset.recommendedFont;
    }
    onUpdate(patch);
  };

  const handleBgUpload = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onUpdate({
        bgImage: String(reader.result || ""),
        bgOpacity: settings.bgOpacity > 84 ? 76 : settings.bgOpacity
      });
    };
    reader.readAsDataURL(file);
    ev.target.value = "";
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="glass-popover absolute top-11 right-2.5 w-[312px] max-h-[calc(100%-56px)] overflow-y-auto fine-scroll z-30 rounded-xl p-4 space-y-4 text-xs font-ui"
    >
      <div className="flex items-center justify-between pb-2 border-b border-white/10">
        <span className="font-semibold tracking-tight">外观 · 书法字体 · 主题定制</span>
        <button type="button" onClick={onClose} className="icon-btn w-6 h-6 text-white/60 hover:text-white">
          <CloseIcon size={13} />
        </button>
      </div>

      {/* 1. 10 Curated Theme Presets */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-white/55 font-medium">精选主题预设（10 套）</span>
          <span className="text-[10px] text-white/40">一键换装</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {THEME_PRESETS.map((preset) => {
            const active =
              settings.headerColor.toLowerCase() === preset.headerColor.toLowerCase() &&
              settings.bgColor.toLowerCase() === preset.bgColor.toLowerCase();
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyTheme(preset)}
                className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-left cursor-pointer transition-colors ${
                  active
                    ? "border-[#63c76a] bg-white/14"
                    : "border-white/10 bg-white/5 hover:bg-white/10"
                }`}
              >
                <span
                  className="w-4 h-4 rounded-full shrink-0 border border-white/25"
                  style={{
                    background: `linear-gradient(135deg, ${preset.headerColor} 48%, ${preset.bgColor} 48%)`
                  }}
                />
                <div className="min-w-0">
                  <div className="text-xs leading-tight font-medium truncate">{preset.name}</div>
                  <div className="text-[10px] text-white/45 truncate">{preset.tag}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Built-in Interactive 2D HSV Color Picker */}
      <div className="pt-1 border-t border-white/10 space-y-2.5">
        <ColorPicker
          headerColor={settings.headerColor}
          bgColor={settings.bgColor}
          textColor={settings.textColor}
          autoTextColor={isLightColor(settings.bgColor) ? "#1e2022" : "#eceef0"}
          onChangeHeaderColor={(headerColor) => onUpdate({ headerColor })}
          onChangeBgColor={(bgColor) => onUpdate({ bgColor })}
          onChangeTextColor={(textColor) => onUpdate({ textColor })}
        />

        {/* Custom Background Image */}
        <div className="flex items-center gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => bgFileRef.current?.click()}
            className="flex-1 py-1.5 px-2.5 rounded-lg bg-white/8 hover:bg-white/14 border border-white/10 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ImageIcon size={13} />
            <span>上传自定义背景图</span>
          </button>
          {settings.bgImage && (
            <button
              type="button"
              onClick={() => onUpdate({ bgImage: null, bgOpacity: 93 })}
              className="py-1.5 px-2.5 rounded-lg bg-white/8 hover:bg-white/16 border border-white/10 cursor-pointer"
            >
              清除
            </button>
          )}
          <input ref={bgFileRef} type="file" accept="image/*" className="hidden" onChange={handleBgUpload} />
        </div>
      </div>

      {/* 3. Calligraphy & Classic Font Library */}
      <div className="space-y-2.5 pt-1 border-t border-white/10">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-white/55 font-medium">东方书法风格字体</span>
          <span className="text-[10px] text-white/45">支持放入本地 .ttf</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {calligraphyFonts.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onUpdate({ fontId: f.id })}
              className={`text-left px-2.5 py-2 rounded-lg border cursor-pointer transition-colors ${
                settings.fontId === f.id
                  ? "border-[#63c76a] bg-white/14"
                  : "border-white/10 bg-white/5 hover:bg-white/10"
              }`}
            >
              <div
                className="text-[13px] leading-snug"
                style={{ fontFamily: buildEffectiveFontFamily(f, settings.latinTimesNewRoman) }}
              >
                {f.label}
              </div>
              <div className="text-[10px] text-white/50 mt-0.5 truncate">{f.sample}</div>
            </button>
          ))}
        </div>

        <div className="text-[11px] text-white/55 font-medium pt-1">经典日常字体</div>
        <div className="grid grid-cols-2 gap-1.5">
          {classicFonts.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onUpdate({ fontId: f.id })}
              className={`text-left px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors ${
                settings.fontId === f.id
                  ? "border-[#63c76a] bg-white/14"
                  : "border-white/10 bg-white/5 hover:bg-white/10"
              }`}
            >
              <div
                className="text-xs leading-tight"
                style={{ fontFamily: buildEffectiveFontFamily(f, settings.latinTimesNewRoman) }}
              >
                {f.label}
              </div>
              <div className="text-[10px] text-white/45 mt-0.5 truncate">{f.sample}</div>
            </button>
          ))}
        </div>

        <label className="flex items-center justify-between pt-1 cursor-pointer text-white/85">
          <span className="flex flex-col">
            <span>英文与数字默认新罗马字体</span>
            <span className="text-[10px] text-white/45" style={{ fontFamily: '"Times New Roman", serif' }}>
              Times New Roman · 2026.11.22 / P191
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

      {/* 4. Typography & Opacity Sliders */}
      <div className="space-y-2.5 pt-1 border-t border-white/10">
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-white/65">
            <span>字号大小</span>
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
            <span>行距舒适度</span>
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
            <span>背景不透明度（毛玻璃感）</span>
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

      {/* 5. Behavior & Data Directory */}
      <div className="space-y-2 pt-1 border-t border-white/10">
        <div className="text-[11px] text-white/55 font-medium">周视图与窗口行为</div>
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
          <span>空日期保持单行紧凑</span>
          <input
            type="checkbox"
            checked={settings.compactEmpty}
            onChange={(e) => onUpdate({ compactEmpty: e.target.checked })}
          />
        </label>

        <label className="flex items-center justify-between cursor-pointer text-white/80">
          <span>拖至屏幕边缘自动贴边折叠</span>
          <input
            type="checkbox"
            checked={settings.edgeAutoFold}
            onChange={(e) => onUpdate({ edgeAutoFold: e.target.checked })}
          />
        </label>

        {/* 6. Meeting Reminders & Upcoming Strip */}
        <div className="pt-2 border-t border-white/10 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-white/55 font-medium">会议通知与会前提醒</span>
            <button
              type="button"
              onClick={onTestNotification}
              className="text-[10px] px-2 py-0.5 rounded bg-white/10 hover:bg-white/18 text-white/85 cursor-pointer"
            >
              测试弹窗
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
            <span>顶部显示近期 3 天会议条</span>
            <input
              type="checkbox"
              checked={settings.showUpcomingBar}
              onChange={(e) => onUpdate({ showUpcomingBar: e.target.checked })}
            />
          </label>
        </div>

        <div className="pt-1.5 border-t border-white/10 space-y-1.5">
          <div className="text-[10px] text-white/45 font-mono-code truncate" title={flowNoteDir}>
            数据目录：{flowNoteDir}
          </div>
          <button
            type="button"
            onClick={onOpenFolder}
            className="w-full py-1.5 rounded-lg bg-white/8 hover:bg-white/14 border border-white/10 text-white/85 cursor-pointer"
          >
            打开本地 FlowNote 目录（可放自定义 .ttf）
          </button>
        </div>
      </div>
    </div>
  );
};
