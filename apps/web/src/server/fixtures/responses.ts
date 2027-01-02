import {
  authSessionSchema,
  dimensionRowSchema,
  errorTypeStatSchema,
  evalBatchProgressSchema,
  evalBatchSummarySchema,
  evalItemResultSchema,
  evalOptionsSchema,
  evalValidationRecordSchema,
  kbCloudStatusSchema,
  qaAskResponseSchema,
  qaCitationSchema,
  qaDroppedSummarySchema,
  qaRecordSchema,
  REPORT_ITEMS_DEFAULT_LIMIT,
  reportBundleResponseSchema,
  reportDimensionsResponseSchema,
  reportItemsResponseSchema,
  reportMetricSchema,
  reportSummarySchema,
  type AuthSession,
  type ErrorTypeStat,
  type EvalBatchProgress,
  type EvalBatchSummary,
  type EvalItemResult,
  type EvalOptions,
  type KbCloudStatus,
  type QaAskResponse,
  type QaCitation,
  type QaRecord,
  type ReportBundleResponse,
  type ReportDimensionsResponse,
  type ReportItemsResponse,
  type ReportMetric,
  type ReportSummary,
} from "@handout/contracts";

/**
 * BFF 域 fixture 响应（计划 v2 §3.6 / §3.7；仅 `HANDOUT_FIXTURE_MODE=1` 且 `NODE_ENV !== "production"` 时使用）。
 *
 * - BFF 域与渲染端域双向隔离，本文件只依赖 `@handout/contracts`，不 import `adapters/`、`components/` 等；
 * - 全部为合成 / 脱敏小样本与合成 UUID；每个响应经契约 schema 校验；
 * - fixture 分支在转发前直接返回本文件响应，绝不调用 NestJS / 模型 / 外部网络。
 */
export const BFF_FIXTURE_IDS = {
  course: "b1111111-1111-4111-8111-111111111101",
  handout: "b2222222-2222-4222-8222-222222222201",
  handoutVersion: "b3333333-3333-4333-8333-333333333301",
  configSnapshot: "b4444444-4444-4444-8444-444444444401",
  datasetVersion: "b4444444-4444-4444-8444-444444444402",
  batch: "b6666666-6666-4666-8666-666666666601",
  batchRunning: "b6666666-6666-4666-8666-666666666602",
  batchFailed: "b6666666-6666-4666-8666-666666666603",
  batchQueued: "b6666666-6666-4666-8666-666666666604",
  workspace: "b7777777-7777-4777-8777-777777777701",
  user: "b7777777-7777-4777-8777-777777777702",
  qaRecord: "b5555555-5555-4555-8555-555555555501",
  request: "b5555555-5555-4555-8555-555555555502",
  createdAt: "2027-01-01T10:00:00.000Z",
  updatedAt: "2027-01-01T10:05:00.000Z",
} as const;

export function fixtureAuthSession(): AuthSession {
  return authSessionSchema.parse({
    status: "authenticated",
    user: {
      id: BFF_FIXTURE_IDS.user,
      displayName: "合成样例用户",
      email: "fixture@example.edu",
    },
    workspace: { id: BFF_FIXTURE_IDS.workspace, name: "合成样例课程组" },
  });
}

export function fixtureAnonymousAuthSession(): AuthSession {
  return authSessionSchema.parse({ status: "anonymous", user: null, workspace: null });
}

export function fixtureUnavailableAuthSession(): AuthSession {
  return authSessionSchema.parse({
    status: "unavailable",
    reason: "NOT_CONFIGURED",
    user: null,
    workspace: null,
  });
}

function fixtureMetric(
  key: ReportMetric["key"],
  mean: number | null,
  sampleSize: number | null,
  lower?: number,
  upper?: number,
  judgmentSource: ReportMetric["judgmentSource"] = null,
): ReportMetric {
  return reportMetricSchema.parse({
    key,
    mean,
    sampleSize,
    confidenceInterval:
      lower === undefined || upper === undefined ? null : { lower, upper, confidenceLevel: 0.95 },
    insufficientSample: false,
    judgmentSource,
  });
}

export function fixtureReportMetrics(): ReportMetric[] {
  return [
    fixtureMetric("citation_precision", 0.8, 10, 0.55, 0.93),
    fixtureMetric("citation_recall", 0.6, 10, 0.35, 0.8),
    fixtureMetric("citation_f1", 0.68, 10, 0.45, 0.85),
    fixtureMetric("support_rate", 1, 10, 0.72, 1, "model_prejudgment"),
    fixtureMetric("unsupported_citation_rate", 0, 10, undefined, undefined, "model_prejudgment"),
    fixtureMetric("retrieval_hit_rate", null, null),
    fixtureMetric("mrr", 0.75, 10, 0.5, 0.9),
    fixtureMetric("answer_faithfulness", 0.9, 10, 0.7, 0.98, "model_prejudgment"),
  ];
}

export function fixtureErrorTypeStats(): ErrorTypeStat[] {
  return [
    errorTypeStatSchema.parse({
      errorType: "evidence_not_retrieved",
      count: 2,
      ratio: 0.2,
      judgmentSource: null,
    }),
    errorTypeStatSchema.parse({
      errorType: "retrieved_not_cited",
      count: 0,
      ratio: 0,
      judgmentSource: null,
    }),
    errorTypeStatSchema.parse({
      errorType: "wrong_page_citation",
      count: 3,
      ratio: 0.3,
      judgmentSource: null,
    }),
    errorTypeStatSchema.parse({
      errorType: "cited_chunk_does_not_support",
      count: 1,
      ratio: 0.1,
      judgmentSource: "model_prejudgment",
    }),
    errorTypeStatSchema.parse({
      errorType: "answer_omits_evidence",
      count: 0,
      ratio: 0,
      judgmentSource: null,
    }),
  ];
}

export function fixtureEvalBatchSummary(
  status: EvalBatchSummary["status"] = "completed",
): EvalBatchSummary {
  const base = {
    evalDatasetVersionId: BFF_FIXTURE_IDS.datasetVersion,
    configSnapshotId: BFF_FIXTURE_IDS.configSnapshot,
    createdAt: BFF_FIXTURE_IDS.createdAt,
  };
  if (status === "running" || status === "queued") {
    return evalBatchSummarySchema.parse({
      ...base,
      batchId: status === "queued" ? BFF_FIXTURE_IDS.batchQueued : BFF_FIXTURE_IDS.batchRunning,
      status,
      processed: status === "queued" ? 0 : 4,
      total: 10,
      finishedAt: null,
      error: null,
    });
  }
  if (status === "failed") {
    return evalBatchSummarySchema.parse({
      ...base,
      batchId: BFF_FIXTURE_IDS.batchFailed,
      status: "failed",
      processed: 4,
      total: 10,
      finishedAt: BFF_FIXTURE_IDS.updatedAt,
      error: {
        code: "MODEL_UNAVAILABLE",
        message: "模型服务暂不可用",
        guidance: "请稍后重试",
        retryable: true,
        requestId: BFF_FIXTURE_IDS.request,
      },
    });
  }
  return evalBatchSummarySchema.parse({
    ...base,
    batchId: BFF_FIXTURE_IDS.batch,
    status,
    processed: 10,
    total: 10,
    finishedAt: BFF_FIXTURE_IDS.updatedAt,
    error: null,
  });
}

export function fixtureEvalBatches(): EvalBatchSummary[] {
  return [
    fixtureEvalBatchSummary("completed"),
    fixtureEvalBatchSummary("running"),
    fixtureEvalBatchSummary("failed"),
  ];
}

export function fixtureEvalBatchProgress(): EvalBatchProgress {
  return evalBatchProgressSchema.parse({
    batchId: BFF_FIXTURE_IDS.batchRunning,
    status: "running",
    processed: 4,
    total: 10,
    updatedAt: BFF_FIXTURE_IDS.updatedAt,
  });
}

export function fixtureEvalOptions(): EvalOptions {
  return evalOptionsSchema.parse({
    datasetVersions: [{ id: BFF_FIXTURE_IDS.datasetVersion, label: "合成评测集 v1（150 题样例）" }],
    configSnapshots: [
      {
        id: BFF_FIXTURE_IDS.configSnapshot,
        label: "结构感知切分 + 混合检索（基线）",
        isBaseline: true,
      },
    ],
  });
}

export function fixtureQaCitations(): QaCitation[] {
  const quoted = "栈是后进先出的线性表😀";
  const quotedLength = Array.from(quoted).length;
  return [
    qaCitationSchema.parse({
      claimId: "claim-001",
      claimText: "栈是后进先出的线性表",
      citationId: "chunk-0001",
      quotedText: quoted,
      citedPage: 1,
      rationale: "片段给出栈的后进先出定义",
      handoutVersionId: BFF_FIXTURE_IDS.handoutVersion,
      headingPath: ["第 1 章 线性表（合成样例）", "1.1 栈（合成样例）"],
      pageRange: { start: 1, end: 1 },
      chunkCharRange: { start: 0, end: 11 },
      locator: { page: 1, charStart: 0, charEnd: quotedLength },
    }),
  ];
}

export function fixtureQaAskResponse(
  outcome: QaAskResponse["outcome"] = "answered",
): QaAskResponse {
  const base = {
    requestId: BFF_FIXTURE_IDS.request,
    qaRecordId: BFF_FIXTURE_IDS.qaRecord,
    createdAt: BFF_FIXTURE_IDS.createdAt,
    configSnapshotId: BFF_FIXTURE_IDS.configSnapshot,
    outcome,
  };
  if (outcome === "answered") {
    return qaAskResponseSchema.parse({
      ...base,
      answer: "栈是后进先出的线性表。",
      citations: fixtureQaCitations(),
      regeneratedCount: 0,
      droppedSummary: qaDroppedSummarySchema.parse({ count: 0, items: [] }),
    });
  }
  if (outcome === "citation_check_failed") {
    return qaAskResponseSchema.parse({
      ...base,
      answer: null,
      citations: [],
      regeneratedCount: 1,
      droppedSummary: qaDroppedSummarySchema.parse({
        count: 1,
        items: [
          {
            citationId: "chunk-0002",
            reason: "quoted_text_not_found",
            quotedText: "合成样例：被移除的引用原文",
            citedPage: 2,
          },
        ],
      }),
      message: "讲义未覆盖",
    });
  }
  return qaAskResponseSchema.parse({
    ...base,
    answer: null,
    citations: [],
    regeneratedCount: 0,
    droppedSummary: qaDroppedSummarySchema.parse({ count: 0, items: [] }),
    message: "讲义未覆盖",
  });
}

export function fixtureQaRecords(): QaRecord[] {
  const answered = fixtureQaAskResponse("answered");
  const notCovered = fixtureQaAskResponse("no_retrieval");
  return [
    qaRecordSchema.parse({
      qaRecordId: "b5555555-5555-4555-8555-555555555503",
      createdAt: BFF_FIXTURE_IDS.updatedAt,
      handoutVersionId: BFF_FIXTURE_IDS.handoutVersion,
      question: "图的最小生成树如何证明？",
      outcome: notCovered.outcome,
      answer: notCovered.answer,
      citations: notCovered.citations,
      regeneratedCount: notCovered.regeneratedCount,
    }),
    qaRecordSchema.parse({
      qaRecordId: answered.qaRecordId,
      createdAt: answered.createdAt,
      handoutVersionId: BFF_FIXTURE_IDS.handoutVersion,
      question: "什么是栈？",
      outcome: answered.outcome,
      answer: answered.answer,
      citations: answered.citations,
      regeneratedCount: answered.regeneratedCount,
    }),
  ];
}

const BFF_FIXTURE_REPORT_ID = "b8888888-8888-4888-8888-888888888801";

const BFF_REPORT_METADATA = {
  reportId: BFF_FIXTURE_REPORT_ID,
  batchId: BFF_FIXTURE_IDS.batch,
  evalDatasetVersionId: BFF_FIXTURE_IDS.datasetVersion,
  configSnapshotId: BFF_FIXTURE_IDS.configSnapshot,
  reportSchemaVersion: "report-v1",
  metricDefinitionVersion: "metric-v1",
  statsMethodVersion: "stats-v1",
  confidenceLevel: 0.95,
  minSampleSize: 10,
  generatedAt: BFF_FIXTURE_IDS.updatedAt,
  generatedBy: "system",
} as const;

const BFF_OUTCOME_DISTRIBUTION: ReportSummary["outcomeDistribution"] = [
  { outcome: "answered", count: 7, ratio: 0.7 },
  { outcome: "no_retrieval", count: 2, ratio: 0.2 },
  { outcome: "citation_check_failed", count: 1, ratio: 0.1 },
  { outcome: "model_judged_not_covered", count: 0, ratio: 0 },
];

const BFF_NOT_COVERED_REFUSAL: ReportSummary["notCoveredRefusal"] = {
  total: 3,
  correctRefusalCount: 2,
  incorrectAnswerCount: 1,
  refusalRate: 2 / 3,
};

const BFF_ERROR_TYPES: readonly ReportSummary["errorTypes"][number]["errorType"][] = [
  "evidence_not_retrieved",
  "retrieved_not_cited",
  "wrong_page_citation",
  "cited_chunk_does_not_support",
  "answer_omits_evidence",
] as const;

export function fixtureReportSummary(hasSample = true): ReportSummary {
  if (!hasSample) {
    return reportSummarySchema.parse({
      ...BFF_REPORT_METADATA,
      sampleSize: 0,
      metrics: fixtureReportMetrics().map((metric) =>
        reportMetricSchema.parse({
          key: metric.key,
          mean: null,
          sampleSize: 0,
          confidenceInterval: null,
          insufficientSample: false,
          judgmentSource: null,
        }),
      ),
      errorTypes: BFF_ERROR_TYPES.map((errorType) => ({
        errorType,
        count: 0,
        ratio: null,
        judgmentSource: null,
      })),
      outcomeDistribution: BFF_OUTCOME_DISTRIBUTION.map((entry) => ({
        outcome: entry.outcome,
        count: 0,
        ratio: null,
      })),
      notCoveredRefusal: {
        total: 0,
        correctRefusalCount: 0,
        incorrectAnswerCount: 0,
        refusalRate: null,
      },
    });
  }
  return reportSummarySchema.parse({
    ...BFF_REPORT_METADATA,
    sampleSize: 10,
    metrics: fixtureReportMetrics(),
    errorTypes: fixtureErrorTypeStats(),
    outcomeDistribution: BFF_OUTCOME_DISTRIBUTION,
    notCoveredRefusal: BFF_NOT_COVERED_REFUSAL,
  });
}

export function fixtureReportBundle(): ReportBundleResponse {
  return reportBundleResponseSchema.parse({
    report: fixtureReportSummary(true),
    batch: fixtureEvalBatchSummary("completed"),
  });
}

const BFF_DIMENSION_BASE: Record<
  ReportDimensionsResponse["dimension"],
  { dimensionKey: string; label: string }
> = {
  course: { dimensionKey: BFF_FIXTURE_IDS.course, label: "数据结构（合成样例）" },
  handout: { dimensionKey: BFF_FIXTURE_IDS.handout, label: "第 1 章 线性表（合成样例）" },
  chapter: { dimensionKey: "ch-001", label: "第 1 章 线性表（合成样例）" },
  question_type: { dimensionKey: "concept_definition", label: "概念定义" },
  eval_batch: { dimensionKey: BFF_FIXTURE_IDS.batch, label: "已完成批次（合成样例）" },
};

export function fixtureReportDimensions(
  dimension: ReportDimensionsResponse["dimension"] = "chapter",
): ReportDimensionsResponse {
  const base = BFF_DIMENSION_BASE[dimension];
  return reportDimensionsResponseSchema.parse({
    dimension,
    rows: [
      dimensionRowSchema.parse({
        ...base,
        sampleSize: 10,
        metrics: fixtureReportMetrics(),
        errorTypes: fixtureErrorTypeStats(),
        outcomeDistribution: BFF_OUTCOME_DISTRIBUTION,
        notCoveredRefusal: BFF_NOT_COVERED_REFUSAL,
        ...(dimension === "chapter" ? { flags: ["cross_chapter"] } : {}),
      }),
    ],
    rowsAdditive: dimension !== "chapter",
    ...(dimension === "chapter"
      ? { aggregationNotice: "跨章题项在多章重复计入，各行不可直接相加" }
      : {}),
  });
}

export function fixtureEvalItemResult(
  outcome: EvalItemResult["outcome"] = "answered",
): EvalItemResult {
  const base = {
    itemId: "item-0001",
    questionText: "什么是栈？为什么是后进先出的？",
    questionType: "concept_definition" as const,
    outcome,
  };
  if (outcome !== "answered") {
    return evalItemResultSchema.parse({
      ...base,
      answer: null,
      citations: [],
      supportLevel: null,
      errorTypes: [],
      evalValidationRecords: [],
    });
  }
  return evalItemResultSchema.parse({
    ...base,
    answer: "栈是后进先出的线性表。",
    citations: fixtureQaCitations(),
    qaRecordId: BFF_FIXTURE_IDS.qaRecord,
    supportLevel: "fully_supported",
    errorTypes: [],
    evalValidationRecords: [
      evalValidationRecordSchema.parse({
        validationRecordId: "vr-0001",
        claimId: "claim-001",
        citationId: "chunk-0001",
        supportLevel: "fully_supported",
        errorTypes: [],
        rationale: "引用原文与结论一致",
        evidenceChunkIds: ["chunk-0001"],
      }),
    ],
    goldChunks: [
      {
        chunkId: "chunk-gold-0001",
        handoutVersionId: BFF_FIXTURE_IDS.handoutVersion,
        citedPage: 1,
      },
    ],
    retrievedChunks: [
      {
        chunkId: "chunk-0001",
        rank: 1,
        score: 0.91,
        channels: ["vector", "fts"],
        handoutVersionId: BFF_FIXTURE_IDS.handoutVersion,
        rerankScore: 0.95,
      },
    ],
  });
}

export function fixtureReportItems(
  outcome: EvalItemResult["outcome"] = "answered",
): ReportItemsResponse {
  const items = [fixtureEvalItemResult(outcome)];
  return reportItemsResponseSchema.parse({
    items,
    total: items.length,
    limit: REPORT_ITEMS_DEFAULT_LIMIT,
    offset: 0,
  });
}

export function fixtureKbCloudStatus(
  handoutVersionId: string = BFF_FIXTURE_IDS.handoutVersion,
): KbCloudStatus {
  return kbCloudStatusSchema.parse({
    handoutVersionId,
    syncState: "synced",
    indexStatus: "ready",
    updatedAt: BFF_FIXTURE_IDS.updatedAt,
  });
}
