import { HttpException } from "@nestjs/common";

import {
  ERROR_CODE_DEFAULT_MESSAGES,
  httpStatusForErrorCode,
  type ErrorCode,
} from "@handout/contracts";

import { ApiError } from "./api-error";

export interface MappedError {
  code: ErrorCode;
  message: string;
  status: number;
}

function mapHttpStatus(status: number): ErrorCode {
  switch (status) {
    case 401:
      return "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 429:
      return "RATE_LIMITED";
    case 503:
      return "MODEL_UNAVAILABLE";
    case 504:
      return "MODEL_TIMEOUT";
    default:
      return status >= 400 && status < 500 ? "VALIDATION_ERROR" : "INTERNAL_ERROR";
  }
}

/**
 * 异常 → ERR-RESP 单一映射：仅暴露契约内的错误码与安全文案，
 * 不向客户端透传上游 / 数据库 / 框架原始错误信息。
 */
export function mapExceptionToError(exception: unknown): MappedError {
  if (exception instanceof ApiError) {
    const message =
      exception.message.length > 0
        ? exception.message
        : ERROR_CODE_DEFAULT_MESSAGES[exception.code];
    return {
      code: exception.code,
      message,
      status: httpStatusForErrorCode(exception.code),
    };
  }
  if (exception instanceof HttpException) {
    const code = mapHttpStatus(exception.getStatus());
    return {
      code,
      message: ERROR_CODE_DEFAULT_MESSAGES[code],
      status: httpStatusForErrorCode(code),
    };
  }
  return {
    code: "INTERNAL_ERROR",
    message: ERROR_CODE_DEFAULT_MESSAGES.INTERNAL_ERROR,
    status: httpStatusForErrorCode("INTERNAL_ERROR"),
  };
}
