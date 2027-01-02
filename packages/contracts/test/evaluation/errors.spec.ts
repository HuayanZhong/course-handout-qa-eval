import { describe, expect, it } from "vitest";

import {
  appErrorDetailSchema,
  ERROR_CODE_DEFAULT_MESSAGES,
  ERROR_CODE_HTTP_STATUS,
  ERROR_CODE_RETRYABLE,
  ERROR_CODES,
  errorCodeSchema,
  errorIssueSchema,
  evaluationBatchErrorCodeSchema,
  EVALUATION_ERROR_CODES,
  EVALUATION_ERROR_CODE_DEFAULT_MESSAGES,
  EVALUATION_ERROR_CODE_HTTP_STATUS,
  EVALUATION_ERROR_CODE_RETRYABLE,
  supportAdjudicationRecordSchema,
  supportAnnotationRecordSchema,
} from "../../src/index";
import { HASH_F, TS, uuid } from "./fixtures";

describe("评测领域错误码（3 个 404 领域码 + 映射）", () => {
  it("merges into ERROR_CODES with exhaustive 404 / non-retryable / message maps", () => {
    expect(EVALUATION_ERROR_CODES).toEqual(["EVALUATION_BATCH_NOT_FOUND"]);
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    // 共享两码由 PR #52（模块 6）定义；M4 仅新增 EVALUATION_BATCH_NOT_FOUND（不重复定义）
    const sharedNotFoundCodes = ["DATASET_VERSION_NOT_FOUND", "CONFIG_SNAPSHOT_NOT_FOUND"] as const;
    for (const code of sharedNotFoundCodes) {
      expect(ERROR_CODES).toContain(code);
      expect(ERROR_CODE_HTTP_STATUS[code]).toBe(404);
      expect(ERROR_CODE_RETRYABLE[code]).toBe(false);
      expect(ERROR_CODE_DEFAULT_MESSAGES[code].length).toBeGreaterThan(0);
    }
    for (const code of EVALUATION_ERROR_CODES) {
      expect(ERROR_CODES).toContain(code);
      expect(errorCodeSchema.parse(code)).toBe(code);
      expect(ERROR_CODE_HTTP_STATUS[code]).toBe(404);
      expect(EVALUATION_ERROR_CODE_HTTP_STATUS[code]).toBe(404);
      expect(ERROR_CODE_RETRYABLE[code]).toBe(false);
      expect(EVALUATION_ERROR_CODE_RETRYABLE[code]).toBe(false);
      expect(ERROR_CODE_DEFAULT_MESSAGES[code]).toBe(EVALUATION_ERROR_CODE_DEFAULT_MESSAGES[code]);
      expect(ERROR_CODE_DEFAULT_MESSAGES[code].length).toBeGreaterThan(0);
    }
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    expect(ERROR_CODE_HTTP_STATUS.FORBIDDEN).toBe(403);
  });
});

describe("evaluationBatchErrorCodeSchema（批次 error_code 允许子集）", () => {
  it("accepts only the documented subset and rejects other error codes", () => {
    for (const code of [
      "MODEL_UNAVAILABLE",
      "MODEL_TIMEOUT",
      "RATE_LIMITED",
      "INDEX_NOT_READY",
      "VALIDATION_ERROR",
      "INTERNAL_ERROR",
    ]) {
      expect(evaluationBatchErrorCodeSchema.safeParse(code).success).toBe(true);
    }
    for (const code of [
      "CONFLICT",
      "FORBIDDEN",
      "EVALUATION_BATCH_NOT_FOUND",
      "INVALID_RESPONSE",
    ]) {
      expect(evaluationBatchErrorCodeSchema.safeParse(code).success).toBe(false);
    }
  });
});

describe("appErrorDetailSchema.issues[]（strict）", () => {
  it("accepts strict issue items with optional row / itemId / ordinal / path", () => {
    expect(
      errorIssueSchema.parse({
        reasonCode: "GOLD_EVIDENCE_UNMAPPED",
        itemId: "item-1",
        ordinal: 1,
      }),
    ).toBeTruthy();
    expect(
      appErrorDetailSchema.parse({
        issues: [
          { row: 3, path: "goldEvidence[0].quote", reasonCode: "QUOTE_MISMATCH" },
          { itemId: "item-2", ordinal: 1, reasonCode: "GOLD_EVIDENCE_UNMAPPED" },
        ],
      }).issues,
    ).toHaveLength(2);
  });

  it("rejects unknown / raw-text fields and invalid row / ordinal values", () => {
    for (const issue of [
      { reasonCode: "X", quote: "原文" },
      { reasonCode: "X", message: "原文" },
      { reasonCode: "X", question: "题干" },
      { row: 0, reasonCode: "X" },
      { ordinal: 0, reasonCode: "X" },
      { path: "" },
    ]) {
      expect(errorIssueSchema.safeParse(issue).success).toBe(false);
    }
    expect(
      appErrorDetailSchema.safeParse({ issues: [{ reasonCode: "X", extra: true }] }).success,
    ).toBe(false);
  });
});

describe("dataset/annotation.ts 支持度共享读取契约", () => {
  it("accepts annotation / adjudication read records with 64-hex fingerprint", () => {
    const annotation = supportAnnotationRecordSchema.parse({
      id: uuid(1),
      workspaceId: uuid(2),
      batchId: uuid(3),
      itemId: "item-1",
      citationPairIndex: 0,
      citationPairFingerprint: HASH_F,
      contentDigest: HASH_F,
      annotatorId: uuid(4),
      supportLevel: "fully_supported",
      note: null,
      submittedAt: TS,
      createdAt: TS,
    });
    expect(annotation.citationPairFingerprint).toHaveLength(64);
    expect(
      supportAdjudicationRecordSchema.parse({
        id: uuid(5),
        workspaceId: uuid(2),
        batchId: uuid(3),
        itemId: "item-1",
        citationPairIndex: 0,
        citationPairFingerprint: HASH_F,
        contentDigest: HASH_F,
        adjudicatorId: uuid(6),
        supportLevel: "not_supported",
        reason: "所引片段未支撑结论",
        adjudicatedRecordIds: null,
        disputed: null,
        adjudicatedAt: TS,
        createdAt: TS,
      }).supportLevel,
    ).toBe("not_supported");
  });

  it("rejects cpf_ prefixed fingerprints, empty adjudication reason and unknown fields", () => {
    const base = {
      id: uuid(1),
      workspaceId: uuid(2),
      batchId: uuid(3),
      itemId: "item-1",
      citationPairIndex: 0,
      citationPairFingerprint: `cpf_${HASH_F}`,
      annotatorId: uuid(4),
      supportLevel: "fully_supported",
      note: null,
      submittedAt: TS,
      createdAt: TS,
    };
    expect(supportAnnotationRecordSchema.safeParse(base).success).toBe(false);
    expect(
      supportAnnotationRecordSchema.safeParse({
        ...base,
        citationPairFingerprint: HASH_F,
        contentDigest: HASH_F,
        extra: 1,
      }).success,
    ).toBe(false);
    expect(
      supportAdjudicationRecordSchema.safeParse({
        id: uuid(5),
        workspaceId: uuid(2),
        batchId: uuid(3),
        itemId: "item-1",
        citationPairIndex: 0,
        citationPairFingerprint: HASH_F,
        contentDigest: HASH_F,
        adjudicatorId: uuid(6),
        supportLevel: "not_supported",
        reason: "",
        adjudicatedRecordIds: null,
        disputed: null,
        adjudicatedAt: TS,
        createdAt: TS,
      }).success,
    ).toBe(false);
  });
});
