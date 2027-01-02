import { describe, expect, it } from "vitest";

import {
  evaluationBatchChunkIdSchema,
  evaluationBatchChunkMetaSchema,
  evaluationBatchChunkSchema,
  fixedLengthChunkIdSchema,
  fixedLengthChunkSchema,
  fixedLengthChunkingResultSchema,
  FIXED_LENGTH_OVERLAP_CHARS,
  FIXED_LENGTH_SPLIT_VERSION,
} from "../../src/index";
import {
  FIXED_CHUNK_ID,
  HASH_E,
  STRUCTURE_CHUNK_ID,
  uuid,
  validChunk,
  validChunkMeta,
} from "./fixtures";

const availableMeta = () =>
  validChunkMeta({
    pageStatus: "available",
    pageStart: 1,
    pageEnd: 1,
    pageSpans: [{ page: 1, charStart: 0, charEnd: 6 }],
    pageUnavailableReason: null,
  });

const validFixedChunk = (overrides: Record<string, unknown> = {}) => ({
  chunkId: FIXED_CHUNK_ID,
  handoutVersionId: uuid(20),
  orderIndex: 1,
  text: "课程讲义正文",
  charStart: 0,
  charEnd: 6,
  charCount: 6,
  chapterBoundaryKind: "unattached",
  pageStatus: "unavailable",
  pageStart: null,
  pageEnd: null,
  pageSpans: null,
  pageUnavailableReason: "PAGE_INFO_UNAVAILABLE",
  prevChunkId: null,
  nextChunkId: null,
  ...overrides,
});

describe("fixedLengthChunkIdSchema / fixedLengthChunkSchema", () => {
  it("accepts fchk_ ids with optional collision suffix and rejects chk_ / malformed ids", () => {
    for (const id of [FIXED_CHUNK_ID, "fchk_0123456789abcdef_2", "fchk_aaaaaaaaaaaaaaaa_10"]) {
      expect(fixedLengthChunkIdSchema.safeParse(id).success).toBe(true);
    }
    for (const id of [
      STRUCTURE_CHUNK_ID,
      "fchk_123",
      "fchk_0123456789ABCDEF",
      "fchk_0123456789abcdef_x",
    ]) {
      expect(fixedLengthChunkIdSchema.safeParse(id).success).toBe(false);
    }
    expect(evaluationBatchChunkIdSchema.safeParse(FIXED_CHUNK_ID).success).toBe(true);
    expect(evaluationBatchChunkIdSchema.safeParse(STRUCTURE_CHUNK_ID).success).toBe(true);
  });

  it("accepts fixed-length chunk and enforces coordinate / visible-char / page invariants", () => {
    const parsed = fixedLengthChunkSchema.parse(validFixedChunk());
    expect(parsed.chapterBoundaryKind).toBe("unattached");
    expect(
      fixedLengthChunkSchema.safeParse(
        validFixedChunk({
          pageStatus: "available",
          pageStart: 1,
          pageEnd: 1,
          pageSpans: [{ page: 1, charStart: 0, charEnd: 6 }],
          pageUnavailableReason: null,
        }),
      ).success,
    ).toBe(true);
    // charEnd - charStart 必须等于码点长度
    expect(fixedLengthChunkSchema.safeParse(validFixedChunk({ charEnd: 7 })).success).toBe(false);
    // visible-v1 可见字符数（空白不计）
    expect(
      fixedLengthChunkSchema.safeParse(
        validFixedChunk({ text: "课程 讲义", charEnd: 5, charCount: 4 }),
      ).success,
    ).toBe(true);
    expect(
      fixedLengthChunkSchema.safeParse(
        validFixedChunk({ text: "课程 讲义", charEnd: 5, charCount: 5 }),
      ).success,
    ).toBe(false);
    expect(
      fixedLengthChunkSchema.safeParse(validFixedChunk({ chunkId: STRUCTURE_CHUNK_ID })).success,
    ).toBe(false);
  });

  it("validates fixed-length chunking result ordering and pointer linkage", () => {
    const ch1 = validFixedChunk();
    const ch2 = validFixedChunk({
      chunkId: "fchk_1111111111111111",
      orderIndex: 2,
      charStart: 3,
      charEnd: 9,
      text: "讲义正文补充",
      prevChunkId: FIXED_CHUNK_ID,
      nextChunkId: null,
    });
    const result = {
      algorithmVersion: FIXED_LENGTH_SPLIT_VERSION,
      handoutVersionId: uuid(20),
      chunkSize: 800,
      overlapChars: FIXED_LENGTH_OVERLAP_CHARS,
      chunks: [{ ...ch1, nextChunkId: ch2.chunkId }, ch2],
    };
    expect(fixedLengthChunkingResultSchema.parse(result).chunks).toHaveLength(2);

    expect(
      fixedLengthChunkingResultSchema.safeParse({
        ...result,
        chunks: [ch1, ch2],
      }).success,
    ).toBe(false);
    expect(
      fixedLengthChunkingResultSchema.safeParse({
        ...result,
        chunks: [
          { ...ch1, nextChunkId: ch2.chunkId },
          { ...ch2, orderIndex: 3 },
        ],
      }).success,
    ).toBe(false);
    expect(
      fixedLengthChunkingResultSchema.safeParse({
        ...result,
        chunks: [
          { ...ch1, nextChunkId: ch2.chunkId },
          { ...ch2, prevChunkId: null },
        ],
      }).success,
    ).toBe(false);
  });
});

const STRUCTURE_CHUNK_ID_LOCAL = STRUCTURE_CHUNK_ID;
const structureAwareMeta = (overrides: Record<string, unknown> = {}) =>
  validChunkMeta({
    structureVersion: 2,
    structureContentHash: HASH_E,
    ruleVersions: {
      sentenceBoundary: "sentence-v1",
      visibleChar: "visible-v1",
      grapheme: "grapheme-v1",
      oversizeSplit: "oversize-v1",
      chunkId: "chunkid-v1",
    },
    startNodeId: uuid(70),
    endNodeId: uuid(70),
    startParagraphId: uuid(70),
    endParagraphId: uuid(70),
    chapterBoundaryKind: "node",
    chapterBoundaryNodeId: uuid(70),
    chapterId: uuid(71),
    sectionId: uuid(72),
    subsectionId: uuid(73),
    pageStatus: "available",
    pageStart: 1,
    pageEnd: 1,
    pageSpans: [{ page: 1, charStart: 0, charEnd: 6 }],
    pageUnavailableReason: null,
    startPath: [
      { nodeId: uuid(70), nodeType: "chapter", title: "第一章" },
      { nodeId: uuid(70), nodeType: "paragraph", title: null },
    ],
    endPath: [
      { nodeId: uuid(70), nodeType: "chapter", title: "第一章" },
      { nodeId: uuid(70), nodeType: "paragraph", title: null },
    ],
    ...overrides,
  });

const structureAwareChunk = (metaOverrides: Record<string, unknown> = {}) =>
  validChunk({
    chunkId: STRUCTURE_CHUNK_ID_LOCAL,
    splitMode: "structure_aware",
    algorithmVersion: "split-v1",
    chunkMeta: structureAwareMeta(metaOverrides),
  });

describe("evaluationBatchChunkSchema（回归确认）", () => {
  it("accepts fixed_length chunk with fchk_/baseline-fixed-v1 and structure_aware with chk_/split-v1", () => {
    expect(evaluationBatchChunkSchema.parse(validChunk()).splitMode).toBe("fixed_length");
    expect(evaluationBatchChunkSchema.safeParse(structureAwareChunk()).success).toBe(true);
  });

  it("requires structure path on structure_aware and forbids it on fixed_length (blocking 2)", () => {
    const withoutPaths = { ...(structureAwareMeta() as Record<string, unknown>) };
    delete withoutPaths.startPath;
    delete withoutPaths.endPath;
    expect(
      evaluationBatchChunkSchema.safeParse(
        validChunk({
          chunkId: STRUCTURE_CHUNK_ID_LOCAL,
          splitMode: "structure_aware",
          algorithmVersion: "split-v1",
          chunkMeta: withoutPaths,
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchChunkSchema.safeParse(structureAwareChunk({ startPath: [] })).success,
    ).toBe(false);
    expect(
      evaluationBatchChunkSchema.safeParse(
        structureAwareChunk({
          startPath: [
            { nodeId: uuid(74), nodeType: "chapter", title: "第一章" },
            { nodeId: uuid(70), nodeType: "paragraph", title: null },
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchChunkSchema.safeParse(
        validChunk({
          chunkMeta: validChunkMeta({
            startPath: [{ nodeId: uuid(70), nodeType: "paragraph", title: null }],
          }),
        }),
      ).success,
    ).toBe(false);
  });

  it("narrows ruleVersions by splitMode and rejects arbitrary keys (blocking 2)", () => {
    expect(
      evaluationBatchChunkSchema.safeParse(
        structureAwareChunk({
          ruleVersions: { visibleChar: "visible-v1", grapheme: "grapheme-v1" },
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchChunkSchema.safeParse(
        validChunk({
          chunkMeta: validChunkMeta({
            ruleVersions: {
              sentenceBoundary: "sentence-v1",
              visibleChar: "visible-v1",
              grapheme: "grapheme-v1",
              oversizeSplit: "oversize-v1",
              chunkId: "chunkid-v1",
            },
          }),
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchChunkMetaSchema.safeParse(
        validChunkMeta({ ruleVersions: { arbitrary: "rule-v1" } }),
      ).success,
    ).toBe(false);
  });

  it("rejects mode / algorithmVersion / chunkId domain mismatches", () => {
    expect(
      evaluationBatchChunkSchema.safeParse(validChunk({ chunkId: STRUCTURE_CHUNK_ID })).success,
    ).toBe(false);
    expect(
      evaluationBatchChunkSchema.safeParse(
        validChunk({ splitMode: "structure_aware", algorithmVersion: "split-v1" }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchChunkSchema.safeParse(validChunk({ algorithmVersion: "split-v1" })).success,
    ).toBe(false);
    expect(
      evaluationBatchChunkSchema.safeParse(validChunk({ indexStatus: "pendingIndex" })).success,
    ).toBe(false);
  });

  it("validates chunkMeta page spans and strictness", () => {
    expect(evaluationBatchChunkMetaSchema.parse(availableMeta()).pageSpans).toHaveLength(1);
    expect(
      evaluationBatchChunkMetaSchema.safeParse(
        validChunkMeta({
          pageStatus: "available",
          pageStart: 1,
          pageEnd: 1,
          pageSpans: [{ page: 1, charStart: 0, charEnd: 6 }],
          pageUnavailableReason: null,
          extra: true,
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchChunkSchema.safeParse(
        validChunk({
          chunkMeta: availableMeta(),
        }),
      ).success,
    ).toBe(true);
    // 末页子区间 charEnd 必须等于片段码点长度
    expect(
      evaluationBatchChunkSchema.safeParse(
        validChunk({
          text: "课程讲义正文",
          charEnd: 6,
          charCount: 6,
          chunkMeta: validChunkMeta({
            pageStatus: "available",
            pageStart: 1,
            pageEnd: 1,
            pageSpans: [{ page: 1, charStart: 0, charEnd: 5 }],
            pageUnavailableReason: null,
          }),
        }),
      ).success,
    ).toBe(false);
  });
});
