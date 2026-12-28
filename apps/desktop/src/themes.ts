import type { FontProfile, FrostedGlassLevel, ThemeCategory, ThemePreset } from "./types";

/**
 * 3 款精选内置排版字体（楷体 / 仿宋 / 行楷）。
 * 开启 latinTimesNewRoman 后，英文与数字默认全部以 Times New Roman（新罗马字体）渲染。
 */
export const BUILTIN_FONTS: FontProfile[] = [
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
    id: "cal-wang",
    label: "行楷",
    sample: "",
    category: "calligraphy",
    cjkStack: '"STXingkai", "FZXingKai-S04S", "FlowZhiMangXing", "KaiTi", serif'
  }
];

export interface ThemeCategorySpec {
  id: ThemeCategory;
  name: string;
}

export const THEME_CATEGORIES: ThemeCategorySpec[] = [
  { id: "liuguang", name: "流光" },
  { id: "zhencai", name: "臻彩" },
  { id: "suya", name: "素雅" }
];

export interface FrostedGlassSpec {
  id: FrostedGlassLevel;
  label: string;
  blurPx: number;
  saturatePct: number;
  grainOpacity: number;
  rimLightAlpha: number;
  rimDarkAlpha: number;
}

export const FROSTED_GLASS_LEVELS: FrostedGlassSpec[] = [
  { id: "off", label: "关闭", blurPx: 0, saturatePct: 100, grainOpacity: 0, rimLightAlpha: 0.22, rimDarkAlpha: 0.05 },
  { id: "soft", label: "轻透", blurPx: 10, saturatePct: 140, grainOpacity: 0.022, rimLightAlpha: 0.65, rimDarkAlpha: 0.12 },
  { id: "medium", label: "标准", blurPx: 22, saturatePct: 180, grainOpacity: 0.038, rimLightAlpha: 0.88, rimDarkAlpha: 0.18 },
  { id: "heavy", label: "浓雾", blurPx: 36, saturatePct: 215, grainOpacity: 0.055, rimLightAlpha: 0.96, rimDarkAlpha: 0.25 }
];

export function isGradientBackground(bg: string | undefined): boolean {
  return Boolean(bg && /(?:linear|radial|conic)-gradient/i.test(bg));
}

export interface CuratedThemeTokens {
  /** Curated theme id, e.g. "sonoma-sky" or "warm-paper" */
  id: string;
  category: ThemeCategory;
  mode: "light" | "dark";
  /** True when shellBg is a CSS gradient (must be applied via background / backgroundImage) */
  isGradientShell: boolean;
  shellBg: string;
  /** Global opacity multiplier (0.45..1.0) applied to the shell background layer */
  shellOpacity: number;
  canvasBg: string;
  cardBg: string;
  popoverBg: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  canvasShadow: string;
  /** CSS backdrop-filter value for outer shell & floating popovers */
  backdropBlurCss: string;
  /** CSS backdrop-filter value for floating inner main canvas */
  canvasBlurCss: string;
  /** Opacity (0..0.055) for optical sandblasted frosted glass micro-grain overlay */
  frostGrainOpacity: number;
  /** 3D specular beveled glass rim inset box-shadow */
  glassRimShadow: string;
  /** Subtle ambient light bloom rendered inside solid shells when frosted glass is active */
  ambientGlowCss: string;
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
  category: ThemeCategory;
  /** Legacy numeric alias kept for backward compatibility with older settings.json */
  legacy?: "1" | "2" | "3";
  light: Palette;
  dark: Palette;
}

export const CURATED_THEMES: CuratedTheme[] = [
  // ==================== 第一类：流光（Apple / Arc 多色弥散光外壳 + 磨砂画布） ====================
  {
    id: "sonoma-sky",
    name: "晴空",
    category: "liuguang",
    light: {
      shell: "radial-gradient(at 12% 15%, #96E4FF 0px, transparent 55%), radial-gradient(at 88% 12%, #B5CEFF 0px, transparent 52%), radial-gradient(at 75% 88%, #B2F5E4 0px, transparent 55%), linear-gradient(135deg, #C7E7FF 0%, #D9E2FF 50%, #C6F5EA 100%)",
      canvas: "rgba(255,255,255,0.87)",
      card: "rgba(255,255,255,0.95)",
      pop: "rgba(247,251,255,0.96)",
      border: "rgba(0,98,204,0.14)",
      text: "#0D1F38",
      muted: "#4E6687",
      accent: "#0071E3",
      soft: "rgba(0,113,227,0.12)",
      solid: "#E6F3FF"
    },
    dark: {
      shell: "radial-gradient(at 15% 18%, rgba(0,163,255,0.40) 0px, transparent 55%), radial-gradient(at 85% 82%, rgba(0,212,170,0.28) 0px, transparent 55%), linear-gradient(135deg, #071930 0%, #0C213D 52%, #08262C 100%)",
      canvas: "rgba(13,24,42,0.84)",
      card: "rgba(20,34,58,0.86)",
      pop: "rgba(16,28,48,0.96)",
      border: "rgba(120,195,255,0.16)",
      text: "#EAF4FF",
      muted: "#88A8CC",
      accent: "#389BFF",
      soft: "rgba(56,155,255,0.18)",
      solid: "#0C1B30"
    }
  },
  {
    id: "sequoia-sunset",
    name: "落日",
    category: "liuguang",
    light: {
      shell: "radial-gradient(at 10% 15%, #FFB099 0px, transparent 55%), radial-gradient(at 88% 18%, #FFD68F 0px, transparent 52%), radial-gradient(at 78% 88%, #FFBDD6 0px, transparent 55%), linear-gradient(135deg, #FFCFC0 0%, #FFE2B8 52%, #FFD2E2 100%)",
      canvas: "rgba(255,253,251,0.88)",
      card: "rgba(255,255,255,0.95)",
      pop: "rgba(255,250,247,0.96)",
      border: "rgba(217,72,38,0.14)",
      text: "#2E1610",
      muted: "#87584A",
      accent: "#EB471F",
      soft: "rgba(235,71,31,0.12)",
      solid: "#FFF0E8"
    },
    dark: {
      shell: "radial-gradient(at 14% 18%, rgba(255,94,58,0.40) 0px, transparent 55%), radial-gradient(at 86% 80%, rgba(255,170,51,0.26) 0px, transparent 55%), linear-gradient(135deg, #2A1013 0%, #2B180E 52%, #26101F 100%)",
      canvas: "rgba(30,17,18,0.85)",
      card: "rgba(42,24,24,0.86)",
      pop: "rgba(34,19,20,0.96)",
      border: "rgba(255,160,122,0.16)",
      text: "#FFEEE8",
      muted: "#C09488",
      accent: "#FF7849",
      soft: "rgba(255,120,73,0.18)",
      solid: "#221314"
    }
  },
  {
    id: "music-berry",
    name: "莓果",
    category: "liuguang",
    light: {
      shell: "radial-gradient(at 15% 15%, #FFA8CE 0px, transparent 54%), radial-gradient(at 88% 20%, #D1B3FF 0px, transparent 54%), radial-gradient(at 70% 88%, #FFCCC0 0px, transparent 55%), linear-gradient(135deg, #FFC4DD 0%, #E0CAFF 52%, #FFD8CF 100%)",
      canvas: "rgba(255,252,254,0.88)",
      card: "rgba(255,255,255,0.95)",
      pop: "rgba(255,249,253,0.96)",
      border: "rgba(216,27,96,0.14)",
      text: "#2B1222",
      muted: "#825570",
      accent: "#D81B60",
      soft: "rgba(216,27,96,0.11)",
      solid: "#FDEBF3"
    },
    dark: {
      shell: "radial-gradient(at 15% 20%, rgba(255,45,133,0.38) 0px, transparent 55%), radial-gradient(at 85% 80%, rgba(168,85,247,0.30) 0px, transparent 55%), linear-gradient(135deg, #290E1E 0%, #1E102E 52%, #29121B 100%)",
      canvas: "rgba(28,15,27,0.85)",
      card: "rgba(40,22,39,0.86)",
      pop: "rgba(33,18,32,0.96)",
      border: "rgba(255,140,195,0.16)",
      text: "#FCECF5",
      muted: "#BE8EA8",
      accent: "#FF5C9E",
      soft: "rgba(255,92,158,0.18)",
      solid: "#20101F"
    }
  },
  {
    id: "lush-mint",
    name: "春涧",
    category: "liuguang",
    light: {
      shell: "radial-gradient(at 12% 18%, #BFF79C 0px, transparent 55%), radial-gradient(at 85% 15%, #94F2D5 0px, transparent 54%), radial-gradient(at 80% 88%, #ADE8FF 0px, transparent 55%), linear-gradient(135deg, #D5F9BF 0%, #B9F5E0 52%, #C4EEFC 100%)",
      canvas: "rgba(252,255,253,0.88)",
      card: "rgba(255,255,255,0.95)",
      pop: "rgba(248,255,251,0.96)",
      border: "rgba(5,150,105,0.15)",
      text: "#0D291E",
      muted: "#497563",
      accent: "#059669",
      soft: "rgba(5,150,105,0.12)",
      solid: "#E6FAF0"
    },
    dark: {
      shell: "radial-gradient(at 16% 18%, rgba(16,217,136,0.36) 0px, transparent 55%), radial-gradient(at 84% 82%, rgba(56,189,248,0.26) 0px, transparent 55%), linear-gradient(135deg, #072219 0%, #092626 52%, #102414 100%)",
      canvas: "rgba(12,28,23,0.85)",
      card: "rgba(18,40,33,0.86)",
      pop: "rgba(15,33,27,0.96)",
      border: "rgba(94,234,178,0.16)",
      text: "#E6FAF1",
      muted: "#86B8A2",
      accent: "#2EE59D",
      soft: "rgba(46,229,157,0.18)",
      solid: "#0D201A"
    }
  },
  {
    id: "prism-nebula",
    name: "星云",
    category: "liuguang",
    light: {
      shell: "radial-gradient(at 14% 14%, #C9B3FF 0px, transparent 54%), radial-gradient(at 88% 18%, #ADD0FF 0px, transparent 54%), radial-gradient(at 76% 88%, #F4BDF0 0px, transparent 55%), linear-gradient(135deg, #D9CAFF 0%, #C8DDFF 52%, #F5D0F4 100%)",
      canvas: "rgba(253,252,255,0.88)",
      card: "rgba(255,255,255,0.95)",
      pop: "rgba(250,249,255,0.96)",
      border: "rgba(110,58,255,0.15)",
      text: "#1A1230",
      muted: "#625687",
      accent: "#6E3AFF",
      soft: "rgba(110,58,255,0.12)",
      solid: "#EFEAFF"
    },
    dark: {
      shell: "radial-gradient(at 15% 18%, rgba(139,92,246,0.40) 0px, transparent 55%), radial-gradient(at 85% 82%, rgba(59,130,246,0.30) 0px, transparent 55%), linear-gradient(135deg, #160D2E 0%, #101A36 52%, #240F2B 100%)",
      canvas: "rgba(19,16,36,0.85)",
      card: "rgba(28,24,52,0.86)",
      pop: "rgba(23,19,43,0.96)",
      border: "rgba(175,148,255,0.17)",
      text: "#F0ECFF",
      muted: "#9F94C7",
      accent: "#A37BFF",
      soft: "rgba(163,123,255,0.18)",
      solid: "#161329"
    }
  },

  // ==================== 第二类：臻彩（iMac 阳极双色机身 + 先锋高彩撞色） ====================
  {
    id: "klein-cobalt",
    name: "克莱因",
    category: "zhencai",
    light: { shell: "#D2E1FF", canvas: "#F8FAFF", card: "#FFFFFF", pop: "rgba(246,250,255,0.97)", border: "rgba(0,71,235,0.15)", text: "#0A1936", muted: "#4D648D", accent: "#0047EB", soft: "rgba(0,71,235,0.11)", solid: "#F8FAFF" },
    dark: { shell: "#081126", canvas: "#0E1936", card: "#14234A", pop: "rgba(14,25,54,0.97)", border: "rgba(92,149,255,0.18)", text: "#ECF2FF", muted: "#849CC9", accent: "#4D88FF", soft: "rgba(77,136,255,0.18)", solid: "#0E1936" }
  },
  {
    id: "hermes-orange",
    name: "丹橘",
    category: "zhencai",
    light: { shell: "#FFDFC2", canvas: "#FFFBF7", card: "#FFFFFF", pop: "rgba(255,250,245,0.97)", border: "rgba(230,81,0,0.15)", text: "#2B1608", muted: "#8A6048", accent: "#E65100", soft: "rgba(230,81,0,0.11)", solid: "#FFFBF7" },
    dark: { shell: "#1C1008", canvas: "#25160C", card: "#311E11", pop: "rgba(37,22,12,0.97)", border: "rgba(255,145,77,0.17)", text: "#FFF0E5", muted: "#B88E72", accent: "#FF7A2F", soft: "rgba(255,122,47,0.18)", solid: "#25160C" }
  },
  {
    id: "marrs-teal",
    name: "马尔斯",
    category: "zhencai",
    light: { shell: "#C2EDF0", canvas: "#F6FCFC", card: "#FFFFFF", pop: "rgba(244,252,252,0.97)", border: "rgba(0,128,140,0.15)", text: "#09262A", muted: "#48757B", accent: "#00808C", soft: "rgba(0,128,140,0.12)", solid: "#F6FCFC" },
    dark: { shell: "#061B1F", canvas: "#0C252A", card: "#123238", pop: "rgba(12,37,42,0.97)", border: "rgba(45,212,224,0.17)", text: "#E6FAFC", muted: "#7EB2B8", accent: "#22C7D6", soft: "rgba(34,199,214,0.18)", solid: "#0C252A" }
  },
  {
    id: "crimson-velvet",
    name: "绯红",
    category: "zhencai",
    light: { shell: "#FFD2DB", canvas: "#FFF8F9", card: "#FFFFFF", pop: "rgba(255,247,249,0.97)", border: "rgba(217,30,65,0.15)", text: "#2D0E16", muted: "#8C5663", accent: "#D91E41", soft: "rgba(217,30,65,0.11)", solid: "#FFF8F9" },
    dark: { shell: "#210A10", canvas: "#2B0F17", card: "#381520", pop: "rgba(43,15,23,0.97)", border: "rgba(255,102,133,0.17)", text: "#FFECF0", muted: "#BA8491", accent: "#FF4D6D", soft: "rgba(255,77,109,0.18)", solid: "#2B0F17" }
  },
  {
    id: "solar-citrine",
    name: "暖阳",
    category: "zhencai",
    light: { shell: "#FFECAA", canvas: "#FFFDF6", card: "#FFFFFF", pop: "rgba(255,252,242,0.97)", border: "rgba(217,119,6,0.16)", text: "#2B1D06", muted: "#876D3E", accent: "#D97706", soft: "rgba(217,119,6,0.12)", solid: "#FFFDF6" },
    dark: { shell: "#1D1606", canvas: "#261D09", card: "#33270D", pop: "rgba(38,29,9,0.97)", border: "rgba(251,191,36,0.17)", text: "#FFF9E6", muted: "#B8A370", accent: "#FBBF24", soft: "rgba(251,191,36,0.18)", solid: "#261D09" }
  },

  // ==================== 第三类：素雅（原有 13 款经典低饱和素纸与矿物色） ====================
  {
    id: "warm-paper",
    name: "暖纸",
    category: "suya",
    legacy: "1",
    light: { shell: "#F2EFE9", canvas: "#FAF8F3", card: "#FFFFFF", pop: "rgba(250,248,243,0.97)", border: "rgba(58,50,38,0.10)", text: "#26231E", muted: "#7C7468", accent: "#9E3B33", soft: "rgba(158,59,51,0.09)", solid: "#FAF8F3" },
    dark: { shell: "#151412", canvas: "#1B1A17", card: "#22201C", pop: "rgba(29,27,24,0.97)", border: "rgba(235,226,210,0.09)", text: "#EAE4D9", muted: "#938B7E", accent: "#C95B4E", soft: "rgba(201,91,78,0.14)", solid: "#1B1A17" }
  },
  {
    id: "pure-white",
    name: "纯白",
    category: "suya",
    legacy: "2",
    light: { shell: "#F3F4F6", canvas: "#FFFFFF", card: "#FFFFFF", pop: "rgba(255,255,255,0.97)", border: "rgba(15,23,42,0.08)", text: "#111827", muted: "#6B7280", accent: "#3B5BDB", soft: "rgba(59,91,219,0.08)", solid: "#FFFFFF" },
    dark: { shell: "#0B0D12", canvas: "#12151C", card: "#171B24", pop: "rgba(20,24,33,0.97)", border: "rgba(255,255,255,0.08)", text: "#F3F4F6", muted: "#8B93A7", accent: "#6C8BFF", soft: "rgba(108,139,255,0.13)", solid: "#12151C" }
  },
  {
    id: "mist-blue",
    name: "雾蓝",
    category: "suya",
    legacy: "3",
    light: { shell: "linear-gradient(135deg, #DCE7F5 0%, #E7E3F3 52%, #E2EFEA 100%)", canvas: "rgba(255,255,255,0.88)", card: "rgba(255,255,255,0.94)", pop: "rgba(250,252,255,0.96)", border: "rgba(30,41,59,0.09)", text: "#18202C", muted: "#5F6C80", accent: "#2563EB", soft: "rgba(37,99,235,0.10)", solid: "#EEF3FA" },
    dark: { shell: "linear-gradient(135deg, #162033 0%, #1F1B32 52%, #142628 100%)", canvas: "rgba(18,21,29,0.84)", card: "rgba(28,33,45,0.84)", pop: "rgba(24,29,40,0.96)", border: "rgba(255,255,255,0.10)", text: "#EEF2F8", muted: "#93A0B8", accent: "#60A5FA", soft: "rgba(96,165,250,0.14)", solid: "#161E2E" }
  },
  {
    id: "mica",
    name: "云母",
    category: "suya",
    light: { shell: "#EEF0F4", canvas: "#FBFBFC", card: "#FFFFFF", pop: "rgba(251,251,252,0.96)", border: "rgba(15,23,42,0.08)", text: "#18202A", muted: "#647080", accent: "#3E546C", soft: "rgba(62,84,108,0.10)", solid: "#FBFBFC" },
    dark: { shell: "#14161B", canvas: "#1B1E25", card: "#22262F", pop: "rgba(28,31,39,0.96)", border: "rgba(255,255,255,0.09)", text: "#ECEFF4", muted: "#8F99A8", accent: "#7D9EC0", soft: "rgba(125,158,192,0.15)", solid: "#1B1E25" }
  },
  {
    id: "xutu",
    name: "戌土",
    category: "suya",
    light: { shell: "#EDE8DF", canvas: "#F7F4EE", card: "#FCFBF8", pop: "rgba(248,245,239,0.97)", border: "rgba(60,48,34,0.09)", text: "#28231D", muted: "#786E62", accent: "#B85A3A", soft: "rgba(184,90,58,0.10)", solid: "#F7F4EE" },
    dark: { shell: "#171512", canvas: "#1F1C18", card: "#27231E", pop: "rgba(33,29,25,0.97)", border: "rgba(245,235,220,0.09)", text: "#ECE5DA", muted: "#998F82", accent: "#D97757", soft: "rgba(217,119,87,0.15)", solid: "#1F1C18" }
  },
  {
    id: "pine-mist",
    name: "松雾",
    category: "suya",
    light: { shell: "#E8EEE9", canvas: "#F7FAF7", card: "#FFFFFF", pop: "rgba(247,250,247,0.97)", border: "rgba(28,48,38,0.09)", text: "#1E2822", muted: "#64756B", accent: "#3D6B58", soft: "rgba(61,107,88,0.10)", solid: "#F7FAF7" },
    dark: { shell: "#121714", canvas: "#181F1B", card: "#1F2823", pop: "rgba(25,33,29,0.97)", border: "rgba(220,240,228,0.09)", text: "#E5EDE8", muted: "#889A90", accent: "#6BA38B", soft: "rgba(107,163,139,0.15)", solid: "#181F1B" }
  },
  {
    id: "graphite",
    name: "石墨",
    category: "suya",
    light: { shell: "#ECECEE", canvas: "#FFFFFF", card: "#FAFAFB", pop: "rgba(255,255,255,0.97)", border: "rgba(24,24,27,0.08)", text: "#18181B", muted: "#71717A", accent: "#27272A", soft: "rgba(39,39,42,0.08)", solid: "#FFFFFF" },
    dark: { shell: "#0D0D0F", canvas: "#141417", card: "#1C1C20", pop: "rgba(22,22,26,0.97)", border: "rgba(255,255,255,0.08)", text: "#F4F4F5", muted: "#8E8E98", accent: "#D4D4D8", soft: "rgba(212,212,216,0.13)", solid: "#141417" }
  },
  {
    id: "sea-salt",
    name: "海盐",
    category: "suya",
    light: { shell: "#E7EFF2", canvas: "#F9FCFD", card: "#FFFFFF", pop: "rgba(249,252,253,0.97)", border: "rgba(20,45,55,0.08)", text: "#17242A", muted: "#60737B", accent: "#246A73", soft: "rgba(36,106,115,0.10)", solid: "#F9FCFD" },
    dark: { shell: "#10171A", canvas: "#161F24", card: "#1D282E", pop: "rgba(23,32,37,0.97)", border: "rgba(220,242,250,0.09)", text: "#E6F0F3", muted: "#869AA2", accent: "#56A8B3", soft: "rgba(86,168,179,0.15)", solid: "#161F24" }
  },
  {
    id: "linen",
    name: "亚麻",
    category: "suya",
    light: { shell: "#EAE4DA", canvas: "#FBF9F5", card: "#FFFFFF", pop: "rgba(251,249,245,0.97)", border: "rgba(65,50,35,0.09)", text: "#2B241E", muted: "#7D7063", accent: "#6E5036", soft: "rgba(110,80,54,0.10)", solid: "#FBF9F5" },
    dark: { shell: "#161310", canvas: "#1E1A16", card: "#26211C", pop: "rgba(32,27,23,0.97)", border: "rgba(245,232,215,0.09)", text: "#EDE6DD", muted: "#9A8E80", accent: "#C49E78", soft: "rgba(196,158,120,0.15)", solid: "#1E1A16" }
  },
  {
    id: "quartz",
    name: "石英",
    category: "suya",
    light: { shell: "#EEEAF3", canvas: "#FAF9FC", card: "#FFFFFF", pop: "rgba(250,249,252,0.97)", border: "rgba(40,30,65,0.08)", text: "#211D2B", muted: "#6F6880", accent: "#5B4B8A", soft: "rgba(91,75,138,0.10)", solid: "#FAF9FC" },
    dark: { shell: "#14121A", canvas: "#1B1823", card: "#231F2D", pop: "rgba(28,25,36,0.97)", border: "rgba(235,228,255,0.09)", text: "#EDEAF5", muted: "#938CA6", accent: "#9D8DF1", soft: "rgba(157,141,241,0.15)", solid: "#1B1823" }
  },
  {
    id: "celadon",
    name: "青瓷",
    category: "suya",
    light: { shell: "#E5EEEC", canvas: "#F7FAFA", card: "#FFFFFF", pop: "rgba(247,250,250,0.97)", border: "rgba(24,52,48,0.08)", text: "#1B2625", muted: "#617572", accent: "#3B7069", soft: "rgba(59,112,105,0.10)", solid: "#F7FAFA" },
    dark: { shell: "#111716", canvas: "#171F1E", card: "#1E2827", pop: "rgba(24,32,31,0.97)", border: "rgba(218,242,238,0.09)", text: "#E6EFEE", muted: "#869B98", accent: "#69A89F", soft: "rgba(105,168,159,0.15)", solid: "#171F1E" }
  },
  {
    id: "sandstone",
    name: "砂岩",
    category: "suya",
    light: { shell: "#ECEAE6", canvas: "#FAFAF8", card: "#FFFFFF", pop: "rgba(250,250,248,0.97)", border: "rgba(45,40,32,0.08)", text: "#22201C", muted: "#736F67", accent: "#A6632B", soft: "rgba(166,99,43,0.10)", solid: "#FAFAF8" },
    dark: { shell: "#161513", canvas: "#1E1D1A", card: "#262420", pop: "rgba(31,30,27,0.97)", border: "rgba(245,240,230,0.09)", text: "#ECEAE4", muted: "#969188", accent: "#D99152", soft: "rgba(217,145,82,0.15)", solid: "#1E1D1A" }
  },
  {
    id: "aurora",
    name: "极光",
    category: "suya",
    light: { shell: "linear-gradient(135deg, #F3E9E6 0%, #EAEBF5 52%, #E6F0EE 100%)", canvas: "rgba(255,255,255,0.88)", card: "rgba(255,255,255,0.95)", pop: "rgba(252,252,254,0.96)", border: "rgba(30,41,59,0.08)", text: "#1B202B", muted: "#626B7D", accent: "#3655B3", soft: "rgba(54,85,179,0.10)", solid: "#F1EEF3" },
    dark: { shell: "linear-gradient(135deg, #211820 0%, #171B2A 52%, #142224 100%)", canvas: "rgba(20,23,32,0.86)", card: "rgba(28,32,44,0.88)", pop: "rgba(26,30,41,0.96)", border: "rgba(255,255,255,0.10)", text: "#EEF1F8", muted: "#919BB0", accent: "#7AA2F7", soft: "rgba(122,162,247,0.15)", solid: "#191B26" }
  }
];

const DEFAULT_FALLBACK_THEME: CuratedTheme =
  CURATED_THEMES.find((t) => t.id === "warm-paper") || CURATED_THEMES[0];

/** Resolve any stored uiTheme value (new id or legacy "1"/"2"/"3") to a curated theme */
export function resolveCuratedTheme(uiTheme: string | undefined): CuratedTheme {
  return (
    CURATED_THEMES.find((t) => t.id === uiTheme || (t.legacy && t.legacy === uiTheme)) ||
    DEFAULT_FALLBACK_THEME
  );
}

/** Map legacy discrete levels ("off"/"soft"/"medium"/"heavy") or a number to a 0–100 percentage */
export function normalizeFrostedGlassPercent(level?: FrostedGlassLevel | number | null): number {
  if (typeof level === "number" && Number.isFinite(level)) {
    return Math.max(0, Math.min(100, Math.round(level)));
  }
  switch (level) {
    case "off":
      return 0;
    case "soft":
      return 30;
    case "heavy":
      return 100;
    case "medium":
    default:
      return 60;
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Stepless frosted glass spec, smoothly interpolated over 0–100% */
export function resolveFrostedGlassSpec(level: FrostedGlassLevel | number | undefined): FrostedGlassSpec {
  const pct = normalizeFrostedGlassPercent(level);
  const t = pct / 100;
  if (pct <= 0) {
    return { ...FROSTED_GLASS_LEVELS[0] };
  }
  // ease-out curve so the low end already feels "glassy"
  const e = Math.pow(t, 0.85);
  return {
    id: pct < 20 ? "off" : pct < 45 ? "soft" : pct < 80 ? "medium" : "heavy",
    label: `${pct}%`,
    blurPx: Math.round(lerp(2, 40, e)),
    saturatePct: Math.round(lerp(108, 225, e)),
    grainOpacity: Number(lerp(0.006, 0.062, e).toFixed(4)),
    rimLightAlpha: Number(lerp(0.3, 0.98, Math.min(1, e * 1.15)).toFixed(3)),
    rimDarkAlpha: Number(lerp(0.07, 0.27, e).toFixed(3))
  };
}

function parseColorRgba(raw: string): { r: number; g: number; b: number; a: number } | null {
  const s = (raw || "").trim();
  const hex6 = s.match(/^#([0-9a-fA-F]{6})$/);
  if (hex6) {
    const n = parseInt(hex6[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const hex3 = s.match(/^#([0-9a-fA-F]{3})$/);
  if (hex3) {
    const h = hex3[1];
    return {
      r: parseInt(h[0] + h[0], 16),
      g: parseInt(h[1] + h[1], 16),
      b: parseInt(h[2] + h[2], 16),
      a: 1
    };
  }
  const rgba = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/i);
  if (rgba) {
    return {
      r: Number(rgba[1]),
      g: Number(rgba[2]),
      b: Number(rgba[3]),
      a: rgba[4] !== undefined ? Number(rgba[4]) : 1
    };
  }
  return null;
}

function scaleSurfaceColor(
  raw: string,
  bgOpacityPct: number,
  frostPct: number,
  role: "canvas" | "card" | "popover"
): string {
  const parsed = parseColorRgba(raw);
  if (!parsed) return raw;
  const pct = Number.isFinite(bgOpacityPct) ? bgOpacityPct : 97;
  const ratio = Math.max(0.45, Math.min(1, pct / 100));
  const frostActive = frostPct > 0;

  if (!frostActive && ratio >= 0.995) {
    return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, 1)`;
  }

  let baseA = parsed.a;
  if (frostActive) {
    const t = Math.max(0, Math.min(1, frostPct / 100));
    const [lo, hi] =
      role === "canvas" ? [0.97, 0.86] : role === "card" ? [0.985, 0.915] : [0.985, 0.935];
    const frostCap = lerp(lo, hi, t);
    baseA = Math.min(baseA, frostCap);
  }

  const exp = role === "canvas" ? 1.15 : role === "card" ? 1.08 : 1.02;
  const minA = role === "canvas" ? 0.28 : role === "card" ? 0.34 : 0.42;
  const finalA = Math.max(minA, Math.min(1, baseA * Math.pow(ratio, exp)));
  return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${finalA.toFixed(3)})`;
}

/** Light / Dark presets derived from the curated themes (applied by the 外观 panel) */
export const THEME_PRESETS: ThemePreset[] = CURATED_THEMES.flatMap((t) =>
  (["light", "dark"] as const).map((mode) => {
    const p = mode === "light" ? t.light : t.dark;
    const isGradient = isGradientBackground(p.shell);
    return {
      id: `${t.id}-${mode}`,
      num: t.id,
      category: t.category,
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
  bgIsLight: boolean,
  bgOpacityPct = 97,
  frostedGlass: FrostedGlassLevel | number = 60
): CuratedThemeTokens {
  const theme = resolveCuratedTheme(uiTheme);
  const mode: "light" | "dark" = bgIsLight ? "light" : "dark";
  const p = mode === "light" ? theme.light : theme.dark;
  const isGradientShell = isGradientBackground(p.shell);
  const frostPct = normalizeFrostedGlassPercent(frostedGlass);
  const frostSpec = resolveFrostedGlassSpec(frostPct);
  const pct = Number.isFinite(bgOpacityPct) ? bgOpacityPct : 97;
  const shellOpacity = Math.max(0.45, Math.min(1, pct / 100));
  const rimAlpha = mode === "light" ? frostSpec.rimLightAlpha : frostSpec.rimDarkAlpha;

  const backdropBlurCss =
    frostSpec.blurPx > 0
      ? `blur(${frostSpec.blurPx}px) saturate(${frostSpec.saturatePct}%)`
      : "none";
  const canvasBlurCss =
    frostSpec.blurPx > 0
      ? `blur(${Math.max(2, Math.round(frostSpec.blurPx * 0.85))}px) saturate(${frostSpec.saturatePct}%)`
      : "none";
  const glassRimShadow = `inset 0 1.5px 0 rgba(255, 255, 255, ${rimAlpha}), inset 1px 0 0 rgba(255, 255, 255, ${(rimAlpha * 0.5).toFixed(2)})`;

  const accentParsed = parseColorRgba(p.accent);
  const glowT = frostPct / 100;
  const glowAlpha =
    frostSpec.blurPx === 0
      ? 0
      : Number((mode === "light" ? lerp(0.05, 0.22, glowT) : lerp(0.07, 0.24, glowT)).toFixed(3));
  const ambientGlowCss =
    !isGradientShell && accentParsed && glowAlpha > 0
      ? `radial-gradient(at 14% 12%, rgba(${accentParsed.r}, ${accentParsed.g}, ${accentParsed.b}, ${glowAlpha}) 0px, transparent 56%), radial-gradient(at 88% 86%, rgba(${accentParsed.r}, ${accentParsed.g}, ${accentParsed.b}, ${(glowAlpha * 0.72).toFixed(3)}) 0px, transparent 58%)`
      : "none";

  return {
    id: theme.id,
    category: theme.category,
    mode,
    isGradientShell,
    shellBg: p.shell,
    shellOpacity,
    canvasBg: scaleSurfaceColor(p.canvas, pct, frostPct, "canvas"),
    cardBg: scaleSurfaceColor(p.card, pct, frostPct, "card"),
    popoverBg: scaleSurfaceColor(p.pop, pct, frostPct, "popover"),
    border: p.border,
    text: p.text,
    muted: p.muted,
    accent: p.accent,
    accentSoft: p.soft,
    backdropBlurCss,
    canvasBlurCss,
    frostGrainOpacity: frostSpec.grainOpacity,
    glassRimShadow,
    ambientGlowCss,
    canvasShadow:
      mode === "light"
        ? isGradientShell || frostSpec.blurPx > 0
          ? `0 16px 40px rgba(15, 23, 42, 0.10), inset 0 1px 0 rgba(255, 255, 255, ${rimAlpha})`
          : "0 12px 34px rgba(40, 34, 26, 0.07), 0 1px 2px rgba(40, 34, 26, 0.04)"
        : isGradientShell || frostSpec.blurPx > 0
          ? `0 20px 48px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, ${rimAlpha})`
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

export const LATIN_FONT_OPTIONS = [
  { id: "times", label: "Times New Roman", stack: '"Times New Roman", Times' },
  { id: "matching", label: "随中文字体", stack: "" },
  { id: "arial", label: "Arial", stack: "Arial" },
  { id: "cambria", label: "Cambria", stack: "Cambria" },
  { id: "georgia", label: "Georgia", stack: "Georgia" },
  { id: "segoe", label: "Segoe UI", stack: '"Segoe UI Variable", "Segoe UI"' },
] as const;
export type LatinFontId = typeof LATIN_FONT_OPTIONS[number]["id"];
export function resolveLatinFontId(legacyTimes: boolean, id?: string): LatinFontId {
  return LATIN_FONT_OPTIONS.find((f) => f.id === id)?.id || (legacyTimes ? "times" : "matching");
}
export function buildEffectiveFontFamily(font: FontProfile, latinTimesNewRoman: boolean, latinFontId?: string): string {
  const opt = LATIN_FONT_OPTIONS.find((f) => f.id === resolveLatinFontId(latinTimesNewRoman, latinFontId))!;
  return opt.stack ? opt.stack + ", " + font.cjkStack : font.cjkStack;
}
/** Chrome, controls, dates and authored content use the same selected stack. */
export function buildUnifiedUiFontFamily(font: FontProfile, latinTimesNewRoman: boolean, latinFontId?: string): string {
  return buildEffectiveFontFamily(font, latinTimesNewRoman, latinFontId);
}
export function buildClockFontFamily(font: FontProfile, latinTimesNewRoman = true, latinFontId?: string): string {
  return buildEffectiveFontFamily(font, latinTimesNewRoman, latinFontId);
}

export const DEFAULT_UI_FONT_SCALE = 100;
export const DEFAULT_UI_FONT_SCALE_WIDE = 110;
export const MIN_UI_FONT_SCALE = 85;
export const MAX_UI_FONT_SCALE = 130;

export const DEFAULT_NOTE_FONT_SIZE = 15;
export const DEFAULT_NOTE_FONT_SIZE_WIDE = 18;
export const MIN_NOTE_FONT_SIZE = 12;
export const MAX_NOTE_FONT_SIZE = 24;

export const COMPACT_WINDOW_WIDTH = 600;
export const WIDE_WINDOW_WIDTH = 1280;

/** Normalized 0..1 interpolation factor between compact sticky window (<=600px) and wide/fullscreen (>=1280px) */
export function computeWindowWidthProgress(windowWidth: number): number {
  const w = Number.isFinite(windowWidth) && windowWidth > 0 ? windowWidth : 860;
  if (w <= COMPACT_WINDOW_WIDTH) return 0;
  if (w >= WIDE_WINDOW_WIDTH) return 1;
  return (w - COMPACT_WINDOW_WIDTH) / (WIDE_WINDOW_WIDTH - COMPACT_WINDOW_WIDTH);
}

/**
 * Compute effective UI scale using independent compact & wide endpoints (no multiplicative seesaw!).
 * - When autoScale is OFF: returns compactPct / 100 directly.
 * - When autoScale is ON: smoothly interpolates from compactPct (<=600px) to widePct (>=1280px).
 */
export function computeEffectiveUiScale(
  compactPct: number | undefined,
  widePct: number | undefined,
  autoScale: boolean | undefined,
  windowWidth: number
): number {
  const lo =
    typeof compactPct === "number" && Number.isFinite(compactPct)
      ? Math.max(MIN_UI_FONT_SCALE, Math.min(MAX_UI_FONT_SCALE, compactPct))
      : DEFAULT_UI_FONT_SCALE;
  if (autoScale === false) {
    return Number((lo / 100).toFixed(3));
  }
  const hi =
    typeof widePct === "number" && Number.isFinite(widePct)
      ? Math.max(MIN_UI_FONT_SCALE, Math.min(MAX_UI_FONT_SCALE, widePct))
      : DEFAULT_UI_FONT_SCALE_WIDE;
  const t = computeWindowWidthProgress(windowWidth);
  return Number(((lo + (hi - lo) * t) / 100).toFixed(3));
}

/**
 * Compute effective note/editor font size in px using independent compact & wide endpoints.
 * - When autoScale is OFF: returns compactPx directly.
 * - When autoScale is ON: smoothly interpolates from compactPx (<=600px) to widePx (>=1280px).
 */
export function computeEffectiveNoteFontSize(
  compactPx: number | undefined,
  widePx: number | undefined,
  autoScale: boolean | undefined,
  windowWidth: number
): number {
  const lo =
    typeof compactPx === "number" && Number.isFinite(compactPx)
      ? Math.max(MIN_NOTE_FONT_SIZE, Math.min(MAX_NOTE_FONT_SIZE, compactPx))
      : DEFAULT_NOTE_FONT_SIZE;
  if (autoScale === false) {
    return lo;
  }
  const fallbackHi = Math.min(MAX_NOTE_FONT_SIZE, Math.max(lo, DEFAULT_NOTE_FONT_SIZE_WIDE));
  const hi =
    typeof widePx === "number" && Number.isFinite(widePx)
      ? Math.max(MIN_NOTE_FONT_SIZE, Math.min(MAX_NOTE_FONT_SIZE, widePx))
      : fallbackHi;
  const t = computeWindowWidthProgress(windowWidth);
  return Number((lo + (hi - lo) * t).toFixed(1));
}
