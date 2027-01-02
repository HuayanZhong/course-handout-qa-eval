/**
 * 评测领域（模块 4 · `EvaluationModule`）错误码（REQ-M4-001 F-20 / F-21、计划 v3.1 §3.4）。
 *
 * - 3 个 404 领域码与模块 6 共用（`DATASET_VERSION_NOT_FOUND` / `CONFIG_SNAPSHOT_NOT_FOUND` /
 *   `EVALUATION_BATCH_NOT_FOUND`），并入统一 `ERROR_CODES`；跨 workspace 仍为 `FORBIDDEN`(403)；
 * - 3 个新码**不写入 `biz_trace.error_code`**（评估 trace 只写既有码或 `null`）；
 * - 题项失败 `failure_reason` 与错误码映射见 `evaluation/enums.ts`（独立枚举，不新增错误码）。
 */

export const EVALUATION_ERROR_CODES = [
  "DATASET_VERSION_NOT_FOUND",
  "CONFIG_SNAPSHOT_NOT_FOUND",
  "EVALUATION_BATCH_NOT_FOUND",
] as const;

export type EvaluationErrorCode = (typeof EVALUATION_ERROR_CODES)[number];

export const EVALUATION_ERROR_CODE_HTTP_STATUS = {
  DATASET_VERSION_NOT_FOUND: 404,
  CONFIG_SNAPSHOT_NOT_FOUND: 404,
  EVALUATION_BATCH_NOT_FOUND: 404,
} as const satisfies Record<EvaluationErrorCode, number>;

export const EVALUATION_ERROR_CODE_DEFAULT_MESSAGES = {
  DATASET_VERSION_NOT_FOUND: "未找到指定的评测集版本",
  CONFIG_SNAPSHOT_NOT_FOUND: "未找到指定的配置快照",
  EVALUATION_BATCH_NOT_FOUND: "未找到指定的评测批次",
} as const satisfies Record<EvaluationErrorCode, string>;

export const EVALUATION_ERROR_CODE_RETRYABLE = {
  DATASET_VERSION_NOT_FOUND: false,
  CONFIG_SNAPSHOT_NOT_FOUND: false,
  EVALUATION_BATCH_NOT_FOUND: false,
} as const satisfies Record<EvaluationErrorCode, boolean>;
