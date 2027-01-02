import { describe, expect, it } from "vitest";

import {
  JUDGMENT_SOURCES,
  OUTCOMES,
  REPORT_ERROR_TYPES,
  REPORT_ERROR_TYPE_NAMES,
  REPORT_EXPORT_FORMATS,
  REPORT_ITEMS_DEFAULT_LIMIT,
  REPORT_ITEMS_MAX_LIMIT,
  REPORT_METRIC_KEYS,
  REPORT_METRIC_NAMES,
  SUPPORT_SOURCES,
  computeErrorTypeRatio,
  confidenceIntervalSchema,
  dimensionRowSchema,
  errorTypeStatSchema,
  evalGoldChunkSchema,
  evalItemResultSchema,
  evalRetrievedChunkSchema,
  evalValidationRecordSchema,
  judgmentSourceBreakdownEntrySchema,
  notCoveredRefusalSchema,
  outcomeDistributionEntrySchema,
  proportionSchema,
  reportBundleResponseSchema,
  reportChunkLocatorSchema,
  reportCompareRequestSchema,
  reportCompareResponseSchema,
  reportComparisonBatchSchema,
  reportConfigDiffEntrySchema,
  reportDeltaSchema,
  reportDimensionsQuerySchema,
  reportDimensionsResponseSchema,
  reportErrorTypesResponseSchema,
  reportExportCreateRequestSchema,
  reportExportCreateResponseSchema,
  reportExportRecordSchema,
  reportExportsListResponseSchema,
  reportFiltersSchema,
  reportItemDetailResponseSchema,
  reportItemDetailSchema,
  reportItemsQuerySchema,
  reportItemsResponseSchema,
  reportListQuerySchema,
  reportListResponseSchema,
  reportListRowSchema,
  reportMetricSchema,
  reportSummarySchema,
} from "../../src/index";

const BATCH_UUID = "11111111-1111-4111-8111-111111111111";
const BATCH_UUID_2 = "22222222-2222-4222-8222-222222222222";
const REPORT_UUID = "33333333-3333-4333-8333-333333333333";
const HANDOUT_VERSION_ID = "6f1c2a9e-3b7d-4e1a-9c5f-2a8b7d6e4f10";
const EXPORT_UUID = "44444444-4444-4444-8444-444444444444";
const GENERATED_AT = "2027-01-02T00:00:00.000Z";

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

const chunkLocator = {
  chunkId: "chunk-001",
  handoutVersionId: HANDOUT_VERSION_ID,
  headingPath: ["第 3 章 排序", "3.2 快速排序"],
  pageRange: { start: 5, end: 5 },
  charStart: 100,
  charEnd: 180,
  locator: { page: 5, charStart: 100, charEnd: 180 },
};

const buildMetric = (key: (typeof REPORT_METRIC_KEYS)[number], overrides: object = {}) => ({
  key,
  mean: 0.75,
  sampleSize: 10,
  sampleSizeItems: 10,
  confidenceInterval: { lower: 0.6, upper: 0.9, confidenceLevel: 0.95 },
  insufficientSample: false,
  judgmentSource: null,
  ...overrides,
});

const buildMetrics = (): ReturnType<typeof buildMetric>[] =>
  REPORT_METRIC_KEYS.map((key) => buildMetric(key));

const zeroMetric = (key: (typeof REPORT_METRIC_KEYS)[number]) => ({
  key,
  mean: null,
  sampleSize: 0,
  confidenceInterval: null,
  insufficientSample: false,
  judgmentSource: null,
});

const zeroMetrics = () => REPORT_METRIC_KEYS.map(zeroMetric);

const buildErrorTypes = (sampleSize: number) =>
  REPORT_ERROR_TYPES.map((errorType) => ({
    errorType,
    count: 0,
    ratio: sampleSize === 0 ? null : 0,
    judgmentSource: null,
  }));

const buildOutcomes = (sampleSize: number) =>
  OUTCOMES.map((outcome, index) => ({
    outcome,
    count: index === 0 ? sampleSize : 0,
    ratio: sampleSize === 0 ? null : index === 0 ? 1 : 0,
  }));

const notCoveredRefusal = {
  total: 0,
  correctRefusalCount: 0,
  incorrectAnswerCount: 0,
  refusalRate: null,
};

const report = {
  reportId: REPORT_UUID,
  batchId: "batch-1",
  evalDatasetVersionId: "ds-v1",
  configSnapshotId: "cfg-1",
  reportSchemaVersion: "report-v1",
  metricDefinitionVersion: "metric-v1",
  statsMethodVersion: "stats-v1",
  confidenceLevel: 0.95,
  minSampleSize: 10,
  sampleSize: 10,
  generatedAt: GENERATED_AT,
  generatedBy: "system",
  metrics: buildMetrics(),
  errorTypes: buildErrorTypes(10),
  outcomeDistribution: buildOutcomes(10),
  notCoveredRefusal,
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

const detail = {
  ...item,
  referenceAnswer: "平均时间复杂度 O(n log n)。",
  regeneratedCount: 1 as const,
  chunks: [chunkLocator],
};

const exportCreatedAt = "2027-01-02T00:00:00.000Z";
const exportExpiresAt = "2027-01-09T00:00:00.000Z";
const exportRecord = {
  exportId: EXPORT_UUID,
  format: "csv",
  status: "ready",
  redacted: true as const,
  sizeBytes: 2048,
  createdAt: exportCreatedAt,
  expiresAt: exportExpiresAt,
};

describe("report constants & names (single source of truth)", () => {
  it("locks 8 metric keys and 5 error types in fixed order", () => {
    expect(REPORT_METRIC_KEYS).toEqual([
      "citation_precision",
      "citation_recall",
      "citation_f1",
      "support_rate",
      "unsupported_citation_rate",
      "retrieval_hit_rate",
      "mrr",
      "answer_faithfulness",
    ]);
    expect(REPORT_ERROR_TYPES).toEqual([
      "evidence_not_retrieved",
      "retrieved_not_cited",
      "wrong_page_citation",
      "cited_chunk_does_not_support",
      "answer_omits_evidence",
    ]);
    expect(JUDGMENT_SOURCES).toEqual(["model_prejudgment", "human_gold", "mixed", "unknown"]);
    expect(SUPPORT_SOURCES).toEqual(["model_prejudgment", "human_review", "arbitration"]);
    expect(OUTCOMES).toEqual([
      "answered",
      "no_retrieval",
      "citation_check_failed",
      "model_judged_not_covered",
    ]);
    expect(REPORT_EXPORT_FORMATS).toEqual(["csv", "pdf"]);
  });

  it("maps Chinese display names from contracts constants", () => {
    expect(Object.keys(REPORT_METRIC_NAMES)).toEqual([...REPORT_METRIC_KEYS]);
    expect(REPORT_METRIC_NAMES).toEqual({
      citation_precision: "引用精确率",
      citation_recall: "引用召回率",
      citation_f1: "引用 F1",
      support_rate: "支持率",
      unsupported_citation_rate: "无依据引用率",
      retrieval_hit_rate: "检索命中率",
      mrr: "MRR",
      answer_faithfulness: "回答忠实度",
    });
    expect(Object.keys(REPORT_ERROR_TYPE_NAMES)).toEqual([...REPORT_ERROR_TYPES]);
    expect(REPORT_ERROR_TYPE_NAMES).toEqual({
      evidence_not_retrieved: "未检索到证据",
      retrieved_not_cited: "检索到但未引用",
      wrong_page_citation: "引用页码错误",
      cited_chunk_does_not_support: "引用片段不支持结论",
      answer_omits_evidence: "回答遗漏证据",
    });
  });

  it("uses 20 default / 100 max pagination limits", () => {
    expect(REPORT_ITEMS_DEFAULT_LIMIT).toBe(20);
    expect(REPORT_ITEMS_MAX_LIMIT).toBe(100);
  });
});

describe("proportion & confidence interval domain", () => {
  it("accepts 0, 1, fractions and rejects out-of-range values", () => {
    for (const value of [0, 0.5, 1]) {
      expect(proportionSchema.parse(value)).toBe(value);
    }
    expect(proportionSchema.safeParse(-0.01).success).toBe(false);
    expect(proportionSchema.safeParse(1.01).success).toBe(false);
    expect(proportionSchema.safeParse(75).success).toBe(false);
  });

  it("bounds confidence interval to 0–1, lower <= upper and confidenceLevel optional", () => {
    expect(
      confidenceIntervalSchema.safeParse({ lower: 0, upper: 1, confidenceLevel: 0.95 }).success,
    ).toBe(true);
    expect(confidenceIntervalSchema.safeParse({ lower: 0.5, upper: 0.5 }).success).toBe(true);
    expect(confidenceIntervalSchema.safeParse({ lower: 0.8, upper: 0.5 }).success).toBe(false);
    expect(
      confidenceIntervalSchema.safeParse({ lower: 0.1, upper: 0.9, confidenceLevel: 95 }).success,
    ).toBe(false);
  });

  it("locks computeErrorTypeRatio semantics", () => {
    expect(computeErrorTypeRatio(3, 10)).toBe(0.3);
    expect(computeErrorTypeRatio(0, 10)).toBe(0);
    expect(computeErrorTypeRatio(0, 0)).toBeNull();
    expect(computeErrorTypeRatio(3, null)).toBeNull();
  });
});

describe("reportMetricSchema (C3-1 / C3-5)", () => {
  it("requires insufficientSample / judgmentSource, no name field, strict", () => {
    expect(reportMetricSchema.parse(buildMetric("mrr"))).toEqual(buildMetric("mrr"));
    const { insufficientSample: _i, ...withoutInsufficient } = buildMetric("mrr");
    expect(reportMetricSchema.safeParse(withoutInsufficient).success).toBe(false);
    const { judgmentSource: _j, ...withoutSource } = buildMetric("mrr");
    expect(reportMetricSchema.safeParse(withoutSource).success).toBe(false);
    expect(reportMetricSchema.safeParse({ ...buildMetric("mrr"), name: "MRR" }).success).toBe(
      false,
    );
    expect(reportMetricSchema.safeParse({ ...buildMetric("mrr"), extra: 1 }).success).toBe(false);
    expect(
      reportMetricSchema.safeParse({ ...buildMetric("mrr"), key: "not_a_metric" }).success,
    ).toBe(false);
    expect(reportMetricSchema.safeParse({ ...buildMetric("mrr"), mean: 75 }).success).toBe(false);
    // 确定性指标 judgmentSource 必须为 null；支持度相关指标可非 null
    expect(
      reportMetricSchema.safeParse({ ...buildMetric("mrr"), judgmentSource: "model_prejudgment" })
        .success,
    ).toBe(false);
    expect(
      reportMetricSchema.safeParse({
        ...buildMetric("support_rate"),
        judgmentSource: "model_prejudgment",
      }).success,
    ).toBe(true);
  });

  it("sampleSizeItems is optional and may be null", () => {
    const { sampleSizeItems: _omit, ...withoutItems } = buildMetric("citation_f1");
    expect(reportMetricSchema.safeParse(withoutItems).success).toBe(true);
    expect(
      reportMetricSchema.safeParse({ ...buildMetric("citation_f1"), sampleSizeItems: null })
        .success,
    ).toBe(true);
  });

  it("enforces sampleSize=0 / null → mean null, ci null, insufficientSample false", () => {
    const zero = zeroMetric("support_rate");
    expect(reportMetricSchema.parse(zero)).toEqual(zero);
    expect(reportMetricSchema.safeParse({ ...zero, mean: 0 }).success).toBe(false);
    expect(
      reportMetricSchema.safeParse({ ...zero, mean: null, confidenceInterval: null }).success,
    ).toBe(true);
    expect(
      reportMetricSchema.safeParse({
        ...zero,
        confidenceInterval: { lower: 0, upper: 0 },
      }).success,
    ).toBe(false);
    expect(reportMetricSchema.safeParse({ ...zero, insufficientSample: true }).success).toBe(false);
    expect(reportMetricSchema.safeParse({ ...zero, sampleSize: null }).success).toBe(true);
  });

  it("allows insufficientSample true for 0 < sampleSize < minSampleSize and keeps CI from module 4", () => {
    const small = buildMetric("citation_precision", {
      sampleSize: 3,
      sampleSizeItems: 3,
      mean: 0.6667,
      confidenceInterval: { lower: 0.3, upper: 1, confidenceLevel: 0.95 },
      insufficientSample: true,
    });
    expect(reportMetricSchema.parse(small)).toEqual(small);
    expect(
      reportMetricSchema.safeParse({ ...small, confidenceInterval: null, insufficientSample: true })
        .success,
    ).toBe(true);
  });

  it("null mean requires null confidenceInterval", () => {
    expect(
      reportMetricSchema.safeParse({
        ...buildMetric("support_rate"),
        mean: null,
        confidenceInterval: { lower: 0.1, upper: 0.2 },
      }).success,
    ).toBe(false);
    expect(
      reportMetricSchema.safeParse({
        ...buildMetric("support_rate"),
        mean: null,
        confidenceInterval: null,
        judgmentSource: "unknown",
      }).success,
    ).toBe(true);
  });

  it("requires non-empty raw-three-value sourceBreakdown when judgmentSource is mixed", () => {
    const mixed = buildMetric("support_rate", {
      judgmentSource: "mixed",
      sourceBreakdown: [
        { source: "model_prejudgment", sampleSize: 6, mean: 0.8 },
        { source: "human_review", sampleSize: 3, mean: 0.6 },
        { source: "arbitration", sampleSize: 1, mean: 1 },
      ],
    });
    expect(reportMetricSchema.parse(mixed)).toEqual(mixed);
    expect(reportMetricSchema.safeParse({ ...mixed, sourceBreakdown: undefined }).success).toBe(
      false,
    );
    expect(reportMetricSchema.safeParse({ ...mixed, sourceBreakdown: [] }).success).toBe(false);
    expect(
      reportMetricSchema.safeParse({
        ...mixed,
        sourceBreakdown: [
          { source: "model_prejudgment", sampleSize: 6, mean: 0.8 },
          { source: "model_prejudgment", sampleSize: 4, mean: 0.7 },
        ],
      }).success,
    ).toBe(false);
    expect(
      reportMetricSchema.safeParse({
        ...mixed,
        judgmentSource: "mixed",
        sourceBreakdown: [{ source: "model_prejudgment", sampleSize: 10 }],
      }).success,
    ).toBe(false);
    // mixed 必须同时含 model_prejudgment 与 human_review / arbitration
    expect(
      reportMetricSchema.safeParse({
        ...mixed,
        sourceBreakdown: [
          { source: "model_prejudgment", sampleSize: 6, mean: 0.8 },
          { source: "human_review", sampleSize: 4, mean: 0.7 },
        ],
      }).success,
    ).toBe(true);
    expect(
      reportMetricSchema.safeParse({
        ...mixed,
        sourceBreakdown: [
          { source: "model_prejudgment", sampleSize: 6, mean: 0.8 },
          { source: "model_prejudgment", sampleSize: 4, mean: 0.7 },
        ],
      }).success,
    ).toBe(false);
    // 指标分解条目必须用 mean（不得用 count）
    expect(
      reportMetricSchema.safeParse({
        ...mixed,
        sourceBreakdown: [
          { source: "model_prejudgment", sampleSize: 6, count: 2 },
          { source: "human_review", sampleSize: 4, mean: 0.7 },
        ],
      }).success,
    ).toBe(false);
    // 非 mixed 来源与分解来源不得矛盾
    expect(
      reportMetricSchema.safeParse({
        ...buildMetric("support_rate"),
        judgmentSource: "human_gold",
        sourceBreakdown: [{ source: "model_prejudgment", sampleSize: 10, mean: 0.7 }],
      }).success,
    ).toBe(false);
    expect(
      reportMetricSchema.safeParse({
        ...buildMetric("support_rate"),
        judgmentSource: "model_prejudgment",
        sourceBreakdown: [
          { source: "model_prejudgment", sampleSize: 6, mean: 0.8 },
          { source: "arbitration", sampleSize: 4, mean: 0.6 },
        ],
      }).success,
    ).toBe(false);
    for (const source of ["model_prejudgment", "human_gold", "unknown"] as const) {
      expect(
        reportMetricSchema.safeParse({ ...buildMetric("support_rate"), judgmentSource: source })
          .success,
      ).toBe(true);
    }
    // S3：judgmentSource 为 null（不适用）或 unknown（来源缺失）时不得携带 sourceBreakdown
    const metricBreakdown = [{ source: "model_prejudgment", sampleSize: 10, mean: 0.8 }];
    expect(
      reportMetricSchema.safeParse({
        ...buildMetric("support_rate"),
        judgmentSource: null,
        sourceBreakdown: metricBreakdown,
      }).success,
    ).toBe(false);
    expect(
      reportMetricSchema.safeParse({
        ...buildMetric("support_rate"),
        judgmentSource: "unknown",
        sourceBreakdown: metricBreakdown,
      }).success,
    ).toBe(false);
  });

  it("validates breakdown entries (mean or count required, strict)", () => {
    expect(
      judgmentSourceBreakdownEntrySchema.safeParse({
        source: "human_review",
        sampleSize: 3,
        mean: null,
      }).success,
    ).toBe(true);
    expect(
      judgmentSourceBreakdownEntrySchema.safeParse({
        source: "arbitration",
        sampleSize: 1,
        count: 2,
      }).success,
    ).toBe(true);
    expect(
      judgmentSourceBreakdownEntrySchema.safeParse({ source: "arbitration", sampleSize: 1 })
        .success,
    ).toBe(false);
    expect(
      judgmentSourceBreakdownEntrySchema.safeParse({
        source: "human_gold",
        sampleSize: 1,
        mean: 0.5,
      }).success,
    ).toBe(false); // sourceBreakdown 仅用模块 4 原始三值
  });
});

describe("errorTypeStatSchema (C3-1 / C3-2 / C4-3)", () => {
  const stat = {
    errorType: "wrong_page_citation",
    count: 3,
    ratio: 0.3,
    judgmentSource: null,
  };

  it("requires judgmentSource, strict, and allows ratio null only on shape level", () => {
    expect(errorTypeStatSchema.parse(stat)).toEqual(stat);
    const { judgmentSource: _omit, ...without } = stat;
    expect(errorTypeStatSchema.safeParse(without).success).toBe(false);
    expect(errorTypeStatSchema.safeParse({ ...stat, ratio: 1.5 }).success).toBe(false);
    expect(errorTypeStatSchema.safeParse({ ...stat, count: -1 }).success).toBe(false);
    expect(errorTypeStatSchema.safeParse({ ...stat, extra: true }).success).toBe(false);
  });

  it("only cited_chunk_does_not_support may carry non-null judgmentSource", () => {
    for (const errorType of REPORT_ERROR_TYPES) {
      const candidate = { errorType, count: 1, ratio: 0.1, judgmentSource: "model_prejudgment" };
      expect(errorTypeStatSchema.safeParse(candidate).success).toBe(
        errorType === "cited_chunk_does_not_support",
      );
    }
    const mixed = {
      errorType: "cited_chunk_does_not_support",
      count: 2,
      ratio: 0.2,
      judgmentSource: "mixed",
      sourceBreakdown: [
        { source: "model_prejudgment", sampleSize: 2, count: 1 },
        { source: "arbitration", sampleSize: 1, count: 1 },
      ],
    };
    expect(errorTypeStatSchema.safeParse(mixed).success).toBe(true);
    expect(errorTypeStatSchema.safeParse({ ...mixed, sourceBreakdown: undefined }).success).toBe(
      false,
    );
    expect(
      errorTypeStatSchema.safeParse({
        ...mixed,
        judgmentSource: "unknown",
        sourceBreakdown: undefined,
      }).success,
    ).toBe(true);
    // S3：错误类型 judgmentSource 为 null 或 unknown 时不得携带 sourceBreakdown
    const errorBreakdown = [{ source: "model_prejudgment", sampleSize: 1, count: 1 }];
    expect(
      errorTypeStatSchema.safeParse({
        errorType: "cited_chunk_does_not_support",
        count: 1,
        ratio: 0.1,
        judgmentSource: null,
        sourceBreakdown: errorBreakdown,
      }).success,
    ).toBe(false);
    expect(
      errorTypeStatSchema.safeParse({
        errorType: "cited_chunk_does_not_support",
        count: 1,
        ratio: 0.1,
        judgmentSource: "unknown",
        sourceBreakdown: errorBreakdown,
      }).success,
    ).toBe(false);
  });
});

describe("outcomeDistribution & notCoveredRefusal", () => {
  it("validates refusal totals and rate", () => {
    const fixture = {
      total: 3,
      correctRefusalCount: 2,
      incorrectAnswerCount: 1,
      refusalRate: 2 / 3,
    };
    expect(notCoveredRefusalSchema.parse(fixture)).toEqual(fixture);
    expect(notCoveredRefusalSchema.safeParse({ ...fixture, total: 4 }).success).toBe(false);
    expect(notCoveredRefusalSchema.safeParse({ ...fixture, refusalRate: 0.5 }).success).toBe(false);
    expect(
      notCoveredRefusalSchema.safeParse({
        total: 0,
        correctRefusalCount: 0,
        incorrectAnswerCount: 0,
        refusalRate: null,
      }).success,
    ).toBe(true);
    expect(
      notCoveredRefusalSchema.safeParse({
        total: 0,
        correctRefusalCount: 0,
        incorrectAnswerCount: 0,
        refusalRate: 0,
      }).success,
    ).toBe(false);
  });

  it("requires outcome / count / ratio and strict fields", () => {
    expect(
      outcomeDistributionEntrySchema.safeParse({ outcome: "answered", count: 1, ratio: 0.1 })
        .success,
    ).toBe(true);
    expect(
      outcomeDistributionEntrySchema.safeParse({ outcome: "skipped", count: 1, ratio: 0.1 })
        .success,
    ).toBe(false);
    expect(
      outcomeDistributionEntrySchema.safeParse({ outcome: "answered", count: 1 }).success,
    ).toBe(false);
  });
});

describe("reportSummarySchema", () => {
  it("accepts a complete valid summary and returns identical data", () => {
    expect(reportSummarySchema.parse(report)).toEqual(report);
  });

  it("requires non-null sampleSize / generatedAt and metadata fields", () => {
    expect(reportSummarySchema.safeParse({ ...report, sampleSize: null }).success).toBe(false);
    expect(reportSummarySchema.safeParse({ ...report, generatedAt: null }).success).toBe(false);
    expect(reportSummarySchema.safeParse({ ...report, reportId: "not-a-uuid" }).success).toBe(
      false,
    );
    for (const field of [
      "reportId",
      "batchId",
      "evalDatasetVersionId",
      "configSnapshotId",
      "reportSchemaVersion",
      "metricDefinitionVersion",
      "statsMethodVersion",
      "confidenceLevel",
      "minSampleSize",
      "sampleSize",
      "generatedAt",
      "generatedBy",
      "metrics",
      "errorTypes",
      "outcomeDistribution",
      "notCoveredRefusal",
    ] as const) {
      const { [field]: _removed, ...without } = report;
      expect(reportSummarySchema.safeParse(without).success).toBe(false);
    }
  });

  it("locks fixed 8 metrics order and rejects missing / duplicate / extra metrics", () => {
    expect(
      reportSummarySchema.safeParse({ ...report, metrics: report.metrics.slice(0, 7) }).success,
    ).toBe(false);
    expect(
      reportSummarySchema.safeParse({
        ...report,
        metrics: [...report.metrics, buildMetric("mrr")],
      }).success,
    ).toBe(false);
    expect(
      reportSummarySchema.safeParse({
        ...report,
        metrics: [...report.metrics].reverse(),
      }).success,
    ).toBe(false);
    expect(
      reportSummarySchema.safeParse({
        ...report,
        metrics: report.metrics.map((metric, index) =>
          index === 0 ? { ...metric, key: "citation_recall" } : metric,
        ),
      }).success,
    ).toBe(false);
  });

  it("locks fixed 5 error types order, ratio = count / sampleSize, and count <= sampleSize", () => {
    expect(
      reportSummarySchema.safeParse({ ...report, errorTypes: report.errorTypes.slice(0, 4) })
        .success,
    ).toBe(false);
    expect(
      reportSummarySchema.safeParse({ ...report, errorTypes: [...report.errorTypes].reverse() })
        .success,
    ).toBe(false);
    const withRatioMismatch = report.errorTypes.map((stat, index) =>
      index === 2 ? { ...stat, ratio: 0.9 } : stat,
    );
    expect(
      reportSummarySchema.safeParse({ ...report, errorTypes: withRatioMismatch }).success,
    ).toBe(false);
    const withTooMany = report.errorTypes.map((stat, index) =>
      index === 2 ? { ...stat, count: 11 } : stat,
    );
    expect(reportSummarySchema.safeParse({ ...report, errorTypes: withTooMany }).success).toBe(
      false,
    );
  });

  it("accepts multiple error types per item (ratio sum may exceed 1, never normalized)", () => {
    const sampleSize = 2;
    const errorTypes = REPORT_ERROR_TYPES.map((errorType, index) => ({
      errorType,
      count: index < 2 ? 2 : 0,
      ratio: index < 2 ? 1 : 0,
      judgmentSource: null,
    }));
    const summary = {
      ...report,
      sampleSize,
      metrics: buildMetrics(),
      errorTypes,
      outcomeDistribution: buildOutcomes(sampleSize),
    };
    const parsed = reportSummarySchema.parse(summary);
    expect(parsed.errorTypes.reduce((sum, stat) => sum + (stat.ratio ?? 0), 0)).toBe(2);
  });

  it("handles sampleSize=0: all error types count 0 / ratio null and zero metrics", () => {
    const zeroSummary = {
      ...report,
      sampleSize: 0,
      metrics: zeroMetrics(),
      errorTypes: buildErrorTypes(0),
      outcomeDistribution: buildOutcomes(0),
    };
    expect(reportSummarySchema.parse(zeroSummary).sampleSize).toBe(0);
    const withCount = {
      ...zeroSummary,
      errorTypes: zeroSummary.errorTypes.map((stat, index) =>
        index === 0 ? { ...stat, count: 1 } : stat,
      ),
    };
    expect(reportSummarySchema.safeParse(withCount).success).toBe(false);
    const withRatio = {
      ...zeroSummary,
      errorTypes: zeroSummary.errorTypes.map((stat, index) =>
        index === 0 ? { ...stat, ratio: 0 } : stat,
      ),
    };
    expect(reportSummarySchema.safeParse(withRatio).success).toBe(false);
    expect(reportSummarySchema.safeParse({ ...zeroSummary, metrics: buildMetrics() }).success).toBe(
      false,
    );
  });

  it("locks 4 outcomes order, count sum = sampleSize and ratio = count / sampleSize", () => {
    expect(
      reportSummarySchema.safeParse({
        ...report,
        outcomeDistribution: report.outcomeDistribution.slice(0, 3),
      }).success,
    ).toBe(false);
    expect(
      reportSummarySchema.safeParse({
        ...report,
        outcomeDistribution: [...report.outcomeDistribution].reverse(),
      }).success,
    ).toBe(false);
    const badSum = report.outcomeDistribution.map((entry, index) =>
      index === 0 ? { ...entry, count: 9, ratio: 0.9 } : entry,
    );
    expect(reportSummarySchema.safeParse({ ...report, outcomeDistribution: badSum }).success).toBe(
      false,
    );
    const badRatio = report.outcomeDistribution.map((entry, index) =>
      index === 0 ? { ...entry, ratio: 0.5 } : entry,
    );
    expect(
      reportSummarySchema.safeParse({ ...report, outcomeDistribution: badRatio }).success,
    ).toBe(false);
  });

  it("rejects unknown fields (strict)", () => {
    expect(reportSummarySchema.safeParse({ ...report, workspaceId: BATCH_UUID }).success).toBe(
      false,
    );
    expect(reportSummarySchema.safeParse({ ...report, name: "报告" }).success).toBe(false);
  });

  it("enforces insufficientSample = metric.sampleSize > 0 && sampleSize < minSampleSize", () => {
    const underSample = report.metrics.map((metric, index) =>
      index === 3
        ? { ...metric, sampleSize: 3, sampleSizeItems: 3, insufficientSample: true }
        : metric,
    );
    expect(reportSummarySchema.safeParse({ ...report, metrics: underSample }).success).toBe(true);
    expect(
      reportSummarySchema.safeParse({
        ...report,
        metrics: underSample.map((metric, index) =>
          index === 3 ? { ...metric, insufficientSample: false } : metric,
        ),
      }).success,
    ).toBe(false);
    expect(
      reportSummarySchema.safeParse({
        ...report,
        metrics: report.metrics.map((metric, index) =>
          index === 3 ? { ...metric, insufficientSample: true } : metric,
        ),
      }).success,
    ).toBe(false);
    // 覆盖 minSampleSize=20 后，sampleSize=10 的指标应标样本不足（旧报告保留原值与阈值）
    expect(
      reportSummarySchema.safeParse({
        ...report,
        minSampleSize: 20,
        metrics: report.metrics.map((metric) => ({ ...metric, insufficientSample: true })),
      }).success,
    ).toBe(true);
  });

  it("cross-checks notCoveredRefusal against outcomeDistribution and sampleSize", () => {
    const withRefusal = {
      ...report,
      outcomeDistribution: [
        { outcome: "answered", count: 7, ratio: 0.7 },
        { outcome: "no_retrieval", count: 3, ratio: 0.3 },
        { outcome: "citation_check_failed", count: 0, ratio: 0 },
        { outcome: "model_judged_not_covered", count: 0, ratio: 0 },
      ],
      notCoveredRefusal: {
        total: 3,
        correctRefusalCount: 3,
        incorrectAnswerCount: 0,
        refusalRate: 1,
      },
    };
    expect(reportSummarySchema.safeParse(withRefusal).success).toBe(true);
    expect(
      reportSummarySchema.safeParse({
        ...withRefusal,
        notCoveredRefusal: {
          total: 4,
          correctRefusalCount: 4,
          incorrectAnswerCount: 0,
          refusalRate: 1,
        },
      }).success,
    ).toBe(false); // 非 answered 仅 3 题，correctRefusalCount 不能超过
    expect(
      reportSummarySchema.safeParse({
        ...withRefusal,
        notCoveredRefusal: {
          total: 1,
          correctRefusalCount: 0,
          incorrectAnswerCount: 1,
          refusalRate: 0,
        },
      }).success,
    ).toBe(true);
    expect(
      reportSummarySchema.safeParse({
        ...withRefusal,
        notCoveredRefusal: {
          total: 11,
          correctRefusalCount: 7,
          incorrectAnswerCount: 4,
          refusalRate: 7 / 11,
        },
      }).success,
    ).toBe(false); // total 不得超过 sampleSize，correct 不得超过非 answered 计数
  });
});

describe("dimensionRowSchema & dimensions response (C2 / C3-6 / S-14)", () => {
  const row = {
    dimensionKey: "ch1",
    label: "第 1 章",
    sampleSize: 10,
    metrics: buildMetrics(),
    errorTypes: buildErrorTypes(10),
    outcomeDistribution: buildOutcomes(10),
    notCoveredRefusal,
  };

  it("accepts a full row with flags and rejects invalid flags or missing fields", () => {
    expect(dimensionRowSchema.parse({ ...row, flags: ["cross_chapter"] })).toEqual({
      ...row,
      flags: ["cross_chapter"],
    });
    expect(
      dimensionRowSchema.safeParse({ ...row, flags: ["cross_chapter", "cross_chapter"] }).success,
    ).toBe(false);
    expect(dimensionRowSchema.safeParse({ ...row, flags: ["unknown_flag"] }).success).toBe(false);
    expect(dimensionRowSchema.safeParse(row).success).toBe(true);
    const { outcomeDistribution: _o, ...withoutOutcome } = row;
    expect(dimensionRowSchema.safeParse(withoutOutcome).success).toBe(false);
    expect(dimensionRowSchema.safeParse({ ...row, sampleSize: -1 }).success).toBe(false);
  });

  it("applies the same ratio rules as summary", () => {
    expect(
      dimensionRowSchema.safeParse({
        ...row,
        errorTypes: row.errorTypes.map((stat, index) =>
          index === 0 ? { ...stat, ratio: 0.5 } : stat,
        ),
      }).success,
    ).toBe(false);
    expect(
      dimensionRowSchema.safeParse({
        ...row,
        sampleSize: 0,
        metrics: zeroMetrics(),
        errorTypes: buildErrorTypes(0),
        outcomeDistribution: buildOutcomes(0),
      }).success,
    ).toBe(true);
  });

  it("accepts eval_batch dimension and enforces rowsAdditive / aggregationNotice rules", () => {
    expect(
      reportDimensionsResponseSchema.parse({
        dimension: "eval_batch",
        rows: [{ ...row, dimensionKey: "batch-1", label: "batch-1" }],
        rowsAdditive: true,
      }),
    ).toBeTruthy();
    expect(
      reportDimensionsResponseSchema.safeParse({
        dimension: "chapter",
        rows: [{ ...row, flags: ["unassigned"] }],
        rowsAdditive: false,
        aggregationNotice: "跨章题项在多章重复计入，各行不可直接相加",
      }).success,
    ).toBe(true);
    expect(
      reportDimensionsResponseSchema.safeParse({
        dimension: "chapter",
        rows: [row],
        rowsAdditive: true,
        aggregationNotice: "跨章题项在多章重复计入，各行不可直接相加",
      }).success,
    ).toBe(false);
    expect(
      reportDimensionsResponseSchema.safeParse({
        dimension: "chapter",
        rows: [row],
        rowsAdditive: false,
      }).success,
    ).toBe(false);
    expect(
      reportDimensionsResponseSchema.safeParse({
        dimension: "question_type",
        rows: [row],
        rowsAdditive: false,
      }).success,
    ).toBe(false);
    // 空维度返回 rows: []（不填 0 值行）；非章节维度 rowsAdditive 必须为 true；未知字段拒绝
    expect(
      reportDimensionsResponseSchema.safeParse({
        dimension: "course",
        rows: [],
        rowsAdditive: true,
      }).success,
    ).toBe(true);
    expect(
      reportDimensionsResponseSchema.safeParse({
        dimension: "eval_batch",
        rows: [{ ...row, dimensionKey: "batch-1", label: "batch-1" }],
        rowsAdditive: true,
        extra: 1,
      }).success,
    ).toBe(false);
  });

  it("accepts all five dimensions in query and rejects unknown ones", () => {
    for (const dimension of ["course", "handout", "chapter", "question_type", "eval_batch"]) {
      expect(reportDimensionsQuerySchema.safeParse({ dimension }).success).toBe(true);
    }
    expect(reportDimensionsQuerySchema.safeParse({}).success).toBe(true);
    expect(reportDimensionsQuerySchema.safeParse({ dimension: "batch" }).success).toBe(false);
    expect(reportDimensionsQuerySchema.safeParse({ dimension: "chapter", extra: 1 }).success).toBe(
      false,
    );
  });
});

describe("filters & pagination (C2 / C3-3)", () => {
  it("allows five dimensions as a pair, errorType and failureOnly, strict", () => {
    expect(reportFiltersSchema.safeParse({}).success).toBe(true);
    expect(reportFiltersSchema.safeParse({ errorType: "wrong_page_citation" }).success).toBe(true);
    expect(reportFiltersSchema.safeParse({ failureOnly: true }).success).toBe(true);
    expect(
      reportFiltersSchema.safeParse({
        dimension: "eval_batch",
        dimensionKey: "batch-1",
        failureOnly: false,
      }).success,
    ).toBe(true);
    expect(
      reportFiltersSchema.safeParse({
        dimension: "chapter",
        dimensionKey: "ch1",
        errorType: "wrong_page_citation",
      }).success,
    ).toBe(true);
    expect(reportFiltersSchema.safeParse({ dimension: "chapter" }).success).toBe(false);
    expect(reportFiltersSchema.safeParse({ dimensionKey: "ch1" }).success).toBe(false);
    expect(reportFiltersSchema.safeParse({ dimension: "unknown", dimensionKey: "x" }).success).toBe(
      false,
    );
    expect(
      reportFiltersSchema.safeParse({ dimension: "chapter", dimensionKey: "ch1", extra: 1 })
        .success,
    ).toBe(false);
    expect(reportFiltersSchema.safeParse({ failureOnly: "true" }).success).toBe(false);
  });

  it("paginates /items with default 20 and max 100", () => {
    expect(reportItemsQuerySchema.parse({})).toEqual({
      limit: REPORT_ITEMS_DEFAULT_LIMIT,
      offset: 0,
    });
    expect(reportItemsQuerySchema.parse({ limit: 100, offset: 10, failureOnly: true })).toEqual({
      limit: 100,
      offset: 10,
      failureOnly: true,
    });
    expect(reportItemsQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(reportItemsQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(reportItemsQuerySchema.safeParse({ offset: -1 }).success).toBe(false);
    expect(
      reportItemsQuerySchema.safeParse({ dimension: "eval_batch", dimensionKey: "batch-1" })
        .success,
    ).toBe(true);
    // extend 后仍继承 reportFiltersSchema 的 dimension/dimensionKey 成对校验与 strict
    expect(reportItemsQuerySchema.safeParse({ dimension: "chapter" }).success).toBe(false);
    expect(reportItemsQuerySchema.safeParse({ dimensionKey: "ch-001" }).success).toBe(false);
    expect(reportItemsQuerySchema.safeParse({ unknown: "x" }).success).toBe(false);
    expect(
      reportItemsQuerySchema.safeParse({ dimension: "chapter", dimensionKey: "ch-001", extra: 1 })
        .success,
    ).toBe(false);
  });

  it("lists reports with datasetVersionId only, default 20 / max 100", () => {
    expect(reportListQuerySchema.parse({})).toEqual({ limit: 20, offset: 0 });
    expect(
      reportListQuerySchema.parse({ datasetVersionId: BATCH_UUID, limit: 100, offset: 5 }),
    ).toEqual({ datasetVersionId: BATCH_UUID, limit: 100, offset: 5 });
    expect(reportListQuerySchema.safeParse({ datasetVersionId: "ds-v1" }).success).toBe(false);
    expect(reportListQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(reportListQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(reportListQuerySchema.safeParse({ offset: -1 }).success).toBe(false);
    expect(reportListQuerySchema.safeParse({ courseId: BATCH_UUID }).success).toBe(false);
  });

  it("validates report list rows and response", () => {
    const row = {
      batchId: "batch-1",
      evalDatasetVersionId: "ds-v1",
      evalDatasetVersionLabel: "期末 A 卷",
      configSnapshotId: "cfg-1",
      configSnapshotLabel: "基线配置",
      isBaseline: true,
      status: "partially_failed",
      processed: 10,
      total: 150,
      reportAvailable: false,
      generatedAt: null,
      createdAt: GENERATED_AT,
    };
    expect(reportListRowSchema.parse(row)).toEqual(row);
    expect(reportListRowSchema.safeParse({ ...row, status: "running" }).success).toBe(true);
    expect(reportListRowSchema.safeParse({ ...row, status: "succeeded" }).success).toBe(false);
    expect(reportListRowSchema.safeParse({ ...row, state: "completed" }).success).toBe(false);
    // reportAvailable 必须与 generatedAt !== null 一致
    expect(
      reportListRowSchema.safeParse({ ...row, reportAvailable: true, generatedAt: GENERATED_AT })
        .success,
    ).toBe(true);
    expect(reportListRowSchema.safeParse({ ...row, reportAvailable: true }).success).toBe(false);
    expect(
      reportListRowSchema.safeParse({ ...row, reportAvailable: false, generatedAt: GENERATED_AT })
        .success,
    ).toBe(false);
    const response = { items: [row], total: 1, limit: 20, offset: 0 };
    expect(reportListResponseSchema.parse(response)).toEqual(response);
    expect(reportListResponseSchema.safeParse({ ...response, limit: 101 }).success).toBe(false);
  });
});

describe("bundle response & eval batch alignment (C3-4 / C4-4)", () => {
  const batch = {
    batchId: "batch-1",
    evalDatasetVersionId: "ds-v1",
    configSnapshotId: "cfg-1",
    status: "completed",
    processed: 10,
    total: 10,
    createdAt: GENERATED_AT,
    finishedAt: GENERATED_AT,
    error: null,
    label: "基线批次",
    experimentId: BATCH_UUID,
  };

  it("requires non-null report, completed batch and matching report / batch metadata", () => {
    expect(reportBundleResponseSchema.parse({ report, batch })).toEqual({ report, batch });
    expect(reportBundleResponseSchema.safeParse({ report: null, batch }).success).toBe(false);
    expect(
      reportBundleResponseSchema.safeParse({
        report,
        batch: { ...batch, status: "partially_failed" },
      }).success,
    ).toBe(false);
    expect(
      reportBundleResponseSchema.safeParse({ report, batch: { ...batch, experimentId: null } })
        .success,
    ).toBe(true);
    expect(
      reportBundleResponseSchema.safeParse({
        report: { ...report, batchId: "batch-2" },
        batch,
      }).success,
    ).toBe(false);
    expect(
      reportBundleResponseSchema.safeParse({
        report: { ...report, evalDatasetVersionId: "ds-v2" },
        batch,
      }).success,
    ).toBe(false);
    expect(
      reportBundleResponseSchema.safeParse({
        report: { ...report, configSnapshotId: "cfg-2" },
        batch,
      }).success,
    ).toBe(false);
    const { status: _status, ...withoutStatus } = batch;
    expect(
      reportBundleResponseSchema.safeParse({
        report,
        batch: { ...withoutStatus, state: "completed" },
      }).success,
    ).toBe(false);
    expect(reportBundleResponseSchema.safeParse({ report, batch, extra: 1 }).success).toBe(false);
  });
});

describe("chunk locator, validation record & item detail (C3-6)", () => {
  it("reportChunkLocatorSchema uses charStart / charEnd and rejects citedPage / chunkCharRange", () => {
    expect(reportChunkLocatorSchema.parse(chunkLocator)).toEqual(chunkLocator);
    const { locator: _locator, ...withoutLocator } = chunkLocator;
    expect(reportChunkLocatorSchema.safeParse(withoutLocator).success).toBe(true);
    expect(reportChunkLocatorSchema.safeParse({ ...chunkLocator, citedPage: 5 }).success).toBe(
      false,
    );
    expect(
      reportChunkLocatorSchema.safeParse({ ...chunkLocator, chunkCharRange: { start: 0, end: 5 } })
        .success,
    ).toBe(false);
    expect(
      reportChunkLocatorSchema.safeParse({ ...chunkLocator, charStart: 180, charEnd: 100 }).success,
    ).toBe(false);
    expect(
      reportChunkLocatorSchema.safeParse({ ...chunkLocator, charStart: 100, charEnd: 100 }).success,
    ).toBe(false);
    expect(
      reportChunkLocatorSchema.safeParse({ ...chunkLocator, handoutVersionId: "handout-1" })
        .success,
    ).toBe(false);
    expect(
      reportChunkLocatorSchema.safeParse({
        ...chunkLocator,
        locator: { page: 9, charStart: 100, charEnd: 180 },
      }).success,
    ).toBe(false);
    expect(
      reportChunkLocatorSchema.safeParse({
        ...chunkLocator,
        locator: { page: 5, charStart: 0, charEnd: 180 },
      }).success,
    ).toBe(false);
    expect(
      reportChunkLocatorSchema.safeParse({
        ...chunkLocator,
        locator: { page: 5, charStart: 100, charEnd: 200 },
      }).success,
    ).toBe(false);
  });

  it("evalValidationRecordSchema accepts optional supportSource raw three values", () => {
    for (const supportSource of SUPPORT_SOURCES) {
      expect(
        evalValidationRecordSchema.safeParse({
          validationRecordId: "vr-1",
          supportLevel: "fully_supported",
          supportSource,
          errorTypes: [],
        }).success,
      ).toBe(true);
    }
    expect(
      evalValidationRecordSchema.safeParse({
        validationRecordId: "vr-1",
        supportLevel: "fully_supported",
        supportSource: "human_gold",
        errorTypes: [],
      }).success,
    ).toBe(false);
    expect(
      evalValidationRecordSchema.safeParse({
        validationRecordId: "vr-1",
        supportLevel: "weak",
        errorTypes: [],
      }).success,
    ).toBe(false);
    expect(
      evalValidationRecordSchema.safeParse({
        validationRecordId: "vr-1",
        supportLevel: null,
        errorTypes: [],
        extra: 1,
      }).success,
    ).toBe(false);
  });

  it("evalItemResultSchema accepts optional itemOrder / chunks and stays strict", () => {
    const parsed = evalItemResultSchema.parse({
      ...item,
      itemOrder: 0,
      chunks: [chunkLocator],
    });
    expect(parsed.itemOrder).toBe(0);
    expect(parsed.chunks?.[0]?.chunkId).toBe("chunk-001");
    expect(evalItemResultSchema.safeParse(item).success).toBe(true);
    expect(evalItemResultSchema.safeParse({ ...item, extra: 1 }).success).toBe(false);
    expect(evalItemResultSchema.safeParse({ ...item, itemOrder: -1 }).success).toBe(false);
    expect(
      evalItemResultSchema.safeParse({ ...item, chunks: [{ ...chunkLocator, citedPage: 5 }] })
        .success,
    ).toBe(false);
    expect(
      evalItemResultSchema.safeParse({
        ...item,
        goldChunks: [
          { chunkId: "chunk-gold-1", handoutVersionId: HANDOUT_VERSION_ID, citedPage: 5 },
        ],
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
      }).success,
    ).toBe(true);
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

  it("keeps citation invariants (no chunkId, duplicate citationId rejected, outcome semantics)", () => {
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

  it("reportItemDetailSchema extends evalItemResultSchema with referenceAnswer / regeneratedCount / required chunks", () => {
    expect(reportItemDetailSchema.parse(detail)).toEqual(detail);
    expect(reportItemDetailResponseSchema.parse({ item: detail })).toEqual({ item: detail });
    expect(reportItemDetailSchema.safeParse({ ...detail, regeneratedCount: 0 }).success).toBe(true);
    expect(reportItemDetailSchema.safeParse({ ...detail, regeneratedCount: 2 }).success).toBe(
      false,
    );
    expect(reportItemDetailSchema.safeParse({ ...detail, referenceAnswer: "" }).success).toBe(
      false,
    );
    const { chunks: _remove, ...withoutChunks } = detail;
    expect(reportItemDetailSchema.safeParse(withoutChunks).success).toBe(false);
    expect(reportItemDetailSchema.safeParse({ ...detail, extra: 1 }).success).toBe(false);
    // 详情复用 chunks（必填），不得再并存旧字段 chunkLocators
    expect(
      reportItemDetailSchema.safeParse({ ...detail, chunkLocators: [chunkLocator] }).success,
    ).toBe(false);
    expect("chunkLocators" in reportItemDetailSchema.shape).toBe(false);
    expect("chunks" in reportItemDetailSchema.shape).toBe(true);
    // 继承父级 superRefine：重复 citationId / answered 语义仍被拒绝
    expect(
      reportItemDetailSchema.safeParse({
        ...detail,
        citations: [citation, { ...citation, claimId: "claim-2" }],
      }).success,
    ).toBe(false);
    expect(reportItemDetailSchema.safeParse({ ...detail, answer: null }).success).toBe(false);
    expect("claimCitationPairs" in reportItemDetailSchema.shape).toBe(false);
    // outcome 与 regeneratedCount 一致性（同模块 3 qaAskResponseSchema）
    expect(
      reportItemDetailSchema.safeParse({
        ...detail,
        outcome: "no_retrieval",
        answer: null,
        citations: [],
        regeneratedCount: 0,
      }).success,
    ).toBe(true);
    expect(
      reportItemDetailSchema.safeParse({
        ...detail,
        outcome: "no_retrieval",
        answer: null,
        citations: [],
        regeneratedCount: 1,
      }).success,
    ).toBe(false);
    expect(
      reportItemDetailSchema.safeParse({
        ...detail,
        outcome: "citation_check_failed",
        answer: null,
        citations: [],
        regeneratedCount: 1,
      }).success,
    ).toBe(true);
    expect(
      reportItemDetailSchema.safeParse({
        ...detail,
        outcome: "citation_check_failed",
        answer: null,
        citations: [],
        regeneratedCount: 0,
      }).success,
    ).toBe(false);
  });

  it("reportItemsResponseSchema & reportItemDetailResponseSchema wrap pagination", () => {
    const response = { items: [item], total: 1, limit: 20, offset: 0 };
    expect(reportItemsResponseSchema.parse(response)).toEqual(response);
    expect(reportItemsResponseSchema.safeParse({ items: [item], total: 1 }).success).toBe(false);
    expect(reportItemsResponseSchema.safeParse({ ...response, limit: 101 }).success).toBe(false);
    expect(reportItemDetailResponseSchema.safeParse({ item: detail, extra: 1 }).success).toBe(
      false,
    );
  });
});

describe("error-types response (fixed 5 items in order)", () => {
  it("accepts fixed 5 and rejects other lengths / order", () => {
    expect(
      reportErrorTypesResponseSchema.safeParse({ errorTypes: buildErrorTypes(10) }).success,
    ).toBe(true);
    expect(
      reportErrorTypesResponseSchema.safeParse({ errorTypes: buildErrorTypes(10).slice(0, 4) })
        .success,
    ).toBe(false);
    expect(
      reportErrorTypesResponseSchema.safeParse({
        errorTypes: [...buildErrorTypes(10)].reverse(),
      }).success,
    ).toBe(false);
    expect(
      reportErrorTypesResponseSchema.safeParse({ errorTypes: buildErrorTypes(10), extra: 1 })
        .success,
    ).toBe(false);
  });
});

describe("comparison contracts (P1, C4-5)", () => {
  const comparisonBatch = (batchId: string, overrides: object = {}) => ({
    batchId,
    label: null,
    configSnapshotId: "cfg-1",
    isBaseline: false,
    metrics: buildMetrics(),
    errorTypes: buildErrorTypes(10),
    outcomeDistribution: buildOutcomes(10),
    notCoveredRefusal,
    ...overrides,
  });

  const metricDeltas = () =>
    REPORT_METRIC_KEYS.map((key) => ({ key, delta: key === "mrr" ? 0.05 : null }));
  const errorTypeDeltas = () =>
    REPORT_ERROR_TYPES.map((errorType, index) => ({
      errorType,
      delta: index === 0 ? -1 : 0,
    }));

  const compareResponse = () => ({
    baselineBatchId: BATCH_UUID,
    experimentId: null,
    batches: [
      comparisonBatch(BATCH_UUID, { isBaseline: true, label: "基线" }),
      comparisonBatch(BATCH_UUID_2),
    ],
    deltas: [
      { batchId: BATCH_UUID, metrics: metricDeltas(), errorTypes: errorTypeDeltas() },
      { batchId: BATCH_UUID_2, metrics: metricDeltas(), errorTypes: errorTypeDeltas() },
    ],
    configDiff: [
      { batchId: BATCH_UUID, diffs: [] },
      {
        batchId: BATCH_UUID_2,
        diffs: [
          { path: "retrieval.topK", kind: "changed", before: 5, after: 8 },
          { path: "prompt.version", kind: "added", before: null, after: "v2" },
          {
            path: "split.legacy",
            kind: "removed",
            before: { enabled: true, weights: [1, 2] },
            after: null,
          },
        ],
      },
    ],
  });

  it("reportCompareRequestSchema enforces 2–10 unique uuids and baseline membership", () => {
    expect(reportCompareRequestSchema.parse({ batchIds: [BATCH_UUID, BATCH_UUID_2] })).toEqual({
      batchIds: [BATCH_UUID, BATCH_UUID_2],
    });
    expect(
      reportCompareRequestSchema.safeParse({
        batchIds: [BATCH_UUID, BATCH_UUID_2],
        baselineBatchId: BATCH_UUID_2,
      }).success,
    ).toBe(true);
    expect(reportCompareRequestSchema.safeParse({ batchIds: [BATCH_UUID] }).success).toBe(false);
    expect(
      reportCompareRequestSchema.safeParse({
        batchIds: Array.from({ length: 11 }, (_, index) => {
          const suffix = String(index + 1).padStart(12, "0");
          return `11111111-1111-4111-8111-${suffix}`;
        }),
      }).success,
    ).toBe(false);
    expect(
      reportCompareRequestSchema.safeParse({ batchIds: [BATCH_UUID, BATCH_UUID] }).success,
    ).toBe(false);
    expect(reportCompareRequestSchema.safeParse({ batchIds: ["batch-1", "batch-2"] }).success).toBe(
      false,
    );
    expect(
      reportCompareRequestSchema.safeParse({
        batchIds: [BATCH_UUID, BATCH_UUID_2],
        baselineBatchId: REPORT_UUID,
      }).success,
    ).toBe(false);
    expect(
      reportCompareRequestSchema.safeParse({
        batchIds: [BATCH_UUID, BATCH_UUID_2],
        extra: 1,
      }).success,
    ).toBe(false);
  });

  it("reportComparisonBatchSchema validates metrics order, error types and outcome ratios", () => {
    expect(reportComparisonBatchSchema.parse(comparisonBatch(BATCH_UUID))).toEqual(
      comparisonBatch(BATCH_UUID),
    );
    expect(
      reportComparisonBatchSchema.safeParse({
        ...comparisonBatch(BATCH_UUID),
        metrics: buildMetrics().slice(0, 7),
      }).success,
    ).toBe(false);
    expect(
      reportComparisonBatchSchema.safeParse({
        ...comparisonBatch(BATCH_UUID),
        errorTypes: buildErrorTypes(10).map((stat, index) =>
          index === 0 ? { ...stat, ratio: 0.4 } : stat,
        ),
      }).success,
    ).toBe(false);
    expect(
      reportComparisonBatchSchema.safeParse({
        ...comparisonBatch(BATCH_UUID),
        outcomeDistribution: buildOutcomes(10).map((entry, index) =>
          index === 0 ? { ...entry, ratio: 0.1 } : entry,
        ),
      }).success,
    ).toBe(false);
    expect(
      reportComparisonBatchSchema.safeParse({ ...comparisonBatch(BATCH_UUID), extra: 1 }).success,
    ).toBe(false);
  });

  it("reportDeltaSchema locks 8 metric deltas / 5 error deltas in order with signed ranges", () => {
    const valid = { batchId: BATCH_UUID, metrics: metricDeltas(), errorTypes: errorTypeDeltas() };
    expect(reportDeltaSchema.parse(valid)).toEqual(valid);
    expect(
      reportDeltaSchema.safeParse({ ...valid, metrics: [...valid.metrics].reverse() }).success,
    ).toBe(false);
    expect(
      reportDeltaSchema.safeParse({ ...valid, errorTypes: valid.errorTypes.slice(0, 4) }).success,
    ).toBe(false);
    expect(
      reportDeltaSchema.safeParse({
        ...valid,
        metrics: valid.metrics.map((delta, index) =>
          index === 0 ? { ...delta, delta: 1.5 } : delta,
        ),
      }).success,
    ).toBe(false);
    expect(
      reportDeltaSchema.safeParse({
        ...valid,
        errorTypes: valid.errorTypes.map((delta, index) =>
          index === 0 ? { ...delta, delta: 1.5 } : delta,
        ),
      }).success,
    ).toBe(false);
  });

  it("reportConfigDiffEntrySchema reuses { path, kind, before, after } with JSON values", () => {
    for (const entry of [
      { path: "a.b", kind: "changed", before: 1, after: 2 },
      { path: "a.b", kind: "added", before: null, after: "x" },
      { path: "a.b", kind: "removed", before: [1, { nested: true }], after: null },
    ]) {
      expect(reportConfigDiffEntrySchema.safeParse(entry).success).toBe(true);
    }
    expect(
      reportConfigDiffEntrySchema.safeParse({ path: "a", kind: "renamed", before: 1, after: 2 })
        .success,
    ).toBe(false);
    expect(
      reportConfigDiffEntrySchema.safeParse({ path: "a", kind: "changed", before: 1 }).success,
    ).toBe(false);
    expect(
      reportConfigDiffEntrySchema.safeParse({
        path: "a",
        kind: "changed",
        before: undefined,
        after: 2,
      }).success,
    ).toBe(false);
  });

  it("reportCompareResponseSchema validates baseline / batch membership", () => {
    expect(reportCompareResponseSchema.parse(compareResponse())).toEqual(compareResponse());
    expect(
      reportCompareResponseSchema.safeParse({
        ...compareResponse(),
        baselineBatchId: REPORT_UUID,
      }).success,
    ).toBe(false);
    expect(
      reportCompareResponseSchema.safeParse({
        ...compareResponse(),
        batches: [comparisonBatch(BATCH_UUID), comparisonBatch(BATCH_UUID)],
      }).success,
    ).toBe(false);
    expect(
      reportCompareResponseSchema.safeParse({
        ...compareResponse(),
        experimentId: REPORT_UUID,
      }).success,
    ).toBe(true);
    const withUnknownDelta = compareResponse();
    withUnknownDelta.deltas.push({
      batchId: REPORT_UUID,
      metrics: metricDeltas(),
      errorTypes: errorTypeDeltas(),
    });
    expect(reportCompareResponseSchema.safeParse(withUnknownDelta).success).toBe(false);
    const withDuplicateDelta = compareResponse();
    withDuplicateDelta.deltas.push({
      batchId: BATCH_UUID_2,
      metrics: metricDeltas(),
      errorTypes: errorTypeDeltas(),
    });
    expect(reportCompareResponseSchema.safeParse(withDuplicateDelta).success).toBe(false);
    const withDuplicateConfigDiff = compareResponse();
    withDuplicateConfigDiff.configDiff.push({ batchId: BATCH_UUID_2, diffs: [] });
    expect(reportCompareResponseSchema.safeParse(withDuplicateConfigDiff).success).toBe(false);
  });
});

describe("server export contracts (P1, C6 / C7)", () => {
  const downloadPath = `/api/reports/batch-1/exports/${EXPORT_UUID}`;

  it("create request accepts only csv / pdf and is strict", () => {
    expect(reportExportCreateRequestSchema.parse({ format: "csv" })).toEqual({ format: "csv" });
    expect(reportExportCreateRequestSchema.parse({ format: "pdf" })).toEqual({ format: "pdf" });
    expect(reportExportCreateRequestSchema.safeParse({ format: "png" }).success).toBe(false);
    expect(reportExportCreateRequestSchema.safeParse({ format: "xlsx" }).success).toBe(false);
    expect(reportExportCreateRequestSchema.safeParse({}).success).toBe(false);
    expect(reportExportCreateRequestSchema.safeParse({ format: "csv", extra: 1 }).success).toBe(
      false,
    );
  });

  it("create response requires redacted=true, ready status and same-origin downloadPath", () => {
    const valid = {
      exportId: EXPORT_UUID,
      format: "csv",
      status: "ready",
      redacted: true,
      sizeBytes: 2048,
      createdAt: exportCreatedAt,
      expiresAt: exportExpiresAt,
      downloadPath,
    };
    expect(reportExportCreateResponseSchema.parse(valid)).toEqual(valid);
    expect(reportExportCreateResponseSchema.safeParse({ ...valid, redacted: false }).success).toBe(
      false,
    );
    expect(reportExportCreateResponseSchema.safeParse({ ...valid, status: "failed" }).success).toBe(
      false,
    );
    for (const badPath of [
      "https://example.supabase.co/storage/v1/object/report-exports/x.csv",
      "//example.supabase.co/x.csv",
      "/storage/v1/object/x.csv",
      `/api/reports/batch-1/exports/${EXPORT_UUID}?token=abc`,
      `/api/reports/batch-1/exports/${EXPORT_UUID}#frag`,
      `/api/reports/../other/exports/${EXPORT_UUID}`,
      "/api/reports/%2e%2e/batch-1/exports/%2e%2e/admin",
      `/api/reports/batch-1/exports/${REPORT_UUID}`,
    ]) {
      expect(
        reportExportCreateResponseSchema.safeParse({ ...valid, downloadPath: badPath }).success,
      ).toBe(false);
    }
    expect(
      reportExportCreateResponseSchema.safeParse({ ...valid, expiresAt: exportCreatedAt }).success,
    ).toBe(false);
    expect(
      reportExportCreateResponseSchema.safeParse({ ...valid, exportId: "not-uuid" }).success,
    ).toBe(false);
    expect(reportExportCreateResponseSchema.safeParse({ ...valid, extra: 1 }).success).toBe(false);
  });

  it("export record exposes audit metadata only and enforces ready / expired semantics", () => {
    expect(reportExportRecordSchema.parse(exportRecord)).toEqual(exportRecord);
    expect(
      reportExportRecordSchema.safeParse({ ...exportRecord, status: "expired", sizeBytes: null })
        .success,
    ).toBe(true);
    expect(
      reportExportRecordSchema.safeParse({ ...exportRecord, status: "failed", sizeBytes: null })
        .success,
    ).toBe(true);
    expect(reportExportRecordSchema.safeParse({ ...exportRecord, sizeBytes: null }).success).toBe(
      false,
    );
    expect(reportExportRecordSchema.safeParse({ ...exportRecord, redacted: false }).success).toBe(
      false,
    );
    expect(
      reportExportRecordSchema.safeParse({ ...exportRecord, storagePath: "reports/x/y.csv" })
        .success,
    ).toBe(false);
    expect(
      reportExportRecordSchema.safeParse({ ...exportRecord, expiresAt: exportCreatedAt }).success,
    ).toBe(false);
    expect(reportExportsListResponseSchema.parse({ exports: [exportRecord] })).toEqual({
      exports: [exportRecord],
    });
    expect(reportExportsListResponseSchema.safeParse({ exports: [], extra: 1 }).success).toBe(
      false,
    );
  });
});
