import { describe, expect, it } from "vitest";

import {
  CITATION_PAIR_FINGERPRINT_PATTERN,
  SUPPORT_ANNOTATION_CSV_HEADER,
  SUPPORT_LEVELS,
  supportAnnotationRecordSchema,
  supportAdjudicationRecordSchema,
} from "@handout/contracts";

import {
  checkSupportAdjudicationRules,
  computeSupportAdjudicationContentDigest,
  computeSupportAnnotationContentDigest,
  distinctAnnotatorIds,
  isSameSupportAnnotationScope,
  isValidCitationPairFingerprint,
  parseSupportAnnotationsImport,
  type SupportAnnotationForRule,
  type SupportAnnotationScope,
} from "../../src/dataset/support-annotations";

const FINGERPRINT_A = "a".repeat(64);
const FINGERPRINT_B = "b".repeat(64);
const BATCH = "11111111-1111-4111-8111-111111111111";

const SCOPE: SupportAnnotationScope = {
  batchId: BATCH,
  itemId: "q1",
  citationPairIndex: 0,
  citationPairFingerprint: FINGERPRINT_A,
};

function annotation(
  annotatorId: string,
  scope: Partial<SupportAnnotationScope> = {},
): SupportAnnotationForRule {
  return { ...SCOPE, ...scope, annotatorId };
}

describe("support annotation content_digest golden vectors", () => {
  it("pins the annotation digest preimage (supportLevel + note ?? null)", () => {
    expect(
      computeSupportAnnotationContentDigest({
        supportLevel: "fully_supported",
        note: "片段直接支撑结论",
      }),
    ).toBe("01926842632ace173e88748df2fbe8a970ead05ffe0e0e432ffc87b7d39460fd");
    expect(computeSupportAnnotationContentDigest({ supportLevel: "not_supported" })).toBe(
      "708cab28c1fafe6c2643719d35e08256db34e975b382c1daa9b87d45811c279a",
    );
    // note 省略与显式 null 等价。
    expect(
      computeSupportAnnotationContentDigest({ supportLevel: "not_supported", note: null }),
    ).toBe("708cab28c1fafe6c2643719d35e08256db34e975b382c1daa9b87d45811c279a");
    // 不同内容 → 不同摘要。
    expect(
      computeSupportAnnotationContentDigest({ supportLevel: "not_supported", note: "不同" }),
    ).not.toBe("708cab28c1fafe6c2643719d35e08256db34e975b382c1daa9b87d45811c279a");
  });

  it("pins the adjudication digest preimage and sorts adjudicatedRecordIds", () => {
    const expected = "2beaf1b297861b89100ffd03a2057f3a04d601398ef33287a9e283b9f461f0d6";
    expect(
      computeSupportAdjudicationContentDigest({
        supportLevel: "partially_supported",
        reason: "仅部分支撑",
        disputed: true,
        adjudicatedRecordIds: ["b", "a"],
      }),
    ).toBe(expected);
    expect(
      computeSupportAdjudicationContentDigest({
        supportLevel: "partially_supported",
        reason: "仅部分支撑",
        disputed: true,
        adjudicatedRecordIds: ["a", "b"],
      }),
    ).toBe(expected);
    expect(
      computeSupportAdjudicationContentDigest({ supportLevel: "not_supported", reason: "不支撑" }),
    ).toBe("787a91740d40f16b8b5aa174afeb0d4d411982b2b419ac9880d60fe18d6d0b53");
  });

  it("aligns support levels and record read schemas with contracts", () => {
    expect(SUPPORT_LEVELS).toEqual(["fully_supported", "partially_supported", "not_supported"]);
    const annotationRecord = {
      id: "22222222-2222-4222-8222-222222222222",
      workspaceId: "33333333-3333-4333-8333-333333333333",
      batchId: BATCH,
      itemId: "q1",
      citationPairIndex: 0,
      citationPairFingerprint: FINGERPRINT_A,
      supportLevel: "fully_supported",
      contentDigest: computeSupportAnnotationContentDigest({
        supportLevel: "fully_supported",
        note: null,
      }),
      createdAt: "2027-01-02T00:00:00Z",
      annotatorId: "44444444-4444-4444-8444-444444444444",
      note: null,
      submittedAt: "2027-01-02T00:00:00Z",
    };
    expect(() => supportAnnotationRecordSchema.parse(annotationRecord)).not.toThrow();
    const adjudicationRecord = {
      id: "22222222-2222-4222-8222-222222222222",
      workspaceId: "33333333-3333-4333-8333-333333333333",
      batchId: BATCH,
      itemId: "q1",
      citationPairIndex: 0,
      citationPairFingerprint: FINGERPRINT_A,
      supportLevel: "not_supported",
      contentDigest: computeSupportAdjudicationContentDigest({
        supportLevel: "not_supported",
        reason: "不支撑",
      }),
      createdAt: "2027-01-02T00:00:00Z",
      adjudicatorId: "55555555-5555-4555-8555-555555555555",
      reason: "不支撑",
      adjudicatedRecordIds: null,
      disputed: null,
      adjudicatedAt: "2027-01-02T00:00:00Z",
    };
    expect(() => supportAdjudicationRecordSchema.parse(adjudicationRecord)).not.toThrow();
  });
});

describe("citationPairFingerprint format (stored as-is, 64 lowercase hex, no prefix)", () => {
  it("accepts only ^[0-9a-f]{64}$", () => {
    expect(CITATION_PAIR_FINGERPRINT_PATTERN.source).toBe("^[0-9a-f]{64}$");
    expect(isValidCitationPairFingerprint(FINGERPRINT_A)).toBe(true);
    expect(isValidCitationPairFingerprint("cpf_" + "a".repeat(32))).toBe(false);
    expect(isValidCitationPairFingerprint("A".repeat(64))).toBe(false);
    expect(isValidCitationPairFingerprint("a".repeat(63))).toBe(false);
    expect(isValidCitationPairFingerprint(null)).toBe(false);
  });
});

describe("support adjudication hard rules (fingerprint-scoped)", () => {
  it("requires >= 2 distinct annotators within the same (batch, item, index, fingerprint) scope", () => {
    expect(
      checkSupportAdjudicationRules({
        scope: SCOPE,
        adjudicatorId: "adj-1",
        existingAnnotations: [annotation("u1"), annotation("u1", { citationPairIndex: 0 })],
      }).ok,
    ).toBe(false);

    const insufficient = checkSupportAdjudicationRules({
      scope: SCOPE,
      adjudicatorId: "adj-1",
      existingAnnotations: [
        annotation("u1"),
        annotation("u2", { citationPairFingerprint: FINGERPRINT_B }),
        annotation("u3", { citationPairIndex: 1 }),
        annotation("u4", { itemId: "q2" }),
      ],
    });
    expect(insufficient).toEqual({
      ok: false,
      reasonCode: "INSUFFICIENT_ANNOTATORS",
      annotatorIds: ["u1"],
    });

    const ok = checkSupportAdjudicationRules({
      scope: SCOPE,
      adjudicatorId: "adj-1",
      existingAnnotations: [annotation("u1"), annotation("u2")],
    });
    expect(ok).toEqual({ ok: true, annotatorIds: ["u1", "u2"] });
  });

  it("rejects adjudicator equal to any annotator in the same fingerprint scope", () => {
    const result = checkSupportAdjudicationRules({
      scope: SCOPE,
      adjudicatorId: "u2",
      existingAnnotations: [annotation("u1"), annotation("u2")],
    });
    expect(result).toEqual({
      ok: false,
      reasonCode: "ADJUDICATOR_IS_ANNOTATOR",
      annotatorIds: ["u1", "u2"],
    });
    // 同名身份但在不同指纹作用域下不构成「裁决人 = 标注人」冲突（本作用域仅 1 名标注人 → 人数不足）。
    const otherScope = checkSupportAdjudicationRules({
      scope: SCOPE,
      adjudicatorId: "u2",
      existingAnnotations: [
        annotation("u1"),
        annotation("u2", { citationPairFingerprint: FINGERPRINT_B }),
      ],
    });
    expect(otherScope).toEqual({
      ok: false,
      reasonCode: "INSUFFICIENT_ANNOTATORS",
      annotatorIds: ["u1"],
    });
  });

  it("helpers: scope equality and distinct annotator ids are order-independent", () => {
    expect(isSameSupportAnnotationScope(SCOPE, { ...SCOPE })).toBe(true);
    expect(
      isSameSupportAnnotationScope(SCOPE, { ...SCOPE, citationPairFingerprint: FINGERPRINT_B }),
    ).toBe(false);
    expect(
      distinctAnnotatorIds(SCOPE, [annotation("u2"), annotation("u1"), annotation("u2")]),
    ).toEqual(["u1", "u2"]);
  });
});

describe("support annotations import parsing (AC-42)", () => {
  const header = SUPPORT_ANNOTATION_CSV_HEADER;
  const baseRow = [
    "annotation",
    BATCH,
    "q1",
    "0",
    "chk_1",
    "结论文本",
    "引文文本",
    FINGERPRINT_A,
    "fully_supported",
    "标注说明",
    "",
  ];
  const adjudicationRow = [
    "adjudication",
    BATCH,
    "q1",
    "0",
    "chk_1",
    "结论文本",
    "引文文本",
    FINGERPRINT_A,
    "not_supported",
    "",
    "裁决理由",
  ];

  it("exposes the unified CSV header (recordType + note / reason, no identity columns)", () => {
    expect(header).toBe(
      "recordType,batchId,itemId,citationPairIndex,citationId,claimText,quotedText,citationPairFingerprint,supportLevel,note,reason",
    );
  });

  it("parses valid annotation / adjudication CSV rows", () => {
    const csv = `${header}\n${baseRow.join(",")}\n${adjudicationRow.join(",")}`;
    const result = parseSupportAnnotationsImport(csv, "csv");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toEqual([
      {
        recordType: "annotation",
        batchId: BATCH,
        itemId: "q1",
        citationPairIndex: 0,
        citationId: "chk_1",
        claimText: "结论文本",
        quotedText: "引文文本",
        citationPairFingerprint: FINGERPRINT_A,
        supportLevel: "fully_supported",
        note: "标注说明",
      },
      {
        recordType: "adjudication",
        batchId: BATCH,
        itemId: "q1",
        citationPairIndex: 0,
        citationId: "chk_1",
        claimText: "结论文本",
        quotedText: "引文文本",
        citationPairFingerprint: FINGERPRINT_A,
        supportLevel: "not_supported",
        reason: "裁决理由",
      },
    ]);
  });

  it("rejects rows where note / reason is placed on the wrong recordType and invalid fields", () => {
    const wrongReason = [...baseRow];
    wrongReason[10] = "不该填";
    const badFingerprint = [...baseRow];
    badFingerprint[7] = "cpf_" + "a".repeat(32);
    const csv = `${header}\n${wrongReason.join(",")}\n${badFingerprint.join(",")}`;
    const result = parseSupportAnnotationsImport(csv, "csv");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      { row: 2, itemId: "q1", path: "reason", reasonCode: "FIELD_MUST_BE_EMPTY" },
      { row: 3, itemId: "q1", path: "citationPairFingerprint", reasonCode: "INVALID_FIELD" },
    ]);

    const wrongNote = [...adjudicationRow];
    wrongNote[9] = "不该填";
    const wrongNoteResult = parseSupportAnnotationsImport(
      `${header}\n${wrongNote.join(",")}`,
      "csv",
    );
    expect(wrongNoteResult).toEqual({
      ok: false,
      issues: [{ row: 2, itemId: "q1", path: "note", reasonCode: "FIELD_MUST_BE_EMPTY" }],
    });
  });

  it("rejects self-reported identity columns / JSON fields and header mismatch", () => {
    const identityHeader = parseSupportAnnotationsImport(
      `recordType,batchId,itemId,citationPairIndex,citationId,claimText,quotedText,citationPairFingerprint,supportLevel,note,reason,annotatorId\n`,
      "csv",
    );
    expect(identityHeader).toEqual({
      ok: false,
      issues: [{ row: 1, path: "csv.header.annotatorId", reasonCode: "SELF_REPORTED_IDENTITY" }],
    });
    const jsonSelf = parseSupportAnnotationsImport(
      JSON.stringify([
        {
          recordType: "annotation",
          batchId: BATCH,
          itemId: "q1",
          citationPairIndex: 0,
          citationId: "chk_1",
          claimText: "结论",
          quotedText: "引文",
          citationPairFingerprint: FINGERPRINT_A,
          supportLevel: "fully_supported",
          annotatorId: "44444444-4444-4444-8444-444444444444",
        },
      ]),
      "json",
    );
    expect(jsonSelf.ok).toBe(false);
    if (jsonSelf.ok) return;
    expect(jsonSelf.issues[0]).toMatchObject({
      row: 1,
      path: "annotatorId",
      reasonCode: "SELF_REPORTED_IDENTITY",
    });
    const badTypeSelf = parseSupportAnnotationsImport(
      JSON.stringify([{ recordType: "bad", annotatorId: "44444444-4444-4444-8444-444444444444" }]),
      "json",
    );
    expect(badTypeSelf.ok).toBe(false);
    if (badTypeSelf.ok) return;
    expect(badTypeSelf.issues).toEqual([
      { row: 1, path: "annotatorId", reasonCode: "SELF_REPORTED_IDENTITY" },
      { row: 1, path: "recordType", reasonCode: "INVALID_FIELD" },
    ]);
    const mismatch = parseSupportAnnotationsImport(`recordType,batchId\nx,y`, "csv");
    expect(mismatch).toEqual({
      ok: false,
      issues: [{ row: 1, path: "csv.header", reasonCode: "CSV_HEADER_MISMATCH" }],
    });
  });

  it("enforces size / row limits and rejects invalid JSON", () => {
    const tooBig = parseSupportAnnotationsImport(`${header}\n`, "csv", { maxBytes: 1 });
    expect(tooBig).toEqual({
      ok: false,
      issues: [{ path: "file", reasonCode: "IMPORT_FILE_TOO_LARGE" }],
    });
    const tooMany = parseSupportAnnotationsImport(
      `${header}\n${baseRow.join(",")}\n${adjudicationRow.join(",")}`,
      "csv",
      { maxItems: 1 },
    );
    expect(tooMany).toEqual({
      ok: false,
      issues: [{ path: "file", reasonCode: "IMPORT_TOO_MANY_ITEMS" }],
    });
    expect(parseSupportAnnotationsImport("{bad", "json")).toEqual({
      ok: false,
      issues: [{ path: "json", reasonCode: "INVALID_JSON" }],
    });
    expect(parseSupportAnnotationsImport("{}", "json")).toEqual({
      ok: false,
      issues: [{ path: "json", reasonCode: "JSON_NOT_ARRAY" }],
    });
    expect(parseSupportAnnotationsImport("[]", "json")).toEqual({
      ok: false,
      issues: [{ path: "file", reasonCode: "EMPTY_IMPORT" }],
    });
  });
});
