import { describe, expect, it } from "vitest";

import {
  CITATION_FAILURE_REASONS,
  ERROR_CODES,
  ERROR_CODE_DEFAULT_MESSAGES,
  ERROR_CODE_HTTP_STATUS,
  ERROR_CODE_RETRYABLE,
  appErrorSchema,
  errorCodeSchema,
  errorEnvelopeSchema,
  httpStatusForErrorCode,
  ipcResultSchema,
  normalizeErrorCode,
} from "../src/index";

const REQUEST_ID = "11111111-1111-4111-8111-111111111111";

describe("ERROR_CODES", () => {
  it("is the single union of platform, desktop and frontend codes with unique values", () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    for (const code of [
      // 平台层（PR #29）
      "UNAUTHENTICATED",
      "FORBIDDEN",
      "VALIDATION_ERROR",
      "MODEL_TIMEOUT",
      // FOMA-30 桌面端
      "IMPORT_REJECTED",
      "HANDOUT_VERSION_NOT_FOUND",
      "IPC_UNTRUSTED_SENDER",
      // FOMA-33 前端 / BFF
      "CONFLICT",
      "SERVICE_UNAVAILABLE",
      "NETWORK_ERROR",
      "INVALID_RESPONSE",
      "NOT_IMPLEMENTED",
      "UNKNOWN_ERROR",
      "SYNC_STATE_UNKNOWN",
      "REPORT_NOT_READY",
      "REPORT_NOT_FOUND",
      "EXPORT_UNAVAILABLE",
      "IPC_UNAVAILABLE",
    ] as const) {
      expect(ERROR_CODES).toContain(code);
      expect(errorCodeSchema.parse(code)).toBe(code);
    }
  });

  it("excludes NOT_FOUND, NO_RETRIEVAL, CITATION_CHECK_FAILED and BAD_REQUEST", () => {
    for (const forbidden of ["NOT_FOUND", "NO_RETRIEVAL", "CITATION_CHECK_FAILED", "BAD_REQUEST"]) {
      expect(ERROR_CODES).not.toContain(forbidden);
      expect(errorCodeSchema.safeParse(forbidden).success).toBe(false);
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

describe("ERROR_CODE_HTTP_STATUS (exhaustive, no fallback)", () => {
  it("maps every error code exactly once and provides default message / retryable", () => {
    expect(Object.keys(ERROR_CODE_HTTP_STATUS).toSorted()).toEqual([...ERROR_CODES].toSorted());
    expect(Object.keys(ERROR_CODE_DEFAULT_MESSAGES).toSorted()).toEqual(
      [...ERROR_CODES].toSorted(),
    );
    expect(Object.keys(ERROR_CODE_RETRYABLE).toSorted()).toEqual([...ERROR_CODES].toSorted());
    for (const code of ERROR_CODES) {
      const status = ERROR_CODE_HTTP_STATUS[code];
      expect(Number.isInteger(status)).toBe(true);
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThanOrEqual(599);
      expect(httpStatusForErrorCode(code)).toBe(status);
      expect(ERROR_CODE_DEFAULT_MESSAGES[code].length).toBeGreaterThan(0);
      expect(typeof ERROR_CODE_RETRYABLE[code]).toBe("boolean");
    }
  });

  it("locks the key HTTP status mappings", () => {
    expect(ERROR_CODE_HTTP_STATUS.VALIDATION_ERROR).toBe(400);
    expect(ERROR_CODE_HTTP_STATUS.IPC_INVALID_ARGUMENT).toBe(400);
    expect(ERROR_CODE_HTTP_STATUS.IMPORT_REJECTED).toBe(400);
    expect(ERROR_CODE_HTTP_STATUS.UNAUTHENTICATED).toBe(401);
    expect(ERROR_CODE_HTTP_STATUS.FORBIDDEN).toBe(403);
    expect(ERROR_CODE_HTTP_STATUS.WORKSPACE_ACCESS_DENIED).toBe(403);
    expect(ERROR_CODE_HTTP_STATUS.REPORT_NOT_FOUND).toBe(404);
    expect(ERROR_CODE_HTTP_STATUS.HANDOUT_VERSION_NOT_FOUND).toBe(404);
    expect(ERROR_CODE_HTTP_STATUS.RATE_LIMITED).toBe(429);
    expect(ERROR_CODE_HTTP_STATUS.NOT_IMPLEMENTED).toBe(501);
    expect(ERROR_CODE_HTTP_STATUS.INVALID_RESPONSE).toBe(502);
    expect(ERROR_CODE_HTTP_STATUS.SERVICE_UNAVAILABLE).toBe(503);
    expect(ERROR_CODE_HTTP_STATUS.NETWORK_ERROR).toBe(503);
    expect(ERROR_CODE_HTTP_STATUS.EXPORT_UNAVAILABLE).toBe(503);
    expect(ERROR_CODE_HTTP_STATUS.IPC_UNAVAILABLE).toBe(503);
    expect(ERROR_CODE_HTTP_STATUS.MODEL_UNAVAILABLE).toBe(503);
    expect(ERROR_CODE_HTTP_STATUS.MODEL_TIMEOUT).toBe(504);
    expect(ERROR_CODE_HTTP_STATUS.INTERNAL_ERROR).toBe(500);
    expect(ERROR_CODE_HTTP_STATUS.UNKNOWN_ERROR).toBe(500);
    expect(ERROR_CODE_HTTP_STATUS.PARSE_FAILED).toBe(500);
    expect(ERROR_CODE_HTTP_STATUS.EXPORT_FAILED).toBe(500);
  });

  it("locks gateway / sync / state codes to 409 (regression guard)", () => {
    for (const code of [
      "CONFLICT",
      "SYNC_DISABLED",
      "SYNC_STATE_UNKNOWN",
      "HANDOUT_NOT_SYNCED",
      "INDEX_NOT_READY",
      "REPORT_NOT_READY",
      "PARSE_IN_PROGRESS",
      "VERSION_NOT_PARSED",
      "VERSION_ALREADY_PARSED",
      "STALE_STRUCTURE_VERSION",
    ] as const) {
      expect(ERROR_CODE_HTTP_STATUS[code]).toBe(409);
    }
  });

  it("marks only transient upstream codes retryable", () => {
    for (const code of [
      "MODEL_TIMEOUT",
      "MODEL_UNAVAILABLE",
      "RATE_LIMITED",
      "SERVICE_UNAVAILABLE",
      "NETWORK_ERROR",
    ] as const) {
      expect(ERROR_CODE_RETRYABLE[code]).toBe(true);
    }
    expect(ERROR_CODE_RETRYABLE.INTERNAL_ERROR).toBe(false);
    expect(ERROR_CODE_RETRYABLE.VALIDATION_ERROR).toBe(false);
    expect(ERROR_CODE_RETRYABLE.MODEL_TIMEOUT).toBe(true);
  });
});

describe("normalizeErrorCode", () => {
  it("keeps known codes and normalizes anything else to UNKNOWN_ERROR", () => {
    expect(normalizeErrorCode("MODEL_TIMEOUT")).toBe("MODEL_TIMEOUT");
    expect(normalizeErrorCode("UPSTREAM_NEW_CODE")).toBe("UNKNOWN_ERROR");
    expect(normalizeErrorCode("NO_RETRIEVAL")).toBe("UNKNOWN_ERROR");
    expect(normalizeErrorCode(undefined)).toBe("UNKNOWN_ERROR");
    expect(normalizeErrorCode(null)).toBe("UNKNOWN_ERROR");
    expect(normalizeErrorCode(500)).toBe("UNKNOWN_ERROR");
  });
});

describe("appErrorSchema / errorEnvelopeSchema / IpcResult", () => {
  const appError = {
    code: "MODEL_TIMEOUT",
    message: "模型响应超时",
    guidance: "请稍后重试",
    retryable: true,
    detail: {
      field: "question",
      missing: [
        { handoutVersionId: "hv-1", handoutTitle: "第 1 章", code: "HANDOUT_NOT_SYNCED" },
        { handoutVersionId: "hv-2", code: "INDEX_NOT_READY" },
      ],
    },
    partial: { pagesWithoutText: [3, 7] },
    requestId: REQUEST_ID,
  };

  it("preserves AppError fields (requestId / retryable / detail / partial)", () => {
    expect(appErrorSchema.parse(appError)).toEqual(appError);
    expect(
      appErrorSchema.parse({ code: "INTERNAL_ERROR", message: "服务内部错误", retryable: false }),
    ).toEqual({ code: "INTERNAL_ERROR", message: "服务内部错误", retryable: false });
  });

  it("rejects unknown codes, empty message and undeclared detail fields", () => {
    expect(appErrorSchema.safeParse({ ...appError, code: "NO_RETRIEVAL" }).success).toBe(false);
    expect(appErrorSchema.safeParse({ ...appError, code: "BAD_REQUEST" }).success).toBe(false);
    expect(appErrorSchema.safeParse({ ...appError, message: "" }).success).toBe(false);
    expect(
      appErrorSchema.safeParse({ ...appError, detail: { reasonCode: "x", extra: true } }).success,
    ).toBe(false);
  });

  it("wraps errors in the strict { error: AppError } wire envelope", () => {
    const envelope = { error: appError };
    expect(errorEnvelopeSchema.parse(envelope)).toEqual(envelope);
    // 旧扁平形状 { code, message, requestId } 与多余字段不得通过
    expect(
      errorEnvelopeSchema.safeParse({ code: "INTERNAL_ERROR", message: "x", requestId: REQUEST_ID })
        .success,
    ).toBe(false);
    expect(errorEnvelopeSchema.safeParse({ ...envelope, extra: 1 }).success).toBe(false);
    expect(errorEnvelopeSchema.safeParse({ error: { code: "INTERNAL_ERROR" } }).success).toBe(
      false,
    );
  });

  it("round-trips IpcResult ok:false error without losing fields", () => {
    const schema = ipcResultSchema(appErrorSchema);
    expect(schema.parse({ ok: false, error: appError })).toEqual({ ok: false, error: appError });
    expect(schema.safeParse({ ok: true, data: appError }).success).toBe(true);
    expect(schema.safeParse({ ok: false }).success).toBe(false);
  });
});

describe("FOMA-36 module 6 domain codes and detail.issues[]", () => {
  const NEW_CODES = [
    "DATASET_VERSION_NOT_FOUND",
    "DATASET_ITEM_NOT_FOUND",
    "CONFIG_SNAPSHOT_NOT_FOUND",
    "EXPERIMENT_NOT_FOUND",
    "ANNOTATION_RULE_VIOLATION",
    "DATASET_PUBLISH_REJECTED",
    "EXPERIMENT_VARIABLE_VIOLATION",
  ] as const;

  it("adds the seven domain codes with exhaustive mappings and no EVAL_BATCH_NOT_FOUND", () => {
    for (const code of NEW_CODES) {
      expect(ERROR_CODES).toContain(code);
      expect(errorCodeSchema.parse(code)).toBe(code);
      expect(ERROR_CODE_RETRYABLE[code]).toBe(false);
      expect(ERROR_CODE_DEFAULT_MESSAGES[code].length).toBeGreaterThan(0);
    }
    expect(ERROR_CODE_HTTP_STATUS.DATASET_VERSION_NOT_FOUND).toBe(404);
    expect(ERROR_CODE_HTTP_STATUS.DATASET_ITEM_NOT_FOUND).toBe(404);
    expect(ERROR_CODE_HTTP_STATUS.CONFIG_SNAPSHOT_NOT_FOUND).toBe(404);
    expect(ERROR_CODE_HTTP_STATUS.EXPERIMENT_NOT_FOUND).toBe(404);
    expect(ERROR_CODE_HTTP_STATUS.ANNOTATION_RULE_VIOLATION).toBe(409);
    expect(ERROR_CODE_HTTP_STATUS.DATASET_PUBLISH_REJECTED).toBe(409);
    expect(ERROR_CODE_HTTP_STATUS.EXPERIMENT_VARIABLE_VIOLATION).toBe(400);
    // 旧 M6 批次码不引入；EVALUATION_BATCH_NOT_FOUND 由 M4 PR 加入共享枚举
    expect(ERROR_CODES).not.toContain("EVAL_BATCH_NOT_FOUND");
  });

  it("accepts strict detail.issues[] entries and rejects values / extra fields", () => {
    const withIssues = {
      code: "IMPORT_REJECTED",
      message: "导入文件被拒绝",
      retryable: false,
      requestId: REQUEST_ID,
      detail: {
        issues: [
          { row: 2, itemId: "q-001", ordinal: 1, path: "goldEvidence", reasonCode: "INVALID" },
          { row: 3, reasonCode: "MISSING_FIELD" },
        ],
      },
    };
    expect(appErrorSchema.parse(withIssues)).toEqual(withIssues);
    expect(
      appErrorSchema.safeParse({
        ...withIssues,
        detail: { issues: [{ row: 2, reasonCode: "X", value: "echoed" }] },
      }).success,
    ).toBe(false);
    expect(
      appErrorSchema.safeParse({
        ...withIssues,
        detail: { issues: [{ row: 0, reasonCode: "X" }] },
      }).success,
    ).toBe(false);
    expect(
      appErrorSchema.safeParse({
        ...withIssues,
        detail: { issues: [{ itemId: "q-001" }] },
      }).success,
    ).toBe(false);
  });
});
