import {
  ERROR_CODE_DEFAULT_MESSAGES,
  httpStatusForErrorCode,
  type ErrorCode,
} from "@handout/contracts";

/** 业务 / 接入层统一错误（由全局异常过滤器转换为 ERR-RESP 封套）。 */
export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, message?: string) {
    super(message ?? ERROR_CODE_DEFAULT_MESSAGES[code]);
    this.name = "ApiError";
    this.code = code;
    this.status = httpStatusForErrorCode(code);
  }
}
