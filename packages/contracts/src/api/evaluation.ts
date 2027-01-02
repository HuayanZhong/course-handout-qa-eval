import { z } from "zod";

import { appErrorSchema } from "../errors/app.ts";
import { isoTimestampSchema } from "../structure/primitives.ts";
import { evalBatchStatusSchema } from "./enums.ts";

/** 评测批次摘要（`GET /api/evaluation/batches?courseId=` / `POST /api/evaluation/batches`）。 */
export const evalBatchSummarySchema = z.object({
  batchId: z.string().min(1),
  evalDatasetVersionId: z.string().min(1),
  configSnapshotId: z.string().min(1),
  status: evalBatchStatusSchema, // 字段名统一为 status（非 state）
  processed: z.number().int().min(0),
  total: z.number().int().min(0),
  createdAt: isoTimestampSchema,
  finishedAt: isoTimestampSchema.nullable().optional(),
  error: appErrorSchema.nullable().optional(), // 失败原因（脱敏）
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
