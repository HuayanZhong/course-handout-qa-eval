import { z } from "zod";

import {
  addEvaluationBatchInvariantIssues,
  addEvaluationItemFailureIssues,
  addEvaluationVersionsBindingIssues,
  areEvaluationVersionsEqual,
  evaluationHandoutBindingsSchema,
  evaluationVersionsSchema,
} from "../evaluation/batch.ts";
import {
  evaluationBatchErrorCodeSchema,
  evaluationBatchFailedStageSchema,
  evaluationBatchFailureReasonSchema,
  evaluationBatchStateSchema,
  evaluationItemErrorCodeSchema,
  evaluationItemFailureReasonSchema,
  EVALUATION_LABEL_MAX_LENGTH,
} from "../evaluation/enums.ts";
import { evaluationBatchSummarySchema } from "../evaluation/metrics.ts";
import { evaluationItemResultSchema } from "../evaluation/result.ts";
import { itemIdSchema as evaluationItemIdSchema } from "../dataset/item.ts";
import { appErrorSchema } from "../errors/app.ts";
import { outcomeSchema } from "../errors/outcome.ts";
import { isoTimestampSchema, sha256HexSchema } from "../structure/primitives.ts";
import { splitConfigSchema } from "../config/split.ts";
import { errorTypeSchema, evalBatchStatusSchema, questionTypeSchema } from "./enums.ts";

/** 评测批次摘要（`GET /api/evaluation/batches?courseId=` / `POST /api/evaluation/batches`）。 */
export const evalBatchSummarySchema = z.object({
  batchId: z.string().min(1),
  evalDatasetVersionId: z.string().min(1),
  configSnapshotId: z.string().min(1),
  status: evalBatchStatusSchema, // 字段名统一为 status（非 state）；含 partially_failed
  processed: z.number().int().min(0),
  total: z.number().int().min(0),
  createdAt: isoTimestampSchema,
  finishedAt: isoTimestampSchema.nullable().optional(),
  error: appErrorSchema.nullable().optional(), // 失败原因（脱敏）
  label: z.string().min(1).nullable().optional(), // 批次展示标签（模块 4/6 提供；缺省用 batchId）
  experimentId: z.string().uuid().nullable().optional(), // 所属实验（模块 6 / F-14）
});
export type EvalBatchSummary = z.infer<typeof evalBatchSummarySchema>;

/**
 * 批次进度（`GET /api/evaluation/batches/events` SSE：`event: batch-progress`，`data: EvalBatchProgress`；
 * 心跳 `": heartbeat"` 每 15s，断线由客户端降级轮询 5s）。
 */
export const evalBatchProgressSchema = z.object({
  batchId: z.string().min(1),
  status: evalBatchStatusSchema,
  processed: z.number().int().min(0),
  total: z.number().int().min(0),
  updatedAt: isoTimestampSchema.optional(),
});
export type EvalBatchProgress = z.infer<typeof evalBatchProgressSchema>;

/** `POST /api/evaluation/batches` 入参（P1）；校验失败 `AppError.detail.missing`。 */
export const evalBatchCreateRequestSchema = z
  .object({
    evalDatasetVersionId: z.string().min(1),
    configSnapshotId: z.string().min(1),
    handoutVersionIds: z.array(z.string().min(1)).optional(),
  })
  .strict();
export type EvalBatchCreateRequest = z.infer<typeof evalBatchCreateRequestSchema>;

export const evalOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
});
export type EvalOption = z.infer<typeof evalOptionSchema>;

export const configSnapshotOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  isBaseline: z.boolean().optional(),
});
export type ConfigSnapshotOption = z.infer<typeof configSnapshotOptionSchema>;

/** `GET /api/evaluation/options`：接口未就绪时返回空数组 + 界面显示占位禁用说明。 */
export const evalOptionsSchema = z.object({
  datasetVersions: z.array(evalOptionSchema),
  configSnapshots: z.array(configSnapshotOptionSchema),
});
export type EvalOptions = z.infer<typeof evalOptionsSchema>;

export const evalBatchListResponseSchema = z.object({
  batches: z.array(evalBatchSummarySchema),
});
export type EvalBatchListResponse = z.infer<typeof evalBatchListResponseSchema>;

export const evalBatchCreateResponseSchema = z.object({
  batch: evalBatchSummarySchema,
});
export type EvalBatchCreateResponse = z.infer<typeof evalBatchCreateResponseSchema>;

// ---------------------------------------------------------------------------
// 模块 4 评测批次 REST 契约（FOMA-34 · `add-citation-evaluation`；计划 v3.1 §3.4）
//
// 说明：上方 `evalBatch*` / `evalOptions*` 为 FOMA-33 前端占位契约（报告 bundle 仍引用
// `evalBatchSummarySchema`），本段为 M4 正式 `EvaluationModule` 契约；NestJS 路径
// `/evaluation/batches/**`，BFF 路径 `/api/evaluation/batches/**`。错误统一 `{ error: AppError }` + `requestId`。
// 批次列名 `state`；`estimatedRemaining = totalItems - processedItems` 为派生字段（接口返回、不落库）。
// ---------------------------------------------------------------------------

export const EVALUATION_PAGE_DEFAULT_LIMIT = 20;
export const EVALUATION_PAGE_MAX_LIMIT = 100;

/** Realtime 私有频道 topic：`workspace:{workspaceId}:evaluation`；事件 `batch_progress`（只推计数）。 */
export const EVALUATION_PROGRESS_EVENT = "batch_progress" as const;

export function evaluationProgressTopic(workspaceId: string): string {
  return `workspace:${workspaceId}:evaluation`;
}

const countSchema = z.number().int().min(0);

/** `POST /evaluation/batches` 入参（strict；不接受客户端自报 workspaceId / userId / source / requestId，不得覆盖配置）。 */
export const evaluationBatchCreateRequestSchema = z
  .object({
    datasetVersionId: z.string().uuid(),
    configSnapshotId: z.string().uuid(),
    experimentId: z.string().uuid().optional(),
    label: z.string().trim().min(1).max(EVALUATION_LABEL_MAX_LENGTH).optional(),
  })
  .strict();
export type EvaluationBatchCreateRequest = z.infer<typeof evaluationBatchCreateRequestSchema>;

/** `POST /evaluation/batches` 响应（不返回独立 `datasetId`；`state` 恒为 `queued`）。 */
export const evaluationBatchCreateResponseSchema = z
  .object({
    requestId: z.string().min(1),
    batchId: z.string().uuid(),
    state: z.literal("queued"),
    datasetVersionId: z.string().uuid(),
    configSnapshotId: z.string().uuid(),
    totalItems: z.number().int().min(1),
    createdAt: isoTimestampSchema,
  })
  .strict();
export type EvaluationBatchCreateResponse = z.infer<typeof evaluationBatchCreateResponseSchema>;

/** `GET /evaluation/batches` 查询参数（P0 列表；排序 `createdAt desc, id asc`；分页默认 20、上限 100）。 */
export const evaluationBatchListQuerySchema = z
  .object({
    experimentId: z.string().uuid().optional(),
    datasetVersionId: z.string().uuid().optional(),
    configSnapshotId: z.string().uuid().optional(),
    state: evaluationBatchStateSchema.optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(EVALUATION_PAGE_MAX_LIMIT)
      .default(EVALUATION_PAGE_DEFAULT_LIMIT),
    offset: z.number().int().min(0).default(0),
  })
  .strict();
export type EvaluationBatchListQuery = z.infer<typeof evaluationBatchListQuerySchema>;

const evaluationBatchViewFields = {
  batchId: z.string().uuid(),
  datasetVersionId: z.string().uuid(),
  configSnapshotId: z.string().uuid(),
  experimentId: z.string().uuid().nullable(),
  label: z.string().min(1).max(EVALUATION_LABEL_MAX_LENGTH).nullable(),
  state: evaluationBatchStateSchema,
  totalItems: z.number().int().min(1),
  processedItems: countSchema,
  succeededItems: countSchema,
  failedItems: countSchema,
  estimatedRemaining: countSchema,
  errorCode: evaluationBatchErrorCodeSchema.nullable(),
  failureReason: evaluationBatchFailureReasonSchema.nullable(),
  failedStage: evaluationBatchFailedStageSchema.nullable(),
  createdAt: isoTimestampSchema,
  startedAt: isoTimestampSchema.nullable(),
  completedAt: isoTimestampSchema.nullable(),
  updatedAt: isoTimestampSchema,
} as const;

/** 批次列表项（含派生 `estimatedRemaining`；不含 variants / 原文）。 */
export const evaluationBatchListItemSchema = z
  .object(evaluationBatchViewFields)
  .strict()
  .superRefine((item, ctx) => {
    addEvaluationBatchInvariantIssues(item, ctx);
    if (item.estimatedRemaining !== item.totalItems - item.processedItems) {
      ctx.addIssue({
        code: "custom",
        path: ["estimatedRemaining"],
        message: "estimatedRemaining must equal totalItems - processedItems",
      });
    }
  });
export type EvaluationBatchListItem = z.infer<typeof evaluationBatchListItemSchema>;

/** `GET /evaluation/batches` 响应（分页 `{ items, total, limit, offset }`）。 */
export const evaluationBatchListResponseSchema = z
  .object({
    items: z.array(evaluationBatchListItemSchema),
    total: countSchema,
    limit: z.number().int().min(1).max(EVALUATION_PAGE_MAX_LIMIT),
    offset: countSchema,
  })
  .strict();
export type EvaluationBatchListResponse = z.infer<typeof evaluationBatchListResponseSchema>;

/**
 * `GET /evaluation/batches/:batchId`（及 `POST .../retry`）响应：批次主信息 + 计数（含派生
 * `estimatedRemaining`）+ 版本绑定 + `errorCode` / `failedStage` + 终态 `summary`
 * （`queued` / `running` / `cancelled` 为 `null`；`completed` / `partially_failed` 必有汇总；
 * `failed` 时为 `null` 或 0 成功题项汇总；prep 失败批次恒为 `null`）。
 */
export const evaluationBatchDetailSchema = z
  .object({
    ...evaluationBatchViewFields,
    configSnapshotHash: sha256HexSchema,
    splitSummary: splitConfigSchema,
    versions: evaluationVersionsSchema,
    handoutBindings: evaluationHandoutBindingsSchema,
    summary: evaluationBatchSummarySchema.nullable(),
  })
  .strict()
  .superRefine((detail, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    addEvaluationBatchInvariantIssues(detail, ctx);
    addEvaluationVersionsBindingIssues(detail.versions, detail, ctx);
    if (detail.estimatedRemaining !== detail.totalItems - detail.processedItems) {
      addIssue(["estimatedRemaining"], "estimatedRemaining must equal totalItems - processedItems");
    }
    if (detail.state === "queued" || detail.state === "running" || detail.state === "cancelled") {
      if (detail.summary !== null) {
        addIssue(["summary"], `summary must be null when state=${detail.state}`);
      }
      return;
    }
    if (
      detail.state === "failed" &&
      detail.failedStage === "batch_prep" &&
      detail.summary !== null
    ) {
      addIssue(["summary"], "prep-failed batch must have summary null");
      return;
    }
    if (detail.state === "completed" || detail.state === "partially_failed") {
      if (detail.summary === null) {
        addIssue(["summary"], `summary is required when state=${detail.state}`);
        return;
      }
    }
    if (detail.summary !== null) {
      if (detail.state === "failed" && detail.summary.evaluatedItems !== 0) {
        addIssue(
          ["summary", "evaluatedItems"],
          "failed batch summary must have evaluatedItems = 0",
        );
      }
      if (detail.summary.evaluatedItems !== detail.succeededItems) {
        addIssue(["summary", "evaluatedItems"], "summary.evaluatedItems must equal succeededItems");
      }
      if (detail.summary.failedItems !== detail.failedItems) {
        addIssue(["summary", "failedItems"], "summary.failedItems must equal failedItems");
      }
      if (detail.summary.totalItems !== detail.totalItems) {
        addIssue(["summary", "totalItems"], "summary.totalItems must equal totalItems");
      }
      if (!areEvaluationVersionsEqual(detail.summary.versions, detail.versions)) {
        addIssue(
          ["summary", "versions"],
          "summary.versions must equal detail.versions (datasetVersionId / split / models / promptBindings / evaluation / tokenizerVersion)",
        );
      }
    }
  });
export type EvaluationBatchDetail = z.infer<typeof evaluationBatchDetailSchema>;

/** `GET /evaluation/batches/:batchId/results` 查询参数（分页默认 20 / 上限 100；排序 `(itemOrder, itemId)`）。 */
export const evaluationBatchResultsQuerySchema = z
  .object({
    limit: z
      .number()
      .int()
      .min(1)
      .max(EVALUATION_PAGE_MAX_LIMIT)
      .default(EVALUATION_PAGE_DEFAULT_LIMIT),
    offset: z.number().int().min(0).default(0),
    status: z.enum(["succeeded", "failed"]).optional(),
    itemId: evaluationItemIdSchema.optional(),
    questionType: questionTypeSchema.optional(),
    outcome: outcomeSchema.optional(),
    errorType: errorTypeSchema.optional(),
  })
  .strict();
export type EvaluationBatchResultsQuery = z.infer<typeof evaluationBatchResultsQuerySchema>;

/** 成功题项结果行（含逐题评测结果）。 */
export const evaluationBatchSucceededResultItemSchema = z
  .object({
    status: z.literal("succeeded"),
    itemId: evaluationItemIdSchema,
    itemOrder: z.number().int().min(1),
    evalItemId: z.string().uuid(),
    questionType: questionTypeSchema,
    outcome: outcomeSchema,
    attemptCount: z.number().int().min(1),
    result: evaluationItemResultSchema,
  })
  .strict()
  .superRefine((item, ctx) => {
    if (
      item.result.itemId !== item.itemId ||
      item.result.itemOrder !== item.itemOrder ||
      item.result.evalItemId !== item.evalItemId ||
      item.result.outcome !== item.outcome
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["result"],
        message: "result must match itemId / itemOrder / evalItemId / outcome",
      });
    }
    if (
      (item.questionType === "not_covered_by_handout") !==
      item.result.metricComponents.notCoveredQuestion
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["result", "metricComponents", "notCoveredQuestion"],
        message: "notCoveredQuestion must equal (questionType === not_covered_by_handout)",
      });
    }
  });
export type EvaluationBatchSucceededResultItem = z.infer<
  typeof evaluationBatchSucceededResultItemSchema
>;

/** 失败题项状态行（无评测结果；含 `errorCode` / `failureReason` / `attemptCount`）。 */
export const evaluationBatchFailedResultItemSchema = z
  .object({
    status: z.literal("failed"),
    itemId: evaluationItemIdSchema,
    itemOrder: z.number().int().min(1),
    evalItemId: z.string().uuid(),
    questionType: questionTypeSchema,
    errorCode: evaluationItemErrorCodeSchema,
    failureReason: evaluationItemFailureReasonSchema,
    attemptCount: z.number().int().min(1),
  })
  .strict()
  .superRefine((item, ctx) => {
    addEvaluationItemFailureIssues(item, ctx);
  });
export type EvaluationBatchFailedResultItem = z.infer<typeof evaluationBatchFailedResultItemSchema>;

export const evaluationBatchResultItemSchema = z.discriminatedUnion("status", [
  evaluationBatchSucceededResultItemSchema,
  evaluationBatchFailedResultItemSchema,
]);
export type EvaluationBatchResultItem = z.infer<typeof evaluationBatchResultItemSchema>;

export const evaluationBatchResultsResponseSchema = z
  .object({
    items: z.array(evaluationBatchResultItemSchema),
    total: countSchema,
    limit: z.number().int().min(1).max(EVALUATION_PAGE_MAX_LIMIT),
    offset: countSchema,
  })
  .strict();
export type EvaluationBatchResultsResponse = z.infer<typeof evaluationBatchResultsResponseSchema>;

/** `POST /evaluation/batches/:batchId/retry` 入参（`itemIds` 缺省 = 全部 `failed` 题项；不得为空数组）。 */
export const evaluationBatchRetryRequestSchema = z
  .object({
    itemIds: z.array(evaluationItemIdSchema).min(1).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.itemIds !== undefined && new Set(value.itemIds).size !== value.itemIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["itemIds"],
        message: "itemIds must not contain duplicates",
      });
    }
  });
export type EvaluationBatchRetryRequest = z.infer<typeof evaluationBatchRetryRequestSchema>;

export const evaluationBatchRetryResponseSchema = evaluationBatchDetailSchema;
export type EvaluationBatchRetryResponse = EvaluationBatchDetail;

/** Realtime 进度事件 payload（strict 7 字段；只推计数，严禁问题 / 答案 / 引用原文 / 片段 / 错误细节）。 */
export const evaluationBatchProgressPayloadSchema = z
  .object({
    batchId: z.string().uuid(),
    state: evaluationBatchStateSchema,
    totalItems: z.number().int().min(1),
    processedItems: countSchema,
    succeededItems: countSchema,
    failedItems: countSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((payload, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    if (payload.processedItems !== payload.succeededItems + payload.failedItems) {
      addIssue(["processedItems"], "processedItems must equal succeededItems + failedItems");
    }
    if (payload.processedItems > payload.totalItems) {
      addIssue(["processedItems"], "processedItems must be <= totalItems");
    }
    if (payload.state === "queued" && payload.processedItems !== 0) {
      addIssue(["processedItems"], "queued payload must have processedItems = 0");
    }
    if (
      payload.state === "completed" &&
      (payload.succeededItems !== payload.totalItems || payload.failedItems !== 0)
    ) {
      addIssue(["succeededItems"], "completed payload requires succeededItems = totalItems");
    }
    if (payload.state === "failed") {
      if (payload.succeededItems !== 0) {
        addIssue(["succeededItems"], "failed payload requires succeededItems = 0");
      }
      if (
        payload.processedItems !== 0 &&
        (payload.failedItems !== payload.totalItems ||
          payload.processedItems !== payload.totalItems)
      ) {
        addIssue(
          ["processedItems"],
          "failed payload requires processedItems = 0 or all items failed",
        );
      }
    }
    if (
      payload.state === "partially_failed" &&
      (payload.processedItems !== payload.totalItems ||
        payload.succeededItems < 1 ||
        payload.failedItems < 1)
    ) {
      addIssue(
        ["processedItems"],
        "partially_failed payload requires all items terminal with both succeeded and failed",
      );
    }
  });
export type EvaluationBatchProgressPayload = z.infer<typeof evaluationBatchProgressPayloadSchema>;
