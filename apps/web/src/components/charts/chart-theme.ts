import { registerTheme } from "echarts/core";

import {
  CHART_AXIS_COLOR,
  CHART_BACKGROUND_COLOR,
  CHART_GRID_COLOR,
  CHART_PALETTE,
  CHART_TEXT_COLOR,
} from "@/lib/chart-palette";

/**
 * ECharts 主题（FOMA-33 计划 v2 §3.2 / AC-05）：
 * 统一色板（`CHART_PALETTE`）、文字 / 坐标轴 / 网格 / tooltip 样式；只注册一次，
 * 所有图表以 `HANDOUT_CHART_THEME_NAME` 初始化，不把颜色数组复制进各图表 option。
 */
export const HANDOUT_CHART_THEME_NAME = "handout";

const FONT_FAMILY =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

export const HANDOUT_CHART_THEME = {
  color: [...CHART_PALETTE],
  backgroundColor: "transparent",
  textStyle: { color: CHART_TEXT_COLOR, fontFamily: FONT_FAMILY },
  title: {
    textStyle: { color: CHART_TEXT_COLOR, fontSize: 14, fontWeight: 600 },
    subtextStyle: { color: "#64748b" },
  },
  legend: {
    textStyle: { color: CHART_TEXT_COLOR },
    icon: "roundRect",
    itemWidth: 12,
    itemHeight: 8,
  },
  tooltip: {
    backgroundColor: CHART_BACKGROUND_COLOR,
    borderColor: CHART_GRID_COLOR,
    textStyle: { color: CHART_TEXT_COLOR },
  },
  categoryAxis: {
    axisLine: { lineStyle: { color: CHART_AXIS_COLOR } },
    axisTick: { lineStyle: { color: CHART_AXIS_COLOR } },
    axisLabel: { color: CHART_TEXT_COLOR },
    splitLine: { lineStyle: { color: CHART_GRID_COLOR, type: "dashed" } },
  },
  valueAxis: {
    axisLine: { lineStyle: { color: CHART_AXIS_COLOR } },
    axisTick: { lineStyle: { color: CHART_AXIS_COLOR } },
    axisLabel: { color: CHART_TEXT_COLOR },
    splitLine: { lineStyle: { color: CHART_GRID_COLOR, type: "dashed" } },
  },
};

let themeRegistered = false;

/** 幂等注册主题（`echarts.registerTheme` 只需执行一次）。 */
export function ensureHandoutChartThemeRegistered(): void {
  if (themeRegistered) {
    return;
  }
  registerTheme(HANDOUT_CHART_THEME_NAME, HANDOUT_CHART_THEME);
  themeRegistered = true;
}
