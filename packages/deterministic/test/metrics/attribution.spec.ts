import { describe, expect, it } from "vitest";

import {
  classifyItemErrors,
  summarizeErrorTypes,
  type ItemAttributionInput,
} from "../../src/index.ts";

function baseInput(overrides: Partial<ItemAttributionInput> = {}): ItemAttributionInput {
  return {
    itemId: "item-1",
    questionType: "factual_query",
    outcome: "answered",
    goldAnchors: [{ anchorIndex: 0, chunkIds: ["gold-1"] }],
    topKChunkIds: ["gold-1", "other-1", "other-2"],
    citationPairs: [
      { citationPairIndex: 0, coveredAnchorIndices: [0], resolvedSupportLevel: "fully_supported" },
    ],
    pageMismatch: false,
    ...overrides,
  };
}

describe("classifyItemErrors（AC-17 五类归因）", () => {
  it("无错误夹具 → errorTypes 为空", () => {
    const result = classifyItemErrors(baseInput());
    expect(result.errorTypes).toEqual([]);
    expect(result.evidence).toEqual([]);
  });

  it("① evidence_not_retrieved：GChunk_i 与 top-K 无交集（含 no_retrieval）", () => {
    const result = classifyItemErrors(
      baseInput({
        outcome: "no_retrieval",
        topKChunkIds: ["other-1"],
        citationPairs: [],
      }),
    );
    expect(result.errorTypes).toEqual(["evidence_not_retrieved"]);
    expect(result.evidence).toEqual([{ errorType: "evidence_not_retrieved", itemId: "item-1" }]);

    // 无可检索结果（top-K 为空）同样触发
    const emptyRetrieval = classifyItemErrors(baseInput({ topKChunkIds: [], citationPairs: [] }));
    expect(emptyRetrieval.errorTypes).toEqual(["evidence_not_retrieved"]);
  });

  it("② retrieved_not_cited：top-K 命中金标但无保留引用覆盖任何锚点", () => {
    const result = classifyItemErrors(
      baseInput({
        citationPairs: [
          {
            citationPairIndex: 0,
            coveredAnchorIndices: [],
            resolvedSupportLevel: "fully_supported",
          },
        ],
      }),
    );
    expect(result.errorTypes).toEqual(["retrieved_not_cited"]);
  });

  it("③ wrong_page_citation：含被删除 / 重生成尝试的页码不符，记录尝试序号", () => {
    const result = classifyItemErrors(
      baseInput({ pageMismatch: true, pageMismatchAttempts: [1, 2] }),
    );
    expect(result.errorTypes).toEqual(["wrong_page_citation"]);
    expect(result.evidence).toEqual([
      { errorType: "wrong_page_citation", itemId: "item-1", attemptIndex: 1 },
      { errorType: "wrong_page_citation", itemId: "item-1", attemptIndex: 2 },
    ]);
  });

  it("④ cited_chunk_does_not_support：仅 not_supported 触发，partially_supported 不触发", () => {
    const unsupported = classifyItemErrors(
      baseInput({
        citationPairs: [
          {
            citationPairIndex: 0,
            coveredAnchorIndices: [0],
            resolvedSupportLevel: "fully_supported",
          },
          { citationPairIndex: 1, coveredAnchorIndices: [], resolvedSupportLevel: "not_supported" },
        ],
      }),
    );
    expect(unsupported.errorTypes).toEqual(["cited_chunk_does_not_support"]);
    expect(unsupported.evidence).toEqual([
      { errorType: "cited_chunk_does_not_support", itemId: "item-1", citationPairIndex: 1 },
    ]);

    const partial = classifyItemErrors(
      baseInput({
        citationPairs: [
          {
            citationPairIndex: 0,
            coveredAnchorIndices: [0],
            resolvedSupportLevel: "partially_supported",
          },
        ],
      }),
    );
    expect(partial.errorTypes).toEqual([]);
  });

  it("⑤ answer_omits_evidence：有锚点被覆盖，且另有未覆盖锚点的金标片段在 top-K 命中", () => {
    const result = classifyItemErrors(
      baseInput({
        goldAnchors: [
          { anchorIndex: 0, chunkIds: ["gold-1"] },
          { anchorIndex: 1, chunkIds: ["gold-2"] },
          { anchorIndex: 2, chunkIds: ["gold-3"] },
        ],
        topKChunkIds: ["gold-1", "gold-2"],
        citationPairs: [
          {
            citationPairIndex: 0,
            coveredAnchorIndices: [0],
            resolvedSupportLevel: "fully_supported",
          },
        ],
      }),
    );
    // 锚点 1 未覆盖但其金标片段在 top-K；锚点 2 未覆盖且其片段不在 top-K（不触发该规则本身）
    expect(result.errorTypes).toEqual(["answer_omits_evidence"]);
    expect(result.evidence).toEqual([
      { errorType: "answer_omits_evidence", itemId: "item-1", anchorIndex: 1 },
    ]);

    // 没有锚点被覆盖时不触发 answer_omits_evidence（由 retrieved_not_cited 解释）
    const noneCovered = classifyItemErrors(
      baseInput({
        goldAnchors: [
          { anchorIndex: 0, chunkIds: ["gold-1"] },
          { anchorIndex: 1, chunkIds: ["gold-2"] },
        ],
        topKChunkIds: ["gold-1", "gold-2"],
        citationPairs: [],
      }),
    );
    expect(noneCovered.errorTypes).toEqual(["retrieved_not_cited"]);
  });

  it("多条件同时满足 → 记录全部适用项（固定顺序）；汇总计数与逐题一致", () => {
    const combined = classifyItemErrors(
      baseInput({
        goldAnchors: [
          { anchorIndex: 0, chunkIds: ["gold-1"] },
          { anchorIndex: 1, chunkIds: ["gold-2"] },
        ],
        topKChunkIds: ["gold-1", "gold-2"],
        citationPairs: [
          {
            citationPairIndex: 0,
            coveredAnchorIndices: [0],
            resolvedSupportLevel: "not_supported",
          },
        ],
        pageMismatch: true,
        pageMismatchAttempts: [1],
      }),
    );
    expect(combined.errorTypes).toEqual([
      "wrong_page_citation",
      "cited_chunk_does_not_support",
      "answer_omits_evidence",
    ]);

    const counts = summarizeErrorTypes([
      combined,
      classifyItemErrors(baseInput({ topKChunkIds: ["other"], citationPairs: [] })),
      classifyItemErrors(baseInput()),
    ]);
    expect(counts).toEqual({
      evidence_not_retrieved: 1,
      retrieved_not_cited: 0,
      wrong_page_citation: 1,
      cited_chunk_does_not_support: 1,
      answer_omits_evidence: 1,
    });
  });

  it("无金标锚点（未覆盖题 / 空金标）不触发检索类归因", () => {
    const result = classifyItemErrors(
      baseInput({
        questionType: "not_covered_by_handout",
        outcome: "model_judged_not_covered",
        goldAnchors: [],
        topKChunkIds: [],
        citationPairs: [],
      }),
    );
    expect(result.errorTypes).toEqual([]);
  });
});
