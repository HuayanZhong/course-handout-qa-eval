import {
  appErrorSchema,
  CHUNK_BOUNDARY_UNATTACHED,
  CHUNK_ID_REGEX,
  chunkingResultSchema,
  NO_BODY_TEXT_MESSAGE,
  type ChunkingParams,
  type ChunkingResult,
  type AppError,
} from "@handout/contracts";
import { expect } from "vitest";

import {
  CHUNK_RULE_VERSIONS,
  DEFAULT_CHUNKING_PARAMS,
  SPLIT_ALGORITHM_VERSION,
  type ChunkHandoutOutcome,
} from "../../../src/index.ts";
import { codePointLength, sliceByCodePoint } from "../../../src/text/code-point.ts";
import { isWhitespaceCodePoint, visibleCharCount } from "../../../src/text/visible-chars.ts";
import type { BuiltFixture } from "./builder.ts";

/** 断言 `chunkHandout` 成功并返回 `ChunkingResult`。 */
export function unwrapOk(outcome: ChunkHandoutOutcome): ChunkingResult {
  if (!outcome.ok) {
    throw new Error(`expected ok outcome, got error: ${JSON.stringify(outcome.error)}`);
  }
  return outcome.result;
}

/** 断言 `chunkHandout` 失败并返回通过 `appErrorSchema` 校验的统一错误信封 `AppError`。 */
export function unwrapError(outcome: ChunkHandoutOutcome): AppError {
  if (outcome.ok) {
    throw new Error("expected error outcome, got ok");
  }
  const parsed = appErrorSchema.safeParse(outcome.error);
  if (!parsed.success) {
    throw new Error(`appErrorSchema validation failed: ${JSON.stringify(parsed.error.issues)}`);
  }
  return outcome.error;
}

/** 深拷贝 JSON 值（用于构造不可变夹具的负例副本）。 */
export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function visibleSequence(text: string): number[] {
  const sequence: number[] = [];
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if (codePoint !== undefined && !isWhitespaceCodePoint(codePoint)) {
      sequence.push(codePoint);
    }
  }
  return sequence;
}

/**
 * 对一次成功切分结果断言模块 2 契约不变量（AC-02 / 03 / 07 / 08 / 09 / 10 / 13 的通用部分）。
 */
export function assertChunkInvariants(
  fixture: BuiltFixture,
  result: ChunkingResult,
  expectedParams?: ChunkingParams,
): void {
  const parsed = chunkingResultSchema.safeParse(result);
  if (!parsed.success) {
    throw new Error(
      `chunkingResultSchema validation failed: ${JSON.stringify(parsed.error.issues)}`,
    );
  }

  const body = fixture.paragraphSequence.normalizedBodyText;
  const bodyLength = codePointLength(body);
  const params = expectedParams ?? { ...DEFAULT_CHUNKING_PARAMS };

  expect(result.schemaVersion).toBe(1);
  expect(result.status).toBe("succeeded");
  expect(result.binding.handoutVersionId).toBe(fixture.handoutVersionId);
  expect(result.binding.structureVersion).toBe(fixture.structureTree.structureVersion);
  expect(result.binding.structureContentHash).toBe(fixture.structureContentHash);
  expect(result.binding.params).toEqual(params);
  expect(result.binding.algorithmVersion).toBe(SPLIT_ALGORITHM_VERSION);
  expect(result.binding.ruleVersions).toEqual({ ...CHUNK_RULE_VERSIONS });

  const chunkIds = new Set<string>();
  let previousEnd = -1;
  let inBudget = 0;
  let belowMin = 0;
  let oversizedChunk = 0;
  const belowByReason = {
    SHORT_CHAPTER: 0,
    UNSPLITTABLE_SENTENCE: 0,
    OVERSIZED_SENTENCE_SPLIT: 0,
  };

  result.chunks.forEach((chunk, index) => {
    expect(chunk.orderIndex).toBe(index + 1);
    expect(chunk.handoutVersionId).toBe(result.binding.handoutVersionId);
    expect(CHUNK_ID_REGEX.test(chunk.chunkId)).toBe(true);
    expect(chunkIds.has(chunk.chunkId)).toBe(false);
    chunkIds.add(chunk.chunkId);

    // AC-07 码点区间与正文
    expect(chunk.charStart).toBeGreaterThanOrEqual(0);
    expect(chunk.charEnd).toBeGreaterThan(chunk.charStart);
    expect(chunk.charEnd).toBeLessThanOrEqual(bodyLength);
    expect(sliceByCodePoint(body, chunk.charStart, chunk.charEnd)).toBe(chunk.text);
    expect(chunk.charEnd - chunk.charStart).toBe(codePointLength(chunk.text));
    expect(chunk.charCount).toBe(visibleCharCount(chunk.text));
    expect(chunk.charCount).toBeGreaterThanOrEqual(1);
    expect(chunk.charCount).toBeLessThanOrEqual(params.maxChars);
    expect(chunk.charStart).toBeGreaterThanOrEqual(previousEnd);
    previousEnd = chunk.charEnd;

    // 边界组一致性
    if (chunk.chapterBoundaryKind === "unattached") {
      expect(chunk.chapterBoundaryNodeId).toBe(CHUNK_BOUNDARY_UNATTACHED);
    } else {
      expect(chunk.chapterBoundaryNodeId).not.toBe(CHUNK_BOUNDARY_UNATTACHED);
    }
    expect(chunk.startNodeId).toBe(chunk.startParagraphId);
    expect(chunk.endNodeId).toBe(chunk.endParagraphId);
    expect(chunk.startPath[chunk.startPath.length - 1]?.nodeId).toBe(chunk.startParagraphId);
    expect(chunk.endPath[chunk.endPath.length - 1]?.nodeId).toBe(chunk.endParagraphId);

    // 页码映射
    if (chunk.pageStatus === "available") {
      expect(chunk.pageStart).not.toBeNull();
      expect(chunk.pageEnd).not.toBeNull();
      expect(chunk.pageSpans).not.toBeNull();
      expect(chunk.pageUnavailableReason).toBeNull();
      if (chunk.pageStart !== null && chunk.pageEnd !== null && chunk.pageSpans !== null) {
        expect(chunk.pageStart).toBeLessThanOrEqual(chunk.pageEnd);
        expect(chunk.pageSpans[0]?.charStart).toBe(0);
        expect(chunk.pageSpans[0]?.page).toBe(chunk.pageStart);
        let cursor = 0;
        for (const span of chunk.pageSpans) {
          expect(span.charStart).toBe(cursor);
          expect(span.charEnd).toBeGreaterThan(span.charStart);
          cursor = span.charEnd;
        }
        expect(cursor).toBe(codePointLength(chunk.text));
        expect(chunk.pageSpans[chunk.pageSpans.length - 1]?.page).toBe(chunk.pageEnd);
      }
    } else {
      expect(chunk.pageStart).toBeNull();
      expect(chunk.pageEnd).toBeNull();
      expect(chunk.pageSpans).toBeNull();
      expect(chunk.pageUnavailableReason).toBe("PAGE_INFO_UNAVAILABLE");
    }

    // 统计与原因
    if (chunk.charCount >= params.minChars) {
      expect(chunk.shortChunkReason).toBeNull();
      inBudget += 1;
    } else {
      expect(chunk.shortChunkReason).not.toBeNull();
      belowMin += 1;
      if (chunk.shortChunkReason !== null) {
        belowByReason[chunk.shortChunkReason] += 1;
      }
    }
    if (chunk.oversizedSplit) {
      oversizedChunk += 1;
    }
    if (
      chunk.shortChunkReason === "SHORT_CHAPTER" ||
      chunk.shortChunkReason === "UNSPLITTABLE_SENTENCE"
    ) {
      expect(chunk.oversizedSplit).toBe(false);
    }
    if (chunk.shortChunkReason === "OVERSIZED_SENTENCE_SPLIT") {
      expect(chunk.oversizedSplit).toBe(true);
    }

    // 指针链
    if (index === 0) {
      expect(chunk.prevChunkId).toBeNull();
    } else {
      expect(chunk.prevChunkId).toBe(result.chunks[index - 1]?.chunkId);
    }
    if (index === result.chunks.length - 1) {
      expect(chunk.nextChunkId).toBeNull();
    } else {
      expect(chunk.nextChunkId).toBe(result.chunks[index + 1]?.chunkId);
    }
  });

  // AC-02：全部片段可见字符并集与正文逐字符一致（无遗漏、无重复）
  expect(result.chunks.flatMap((chunk) => visibleSequence(chunk.text))).toEqual(
    visibleSequence(body),
  );

  // 统计一致
  expect(result.stats).toEqual({
    chunkCount: result.chunks.length,
    inBudgetCount: inBudget,
    belowMinCount: belowMin,
    belowMinByReason: belowByReason,
    oversizedSplitChunkCount: oversizedChunk,
    emptyChapterCount: result.stats.emptyChapterCount,
    aboveMaxCount: 0,
  });

  if (result.chunks.length === 0) {
    expect(result.notice).toEqual({
      code: "NO_BODY_TEXT",
      message: NO_BODY_TEXT_MESSAGE,
    });
  } else {
    expect(result.notice).toBeNull();
  }
}
