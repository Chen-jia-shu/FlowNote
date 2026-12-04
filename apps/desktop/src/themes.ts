import type { FontProfile, ThemePreset } from "./types";

/**
 * 12 款内置排版字体（含 6 款东方书法风格 + 6 款经典实用字体）。
 * 所有内置开源书法 .ttf 均配置了 CJK unicode-range，
 * 开启 latinTimesNewRoman 后，英文与数字默认全部以 Times New Roman（新罗马字体）优雅渲染。
 */
export const BUILTIN_FONTS: FontProfile[] = [
  {
    id: "cal-huang",
    label: "黄庭坚行书",
    sample: "",
    category: "calligraphy",
    cjkStack: '"FZHuangTingJian", "FlowZhiMangXing", "STXingkai", "KaiTi", serif'
  },
  {
    id: "cal-mao",
    label: "毛体狂草",
    sample: "",
    category: "calligraphy",
    cjkStack: '"MaoTi", "FZMaoTi", "FlowLiuJianMaoCao", "STXingkai", cursive'
  },
  {
    id: "cal-ou",
    label: "欧阳询楷书",
    sample: "",
    category: "calligraphy",
    cjkStack: '"FZOuYangXun", "OuTi", "FlowMaShanZheng", "STZhongsong", "KaiTi", serif'
  },
  {
    id: "cal-longcang",
    label: "龙藏行草",
    sample: "",
    category: "calligraphy",
    cjkStack: '"FlowLongCang", "STXingkai", cursive'
  },
  {
    id: "cal-shoujin",
    label: "瘦金体",
    sample: "",
    category: "calligraphy",
    cjkStack: '"FZShouJinShu", "ShouJinTi", "FlowShouJin", "STFangsong", serif'
  },
  {
    id: "cal-wang",
    label: "兰亭行楷",
    sample: "",
    category: "calligraphy",
    cjkStack: '"STXingkai", "FZXingKai-S04S", "FlowZhiMangXing", "KaiTi", serif'
  },
  {
    id: "std-system",
    label: "系统默认",
    sample: "",
    category: "classic",
    cjkStack: '"Segoe UI Variable Text", "Microsoft YaHei UI", "PingFang SC", sans-serif'
  },
  {
    id: "std-song",
    label: "宋体",
    sample: "",
    category: "classic",
    cjkStack: '"Songti SC", "SimSun", "Noto Serif SC", serif'
  },
  {
    id: "std-kai",
    label: "楷体",
    sample: "",
    category: "classic",
    cjkStack: '"KaiTi", "STKaiti", "Kaiti SC", serif'
  },
  {
    id: "std-fangsong",
    label: "仿宋",
    sample: "",
    category: "classic",
    cjkStack: '"FangSong", "STFangsong", serif'
  },
  {
    id: "std-round",
    label: "圆体",
    sample: "",
    category: "classic",
    cjkStack: '"YouYuan", "Hiragino Maru Gothic ProN", "Microsoft YaHei UI", sans-serif'
  },
  {
    id: "std-mono",
    label: "等宽代码",
    sample: "",
    category: "classic",
    cjkStack: '"Cascadia Code", "JetBrains Mono", Consolas, "Microsoft YaHei UI", monospace'
  }
];

export interface CuratedThemeTokens {
  /** Curated theme id, e.g. "warm-paper" */
  id: string;
  mode: "light" | "dark";
  /** True when shellBg is a CSS gradient (must be applied via backgroundImage) */
  isGradientShell: boolean;
  shellBg: string;
  canvasBg: string;
  cardBg: string;
  popoverBg: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  canvasShadow: string;
}

type Palette = {
  shell: string;
  canvas: string;
  card: string;
  pop: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  soft: string;
  /** Solid hex used for settings.bgColor (luminance detection & legacy fallbacks) */
  solid: string;
};

export interface CuratedTheme {
  id: string;
  name: string;
  /** Legacy numeric alias kept for backward compatibility with older settings.json */
  legacy?: "1" | "2" | "3";
  light: Palette;
  dark: Palette;
}

export const CURATED_THEMES: CuratedTheme[] = [
  {
    id: "warm-paper",
    name: "暖纸",
    legacy: "1",
    light: { shell: "#F2EFE9", canvas: "#FAF8F3", card: "#FFFFFF", pop: "rgba(250,248,243,0.97)", border: "rgba(58,50,38,0.10)", text: "#26231E", muted: "#7C7468", accent: "#9E3B33", soft: "rgba(158,59,51,0.09)", solid: "#FAF8F3" },
    dark: { shell: "#151412", canvas: "#1B1A17", card: "#22201C", pop: "rgba(29,27,24,0.97)", border: "rgba(235,226,210,0.09)", text: "#EAE4D9", muted: "#938B7E", accent: "#C95B4E", soft: "rgba(201,91,78,0.14)", solid: "#1B1A17" }
  },
  {
    id: "pure-white",
    name: "纯白",
    legacy: "2",
    light: { shell: "#F3F4F6", canvas: "#FFFFFF", card: "#FFFFFF", pop: "rgba(255,255,255,0.97)", border: "rgba(15,23,42,0.08)", text: "#111827", muted: "#6B7280", accent: "#3B5BDB", soft: "rgba(59,91,219,0.08)", solid: "#FFFFFF" },
    dark: { shell: "#0B0D12", canvas: "#12151C", card: "#171B24", pop: "rgba(20,24,33,0.97)", border: "rgba(255,255,255,0.08)", text: "#F3F4F6", muted: "#8B93A7", accent: "#6C8BFF", soft: "rgba(108,139,255,0.13)", solid: "#12151C" }
  },
  {
    id: "mist-blue",
    name: "雾蓝",
    legacy: "3",
    light: { shell: "linear-gradient(135deg, #DCE7F5 0%, #E7E3F3 52%, #E2EFEA 100%)", canvas: "rgba(255,255,255,0.88)", card: "rgba(255,255,255,0.94)", pop: "rgba(250,252,255,0.96)", border: "rgba(30,41,59,0.09)", text: "#18202C", muted: "#5F6C80", accent: "#2563EB", soft: "rgba(37,99,235,0.10)", solid: "#EEF3FA" },
    dark: { shell: "linear-gradient(135deg, #162033 0%, #1F1B32 52%, #142628 100%)", canvas: "rgba(18,21,29,0.84)", card: "rgba(28,33,45,0.84)", pop: "rgba(24,29,40,0.96)", border: "rgba(255,255,255,0.10)", text: "#EEF2F8", muted: "#93A0B8", accent: "#60A5FA", soft: "rgba(96,165,250,0.14)", solid: "#161E2E" }
  },
  {
    id: "mica",
    name: "云母",
    light: { shell: "#EEF0F4", canvas: "#FBFBFC", card: "#FFFFFF", pop: "rgba(251,251,252,0.96)", border: "rgba(15,23,42,0.08)", text: "#18202A", muted: "#647080", accent: "#3E546C", soft: "rgba(62,84,108,0.10)", solid: "#FBFBFC" },
    dark: { shell: "#14161B", canvas: "#1B1E25", card: "#22262F", pop: "rgba(28,31,39,0.96)", border: "rgba(255,255,255,0.09)", text: "#ECEFF4", muted: "#8F99A8", accent: "#7D9EC0", soft: "rgba(125,158,192,0.15)", solid: "#1B1E25" }
  },
  {
    id: "xutu",
    name: "戌土",
    light: { shell: "#EDE8DF", canvas: "#F7F4EE", card: "#FCFBF8", pop: "rgba(248,245,239,0.97)", border: "rgba(60,48,34,0.09)", text: "#28231D", muted: "#786E62", accent: "#B85A3A", soft: "rgba(184,90,58,0.10)", solid: "#F7F4EE" },
    dark: { shell: "#171512", canvas: "#1F1C18", card: "#27231E", pop: "rgba(33,29,25,0.97)", border: "rgba(245,235,220,0.09)", text: "#ECE5DA", muted: "#998F82", accent: "#D97757", soft: "rgba(217,119,87,0.15)", solid: "#1F1C18" }
  },
  {
    id: "pine-mist",
    name: "松雾",
    light: { shell: "#E8EEE9", canvas: "#F7FAF7", card: "#FFFFFF", pop: "rgba(247,250,247,0.97)", border: "rgba(28,48,38,0.09)", text: "#1E2822", muted: "#64756B", accent: "#3D6B58", soft: "rgba(61,107,88,0.10)", solid: "#F7FAF7" },
    dark: { shell: "#121714", canvas: "#181F1B", card: "#1F2823", pop: "rgba(25,33,29,0.97)", border: "rgba(220,240,228,0.09)", text: "#E5EDE8", muted: "#889A90", accent: "#6BA38B", soft: "rgba(107,163,139,0.15)", solid: "#181F1B" }
  },
  {
    id: "graphite",
    name: "石墨",
    light: { shell: "#ECECEE", canvas: "#FFFFFF", card: "#FAFAFB", pop: "rgba(255,255,255,0.97)", border: "rgba(24,24,27,0.08)", text: "#18181B", muted: "#71717A", accent: "#27272A", soft: "rgba(39,39,42,0.08)", solid: "#FFFFFF" },
    dark: { shell: "#0D0D0F", canvas: "#141417", card: "#1C1C20", pop: "rgba(22,22,26,0.97)", border: "rgba(255,255,255,0.08)", text: "#F4F4F5", muted: "#8E8E98", accent: "#D4D4D8", soft: "rgba(212,212,216,0.13)", solid: "#141417" }
  },
  {
    id: "sea-salt",
    name: "海盐",
    light: { shell: "#E7EFF2", canvas: "#F9FCFD", card: "#FFFFFF", pop: "rgba(249,252,253,0.97)", border: "rgba(20,45,55,0.08)", text: "#17242A", muted: "#60737B", accent: "#246A73", soft: "rgba(36,106,115,0.10)", solid: "#F9FCFD" },
    dark: { shell: "#10171A", canvas: "#161F24", card: "#1D282E", pop: "rgba(23,32,37,0.97)", border: "rgba(220,242,250,0.09)", text: "#E6F0F3", muted: "#869AA2", accent: "#56A8B3", soft: "rgba(86,168,179,0.15)", solid: "#161F24" }
  },
  {
    id: "linen",
    name: "亚麻",
    light: { shell: "#EAE4DA", canvas: "#FBF9F5", card: "#FFFFFF", pop: "rgba(251,249,245,0.97)", border: "rgba(65,50,35,0.09)", text: "#2B241E", muted: "#7D7063", accent: "#6E5036", soft: "rgba(110,80,54,0.10)", solid: "#FBF9F5" },
    dark: { shell: "#161310", canvas: "#1E1A16", card: "#26211C", pop: "rgba(32,27,23,0.97)", border: "rgba(245,232,215,0.09)", text: "#EDE6DD", muted: "#9A8E80", accent: "#C49E78", soft: "rgba(196,158,120,0.15)", solid: "#1E1A16" }
  },
  {
    id: "quartz",
    name: "石英",
    light: { shell: "#EEEAF3", canvas: "#FAF9FC", card: "#FFFFFF", pop: "rgba(250,249,252,0.97)", border: "rgba(40,30,65,0.08)", text: "#211D2B", muted: "#6F6880", accent: "#5B4B8A", soft: "rgba(91,75,138,0.10)", solid: "#FAF9FC" },
    dark: { shell: "#14121A", canvas: "#1B1823", card: "#231F2D", pop: "rgba(28,25,36,0.97)", border: "rgba(235,228,255,0.09)", text: "#EDEAF5", muted: "#938CA6", accent: "#9D8DF1", soft: "rgba(157,141,241,0.15)", solid: "#1B1823" }
  },
  {
    id: "celadon",
    name: "青瓷",
    light: { shell: "#E5EEEC", canvas: "#F7FAFA", card: "#FFFFFF", pop: "rgba(247,250,250,0.97)", border: "rgba(24,52,48,0.08)", text: "#1B2625", muted: "#617572", accent: "#3B7069", soft: "rgba(59,112,105,0.10)", solid: "#F7FAFA" },
    dark: { shell: "#111716", canvas: "#171F1E", card: "#1E2827", pop: "rgba(24,32,31,0.97)", border: "rgba(218,242,238,0.09)", text: "#E6EFEE", muted: "#869B98", accent: "#69A89F", soft: "rgba(105,168,159,0.15)", solid: "#171F1E" }
  },
  {
    id: "sandstone",
    name: "砂岩",
    light: { shell: "#ECEAE6", canvas: "#FAFAF8", card: "#FFFFFF", pop: "rgba(250,250,248,0.97)", border: "rgba(45,40,32,0.08)", text: "#22201C", muted: "#736F67", accent: "#A6632B", soft: "rgba(166,99,43,0.10)", solid: "#FAFAF8" },
    dark: { shell: "#161513", canvas: "#1E1D1A", card: "#262420", pop: "rgba(31,30,27,0.97)", border: "rgba(245,240,230,0.09)", text: "#ECEAE4", muted: "#969188", accent: "#D99152", soft: "rgba(217,145,82,0.15)", solid: "#1E1D1A" }
  },
  {
    id: "aurora",
    name: "极光",
    light: { shell: "linear-gradient(135deg, #F3E9E6 0%, #EAEBF5 52%, #E6F0EE 100%)", canvas: "rgba(255,255,255,0.88)", card: "rgba(255,255,255,0.95)", pop: "rgba(252,252,254,0.96)", border: "rgba(30,41,59,0.08)", text: "#1B202B", muted: "#626B7D", accent: "#3655B3", soft: "rgba(54,85,179,0.10)", solid: "#F1EEF3" },
    dark: { shell: "linear-gradient(135deg, #211820 0%, #171B2A 52%, #142224 100%)", canvas: "rgba(20,23,32,0.86)", card: "rgba(28,32,44,0.88)", pop: "rgba(26,30,41,0.96)", border: "rgba(255,255,255,0.10)", text: "#EEF1F8", muted: "#919BB0", accent: "#7AA2F7", soft: "rgba(122,162,247,0.15)", solid: "#191B26" }
  }
];

/** Resolve any stored uiTheme value (new id or legacy "1"/"2"/"3") to a curated theme */
export function resolveCuratedTheme(uiTheme: string | undefined): CuratedTheme {
  return (
    CURATED_THEMES.find((t) => t.id === uiTheme || (t.legacy && t.legacy === uiTheme)) ||
    CURATED_THEMES[0]
  );
}

/** Light / Dark presets derived from the curated themes (applied by the 外观 panel) */
export const THEME_PRESETS: ThemePreset[] = CURATED_THEMES.flatMap((t) =>
  (["light", "dark"] as const).map((mode) => {
    const p = mode === "light" ? t.light : t.dark;
    const isGradient = p.shell.startsWith("linear-gradient");
    return {
      id: `${t.id}-${mode}`,
      num: t.id,
      mode,
      name: t.name,
      tag: mode === "light" ? "浅色" : "深色",
      headerColor: p.accent,
      bgColor: p.solid,
      bgOpacity: isGradient ? (mode === "light" ? 90 : 88) : mode === "light" ? 97 : 95,
      shellGradient: isGradient ? p.shell : undefined
    } satisfies ThemePreset;
  })
);

export function getCuratedThemeTokens(
  uiTheme: string | undefined,
  bgIsLight: boolean
): CuratedThemeTokens {
  const theme = resolveCuratedTheme(uiTheme);
  const mode: "light" | "dark" = bgIsLight ? "light" : "dark";
  const p = mode === "light" ? theme.light : theme.dark;
  const isGradientShell = p.shell.startsWith("linear-gradient");
  return {
    id: theme.id,
    mode,
    isGradientShell,
    shellBg: p.shell,
    canvasBg: p.canvas,
    cardBg: p.card,
    popoverBg: p.pop,
    border: p.border,
    text: p.text,
    muted: p.muted,
    accent: p.accent,
    accentSoft: p.soft,
    canvasShadow:
      mode === "light"
        ? isGradientShell
          ? "0 16px 44px rgba(30, 41, 59, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.85)"
          : "0 12px 34px rgba(40, 34, 26, 0.07), 0 1px 2px rgba(40, 34, 26, 0.04)"
        : isGradientShell
          ? "0 20px 52px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.10)"
          : "0 16px 44px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06)"
  };
}

export const HEADER_SWATCHES = [
  "#63c76a",
  "#363b38",
  "#b84336",
  "#4e8a6b",
  "#5a96d8",
  "#cfa046",
  "#c87d8a",
  "#4aa89c"
];

export const BG_SWATCHES = [
  "#1d1f21",
  "#171b22",
  "#141824",
  "#1f1c18",
  "#f4efe4",
  "#f7f6f1",
  "#eef3ee",
  "#faf4f5"
];

export const TEXT_SWATCHES = [
  "#1e2022",
  "#3a3f42",
  "#8f3128",
  "#264653",
  "#2d5a45",
  "#eceef0",
  "#f4efe4",
  "#e6c27a"
];

export function buildEffectiveFontFamily(font: FontProfile, latinTimesNewRoman: boolean): string {
  if (!latinTimesNewRoman || font.id === "std-mono") {
    return font.cjkStack;
  }
  return `"Times New Roman", Times, ${font.cjkStack}`;
}

/** Header place-name & clock: Chinese follows the chosen font, Latin & digits always Times New Roman */
export function buildClockFontFamily(font: FontProfile): string {
  return `"Times New Roman", Times, ${font.cjkStack}`;
}
