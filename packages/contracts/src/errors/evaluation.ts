/**
 * 评测领域（模块 4 · `EvaluationModule`）错误码（REQ-M4-001 F-20 / F-21、计划 v3.1 §3.4）。
 *
 * - 3 个 404 领域码与模块 6 共用；其中 `DATASET_VERSION_NOT_FOUND` / `CONFIG_SNAPSHOT_NOT_FOUND`
 *   已由 PR #52（FOMA-36 阶段 A，`errors/codes.ts` 单一来源）定义；**本文件只新增
 *   `EVALUATION_BATCH_NOT_FOUND`** 并并入统一 `ERROR_CODES`，不重复定义共享两码；
 * - 跨 workspace 仍为 `FORBIDDEN`(403)；
 * - 3 个 404 码**不写入 `biz_trace.error_code`**（评估 trace 只写既有码或 `null`）；
 * - 题项失败 `failure_reason` 与错误码映射见 `evaluation/enums.ts`（独立枚举，不新增错误码）。
 */

export const EVALUATION_ERROR_CODES = ["EVALUATION_BATCH_NOT_FOUND"] as const;

export type EvaluationErrorCode = (typeof EVALUATION_ERROR_CODES)[number];

export const EVALUATION_ERROR_CODE_HTTP_STATUS = {
  EVALUATION_BATCH_NOT_FOUND: 404,
} as const satisfies Record<EvaluationErrorCode, number>;

export const EVALUATION_ERROR_CODE_DEFAULT_MESSAGES = {
  EVALUATION_BATCH_NOT_FOUND: "未找到指定的评测批次",
} as const satisfies Record<EvaluationErrorCode, string>;

export const EVALUATION_ERROR_CODE_RETRYABLE = {
  EVALUATION_BATCH_NOT_FOUND: false,
} as const satisfies Record<EvaluationErrorCode, boolean>;
