import { z } from "zod";

import { outcomeSchema } from "../errors/outcome.ts";
import {
  dimensionSchema,
  errorTypeSchema,
  metricKeySchema,
  questionTypeSchema,
  supportLevelSchema,
} from "./enums.ts";
import { isoTimestampSchema } from "../structure/primitives.ts";
import { evalBatchSummarySchema } from "./evaluation.ts";
import { addAnswerCitationIssues, addDuplicateCitationIdIssues, qaCitationSchema } from "./qa.ts";
import { qaRetrievalResultItemSchema } from "./qa-records.ts";

/**
 * 报告契约（FOMA-35 模块 5 以此为起点，只可扩展、不破坏字段语义；按 FOMA-33 计划 v2.1 对齐）。
 *
 * 取值域约定：
 * - 所有指标 `mean`、`confidenceInterval.lower/upper` 与 `ErrorTypeStat.ratio` 均为 0–1 比例；
 * - `confidenceInterval.confidenceLevel` 取值域 0–1（如 0.95，缺省按 0.95 语义展示），
 *   `0 ≤ lower ≤ upper ≤ 1`；`format.ts` 只把指标值 / `ratio` 转百分比，`confidenceLevel` 不混用；
 * - `ErrorTypeStat.ratio = count / sampleSize`（题项级占比；`sampleSize` = 当前 `ReportSummary` 或
 *   `DimensionRow` 的样本量；一个题项可命中多类错误，`count` 之和可大于 `sampleSize`；
 *   `sampleSize === 0` 或统计缺失时 `ratio: null`）；
 * - 缺失 / 零值语义：无样本 → `metrics[].mean: null`、`errorTypes: []`（界面「暂无数据」，不画 0 值图）；
 *   有样本但该类为 0 → `errorTypes` 5 类齐全且 `count: 0`、`ratio: 0`；`metrics` 按 `key` 取值，不依赖数组顺序；
 *   `sampleSize` / `mean` / `confidenceInterval` 为 `null` 显示「未提供」。
 *
 * 坐标口径：`QaCitation.locator` 的 `charStart` / `charEnd` 为相对对应讲义版本 `normalizedBodyText`
 * （仅段落正文按 `order` 以单个 `\n` 连接）的 Unicode 码点偏移、左闭右开；`citedPage` 语义随
 * `pageIndexKind`（`docx_logical_page` 不是 Word 物理页）。
 */

export const REPORT_ITEMS_DEFAULT_LIMIT = 100;
export const REPORT_ITEMS_MAX_LIMIT = 200;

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

export const reportMetricSchema = z.object({
  key: metricKeySchema,
  mean: proportionSchema.nullable(), // 0–1 比例；null → 界面显示「未提供」
  sampleSize: z.number().int().min(0).nullable(), // null → 「未提供」
  confidenceInterval: confidenceIntervalSchema.nullable(),
});
export type ReportMetric = z.infer<typeof reportMetricSchema>;

/** 错误类型统计：`count` 为非负整数，`ratio = count / sampleSize`（0–1 比例；无样本 / 统计缺失为 null）。 */
export const errorTypeStatSchema = z.object({
  errorType: errorTypeSchema,
  count: z.number().int().min(0),
  ratio: proportionSchema.nullable(),
});
export type ErrorTypeStat = z.infer<typeof errorTypeStatSchema>;

/** 题项级错误类型占比：`sampleSize` 为 null 或 0 时返回 null（不臆造 0）。 */
export const computeErrorTypeRatio = (count: number, sampleSize: number | null): number | null =>
  sampleSize === null || sampleSize === 0 ? null : count / sampleSize;

const addIssue = (ctx: z.RefinementCtx, path: PropertyKey[], message: string): void => {
  ctx.addIssue({ code: "custom", message, path });
};

const validateReportMetricKeys = (metrics: ReportMetric[], ctx: z.RefinementCtx): void => {
  const seen = new Set<string>();
  metrics.forEach((metric, index) => {
    if (seen.has(metric.key)) {
      addIssue(ctx, ["metrics", index, "key"], "metrics must not contain duplicate key");
    }
    seen.add(metric.key);
  });
};

const validateErrorTypeStats = (
  errorTypes: ErrorTypeStat[],
  sampleSize: number | null,
  ctx: z.RefinementCtx,
): void => {
  if (sampleSize === null || sampleSize === 0) {
    if (errorTypes.length > 0) {
      addIssue(
        ctx,
        ["errorTypes"],
        "errorTypes must be empty when sampleSize is null or 0 (no sample)",
      );
    }
    return;
  }

  if (errorTypes.length === 0) {
    addIssue(ctx, ["errorTypes"], "errorTypes must not be empty when sampleSize > 0");
    return;
  }

  const seen = new Set<string>();
  errorTypes.forEach((stat, index) => {
    if (seen.has(stat.errorType)) {
      addIssue(
        ctx,
        ["errorTypes", index, "errorType"],
        "errorTypes must not contain duplicate errorType",
      );
    }
    seen.add(stat.errorType);

    const expected = computeErrorTypeRatio(stat.count, sampleSize);
    if (
      stat.ratio === null ||
      expected === null ||
      Math.abs(stat.ratio - expected) > RATIO_TOLERANCE
    ) {
      addIssue(ctx, ["errorTypes", index, "ratio"], "ratio must equal count / sampleSize");
    }
  });
};

/**
 * 单批次报告汇总（`GET /api/reports/[batchId]` → `{ report: ReportSummary | null, batch }`）。
 * `metrics` 设计为固定 8 个 key、`errorTypes` 固定 5 类；接口可返回子集，缺失 key 由界面补
 * 「未提供」/「暂无数据」，不臆造 0。
 */
export const reportSummarySchema = z
  .object({
    batchId: z.string().min(1),
    evalDatasetVersionId: z.string().min(1),
    configSnapshotId: z.string().min(1),
    sampleSize: z.number().int().min(0).nullable(),
    generatedAt: isoTimestampSchema.nullable(),
    metrics: z.array(reportMetricSchema),
    errorTypes: z.array(errorTypeStatSchema),
  })
  .superRefine((report, ctx) => {
    validateReportMetricKeys(report.metrics, ctx);
    validateErrorTypeStats(report.errorTypes, report.sampleSize, ctx);
  });
export type ReportSummary = z.infer<typeof reportSummarySchema>;

/** 维度汇总行（`GET /api/reports/[batchId]/dimensions?dimension=`）；`dimensionKey` 为服务端 token，`label` 仅展示。 */
export const dimensionRowSchema = z
  .object({
    dimensionKey: z.string().min(1),
    label: z.string().min(1),
    sampleSize: z.number().int().min(0),
    metrics: z.array(reportMetricSchema),
    errorTypes: z.array(errorTypeStatSchema).optional(),
  })
  .superRefine((row, ctx) => {
    validateReportMetricKeys(row.metrics, ctx);
    if (row.errorTypes !== undefined) {
      validateErrorTypeStats(row.errorTypes, row.sampleSize, ctx);
    }
  });
export type DimensionRow = z.infer<typeof dimensionRowSchema>;

/**
 * 逐条校验明细（schema 名 `evalValidationRecordSchema`，避免与模块 3 `validationRecordSchema` 撞名）。
 * 与题项级汇总 `EvalItemResult.supportLevel` / `errorTypes` 不得互相矛盾；缺失时界面显示
 * 「暂无数据 / 未提供」，不得臆造；空数组合法。
 */
export const evalValidationRecordSchema = z.object({
  validationRecordId: z.string().min(1),
  claimId: z.string().min(1).nullable().optional(),
  citationId: z.string().min(1).nullable().optional(),
  supportLevel: supportLevelSchema.nullable(),
  errorTypes: z.array(errorTypeSchema),
  rationale: z.string().optional(), // 为何部分支持 / 不支持
  evidenceChunkIds: z.array(z.string().min(1)).optional(),
});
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
 * 下钻题项结果（`GET /api/reports/[batchId]/items`）。
 *
 * - `citations` 复用 `QaCitation`（不叫 `claimCitationPairs`；`citationId` = `chunk_id`，无 `chunkId`）；
 *   同一题项内 `citationId` 不重复；`claimId` 必填（由 `QaCitation` 约束）；
 * - 与 `QaAskResponse` 同口径：`answered` ⇒ `answer` 非空且 `citations.length ≥ 1`；
 *   非 `answered` ⇒ `answer === null` 且 `citations` 为空；
 * - `supportLevel` / `errorTypes` 为**题项级汇总**（聚合规则由模块 4 定义并写入注释，前端只展示不重算）；
 *   `evalValidationRecords` 为逐条校验明细，二者不得互相矛盾；任一缺失时界面显示「暂无数据 / 未提供」；
 * - `qaRecordId?` / `goldChunks?` / `retrievedChunks?` 为预留可选字段（模块 4 定稿后填充；T1 只冻结形状，
 *   模块 4/5 定稿不得改名，新增字段走扩展）；P0 夹具可为空数组或省略；
 * - 注意：`chunkId` 保留在 `retrievedChunks[].chunkId`（检索候选片段标识，复用 `QaRetrievalResultItem`）、
 *   `goldChunks[].chunkId`（本次运行映射到的金标片段，随配置变化，见 `evalGoldChunkSchema` 注释）与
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
  })
  .superRefine((item, ctx) => {
    addAnswerCitationIssues(item, ctx);
    addDuplicateCitationIdIssues(item.citations, ctx);
  });
export type EvalItemResult = z.infer<typeof evalItemResultSchema>;

/** 单批次维度：仅四维（`course` / `handout` / `chapter` / `question_type`）；`eval_batch` 传参返回 400 `VALIDATION_ERROR`。 */
export const singleBatchDimensionSchema = dimensionSchema.exclude(["eval_batch"]);
export type SingleBatchDimension = z.infer<typeof singleBatchDimensionSchema>;

const reportFilterShape = {
  dimension: singleBatchDimensionSchema.optional(),
  dimensionKey: z.string().min(1).optional(),
  errorType: errorTypeSchema.optional(),
} as const;

const validateReportFilterPair = (
  filters: { dimension?: SingleBatchDimension; dimensionKey?: string },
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

/** `GET /api/reports/[batchId]/dimensions?dimension=` 查询参数（四维；缺省由服务端决定默认维度）。 */
export const reportDimensionsQuerySchema = z
  .object({
    dimension: singleBatchDimensionSchema.optional(),
  })
  .strict();
export type ReportDimensionsQuery = z.infer<typeof reportDimensionsQuerySchema>;

/** `GET /api/reports/[batchId]/items` 查询参数：复用 `reportFiltersSchema` + 分页（`limit` 1..200 默认 100，`offset` ≥ 0 默认 0）。 */
export const reportItemsQuerySchema = reportFiltersSchema.extend({
  limit: z.number().int().min(1).max(REPORT_ITEMS_MAX_LIMIT).default(REPORT_ITEMS_DEFAULT_LIMIT),
  offset: z.number().int().min(0).default(0),
});
export type ReportItemsQuery = z.infer<typeof reportItemsQuerySchema>;

/** `GET /api/reports/[batchId]` 响应。 */
export const reportBundleResponseSchema = z.object({
  report: reportSummarySchema.nullable(),
  batch: evalBatchSummarySchema,
});
export type ReportBundleResponse = z.infer<typeof reportBundleResponseSchema>;

/** `GET /api/reports/[batchId]/dimensions?dimension=` 响应。 */
export const reportDimensionsResponseSchema = z.object({
  dimension: singleBatchDimensionSchema,
  rows: z.array(dimensionRowSchema),
});
export type ReportDimensionsResponse = z.infer<typeof reportDimensionsResponseSchema>;

/** `GET /api/reports/[batchId]/error-types` 响应。 */
export const reportErrorTypesResponseSchema = z.object({
  errorTypes: z.array(errorTypeStatSchema),
});
export type ReportErrorTypesResponse = z.infer<typeof reportErrorTypesResponseSchema>;

/** `GET /api/reports/[batchId]/items` 响应（分页：`{ items, total }`）。 */
export const reportItemsResponseSchema = z.object({
  items: z.array(evalItemResultSchema),
  total: z.number().int().min(0),
});
export type ReportItemsResponse = z.infer<typeof reportItemsResponseSchema>;

/** `POST /api/reports/[batchId]/exports`（候选，P1，待模块 5 定稿）响应。 */
export const reportExportCreateResponseSchema = z.object({
  exportId: z.string().min(1),
});
export type ReportExportCreateResponse = z.infer<typeof reportExportCreateResponseSchema>;
