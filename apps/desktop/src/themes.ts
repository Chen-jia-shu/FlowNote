import type { FontProfile, ThemePreset } from "./types";

/**
 * 12 款内置排版字体（含 6 款东方书法风格 + 6 款经典实用字体）。
 * 所有内置开源书法 .ttf 均配置了 CJK unicode-range，
 * 开启 latinTimesNewRoman 后，英文与数字默认全部以 Times New Roman（新罗马字体）优雅渲染。
 */
export const BUILTIN_FONTS: FontProfile[] = [
  // --- 书法风格专区 ---
  {
    id: "cal-huang",
    label: "黄庭坚行书风",
    sample: "长枪大戟 · 舒展纵逸",
    category: "calligraphy",
    cjkStack: '"FZHuangTingJian", "FlowZhiMangXing", "STXingkai", "KaiTi", serif'
  },
  {
    id: "cal-mao",
    label: "毛体狂草风",
    sample: "大气磅礴 · 挥斥方遒",
    category: "calligraphy",
    cjkStack: '"MaoTi", "FZMaoTi", "FlowLiuJianMaoCao", "STXingkai", cursive'
  },
  {
    id: "cal-ou",
    label: "欧阳询楷书风",
    sample: "险劲峻峭 · 骨力洞达",
    category: "calligraphy",
    cjkStack: '"FZOuYangXun", "OuTi", "FlowMaShanZheng", "STZhongsong", "KaiTi", serif'
  },
  {
    id: "cal-longcang",
    label: "龙藏行草",
    sample: "清逸灵动 · 落笔生风",
    category: "calligraphy",
    cjkStack: '"FlowLongCang", "STXingkai", cursive'
  },
  {
    id: "cal-shoujin",
    label: "瘦金书卷风",
    sample: "铁画银钩 · 清瘦挺拔",
    category: "calligraphy",
    cjkStack: '"FZShouJinShu", "ShouJinTi", "FlowZCOOLXiaoWei", "STFangsong", serif'
  },
  {
    id: "cal-wang",
    label: "兰亭行楷风",
    sample: "温润雅正 · 行云流水",
    category: "calligraphy",
    cjkStack: '"STXingkai", "FZXingKai-S04S", "FlowZhiMangXing", "KaiTi", serif'
  },

  // --- 经典日常专区 ---
  {
    id: "std-system",
    label: "系统默认",
    sample: "微软雅黑 · 清晰耐看",
    category: "classic",
    cjkStack: '"Segoe UI Variable Text", "Microsoft YaHei UI", "PingFang SC", sans-serif'
  },
  {
    id: "std-song",
    label: "雅致宋体",
    sample: "书页阅读 · 沉静典雅",
    category: "classic",
    cjkStack: '"Songti SC", "SimSun", "Noto Serif SC", serif'
  },
  {
    id: "std-kai",
    label: "温润楷体",
    sample: "纸质手账 · 柔和顺眼",
    category: "classic",
    cjkStack: '"KaiTi", "STKaiti", "Kaiti SC", serif'
  },
  {
    id: "std-fangsong",
    label: "清雅仿宋",
    sample: "工整清秀 · 文案利器",
    category: "classic",
    cjkStack: '"FangSong", "STFangsong", serif'
  },
  {
    id: "std-round",
    label: "轻巧圆体",
    sample: "柔和圆润 · 轻松随记",
    category: "classic",
    cjkStack: '"YouYuan", "Hiragino Maru Gothic ProN", "Microsoft YaHei UI", sans-serif'
  },
  {
    id: "std-mono",
    label: "等宽代码",
    sample: "研发对齐 · 终端手感",
    category: "classic",
    cjkStack: '"Cascadia Code", "JetBrains Mono", Consolas, "Microsoft YaHei UI", monospace'
  }
];

/**
 * 10 套高级预设主题（涵盖 Windows 11 Mica、北欧极简、东方宣纸书法与深色护眼）
 */
export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "mica-green",
    name: "墨曜云母",
    tag: "经典暗色",
    headerColor: "#63c76a",
    bgColor: "#1d1f21",
    bgOpacity: 92
  },
  {
    id: "xuan-ink",
    name: "宣纸松烟",
    tag: "书法绝配",
    headerColor: "#363b38",
    bgColor: "#f4efe4",
    bgOpacity: 97,
    recommendedFont: "cal-huang"
  },
  {
    id: "cinnabar",
    name: "丹霞朱砂",
    tag: "东方红韵",
    headerColor: "#b84336",
    bgColor: "#f7f1e6",
    bgOpacity: 97,
    recommendedFont: "cal-ou"
  },
  {
    id: "bamboo-tea",
    name: "竹青茶韵",
    tag: "清雅护眼",
    headerColor: "#4e8a6b",
    bgColor: "#eef3ee",
    bgOpacity: 96
  },
  {
    id: "nordic-frost",
    name: "北欧纸白",
    tag: "极简清爽",
    headerColor: "#3f8f5b",
    bgColor: "#f7f6f1",
    bgOpacity: 96
  },
  {
    id: "tokyo-slate",
    name: "深海石板",
    tag: "冷静研发",
    headerColor: "#5a96d8",
    bgColor: "#171b22",
    bgOpacity: 91
  },
  {
    id: "indigo-night",
    name: "暮色绀青",
    tag: "深夜专注",
    headerColor: "#4c6fa8",
    bgColor: "#141824",
    bgOpacity: 92
  },
  {
    id: "warm-studio",
    name: "暖纸手账",
    tag: "复古米黄",
    headerColor: "#cfa046",
    bgColor: "#f6efe2",
    bgOpacity: 96
  },
  {
    id: "sakura-mist",
    name: "樱雪雾粉",
    tag: "轻柔淡雅",
    headerColor: "#c87d8a",
    bgColor: "#faf4f5",
    bgOpacity: 96
  },
  {
    id: "amber-espresso",
    name: "琥珀黑金",
    tag: "沉稳质感",
    headerColor: "#c99649",
    bgColor: "#1f1c18",
    bgOpacity: 93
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
