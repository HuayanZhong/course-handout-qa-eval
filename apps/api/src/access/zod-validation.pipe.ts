import type { PipeTransform } from "@nestjs/common";
import type { ZodType } from "zod";

import { ApiError } from "./api-error";

/**
 * 接入层 ZOD：按契约 schema 校验请求入参；失败抛出 `ApiError("VALIDATION_ERROR")`，
 * 由统一异常过滤器输出 `{ error: AppError }` 封套（含 `retryable` 与 `requestId`）。
 * 对外只返回契约默认文案与出错字段路径（`detail.field`，schema 键名，不含入参值），
 * 不回显 Zod issue 内部措辞或原始输入值。
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const field = result.error.issues[0]?.path.map(String).join(".");
      throw new ApiError(
        "VALIDATION_ERROR",
        field !== undefined && field.length > 0 ? { detail: { field } } : undefined,
      );
    }
    return result.data;
  }
}
