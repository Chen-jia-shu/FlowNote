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

/**
 * 3 套精选内置主题（仅以 1 / 2 / 3 编号，每套均配浅色 / 深色双版）
 */
export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "theme-1-light",
    num: "1",
    mode: "light",
    name: "1",
    tag: "浅色",
    headerColor: "#9E3B33",
    bgColor: "#FAF8F3",
    bgOpacity: 97
  },
  {
    id: "theme-1-dark",
    num: "1",
    mode: "dark",
    name: "1",
    tag: "深色",
    headerColor: "#C95B4E",
    bgColor: "#1B1A17",
    bgOpacity: 95
  },
  {
    id: "theme-2-light",
    num: "2",
    mode: "light",
    name: "2",
    tag: "浅色",
    headerColor: "#3B5BDB",
    bgColor: "#FFFFFF",
    bgOpacity: 97
  },
  {
    id: "theme-2-dark",
    num: "2",
    mode: "dark",
    name: "2",
    tag: "深色",
    headerColor: "#6C8BFF",
    bgColor: "#12151C",
    bgOpacity: 95
  },
  {
    id: "theme-3-light",
    num: "3",
    mode: "light",
    name: "3",
    tag: "浅色",
    headerColor: "#2563EB",
    bgColor: "#EEF3FA",
    bgOpacity: 90,
    shellGradient: "linear-gradient(135deg, rgba(220,231,245,0.92) 0%, rgba(231,227,243,0.92) 52%, rgba(226,239,234,0.92) 100%)"
  },
  {
    id: "theme-3-dark",
    num: "3",
    mode: "dark",
    name: "3",
    tag: "深色",
    headerColor: "#60A5FA",
    bgColor: "#161E2E",
    bgOpacity: 88,
    shellGradient: "linear-gradient(135deg, rgba(22,32,51,0.94) 0%, rgba(31,27,50,0.94) 52%, rgba(20,38,40,0.94) 100%)"
  }
];

export interface CuratedThemeTokens {
  num: "1" | "2" | "3";
  mode: "light" | "dark";
  shellBg: string;
  canvasBg: string;
  cardBg: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  canvasShadow: string;
}

export function getCuratedThemeTokens(
  uiTheme: "1" | "2" | "3" | undefined,
  bgIsLight: boolean
): CuratedThemeTokens {
  const num: "1" | "2" | "3" = uiTheme === "2" ? "2" : uiTheme === "3" ? "3" : "1";
  const mode: "light" | "dark" = bgIsLight ? "light" : "dark";

  if (num === "1") {
    return mode === "light"
      ? {
          num,
          mode,
          shellBg: "#F2EFE9",
          canvasBg: "#FAF8F3",
          cardBg: "#FFFFFF",
          border: "rgba(58, 50, 38, 0.10)",
          text: "#26231E",
          muted: "#7C7468",
          accent: "#9E3B33",
          accentSoft: "rgba(158, 59, 51, 0.09)",
          canvasShadow: "0 12px 34px rgba(45, 38, 28, 0.07), 0 1px 2px rgba(45, 38, 28, 0.04)"
        }
      : {
          num,
          mode,
          shellBg: "#151412",
          canvasBg: "#1B1A17",
          cardBg: "#22201C",
          border: "rgba(235, 226, 210, 0.09)",
          text: "#EAE4D9",
          muted: "#938B7E",
          accent: "#C95B4E",
          accentSoft: "rgba(201, 91, 78, 0.14)",
          canvasShadow: "0 16px 44px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 248, 235, 0.05)"
        };
  }

  if (num === "2") {
    return mode === "light"
      ? {
          num,
          mode,
          shellBg: "#F3F4F6",
          canvasBg: "#FFFFFF",
          cardBg: "#FFFFFF",
          border: "rgba(15, 23, 42, 0.08)",
          text: "#111827",
          muted: "#6B7280",
          accent: "#3B5BDB",
          accentSoft: "rgba(59, 91, 219, 0.08)",
          canvasShadow: "0 12px 34px rgba(15, 23, 42, 0.07), 0 1px 3px rgba(15, 23, 42, 0.04)"
        }
      : {
          num,
          mode,
          shellBg: "#0B0D12",
          canvasBg: "#12151C",
          cardBg: "#171B24",
          border: "rgba(255, 255, 255, 0.08)",
          text: "#F3F4F6",
          muted: "#8B93A7",
          accent: "#6C8BFF",
          accentSoft: "rgba(108, 139, 255, 0.13)",
          canvasShadow: "0 18px 48px rgba(0, 0, 0, 0.56), inset 0 1px 0 rgba(255, 255, 255, 0.07)"
        };
  }

  // Theme 3: Spatial Glass
  return mode === "light"
    ? {
        num,
        mode,
        shellBg: "linear-gradient(135deg, #DCE7F5 0%, #E7E3F3 52%, #E2EFEA 100%)",
        canvasBg: "rgba(255, 255, 255, 0.88)",
        cardBg: "rgba(255, 255, 255, 0.94)",
        border: "rgba(30, 41, 59, 0.09)",
        text: "#18202C",
        muted: "#5F6C80",
        accent: "#2563EB",
        accentSoft: "rgba(37, 99, 235, 0.10)",
        canvasShadow: "0 16px 44px rgba(30, 41, 59, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.85)"
      }
    : {
        num,
        mode,
        shellBg: "linear-gradient(135deg, #162033 0%, #1F1B32 52%, #142628 100%)",
        canvasBg: "rgba(18, 21, 29, 0.84)",
        cardBg: "rgba(28, 33, 45, 0.84)",
        border: "rgba(255, 255, 255, 0.10)",
        text: "#EEF2F8",
        muted: "#93A0B8",
        accent: "#60A5FA",
        accentSoft: "rgba(96, 165, 250, 0.14)",
        canvasShadow: "0 20px 52px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.10)"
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
