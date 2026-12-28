import React, { useEffect, useState } from "react";
import type { AppSettings, InspirationItem, ProjectTask } from "../types";
import {
  DEFAULT_SETTINGS,
  loadUserCustomFonts,
  listenDataDirChanged,
  closeInspirationWindow,
  listenExternalSettingsFileChange,
  listenInspirationChanges,
  listenInspirationDraft,
  listenMaximizeChanged,
  listenProjectChanges,
  listenProjectDeleted,
  listenSettingsSync,
  loadAllProjects,
  loadInspirationPool,
  loadSettings,
  saveInspirationPool,
  saveProject
} from "../storage";
import {
  BUILTIN_FONTS,
  buildEffectiveFontFamily,
  buildUnifiedUiFontFamily,
  computeEffectiveUiScale
} from "../themes";
import { isLightColor } from "../utils";
import { InspirationPoolPanel } from "./InspirationPoolPanel";

export const InspirationWindowApp: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [items, setItems] = useState<InspirationItem[]>([]);
  const [projects, setProjects] = useState<Record<string, ProjectTask>>({});
  const [customFonts, setCustomFonts] = useState<Awaited<ReturnType<typeof loadUserCustomFonts>>>([]);
  useEffect(() => {
    let off: (() => void) | null = null;
    const reload = () => { void loadUserCustomFonts().then(setCustomFonts).catch(() => {}); };
    reload();
    listenDataDirChanged(reload).then((fn) => { off = fn; });
    return () => { off?.(); };
  }, []);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 430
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
    loadInspirationPool().then((list) => setItems(list));
    loadAllProjects().then((map) => setProjects(map));

    let unlistenSync: (() => void) | null = null;
    let unlistenFile: (() => void) | null = null;
    let unlistenMax: (() => void) | null = null;
    let unlistenDraft: (() => void) | null = null;
    let unlistenInsp: (() => void) | null = null;
    let unlistenProj: (() => void) | null = null;
    let unlistenProjDel: (() => void) | null = null;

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
      if (payload.label === "inspiration") {
        setIsMaximized(Boolean(payload.maximized));
      }
    }).then((fn) => {
      unlistenMax = fn;
    });
    listenInspirationDraft((txt) => {
      setDraftText(txt);
    }).then((fn) => {
      unlistenDraft = fn;
    });
    listenInspirationChanges((list) => {
      setItems(list);
    }).then((fn) => {
      unlistenInsp = fn;
    });
    listenProjectChanges(() => {
      loadAllProjects().then((map) => setProjects(map));
    }).then((fn) => {
      unlistenProj = fn;
    });
    listenProjectDeleted(() => {
      loadAllProjects().then((map) => setProjects(map));
    }).then((fn) => {
      unlistenProjDel = fn;
    });

    return () => {
      unlistenSync?.();
      unlistenFile?.();
      unlistenMax?.();
      unlistenDraft?.();
      unlistenInsp?.();
      unlistenProj?.();
      unlistenProjDel?.();
    };
  }, []);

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

  const bgIsLight = isLightColor(settings.bgColor);

  const handleChangeItems = (next: InspirationItem[]) => {
    setItems(next);
    void saveInspirationPool(next);
  };

  const handleMutateProject = (projectId: string, updater: (prev: ProjectTask) => ProjectTask) => {
    setProjects((prev) => {
      const cur = prev[projectId];
      if (!cur) return prev;
      const next = updater(cur);
      void saveProject(next);
      return { ...prev, [projectId]: next };
    });
  };

  const handleCreateProject = (proj: ProjectTask) => {
    setProjects((prev) => ({ ...prev, [proj.id]: proj }));
    void saveProject(proj);
  };

  return (
    <InspirationPoolPanel
      open
      standaloneWindow
      isMaximized={isMaximized}
      items={items}
      projects={Object.values(projects)}
      accentColor={settings.headerColor}
      bgIsLight={bgIsLight}
      initialDraft={draftText}
      onConsumeInitialDraft={() => setDraftText(null)}
      onChangeItems={handleChangeItems}
      onMutateProject={handleMutateProject}
      onCreateProject={handleCreateProject}
      onClose={() => void closeInspirationWindow()}
    />
  );
};
