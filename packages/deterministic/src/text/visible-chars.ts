import { WHITESPACE_CODE_POINTS } from "@handout/contracts";

/**
 * 可见字符口径 `visible-v1`：按 Unicode 码点计数，不计空白字符。
 *
 * 空白码点集合 `WHITESPACE_CODE_POINTS` 单一定义在 `@handout/contracts`（`config/chunking.ts`），
 * 契约层 `superRefine` 与本算法共用同一份规则表，不另写第二份。
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

const WHITESPACE_SET: ReadonlySet<number> = new Set(WHITESPACE_CODE_POINTS);

/** 文本转数值码点序列（按 Unicode 码点迭代；供句界 / 超长句 / 可见字符区间扫描共用单次转换）。 */
export function toCodePointValues(text: string): number[] {
  return Array.from(text, (character) => character.codePointAt(0) ?? 0);
}

/** 该 Unicode 码点是否为 `visible-v1` 口径下的空白字符（不计入可见字符数）。 */
export function isWhitespaceCodePoint(codePoint: number): boolean {
  return WHITESPACE_SET.has(codePoint);
}

/** 计算文本的可见字符数（`visible-v1`）：每个非空白 Unicode 码点计 1。 */
export function visibleCharCount(text: string): number {
  let count = 0;
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if (codePoint !== undefined && !WHITESPACE_SET.has(codePoint)) {
      count += 1;
    }
  }
  return count;
}

/** 计算数值码点序列 `[start, end)` 的可见字符数（`visible-v1`）。 */
export function visibleCharCountInRange(
  codePoints: readonly number[],
  start: number,
  end: number,
): number {
  let count = 0;
  for (let index = start; index < end; index += 1) {
    if (!WHITESPACE_SET.has(codePoints[index] ?? 0)) {
      count += 1;
    }
  }
  return count;
}

/** 返回 `[start, end)` 内最后一个可见码点的下标；无可见码点时返回 `start - 1`。 */
export function lastVisibleIndexInRange(
  codePoints: readonly number[],
  start: number,
  end: number,
): number {
  let index = end - 1;
  while (index >= start && WHITESPACE_SET.has(codePoints[index] ?? 0)) {
    index -= 1;
  }
  return index;
}
