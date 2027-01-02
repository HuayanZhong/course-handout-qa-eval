/**
 * 错误展示归一（渲染端：页面 / 错误边界 / 错误态组件共用）。
 *
 * 规则（FOMA-33 计划 v2 §3.5.1 / AC-04 / SC-A2-2）：
 * - 只认契约 `AppError`（`code` ∈ `ERROR_CODES`）；未知 / 缺失错误码不得按成功展示，
 *   统一落 `UNKNOWN_ERROR` 通用错误态；
 * - 原始未知错误标识**不进入 DOM**（仅可写入脱敏日志），页面只展示契约内错误码与 `requestId`。
 */
import {
  ERROR_CODE_DEFAULT_MESSAGES,
  ERROR_CODE_RETRYABLE,
  appErrorSchema,
  type ErrorCode,
} from "@handout/contracts";

export interface DisplayAppError {
  code: ErrorCode;
  message: string;
  guidance?: string;
  retryable: boolean;
  requestId?: string;
  /** 原始错误码缺失或不在契约白名单内（已归一为 `UNKNOWN_ERROR`）。 */
  normalizedUnknown: boolean;
}

export const UNKNOWN_ERROR_GUIDANCE = "请重试；若问题持续出现，请记录请求标识并联系管理员。";

export function toDisplayAppError(error: unknown): DisplayAppError {
  const parsed = appErrorSchema.safeParse(error);
  if (parsed.success) {
    const { code, message, guidance, retryable, requestId } = parsed.data;
    return {
      code,
      message,
      retryable,
      normalizedUnknown: false,
      ...(guidance === undefined ? {} : { guidance }),
      ...(requestId === undefined ? {} : { requestId }),
    };
  }
  const hasCode =
    typeof error === "object" &&
    error !== null &&
    typeof (error as { code?: unknown }).code === "string";
  return {
    code: "UNKNOWN_ERROR",
    message: ERROR_CODE_DEFAULT_MESSAGES.UNKNOWN_ERROR,
    guidance: UNKNOWN_ERROR_GUIDANCE,
    retryable: ERROR_CODE_RETRYABLE.UNKNOWN_ERROR,
    normalizedUnknown: hasCode,
  };
}
