import { describe, expect, it } from "vitest";

import {
  REPORT_ITEMS_DEFAULT_LIMIT,
  REPORT_ITEMS_MAX_LIMIT,
  computeErrorTypeRatio,
  confidenceIntervalSchema,
  dimensionRowSchema,
  errorTypeStatSchema,
  evalGoldChunkSchema,
  evalItemResultSchema,
  evalRetrievedChunkSchema,
  evalValidationRecordSchema,
  proportionSchema,
  reportBundleResponseSchema,
  reportDimensionsQuerySchema,
  reportDimensionsResponseSchema,
  reportFiltersSchema,
  reportItemsQuerySchema,
  reportItemsResponseSchema,
  reportMetricSchema,
  reportSummarySchema,
  singleBatchDimensionSchema,
} from "../../src/index";

const HANDOUT_VERSION_ID = "6f1c2a9e-3b7d-4e1a-9c5f-2a8b7d6e4f10";

const citation = {
  claimId: "claim-1",
  claimText: "平均时间复杂度为 O(n log n)",
  citationId: "chunk-001",
  quotedText: "平均情况下时间复杂度为 O(n log n)",
  citedPage: 5,
  rationale: "片段明确指出",
  handoutVersionId: HANDOUT_VERSION_ID,
  headingPath: ["第 3 章 排序", "3.2 快速排序"],
  pageRange: { start: 5, end: 5 },
  locator: { page: 5, charStart: 0, charEnd: 16 },
};

const metric = {
  key: "citation_precision",
  mean: 0.75,
  sampleSize: 150,
  confidenceInterval: { lower: 0.67, upper: 0.82, confidenceLevel: 0.95 },
};

const errorStat = { errorType: "wrong_page_citation", count: 3, ratio: 0.3 };

const report = {
  batchId: "batch-1",
  evalDatasetVersionId: "ds-v1",
  configSnapshotId: "cfg-1",
  sampleSize: 10,
  generatedAt: "2027-01-02T00:00:00.000Z",
  metrics: [metric],
  errorTypes: [errorStat],
};

const item = {
  itemId: "item-1",
  questionText: "快速排序的平均时间复杂度是多少？",
  questionType: "factual_query",
  outcome: "answered",
  answer: "O(n log n)",
  citations: [citation],
  supportLevel: "fully_supported",
  errorTypes: [],
  evalValidationRecords: [
    {
      validationRecordId: "vr-1",
      claimId: "claim-1",
      citationId: "chunk-001",
      supportLevel: "fully_supported",
      errorTypes: [],
    },
  ],
};

describe("report 0–1 ratio domain", () => {
  it("accepts 0, 1, fractions and rejects out-of-range values", () => {
    for (const value of [0, 0.5, 1]) {
      expect(proportionSchema.parse(value)).toBe(value);
    }
    expect(proportionSchema.safeParse(-0.01).success).toBe(false);
    expect(proportionSchema.safeParse(1.01).success).toBe(false);
    expect(proportionSchema.safeParse(75).success).toBe(false);
  });

  it("bounds ReportMetric.mean / confidenceInterval / confidenceLevel to 0–1 or null", () => {
    expect(reportMetricSchema.safeParse({ ...metric, mean: 0 }).success).toBe(true);
    expect(reportMetricSchema.safeParse({ ...metric, mean: 1 }).success).toBe(true);
    expect(reportMetricSchema.safeParse({ ...metric, mean: null }).success).toBe(true);
    expect(reportMetricSchema.safeParse({ ...metric, mean: 75 }).success).toBe(false);
    expect(
      confidenceIntervalSchema.safeParse({ lower: 0, upper: 1, confidenceLevel: 0.95 }).success,
    ).toBe(true);
    expect(
      confidenceIntervalSchema.safeParse({ lower: 0.5, upper: 0.5, confidenceLevel: 1 }).success,
    ).toBe(true);
    expect(confidenceIntervalSchema.safeParse({ lower: 0.8, upper: 0.5 }).success).toBe(false);
    expect(
      confidenceIntervalSchema.safeParse({ lower: 0.1, upper: 0.9, confidenceLevel: 95 }).success,
    ).toBe(false);
  });

  it("locks ErrorTypeStat.ratio = count / sampleSize and allows 0 when count is 0", () => {
    expect(errorTypeStatSchema.parse({ ...errorStat, ratio: 0 }).ratio).toBe(0);
    expect(errorTypeStatSchema.parse({ ...errorStat, ratio: 1 }).ratio).toBe(1);
    expect(errorTypeStatSchema.parse({ ...errorStat, ratio: null }).ratio).toBeNull();
    expect(errorTypeStatSchema.safeParse({ ...errorStat, ratio: 1.5 }).success).toBe(false);
    expect(errorTypeStatSchema.safeParse({ ...errorStat, count: -1 }).success).toBe(false);

    expect(computeErrorTypeRatio(3, 10)).toBe(0.3);
    expect(computeErrorTypeRatio(0, 10)).toBe(0);
    expect(computeErrorTypeRatio(0, 0)).toBeNull();
    expect(computeErrorTypeRatio(3, null)).toBeNull();
  });
});

describe("report summary / dimension row", () => {
  it("accepts summary with ratio = count / sampleSize and rejects mismatch", () => {
    expect(reportSummarySchema.parse(report)).toEqual(report);
    expect(
      reportSummarySchema.safeParse({
        ...report,
        errorTypes: [{ ...errorStat, ratio: 0.5 }],
      }).success,
    ).toBe(false);
    expect(
      reportSummarySchema.safeParse({
        ...report,
        errorTypes: [{ ...errorStat, ratio: null }],
      }).success,
    ).toBe(false);
    expect(
      reportSummarySchema.safeParse({ ...report, metrics: [metric, { ...metric }] }).success,
    ).toBe(false);
    expect(
      reportSummarySchema.safeParse({ ...report, errorTypes: [errorStat, { ...errorStat }] })
        .success,
    ).toBe(false);
  });

  it("distinguishes no-sample errorTypes [] from 5 classes with zero counts", () => {
    // 无样本：statistics 缺失 → errorTypes []，mean null
    expect(
      reportSummarySchema.safeParse({
        ...report,
        sampleSize: null,
        generatedAt: null,
        metrics: [{ ...metric, mean: null, sampleSize: null, confidenceInterval: null }],
        errorTypes: [],
      }).success,
    ).toBe(true);
    expect(
      reportSummarySchema.safeParse({ ...report, sampleSize: null, errorTypes: [errorStat] })
        .success,
    ).toBe(false);
    expect(
      reportSummarySchema.safeParse({ ...report, sampleSize: 0, errorTypes: [] }).success,
    ).toBe(true);
    expect(
      reportSummarySchema.safeParse({ ...report, sampleSize: 0, errorTypes: [errorStat] }).success,
    ).toBe(false);

    // 有样本但该类为 0：5 类齐全，count 0 / ratio 0
    const zeroStats = [
      { errorType: "evidence_not_retrieved", count: 0, ratio: 0 },
      { errorType: "retrieved_not_cited", count: 0, ratio: 0 },
      { errorType: "wrong_page_citation", count: 0, ratio: 0 },
      { errorType: "cited_chunk_does_not_support", count: 0, ratio: 0 },
      { errorType: "answer_omits_evidence", count: 0, ratio: 0 },
    ];
    expect(reportSummarySchema.safeParse({ ...report, errorTypes: zeroStats }).success).toBe(true);
  });

  it("applies the same ratio rule to DimensionRow (sampleSize 0 → errorTypes [])", () => {
    const row = { dimensionKey: "ch1", label: "第 1 章", sampleSize: 10, metrics: [metric] };
    expect(dimensionRowSchema.safeParse({ ...row, errorTypes: [errorStat] }).success).toBe(true);
    expect(
      dimensionRowSchema.safeParse({ ...row, errorTypes: [{ ...errorStat, ratio: 0.9 }] }).success,
    ).toBe(false);
    expect(dimensionRowSchema.safeParse({ ...row, sampleSize: 0, errorTypes: [] }).success).toBe(
      true,
    );
    expect(
      dimensionRowSchema.safeParse({ ...row, sampleSize: 0, errorTypes: [errorStat] }).success,
    ).toBe(false);
    expect(dimensionRowSchema.safeParse({ ...row, sampleSize: -1 }).success).toBe(false);
    expect(dimensionRowSchema.safeParse(row).success).toBe(true); // errorTypes optional
  });
});

describe("single-batch dimension & reportFiltersSchema", () => {
  it("rejects eval_batch for single-batch dimension", () => {
    for (const dimension of ["course", "handout", "chapter", "question_type"]) {
      expect(singleBatchDimensionSchema.safeParse(dimension).success).toBe(true);
    }
    expect(singleBatchDimensionSchema.safeParse("eval_batch").success).toBe(false);
    expect(reportDimensionsQuerySchema.safeParse({ dimension: "chapter" }).success).toBe(true);
    expect(reportDimensionsQuerySchema.safeParse({}).success).toBe(true); // 缺省由服务端取默认维度
    expect(reportDimensionsQuerySchema.safeParse({ dimension: "eval_batch" }).success).toBe(false);
    expect(
      reportDimensionsResponseSchema.safeParse({ dimension: "eval_batch", rows: [] }).success,
    ).toBe(false);
  });

  it("requires dimension and dimensionKey as a pair and rejects eval_batch / unknown fields", () => {
    expect(reportFiltersSchema.safeParse({}).success).toBe(true);
    expect(reportFiltersSchema.safeParse({ errorType: "wrong_page_citation" }).success).toBe(true);
    expect(
      reportFiltersSchema.safeParse({ dimension: "chapter", dimensionKey: "ch1" }).success,
    ).toBe(true);
    expect(reportFiltersSchema.safeParse({ dimension: "chapter" }).success).toBe(false);
    expect(reportFiltersSchema.safeParse({ dimensionKey: "ch1" }).success).toBe(false);
    expect(
      reportFiltersSchema.safeParse({ dimension: "eval_batch", dimensionKey: "b1" }).success,
    ).toBe(false);
    expect(
      reportFiltersSchema.safeParse({ dimension: "chapter", dimensionKey: "ch1", extra: 1 })
        .success,
    ).toBe(false);
  });

  it("paginates /items with default limit/offset and bounds", () => {
    expect(reportItemsQuerySchema.parse({})).toEqual({
      limit: REPORT_ITEMS_DEFAULT_LIMIT,
      offset: 0,
    });
    expect(REPORT_ITEMS_DEFAULT_LIMIT).toBe(100);
    expect(REPORT_ITEMS_MAX_LIMIT).toBe(200);
    expect(reportItemsQuerySchema.parse({ limit: 200, offset: 10 })).toEqual({
      limit: 200,
      offset: 10,
    });
    expect(reportItemsQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(reportItemsQuerySchema.safeParse({ limit: 201 }).success).toBe(false);
    expect(reportItemsQuerySchema.safeParse({ offset: -1 }).success).toBe(false);
    expect(reportItemsQuerySchema.safeParse({ dimension: "chapter" }).success).toBe(false);
    expect(
      reportItemsQuerySchema.safeParse({
        dimension: "chapter",
        dimensionKey: "ch1",
        errorType: "mrr",
      }).success,
    ).toBe(false);
  });

  it("wraps report/batch and items pagination responses", () => {
    const batch = {
      batchId: "batch-1",
      evalDatasetVersionId: "ds-v1",
      configSnapshotId: "cfg-1",
      status: "completed",
      processed: 10,
      total: 10,
      createdAt: "2027-01-02T00:00:00.000Z",
      finishedAt: "2027-01-02T00:05:00.000Z",
      error: null,
    };
    expect(reportBundleResponseSchema.parse({ report, batch }).batch.status).toBe("completed");
    expect(reportBundleResponseSchema.parse({ report: null, batch }).report).toBeNull();
    const { status: _status, ...withoutStatus } = batch;
    expect(
      reportBundleResponseSchema.safeParse({
        report,
        batch: { ...withoutStatus, state: "completed" },
      }).success,
    ).toBe(false);

    expect(reportItemsResponseSchema.parse({ items: [item], total: 1 })).toEqual({
      items: [item],
      total: 1,
    });
    expect(reportItemsResponseSchema.safeParse({ items: [item] }).success).toBe(false);
  });
});

describe("evalItemResultSchema (v2.1)", () => {
  it("accepts item with citations (no chunks[]) and optional reserved fields omitted / empty", () => {
    expect(evalItemResultSchema.parse(item)).toEqual(item);
    expect("chunks" in evalItemResultSchema.shape).toBe(false);
    expect(
      evalItemResultSchema.safeParse({
        ...item,
        qaRecordId: "qa-record-1",
        goldChunks: [],
        retrievedChunks: [],
        evalValidationRecords: [],
        supportLevel: null,
        errorTypes: [],
      }).success,
    ).toBe(true);
  });

  it("accepts populated reserved fields (goldChunks / retrievedChunks / qaRecordId)", () => {
    const withReserved = {
      ...item,
      qaRecordId: "qa-record-1",
      goldChunks: [{ chunkId: "chunk-gold-1", handoutVersionId: HANDOUT_VERSION_ID, citedPage: 5 }],
      retrievedChunks: [
        {
          chunkId: "chunk-001",
          rank: 1,
          score: 0.83,
          channels: ["vector", "fts"],
          rrfScore: 0.016,
          handoutVersionId: HANDOUT_VERSION_ID,
          rerankScore: 0.91,
        },
      ],
    };
    const parsed = evalItemResultSchema.parse(withReserved);
    expect(parsed.goldChunks?.[0]?.chunkId).toBe("chunk-gold-1");
    expect(parsed.retrievedChunks?.[0]?.chunkId).toBe("chunk-001");
    expect(evalGoldChunkSchema.safeParse({ chunkId: "c", handoutVersionId: "h" }).success).toBe(
      true,
    );
    expect(
      evalRetrievedChunkSchema.safeParse({
        chunkId: "c",
        rank: 1,
        score: 0.5,
        channels: ["vector"],
        unknownField: 1,
      }).success,
    ).toBe(false);
  });

  it("keeps citationId (no chunkId) and rejects duplicate citationId", () => {
    const parsed = evalItemResultSchema.parse(item);
    expect(parsed.citations[0]?.citationId).toBe("chunk-001");
    expect(parsed.citations[0] && "chunkId" in parsed.citations[0]).toBe(false);
    expect(
      evalItemResultSchema.safeParse({
        ...item,
        citations: [citation, { ...citation, claimId: "claim-2" }],
      }).success,
    ).toBe(false);
    expect(
      evalItemResultSchema.safeParse({
        ...item,
        citations: [citation, { ...citation, claimId: "claim-2", citationId: "chunk-002" }],
      }).success,
    ).toBe(true);
  });

  it("enforces non-answered invariant (answer null, empty citations)", () => {
    expect(
      evalItemResultSchema.safeParse({
        ...item,
        outcome: "no_retrieval",
        answer: null,
        citations: [],
      }).success,
    ).toBe(true);
    expect(evalItemResultSchema.safeParse({ ...item, outcome: "no_retrieval" }).success).toBe(
      false,
    );
    expect(evalItemResultSchema.safeParse({ ...item, answer: null }).success).toBe(false);
    expect(evalItemResultSchema.safeParse({ ...item, citations: [] }).success).toBe(false);
  });

  it("validates evalValidationRecords shape (claimId / citationId optional, rationale, evidenceChunkIds)", () => {
    expect(
      evalValidationRecordSchema.parse({
        validationRecordId: "vr-1",
        supportLevel: null,
        errorTypes: [],
      }),
    ).toEqual({ validationRecordId: "vr-1", supportLevel: null, errorTypes: [] });
    expect(
      evalValidationRecordSchema.safeParse({
        validationRecordId: "vr-2",
        claimId: null,
        citationId: null,
        supportLevel: "partially_supported",
        errorTypes: ["answer_omits_evidence"],
        rationale: "回答遗漏了后半段证据",
        evidenceChunkIds: ["chunk-001"],
      }).success,
    ).toBe(true);
    expect(
      evalValidationRecordSchema.safeParse({
        validationRecordId: "vr-3",
        supportLevel: "weak",
        errorTypes: [],
      }).success,
    ).toBe(false);
  });

  it("rejects unknown enum values", () => {
    expect(evalItemResultSchema.safeParse({ ...item, questionType: "other" }).success).toBe(false);
    expect(evalItemResultSchema.safeParse({ ...item, outcome: "skipped" }).success).toBe(false);
    expect(evalItemResultSchema.safeParse({ ...item, supportLevel: "partial" }).success).toBe(
      false,
    );
  });
});
