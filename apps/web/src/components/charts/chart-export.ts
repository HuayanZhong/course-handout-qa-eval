/**
 * 图表 PNG 导出（客户端本地完成，零网络请求；FOMA-33 T3 / AC-33）。
 *
 * ECharts 以 SVG 渲染器初始化（计划 §3.2 / §3.8：便于 jsdom 测试）；ECharts 6 在 SVG painter 下
 * `getDataURL()` 返回 `data:image/svg+xml`（忽略 type / pixelRatio / backgroundColor），
 * 因此导出真实 PNG 需先在浏览器用 `<img>` + `<canvas>` 光栅化（2x 像素比 + 白底），
 * 再触发下载；已是 `data:image/png` 的实现直接通过。
 */
import { CHART_BACKGROUND_COLOR } from "@/lib/chart-palette";
import { sanitizeFileName, triggerBrowserDownload, withExtension } from "@/lib/download";

export const DEFAULT_CHART_PNG_PIXEL_RATIO = 2;
export const DEFAULT_CHART_PNG_BACKGROUND = CHART_BACKGROUND_COLOR;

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

export interface RasterizeOptions {
  pixelRatio: number;
  backgroundColor: string;
}

/** SVG Data URL → PNG Data URL 光栅化器（可注入测试实现）。 */
export type SvgToPngRasterizer = (svgDataUrl: string, options: RasterizeOptions) => Promise<string>;

export function buildChartPngFileName(fileName: string): string {
  return withExtension(sanitizeFileName(fileName, "chart"), ".png");
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image), { once: true });
    image.addEventListener(
      "error",
      () => reject(new Error("图表 SVG 图像解码失败，无法导出 PNG")),
      {
        once: true,
      },
    );
    image.src = src;
  });
}

/** 默认光栅化：加载 SVG Data URL → 按像素比绘制到白底 Canvas → `toDataURL("image/png")`。 */
export const rasterizeSvgToPngDataUrl: SvgToPngRasterizer = async (
  svgDataUrl,
  { pixelRatio, backgroundColor },
) => {
  if (typeof document === "undefined" || typeof Image === "undefined") {
    throw new Error("当前环境不支持将 SVG 图表导出为 PNG");
  }
  const image = await loadImageElement(svgDataUrl);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (width <= 0 || height <= 0) {
    throw new Error("图表尚未渲染完成，无法导出 PNG");
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * pixelRatio));
  canvas.height = Math.max(1, Math.round(height * pixelRatio));
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("当前环境不支持 Canvas，无法导出 PNG");
  }
  context.fillStyle = backgroundColor;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
};

/** 生成 PNG Data URL：SVG 图表经光栅化转为真实 PNG；未就绪 / 不支持格式抛可读错误。 */
export async function renderChartPngDataUrl(
  chart: ChartImageExportLike,
  options: { pixelRatio?: number; backgroundColor?: string } = {},
  rasterizer: SvgToPngRasterizer = rasterizeSvgToPngDataUrl,
): Promise<string> {
  const pixelRatio = options.pixelRatio ?? DEFAULT_CHART_PNG_PIXEL_RATIO;
  const backgroundColor = options.backgroundColor ?? DEFAULT_CHART_PNG_BACKGROUND;
  const raw = chart.getDataURL({ type: "png", pixelRatio, backgroundColor });
  if (raw === "") {
    throw new Error("图表尚未渲染完成，无法导出 PNG");
  }
  let pngDataUrl: string;
  if (raw.startsWith("data:image/png")) {
    pngDataUrl = raw;
  } else if (raw.startsWith("data:image/svg+xml")) {
    pngDataUrl = await rasterizer(raw, { pixelRatio, backgroundColor });
  } else {
    throw new Error("不支持的图表导出格式，无法导出 PNG");
  }
  if (!pngDataUrl.startsWith("data:image/png")) {
    throw new Error("图表光栅化结果不是 PNG，无法导出");
  }
  return pngDataUrl;
}

/** 导出图表为 PNG 并触发下载；返回实际保存的展示文件名。 */
export async function exportChartAsPng(
  chart: ChartImageExportLike,
  options: ChartPngExportOptions,
): Promise<string> {
  const dataUrl = await renderChartPngDataUrl(chart, options);
  const fileName = buildChartPngFileName(options.fileName);
  triggerBrowserDownload(dataUrl, fileName);
  return fileName;
}
