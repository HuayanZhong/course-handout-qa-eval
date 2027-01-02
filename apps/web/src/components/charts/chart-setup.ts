import { BarChart, LineChart, PieChart } from "echarts/charts";
import {
  AriaComponent,
  DatasetComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
  TransformComponent,
} from "echarts/components";
import { use } from "echarts/core";
import { SVGRenderer } from "echarts/renderers";

import { ensureHandoutChartThemeRegistered } from "./chart-theme";

/**
 * ECharts 按需注册（FOMA-33 计划 v2 §3.2 / §3.8）：
 * 统一在此注册用到的图表 / 组件与 **SVG 渲染器**（默认 SVG 便于 jsdom 测试与清晰导出），
 * 不引入第二套图表库；新增图表类型只需在本模块追加注册。
 */
let modulesRegistered = false;

export function ensureHandoutChartModulesRegistered(): void {
  if (modulesRegistered) {
    return;
  }
  use([
    BarChart,
    LineChart,
    PieChart,
    GridComponent,
    TooltipComponent,
    LegendComponent,
    TitleComponent,
    DatasetComponent,
    TransformComponent,
    AriaComponent,
    SVGRenderer,
  ]);
  ensureHandoutChartThemeRegistered();
  modulesRegistered = true;
}
