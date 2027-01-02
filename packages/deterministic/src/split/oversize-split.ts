import { graphemeBoundariesFromCodes, graphemeBoundaryAtOrBefore } from "../text/grapheme.ts";
import { isWhitespaceCodePoint, lastVisibleIndexInRange } from "../text/visible-chars.ts";
import type { SentenceRange } from "./sentence.ts";
import { isSecondaryBreakCodePoint } from "./sentence.ts";

/**
 * 超长句拆分规则 `oversize-v1`（模块 2，D-05 / D-04）。
 *
 * 对可见字符数 `> maxChars` 的句段单元，从起点循环切分：
 * 1. 在不超过 `maxChars` 可见字符的前缀内取最靠后的合法次级断点（次级标点 `，,；;：:、` 之后，
 *    或空白段之前；左段可见字符 ≥ 1），在该断点切分；
 * 2. 否则硬切：取第 `maxChars` 个可见码点之后的位置；若落在字素簇内部则左移到最近字素簇边界
 *    （`grapheme-v1`）；
 * 3. 若首个字素簇自身可见字符数 `> maxChars`（左段为 0，无法在字素簇边界内切分）→ 返回
 *    `UNSPLITTABLE_GRAPHEME`，不产出任何结果；
 * 4. 每个子段成为 `oversizedSplit = true` 的句段单元（可见区间为子段首末可见字符）；
 *    末段可见数 ≤ `maxChars` 即结束；子段之间只可能是空白间隙（不属于任何子段可见区间）。
 *
 * 字素簇边界对整段单元只计算一次（避免每个硬切点重复扫描尾段）；所有断点（含次级断点）均落在
 * 字素簇边界上。纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale / `Intl`。
 */

export type OversizeSplitResult =
  | { ok: true; ranges: SentenceRange[] }
  | { ok: false; reasonCode: "UNSPLITTABLE_GRAPHEME" };

/**
 * 拆分数值码点序列中可见区间 `[start, end)`（左闭右开，段内局部码点下标）的超长句。
 * 调用方须保证该区间可见字符数 `> maxChars`。
 */
export function splitOversizeUnit(
  codes: readonly number[],
  start: number,
  end: number,
  maxChars: number,
): OversizeSplitResult {
  const ranges: SentenceRange[] = [];
  const boundaries = graphemeBoundariesFromCodes(codes.slice(start, end));
  const boundarySet = new Set(boundaries);
  let cursor = start;
  for (;;) {
    while (cursor < end && isWhitespaceCodePoint(codes[cursor] ?? 0)) {
      cursor += 1;
    }
    if (cursor >= end) {
      break;
    }
    // 定位第 maxChars 个可见码点（limit 为其后一位）。
    let visible = 0;
    let scan = cursor;
    let limit = -1;
    while (scan < end) {
      if (!isWhitespaceCodePoint(codes[scan] ?? 0)) {
        visible += 1;
        if (visible === maxChars) {
          limit = scan + 1;
          break;
        }
      }
      scan += 1;
    }
    // 剩余可见字符数 ≤ maxChars（或其后仅空白）：整体作为最后一个子段。
    if (limit < 0 || lastVisibleIndexInRange(codes, limit, end) < limit) {
      ranges.push({ start: cursor, end: lastVisibleIndexInRange(codes, cursor, end) + 1 });
      break;
    }
    // 1) 次级断点：在 (cursor, limit] 内取最靠后合法断点（左段末字符可见，为次级标点之后或空白之前，
    //    且落在字素簇边界上）。
    let breakAt = -1;
    for (let position = limit; position > cursor; position -= 1) {
      const previous = codes[position - 1] ?? 0;
      if (isWhitespaceCodePoint(previous)) {
        continue;
      }
      const previousIsSecondary = isSecondaryBreakCodePoint(previous);
      const nextIsWhitespace = position < end && isWhitespaceCodePoint(codes[position] ?? 0);
      if ((previousIsSecondary || nextIsWhitespace) && boundarySet.has(position - start)) {
        breakAt = position;
        break;
      }
    }
    if (breakAt > cursor) {
      ranges.push({ start: cursor, end: breakAt });
      cursor = breakAt;
      continue;
    }
    // 2) 硬切：第 maxChars 个可见码点之后；若落在字素簇内部则左移到最近字素簇边界。
    const adjusted = graphemeBoundaryAtOrBefore(boundaries, limit - start);
    if (adjusted <= cursor - start) {
      return { ok: false, reasonCode: "UNSPLITTABLE_GRAPHEME" };
    }
    ranges.push({ start: cursor, end: start + adjusted });
    cursor = start + adjusted;
  }
  return { ok: true, ranges };
}
