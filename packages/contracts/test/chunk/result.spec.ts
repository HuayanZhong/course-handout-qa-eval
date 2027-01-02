/* oxlint-disable vitest/expect-expect -- 断言经 expectInvalid / expectValid 辅助函数执行（校验失败即抛错） */
import { describe, expect, it } from "vitest";

import {
  chunkingBindingSchema,
  chunkingFileSchema,
  chunkingResultSchema,
  chunkingStatusSchema,
  NO_BODY_TEXT_MESSAGE,
} from "../../src/index";
import {
  CHUNK_ONE_ID,
  CHUNK_TWO_ID,
  expectInvalid,
  expectValid,
  makeBelowMinByReason,
  makeBinding,
  makeChunk,
  makeEmptyResult,
  makeFile,
  makeMeta,
  makeParams,
  makeShortChunkResult,
  makeStatus,
  makeTwoChunkResult,
  makeZeroStats,
} from "./fixtures";

describe("chunkingBindingSchema", () => {
  it("accepts a complete binding snapshot", () => {
    const parsed = chunkingBindingSchema.parse(makeBinding());
    expect(parsed.algorithmVersion).toBe("split-v1");
    expect(parsed.ruleVersions).toEqual({
      sentenceBoundary: "sentence-v1",
      visibleChar: "visible-v1",
      grapheme: "grapheme-v1",
      oversizeSplit: "oversize-v1",
      chunkId: "chunkid-v1",
    });
    expect(parsed.params).toEqual({ minChars: 600, maxChars: 800, overlapChars: 0 });
  });

  it("rejects unknown versions, bad hashes and incomplete params", () => {
    expectInvalid(chunkingBindingSchema, makeBinding({ algorithmVersion: "split-v2" }));
    expectInvalid(
      chunkingBindingSchema,
      makeBinding({
        ruleVersions: {
          ...makeBinding().ruleVersions,
          sentenceBoundary: "sentence-v2",
        },
      }),
    );
    expectInvalid(chunkingBindingSchema, makeBinding({ structureContentHash: "A".repeat(64) }));
    expectInvalid(chunkingBindingSchema, makeBinding({ normalizedBodyDigest: "abc" }));
    expectInvalid(
      chunkingBindingSchema,
      makeBinding({ params: { minChars: 600, maxChars: 800 } }), // overlapChars 无默认值
    );
    expectInvalid(
      chunkingBindingSchema,
      makeBinding({ params: makeParams({ minChars: 900, maxChars: 800 }) }),
    );
    expectInvalid(chunkingBindingSchema, makeBinding({ structureVersion: 0 }));
    expectInvalid(chunkingBindingSchema, { ...makeBinding(), extra: true });
  });
});

describe("chunkingResultSchema", () => {
  it("accepts the empty-result NO_BODY_TEXT branch", () => {
    const parsed = chunkingResultSchema.parse(makeEmptyResult());
    expect(parsed.chunks).toEqual([]);
    expect(parsed.notice).toEqual({ code: "NO_BODY_TEXT", message: NO_BODY_TEXT_MESSAGE });
    expect(parsed.stats.chunkCount).toBe(0);
  });

  it("accepts linked multi-chunk results and short-chunk results", () => {
    const two = chunkingResultSchema.parse(makeTwoChunkResult());
    expect(two.chunks.map((chunk) => chunk.orderIndex)).toEqual([1, 2]);
    expect(two.chunks[0]!.nextChunkId).toBe(CHUNK_TWO_ID);
    expect(two.chunks[1]!.prevChunkId).toBe(CHUNK_ONE_ID);

    const short = chunkingResultSchema.parse(makeShortChunkResult());
    expect(short.chunks[0]!.shortChunkReason).toBe("SHORT_CHAPTER");
  });

  it("rejects empty chunks without notice and non-empty chunks with notice", () => {
    expectInvalid(chunkingResultSchema, makeEmptyResult({ notice: null }), ["notice"]);
    expectInvalid(
      chunkingResultSchema,
      makeTwoChunkResult({ notice: { code: "NO_BODY_TEXT", message: NO_BODY_TEXT_MESSAGE } }),
      ["notice"],
    );
    expectInvalid(
      chunkingResultSchema,
      makeEmptyResult({ notice: { code: "OTHER", message: "x" } }),
    );
  });

  it("enforces schemaVersion / status literals and top-level shape", () => {
    expectInvalid(chunkingResultSchema, makeEmptyResult({ schemaVersion: 2 }), ["schemaVersion"]);
    expectInvalid(chunkingResultSchema, makeEmptyResult({ status: "failed" }), ["status"]);
    expectInvalid(chunkingResultSchema, { ...makeEmptyResult(), handoutVersionId: "hv-1" });
  });

  it("enforces chunk handoutVersionId consistency", () => {
    const result = makeTwoChunkResult();
    result.chunks[0].handoutVersionId = "hv-other";
    expectInvalid(chunkingResultSchema, result, ["chunks", 0, "handoutVersionId"]);
  });

  it("enforces charCount <= maxChars and shortChunkReason ⇔ charCount < minChars", () => {
    const overMax = makeShortChunkResult();
    overMax.chunks[0] = makeChunk({
      text: "数".repeat(801),
      orderIndex: 1,
      charCount: 801,
      pageSpans: [{ page: 1, charStart: 0, charEnd: 801 }],
      shortChunkReason: null,
    });
    expectInvalid(chunkingResultSchema, overMax, ["chunks", 0, "charCount"]);

    // 短片段的 shortChunkReason 不得为 null
    const shortNull = makeShortChunkResult();
    shortNull.chunks[0].shortChunkReason = null;
    expectInvalid(chunkingResultSchema, shortNull, ["chunks", 0, "shortChunkReason"]);

    // 达标的片段不得带 shortChunkReason
    const inBudgetWithReason = makeTwoChunkResult();
    inBudgetWithReason.chunks[0].shortChunkReason = "SHORT_CHAPTER";
    expectInvalid(chunkingResultSchema, inBudgetWithReason, ["chunks", 0, "shortChunkReason"]);
  });

  it("enforces shortChunkReason / oversizedSplit relationships", () => {
    const shortOversized = makeShortChunkResult();
    shortOversized.chunks[0].oversizedSplit = true;
    expectInvalid(chunkingResultSchema, shortOversized, ["chunks", 0, "oversizedSplit"]);

    const splitNotMarked = makeShortChunkResult();
    splitNotMarked.chunks[0].shortChunkReason = "OVERSIZED_SENTENCE_SPLIT";
    splitNotMarked.stats.belowMinByReason = makeBelowMinByReason({
      OVERSIZED_SENTENCE_SPLIT: 1,
    });
    expectInvalid(chunkingResultSchema, splitNotMarked, ["chunks", 0, "oversizedSplit"]);

    const splitMarked = makeShortChunkResult();
    splitMarked.chunks[0].shortChunkReason = "OVERSIZED_SENTENCE_SPLIT";
    splitMarked.chunks[0].oversizedSplit = true;
    splitMarked.stats.belowMinByReason = makeBelowMinByReason({
      OVERSIZED_SENTENCE_SPLIT: 1,
    });
    splitMarked.stats.oversizedSplitChunkCount = 1;
    expectValid(chunkingResultSchema, splitMarked);
  });

  it("enforces consecutive orderIndex and complete prev/next chain", () => {
    const badOrder = makeTwoChunkResult();
    badOrder.chunks[1].orderIndex = 3;
    expectInvalid(chunkingResultSchema, badOrder, ["chunks", 1, "orderIndex"]);

    const badFirstPrev = makeTwoChunkResult();
    badFirstPrev.chunks[0].prevChunkId = CHUNK_TWO_ID;
    expectInvalid(chunkingResultSchema, badFirstPrev, ["chunks", 0, "prevChunkId"]);

    const badLastNext = makeTwoChunkResult();
    badLastNext.chunks[1].nextChunkId = CHUNK_ONE_ID;
    expectInvalid(chunkingResultSchema, badLastNext, ["chunks", 1, "nextChunkId"]);

    const brokenPrev = makeTwoChunkResult();
    brokenPrev.chunks[1].prevChunkId = "chk_1111111111111111";
    expectInvalid(chunkingResultSchema, brokenPrev, ["chunks", 1, "prevChunkId"]);

    const brokenNext = makeTwoChunkResult();
    brokenNext.chunks[0].nextChunkId = "chk_1111111111111111";
    expectInvalid(chunkingResultSchema, brokenNext, ["chunks", 0, "nextChunkId"]);
  });

  it("enforces chunkId uniqueness within a result", () => {
    const duplicate = makeTwoChunkResult();
    duplicate.chunks[1].chunkId = CHUNK_ONE_ID;
    duplicate.chunks[0].nextChunkId = CHUNK_ONE_ID;
    duplicate.chunks[1].prevChunkId = CHUNK_ONE_ID;
    expectInvalid(chunkingResultSchema, duplicate, ["chunks", 1, "chunkId"]);
  });

  it("enforces stats consistency with chunks", () => {
    const cases: Array<[string, (result: any) => void]> = [
      ["chunkCount", (r) => (r.stats.chunkCount = 3)],
      [
        "inBudgetCount",
        (r) => {
          // 保持 stats 自身算术自洽（inBudget+belowMin=chunkCount、sum=belowMinCount），只与 chunks 不符
          r.stats.inBudgetCount = 1;
          r.stats.belowMinCount = 1;
          r.stats.belowMinByReason.SHORT_CHAPTER = 1;
        },
      ],
      [
        "belowMinCount",
        (r) => {
          r.stats.inBudgetCount = 1;
          r.stats.belowMinCount = 1;
          r.stats.belowMinByReason.SHORT_CHAPTER = 1;
        },
      ],
      ["belowMinByReason", (r) => (r.stats.belowMinByReason.SHORT_CHAPTER = 1)],
      ["oversizedSplitChunkCount", (r) => (r.stats.oversizedSplitChunkCount = 1)],
      ["aboveMaxCount", (r) => (r.stats.aboveMaxCount = 1)],
    ];
    for (const [field, mutate] of cases) {
      const result = makeTwoChunkResult();
      mutate(result);
      expectInvalid(chunkingResultSchema, result, ["stats", field]);
    }

    // belowMinByReason 之和必须等于 belowMinCount
    expectInvalid(
      chunkingResultSchema,
      makeShortChunkResult({
        stats: makeZeroStats({
          chunkCount: 1,
          belowMinCount: 2,
          belowMinByReason: makeBelowMinByReason({ SHORT_CHAPTER: 1 }),
        }),
      }),
      ["stats", "belowMinByReason"],
    );

    // stats 自身算术不变量：inBudgetCount + belowMinCount === chunkCount；oversizedSplitChunkCount <= chunkCount
    expectInvalid(
      chunkingResultSchema,
      makeTwoChunkResult({
        stats: makeZeroStats({ chunkCount: 2, inBudgetCount: 0, belowMinCount: 0 }),
      }),
      ["stats", "chunkCount"],
    );
    expectInvalid(
      chunkingResultSchema,
      makeShortChunkResult({
        stats: makeZeroStats({
          chunkCount: 1,
          belowMinCount: 1,
          belowMinByReason: makeBelowMinByReason({ SHORT_CHAPTER: 1 }),
          oversizedSplitChunkCount: 2,
        }),
      }),
      ["stats", "oversizedSplitChunkCount"],
    );
  });

  it("enforces tight bound: chunk charCount == params.maxChars is accepted", () => {
    const exact = makeShortChunkResult();
    exact.binding.params = makeParams({ minChars: 10, maxChars: 14 });
    exact.chunks[0].shortChunkReason = null;
    exact.stats.belowMinCount = 0;
    exact.stats.belowMinByReason = makeBelowMinByReason();
    exact.stats.inBudgetCount = 1;
    expectValid(chunkingResultSchema, exact);
  });

  it("rejects unknown fields (.strict())", () => {
    expectInvalid(chunkingResultSchema, { ...makeEmptyResult(), extra: true });
  });
});

describe("chunkingFileSchema", () => {
  it("accepts a consistent persisted file", () => {
    const parsed = chunkingFileSchema.parse(makeFile());
    expect(parsed.run.durationMs).toBe(12);
    expect(parsed.result.binding).toEqual(parsed.binding);
  });

  it("rejects binding drift between file binding and result.binding", () => {
    const file = makeFile();
    file.result.binding = {
      ...file.result.binding,
      params: makeParams({ minChars: 11, maxChars: 20 }),
    };
    expectInvalid(chunkingFileSchema, file, ["result", "binding"]);
  });

  it("rejects schemaVersion / run problems and unknown fields", () => {
    expectInvalid(chunkingFileSchema, makeFile({ schemaVersion: 2 }), ["schemaVersion"]);
    expectInvalid(
      chunkingFileSchema,
      makeFile({ run: { computedAt: "not-a-date", durationMs: 1 } }),
    );
    expectInvalid(
      chunkingFileSchema,
      makeFile({ run: { computedAt: "2027-01-02T00:00:00Z", durationMs: -1 } }),
    );
    expectInvalid(chunkingFileSchema, makeFile({ run: { computedAt: "2027-01-02T00:00:00Z" } }));
    expectInvalid(chunkingFileSchema, { ...makeFile(), extra: true });
  });
});

describe("chunkingStatusSchema", () => {
  it("accepts missing / current / stale states", () => {
    expect(
      chunkingStatusSchema.parse(makeStatus({ status: "missing", reasons: [], meta: null })),
    ).toEqual({
      status: "missing",
      reasons: [],
      meta: null,
    });
    expect(chunkingStatusSchema.parse(makeStatus()).status).toBe("current");
    const stale = chunkingStatusSchema.parse(
      makeStatus({
        status: "stale",
        reasons: ["STRUCTURE_VERSION_CHANGED", "BODY_DIGEST_CHANGED"],
      }),
    );
    expect(stale.reasons).toEqual(["STRUCTURE_VERSION_CHANGED", "BODY_DIGEST_CHANGED"]);
    expect(stale.meta?.chunkCount).toBe(2);
  });

  it("enforces status ⇔ reasons / meta relations", () => {
    expectInvalid(chunkingStatusSchema, makeStatus({ status: "stale", reasons: [] }), ["reasons"]);
    expectInvalid(
      chunkingStatusSchema,
      makeStatus({ status: "stale", reasons: ["PARAMS_CHANGED"], meta: null }),
      ["meta"],
    );
    expectInvalid(
      chunkingStatusSchema,
      makeStatus({ status: "current", reasons: ["PARAMS_CHANGED"] }),
      ["reasons"],
    );
    expectInvalid(chunkingStatusSchema, makeStatus({ status: "current", meta: null }), ["meta"]);
    expectInvalid(
      chunkingStatusSchema,
      makeStatus({ status: "missing", reasons: [], meta: makeMeta() }),
      ["meta"],
    );
    expectInvalid(
      chunkingStatusSchema,
      makeStatus({ status: "missing", reasons: ["PARAMS_CHANGED"], meta: null }),
      ["reasons"],
    );
  });

  it("rejects unknown statuses / reasons and extra fields", () => {
    expectInvalid(chunkingStatusSchema, makeStatus({ status: "expired" }));
    expectInvalid(chunkingStatusSchema, makeStatus({ status: "stale", reasons: ["UNKNOWN"] }));
    expectInvalid(
      chunkingStatusSchema,
      makeStatus({ status: "stale", reasons: ["PARAMS_CHANGED", "PARAMS_CHANGED"] }),
      ["reasons"],
    );
    expectInvalid(chunkingStatusSchema, { ...makeStatus(), extra: true });
  });
});
