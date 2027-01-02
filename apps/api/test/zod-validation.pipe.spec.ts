import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ApiError } from "../src/access/api-error";
import { ZodValidationPipe } from "../src/access/zod-validation.pipe";

const querySchema = z.object({ query: z.string().min(1) }).strict();

function captureError(fn: () => unknown): unknown {
  try {
    fn();
    return null;
  } catch (error) {
    return error;
  }
}

describe("ZodValidationPipe", () => {
  const pipe = new ZodValidationPipe(querySchema);

  it("returns parsed data for valid input", () => {
    expect(pipe.transform({ query: "RRF 融合" })).toEqual({ query: "RRF 融合" });
  });

  it("throws ApiError VALIDATION_ERROR (400) for invalid input", () => {
    const invalidError = captureError(() => pipe.transform({ query: "" }));
    expect(invalidError).toBeInstanceOf(ApiError);
    expect((invalidError as ApiError).code).toBe("VALIDATION_ERROR");
    expect((invalidError as ApiError).status).toBe(400);
    expect((invalidError as ApiError).retryable).toBe(false);
    expect((invalidError as ApiError).detail).toEqual({ field: "query" });

    expect(captureError(() => pipe.transform(null))).toBeInstanceOf(ApiError);
    expect(captureError(() => pipe.transform({ query: "x", extra: true }))).toBeInstanceOf(
      ApiError,
    );
  });

  it("does not echo raw input values in the error message", () => {
    const secretInput = "讲义原文-不应出现在错误消息中";
    const pipeWithMaxLength = new ZodValidationPipe(z.object({ query: z.string().max(2) }));
    const error = captureError(() => pipeWithMaxLength.transform({ query: secretInput }));
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).not.toContain(secretInput);
  });
});
