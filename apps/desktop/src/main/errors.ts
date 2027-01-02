import {
  ERROR_CODE_DEFAULT_MESSAGES,
  ERROR_CODE_RETRYABLE,
  appErrorSchema,
} from "@handout/contracts";
import type { AppError, AppErrorDetail, ErrorCode } from "@handout/contracts";

export interface AppErrorInput {
  code: ErrorCode;
  message?: string;
  guidance?: string;
  retryable?: boolean;
  detail?: AppErrorDetail;
  partial?: { pagesWithoutText: number[] } | null;
}

/** 构造并校验统一错误信封（`@handout/contracts` 的 `appErrorSchema` 为唯一形状）。 */
export function createAppError(input: AppErrorInput): AppError {
  const candidate: AppError = {
    code: input.code,
    message: input.message ?? ERROR_CODE_DEFAULT_MESSAGES[input.code],
    retryable: input.retryable ?? ERROR_CODE_RETRYABLE[input.code],
    ...(input.guidance !== undefined ? { guidance: input.guidance } : {}),
    ...(input.detail !== undefined ? { detail: input.detail } : {}),
    ...(input.partial !== undefined ? { partial: input.partial } : {}),
  };
  return appErrorSchema.parse(candidate);
}

/** 领域错误载体：由服务层抛出，IPC 层原样映射为 `IpcResult` 的 `ok:false` 分支。 */
export class AppErrorException extends Error {
  readonly appError: AppError;

  constructor(appError: AppError) {
    super(appError.message);
    this.name = "AppErrorException";
    this.appError = appError;
  }
}

/** 抛出统一错误信封；不包含正文、路径或密钥。 */
export function raiseAppError(input: AppErrorInput): never {
  throw new AppErrorException(createAppError(input));
}

export function isAppErrorException(value: unknown): value is AppErrorException {
  return value instanceof AppErrorException;
}
