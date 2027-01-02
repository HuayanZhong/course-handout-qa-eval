import type { AppError, ErrorCode } from "@handout/contracts";

/** `AppError` 中除 `code` / `message` 外的可选字段（随契约类型派生，不手写第二份）。 */
export type AppErrorExtras = Partial<Omit<AppError, "code" | "message">>;

/** 适配器入参 schema 的最小结构约束（不直接依赖 `zod` 类型）。 */
export interface AdapterInputSchema<T> {
  parse(input: unknown): T;
}

/**
 * 构造 `AppError`（适配层 / fixture 适配器统一入口）：
 * - `message` 只写可读中文原因，不含正文 / 路径 / 密钥 / 上游原文；
 * - `detail` 仅分类码 / 字段路径 / 缺失清单，不含值。
 */
export function makeAppError(
  code: ErrorCode,
  message: string,
  extras: AppErrorExtras = {},
): AppError {
  return {
    code,
    message,
    retryable: extras.retryable ?? false,
    ...(extras.guidance !== undefined ? { guidance: extras.guidance } : {}),
    ...(extras.requestId !== undefined ? { requestId: extras.requestId } : {}),
    ...(extras.detail !== undefined ? { detail: extras.detail } : {}),
    ...(extras.partial !== undefined ? { partial: extras.partial } : {}),
  };
}

/** 抛出 `AppError`（适配器 `ok:false` 解包 / 真实模式未接入降级）。 */
export function throwAppError(
  code: ErrorCode,
  message: string,
  extras: AppErrorExtras = {},
): never {
  throw makeAppError(code, message, extras);
}

function firstIssueFieldPath(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("issues" in error)) {
    return undefined;
  }
  const issues = (error as { issues?: unknown }).issues;
  if (!Array.isArray(issues) || issues.length === 0) {
    return undefined;
  }
  const first: unknown = issues[0];
  if (typeof first !== "object" || first === null || !("path" in first)) {
    return undefined;
  }
  const path = (first as { path?: unknown }).path;
  if (!Array.isArray(path) || path.length === 0) {
    return undefined;
  }
  return path.map(String).join(".");
}

/** 入参校验统一归 `AppError`：schema 校验失败返回 `VALIDATION_ERROR`（不把 ZodError 透传给页面）。 */
export function parseAdapterInput<T>(
  schema: AdapterInputSchema<T>,
  input: unknown,
  message: string,
  field?: string,
): T {
  try {
    return schema.parse(input);
  } catch (error) {
    const errorField = firstIssueFieldPath(error) ?? field;
    throw makeAppError(
      "VALIDATION_ERROR",
      message,
      errorField === undefined ? {} : { detail: { field: errorField } },
    );
  }
}
