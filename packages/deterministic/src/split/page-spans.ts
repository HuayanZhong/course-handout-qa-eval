import type { NormalizedParagraph, PageSegment, PageSpan } from "@handout/contracts";

/**
 * 片段页码定位与跨页映射（模块 2，C-2 / AC-08）。
 *
 * - 页码只继承模块 1 段落 `pageSegments`（绝对码点区间 → 页），切分不重排、不编造页码；
 * - 片段覆盖的任一段落 `pageSegments = null` → 整个片段 `unavailable` + `PAGE_INFO_UNAVAILABLE`；
 * - 段间 `\n` / 空白归属前一段所在页（前段 `charEnd` 延伸到后段 `charStart`）；
 * - 输出 `pageSpans` 为**片段内**码点偏移 `[0, codePointLength(text))`，按页升序连续覆盖。
 *
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

export interface PageSpanInput {
  paragraphs: readonly NormalizedParagraph[];
  /** 片段起始段落（在 `paragraphs` 中的下标，含）。 */
  startParagraphIndex: number;
  /** 片段结束段落（在 `paragraphs` 中的下标，含）。 */
  endParagraphIndex: number;
  /** 片段在 `normalizedBodyText` 中的码点起止（左闭右开）。 */
  charStart: number;
  charEnd: number;
}

export interface PageSpanOutput {
  pageStatus: "available" | "unavailable";
  pageStart: number | null;
  pageEnd: number | null;
  pageSpans: PageSpan[] | null;
  pageUnavailableReason: "PAGE_INFO_UNAVAILABLE" | null;
}

interface AbsolutePiece {
  page: number;
  start: number;
  end: number;
}

function appendPiece(pieces: AbsolutePiece[], page: number, start: number, end: number): void {
  if (end <= start) {
    return;
  }
  const last = pieces[pieces.length - 1];
  if (last !== undefined && last.page === page && last.end === start) {
    last.end = end;
    return;
  }
  pieces.push({ page, start, end });
}

export function computePageSpans(input: PageSpanInput): PageSpanOutput {
  const { paragraphs, startParagraphIndex, endParagraphIndex, charStart, charEnd } = input;
  const covered = paragraphs.slice(startParagraphIndex, endParagraphIndex + 1);
  if (covered.length !== endParagraphIndex - startParagraphIndex + 1) {
    throw new RangeError(
      `computePageSpans: paragraph range ${String(startParagraphIndex)}..${String(endParagraphIndex)} out of range`,
    );
  }
  if (covered.some((paragraph) => paragraph.pageSegments === null)) {
    return {
      pageStatus: "unavailable",
      pageStart: null,
      pageEnd: null,
      pageSpans: null,
      pageUnavailableReason: "PAGE_INFO_UNAVAILABLE",
    };
  }
  const entries = covered.map((paragraph) => ({
    paragraph,
    segments: paragraph.pageSegments as PageSegment[],
  }));
  const pieces: AbsolutePiece[] = [];
  for (const [offset, { paragraph, segments }] of entries.entries()) {
    for (const segment of segments) {
      const clippedStart = Math.max(segment.charStart, charStart);
      const clippedEnd = Math.min(segment.charEnd, charEnd);
      if (clippedStart < clippedEnd) {
        appendPiece(pieces, segment.page, clippedStart, clippedEnd);
      }
    }
    const next = entries[offset + 1]?.paragraph;
    if (next !== undefined) {
      // 段落分隔符（`\n`）与段间空白归属前一段最后一页：前段 charEnd 延伸到后段 charStart。
      const lastSegment = segments[segments.length - 1];
      if (lastSegment !== undefined) {
        const gapStart = Math.max(paragraph.charEnd, charStart);
        const gapEnd = Math.min(next.charStart, charEnd);
        if (gapStart < gapEnd) {
          appendPiece(pieces, lastSegment.page, gapStart, gapEnd);
        }
      }
    }
  }
  const first = pieces[0];
  const last = pieces[pieces.length - 1];
  if (
    first === undefined ||
    last === undefined ||
    first.start !== charStart ||
    last.end !== charEnd
  ) {
    throw new Error("computePageSpans: pageSegments do not cover chunk range");
  }
  for (let index = 1; index < pieces.length; index += 1) {
    const previous = pieces[index - 1];
    const current = pieces[index];
    if (
      previous === undefined ||
      current === undefined ||
      previous.end !== current.start ||
      current.page < previous.page
    ) {
      throw new Error("computePageSpans: pageSegments are not continuous or non-decreasing");
    }
  }
  const pageSpans: PageSpan[] = pieces.map((piece) => ({
    page: piece.page,
    charStart: piece.start - charStart,
    charEnd: piece.end - charStart,
  }));
  return {
    pageStatus: "available",
    pageStart: first.page,
    pageEnd: last.page,
    pageSpans,
    pageUnavailableReason: null,
  };
}
