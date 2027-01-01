import type { PipeTransform } from "@nestjs/common";
import type { ZodType } from "zod";

import { ApiError } from "./api-error";

/**
 * 接入层 ZOD：按契约 schema 校验请求入参；失败抛出 `ApiError("VALIDATION_ERROR")`，
 * 由统一异常过滤器输出 ERR-RESP 封套（`{ code, message, requestId }`）。
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const details = result.error.issues
        .slice(0, 5)
        .map((issue) => {
          const path = issue.path.map(String).join(".");
          return path.length > 0 ? `${path}: ${issue.message}` : issue.message;
        })
        .join("; ");
      throw new ApiError(
        "VALIDATION_ERROR",
        details.length > 0 ? `请求参数不合法：${details}` : undefined,
      );
    }
    return result.data;
  }
}
