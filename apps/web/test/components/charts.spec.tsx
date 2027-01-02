// @vitest-environment jsdom
import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface MockChartInstance {
  setOption: ReturnType<typeof vi.fn<(option?: unknown, opts?: unknown) => void>>;
  resize: ReturnType<typeof vi.fn<() => void>>;
  dispose: ReturnType<typeof vi.fn<() => void>>;
  getDataURL: ReturnType<typeof vi.fn<(options?: unknown) => string>>;
}

const chartMocks = vi.hoisted(() => {
  const instances: MockChartInstance[] = [];
  const init = vi.fn<(container: unknown, theme: unknown, opts: unknown) => MockChartInstance>(
    () => {
      const instance: MockChartInstance = {
        setOption: vi.fn<(option?: unknown, opts?: unknown) => void>(),
        resize: vi.fn<() => void>(),
        dispose: vi.fn<() => void>(),
        getDataURL: vi.fn<(options?: unknown) => string>(() => "data:image/png;base64,AAAA"),
      };
      instances.push(instance);
      return instance;
    },
  );
  const use = vi.fn<(...args: unknown[]) => void>();
  const registerTheme = vi.fn<(name: string, theme: unknown) => void>();
  return { instances, init, use, registerTheme };
});

vi.mock("echarts/core", () => ({
  init: chartMocks.init,
  use: chartMocks.use,
  registerTheme: chartMocks.registerTheme,
}));
vi.mock("echarts/charts", () => ({ BarChart: {}, LineChart: {}, PieChart: {} }));
vi.mock("echarts/components", () => ({
  AriaComponent: {},
  DatasetComponent: {},
  GridComponent: {},
  LegendComponent: {},
  TitleComponent: {},
  TooltipComponent: {},
  TransformComponent: {},
}));
vi.mock("echarts/renderers", () => ({ SVGRenderer: {} }));

import { ChartCard } from "../../src/components/charts/chart-card";
import {
  buildChartPngFileName,
  exportChartAsPng,
  renderChartPngDataUrl,
  type SvgToPngRasterizer,
} from "../../src/components/charts/chart-export";
import { ensureHandoutChartModulesRegistered } from "../../src/components/charts/chart-setup";
import {
  HANDOUT_CHART_THEME,
  HANDOUT_CHART_THEME_NAME,
} from "../../src/components/charts/chart-theme";
import { CHART_RESIZE_DEBOUNCE_MS, EChart } from "../../src/components/charts/echart";
import { CHART_PALETTE } from "../../src/lib/chart-palette";

class MockResizeObserver {
  static callbacks: Array<() => void> = [];
  constructor(callback: () => void) {
    MockResizeObserver.callbacks.push(callback);
  }
  observe = vi.fn<() => void>();
  disconnect = vi.fn<() => void>();
  unobserve = vi.fn<() => void>();
}

beforeEach(() => {
  chartMocks.instances.length = 0;
  chartMocks.init.mockClear();
  chartMocks.use.mockClear();
  chartMocks.registerTheme.mockClear();
  MockResizeObserver.callbacks = [];
  vi.stubGlobal("ResizeObserver", MockResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ECharts 封装（EChart）", () => {
  it("挂载 init 一次（SVG renderer + 统一主题）、setOption 更新、ResizeObserver 防抖 resize、卸载 dispose", async () => {
    const optionA = { series: [{ type: "bar", data: [1, 2] }] };
    const optionB = { series: [{ type: "bar", data: [3] }] };
    const { rerender, unmount, container } = render(
      <EChart option={optionA} height={240} ariaLabel="指标对比图" />,
    );
    const chartEl = container.querySelector('[data-slot="echart"]');
    expect(chartEl).not.toBeNull();
    expect(chartEl?.getAttribute("role")).toBe("img");
    expect(chartEl?.getAttribute("aria-label")).toBe("指标对比图");
    expect((chartEl as HTMLElement).style.height).toBe("240px");

    expect(chartMocks.init).toHaveBeenCalledTimes(1);
    expect(chartMocks.init).toHaveBeenCalledWith(chartEl, HANDOUT_CHART_THEME_NAME, {
      renderer: "svg",
    });
    expect(chartMocks.use).toHaveBeenCalledTimes(1);
    expect(chartMocks.registerTheme).toHaveBeenCalledWith(
      HANDOUT_CHART_THEME_NAME,
      HANDOUT_CHART_THEME,
    );
    expect(HANDOUT_CHART_THEME.color).toEqual([...CHART_PALETTE]);

    const instance = chartMocks.instances[0];
    expect(instance?.setOption).toHaveBeenCalledWith(optionA, { notMerge: false });

    rerender(<EChart option={optionB} height={240} ariaLabel="指标对比图" />);
    expect(chartMocks.init).toHaveBeenCalledTimes(1);
    expect(instance?.setOption).toHaveBeenLastCalledWith(optionB, { notMerge: false });

    rerender(<EChart option={optionB} height={240} notMerge ariaLabel="指标对比图" />);
    expect(instance?.setOption).toHaveBeenLastCalledWith(optionB, { notMerge: true });

    // ResizeObserver 连续触发：防抖窗口内合并为一次 resize（非 window resize，不立即调用）
    MockResizeObserver.callbacks.forEach((callback) => {
      callback();
      callback();
      callback();
    });
    expect(instance?.resize).not.toHaveBeenCalled();
    await waitFor(
      () => {
        expect(instance?.resize).toHaveBeenCalledTimes(1);
      },
      { timeout: CHART_RESIZE_DEBOUNCE_MS + 400 },
    );

    unmount();
    expect(instance?.dispose).toHaveBeenCalledTimes(1);

    // 模块注册幂等：重复调用不重复 use / registerTheme
    ensureHandoutChartModulesRegistered();
    ensureHandoutChartModulesRegistered();
    expect(chartMocks.registerTheme).toHaveBeenCalledTimes(1);
    expect(chartMocks.use).toHaveBeenCalledTimes(1);
  });

  it("卸载时清理未触发的 resize 防抖定时器", async () => {
    const { unmount } = render(<EChart option={{ series: [] }} />);
    const instance = chartMocks.instances[0];
    MockResizeObserver.callbacks.forEach((callback) => callback());
    expect(instance?.resize).not.toHaveBeenCalled();
    unmount();
    await new Promise((resolve) => setTimeout(resolve, CHART_RESIZE_DEBOUNCE_MS + 50));
    expect(instance?.resize).not.toHaveBeenCalled();
    expect(instance?.dispose).toHaveBeenCalledTimes(1);
  });
});

describe("图表导出（PNG / 文件名）", () => {
  it("renderChartPngDataUrl：PNG 直通；SVG 图表经光栅化转真实 PNG（2x 像素比 + 白底）", async () => {
    const chart = {
      getDataURL: vi.fn<(options?: unknown) => string>(() => "data:image/png;base64,AAAA"),
    };
    await expect(renderChartPngDataUrl(chart)).resolves.toBe("data:image/png;base64,AAAA");
    expect(chart.getDataURL).toHaveBeenCalledWith({
      type: "png",
      pixelRatio: 2,
      backgroundColor: "#ffffff",
    });

    const svgDataUrl = "data:image/svg+xml;charset=UTF-8,%3Csvg%3E%3C%2Fsvg%3E";
    const svgChart = { getDataURL: vi.fn<(options?: unknown) => string>(() => svgDataUrl) };
    const rasterizer = vi.fn<SvgToPngRasterizer>(async () => "data:image/png;base64,BBBB");
    await expect(renderChartPngDataUrl(svgChart, {}, rasterizer)).resolves.toBe(
      "data:image/png;base64,BBBB",
    );
    expect(rasterizer).toHaveBeenCalledWith(svgDataUrl, {
      pixelRatio: 2,
      backgroundColor: "#ffffff",
    });

    // 光栅化结果仍非 PNG 或未知格式：拒绝导出
    await expect(
      renderChartPngDataUrl(svgChart, {}, async () => "data:image/svg+xml,still-svg"),
    ).rejects.toThrow(/不是 PNG/);
    const jpegChart = {
      getDataURL: vi.fn<(options?: unknown) => string>(() => "data:image/jpeg;base64,J"),
    };
    await expect(renderChartPngDataUrl(jpegChart)).rejects.toThrow(/不支持的图表导出格式/);

    const emptyChart = { getDataURL: vi.fn<(options?: unknown) => string>(() => "") };
    await expect(renderChartPngDataUrl(emptyChart)).rejects.toThrow(/无法导出 PNG/);
  });

  it("exportChartAsPng 触发本地下载（零网络），文件名清理并补 .png", async () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    let captured: { download?: string; href?: string } = {};
    const originalCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      const element = originalCreate(tag);
      if (tag === "a") {
        const anchor = element as HTMLAnchorElement;
        const originalClick = anchor.click.bind(anchor);
        anchor.click = () => {
          captured = { download: anchor.download, href: anchor.href };
          originalClick();
        };
      }
      return element;
    }) as typeof document.createElement);

    const chart = {
      getDataURL: vi.fn<(options?: unknown) => string>(() => "data:image/png;base64,AAAA"),
    };
    const fileName = await exportChartAsPng(chart, { fileName: "报告: 概览" });
    expect(fileName).toBe("报告_ 概览.png");
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(captured.download).toBe("报告_ 概览.png");
    expect(captured.href).toContain("data:image/png;base64,AAAA");
    expect(buildChartPngFileName("chart")).toBe("chart.png");
  });
});

describe("ChartCard", () => {
  it("标题 / 说明 / 操作区；无数据时显示「暂无数据」且不渲染图表", () => {
    const { rerender } = render(
      <ChartCard
        title="引用精确率"
        description="按批次汇总"
        actions={<button type="button">导出 PNG</button>}
        footnote="样本量 10 题"
      >
        <div data-testid="chart-body">chart</div>
      </ChartCard>,
    );
    expect(screen.getByText("引用精确率")).toBeDefined();
    expect(screen.getByText("按批次汇总")).toBeDefined();
    expect(screen.getByRole("button", { name: "导出 PNG" })).toBeDefined();
    expect(screen.getByTestId("chart-body")).toBeDefined();
    expect(screen.getByText("样本量 10 题")).toBeDefined();

    rerender(
      <ChartCard title="引用精确率" empty>
        <div data-testid="chart-body">chart</div>
      </ChartCard>,
    );
    expect(screen.getByText("暂无数据")).toBeDefined();
    expect(screen.queryByTestId("chart-body")).toBeNull();
  });
});
