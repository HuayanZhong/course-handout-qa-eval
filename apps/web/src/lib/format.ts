/**
 * 数值 / 日期 / 置信区间展示格式化（FOMA-33 计划 v2 §3.5.3 展示口径）。
 *
 * - 接口返回的指标 `mean`、`confidenceInterval.lower/upper` 与 `ErrorTypeStat.ratio` 均为 0–1 比例，
 *   本模块只做展示层换算（转百分比），不改变数值语义，也不重算任何指标；
 * - 缺失（`null` / `undefined` / 非有限数）统一显示「未提供」，不臆造 0；
 * - `confidenceLevel`（0–1，如 0.95）仅用于「95% 置信区间」文案，不当作指标值转百分比。
 */

export const MISSING_VALUE_LABEL = "未提供";
export const NO_DATA_LABEL = "暂无数据";

const DEFAULT_PERCENT_FRACTION_DIGITS = 1;

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function isMissingNumber(value: number | null | undefined): value is null | undefined {
  return value === null || value === undefined || !Number.isFinite(value);
}

/** 把 0–1 比例格式化为百分比（如 0.8 → `80.0%`）；缺失返回「未提供」。 */
export function formatRatioPercent(
  value: number | null | undefined,
  fractionDigits: number = DEFAULT_PERCENT_FRACTION_DIGITS,
): string {
  if (isMissingNumber(value)) {
    return MISSING_VALUE_LABEL;
  }
  return `${(value * 100).toFixed(fractionDigits)}%`;
}

/** 整数计数（如错误类型 `count`）；缺失返回「未提供」。 */
export function formatCount(value: number | null | undefined): string {
  if (isMissingNumber(value)) {
    return MISSING_VALUE_LABEL;
  }
  return String(Math.trunc(value));
}

/** 样本量文案（题项数）；缺失返回「未提供」。 */
export function formatSampleSize(value: number | null | undefined): string {
  if (isMissingNumber(value)) {
    return MISSING_VALUE_LABEL;
  }
  return `${Math.trunc(value)} 题`;
}

export interface ConfidenceIntervalValue {
  lower: number;
  upper: number;
  confidenceLevel?: number;
}

/** 置信区间文案（`95% 置信区间 [55.0%, 93.0%]`）；缺失返回「未提供」。 */
export function formatConfidenceInterval(
  interval: ConfidenceIntervalValue | null | undefined,
): string {
  if (interval === null || interval === undefined) {
    return MISSING_VALUE_LABEL;
  }
  const level = interval.confidenceLevel ?? 0.95;
  const levelPercent = Number.isFinite(level) ? Math.round(level * 100) : 95;
  return `${levelPercent}% 置信区间 [${formatRatioPercent(interval.lower)}, ${formatRatioPercent(interval.upper)}]`;
}

/** ISO 时间戳 → 可读日期时间；缺失或非法返回「未提供」。 */
export function formatDateTime(value: string | null | undefined): string {
  if (value === null || value === undefined || value.trim() === "") {
    return MISSING_VALUE_LABEL;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return MISSING_VALUE_LABEL;
  }
  return DATE_TIME_FORMATTER.format(date);
}
