import { HttpException } from "@nestjs/common";

import {
  ERROR_CODE_DEFAULT_MESSAGES,
  ERROR_CODE_HTTP_STATUS,
  type ErrorCode,
} from "@handout/contracts";

import { ApiError } from "./api-error";

export interface MappedError {
  code: ErrorCode;
  message: string;
  status: number;
}

function mapHttpStatus(status: number): ErrorCode {
  if (status === ERROR_CODE_HTTP_STATUS.UNAUTHORIZED) {
    return "UNAUTHORIZED";
  }
  if (status === ERROR_CODE_HTTP_STATUS.FORBIDDEN) {
    return "FORBIDDEN";
  }
  if (status === ERROR_CODE_HTTP_STATUS.RATE_LIMITED) {
    return "RATE_LIMITED";
  }
  return status >= 400 && status < 500 ? "VALIDATION_ERROR" : "INTERNAL_ERROR";
}

/** 以契约默认文案构造 ERR-RESP 映射结果（单一构造点，避免重复字面量）。 */
function buildMapped(code: ErrorCode, message?: string): MappedError {
  return {
    code,
    message:
      message !== undefined && message.length > 0 ? message : ERROR_CODE_DEFAULT_MESSAGES[code],
    status: ERROR_CODE_HTTP_STATUS[code],
  };
}

/**
 * 异常 → ERR-RESP 单一映射：仅暴露契约内的错误码与安全文案，
 * 不向客户端透传上游 / 数据库 / 框架原始错误信息。
 * 领域错误码（如模型不可用 / 超时）只由调用方抛出 `ApiError` 指定，不按通用 HTTP 状态猜测。
 */
export function mapExceptionToError(exception: unknown): MappedError {
  if (exception instanceof ApiError) {
    return buildMapped(exception.code, exception.message);
  }
  if (exception instanceof HttpException) {
    return buildMapped(mapHttpStatus(exception.getStatus()));
  }
  return buildMapped("INTERNAL_ERROR");
}
