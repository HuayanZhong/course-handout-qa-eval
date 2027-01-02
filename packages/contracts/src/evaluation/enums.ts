import { z } from "zod";

import { errorCodeSchema } from "../errors/codes.ts";
import { outcomeSchema } from "../errors/outcome.ts";

/**
 * 评测领域枚举（REQ-M4-001、计划 v3.1 §3.4 / M4 / M5）。
 *
 * 说明：
 * - 错误类型（5 类）/ 支持度（三档）/ 问题类型（6 值）复用 `api/enums.ts` 单一来源；
 * - 批次列名 `state`、题项列名 `status`（v3.1 M4）；批次合法迁移表见 `batch.ts`；
 * - 题项 `failure_reason`（5 值）与 `ERROR_CODES` 的映射固定为 `EVALUATION_FAILURE_CODE_MAP`
 *   （`errorCode` 仅允许该子集，`failed` 当且仅当二者非空）；
 * - 批次级 `failure_reason`（3 值）与 `failed_stage="batch_prep"` 配套，不进题项 `failure_reason`。
 */

export const EVALUATION_BATCH_STATES = [
  "queued",
  "running",
  "completed",
  "partially_failed",
  "failed",
  "cancelled",
] as const;
export const evaluationBatchStateSchema = z.enum(EVALUATION_BATCH_STATES);
export type EvaluationBatchState = z.infer<typeof evaluationBatchStateSchema>;

export const EVALUATION_ITEM_STATUSES = ["pending", "running", "succeeded", "failed"] as const;
export const evaluationItemStatusSchema = z.enum(EVALUATION_ITEM_STATUSES);
export type EvaluationItemStatus = z.infer<typeof evaluationItemStatusSchema>;

/** 题项失败原因（5 值；自动上限达 3 次记 `internal_error`）。 */
export const EVALUATION_ITEM_FAILURE_REASONS = [
  "model_output_invalid",
  "model_unavailable",
  "model_timeout",
  "rate_limited",
  "internal_error",
] as const;
export const evaluationItemFailureReasonSchema = z.enum(EVALUATION_ITEM_FAILURE_REASONS);
export type EvaluationItemFailureReason = z.infer<typeof evaluationItemFailureReasonSchema>;

/** 题项失败可写入 `evaluation_batch_item.error_code` 的子集（DB CHECK 同口径）。 */
export const EVALUATION_ITEM_ERROR_CODES = [
  "INVALID_RESPONSE",
  "MODEL_UNAVAILABLE",
  "MODEL_TIMEOUT",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
] as const;
export const evaluationItemErrorCodeSchema = z.enum(EVALUATION_ITEM_ERROR_CODES);
export type EvaluationItemErrorCode = z.infer<typeof evaluationItemErrorCodeSchema>;

/** `failure_reason → error_code` 固定映射（REQ-M4-001 F-21）。 */
export const EVALUATION_FAILURE_CODE_MAP = {
  model_output_invalid: "INVALID_RESPONSE",
  model_unavailable: "MODEL_UNAVAILABLE",
  model_timeout: "MODEL_TIMEOUT",
  rate_limited: "RATE_LIMITED",
  internal_error: "INTERNAL_ERROR",
} as const satisfies Record<EvaluationItemFailureReason, EvaluationItemErrorCode>;

/** `error_code → failure_reason` 逆映射（一一对应）。 */
export const EVALUATION_FAILURE_REASON_BY_CODE = {
  INVALID_RESPONSE: "model_output_invalid",
  MODEL_UNAVAILABLE: "model_unavailable",
  MODEL_TIMEOUT: "model_timeout",
  RATE_LIMITED: "rate_limited",
  INTERNAL_ERROR: "internal_error",
} as const satisfies Record<EvaluationItemErrorCode, EvaluationItemFailureReason>;

/** 批次级准备失败原因（仅与 `failed_stage="batch_prep"` 配套；不进题项 `failure_reason`）。 */
export const EVALUATION_BATCH_FAILURE_REASONS = [
  "gold_evidence_unmapped",
  "body_digest_mismatch",
  "prep_failed",
] as const;
export const evaluationBatchFailureReasonSchema = z.enum(EVALUATION_BATCH_FAILURE_REASONS);
export type EvaluationBatchFailureReason = z.infer<typeof evaluationBatchFailureReasonSchema>;

export const EVALUATION_BATCH_FAILED_STAGES = ["batch_prep"] as const;
export const evaluationBatchFailedStageSchema = z.enum(EVALUATION_BATCH_FAILED_STAGES);
export type EvaluationBatchFailedStage = z.infer<typeof evaluationBatchFailedStageSchema>;

/** 支持度最终口径来源（模型初判永不标为人工来源）。 */
export const EVALUATION_SUPPORT_SOURCES = [
  "model_prejudgment",
  "human_review",
  "arbitration",
] as const;
export const resolvedSupportSourceSchema = z.enum(EVALUATION_SUPPORT_SOURCES);
export type ResolvedSupportSource = z.infer<typeof resolvedSupportSourceSchema>;

/** 回答忠实度断言来源（P0 仅模型初判；P1 人工金标覆盖）。 */
export const FAITHFULNESS_SOURCES = ["model_prejudgment", "human_review"] as const;
export const faithfulnessSourceSchema = z.enum(FAITHFULNESS_SOURCES);
export type FaithfulnessSource = z.infer<typeof faithfulnessSourceSchema>;

/** 置信区间不可用原因（F-14）。 */
export const EVALUATION_CI_NULL_REASONS = ["insufficient_sample", "undefined_metric"] as const;
export const evaluationCiNullReasonSchema = z.enum(EVALUATION_CI_NULL_REASONS);
export type EvaluationCiNullReason = z.infer<typeof evaluationCiNullReasonSchema>;

/** 9 项指标输出（8 项核心指标 + `partially_supported_rate` 单列；F-13）。 */
export const EVALUATION_METRIC_IDS = [
  "citation_precision",
  "citation_recall",
  "citation_f1",
  "support_rate",
  "unsupported_citation_rate",
  "partially_supported_rate",
  "retrieval_hit_rate",
  "mrr",
  "answer_faithfulness",
] as const;
export const evaluationMetricIdSchema = z.enum(EVALUATION_METRIC_IDS);
export type EvaluationMetricId = z.infer<typeof evaluationMetricIdSchema>;

/** `AppError.detail.reasonCode` 评测相关原因码（不是错误码，不入 `ERROR_CODES`）。 */
export const EVALUATION_DETAIL_REASON_CODES = [
  "GOLD_EVIDENCE_INVALID",
  "GOLD_EVIDENCE_UNMAPPED",
  "CI_METHOD_UNSUPPORTED",
  "PROMPT_HASH_DRIFT",
] as const;
export const evaluationDetailReasonCodeSchema = z.enum(EVALUATION_DETAIL_REASON_CODES);
export type EvaluationDetailReasonCode = z.infer<typeof evaluationDetailReasonCodeSchema>;

/** 评估 trace 允许写入 `biz_trace.error_code` 的既有码（3 个新 404 码不入）。 */
export const EVALUATION_TRACE_ERROR_CODES = [
  "MODEL_UNAVAILABLE",
  "MODEL_TIMEOUT",
  "RATE_LIMITED",
  "INVALID_RESPONSE",
  "INTERNAL_ERROR",
  "VALIDATION_ERROR",
  "CONFLICT",
] as const;

/** 评估 trace `error_code` 校验：既有码子集或 `null`（不得写 3 个新 404 码）。 */
export const evaluationTraceErrorCodeSchema = errorCodeSchema
  .nullable()
  .superRefine((value, ctx) => {
    if (
      value === "DATASET_VERSION_NOT_FOUND" ||
      value === "CONFIG_SNAPSHOT_NOT_FOUND" ||
      value === "EVALUATION_BATCH_NOT_FOUND"
    ) {
      ctx.addIssue({
        code: "custom",
        message: "3 个评测 404 领域码不写入 biz_trace.error_code",
      });
    }
  });

/** 复用的 outcome 四值（`answered` / `no_retrieval` / `citation_check_failed` / `model_judged_not_covered`）。 */
export const evaluationOutcomeSchema = outcomeSchema;
