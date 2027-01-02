import type { z } from "zod";

import { NO_BODY_TEXT_MESSAGE, WHITESPACE_CODE_POINTS } from "../../src/index";

const WHITESPACE_SET: ReadonlySet<number> = new Set(WHITESPACE_CODE_POINTS);

/** 测试侧独立实现（不经契约内部函数），用于交叉断言契约 superRefine 的可见字符计数。 */
export const visibleCharCount = (text: string): number => {
  let count = 0;
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if (codePoint !== undefined && !WHITESPACE_SET.has(codePoint)) {
      count += 1;
    }
  }
  return count;
};

export const cpLen = (text: string): number => Array.from(text).length;

export const DEFAULT_CHUNK_TEXT = "数据结构研究数据的组织方式。";

export const makeParams = (overrides: any = {}): any => ({
  minChars: 600,
  maxChars: 800,
  overlapChars: 0,
  ...overrides,
});

export const makeBinding = (overrides: any = {}): any => ({
  handoutVersionId: "hv-1",
  structureVersion: 1,
  structureContentHash: "a".repeat(64),
  normalizedBodyDigest: "b".repeat(64),
  algorithmVersion: "split-v1",
  ruleVersions: {
    sentenceBoundary: "sentence-v1",
    visibleChar: "visible-v1",
    grapheme: "grapheme-v1",
    oversizeSplit: "oversize-v1",
    chunkId: "chunkid-v1",
  },
  params: makeParams(),
  ...overrides,
});

export const makePathEntry = (overrides: any = {}): any => ({
  nodeId: "ch-1",
  nodeType: "chapter",
  title: "第一章",
  ...overrides,
});

export const makeChunk = (overrides: any = {}): any => {
  const text: string = overrides.text ?? DEFAULT_CHUNK_TEXT;
  const codePointLength = cpLen(text);
  const charStart: number = overrides.charStart ?? 0;
  const charEnd: number = overrides.charEnd ?? charStart + codePointLength;
  const charCount: number = overrides.charCount ?? visibleCharCount(text);
  const minChars: number = overrides.minChars ?? 600;
  return {
    chunkId: "chk_0123456789abcdef",
    handoutVersionId: "hv-1",
    orderIndex: 1,
    text,
    charStart,
    charEnd,
    charCount,
    chapterBoundaryKind: "node",
    chapterBoundaryNodeId: "ch-1",
    startNodeId: "p-1",
    endNodeId: "p-1",
    startParagraphId: "p-1",
    endParagraphId: "p-1",
    startPath: [
      makePathEntry(),
      makePathEntry({ nodeId: "p-1", nodeType: "paragraph", title: null }),
    ],
    endPath: [
      makePathEntry(),
      makePathEntry({ nodeId: "p-1", nodeType: "paragraph", title: null }),
    ],
    coveredNodeIds: ["ch-1", "p-1"],
    pageStatus: "available",
    pageStart: 1,
    pageEnd: 1,
    pageSpans: [{ page: 1, charStart: 0, charEnd: codePointLength }],
    pageUnavailableReason: null,
    oversizedSplit: false,
    shortChunkReason: charCount < minChars ? "SHORT_CHAPTER" : null,
    prevChunkId: null,
    nextChunkId: null,
    ...overrides,
  };
};

export const makeBelowMinByReason = (overrides: any = {}): any => ({
  SHORT_CHAPTER: 0,
  UNSPLITTABLE_SENTENCE: 0,
  OVERSIZED_SENTENCE_SPLIT: 0,
  ...overrides,
});

export const makeZeroStats = (overrides: any = {}): any => ({
  chunkCount: 0,
  inBudgetCount: 0,
  belowMinCount: 0,
  belowMinByReason: makeBelowMinByReason(),
  oversizedSplitChunkCount: 0,
  emptyChapterCount: 0,
  aboveMaxCount: 0,
  ...overrides,
});

export const makeEmptyResult = (overrides: any = {}): any => ({
  schemaVersion: 1,
  binding: makeBinding(),
  status: "succeeded",
  chunks: [],
  stats: makeZeroStats(),
  notice: { code: "NO_BODY_TEXT", message: NO_BODY_TEXT_MESSAGE },
  ...overrides,
});

export const CHUNK_ONE_ID = "chk_0123456789abcdef";
export const CHUNK_TWO_ID = "chk_fedcba9876543210";

/** 双片段结果夹具：minChars=10 / maxChars=20，两片段均在预算内。 */
export const makeTwoChunkResult = (overrides: any = {}): any => {
  const binding = makeBinding({ params: makeParams({ minChars: 10, maxChars: 20 }) });
  const first = makeChunk({
    chunkId: CHUNK_ONE_ID,
    text: "一二三四五六七八九十",
    charStart: 0,
    charCount: 10,
    orderIndex: 1,
    shortChunkReason: null,
    prevChunkId: null,
    nextChunkId: CHUNK_TWO_ID,
  });
  const second = makeChunk({
    chunkId: CHUNK_TWO_ID,
    text: "甲一二三四五六七八九十",
    charStart: 10,
    charCount: 11,
    orderIndex: 2,
    shortChunkReason: null,
    prevChunkId: CHUNK_ONE_ID,
    nextChunkId: null,
  });
  return {
    schemaVersion: 1,
    binding,
    status: "succeeded",
    chunks: [first, second],
    stats: makeZeroStats({
      chunkCount: 2,
      inBudgetCount: 2,
    }),
    notice: null,
    ...overrides,
  };
};

/** 单短章结果夹具：默认 600/800，默认短文本 < minChars → SHORT_CHAPTER。 */
export const makeShortChunkResult = (overrides: any = {}): any => {
  const chunk = makeChunk();
  return {
    schemaVersion: 1,
    binding: makeBinding(),
    status: "succeeded",
    chunks: [chunk],
    stats: makeZeroStats({
      chunkCount: 1,
      belowMinCount: 1,
      belowMinByReason: makeBelowMinByReason({ SHORT_CHAPTER: 1 }),
    }),
    notice: null,
    ...overrides,
  };
};

export const makeMeta = (overrides: any = {}): any => ({
  ...makeBinding(),
  chunkCount: 2,
  computedAt: "2027-01-02T00:00:00Z",
  durationMs: 12,
  ...overrides,
});

export const makeFile = (overrides: any = {}): any => {
  const binding = makeBinding({ params: makeParams({ minChars: 10, maxChars: 20 }) });
  return {
    schemaVersion: 1,
    binding,
    run: { computedAt: "2027-01-02T00:00:00Z", durationMs: 12 },
    result: makeTwoChunkResult({ binding }),
    ...overrides,
  };
};

export const makeStatus = (overrides: any = {}): any => ({
  status: "current",
  reasons: [],
  meta: makeMeta(),
  ...overrides,
});

/** 期望 schema 校验失败；可选断言 issue path 前缀。 */
export const expectInvalid = (
  schema: z.ZodType,
  value: unknown,
  path?: (string | number)[],
): void => {
  const parsed = schema.safeParse(value);
  if (parsed.success) {
    throw new Error(`expected schema to reject value: ${JSON.stringify(value)}`);
  }
  if (path !== undefined) {
    const matched = parsed.error.issues.some((issue) =>
      path.every((segment, index) => issue.path[index] === segment),
    );
    if (!matched) {
      throw new Error(
        `expected issue path ${JSON.stringify(path)}, got ${JSON.stringify(
          parsed.error.issues.map((issue) => issue.path),
        )}`,
      );
    }
  }
};

/** 期望 schema 校验通过并返回解析结果。 */
export const expectValid = (schema: z.ZodType, value: unknown): any => schema.parse(value);
