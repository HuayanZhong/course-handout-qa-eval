/* oxlint-disable vitest/expect-expect -- 断言经 expectInvalid / expectValid 辅助函数执行（校验失败即抛错） */
import { describe, expect, it } from "vitest";

import {
  appErrorSchema,
  CHUNK_ERROR_CODES,
  CHUNK_ERROR_CODE_DEFAULT_MESSAGES,
  CHUNK_ERROR_CODE_HTTP_STATUS,
  CHUNK_ERROR_CODE_RETRYABLE,
  CHUNK_REASON_CODES,
  chunkErrorCodeSchema,
  chunkReasonCodeSchema,
  CORRECTION_REJECT_REASONS,
  ERROR_CODE_DEFAULT_MESSAGES,
  ERROR_CODE_HTTP_STATUS,
  ERROR_CODE_RETRYABLE,
  ERROR_CODES,
  errorCodeSchema,
} from "../../src/index";
import { expectInvalid, expectValid } from "./fixtures";

const validError = (overrides: any = {}): any => ({
  code: "CHUNK_INPUT_INVALID",
  detail: { reasonCode: "TREE_CYCLE" },
  message: "结构树存在环，无法切分",
  guidance: "请先在校正中修复结构树",
  retryable: false,
  ...overrides,
});

describe("ERROR_CODES 中的切分错误码", () => {
  it("merges all CHUNK_* codes into the single global error code union", () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    for (const code of CHUNK_ERROR_CODES) {
      expect(ERROR_CODES).toContain(code);
      expect(errorCodeSchema.parse(code)).toBe(code);
      expect(chunkErrorCodeSchema.parse(code)).toBe(code);
    }
    expect(CHUNK_ERROR_CODES).toHaveLength(8);
  });

  it("does not define an independent chunk error envelope or CHUNK_CANCELLED", () => {
    expect(errorCodeSchema.safeParse("CHUNK_CANCELLED").success).toBe(false);
    expect(errorCodeSchema.safeParse("CHUNK_RESULT_CORRUPT").success).toBe(false);
    expect(ERROR_CODES).not.toContain("CHUNK_CANCELLED");
  });

  it("provides exhaustive HTTP status / retryable / default message entries for chunk codes", () => {
    for (const code of CHUNK_ERROR_CODES) {
      expect(ERROR_CODE_HTTP_STATUS[code]).toBe(CHUNK_ERROR_CODE_HTTP_STATUS[code]);
      expect(ERROR_CODE_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(ERROR_CODE_HTTP_STATUS[code]).toBeLessThanOrEqual(599);
      expect(ERROR_CODE_RETRYABLE[code]).toBe(CHUNK_ERROR_CODE_RETRYABLE[code]);
      expect(typeof ERROR_CODE_RETRYABLE[code]).toBe("boolean");
      expect(ERROR_CODE_DEFAULT_MESSAGES[code]).toBe(CHUNK_ERROR_CODE_DEFAULT_MESSAGES[code]);
      expect(ERROR_CODE_DEFAULT_MESSAGES[code].length).toBeGreaterThan(0);
    }
    expect(ERROR_CODE_HTTP_STATUS.CHUNK_INPUT_INVALID).toBe(400);
    expect(ERROR_CODE_HTTP_STATUS.CHUNK_JOB_IN_PROGRESS).toBe(409);
    expect(ERROR_CODE_HTTP_STATUS.CHUNK_RESULT_NOT_FOUND).toBe(404);
    expect(ERROR_CODE_HTTP_STATUS.CHUNK_JOB_FAILED).toBe(500);
  });
});

describe("chunkReasonCodeSchema（切分领域原因码）", () => {
  it("accepts every documented reason code and rejects unknown ones", () => {
    expect(CHUNK_REASON_CODES).toHaveLength(33);
    expect(new Set(CHUNK_REASON_CODES).size).toBe(CHUNK_REASON_CODES.length);
    for (const reasonCode of CHUNK_REASON_CODES) {
      expect(chunkReasonCodeSchema.parse(reasonCode)).toBe(reasonCode);
    }
    expect(chunkReasonCodeSchema.safeParse("UNKNOWN_REASON").success).toBe(false);
    expect(chunkReasonCodeSchema.safeParse("MAX_CHARS_EXCEEDED").success).toBe(false);
  });
});

describe("appErrorSchema（统一 AppError 信封中的切分错误）", () => {
  it("accepts every chunk error code paired with every chunk reason code", () => {
    for (const code of CHUNK_ERROR_CODES) {
      for (const reasonCode of CHUNK_REASON_CODES) {
        expect(appErrorSchema.parse(validError({ code, detail: { reasonCode } })).code).toBe(code);
      }
    }
  });

  it("accepts correction reason codes in detail.reasonCode (string detail field)", () => {
    for (const reasonCode of CORRECTION_REJECT_REASONS) {
      expectValid(
        appErrorSchema,
        validError({ code: "CORRECTION_REJECTED", detail: { reasonCode } }),
      );
    }
  });

  it("accepts detail.errorType / detail.field / partial / requestId payloads", () => {
    expectValid(
      appErrorSchema,
      validError({
        code: "PARSE_FAILED",
        detail: { errorType: "NO_EXTRACTABLE_TEXT" },
        partial: { pagesWithoutText: [1, 3] },
      }),
    );
    expectValid(
      appErrorSchema,
      validError({
        code: "IMPORT_REJECTED",
        detail: { errorType: "FILE_TOO_LARGE" },
        partial: null,
        requestId: "req-1",
      }),
    );
    expectValid(
      appErrorSchema,
      validError({
        code: "IPC_INVALID_ARGUMENT",
        detail: { field: "handoutVersionId" },
        guidance: undefined,
        retryable: true,
      }),
    );
  });

  it("rejects unknown codes and malformed envelope fields", () => {
    expectInvalid(appErrorSchema, validError({ code: "CHUNK_CANCELLED" }), ["code"]);
    expectInvalid(appErrorSchema, validError({ message: "" }), ["message"]);
    expectInvalid(appErrorSchema, validError({ guidance: "" }), ["guidance"]);
    expectInvalid(appErrorSchema, validError({ retryable: "no" }), ["retryable"]);
    expectInvalid(appErrorSchema, validError({ partial: { pagesWithoutText: [0] } }), [
      "partial",
      "pagesWithoutText",
      0,
    ]);
  });

  it("rejects unknown fields inside detail (.strict())", () => {
    expectInvalid(
      appErrorSchema,
      validError({ detail: { reasonCode: "TREE_CYCLE", extra: true } }),
      ["detail"],
    );
  });

  it("supports UNSPLITTABLE_GRAPHEME as non-retryable CHUNK_INPUT_INVALID", () => {
    const error = appErrorSchema.parse(
      validError({
        code: "CHUNK_INPUT_INVALID",
        detail: { reasonCode: "UNSPLITTABLE_GRAPHEME" },
        retryable: false,
        guidance: "请调大 maxChars 后重试",
      }),
    );
    expect(error.detail?.reasonCode).toBe("UNSPLITTABLE_GRAPHEME");
    expect(error.retryable).toBe(false);
  });

  it("keeps module 2 reason-code pairings sound under the unified envelope", () => {
    const pairs: Array<[string, string]> = [
      ["CHUNK_CONFIG_INVALID", "MIN_CHARS_INVALID"],
      ["CHUNK_CONFIG_INVALID", "MAX_CHARS_INVALID"],
      ["CHUNK_CONFIG_INVALID", "MIN_GREATER_THAN_MAX"],
      ["CHUNK_OVERLAP_UNSUPPORTED", "OVERLAP_NOT_ZERO"],
      ["CHUNK_JOB_IN_PROGRESS", "SINGLE_FLIGHT_ACTIVE"],
      ["CHUNK_STALE_INPUT", "EXPECTED_STRUCTURE_MISMATCH"],
      ["CHUNK_STALE_INPUT", "STRUCTURE_CHANGED_DURING_RUN"],
      ["CHUNK_PERSIST_FAILED", "ATOMIC_WRITE_FAILED"],
      ["CHUNK_PERSIST_FAILED", "RESULT_CORRUPT"],
      ["CHUNK_RESULT_NOT_FOUND", "NO_RESULT_YET"],
      ["CHUNK_JOB_FAILED", "WORKER_CRASHED"],
      ["CHUNK_JOB_FAILED", "INTERNAL_ERROR"],
    ];
    for (const [code, reasonCode] of pairs) {
      expectValid(appErrorSchema, validError({ code, detail: { reasonCode } }));
    }
  });
});
