import { describe, expect, it } from "vitest";

import {
  CITATION_FAILURE_REASONS,
  ERROR_CODES,
  ERROR_CODE_DEFAULT_MESSAGES,
  ERROR_CODE_HTTP_STATUS,
  errorCodeSchema,
  errorResponseSchema,
  httpStatusForErrorCode,
} from "../src/index";

describe("error codes", () => {
  it("covers the committed error code list including INTERNAL_ERROR", () => {
    expect(ERROR_CODES).toEqual([
      "UNAUTHORIZED",
      "FORBIDDEN",
      "VALIDATION_ERROR",
      "SYNC_DISABLED",
      "HANDOUT_NOT_SYNCED",
      "INDEX_NOT_READY",
      "MODEL_UNAVAILABLE",
      "MODEL_TIMEOUT",
      "RATE_LIMITED",
      "INTERNAL_ERROR",
    ]);
    expect(ERROR_CODES).not.toContain("NO_RETRIEVAL");
    expect(ERROR_CODES).not.toContain("CITATION_CHECK_FAILED");
  });

  it("maps every error code to a single HTTP status and default message", () => {
    const expected: Record<string, number> = {
      UNAUTHORIZED: 401,
      FORBIDDEN: 403,
      VALIDATION_ERROR: 400,
      SYNC_DISABLED: 409,
      HANDOUT_NOT_SYNCED: 409,
      INDEX_NOT_READY: 409,
      MODEL_UNAVAILABLE: 503,
      MODEL_TIMEOUT: 504,
      RATE_LIMITED: 429,
      INTERNAL_ERROR: 500,
    };
    for (const code of ERROR_CODES) {
      expect(httpStatusForErrorCode(code)).toBe(expected[code]);
      expect(ERROR_CODE_HTTP_STATUS[code]).toBe(expected[code]);
      expect(ERROR_CODE_DEFAULT_MESSAGES[code].length).toBeGreaterThan(0);
      expect(errorCodeSchema.parse(code)).toBe(code);
    }
  });

  it("lists the four citation failure reasons", () => {
    expect(CITATION_FAILURE_REASONS).toEqual([
      "schema_invalid",
      "citation_id_not_in_retrieval",
      "quoted_text_not_found",
      "cited_page_mismatch",
    ]);
  });
});

describe("errorResponseSchema", () => {
  it("accepts a valid ERR-RESP envelope", () => {
    expect(
      errorResponseSchema.parse({
        code: "MODEL_TIMEOUT",
        message: ERROR_CODE_DEFAULT_MESSAGES.MODEL_TIMEOUT,
        requestId: "11111111-1111-4111-8111-111111111111",
      }),
    ).toMatchObject({ code: "MODEL_TIMEOUT" });
  });

  it("rejects unknown codes, non-uuid requestId, empty message and extra fields", () => {
    const base = {
      code: "UNAUTHORIZED",
      message: "未认证",
      requestId: "11111111-1111-4111-8111-111111111111",
    };
    expect(errorResponseSchema.safeParse({ ...base, code: "NO_RETRIEVAL" }).success).toBe(false);
    expect(errorResponseSchema.safeParse({ ...base, requestId: "req-1" }).success).toBe(false);
    expect(errorResponseSchema.safeParse({ ...base, message: "" }).success).toBe(false);
    expect(errorResponseSchema.safeParse({ ...base, issues: [] }).success).toBe(false);
  });
});
