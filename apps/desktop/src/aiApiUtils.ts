import type {
  AiApiConfig,
  AiCustomProfile,
  AiProviderId,
  AiProviderSlot,
  AppSettings,
  BuiltInAiProvider
} from "./types";

export interface AiPresetMeta {
  id: AiProviderId;
  label: string;
  baseUrl: string;
  model: string;
  free?: boolean;
  hint: string;
}

export const AI_PRESET_DEFAULTS: Record<BuiltInAiProvider, { baseUrl: string; model: string; label: string }> = {
  zhipu: {
    label: "智谱 GLM",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-flash"
  },
  siliconflow: {
    label: "硅基流动",
    baseUrl: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen2.5-7B-Instruct"
  },
  ollama: {
    label: "本地 Ollama",
    baseUrl: "http://localhost:11434/v1",
    model: "qwen2.5:7b"
  },
  deepseek: {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat"
  },
  qwen: {
    label: "通义千问",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus"
  },
  kimi: {
    label: "Kimi",
    baseUrl: "https://api.moonshot.cn/v1",
    model: "moonshot-v1-8k"
  },
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini"
  }
};

export function isLocalEndpointUrl(baseUrl?: string): boolean {
  const b = (baseUrl || "").trim().toLowerCase();
  return (
    b.startsWith("http://localhost") ||
    b.startsWith("http://127.0.0.1") ||
    b.startsWith("http://[::1]") ||
    b.startsWith("https://localhost") ||
    b.startsWith("https://127.0.0.1")
  );
}

export function isSlotReady(slot?: { baseUrl?: string; apiKey?: string; model?: string }): boolean {
  if (!slot) return false;
  if (slot.apiKey && slot.apiKey.trim().length > 0) return true;
  return isLocalEndpointUrl(slot.baseUrl) && Boolean(slot.model?.trim());
}

export interface NormalizedAiSettings {
  aiApi: AiApiConfig;
  aiProviderConfigs: Partial<Record<BuiltInAiProvider, AiProviderSlot>>;
  aiCustomProfiles: AiCustomProfile[];
  aiActiveCustomProfileId: string;
}

function makeCustomProfileId(): string {
  return `cp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Hydrate and auto-migrate legacy single-slot `settings.aiApi` into per-provider slots
 * and named custom profiles so zero existing user configs are ever lost.
 */
export function normalizeAiSettings(
  settings: Pick<
    AppSettings,
    "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
  >
): NormalizedAiSettings {
  const providerConfigs: Partial<Record<BuiltInAiProvider, AiProviderSlot>> = {
    ...(settings.aiProviderConfigs || {})
  };
  let customProfiles: AiCustomProfile[] = Array.isArray(settings.aiCustomProfiles)
    ? settings.aiCustomProfiles.map((p) => ({ ...p }))
    : [];
  let activeCustomId = settings.aiActiveCustomProfileId || "";

  const current: AiApiConfig = settings.aiApi
    ? {
        provider: settings.aiApi.provider || "zhipu",
        baseUrl: settings.aiApi.baseUrl ?? "",
        apiKey: settings.aiApi.apiKey ?? "",
        model: settings.aiApi.model ?? ""
      }
    : {
        provider: "zhipu",
        baseUrl: AI_PRESET_DEFAULTS.zhipu.baseUrl,
        apiKey: "",
        model: AI_PRESET_DEFAULTS.zhipu.model
      };

  // Auto-migrate legacy single-slot aiApi into its corresponding slot/profile if not already saved
  if (current.provider === "custom") {
    const existingActive = customProfiles.find((p) => p.id === activeCustomId);
    if (!existingActive) {
      if (customProfiles.length > 0) {
        activeCustomId = customProfiles[0].id;
      } else {
        const migratedId = activeCustomId || "cp_default";
        customProfiles = [
          {
            id: migratedId,
            name: "自定义接口 1",
            baseUrl: current.baseUrl,
            apiKey: current.apiKey,
            model: current.model
          }
        ];
        activeCustomId = migratedId;
      }
    }
  } else {
    const pid = current.provider as BuiltInAiProvider;
    if (!providerConfigs[pid] && (current.apiKey.trim() || current.model.trim() || current.baseUrl.trim())) {
      providerConfigs[pid] = {
        baseUrl: current.baseUrl,
        apiKey: current.apiKey,
        model: current.model
      };
    }
  }

  return {
    aiApi: current,
    aiProviderConfigs: providerConfigs,
    aiCustomProfiles: customProfiles,
    aiActiveCustomProfileId: activeCustomId
  };
}

/**
 * Update the currently active provider's config (or active custom profile) while keeping
 * `aiApi` and its remembered slot 100% in sync.
 */
export function patchActiveAiConfig(
  settings: Pick<
    AppSettings,
    "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
  >,
  patch: Partial<AiProviderSlot & { customName?: string }>
): Pick<
  AppSettings,
  "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
> {
  const norm = normalizeAiSettings(settings);
  const nextApi: AiApiConfig = {
    provider: norm.aiApi.provider,
    baseUrl: patch.baseUrl !== undefined ? patch.baseUrl : norm.aiApi.baseUrl,
    apiKey: patch.apiKey !== undefined ? patch.apiKey : norm.aiApi.apiKey,
    model: patch.model !== undefined ? patch.model : norm.aiApi.model
  };

  if (nextApi.provider === "custom") {
    let profiles = [...norm.aiCustomProfiles];
    let activeId = norm.aiActiveCustomProfileId;
    const idx = profiles.findIndex((p) => p.id === activeId);
    if (idx >= 0) {
      profiles[idx] = {
        ...profiles[idx],
        name: patch.customName !== undefined ? patch.customName : profiles[idx].name,
        baseUrl: nextApi.baseUrl,
        apiKey: nextApi.apiKey,
        model: nextApi.model
      };
    } else {
      const newId = activeId || makeCustomProfileId();
      profiles.push({
        id: newId,
        name: patch.customName || `自定义接口 ${profiles.length + 1}`,
        baseUrl: nextApi.baseUrl,
        apiKey: nextApi.apiKey,
        model: nextApi.model
      });
      activeId = newId;
    }
    return {
      aiApi: nextApi,
      aiProviderConfigs: norm.aiProviderConfigs,
      aiCustomProfiles: profiles,
      aiActiveCustomProfileId: activeId
    };
  }

  const pid = nextApi.provider as BuiltInAiProvider;
  const nextProviderConfigs: Partial<Record<BuiltInAiProvider, AiProviderSlot>> = {
    ...norm.aiProviderConfigs,
    [pid]: {
      baseUrl: nextApi.baseUrl,
      apiKey: nextApi.apiKey,
      model: nextApi.model
    }
  };
  return {
    aiApi: nextApi,
    aiProviderConfigs: nextProviderConfigs,
    aiCustomProfiles: norm.aiCustomProfiles,
    aiActiveCustomProfileId: norm.aiActiveCustomProfileId
  };
}

/**
 * Switch active provider cleanly:
 * 1) Archives the outgoing provider's latest edits into its own slot.
 * 2) Restores the incoming provider's remembered `{ baseUrl, apiKey, model }`.
 * 3) If the incoming provider was NEVER configured, strictly sets `apiKey: ""` and preset defaults
 *    (eliminating cross-provider API key leakage!).
 */
export function switchAiProvider(
  settings: Pick<
    AppSettings,
    "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
  >,
  nextProvider: AiProviderId
): Pick<
  AppSettings,
  "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
> {
  // First archive the current active config into its own slot
  const archived = patchActiveAiConfig(settings, {});
  const providerConfigs = { ...(archived.aiProviderConfigs || {}) };
  let customProfiles = [...(archived.aiCustomProfiles || [])];
  let activeCustomId = archived.aiActiveCustomProfileId || "";

  if (nextProvider === "custom") {
    if (customProfiles.length === 0) {
      const newId = makeCustomProfileId();
      customProfiles = [
        {
          id: newId,
          name: "自定义接口 1",
          baseUrl: "",
          apiKey: "",
          model: ""
        }
      ];
      activeCustomId = newId;
    }
    const target = customProfiles.find((p) => p.id === activeCustomId) || customProfiles[0];
    activeCustomId = target.id;
    return {
      aiApi: {
        provider: "custom",
        baseUrl: target.baseUrl,
        apiKey: target.apiKey,
        model: target.model
      },
      aiProviderConfigs: providerConfigs,
      aiCustomProfiles: customProfiles,
      aiActiveCustomProfileId: activeCustomId
    };
  }

  const saved = providerConfigs[nextProvider];
  const preset = AI_PRESET_DEFAULTS[nextProvider];
  return {
    aiApi: {
      provider: nextProvider,
      baseUrl: saved ? saved.baseUrl : preset.baseUrl,
      apiKey: saved ? saved.apiKey : "",
      model: saved ? saved.model : preset.model
    },
    aiProviderConfigs: providerConfigs,
    aiCustomProfiles: customProfiles,
    aiActiveCustomProfileId: activeCustomId
  };
}

export function selectCustomAiProfile(
  settings: Pick<
    AppSettings,
    "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
  >,
  profileId: string
): Pick<
  AppSettings,
  "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
> {
  const archived = patchActiveAiConfig(settings, {});
  const profiles = [...(archived.aiCustomProfiles || [])];
  const target = profiles.find((p) => p.id === profileId);
  if (!target) return archived;
  return {
    aiApi: {
      provider: "custom",
      baseUrl: target.baseUrl,
      apiKey: target.apiKey,
      model: target.model
    },
    aiProviderConfigs: archived.aiProviderConfigs,
    aiCustomProfiles: profiles,
    aiActiveCustomProfileId: target.id
  };
}

export function addCustomAiProfile(
  settings: Pick<
    AppSettings,
    "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
  >,
  name?: string
): Pick<
  AppSettings,
  "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
> {
  const archived = patchActiveAiConfig(settings, {});
  const profiles = [...(archived.aiCustomProfiles || [])];
  const newProfile: AiCustomProfile = {
    id: makeCustomProfileId(),
    name: (name || "").trim() || `自定义接口 ${profiles.length + 1}`,
    baseUrl: "",
    apiKey: "",
    model: ""
  };
  profiles.push(newProfile);
  return {
    aiApi: {
      provider: "custom",
      baseUrl: "",
      apiKey: "",
      model: ""
    },
    aiProviderConfigs: archived.aiProviderConfigs,
    aiCustomProfiles: profiles,
    aiActiveCustomProfileId: newProfile.id
  };
}

export function deleteCustomAiProfile(
  settings: Pick<
    AppSettings,
    "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
  >,
  profileId: string
): Pick<
  AppSettings,
  "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
> {
  const archived = patchActiveAiConfig(settings, {});
  const remaining = (archived.aiCustomProfiles || []).filter((p) => p.id !== profileId);
  if (remaining.length === 0) {
    const fresh: AiCustomProfile = {
      id: makeCustomProfileId(),
      name: "自定义接口 1",
      baseUrl: "",
      apiKey: "",
      model: ""
    };
    return {
      aiApi:
        archived.aiApi?.provider === "custom"
          ? { provider: "custom", baseUrl: "", apiKey: "", model: "" }
          : archived.aiApi,
      aiProviderConfigs: archived.aiProviderConfigs,
      aiCustomProfiles: [fresh],
      aiActiveCustomProfileId: fresh.id
    };
  }
  const nextActive =
    remaining.find((p) => p.id === archived.aiActiveCustomProfileId) || remaining[0];
  return {
    aiApi:
      archived.aiApi?.provider === "custom"
        ? {
            provider: "custom",
            baseUrl: nextActive.baseUrl,
            apiKey: nextActive.apiKey,
            model: nextActive.model
          }
        : archived.aiApi,
    aiProviderConfigs: archived.aiProviderConfigs,
    aiCustomProfiles: remaining,
    aiActiveCustomProfileId: nextActive.id
  };
}

export function isBuiltInProviderConfigured(
  settings: Pick<
    AppSettings,
    "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
  >,
  provider: AiProviderId
): boolean {
  const norm = normalizeAiSettings(settings);
  if (provider === "custom") {
    return norm.aiCustomProfiles.some((p) => isSlotReady(p));
  }
  const slot =
    norm.aiApi.provider === provider ? norm.aiApi : norm.aiProviderConfigs[provider];
  return isSlotReady(slot);
}

export interface ReadyAiProfileItem {
  key: string;
  provider: AiProviderId;
  customProfileId?: string;
  label: string;
  model: string;
  active: boolean;
}

export function listReadyAiProfiles(
  settings: Pick<
    AppSettings,
    "aiApi" | "aiProviderConfigs" | "aiCustomProfiles" | "aiActiveCustomProfileId"
  >
): ReadyAiProfileItem[] {
  const norm = normalizeAiSettings(settings);
  const out: ReadyAiProfileItem[] = [];
  (Object.keys(AI_PRESET_DEFAULTS) as BuiltInAiProvider[]).forEach((pid) => {
    const slot = norm.aiApi.provider === pid ? norm.aiApi : norm.aiProviderConfigs[pid];
    if (isSlotReady(slot)) {
      out.push({
        key: `builtin:${pid}`,
        provider: pid,
        label: AI_PRESET_DEFAULTS[pid].label,
        model: slot!.model || AI_PRESET_DEFAULTS[pid].model,
        active: norm.aiApi.provider === pid
      });
    }
  });
  for (const cp of norm.aiCustomProfiles) {
    if (isSlotReady(cp)) {
      out.push({
        key: `custom:${cp.id}`,
        provider: "custom",
        customProfileId: cp.id,
        label: cp.name || "自定义接口",
        model: cp.model || "custom",
        active: norm.aiApi.provider === "custom" && norm.aiActiveCustomProfileId === cp.id
      });
    }
  }
  return out;
}
