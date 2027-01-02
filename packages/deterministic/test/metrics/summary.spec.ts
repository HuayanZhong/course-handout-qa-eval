import { evaluationBatchSummarySchema, type EvaluationVersions } from "@handout/contracts";
import { describe, expect, it } from "vitest";

import {
  EVALUATION_DEFAULTS,
  assembleBatchSummary,
  classifyItemErrors,
  computeResultDigest,
  projectSummaryItem,
  type EvaluationCiConfig,
  type EvaluationDigestItemProjection,
  type SummaryItemInput,
} from "../../src/index.ts";

const CI_CONFIG: EvaluationCiConfig = {
  ciMethod: EVALUATION_DEFAULTS.ciMethod,
  confidenceLevel: EVALUATION_DEFAULTS.confidenceLevel,
  bootstrapResamples: EVALUATION_DEFAULTS.bootstrapResamples,
  bootstrapSeed: EVALUATION_DEFAULTS.bootstrapSeed,
  minSampleSizeForCi: EVALUATION_DEFAULTS.minSampleSizeForCi,
};

const VERSIONS: EvaluationVersions = {
  datasetVersionId: "00000000-0000-4000-8000-000000000100",
  configContentHash: "e".repeat(64),
  split: {
    mode: "structure_aware",
    minChars: 600,
    maxChars: 800,
    overlapChars: 0,
    algorithmVersion: "split-v1",
    ruleVersions: {
      sentenceBoundary: "sentence-v1",
      visibleChar: "visible-v1",
      grapheme: "grapheme-v1",
      oversizeSplit: "oversize-v1",
      chunkId: "chunkid-v1",
    },
  },
  models: {
    generationModelVersion: "deepseek-v4.1-flash",
    supportJudgeModelVersion: "deepseek-v4.1-flash",
    faithfulnessModelVersion: "deepseek-v4.1-flash",
    embeddingModelVersion: "qwen3-embedding-8b",
    queryRewriteModelVersion: null,
    rerankEnabled: false,
    rerankModelVersion: null,
  },
  promptBindings: {
    qa: { version: "qa/v1", contentHash: "a".repeat(64) },
    regenerate: { version: "regenerate/v1", contentHash: "b".repeat(64) },
    queryRewrite: null,
    supportJudge: { version: "supportJudge/v1", contentHash: "c".repeat(64) },
    faithfulness: { version: "faithfulness/v1", contentHash: "d".repeat(64) },
  },
  tokenizerVersion: "handout-fts-v1",
  evaluation: EVALUATION_DEFAULTS,
  commit: "unknown",
};

function summaryItems(): SummaryItemInput[] {
  return [
    {
      itemId: "item-1",
      itemOrder: 1,
      questionType: "factual_query",
      outcome: "answered",
      goldAnchors: [
        { anchorIndex: 0, chunkIds: ["gchunk-1"] },
        { anchorIndex: 1, chunkIds: ["gchunk-2"] },
      ],
      topKChunkIds: ["other-0", "gchunk-1", "other-1"],
      citationPairs: [
        {
          citationPairIndex: 0,
          citationId: "c1",
          goldHit: true,
          coveredAnchorIndices: [0],
          modelSupportLevel: "fully_supported",
          resolvedSupportLevel: "fully_supported",
          resolvedSource: "model_prejudgment",
        },
        {
          citationPairIndex: 1,
          citationId: "c2",
          goldHit: false,
          coveredAnchorIndices: [],
          modelSupportLevel: "not_supported",
          resolvedSupportLevel: "not_supported",
          resolvedSource: "model_prejudgment",
        },
      ],
      assertions: [
        { assertionIndex: 0, grounded: true },
        { assertionIndex: 1, grounded: false },
      ],
      pageMismatch: false,
    },
    {
      itemId: "item-2",
      itemOrder: 2,
      questionType: "concept_definition",
      outcome: "answered",
      goldAnchors: [{ anchorIndex: 0, chunkIds: ["gchunk-3"] }],
      topKChunkIds: ["gchunk-3", "x"],
      citationPairs: [
        {
          citationPairIndex: 0,
          citationId: "c3",
          goldHit: true,
          coveredAnchorIndices: [0],
          modelSupportLevel: "partially_supported",
          resolvedSupportLevel: "partially_supported",
          resolvedSource: "human_review",
        },
      ],
      assertions: [{ assertionIndex: 0, grounded: true }],
      pageMismatch: false,
    },
    {
      itemId: "item-3",
      itemOrder: 3,
      questionType: "process_explanation",
      outcome: "no_retrieval",
      goldAnchors: [{ anchorIndex: 0, chunkIds: ["gchunk-4"] }],
      topKChunkIds: [],
      citationPairs: [],
      assertions: [],
      pageMismatch: false,
    },
    {
      itemId: "item-4",
      itemOrder: 4,
      questionType: "not_covered_by_handout",
      outcome: "model_judged_not_covered",
      goldAnchors: [],
      topKChunkIds: [],
      citationPairs: [],
      assertions: [],
      pageMismatch: false,
    },
  ];
}

function assemble(items: SummaryItemInput[]) {
  return assembleBatchSummary({
    items,
    evaluationConfig: CI_CONFIG,
    annotationStats: {
      unresolvedArbitrationCount: 1,
      insufficientAnnotationCount: 2,
      fingerprintMismatchCount: 3,
    },
    versions: VERSIONS,
    failedItemCount: 1,
    totalItemCount: 5,
  });
}

function projectionsFor(items: SummaryItemInput[]): EvaluationDigestItemProjection[] {
  return items
    .toSorted((left, right) =>
      left.itemOrder !== right.itemOrder
        ? left.itemOrder - right.itemOrder
        : left.itemId < right.itemId
          ? -1
          : left.itemId > right.itemId
            ? 1
            : 0,
    )
    .map((item) => {
      const classification = classifyItemErrors({
        itemId: item.itemId,
        questionType: item.questionType,
        outcome: item.outcome,
        goldAnchors: item.goldAnchors,
        topKChunkIds: item.topKChunkIds,
        citationPairs: item.citationPairs,
        pageMismatch: item.pageMismatch,
        pageMismatchAttempts: item.pageMismatchAttempts,
      });
      return projectSummaryItem(item, classification.errorTypes);
    });
}

describe("assembleBatchSummary（AC-14 / AC-28）", () => {
  const summary = assemble(summaryItems());

  it("9 项指标与样本量 / CI 汇总完整（与手算样例一致）", () => {
    expect(Object.keys(summary.metrics)).toEqual([
      "citation_precision",
      "citation_recall",
      "citation_f1",
      "support_rate",
      "unsupported_citation_rate",
      "partially_supported_rate",
      "retrieval_hit_rate",
      "mrr",
      "answer_faithfulness",
    ]);
    expect(summary.metrics.citation_precision.value).toBeCloseTo(2 / 3, 12);
    expect(summary.metrics.citation_recall.value).toBeCloseTo(1 / 2, 12);
    expect(summary.metrics.citation_f1.value).toBeCloseTo(4 / 7, 12);
    expect(summary.metrics.support_rate.value).toBeCloseTo(1 / 3, 12);
    expect(summary.metrics.unsupported_citation_rate.value).toBeCloseTo(1 / 3, 12);
    expect(summary.metrics.partially_supported_rate.value).toBeCloseTo(1 / 3, 12);
    expect(summary.metrics.retrieval_hit_rate.value).toBeCloseTo(2 / 3, 12);
    expect(summary.metrics.mrr.value).toBeCloseTo(1 / 2, 12);
    expect(summary.metrics.answer_faithfulness.value).toBeCloseTo(2 / 3, 12);

    for (const metric of Object.values(summary.metrics)) {
      expect(metric.ciMethod).toBe("bootstrap");
      expect(metric.confidenceLevel).toBe(0.95);
      expect(metric.ciNullReason).toBeUndefined();
      expect(metric.ciLower).not.toBeNull();
      expect(metric.ciUpper).not.toBeNull();
      if (metric.value === null || metric.ciLower === null || metric.ciUpper === null) {
        throw new Error("expected CI bounds for every metric");
      }
      expect(metric.ciLower).toBeLessThanOrEqual(metric.value);
      expect(metric.value).toBeLessThanOrEqual(metric.ciUpper);
    }
  });

  it("附带统计：outcome 分布、支持度来源拆分、一致率、拒答、错误计数、失败案例索引", () => {
    expect(summary.outcomeCounts).toEqual({
      answered: 2,
      no_retrieval: 1,
      citation_check_failed: 0,
      model_judged_not_covered: 1,
    });
    expect(summary.outcomeProportions).toEqual({
      answered: 0.5,
      no_retrieval: 0.25,
      citation_check_failed: 0,
      model_judged_not_covered: 0.25,
    });
    expect(summary.supportSourceCounts).toEqual({
      model_prejudgment: 2,
      human_review: 1,
      arbitration: 0,
    });
    expect(summary.supportSourceProportions).toEqual({
      model_prejudgment: 2 / 3,
      human_review: 1 / 3,
      arbitration: 0,
    });
    // 唯一有效人工金标对：模型 partially_supported 与人工 partially_supported 一致 → 1
    expect(summary.modelHumanAgreement).toEqual({
      agreementCount: 1,
      humanGoldCount: 1,
      agreementRate: 1,
    });
    expect(summary.unresolvedArbitrationCount).toBe(1);
    expect(summary.insufficientAnnotationCount).toBe(2);
    expect(summary.fingerprintMismatchCount).toBe(3);
    expect(summary.refusal).toEqual({
      notCoveredItemCount: 1,
      correctRefusalCount: 1,
      incorrectAnswerCount: 0,
      refusalAccuracy: 1,
    });
    expect(summary.errorTypeCounts).toEqual({
      evidence_not_retrieved: 1,
      retrieved_not_cited: 0,
      wrong_page_citation: 0,
      cited_chunk_does_not_support: 1,
      answer_omits_evidence: 0,
    });
    expect(summary.failureCaseIndex).toEqual([
      {
        itemId: "item-1",
        itemOrder: 1,
        questionType: "factual_query",
        outcome: "answered",
        errorTypes: ["cited_chunk_does_not_support"],
        citationPairIndices: [1],
        anchorIndices: [],
      },
      {
        itemId: "item-3",
        itemOrder: 3,
        questionType: "process_explanation",
        outcome: "no_retrieval",
        errorTypes: ["evidence_not_retrieved"],
        citationPairIndices: [],
        anchorIndices: [],
      },
    ]);
    expect(summary.evaluatedItems).toBe(4);
    expect(summary.failedItems).toBe(1);
    expect(summary.totalItems).toBe(5);
    expect(summary.versions).toEqual(VERSIONS);
    expect(summary).not.toHaveProperty("state");
    expect(summary).not.toHaveProperty("errorCode");
    expect(summary.resultDigest).toMatch(/^[0-9a-f]{64}$/);
    // 输出与契约 `evaluationBatchSummarySchema` 严格一致（strict schema 校验通过）
    expect(evaluationBatchSummarySchema.parse(summary)).toEqual(summary);
  });

  it("resultDigest 黄金向量（冻结）", () => {
    expect(summary.resultDigest).toBe(
      "2648fafeb09428164e2dc3b75a872c661854a7b88bab96891ecd5a50ded092c7",
    );
  });

  it("失败案例索引按 (itemOrder, itemId) 稳定排序，乱序输入结果一致", () => {
    const shuffled = assemble(summaryItems().toReversed());
    expect(shuffled).toEqual(summary);
    expect(shuffled.resultDigest).toBe(summary.resultDigest);
  });

  it("resultDigest 可独立复算；两个独立批次同输入 digest 相等；任一题项变化 → digest 变化", () => {
    const { resultDigest, ...summaryWithoutDigest } = summary;
    const recomputed = computeResultDigest({
      items: projectionsFor(summaryItems()),
      summary: summaryWithoutDigest,
    });
    expect(recomputed).toBe(resultDigest);

    // 独立重建（不同时间 / batchId 等非确定字段不参与）
    const independent = assemble(summaryItems());
    expect(independent.resultDigest).toBe(resultDigest);

    // 注入非确定字段（batchId / 表 id / 时间戳 / requestId）不影响 digest
    const withNonDeterministic = computeResultDigest({
      items: projectionsFor(summaryItems()),
      summary: {
        ...summaryWithoutDigest,
        batchId: "batch-1",
        id: "eval-id-1",
        createdAt: "2027-01-02T10:00:00Z",
        updatedAt: "2027-01-02T10:00:01Z",
        qaRecordId: "qa-1",
        validationRecordId: "vr-1",
        requestId: "req-1",
        nested: { completedAt: "2027-01-02T10:00:02Z", kept: 1 },
      },
    });
    expect(withNonDeterministic).not.toBe(resultDigest); // nested 额外字段 kept 参与哈希
    expect(
      computeResultDigest({
        items: projectionsFor(summaryItems()),
        summary: {
          ...summaryWithoutDigest,
          batchId: "batch-1",
          id: "eval-id-1",
          createdAt: "2027-01-02T10:00:00Z",
          updatedAt: "2027-01-02T10:00:01Z",
          qaRecordId: "qa-1",
          validationRecordId: "vr-1",
          requestId: "req-1",
        },
      }),
    ).toBe(resultDigest);

    // 任一题项变化 → digest 变化
    const changedItems = summaryItems();
    const first = changedItems[0];
    if (first !== undefined) {
      first.assertions = first.assertions.map((assertion) =>
        assertion.assertionIndex === 1 ? { ...assertion, grounded: true } : assertion,
      );
    }
    const changed = assemble(changedItems);
    expect(changed.resultDigest).not.toBe(resultDigest);
  });
});
