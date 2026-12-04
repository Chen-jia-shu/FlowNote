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
