import { HttpException } from "@nestjs/common";

import {
  ERROR_CODE_DEFAULT_MESSAGES,
  ERROR_CODE_HTTP_STATUS,
  ERROR_CODE_RETRYABLE,
  type AppError,
  type AppErrorDetail,
  type ErrorCode,
} from "@handout/contracts";

import { ApiError } from "./api-error";

export interface MappedError {
  code: ErrorCode;
  message: string;
  guidance?: string;
  retryable: boolean;
  detail?: AppErrorDetail;
  partial?: AppError["partial"];
  requestId?: string;
  status: number;
}

function mapHttpStatus(status: number): ErrorCode {
  if (status === ERROR_CODE_HTTP_STATUS.UNAUTHENTICATED) {
    return "UNAUTHENTICATED";
  }
  if (status === ERROR_CODE_HTTP_STATUS.FORBIDDEN) {
    return "FORBIDDEN";
  }
  if (status === ERROR_CODE_HTTP_STATUS.RATE_LIMITED) {
    return "RATE_LIMITED";
  }
  return status >= 400 && status < 500 ? "VALIDATION_ERROR" : "INTERNAL_ERROR";
}

/** 以契约默认文案构造映射结果（单一构造点，避免重复字面量）。 */
function buildMapped(
  code: ErrorCode,
  overrides: Partial<Omit<MappedError, "code" | "status">> = {},
): MappedError {
  return {
    code,
    message:
      overrides.message !== undefined && overrides.message.length > 0
        ? overrides.message
        : ERROR_CODE_DEFAULT_MESSAGES[code],
    retryable: overrides.retryable ?? ERROR_CODE_RETRYABLE[code],
    ...(overrides.guidance !== undefined ? { guidance: overrides.guidance } : {}),
    ...(overrides.detail !== undefined ? { detail: overrides.detail } : {}),
    ...(overrides.partial !== undefined ? { partial: overrides.partial } : {}),
    ...(overrides.requestId !== undefined ? { requestId: overrides.requestId } : {}),
    status: ERROR_CODE_HTTP_STATUS[code],
  };
}

/**
 * 异常 → `{ error: AppError }` 单一映射：仅暴露契约内的错误码与安全文案，
 * 不向客户端透传上游 / 数据库 / 框架原始错误信息。
 * 领域错误码（如模型不可用 / 超时）只由调用方抛出 `ApiError` 指定，不按通用 HTTP 状态猜测。
 */
export function mapExceptionToError(exception: unknown): MappedError {
  if (exception instanceof ApiError) {
    return buildMapped(exception.code, {
      message: exception.message,
      guidance: exception.guidance,
      retryable: exception.retryable,
      detail: exception.detail,
      partial: exception.partial,
      requestId: exception.requestId,
    });
  }
  if (exception instanceof HttpException) {
    return buildMapped(mapHttpStatus(exception.getStatus()));
  }
  return buildMapped("INTERNAL_ERROR");
}
