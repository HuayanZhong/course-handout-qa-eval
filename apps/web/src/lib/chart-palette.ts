/**
 * 图表统一色板（FOMA-33 计划 v2 §3.2 / §3.5；与 `app/globals.css` 的 `--chart-1..8` 保持同值）。
 *
 * ECharts 的 SVG / Canvas 渲染需要具体颜色值（不能直接解析 CSS 变量），故以本模块为唯一来源，
 * 主题对象（`components/charts/chart-theme.ts`）与页面图表统一引用；不引入第二套图表库。
 */
export const CHART_PALETTE = [
  "#2563eb",
  "#0891b2",
  "#7c3aed",
  "#d97706",
  "#dc2626",
  "#16a34a",
  "#db2777",
  "#4f46e5",
] as const;

/** 中性色（无数据 / 辅助系列 / 网格）。 */
export const CHART_NEUTRAL_COLOR = "#64748b";
export const CHART_AXIS_COLOR = "#94a3b8";
export const CHART_GRID_COLOR = "#e2e8f0";
export const CHART_TEXT_COLOR = "#334155";
export const CHART_BACKGROUND_COLOR = "#ffffff";

/** 按系列序号取色（循环使用 8 色色板）。 */
export function chartColorAt(index: number): string {
  const normalized =
    ((Math.trunc(index) % CHART_PALETTE.length) + CHART_PALETTE.length) % CHART_PALETTE.length;
  return CHART_PALETTE[normalized] ?? CHART_PALETTE[0];
}
