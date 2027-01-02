/**
 * 固定长度切分基线 `baseline-fixed-v1`（模块 4 独立编号域 `fchk_`，REQ-M4-001 AC-08 / AC-26 / AC-27）。
 *
 * 规则（与结构感知切分引擎完全独立，不复用其算法 / 编号）：
 * - 按 `visible-v1` 可见字符计数窗口：窗口目标 `chunkSize ∈ {500, 800, 1000}`，重叠固定 `overlapChars = 100`；
 * - 切点先取「第 `chunkSize` 个可见字符之后」的码点下标，再用 `graphemeBoundaryAtOrBefore` 回退到字素簇边界；
 *   若首个字素簇单独超过窗口（切点回退到窗口起点之前），该簇独占一片并前进到簇末尾；
 * - 下一窗口起点 = 上一片末尾回推 `overlapChars` 个可见字符，再对齐字素簇边界（前进 ≥ 1 个可见字符；
 *   片段可见长度 ≤ `overlapChars` 时从片段末尾继续、不重叠）；
 * - 无 `minChars` 下限（末片可短）；允许跨章（`chapterBoundaryKind = "unattached"`），不依赖结构树；
 * - 任何片段至少含 1 个可见字符（契约 `charCount.min(1)`）：窗口间纯空白片段并入相邻片段（前导空白并入
 *   下一片、内部 / 尾部空白并入前一片）；全空白正文无可见内容，返回空片段集；
 * - `text` 为 `normalizedBodyText` 的精确码点切片 `[charStart, charEnd)`；页码复用模块 2 `computePageSpans`；
 * - `chunkId = "fchk_" + sha256Hex(canonicalJson({ v: "baseline-fixed-v1", handoutVersionId, chunkSize, overlapChars, text, occurrence })).slice(0, 16)`，
 *   `occurrence` = 同一讲义版本 / 同参数 / 同文本按阅读顺序从 1 起的出现序号；碰撞按阅读顺序追加 `_2`、`_3`…。
 *
 * 输出形状与契约 `fixedLengthChunkSchema` / `fixedLengthChunkingResultSchema` 严格一致。
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

import type {
  FixedLengthChunk,
  FixedLengthChunkingResult,
  NormalizedParagraph,
} from "@handout/contracts";

import { sha256Hex } from "../citation/sha256.ts";
import {
  FIXED_LENGTH_OVERLAP_CHARS,
  FIXED_LENGTH_SPLIT_VERSION,
  isFixedLengthChunkSize,
  type FixedLengthChunkSize,
} from "../config/split.ts";
import { canonicalJson } from "../structure/canonicalize.ts";
import { codePoints, codePointLength } from "../text/code-point.ts";
import { graphemeBoundariesFromCodes, graphemeBoundaryAtOrBefore } from "../text/grapheme.ts";
import { isWhitespaceCodePoint, toCodePointValues } from "../text/visible-chars.ts";
import { computePageSpans } from "./page-spans.ts";

export type { FixedLengthChunk, FixedLengthChunkingResult };

export interface SplitFixedLengthInput {
  handoutVersionId: string;
  /** 规范化正文（码点坐标、与 `paragraphs` 的 charStart / charEnd 同一坐标系）。 */
  normalizedBodyText: string;
  paragraphs: readonly NormalizedParagraph[];
  chunkSize: FixedLengthChunkSize;
  /** 固定 100；缺省 100。 */
  overlapChars?: number;
}

export interface FixedLengthChunkIdSeed {
  handoutVersionId: string;
  chunkSize: FixedLengthChunkSize;
  overlapChars: number;
  text: string;
  occurrence: number;
}

/** 计算固定长度基线片段编号基础值（`fchk_` + 16 位小写 hex，不含碰撞后缀）。 */
export function computeFixedLengthChunkIdBase(seed: FixedLengthChunkIdSeed): string {
  const preimage = canonicalJson({
    v: FIXED_LENGTH_SPLIT_VERSION,
    handoutVersionId: seed.handoutVersionId,
    chunkSize: seed.chunkSize,
    overlapChars: seed.overlapChars,
    text: seed.text,
    occurrence: seed.occurrence,
  });
  return `fchk_${sha256Hex(preimage).slice(0, 16)}`;
}

/** 返回严格大于 `index` 的下一个字素簇边界（`boundaries` 升序、末项为总码点数）。 */
function nextBoundaryAfter(boundaries: readonly number[], index: number): number {
  let low = 0;
  let high = boundaries.length - 1;
  let result = boundaries[high] ?? 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const boundary = boundaries[mid];
    if (boundary === undefined) {
      break;
    }
    if (boundary > index) {
      result = boundary;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return result;
}

function assertSplitInput(input: SplitFixedLengthInput, overlapChars: number): void {
  if (!isFixedLengthChunkSize(input.chunkSize)) {
    throw new RangeError("splitFixedLength: chunkSize must be one of 500, 800, 1000");
  }
  if (overlapChars !== FIXED_LENGTH_OVERLAP_CHARS) {
    throw new RangeError(
      `splitFixedLength: overlapChars must be ${String(FIXED_LENGTH_OVERLAP_CHARS)}`,
    );
  }
}

interface DraftChunk {
  charStart: number;
  charEnd: number;
  text: string;
  charCount: number;
}

/**
 * 固定长度基线切分（纯确定性）。
 */
export function splitFixedLength(input: SplitFixedLengthInput): FixedLengthChunkingResult {
  const requestedOverlap = input.overlapChars ?? FIXED_LENGTH_OVERLAP_CHARS;
  assertSplitInput(input, requestedOverlap);
  const overlapChars = FIXED_LENGTH_OVERLAP_CHARS;
  const { handoutVersionId, normalizedBodyText, paragraphs, chunkSize } = input;

  const baseResult = {
    algorithmVersion: FIXED_LENGTH_SPLIT_VERSION,
    handoutVersionId,
    chunkSize,
    overlapChars,
  } as const;

  if (normalizedBodyText.length === 0) {
    return { ...baseResult, chunks: [] };
  }
  if (paragraphs.length === 0) {
    throw new RangeError("splitFixedLength: paragraphs must cover non-empty normalizedBodyText");
  }

  const characters = codePoints(normalizedBodyText);
  const total = codePointLength(normalizedBodyText);
  const codePointValues = toCodePointValues(normalizedBodyText);
  const boundaries = graphemeBoundariesFromCodes(codePointValues);

  // visiblePrefix[i] = 码点区间 [0, i) 的可见字符数；O(1) 计算区间可见长度。
  const visiblePrefix = new Int32Array(total + 1);
  for (let index = 0; index < total; index += 1) {
    const codePoint = codePointValues[index] ?? 0;
    visiblePrefix[index + 1] =
      (visiblePrefix[index] ?? 0) + (isWhitespaceCodePoint(codePoint) ? 0 : 1);
  }
  const visibleInRange = (start: number, end: number): number =>
    (visiblePrefix[end] ?? 0) - (visiblePrefix[start] ?? 0);

  if (visibleInRange(0, total) === 0) {
    // 全空白正文无可构成片段（契约要求 charCount >= 1）；无可见内容 → 空片段集。
    return { ...baseResult, chunks: [] };
  }

  const rawDrafts: DraftChunk[] = [];
  const sliceText = (start: number, end: number): string => characters.slice(start, end).join("");

  let windowStart = 0;
  while (windowStart < total) {
    // 1) 找到第 chunkSize 个可见字符之后的下标（若剩余可见字符不足，切到正文末尾）。
    let remaining = chunkSize;
    let cursor = windowStart;
    while (cursor < total && remaining > 0) {
      const codePoint = codePointValues[cursor] ?? 0;
      if (!isWhitespaceCodePoint(codePoint)) {
        remaining -= 1;
      }
      cursor += 1;
    }

    let windowEnd: number;
    if (remaining > 0) {
      windowEnd = total;
    } else {
      const rawEnd = cursor;
      let alignedEnd = graphemeBoundaryAtOrBefore(boundaries, rawEnd);
      if (alignedEnd <= windowStart) {
        // 首个字素簇单独超过窗口：该簇独占一片并前进到簇末尾。
        alignedEnd = nextBoundaryAfter(boundaries, windowStart);
      }
      windowEnd = alignedEnd;
    }

    rawDrafts.push({
      charStart: windowStart,
      charEnd: windowEnd,
      text: sliceText(windowStart, windowEnd),
      charCount: visibleInRange(windowStart, windowEnd),
    });

    if (windowEnd >= total) {
      break;
    }

    // 2) 下一窗口起点 = 末尾回推 overlapChars 个可见字符，再对齐字素簇边界。
    const chunkVisible = visibleInRange(windowStart, windowEnd);
    let nextStart: number;
    if (chunkVisible <= overlapChars) {
      // 片段可见长度 ≤ overlap：从片段末尾继续、不重叠。
      nextStart = windowEnd;
    } else {
      let needed = overlapChars;
      let backIndex = windowEnd;
      while (backIndex > windowStart && needed > 0) {
        backIndex -= 1;
        const codePoint = codePointValues[backIndex] ?? 0;
        if (!isWhitespaceCodePoint(codePoint)) {
          needed -= 1;
        }
      }
      let alignedStart = graphemeBoundaryAtOrBefore(boundaries, backIndex);
      if (alignedStart <= windowStart) {
        // 保证前进 ≥ 1 个可见字符：退到窗口起点之后的第一个字素簇边界，且不越过片段末尾。
        alignedStart = nextBoundaryAfter(boundaries, windowStart);
        if (alignedStart > windowEnd) {
          alignedStart = windowEnd;
        }
      }
      nextStart = alignedStart;
    }
    if (nextStart <= windowStart) {
      nextStart = windowEnd;
    }
    windowStart = nextStart;
  }

  // 3) 合并纯空白片段，保证每片 charCount >= 1：前导空白并入后一片；内部 / 尾部空白并入前一片。
  const drafts: DraftChunk[] = [];
  let leadingWhitespace: DraftChunk | undefined;
  for (const draft of rawDrafts) {
    if (draft.charCount === 0) {
      const previous = drafts[drafts.length - 1];
      if (previous === undefined) {
        leadingWhitespace = draft;
      } else {
        previous.charEnd = draft.charEnd;
        previous.text = sliceText(previous.charStart, previous.charEnd);
      }
      continue;
    }
    if (leadingWhitespace !== undefined) {
      const charStart = leadingWhitespace.charStart;
      drafts.push({
        charStart,
        charEnd: draft.charEnd,
        text: sliceText(charStart, draft.charEnd),
        charCount: visibleInRange(charStart, draft.charEnd),
      });
      leadingWhitespace = undefined;
    } else {
      drafts.push({ ...draft });
    }
  }

  // 4) 稳定编号（fchk_ 独立编号域 + occurrence + 确定性碰撞后缀）。
  const occurrenceByText = new Map<string, number>();
  const usedIds = new Set<string>();
  const chunkIds: string[] = [];
  for (const draft of drafts) {
    const occurrence = (occurrenceByText.get(draft.text) ?? 0) + 1;
    occurrenceByText.set(draft.text, occurrence);
    const baseId = computeFixedLengthChunkIdBase({
      handoutVersionId,
      chunkSize,
      overlapChars,
      text: draft.text,
      occurrence,
    });
    let chunkId = baseId;
    if (usedIds.has(chunkId)) {
      let suffix = 2;
      while (usedIds.has(`${baseId}_${suffix}`)) {
        suffix += 1;
      }
      chunkId = `${baseId}_${suffix}`;
    }
    usedIds.add(chunkId);
    chunkIds.push(chunkId);
  }

  // 5) 组装片段（页码复用 `computePageSpans`；段落游标随阅读顺序单调前进）。
  let startParagraphIndex = 0;
  let endParagraphIndex = 0;
  const chunks: FixedLengthChunk[] = drafts.map((draft, index) => {
    while (
      startParagraphIndex + 1 < paragraphs.length &&
      (paragraphs[startParagraphIndex + 1]?.charStart ?? Number.POSITIVE_INFINITY) <=
        draft.charStart
    ) {
      startParagraphIndex += 1;
    }
    if (
      (paragraphs[startParagraphIndex]?.charStart ?? Number.POSITIVE_INFINITY) > draft.charStart
    ) {
      throw new RangeError("splitFixedLength: paragraphs do not cover chunk start");
    }
    if (endParagraphIndex < startParagraphIndex) {
      endParagraphIndex = startParagraphIndex;
    }
    while (
      endParagraphIndex < paragraphs.length &&
      (paragraphs[endParagraphIndex]?.charEnd ?? -1) < draft.charEnd
    ) {
      endParagraphIndex += 1;
    }
    if (endParagraphIndex >= paragraphs.length) {
      throw new RangeError("splitFixedLength: paragraphs do not cover chunk end");
    }
    const pageInfo = computePageSpans({
      paragraphs,
      startParagraphIndex,
      endParagraphIndex,
      charStart: draft.charStart,
      charEnd: draft.charEnd,
    });
    return {
      chunkId: chunkIds[index] as string,
      handoutVersionId,
      orderIndex: index + 1,
      text: draft.text,
      charStart: draft.charStart,
      charEnd: draft.charEnd,
      charCount: draft.charCount,
      chapterBoundaryKind: "unattached",
      pageStatus: pageInfo.pageStatus,
      pageStart: pageInfo.pageStart,
      pageEnd: pageInfo.pageEnd,
      pageSpans: pageInfo.pageSpans,
      pageUnavailableReason: pageInfo.pageUnavailableReason,
      prevChunkId: index === 0 ? null : (chunkIds[index - 1] ?? null),
      nextChunkId: index === drafts.length - 1 ? null : (chunkIds[index + 1] ?? null),
    };
  });

  return { ...baseResult, chunks };
}
