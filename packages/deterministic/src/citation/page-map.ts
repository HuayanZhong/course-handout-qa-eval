/**
 * 引用页码映射 —— 纯确定性实现（架构师 C5-5）。
 * `expectedPage` = 引用原文起始字符偏移所在页；跨页引用以起始页为准（允许跨页，只认起始页）。
 * 依赖片段逐页字符区间 `page_spans: [{ page, charStart, charEnd }]`（相对片段文本，半开区间 [start, end)）。
 */

export interface PageSpan {
  page: number;
  charStart: number;
  charEnd: number;
}

export interface ResolvedCitedPage {
  /** 片段起始页（所有 page_spans 的最小 page）。 */
  chunkPageStart: number;
  /** 片段结束页（所有 page_spans 的最大 page）。 */
  chunkPageEnd: number;
  /** 起始字符偏移所在页。 */
  expectedPage: number;
}

export interface ResolveCitedPageInput {
  pageSpans: readonly PageSpan[];
  charStart: number;
}

function comparePageSpans(left: PageSpan, right: PageSpan): number {
  if (left.charStart !== right.charStart) {
    return left.charStart - right.charStart;
  }
  if (left.page !== right.page) {
    return left.page - right.page;
  }
  return left.charEnd - right.charEnd;
}

/**
 * 解析引用起始偏移对应的讲义页码；`pageSpans` 为空时返回 `null`（无法验证页码）。
 */
export function resolveCitedPage(input: ResolveCitedPageInput): ResolvedCitedPage | null {
  if (input.pageSpans.length === 0) {
    return null;
  }
  const spans = [...input.pageSpans].sort(comparePageSpans);
  let chunkPageStart = Number.POSITIVE_INFINITY;
  let chunkPageEnd = Number.NEGATIVE_INFINITY;
  for (const span of spans) {
    if (span.page < chunkPageStart) {
      chunkPageStart = span.page;
    }
    if (span.page > chunkPageEnd) {
      chunkPageEnd = span.page;
    }
  }

  const offset = input.charStart;
  for (const span of spans) {
    if (offset >= span.charStart && offset < span.charEnd) {
      return { chunkPageStart, chunkPageEnd, expectedPage: span.page };
    }
  }
  // 边界 / 间隙兜底：取起始偏移不大于 offset 的最后一个区间（相邻页边界归后一页已在上面命中）；
  // 若 offset 小于所有区间起点，则归首个区间的页。
  let fallback: PageSpan | undefined;
  for (const span of spans) {
    if (span.charStart <= offset) {
      fallback = span;
    }
  }
  const expected = fallback ?? (spans[0] as PageSpan);
  return { chunkPageStart, chunkPageEnd, expectedPage: expected.page };
}
