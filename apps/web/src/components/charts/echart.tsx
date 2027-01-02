"use client";

import * as React from "react";
import { init, type EChartsType, type EChartsCoreOption } from "echarts/core";

import { cn } from "@/lib/utils";
import { ensureHandoutChartModulesRegistered } from "./chart-setup";
import { HANDOUT_CHART_THEME_NAME } from "./chart-theme";

export type EChartInstance = EChartsType;
export type EChartOption = EChartsCoreOption;

export interface EChartProps {
  option: EChartOption;
  /** 容器高度（像素数字或 CSS 长度，默认 320）。 */
  height?: number | string;
  width?: number | string;
  className?: string;
  /** 可访问名称（图表作为 `role="img"` 的替代文本）。 */
  ariaLabel?: string;
  /** 图表类型 / 系列数量变化等结构更新时传 true（`setOption` 的 `notMerge`）。 */
  notMerge?: boolean;
  onReady?: (chart: EChartInstance) => void;
  /** 导出 / 测试用：接收当前图表实例（卸载时置 null）。 */
  chartRef?: React.RefObject<EChartInstance | null>;
}

function toCssSize(value: number | string): string {
  return typeof value === "number" ? `${value}px` : value;
}

/**
 * ECharts React 封装（统一入口，页面 / feature 不直接调用 `echarts.init`）：
 * - 生命周期：挂载时 `init` 一次（SVG 渲染器 + 统一主题）、卸载时 `dispose`；
 * - 数据更新：在独立 effect 中 `setOption`，不因每次渲染重建实例；
 * - 尺寸变化：`ResizeObserver` 监听容器并 `resize()`（非 window resize）；
 * - 可访问性：容器 `role="img"` + `aria-label`，并开启 ECharts aria 描述。
 */
export function EChart({
  option,
  height = 320,
  width = "100%",
  className,
  ariaLabel = "数据图表",
  notMerge = false,
  onReady,
  chartRef,
}: EChartProps): React.ReactNode {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const instanceRef = React.useRef<EChartInstance | null>(null);
  const onReadyRef = React.useRef(onReady);
  onReadyRef.current = onReady;

  React.useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    ensureHandoutChartModulesRegistered();
    const chart = init(container, HANDOUT_CHART_THEME_NAME, { renderer: "svg" });
    instanceRef.current = chart;
    if (chartRef !== undefined) {
      chartRef.current = chart;
    }
    onReadyRef.current?.(chart);

    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        try {
          chart.resize();
        } catch {
          // 容器已卸载 / 实例已销毁时忽略。
        }
      });
      resizeObserver.observe(container);
    }

    return () => {
      resizeObserver?.disconnect();
      if (chartRef !== undefined) {
        chartRef.current = null;
      }
      instanceRef.current = null;
      chart.dispose();
    };
  }, [chartRef]);

  React.useEffect(() => {
    const chart = instanceRef.current;
    if (chart === null) {
      return;
    }
    chart.setOption(option, { notMerge });
  }, [option, notMerge]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      data-slot="echart"
      className={cn("w-full", className)}
      style={{ width: toCssSize(width), height: toCssSize(height) }}
    />
  );
}
