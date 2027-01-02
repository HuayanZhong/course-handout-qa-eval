import { describe, expect, it } from "vitest";

import {
  CITATION_PAIR_FINGERPRINT_PATTERN,
  SUPPORT_ANNOTATION_CSV_COLUMNS,
  SUPPORT_ANNOTATION_CSV_HEADER,
  SUPPORT_LEVELS,
  citationPairFingerprintSchema,
  supportAdjudicationRecordSchema,
  supportAdjudicationSubmissionSchema,
  supportAnnotationImportRequestSchema,
  supportAnnotationImportResponseSchema,
  supportAnnotationRecordSchema,
  supportAnnotationSubmitRequestSchema,
  supportAnnotationSubmitResponseSchema,
  supportAnnotationSubmissionSchema,
  supportAnnotationsImportJsonSchema,
  supportSubmissionSchema,
} from "../src/index";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const FINGERPRINT = "0123456789abcdef".repeat(4);

function base() {
  return {
    batchId: ID_A,
    itemId: "q-001",
    citationPairIndex: 0,
    citationId: "chk_0123456789abcdef",
    claimText: "结论文本",
    quotedText: "引文",
    citationPairFingerprint: FINGERPRINT,
    supportLevel: "fully_supported",
  };
}

describe("citationPairFingerprint", () => {
  it("requires 64 lowercase hex with no cpf_ prefix", () => {
    expect(CITATION_PAIR_FINGERPRINT_PATTERN.test(FINGERPRINT)).toBe(true);
    expect(citationPairFingerprintSchema.safeParse(FINGERPRINT).success).toBe(true);
    expect(citationPairFingerprintSchema.safeParse(`cpf_${FINGERPRINT}`).success).toBe(false);
    expect(citationPairFingerprintSchema.safeParse(FINGERPRINT.toUpperCase()).success).toBe(false);
    expect(citationPairFingerprintSchema.safeParse("a".repeat(63)).success).toBe(false);
  });

  it("locks support levels", () => {
    expect(SUPPORT_LEVELS).toEqual(["fully_supported", "partially_supported", "not_supported"]);
  });
});

describe("support annotation / adjudication submissions", () => {
  it("accepts annotation and adjudication bodies discriminated by recordType", () => {
    expect(
      supportAnnotationSubmissionSchema.safeParse({
        recordType: "annotation",
        ...base(),
        note: "标注说明",
      }).success,
    ).toBe(true);
    expect(
      supportAnnotationSubmissionSchema.safeParse({ recordType: "annotation", ...base() }).success,
    ).toBe(true);
    expect(
      supportAdjudicationSubmissionSchema.safeParse({
        recordType: "adjudication",
        ...base(),
        supportLevel: "not_supported",
        reason: "片段不支持结论",
        adjudicatedRecordIds: [ID_A, ID_B],
        disputed: true,
      }).success,
    ).toBe(true);
    expect(
      supportSubmissionSchema.safeParse({
        recordType: "adjudication",
        ...base(),
        reason: "reason",
      }).success,
    ).toBe(true);
  });

  it("requires reason for adjudication and note/reason format rules", () => {
    expect(
      supportAdjudicationSubmissionSchema.safeParse({ recordType: "adjudication", ...base() })
        .success,
    ).toBe(false);
    expect(
      supportAdjudicationSubmissionSchema.safeParse({
        recordType: "adjudication",
        ...base(),
        reason: "  ",
      }).success,
    ).toBe(false);
    expect(
      supportAnnotationSubmissionSchema.safeParse({
        recordType: "annotation",
        ...base(),
        note: " ",
      }).success,
    ).toBe(false);
  });

  it("accepts omitted or empty context columns (citationId / claimText / quotedText)", () => {
    const { citationId: _c, claimText: _cl, quotedText: _q, ...withoutContext } = base();
    expect(
      supportAnnotationSubmissionSchema.safeParse({
        recordType: "annotation",
        ...withoutContext,
      }).success,
    ).toBe(true);
    expect(
      supportAnnotationSubmissionSchema.safeParse({
        recordType: "annotation",
        ...base(),
        citationId: "",
        claimText: "",
        quotedText: "",
      }).success,
    ).toBe(true);
    expect(
      supportAnnotationSubmissionSchema.safeParse({
        recordType: "annotation",
        ...base(),
        citationId: null,
        claimText: null,
        quotedText: null,
      }).success,
    ).toBe(true);
  });

  it("rejects self-reported identity and unknown fields via strict", () => {
    for (const body of [
      { recordType: "annotation", ...base(), annotatorId: ID_A },
      { recordType: "annotation", ...base(), adjudicatorId: ID_A },
      { recordType: "annotation", ...base(), workspaceId: ID_A },
      { recordType: "annotation", ...base(), userId: ID_A },
    ]) {
      expect(supportAnnotationSubmissionSchema.safeParse(body).success).toBe(false);
      expect(supportAnnotationSubmitRequestSchema.safeParse(body).success).toBe(false);
    }
    expect(
      supportAdjudicationSubmissionSchema.safeParse({
        recordType: "adjudication",
        ...base(),
        reason: "ok",
        adjudicatorId: ID_A,
      }).success,
    ).toBe(false);
  });

  it.each([
    ["bad level", { supportLevel: "supported" }],
    ["negative index", { citationPairIndex: -1 }],
    ["non-integer index", { citationPairIndex: 1.5 }],
    ["invalid batchId", { batchId: "batch-1" }],
    ["bad itemId", { itemId: "bad id" }],
  ])("rejects %s", (_label, patch) => {
    expect(
      supportAnnotationSubmissionSchema.safeParse({
        recordType: "annotation",
        ...base(),
        ...patch,
      }).success,
    ).toBe(false);
  });
});

describe("shared read records", () => {
  it("validates annotation record with id / submittedAt / contentDigest", () => {
    const record = {
      id: ID_A,
      workspaceId: ID_B,
      batchId: ID_A,
      itemId: "q-001",
      citationPairIndex: 0,
      citationPairFingerprint: FINGERPRINT,
      annotatorId: ID_B,
      supportLevel: "fully_supported",
      note: null,
      contentDigest: "f".repeat(64),
      submittedAt: "2027-01-02T10:00:00.000Z",
      createdAt: "2027-01-02T10:00:00.000Z",
    };
    expect(supportAnnotationRecordSchema.safeParse(record).success).toBe(true);
    expect(supportAnnotationRecordSchema.safeParse({ ...record, recordId: ID_A }).success).toBe(
      false,
    );
    // API 响应为对外投影：含 recordType、不含 workspaceId / contentDigest / createdAt
    expect(supportAnnotationSubmitResponseSchema.safeParse(record).success).toBe(false);
    const projection = {
      recordType: "annotation",
      id: ID_A,
      batchId: ID_A,
      itemId: "q-001",
      citationPairIndex: 0,
      citationPairFingerprint: FINGERPRINT,
      annotatorId: ID_B,
      supportLevel: "fully_supported",
      note: null,
      submittedAt: "2027-01-02T10:00:00.000Z",
    };
    expect(supportAnnotationSubmitResponseSchema.safeParse(projection).success).toBe(true);
    expect(
      supportAnnotationSubmitResponseSchema.safeParse({ ...projection, workspaceId: ID_B }).success,
    ).toBe(false);
  });

  it("validates adjudication record with adjudicatedAt and optional fields", () => {
    const record = {
      id: ID_A,
      workspaceId: ID_B,
      batchId: ID_A,
      itemId: "q-001",
      citationPairIndex: 1,
      citationPairFingerprint: FINGERPRINT,
      adjudicatorId: ID_B,
      supportLevel: "partially_supported",
      reason: "部分支持",
      adjudicatedRecordIds: [ID_A],
      disputed: true,
      contentDigest: "f".repeat(64),
      adjudicatedAt: "2027-01-02T10:00:00.000Z",
      createdAt: "2027-01-02T10:00:00.000Z",
    };
    expect(supportAdjudicationRecordSchema.safeParse(record).success).toBe(true);
    expect(
      supportAdjudicationRecordSchema.safeParse({
        ...record,
        adjudicatedRecordIds: null,
        disputed: null,
      }).success,
    ).toBe(true);
    expect(supportAdjudicationRecordSchema.safeParse({ ...record, reason: "" }).success).toBe(
      false,
    );
    const adjudicationProjection = {
      recordType: "adjudication",
      id: ID_A,
      batchId: ID_A,
      itemId: "q-001",
      citationPairIndex: 1,
      citationPairFingerprint: FINGERPRINT,
      adjudicatorId: ID_B,
      supportLevel: "partially_supported",
      reason: "部分支持",
      adjudicatedRecordIds: null,
      disputed: null,
      adjudicatedAt: "2027-01-02T10:00:00.000Z",
    };
    expect(supportAnnotationSubmitResponseSchema.safeParse(adjudicationProjection).success).toBe(
      true,
    );
    expect(
      supportAnnotationSubmitResponseSchema.safeParse({
        ...adjudicationProjection,
        contentDigest: "f".repeat(64),
      }).success,
    ).toBe(false);
  });
});

describe("import template / request / response", () => {
  it("locks the unified CSV header including recordType and note/reason", () => {
    expect(SUPPORT_ANNOTATION_CSV_COLUMNS).toEqual([
      "recordType",
      "batchId",
      "itemId",
      "citationPairIndex",
      "citationId",
      "claimText",
      "quotedText",
      "citationPairFingerprint",
      "supportLevel",
      "note",
      "reason",
    ]);
    expect(SUPPORT_ANNOTATION_CSV_HEADER).not.toContain("annotatorId");
    expect(SUPPORT_ANNOTATION_CSV_HEADER).not.toContain("adjudicatorId");
    expect(SUPPORT_ANNOTATION_CSV_HEADER).not.toContain("fingerprint,");
  });

  it("accepts import request without recordType and JSON array with recordType", () => {
    expect(
      supportAnnotationImportRequestSchema.safeParse({
        format: "csv",
        content: "recordType,batchId\n",
        sourceFileName: "support.csv",
      }).success,
    ).toBe(true);
    expect(
      supportAnnotationImportRequestSchema.safeParse({ format: "xml", content: "x" }).success,
    ).toBe(false);
    expect(
      supportAnnotationsImportJsonSchema.safeParse([
        { recordType: "annotation", ...base(), note: "n", reason: "" },
        { recordType: "adjudication", ...base(), reason: "r", note: "" },
      ]).success,
    ).toBe(true);
    expect(
      supportAnnotationsImportJsonSchema.safeParse([{ recordType: "annotation", ...base() }])
        .success,
    ).toBe(false);
    expect(
      supportAnnotationsImportJsonSchema.safeParse([
        { recordType: "annotation", ...base(), note: "n", reason: "x" },
      ]).success,
    ).toBe(false);
    expect(
      supportAnnotationsImportJsonSchema.safeParse([
        { recordType: "adjudication", ...base(), reason: "r", note: "x" },
      ]).success,
    ).toBe(false);
    expect(
      supportAnnotationsImportJsonSchema.safeParse([
        { recordType: "annotation", ...base(), annotatorId: ID_A },
      ]).success,
    ).toBe(false);
  });

  it("enforces import response count invariant", () => {
    expect(
      supportAnnotationImportResponseSchema.safeParse({
        addedCount: 2,
        idempotentCount: 1,
        processedCount: 3,
      }).success,
    ).toBe(true);
    expect(
      supportAnnotationImportResponseSchema.safeParse({
        addedCount: 2,
        idempotentCount: 1,
        processedCount: 4,
      }).success,
    ).toBe(false);
  });
});
