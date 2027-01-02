/**
 * 图表 PNG 导出（客户端本地完成，零网络请求；FOMA-33 T3 / AC-33）。
 *
 * 经 ECharts 实例 `getDataURL({ type: "png" })` 生成 PNG 后触发浏览器下载；
 * 文件名经 `sanitizeFileName` 清理并保证 `.png` 后缀（展示名，不含路径）。
 */
import { sanitizeFileName, triggerBrowserDownload, withExtension } from "@/lib/download";

export const DEFAULT_CHART_PNG_PIXEL_RATIO = 2;
export const DEFAULT_CHART_PNG_BACKGROUND = "#ffffff";

/** ECharts 实例最小接口（便于单测注入 mock，不依赖真实渲染）。 */
export interface ChartImageExportLike {
  getDataURL(options?: {
    type?: "png" | "jpeg" | "svg";
    pixelRatio?: number;
    backgroundColor?: string;
  }): string;
}

export interface ChartPngExportOptions {
  /** 建议文件名（不含目录；自动清理非法字符并补 `.png`）。 */
  fileName: string;
  pixelRatio?: number;
  backgroundColor?: string;
}

export function buildChartPngFileName(fileName: string): string {
  return withExtension(sanitizeFileName(fileName, "chart"), ".png");
}

/** 渲染 PNG Data URL；图表未就绪 / 返回空值时抛可读错误（调用方展示失败提示）。 */
export function renderChartPngDataUrl(
  chart: ChartImageExportLike,
  options: { pixelRatio?: number; backgroundColor?: string } = {},
): string {
  const dataUrl = chart.getDataURL({
    type: "png",
    pixelRatio: options.pixelRatio ?? DEFAULT_CHART_PNG_PIXEL_RATIO,
    backgroundColor: options.backgroundColor ?? DEFAULT_CHART_PNG_BACKGROUND,
  });
  if (dataUrl === "") {
    throw new Error("图表尚未渲染完成，无法导出 PNG");
  }
  return dataUrl;
}

/** 导出图表为 PNG 并触发下载；返回实际保存的展示文件名。 */
export function exportChartAsPng(
  chart: ChartImageExportLike,
  options: ChartPngExportOptions,
): string {
  const dataUrl = renderChartPngDataUrl(chart, options);
  const fileName = buildChartPngFileName(options.fileName);
  triggerBrowserDownload(dataUrl, fileName);
  return fileName;
}
