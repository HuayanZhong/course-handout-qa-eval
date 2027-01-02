import {
  ERROR_CODE_DEFAULT_MESSAGES,
  ERROR_CODE_HTTP_STATUS,
  ERROR_CODE_RETRYABLE,
  type AppError,
  type AppErrorDetail,
  type ErrorCode,
} from "@handout/contracts";

/** `ApiError` 可选扩展字段（由统一异常过滤器输出到 `AppError`）。 */
export interface ApiErrorOptions {
  message?: string;
  guidance?: string;
  detail?: AppErrorDetail;
  partial?: AppError["partial"];
  retryable?: boolean;
  requestId?: string;
}

/** 业务 / 接入层统一错误（由全局异常过滤器转换为 `{ error: AppError }` 封套）。 */
export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly guidance?: string;
  readonly detail?: AppErrorDetail;
  readonly partial?: AppError["partial"];
  readonly retryable: boolean;
  readonly requestId?: string;

  constructor(code: ErrorCode, optionsOrMessage?: string | ApiErrorOptions) {
    const options: ApiErrorOptions =
      typeof optionsOrMessage === "string"
        ? { message: optionsOrMessage }
        : (optionsOrMessage ?? {});
    super(options.message ?? ERROR_CODE_DEFAULT_MESSAGES[code]);
    this.name = "ApiError";
    this.code = code;
    this.status = ERROR_CODE_HTTP_STATUS[code];
    this.guidance = options.guidance;
    this.detail = options.detail;
    this.partial = options.partial;
    this.retryable = options.retryable ?? ERROR_CODE_RETRYABLE[code];
    this.requestId = options.requestId;
  }
}
