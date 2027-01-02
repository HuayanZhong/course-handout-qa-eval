import { z } from "zod";

import { OUTCOMES, outcomeSchema } from "../errors/outcome.ts";
import { isoTimestampSchema } from "../structure/primitives.ts";
import {
  REPORT_ERROR_TYPES,
  REPORT_METRIC_KEYS,
  dimensionSchema,
  errorTypeSchema,
  evalBatchStatusSchema,
  judgmentSourceSchema,
  metricKeySchema,
  questionTypeSchema,
  supportLevelSchema,
  supportSourceSchema,
  type Dimension,
  type ErrorType,
  type JudgmentSource,
  type MetricKey,
} from "./enums.ts";
import { evalBatchSummarySchema } from "./evaluation.ts";
import {
  addAnswerCitationIssues,
  addDuplicateCitationIdIssues,
  qaCitationLocatorSchema,
  qaCitationSchema,
  qaPageRangeSchema,
  regeneratedCountSchema,
} from "./qa.ts";
import { qaRetrievalResultItemSchema } from "./qa-records.ts";

/**
 * 报告契约（FOMA-35 模块 5，`add-visual-analytics-report` 定稿 v2；基线 = PR #41 合入 main 后的版本）。
 *
 * 本文件是报告 API / BFF / 前端 / 导出 / 对比的唯一 Zod 来源；对 #41 基线的修订见 PR 描述
 * 「对 #41 基线的破坏性修订清单」。
 *
 * 取值域约定：
 * - 指标 `mean`、`confidenceInterval.lower/upper`、`ErrorTypeStat.ratio`、`outcomeDistribution[].ratio`
 *   与 `notCoveredRefusal.refusalRate` 均为 0–1 比例；无样本 / 不可计算一律 `null`（不伪造 0）；
 * - `metrics` 固定 8 项（`REPORT_METRIC_KEYS` 顺序），`errorTypes` 固定 5 项（`REPORT_ERROR_TYPES` 顺序），
 *   `outcomeDistribution` 固定 4 项（`OUTCOMES` 顺序）；
 * - `metrics[].sampleSize` = 统计单元数（模块 4 `sampleSizeUnits`）；`sampleSizeItems` = 贡献题项簇 n；
 *   `ReportSummary.sampleSize` / `DimensionRow.sampleSize` = 评测题项数（= `outcomeDistribution` 计数之和）；
 * - `insufficientSample` 为报告展示阈值判定（`sampleSize > 0 && sampleSize < report.minSampleSize`，
 *   `sampleSize=0` / `null` → `false`），与模块 4 CI 阈值 `minSampleSizeForCi` 分离、不得混用；
 *   CI 可算性按模块 4 输出：`sampleSize` 为 `0` / `null` 或 `mean=null` → `confidenceInterval=null`；
 * - `errorTypes[].ratio = count / sampleSize`（题项级占比；同一题项可命中多类，`count` 之和可大于
 *   `sampleSize`，各 `ratio` 之和可 > 1 且不归一化）；`sampleSize = 0` → 5 项均为 `count: 0, ratio: null`；
 * - 中文主名单一来源：`REPORT_METRIC_NAMES` / `REPORT_ERROR_TYPE_NAMES`（响应不设 `name` 字段，C3-1）；
 * - `judgmentSource` 仅支持度相关指标 / 错误类型可非 `null`；`mixed` 必带非空 `sourceBreakdown[]`
 *   （使用模块 4 原始三值 `SUPPORT_SOURCES`，不合并丢信息）。
 *
 * 坐标口径：`reportChunkLocatorSchema.charStart / charEnd` 相对对应讲义版本 `normalizedBodyText`
 * 的 Unicode 码点偏移、左闭右开；与 `QaCitation.chunkCharRange`（相对片段文本的 UTF-16 偏移，
 * 仅内部回放用）不是同一概念，不得同名混用。
 */

export const REPORT_ITEMS_DEFAULT_LIMIT = 20;
export const REPORT_ITEMS_MAX_LIMIT = 100;

/** 对比请求批次数上下限（与 `REPORT_DEFAULTS.comparisonMinBatches / comparisonMaxBatches` 同值，AC-03）。 */
const COMPARE_MIN_BATCHES = 2;
const COMPARE_MAX_BATCHES = 10;

const RATIO_TOLERANCE = 1e-9;

/** 0–1 比例（含 0 与 1）。 */
export const proportionSchema = z.number().min(0).max(1);

export const confidenceIntervalSchema = z
  .object({
    lower: proportionSchema,
    upper: proportionSchema,
    confidenceLevel: proportionSchema.optional(), // 0–1，如 0.95
  })
  .superRefine((interval, ctx) => {
    if (interval.lower > interval.upper) {
      ctx.addIssue({
        code: "custom",
        path: ["upper"],
        message: "confidenceInterval.upper must be >= lower",
      });
    }
  });
export type ConfidenceInterval = z.infer<typeof confidenceIntervalSchema>;

/** 报告指标中文主名（单一来源；服务端导出、本机导出与前端共用）。顺序同 `REPORT_METRIC_KEYS`。 */
export const REPORT_METRIC_NAMES = {
  citation_precision: "引用精确率",
  citation_recall: "引用召回率",
  citation_f1: "引用 F1",
  support_rate: "支持率",
  unsupported_citation_rate: "无依据引用率",
  retrieval_hit_rate: "检索命中率",
  mrr: "MRR",
  answer_faithfulness: "回答忠实度",
} as const satisfies Record<MetricKey, string>;

/** 错误类型中文主名（单一来源；顺序同 `REPORT_ERROR_TYPES`）。 */
export const REPORT_ERROR_TYPE_NAMES = {
  evidence_not_retrieved: "未检索到证据",
  retrieved_not_cited: "检索到但未引用",
  wrong_page_citation: "引用页码错误",
  cited_chunk_does_not_support: "引用片段不支持结论",
  answer_omits_evidence: "回答遗漏证据",
} as const satisfies Record<ErrorType, string>;

/** 维度行标记：跨章重复计入 / 未归属章节。 */
export const REPORT_DIMENSION_FLAGS = ["cross_chapter", "unassigned"] as const;
export const reportDimensionFlagSchema = z.enum(REPORT_DIMENSION_FLAGS);
export type ReportDimensionFlag = z.infer<typeof reportDimensionFlagSchema>;

/** 服务端导出格式（本期仅 `csv` 实现；`pdf` 返回 `EXPORT_UNAVAILABLE`，C6）。 */
export const REPORT_EXPORT_FORMATS = ["csv", "pdf"] as const;
export const reportExportFormatSchema = z.enum(REPORT_EXPORT_FORMATS);
export type ReportExportFormat = z.infer<typeof reportExportFormatSchema>;

/** 导出记录状态（审计元数据）。 */
export const REPORT_EXPORT_STATUSES = ["ready", "failed", "expired"] as const;
export const reportExportStatusSchema = z.enum(REPORT_EXPORT_STATUSES);
export type ReportExportStatus = z.infer<typeof reportExportStatusSchema>;

const addIssue = (ctx: z.RefinementCtx, path: PropertyKey[], message: string): void => {
  ctx.addIssue({ code: "custom", message, path });
};

const ratioMatches = (actual: number | null, count: number, sampleSize: number): boolean => {
  const expected = computeErrorTypeRatio(count, sampleSize);
  if (expected === null) {
    return actual === null;
  }
  return actual !== null && Math.abs(actual - expected) <= RATIO_TOLERANCE;
};

/** 判定来源分解条目：`source` 用模块 4 原始三值；指标带 `mean`，错误类型带 `count`。 */
export const judgmentSourceBreakdownEntrySchema = z
  .object({
    source: supportSourceSchema,
    sampleSize: z.number().int().min(0),
    mean: proportionSchema.nullable().optional(),
    count: z.number().int().min(0).optional(),
  })
  .strict()
  .superRefine((entry, ctx) => {
    if (entry.mean === undefined && entry.count === undefined) {
      addIssue(ctx, [], "sourceBreakdown entry must provide mean (metric) or count (errorType)");
    }
  });
export type JudgmentSourceBreakdownEntry = z.infer<typeof judgmentSourceBreakdownEntrySchema>;

/** 依赖支持度判定的指标（F-08：其余确定性指标 `judgmentSource` 必须为 `null`）。 */
const SUPPORT_DEPENDENT_METRIC_KEYS: ReadonlySet<MetricKey> = new Set([
  "support_rate",
  "unsupported_citation_rate",
  "answer_faithfulness",
]);

const isHumanSource = (source: string): boolean =>
  source === "human_review" || source === "arbitration";

const validateSourceBreakdown = (
  sourceBreakdown: readonly JudgmentSourceBreakdownEntry[] | undefined,
  judgmentSource: JudgmentSource | null,
  kind: "metric" | "errorType",
  ctx: z.RefinementCtx,
): void => {
  if (judgmentSource === "mixed") {
    if (sourceBreakdown === undefined || sourceBreakdown.length === 0) {
      addIssue(
        ctx,
        ["sourceBreakdown"],
        "sourceBreakdown must be non-empty when judgmentSource is mixed",
      );
    } else {
      const sources = new Set(sourceBreakdown.map((entry) => entry.source));
      if (!sources.has("model_prejudgment")) {
        addIssue(
          ctx,
          ["sourceBreakdown"],
          "mixed judgmentSource requires a model_prejudgment entry",
        );
      }
      if (![...sources].some(isHumanSource)) {
        addIssue(
          ctx,
          ["sourceBreakdown"],
          "mixed judgmentSource requires a human_review or arbitration entry",
        );
      }
    }
  }
  if (sourceBreakdown === undefined) {
    return;
  }
  // `null`（确定性指标 / 不依赖支持度的错误类型）与 `unknown`（来源缺失）不适用分解，不得携带 sourceBreakdown。
  if (judgmentSource === null || judgmentSource === "unknown") {
    addIssue(
      ctx,
      ["sourceBreakdown"],
      "sourceBreakdown is only allowed when judgmentSource is model_prejudgment, human_gold or mixed",
    );
  }
  const seen = new Set<string>();
  sourceBreakdown.forEach((entry, index) => {
    const path = ["sourceBreakdown", index] as const;
    if (seen.has(entry.source)) {
      addIssue(ctx, [...path, "source"], "sourceBreakdown must not contain duplicate source");
    }
    seen.add(entry.source);
    if (kind === "metric") {
      if (entry.mean === undefined) {
        addIssue(ctx, [...path, "mean"], "metric sourceBreakdown entry must provide mean");
      }
      if (entry.count !== undefined) {
        addIssue(ctx, [...path, "count"], "metric sourceBreakdown entry must not provide count");
      }
      if (entry.sampleSize === 0 && entry.mean !== null && entry.mean !== undefined) {
        addIssue(ctx, [...path, "mean"], "mean must be null when sampleSize is 0");
      }
    } else {
      if (entry.count === undefined) {
        addIssue(ctx, [...path, "count"], "errorType sourceBreakdown entry must provide count");
      }
      if (entry.mean !== undefined) {
        addIssue(ctx, [...path, "mean"], "errorType sourceBreakdown entry must not provide mean");
      }
    }
  });
  if (
    judgmentSource === "model_prejudgment" &&
    sourceBreakdown.some((entry) => entry.source !== "model_prejudgment")
  ) {
    addIssue(
      ctx,
      ["sourceBreakdown"],
      "model_prejudgment judgmentSource cannot include human sources in sourceBreakdown",
    );
  }
  if (
    judgmentSource === "human_gold" &&
    sourceBreakdown.some((entry) => !isHumanSource(entry.source))
  ) {
    addIssue(
      ctx,
      ["sourceBreakdown"],
      "human_gold judgmentSource sourceBreakdown may only contain human_review / arbitration",
    );
  }
};

/** 单指标（`ReportMetric`）：8 项固定 key 之一；不设 `name` 必填字段（中文名取 `REPORT_METRIC_NAMES`）。 */
export const reportMetricSchema = z
  .object({
    key: metricKeySchema,
    mean: proportionSchema.nullable(), // 0–1；null → 「未提供」
    sampleSize: z.number().int().min(0).nullable(), // 统计单元数；null → 「未提供」
    sampleSizeItems: z.number().int().min(0).nullable().optional(), // 贡献题项簇 n
    confidenceInterval: confidenceIntervalSchema.nullable(),
    insufficientSample: z.boolean(), // sampleSize > 0 && sampleSize < report.minSampleSize
    judgmentSource: judgmentSourceSchema.nullable(), // 确定性指标为 null
    sourceBreakdown: z.array(judgmentSourceBreakdownEntrySchema).optional(),
  })
  .strict()
  .superRefine((metric, ctx) => {
    validateSourceBreakdown(metric.sourceBreakdown, metric.judgmentSource, "metric", ctx);
    if (!SUPPORT_DEPENDENT_METRIC_KEYS.has(metric.key) && metric.judgmentSource !== null) {
      addIssue(
        ctx,
        ["judgmentSource"],
        "judgmentSource must be null for deterministic metric keys",
      );
    }
    if (metric.sampleSize === null || metric.sampleSize === 0) {
      if (metric.mean !== null) {
        addIssue(ctx, ["mean"], "mean must be null when sampleSize is 0 or null");
      }
      if (metric.confidenceInterval !== null) {
        addIssue(
          ctx,
          ["confidenceInterval"],
          "confidenceInterval must be null when sampleSize is 0 or null",
        );
      }
      if (metric.insufficientSample) {
        addIssue(
          ctx,
          ["insufficientSample"],
          "insufficientSample must be false when sampleSize is 0 or null",
        );
      }
    }
    if (metric.mean === null && metric.confidenceInterval !== null) {
      addIssue(ctx, ["confidenceInterval"], "confidenceInterval must be null when mean is null");
    }
  });
export type ReportMetric = z.infer<typeof reportMetricSchema>;

/** 错误类型统计：`count` 为非负整数，`ratio = count / sampleSize`（`sampleSize = 0` → `null`）。 */
export const errorTypeStatSchema = z
  .object({
    errorType: errorTypeSchema,
    count: z.number().int().min(0),
    ratio: proportionSchema.nullable(),
    judgmentSource: judgmentSourceSchema.nullable(), // 仅 cited_chunk_does_not_support 可非 null
    sourceBreakdown: z.array(judgmentSourceBreakdownEntrySchema).optional(),
  })
  .strict()
  .superRefine((stat, ctx) => {
    validateSourceBreakdown(stat.sourceBreakdown, stat.judgmentSource, "errorType", ctx);
    if (stat.errorType !== "cited_chunk_does_not_support" && stat.judgmentSource !== null) {
      addIssue(
        ctx,
        ["judgmentSource"],
        "judgmentSource is only applicable to cited_chunk_does_not_support",
      );
    }
  });
export type ErrorTypeStat = z.infer<typeof errorTypeStatSchema>;

/** 题项级错误类型占比：`sampleSize` 为 null 或 0 时返回 null（不臆造 0）。 */
export const computeErrorTypeRatio = (count: number, sampleSize: number | null): number | null =>
  sampleSize === null || sampleSize === 0 ? null : count / sampleSize;

/** `outcome` 四值分布条目：占比分母为该范围评测题项数 `sampleSize`（0 → null）。 */
export const outcomeDistributionEntrySchema = z
  .object({
    outcome: outcomeSchema,
    count: z.number().int().min(0),
    ratio: proportionSchema.nullable(),
  })
  .strict();
export type OutcomeDistributionEntry = z.infer<typeof outcomeDistributionEntrySchema>;

/** 未覆盖类题项正确拒答统计（仅 `questionType = not_covered_by_handout`）。 */
export const notCoveredRefusalSchema = z
  .object({
    total: z.number().int().min(0),
    correctRefusalCount: z.number().int().min(0),
    incorrectAnswerCount: z.number().int().min(0),
    refusalRate: proportionSchema.nullable(), // total = 0 → null
  })
  .strict()
  .superRefine((refusal, ctx) => {
    if (refusal.correctRefusalCount + refusal.incorrectAnswerCount !== refusal.total) {
      addIssue(ctx, ["total"], "total must equal correctRefusalCount + incorrectAnswerCount");
    }
    if (!ratioMatches(refusal.refusalRate, refusal.correctRefusalCount, refusal.total)) {
      addIssue(
        ctx,
        ["refusalRate"],
        "refusalRate must equal correctRefusalCount / total (null when total = 0)",
      );
    }
  });
export type NotCoveredRefusal = z.infer<typeof notCoveredRefusalSchema>;

/** 固定顺序校验：长度必须等于 `expected`，且逐项 key 与 `expected` 同序。返回是否通过长度检查。 */
const validateFixedOrder = <T>(
  items: readonly T[],
  expected: readonly string[],
  field: string,
  itemKeyField: string,
  keyOf: (item: T) => string,
  orderHint: string,
  ctx: z.RefinementCtx,
): boolean => {
  if (items.length !== expected.length) {
    addIssue(
      ctx,
      [field],
      `${field} must contain exactly ${expected.length} entries in fixed order`,
    );
    return false;
  }
  items.forEach((item, index) => {
    if (keyOf(item) !== expected[index]) {
      addIssue(
        ctx,
        [field, index, itemKeyField],
        `${field} must follow the fixed ${orderHint} order`,
      );
    }
  });
  return true;
};

const validateErrorTypeStats = (
  errorTypes: readonly ErrorTypeStat[],
  sampleSize: number,
  ctx: z.RefinementCtx,
): void => {
  if (
    !validateFixedOrder(
      errorTypes,
      REPORT_ERROR_TYPES,
      "errorTypes",
      "errorType",
      (stat) => stat.errorType,
      "REPORT_ERROR_TYPES",
      ctx,
    )
  ) {
    return;
  }
  errorTypes.forEach((stat, index) => {
    if (stat.count > sampleSize) {
      addIssue(ctx, ["errorTypes", index, "count"], "count must not exceed sampleSize");
    }
    if (!ratioMatches(stat.ratio, stat.count, sampleSize)) {
      addIssue(
        ctx,
        ["errorTypes", index, "ratio"],
        "ratio must equal count / sampleSize (null when sampleSize = 0)",
      );
    }
  });
};

/**
 * 校验 4 项固定 outcome 与占比；`sampleSize` 为 `null` 时由四值计数之和反推（对比批次结构不携带
 * `sampleSize` 字段）。返回生效的 `sampleSize`。
 */
const validateOutcomeDistribution = (
  distribution: readonly OutcomeDistributionEntry[],
  sampleSize: number | null,
  ctx: z.RefinementCtx,
): number => {
  const countSum = distribution.reduce((sum, entry) => sum + entry.count, 0);
  validateFixedOrder(
    distribution,
    OUTCOMES,
    "outcomeDistribution",
    "outcome",
    (entry) => entry.outcome,
    "OUTCOMES",
    ctx,
  );
  const effectiveSampleSize = sampleSize ?? countSum;
  distribution.forEach((entry, index) => {
    if (!ratioMatches(entry.ratio, entry.count, effectiveSampleSize)) {
      addIssue(
        ctx,
        ["outcomeDistribution", index, "ratio"],
        "ratio must equal count / sampleSize (null when sampleSize = 0)",
      );
    }
  });
  if (sampleSize !== null && countSum !== sampleSize) {
    addIssue(ctx, ["outcomeDistribution"], "outcomeDistribution counts must sum to sampleSize");
  }
  return effectiveSampleSize;
};

interface ReportRangeLike {
  readonly metrics: readonly ReportMetric[];
  readonly errorTypes: readonly ErrorTypeStat[];
  readonly outcomeDistribution: readonly OutcomeDistributionEntry[];
  readonly notCoveredRefusal: NotCoveredRefusal;
}

/** 汇总 / 维度行 / 对比批次共用的核心统计面（固定 8 指标、5 错误类型、4 outcome）。 */
const validateReportRange = (
  range: ReportRangeLike,
  sampleSize: number | null,
  ctx: z.RefinementCtx,
): void => {
  validateFixedOrder(
    range.metrics,
    REPORT_METRIC_KEYS,
    "metrics",
    "key",
    (metric) => metric.key,
    "REPORT_METRIC_KEYS",
    ctx,
  );
  const effectiveSampleSize = validateOutcomeDistribution(
    range.outcomeDistribution,
    sampleSize,
    ctx,
  );
  validateErrorTypeStats(range.errorTypes, effectiveSampleSize, ctx);
  if (effectiveSampleSize === 0) {
    range.metrics.forEach((metric, index) => {
      if (metric.sampleSize !== null && metric.sampleSize !== 0) {
        addIssue(
          ctx,
          ["metrics", index, "sampleSize"],
          "metric sampleSize must be 0 or null when the range sampleSize is 0",
        );
      }
    });
  }
  const refusal = range.notCoveredRefusal;
  const answeredCount =
    range.outcomeDistribution.find((entry) => entry.outcome === "answered")?.count ?? 0;
  if (refusal.total > effectiveSampleSize) {
    addIssue(
      ctx,
      ["notCoveredRefusal", "total"],
      "notCoveredRefusal.total must not exceed sampleSize",
    );
  }
  if (refusal.incorrectAnswerCount > answeredCount) {
    addIssue(
      ctx,
      ["notCoveredRefusal", "incorrectAnswerCount"],
      "incorrectAnswerCount must not exceed the answered outcome count",
    );
  }
  if (refusal.correctRefusalCount > effectiveSampleSize - answeredCount) {
    addIssue(
      ctx,
      ["notCoveredRefusal", "correctRefusalCount"],
      "correctRefusalCount must not exceed the non-answered outcome count",
    );
  }
};

const reportRangeShape = {
  metrics: z.array(reportMetricSchema),
  errorTypes: z.array(errorTypeStatSchema),
  outcomeDistribution: z.array(outcomeDistributionEntrySchema),
  notCoveredRefusal: notCoveredRefusalSchema,
} as const;

/**
 * 单批次报告汇总（`GET /reports/:batchId` → `{ report: ReportSummary, batch }`；200 必有报告，非 `null`）。
 * `sampleSize` 为评测题项数（int ≥ 0），`generatedAt` 非空 datetime；`metrics` 固定 8 项、`errorTypes`
 * 固定 5 项、`outcomeDistribution` 固定 4 项。
 */
export const reportSummarySchema = z
  .object({
    reportId: z.string().uuid(),
    batchId: z.string().min(1),
    evalDatasetVersionId: z.string().min(1),
    configSnapshotId: z.string().min(1),
    reportSchemaVersion: z.string().min(1),
    metricDefinitionVersion: z.string().min(1),
    statsMethodVersion: z.string().min(1),
    confidenceLevel: z.number().gt(0).lt(1),
    minSampleSize: z.number().int().positive(),
    sampleSize: z.number().int().min(0),
    generatedAt: isoTimestampSchema,
    generatedBy: z.string().min(1),
    ...reportRangeShape,
  })
  .strict()
  .superRefine((report, ctx) => {
    validateReportRange(report, report.sampleSize, ctx);
    report.metrics.forEach((metric, index) => {
      const expectedInsufficient =
        metric.sampleSize !== null &&
        metric.sampleSize > 0 &&
        metric.sampleSize < report.minSampleSize;
      if (metric.insufficientSample !== expectedInsufficient) {
        addIssue(
          ctx,
          ["metrics", index, "insufficientSample"],
          "insufficientSample must equal sampleSize > 0 && sampleSize < minSampleSize",
        );
      }
    });
  });
export type ReportSummary = z.infer<typeof reportSummarySchema>;

/** 维度汇总行（`GET /reports/:batchId/dimensions?dimension=`）；`dimensionKey` 为服务端 token，`label` 仅展示。 */
export const dimensionRowSchema = z
  .object({
    dimensionKey: z.string().min(1),
    label: z.string().min(1),
    sampleSize: z.number().int().min(0),
    ...reportRangeShape,
    flags: z.array(reportDimensionFlagSchema).optional(),
  })
  .strict()
  .superRefine((row, ctx) => {
    validateReportRange(row, row.sampleSize, ctx);
    if (row.flags !== undefined && new Set(row.flags).size !== row.flags.length) {
      addIssue(ctx, ["flags"], "flags must not contain duplicates");
    }
  });
export type DimensionRow = z.infer<typeof dimensionRowSchema>;

/**
 * 逐条校验明细（schema 名 `evalValidationRecordSchema`，避免与模块 3 `validationRecordSchema` 撞名）。
 * `supportSource?` 为模块 4 原始三值（`model_prejudgment | human_review | arbitration`），不复制引用类型。
 */
export const evalValidationRecordSchema = z
  .object({
    validationRecordId: z.string().min(1),
    claimId: z.string().min(1).nullable().optional(),
    citationId: z.string().min(1).nullable().optional(),
    supportLevel: supportLevelSchema.nullable(),
    supportSource: supportSourceSchema.optional(),
    errorTypes: z.array(errorTypeSchema),
    rationale: z.string().optional(), // 为何部分支持 / 不支持
    evidenceChunkIds: z.array(z.string().min(1)).optional(),
  })
  .strict();
export type EvalValidationRecord = z.infer<typeof evalValidationRecordSchema>;

/**
 * 预留可选：**本次评测运行在当前切分 / 索引配置下映射到的金标片段**。
 * 语义（模块 4 跨切分配置复用的关键）：
 * - 评测集金标证据按**讲义版本文本坐标**保存（固定长度切分基线与结构感知切分对比时，金标不随切分配置变化）；
 * - `goldChunks[].chunkId` 随切分 / 索引配置变化，**不应被当作金标证据的稳定主键**；
 * - 原始金标位置（页码 + 引文等）由模块 4 在 `goldChunks[]` 内以 `locator?` 等可选字段扩展（不改名）。
 */
export const evalGoldChunkSchema = z.object({
  chunkId: z.string().min(1),
  handoutVersionId: z.string().min(1),
  citedPage: z.number().int().min(1).nullable().optional(),
});
export type EvalGoldChunk = z.infer<typeof evalGoldChunkSchema>;

/** 预留可选：与 `qaRecord.retrievalResult` 同口径的检索候选片段。 */
export const evalRetrievedChunkSchema = z
  .object({
    ...qaRetrievalResultItemSchema.shape,
    handoutVersionId: z.string().min(1).optional(),
    rerankScore: z.number().optional(),
  })
  .strict();
export type EvalRetrievedChunk = z.infer<typeof evalRetrievedChunkSchema>;

/**
 * 片段定位元数据（题项列表 `chunks?` 与题项详情 `chunks`（必填）共用同一字段名，不另设 `chunkLocators`）。
 * `charStart / charEnd` 相对对应讲义版本 `normalizedBodyText` 的 Unicode 码点偏移、左闭右开
 * （与 chunk 契约同口径）；不含 `citedPage`、不叫 `chunkCharRange`（后者是 `QaCitation` 相对片段
 * 文本的 UTF-16 偏移，仅内部回放用）。
 */
export const reportChunkLocatorSchema = z
  .object({
    chunkId: z.string().min(1),
    handoutVersionId: z.string().uuid(),
    headingPath: z.array(z.string()),
    pageRange: qaPageRangeSchema,
    charStart: z.number().int().min(0),
    charEnd: z.number().int().min(1),
    locator: qaCitationLocatorSchema.optional(),
  })
  .strict()
  .superRefine((chunk, ctx) => {
    if (chunk.charEnd <= chunk.charStart) {
      addIssue(ctx, ["charEnd"], "charEnd must be greater than charStart");
    }
    const locator = chunk.locator;
    if (locator === undefined) {
      return;
    }
    if (locator.page < chunk.pageRange.start || locator.page > chunk.pageRange.end) {
      addIssue(ctx, ["locator", "page"], "locator.page must be within pageRange");
    }
    if (locator.charStart < chunk.charStart || locator.charEnd > chunk.charEnd) {
      addIssue(
        ctx,
        ["locator"],
        "locator char range must be within the chunk charStart..charEnd range",
      );
    }
  });
export type ReportChunkLocator = z.infer<typeof reportChunkLocatorSchema>;

/**
 * 下钻题项结果（`GET /reports/:batchId/items`）。
 *
 * - `citations` 复用 `QaCitation`（不叫 `claimCitationPairs`；`citationId` = `chunk_id`，无 `chunkId`）；
 *   同一题项内 `citationId` 不重复；`claimId` 必填（由 `QaCitation` 约束）；
 * - 与 `QaAskResponse` 同口径：`answered` ⇒ `answer` 非空且 `citations.length ≥ 1`；
 *   非 `answered` ⇒ `answer === null` 且 `citations` 为空；
 * - `supportLevel` / `errorTypes` 为**题项级汇总**（聚合规则由模块 4 定义并写入注释，前端只展示不重算）；
 *   `evalValidationRecords` 为逐条校验明细，二者不得互相矛盾；任一缺失时界面显示「暂无数据 / 未提供」；
 * - `itemOrder?` 为评测集版本原始顺序（排序 `itemOrder asc, itemId asc`）；`chunks?` 为定位摘要；
 * - 注意：`chunkId` 保留在 `retrievedChunks[].chunkId`、`goldChunks[].chunkId`、`chunks[].chunkId` 与
 *   `evidenceChunkIds[]`；仅「被引 / 回答引用」使用 `citationId`；
 * - `EvalItemResult.citations[]` 复用 `QaCitation`（含 `handoutVersionId`，跨讲义批次也可逐条定位版本）。
 */
export const evalItemResultSchema = z
  .object({
    itemId: z.string().min(1),
    questionText: z.string().min(1),
    questionType: questionTypeSchema,
    outcome: outcomeSchema,
    answer: z.string().min(1).nullable(),
    citations: z.array(qaCitationSchema),
    qaRecordId: z.string().min(1).optional(),
    supportLevel: supportLevelSchema.nullable(),
    errorTypes: z.array(errorTypeSchema),
    evalValidationRecords: z.array(evalValidationRecordSchema),
    goldChunks: z.array(evalGoldChunkSchema).optional(),
    retrievedChunks: z.array(evalRetrievedChunkSchema).optional(),
    itemOrder: z.number().int().min(0).optional(),
    chunks: z.array(reportChunkLocatorSchema).optional(),
  })
  .strict()
  .superRefine((item, ctx) => {
    addAnswerCitationIssues(item, ctx);
    addDuplicateCitationIdIssues(item.citations, ctx);
  });
export type EvalItemResult = z.infer<typeof evalItemResultSchema>;

/**
 * 题项详情（`GET /reports/:batchId/items/:itemId`）：`evalItemResultSchema.extend(...)`，不新增平行
 * `claimCitationPairs`；定位摘要复用 `chunks` 字段名并在详情中覆写为必填（不再并存 `chunkLocators`）。
 */
export const reportItemDetailSchema = evalItemResultSchema
  .safeExtend({
    referenceAnswer: z.string().min(1),
    regeneratedCount: regeneratedCountSchema,
    chunks: z.array(reportChunkLocatorSchema),
  })
  .superRefine((item, ctx) => {
    if (item.outcome === "no_retrieval" && item.regeneratedCount !== 0) {
      addIssue(ctx, ["regeneratedCount"], "outcome=no_retrieval 时 regeneratedCount 必须为 0");
    }
    if (item.outcome === "citation_check_failed" && item.regeneratedCount !== 1) {
      addIssue(
        ctx,
        ["regeneratedCount"],
        "outcome=citation_check_failed 时 regeneratedCount 必须为 1",
      );
    }
  });
export type ReportItemDetail = z.infer<typeof reportItemDetailSchema>;

const reportFilterShape = {
  dimension: dimensionSchema.optional(), // 五维；单批次 `eval_batch` 合法（返回 1 行）
  dimensionKey: z.string().min(1).optional(),
  errorType: errorTypeSchema.optional(),
  failureOnly: z.boolean().optional(), // 失败案例：仅返回 ≥1 错误类型的题项
} as const;

const validateReportFilterPair = (
  filters: { dimension?: Dimension; dimensionKey?: string },
  ctx: z.RefinementCtx,
): void => {
  if ((filters.dimension === undefined) !== (filters.dimensionKey === undefined)) {
    addIssue(ctx, ["dimensionKey"], "dimension and dimensionKey must be provided together");
  }
};

/**
 * 共享报告筛选条件（报告页 URL 查询参数、`/dimensions`、`/items`、`export:printToPdf.filters` 复用同一 schema）。
 * `dimension` 与 `dimensionKey` 成对出现。
 */
export const reportFiltersSchema = z
  .object(reportFilterShape)
  .strict()
  .superRefine(validateReportFilterPair);
export type ReportFilters = z.infer<typeof reportFiltersSchema>;

/** `GET /reports/:batchId/dimensions?dimension=` 查询参数（五维；缺省由服务端决定默认维度）。 */
export const reportDimensionsQuerySchema = z
  .object({
    dimension: dimensionSchema.optional(),
  })
  .strict();
export type ReportDimensionsQuery = z.infer<typeof reportDimensionsQuerySchema>;

const paginationQueryShape = {
  limit: z.number().int().min(1).max(REPORT_ITEMS_MAX_LIMIT).default(REPORT_ITEMS_DEFAULT_LIMIT),
  offset: z.number().int().min(0).default(0),
} as const;

const paginationResponseShape = {
  limit: z.number().int().min(1).max(REPORT_ITEMS_MAX_LIMIT),
  offset: z.number().int().min(0),
} as const;

/** `GET /reports/:batchId/items` 查询参数：复用 `reportFiltersSchema` + 分页（默认 20 / 上限 100，`offset` ≥ 0 默认 0）。 */
export const reportItemsQuerySchema = reportFiltersSchema.extend(paginationQueryShape);
export type ReportItemsQuery = z.infer<typeof reportItemsQuerySchema>;

/** `GET /reports` 查询参数（M4：P0 仅 `datasetVersionId` + 分页；`courseId` / `handoutVersionId` 待字段冻结后 P1 增量）。 */
export const reportListQuerySchema = z
  .object({
    datasetVersionId: z.string().uuid().optional(),
    ...paginationQueryShape,
  })
  .strict();
export type ReportListQuery = z.infer<typeof reportListQuerySchema>;

/** 报告列表行（`GET /reports` → `items[]`）。 */
export const reportListRowSchema = z
  .object({
    batchId: z.string().min(1),
    evalDatasetVersionId: z.string().min(1),
    evalDatasetVersionLabel: z.string().min(1).optional(),
    configSnapshotId: z.string().min(1),
    configSnapshotLabel: z.string().min(1).optional(),
    isBaseline: z.boolean(),
    status: evalBatchStatusSchema,
    processed: z.number().int().min(0),
    total: z.number().int().min(0),
    reportAvailable: z.boolean(),
    generatedAt: isoTimestampSchema.nullable(),
    createdAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((row, ctx) => {
    if (row.reportAvailable !== (row.generatedAt !== null)) {
      addIssue(
        ctx,
        ["reportAvailable"],
        "reportAvailable must equal generatedAt !== null (available report always has generatedAt)",
      );
    }
  });
export type ReportListRow = z.infer<typeof reportListRowSchema>;

/** `GET /reports` 响应。 */
export const reportListResponseSchema = z
  .object({
    items: z.array(reportListRowSchema),
    total: z.number().int().min(0),
    ...paginationResponseShape,
  })
  .strict();
export type ReportListResponse = z.infer<typeof reportListResponseSchema>;

/** `GET /reports/:batchId` 响应（200 必有报告，`report` 非空；非 completed → 409 `REPORT_NOT_READY`）。 */
export const reportBundleResponseSchema = z
  .object({
    report: reportSummarySchema,
    batch: evalBatchSummarySchema,
  })
  .strict()
  .superRefine((bundle, ctx) => {
    if (bundle.batch.status !== "completed") {
      addIssue(ctx, ["batch", "status"], "bundle requires a completed batch");
    }
    if (bundle.report.batchId !== bundle.batch.batchId) {
      addIssue(ctx, ["report", "batchId"], "report.batchId must equal batch.batchId");
    }
    if (bundle.report.evalDatasetVersionId !== bundle.batch.evalDatasetVersionId) {
      addIssue(
        ctx,
        ["report", "evalDatasetVersionId"],
        "report.evalDatasetVersionId must equal batch.evalDatasetVersionId",
      );
    }
    if (bundle.report.configSnapshotId !== bundle.batch.configSnapshotId) {
      addIssue(
        ctx,
        ["report", "configSnapshotId"],
        "report.configSnapshotId must equal batch.configSnapshotId",
      );
    }
  });
export type ReportBundleResponse = z.infer<typeof reportBundleResponseSchema>;

/** `GET /reports/:batchId/dimensions?dimension=` 响应（`chapter` 行不可直接相加，必带 `aggregationNotice`）。 */
export const reportDimensionsResponseSchema = z
  .object({
    dimension: dimensionSchema,
    rows: z.array(dimensionRowSchema),
    rowsAdditive: z.boolean(),
    aggregationNotice: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((response, ctx) => {
    if (response.dimension === "chapter") {
      if (response.rowsAdditive) {
        addIssue(ctx, ["rowsAdditive"], "rowsAdditive must be false for chapter dimension");
      }
      if (response.aggregationNotice === undefined) {
        addIssue(ctx, ["aggregationNotice"], "aggregationNotice is required for chapter dimension");
      }
    } else if (!response.rowsAdditive) {
      addIssue(ctx, ["rowsAdditive"], "rowsAdditive must be true for non-chapter dimensions");
    }
  });
export type ReportDimensionsResponse = z.infer<typeof reportDimensionsResponseSchema>;

/** `GET /reports/:batchId/error-types` 响应（固定 5 项、固定顺序）。 */
export const reportErrorTypesResponseSchema = z
  .object({
    errorTypes: z.array(errorTypeStatSchema),
  })
  .strict()
  .superRefine((response, ctx) => {
    validateFixedOrder(
      response.errorTypes,
      REPORT_ERROR_TYPES,
      "errorTypes",
      "errorType",
      (stat) => stat.errorType,
      "REPORT_ERROR_TYPES",
      ctx,
    );
  });
export type ReportErrorTypesResponse = z.infer<typeof reportErrorTypesResponseSchema>;

/** `GET /reports/:batchId/items` 响应（分页：`{ total, limit, offset, items }`）。 */
export const reportItemsResponseSchema = z
  .object({
    items: z.array(evalItemResultSchema),
    total: z.number().int().min(0),
    ...paginationResponseShape,
  })
  .strict();
export type ReportItemsResponse = z.infer<typeof reportItemsResponseSchema>;

/** `GET /reports/:batchId/items/:itemId` 响应。 */
export const reportItemDetailResponseSchema = z
  .object({
    item: reportItemDetailSchema,
  })
  .strict();
export type ReportItemDetailResponse = z.infer<typeof reportItemDetailResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 多批次 / 实验对比（P1）                                                      */
/* -------------------------------------------------------------------------- */

/** `POST /reports/compare` 入参：2～10 个唯一 uuid 批次；`baselineBatchId` 必须属于 `batchIds`。 */
export const reportCompareRequestSchema = z
  .object({
    batchIds: z.array(z.string().uuid()).min(COMPARE_MIN_BATCHES).max(COMPARE_MAX_BATCHES),
    baselineBatchId: z.string().uuid().optional(),
  })
  .strict()
  .superRefine((request, ctx) => {
    if (new Set(request.batchIds).size !== request.batchIds.length) {
      addIssue(ctx, ["batchIds"], "batchIds must not contain duplicates");
    }
    if (
      request.baselineBatchId !== undefined &&
      !request.batchIds.includes(request.baselineBatchId)
    ) {
      addIssue(ctx, ["baselineBatchId"], "baselineBatchId must be one of batchIds");
    }
  });
export type ReportCompareRequest = z.infer<typeof reportCompareRequestSchema>;

/** 对比中的单批次汇总（结构同报告汇总的核心展示面；`label` 为批次标签，缺省 `null`）。 */
export const reportComparisonBatchSchema = z
  .object({
    batchId: z.string().min(1),
    label: z.string().min(1).nullable(),
    configSnapshotId: z.string().min(1),
    isBaseline: z.boolean(),
    ...reportRangeShape,
  })
  .strict()
  .superRefine((batch, ctx) => {
    // 对比批次不携带 sampleSize 字段：由 outcomeDistribution 计数之和反推（四值计数之和 = 评测题项数）。
    validateReportRange(batch, null, ctx);
  });
export type ReportComparisonBatch = z.infer<typeof reportComparisonBatchSchema>;

/** 指标差值项：`delta = batchMean - baselineMean`（任一 `null` → `null`；比例差范围 -1..1）。 */
export const reportMetricDeltaSchema = z
  .object({
    key: metricKeySchema,
    delta: z.number().min(-1).max(1).nullable(),
  })
  .strict();
export type ReportMetricDelta = z.infer<typeof reportMetricDeltaSchema>;

/** 错误类型计数差值项：`delta = batchCount - baselineCount`（保留正负号）。 */
export const reportErrorTypeDeltaSchema = z
  .object({
    errorType: errorTypeSchema,
    delta: z.number().int().nullable(),
  })
  .strict();
export type ReportErrorTypeDelta = z.infer<typeof reportErrorTypeDeltaSchema>;

/** 单批次相对基线的差值（指标固定 8 项顺序、错误类型固定 5 项顺序）。 */
export const reportDeltaSchema = z
  .object({
    batchId: z.string().min(1),
    metrics: z.array(reportMetricDeltaSchema),
    errorTypes: z.array(reportErrorTypeDeltaSchema),
  })
  .strict()
  .superRefine((delta, ctx) => {
    validateFixedOrder(
      delta.metrics,
      REPORT_METRIC_KEYS,
      "metrics",
      "key",
      (metric) => metric.key,
      "REPORT_METRIC_KEYS",
      ctx,
    );
    validateFixedOrder(
      delta.errorTypes,
      REPORT_ERROR_TYPES,
      "errorTypes",
      "errorType",
      (stat) => stat.errorType,
      "REPORT_ERROR_TYPES",
      ctx,
    );
  });
export type ReportDelta = z.infer<typeof reportDeltaSchema>;

/** 配置快照差异值（JSON 值；`null` 合法）。 */
export const reportJsonValueSchema = z.json();
export type ReportJsonValue = z.infer<typeof reportJsonValueSchema>;

/** 配置差异项（直接复用模块 6 `diffConfigSnapshots` 输出项 `{ path, kind, before, after }`）。 */
export const reportConfigDiffEntrySchema = z
  .object({
    path: z.string().min(1),
    kind: z.enum(["changed", "added", "removed"]),
    before: reportJsonValueSchema,
    after: reportJsonValueSchema,
  })
  .strict();
export type ReportConfigDiffEntry = z.infer<typeof reportConfigDiffEntrySchema>;

/** 单批次相对基线的配置差异（无差异 → `diffs: []`）。 */
export const reportConfigDiffSchema = z
  .object({
    batchId: z.string().min(1),
    diffs: z.array(reportConfigDiffEntrySchema),
  })
  .strict();
export type ReportConfigDiff = z.infer<typeof reportConfigDiffSchema>;

/** `POST /reports/compare` 响应。 */
export const reportCompareResponseSchema = z
  .object({
    baselineBatchId: z.string().min(1),
    experimentId: z.string().uuid().nullable(),
    batches: z.array(reportComparisonBatchSchema).min(COMPARE_MIN_BATCHES).max(COMPARE_MAX_BATCHES),
    deltas: z.array(reportDeltaSchema),
    configDiff: z.array(reportConfigDiffSchema),
  })
  .strict()
  .superRefine((response, ctx) => {
    const batchIds = new Set<string>();
    response.batches.forEach((batch, index) => {
      if (batchIds.has(batch.batchId)) {
        addIssue(ctx, ["batches", index, "batchId"], "batches must not contain duplicate batchId");
      }
      batchIds.add(batch.batchId);
    });
    if (!batchIds.has(response.baselineBatchId)) {
      addIssue(ctx, ["baselineBatchId"], "baselineBatchId must match one of batches[].batchId");
    }
    const collectUniqueBatchIds = (
      entries: readonly { readonly batchId: string }[],
      field: "deltas" | "configDiff",
    ): void => {
      const seen = new Set<string>();
      entries.forEach((entry, index) => {
        if (seen.has(entry.batchId)) {
          addIssue(ctx, [field, index, "batchId"], `${field} must not contain duplicate batchId`);
        }
        seen.add(entry.batchId);
        if (!batchIds.has(entry.batchId)) {
          addIssue(ctx, [field, index, "batchId"], `${field} batchId must match one of batches`);
        }
      });
    };
    collectUniqueBatchIds(response.deltas, "deltas");
    collectUniqueBatchIds(response.configDiff, "configDiff");
  });
export type ReportCompareResponse = z.infer<typeof reportCompareResponseSchema>;

/* -------------------------------------------------------------------------- */
/* 服务端导出（P1，本期仅 CSV；C6）                                              */
/* -------------------------------------------------------------------------- */

/** `POST /reports/:batchId/exports` 入参：仅 `csv` / `pdf`（`png` / 未知 → `VALIDATION_ERROR`）。 */
export const reportExportCreateRequestSchema = z
  .object({
    format: reportExportFormatSchema,
  })
  .strict();
export type ReportExportCreateRequest = z.infer<typeof reportExportCreateRequestSchema>;

/**
 * 同源 BFF 下载路径：固定 `/api/reports/<batchId>/exports/<exportId>` 形状（batchId 仅安全 URL 字符、
 * exportId 为 uuid），拒绝绝对 URL、百分号编码、查询、片段与路径穿越。
 */
export const reportDownloadPathSchema = z
  .string()
  .regex(
    /^\/api\/reports\/[A-Za-z0-9_-]+\/exports\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
    {
      message:
        "downloadPath must be a same-origin BFF path (/api/reports/<batchId>/exports/<exportId>) without URL, encoding, query, fragment or traversal",
    },
  );

const expiresAfterCreated = (createdAt: string, expiresAt: string): boolean =>
  Date.parse(expiresAt) > Date.parse(createdAt);

const validateExpiryOrder = (
  value: { createdAt: string; expiresAt: string },
  ctx: z.RefinementCtx,
): void => {
  if (!expiresAfterCreated(value.createdAt, value.expiresAt)) {
    addIssue(ctx, ["expiresAt"], "expiresAt must be later than createdAt");
  }
};

const reportExportFileShape = {
  exportId: z.string().uuid(),
  format: reportExportFormatSchema,
  redacted: z.literal(true),
  sizeBytes: z.number().int().min(0),
  createdAt: isoTimestampSchema,
  expiresAt: isoTimestampSchema,
} as const;

/** `POST /reports/:batchId/exports` 成功响应（`redacted` 恒为 `true`；`downloadPath` 为 BFF 同源路径）。 */
export const reportExportCreateResponseSchema = z
  .object({
    ...reportExportFileShape,
    status: z.literal("ready"),
    downloadPath: reportDownloadPathSchema,
  })
  .strict()
  .superRefine((response, ctx) => {
    validateExpiryOrder(response, ctx);
    if (!response.downloadPath.endsWith(`/${response.exportId}`)) {
      addIssue(ctx, ["downloadPath"], "downloadPath must end with exportId");
    }
  });
export type ReportExportCreateResponse = z.infer<typeof reportExportCreateResponseSchema>;

/** 导出记录审计元数据（列表项；不含 `storagePath` / `contentSha256` / `purgedAt` / 签名 URL）。 */
export const reportExportRecordSchema = z
  .object({
    ...reportExportFileShape,
    status: reportExportStatusSchema,
    sizeBytes: z.number().int().min(0).nullable(),
  })
  .strict()
  .superRefine((record, ctx) => {
    if (record.status === "ready" && record.sizeBytes === null) {
      addIssue(ctx, ["sizeBytes"], "sizeBytes must not be null when status is ready");
    }
    validateExpiryOrder(record, ctx);
  });
export type ReportExportRecord = z.infer<typeof reportExportRecordSchema>;

/** `GET /reports/:batchId/exports` 响应（仅审计元数据）。 */
export const reportExportsListResponseSchema = z
  .object({
    exports: z.array(reportExportRecordSchema),
  })
  .strict();
export type ReportExportsListResponse = z.infer<typeof reportExportsListResponseSchema>;
