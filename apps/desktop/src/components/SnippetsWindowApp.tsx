import React, { useEffect, useState } from "react";
import type { AppSettings } from "../types";
import {
  closeSnippetsWindow,
  listenExternalSettingsFileChange,
  listenMaximizeChanged,
  listenSnippetsDraft,
  loadSettings
} from "../storage";
import { isLightColor } from "../utils";
import { SnippetClipboardPanel } from "./SnippetClipboardPanel";

export const SnippetsWindowApp: React.FC = () => {
  const [accentColor, setAccentColor] = useState("#b06236");
  const [bgIsLight, setBgIsLight] = useState(true);
  const [isMaximized, setIsMaximized] = useState(false);
  const [draftText, setDraftText] = useState<string | null>(null);

  useEffect(() => {
    const applySettings = (s: Partial<AppSettings> | null) => {
      if (!s) return;
      if (s.headerColor) setAccentColor(s.headerColor);
      if (s.bgColor) setBgIsLight(isLightColor(s.bgColor));
    };
    loadSettings().then(applySettings);
    let unlistenSettings: (() => void) | null = null;
    let unlistenMax: (() => void) | null = null;
    let unlistenDraft: (() => void) | null = null;

    listenExternalSettingsFileChange(applySettings).then((fn) => {
      unlistenSettings = fn;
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
      unlistenSettings?.();
      unlistenMax?.();
      unlistenDraft?.();
    };
  }, []);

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
