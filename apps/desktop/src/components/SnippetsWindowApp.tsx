import React, { useEffect, useState } from "react";
import type { AppSettings } from "../types";
import {
  DEFAULT_SETTINGS,
  loadUserCustomFonts,
  listenDataDirChanged,
  closeSnippetsWindow,
  listenExternalSettingsFileChange,
  listenMaximizeChanged,
  listenSettingsSync,
  listenSnippetsDraft,
  loadSettings
} from "../storage";
import {
  BUILTIN_FONTS,
  buildEffectiveFontFamily,
  buildUnifiedUiFontFamily,
  computeEffectiveUiScale
} from "../themes";
import { isLightColor } from "../utils";
import { SnippetClipboardPanel } from "./SnippetClipboardPanel";

export const SnippetsWindowApp: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [customFonts, setCustomFonts] = useState<Awaited<ReturnType<typeof loadUserCustomFonts>>>([]);
  useEffect(() => {
    let off: (() => void) | null = null;
    const reload = () => { void loadUserCustomFonts().then(setCustomFonts).catch(() => {}); };
    reload();
    listenDataDirChanged(reload).then((fn) => { off = fn; });
    return () => { off?.(); };
  }, []);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 400
  );
  const [isMaximized, setIsMaximized] = useState(false);
  const [draftText, setDraftText] = useState<string | null>(null);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    loadSettings().then((s) => {
      if (s) setSettings((prev) => ({ ...prev, ...s }));
    });
    let unlistenSync: (() => void) | null = null;
    let unlistenFile: (() => void) | null = null;
    let unlistenMax: (() => void) | null = null;
    let unlistenDraft: (() => void) | null = null;

    listenSettingsSync((patch) => {
      setSettings((prev) => ({ ...prev, ...patch }));
    }).then((fn) => {
      unlistenSync = fn;
    });
    listenExternalSettingsFileChange((patch) => {
      setSettings((prev) => ({ ...prev, ...patch }));
    }).then((fn) => {
      unlistenFile = fn;
    });
    listenMaximizeChanged((payload) => {
      if (payload.label === "snippets") {
        setIsMaximized(Boolean(payload.maximized));
      }
    }).then((fn) => {
      unlistenMax = fn;
    });
    listenSnippetsDraft((txt) => {
      setDraftText(txt);
    }).then((fn) => {
      unlistenDraft = fn;
    });

    return () => {
      unlistenSync?.();
      unlistenFile?.();
      unlistenMax?.();
      unlistenDraft?.();
    };
  }, []);

  // Sync dual-endpoint UI font scale and unified font family with global Settings
  useEffect(() => {
    const uiScale = computeEffectiveUiScale(
      settings.uiFontScale,
      settings.uiFontScaleWide,
      settings.uiFontAutoScale,
      viewportWidth
    );
    const activeFont =
      [...BUILTIN_FONTS, ...customFonts].find((f) => f.id === settings.fontId) || BUILTIN_FONTS[0];
    const root = document.documentElement;
    root.style.setProperty("--fn-ui-scale", String(uiScale));
    root.style.setProperty(
      "--fn-font-ui",
      buildUnifiedUiFontFamily(activeFont, settings.latinTimesNewRoman, settings.latinFontId)
    );
    root.style.setProperty(
      "--fn-font-content",
      buildEffectiveFontFamily(activeFont, settings.latinTimesNewRoman, settings.latinFontId)
    );
  }, [settings, viewportWidth, customFonts]);

  const accentColor = settings.headerColor || "#b06236";
  const bgIsLight = isLightColor(settings.bgColor || "#fcfaf5");

  return (
    <SnippetClipboardPanel
      open
      standalone
      isMaximized={isMaximized}
      accentColor={accentColor}
      bgIsLight={bgIsLight}
      pendingDraftText={draftText}
      onClearPendingDraft={() => setDraftText(null)}
      onClose={() => void closeSnippetsWindow()}
    />
  );
};
