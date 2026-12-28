import React, { useEffect, useMemo, useState } from "react";
import type { AppSettings, FontProfile } from "../types";
import type { TextSelectionState } from "../inlineFormat";
import { BUILTIN_FONTS, buildEffectiveFontFamily, buildUnifiedUiFontFamily } from "../themes";
import {
  DEFAULT_SETTINGS,
  closeAppearanceWindow,
  emitAppearanceReady,
  emitApplySelectionColor,
  emitClearSelection,
  emitSettingsPatch,
  getFlowNoteDir,
  listenAppearanceFocusTab,
  listenDataDirChanged,
  listenSelectionState,
  listenSettingsSync,
  loadSettings,
  loadUserCustomFonts,
  openDataFolder,
  sendDesktopNotification
} from "../storage";
import { AppearancePopover } from "./AppearancePopover";

export const AppearanceWindowApp: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [customFonts, setCustomFonts] = useState<FontProfile[]>([]);
  const [flowNoteDir, setFlowNoteDir] = useState<string>("~/Timeflow");
  const [selectionState, setSelectionState] = useState<TextSelectionState>({
    active: false,
    preview: "",
    currentColor: null
  });
  const [focusTabSignal, setFocusTabSignal] = useState<{
    tab: "header" | "bg" | "text" | "ai";
    seq: number;
  } | null>(() => {
    const raw = new URLSearchParams(window.location.search).get("tab");
    if (raw === "header" || raw === "bg" || raw === "text" || raw === "ai") {
      return { tab: raw, seq: 1 };
    }
    return null;
  });

  useEffect(() => {
    let active = true;
    (async () => {
      const [loadedSettings, dir, userFonts] = await Promise.all([
        loadSettings(),
        getFlowNoteDir(),
        loadUserCustomFonts()
      ]);
      if (!active) return;
      setSettings(loadedSettings);
      setFlowNoteDir(dir);
      setCustomFonts(userFonts);
      emitAppearanceReady();
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const cleanups: Array<() => void> = [];
    listenSettingsSync((next) => setSettings(next)).then((u) => u && cleanups.push(u));
    listenSelectionState((next) => setSelectionState(next)).then((u) => u && cleanups.push(u));
    listenAppearanceFocusTab((tab) => {
      setFocusTabSignal((prev) => ({ tab, seq: (prev?.seq ?? 0) + 1 }));
    }).then((u) => u && cleanups.push(u));
    listenDataDirChanged((nextDir) => {
      setFlowNoteDir(nextDir);
      loadUserCustomFonts().then(setCustomFonts).catch(() => {});
    }).then((u) => u && cleanups.push(u));
    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, []);

  const allFonts = useMemo(() => [...BUILTIN_FONTS, ...customFonts], [customFonts]);
  const activeFont = useMemo(
    () =>
      allFonts.find((f) => f.id === settings.fontId) ||
      BUILTIN_FONTS.find((f) => f.id === "std-kai") ||
      BUILTIN_FONTS[0],
    [allFonts, settings.fontId]
  );

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(
      "--fn-font-ui",
      buildUnifiedUiFontFamily(activeFont, settings.latinTimesNewRoman, settings.latinFontId)
    );
    root.style.setProperty(
      "--fn-font-content",
      buildEffectiveFontFamily(activeFont, settings.latinTimesNewRoman, settings.latinFontId)
    );
    const base = typeof settings.uiFontScale === "number" ? settings.uiFontScale / 100 : 1;
    const clamped = Math.max(0.9, Math.min(1.15, base));
    root.style.setProperty("--fn-ui-scale", clamped.toFixed(3));
  }, [activeFont, settings.latinTimesNewRoman, settings.latinFontId, settings.uiFontScale]);

  const handleUpdate = (patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    emitSettingsPatch(patch);
  };

  return (
    <div className="w-full h-full p-2 bg-transparent">
    <AppearancePopover
      standalone
      settings={settings}
      allFonts={allFonts}
      flowNoteDir={flowNoteDir}
      selectionState={selectionState}
      focusTabSignal={focusTabSignal}
      onUpdate={handleUpdate}
      onApplySelectionColor={(hex) => {
        setSelectionState((prev) => (prev.active ? { ...prev, currentColor: hex } : prev));
        emitApplySelectionColor(hex);
      }}
      onClearSelection={() => {
        setSelectionState({ active: false, preview: "", currentColor: null });
        emitClearSelection();
      }}
      onOpenFolder={() => openDataFolder()}
      onTestNotification={() =>
        sendDesktopNotification(
          "FlowNote 会议提醒测试",
          "如果你看到了这条通知，说明 Windows 原生桌面提醒已正常工作！"
        )
      }
      onClose={() => closeAppearanceWindow()}
    />
    </div>
  );
};
