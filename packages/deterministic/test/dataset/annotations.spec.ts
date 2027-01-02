import { describe, expect, it } from "vitest";

import {
  ADJUDICATION_CSV_HEADER,
  ANNOTATION_CSV_HEADER,
  type AdjudicationRecord,
  type AnnotationLabels,
  type AnnotationRecord,
} from "@handout/contracts";

import {
  checkDatasetAdjudicationSubmission,
  checkDatasetAnnotationSubmission,
  checkDatasetItemReadiness,
  distinctItemAnnotatorIds,
  parseAdjudicationImport,
  parseAnnotationImport,
  selectLatestAdjudication,
  type DatasetAnnotationAdjudicationRecord,
} from "../../src/dataset/annotations";

const HV = "11111111-1111-4111-8111-111111111111";
const GOLD = {
  handoutVersionId: HV,
  contentHash: "a".repeat(64),
  page: 1,
  charStart: 0,
  charEnd: 6,
  quote: "进程是资源",
};
const LABELS: AnnotationLabels = {
  referenceAnswer: "资源分配基本单位",
  goldEvidence: [GOLD],
  questionType: "concept_definition",
};

function annotation(
  itemId: string,
  annotatorId: string,
  overrides: Partial<AnnotationRecord> = {},
): AnnotationRecord {
  return {
    recordId: "11111111-1111-4111-8111-111111111111",
    recordType: "annotation",
    itemId,
    annotatorId,
    labels: LABELS,
    note: null,
    submittedAt: "2027-01-02T00:00:00Z",
    ...overrides,
  };
}

function adjudication(
  itemId: string,
  adjudicatorId: string,
  adjudicatedAt: string,
  recordId = "22222222-2222-4222-8222-222222222222",
): AdjudicationRecord {
  return {
    recordId,
    recordType: "adjudication",
    itemId,
    adjudicatorId,
    finalLabels: LABELS,
    disputedFields: [],
    disputeNote: "一致",
    adjudicatedAt,
  };
}

describe("dataset-level annotation / adjudication hard rules (AC-08 / AC-10)", () => {
  it("counts distinct annotators per item (duplicate submissions by the same user do not add a person)", () => {
    const records: DatasetAnnotationAdjudicationRecord[] = [
      annotation("q1", "u1"),
      annotation("q1", "u1", { recordId: "33333333-3333-4333-8333-333333333333" }),
      annotation("q1", "u2"),
      annotation("q2", "u3"),
      adjudication("q1", "u3", "2027-01-02T00:00:00Z"),
    ];
    expect(distinctItemAnnotatorIds("q1", records)).toEqual(["u1", "u2"]);
    expect(distinctItemAnnotatorIds("q2", records)).toEqual(["u3"]);
    expect(distinctItemAnnotatorIds("missing", records)).toEqual([]);
  });

  it("rejects adjudicator equal to any annotator, and annotator equal to any adjudicator", () => {
    const records = [annotation("q1", "u1"), annotation("q1", "u2")];
    expect(
      checkDatasetAdjudicationSubmission({ itemId: "q1", adjudicatorId: "u1", records }),
    ).toEqual({
      ok: false,
      reasonCode: "ADJUDICATOR_IS_ANNOTATOR",
      fieldPaths: ["adjudicatorId"],
    });
    expect(
      checkDatasetAdjudicationSubmission({ itemId: "q1", adjudicatorId: "u3", records }),
    ).toEqual({ ok: true });

    const withAdjudication = [...records, adjudication("q1", "u3", "2027-01-02T00:00:00Z")];
    expect(
      checkDatasetAnnotationSubmission({
        itemId: "q1",
        annotatorId: "u3",
        records: withAdjudication,
      }),
    ).toEqual({
      ok: false,
      reasonCode: "ANNOTATOR_IS_ADJUDICATOR",
      fieldPaths: ["annotatorId"],
    });
    expect(
      checkDatasetAnnotationSubmission({
        itemId: "q1",
        annotatorId: "u4",
        records: withAdjudication,
      }),
    ).toEqual({ ok: true });
  });

  it("selects the latest adjudication by adjudicatedAt desc then recordId desc", () => {
    const records: DatasetAnnotationAdjudicationRecord[] = [
      adjudication("q1", "a1", "2027-01-01T00:00:00Z", "11111111-1111-4111-8111-111111111111"),
      adjudication("q1", "a2", "2027-01-03T00:00:00Z", "22222222-2222-4222-8222-222222222222"),
      adjudication("q1", "a3", "2027-01-02T00:00:00Z", "33333333-3333-4333-8333-333333333333"),
      adjudication("q2", "a9", "2027-01-09T00:00:00Z", "44444444-4444-4444-8444-444444444444"),
    ];
    expect(selectLatestAdjudication("q1", records)?.adjudicatorId).toBe("a2");
    const tie: DatasetAnnotationAdjudicationRecord[] = [
      adjudication("q1", "a-low", "2027-01-03T00:00:00Z", "11111111-1111-4111-8111-111111111111"),
      adjudication("q1", "a-high", "2027-01-03T00:00:00Z", "ffffffff-ffff-4fff-8fff-ffffffffffff"),
    ];
    expect(selectLatestAdjudication("q1", tie)?.adjudicatorId).toBe("a-high");
    expect(selectLatestAdjudication("q-missing", records)).toBeNull();

    // 小数秒精度：.500Z 晚于无小数秒的整秒（按时间点而非字典序比较）。
    const fractional: DatasetAnnotationAdjudicationRecord[] = [
      adjudication("q1", "whole", "2027-01-02T00:00:00Z", "11111111-1111-4111-8111-111111111111"),
      adjudication(
        "q1",
        "fraction",
        "2027-01-02T00:00:00.500Z",
        "22222222-2222-4222-8222-222222222222",
      ),
    ];
    expect(selectLatestAdjudication("q1", fractional)?.adjudicatorId).toBe("fraction");

    // 同一毫秒内不同小数位数（P2-1 回归）：按时间点而非字符串排序，`.1000001Z` 晚于 `.1Z`。
    const mixedPrecision: DatasetAnnotationAdjudicationRecord[] = [
      adjudication("q1", "short", "2027-01-02T00:00:00.1Z", "11111111-1111-4111-8111-111111111111"),
      adjudication(
        "q1",
        "long",
        "2027-01-02T00:00:00.1000001Z",
        "22222222-2222-4222-8222-222222222222",
      ),
    ];
    expect(selectLatestAdjudication("q1", mixedPrecision)?.adjudicatorId).toBe("long");
    expect(selectLatestAdjudication("q1", [...mixedPrecision].toReversed())?.adjudicatorId).toBe(
      "long",
    );

    // 同一时间点的不同写法（去尾零/补零）视为相等，由 recordId desc 打破平局。
    const sameInstant: DatasetAnnotationAdjudicationRecord[] = [
      adjudication(
        "q1",
        "trimmed",
        "2027-01-02T00:00:00.1Z",
        "11111111-1111-4111-8111-111111111111",
      ),
      adjudication(
        "q1",
        "padded",
        "2027-01-02T00:00:00.100Z",
        "ffffffff-ffff-4fff-8fff-ffffffffffff",
      ),
    ];
    expect(selectLatestAdjudication("q1", sameInstant)?.adjudicatorId).toBe("padded");
    expect(selectLatestAdjudication("q1", [...sameInstant].toReversed())?.adjudicatorId).toBe(
      "padded",
    );

    // 带时区偏移的时间戳按真实时间点比较：`08:00:00.1005+08:00` = `00:00:00.1005Z` > `00:00:00.1Z`。
    const offsetZones: DatasetAnnotationAdjudicationRecord[] = [
      adjudication("q1", "utc", "2027-01-02T00:00:00.1Z", "11111111-1111-4111-8111-111111111111"),
      adjudication(
        "q1",
        "offset",
        "2027-01-02T08:00:00.1005+08:00",
        "22222222-2222-4222-8222-222222222222",
      ),
    ];
    expect(selectLatestAdjudication("q1", offsetZones)?.adjudicatorId).toBe("offset");
  });

  it("checks per-item readiness: needs >= 2 distinct annotators plus a compliant adjudication", () => {
    const ready = checkDatasetItemReadiness("q1", [
      annotation("q1", "u1"),
      annotation("q1", "u2"),
      adjudication("q1", "u3", "2027-01-02T00:00:00Z"),
    ]);
    expect(ready.ok).toBe(true);
    expect(ready.annotatorIds).toEqual(["u1", "u2"]);
    expect(ready.adjudication?.adjudicatorId).toBe("u3");
    expect(ready.issues).toEqual([]);

    const singleAnnotator = checkDatasetItemReadiness("q1", [
      annotation("q1", "u1"),
      adjudication("q1", "u3", "2027-01-02T00:00:00Z"),
    ]);
    expect(singleAnnotator.ok).toBe(false);
    expect(singleAnnotator.issues.map((issue) => issue.reasonCode)).toEqual([
      "INSUFFICIENT_ANNOTATORS",
    ]);

    const noAdjudication = checkDatasetItemReadiness("q1", [
      annotation("q1", "u1"),
      annotation("q1", "u2"),
    ]);
    expect(noAdjudication.ok).toBe(false);
    expect(noAdjudication.issues.map((issue) => issue.reasonCode)).toEqual(["NO_ADJUDICATION"]);

    const selfAdjudication = checkDatasetItemReadiness("q1", [
      annotation("q1", "u1"),
      annotation("q1", "u2"),
      adjudication("q1", "u2", "2027-01-02T00:00:00Z"),
    ]);
    expect(selfAdjudication.ok).toBe(false);
    expect(selfAdjudication.issues.map((issue) => issue.reasonCode)).toEqual([
      "ADJUDICATOR_IS_ANNOTATOR",
    ]);

    // 历史（非最新）裁决出现自标自裁同样阻止发布。
    const historicalSelfAdjudication = checkDatasetItemReadiness("q1", [
      annotation("q1", "u1"),
      annotation("q1", "u2"),
      adjudication("q1", "u1", "2027-01-01T00:00:00Z", "11111111-1111-4111-8111-111111111111"),
      adjudication("q1", "u3", "2027-01-03T00:00:00Z", "22222222-2222-4222-8222-222222222222"),
    ]);
    expect(historicalSelfAdjudication.ok).toBe(false);
    expect(historicalSelfAdjudication.issues.map((issue) => issue.reasonCode)).toEqual([
      "ADJUDICATOR_IS_ANNOTATOR",
    ]);
  });
});

describe("annotation / adjudication CSV / JSON import parsing (AC-09)", () => {
  const goldJson = JSON.stringify([GOLD]);
  const quotedGold = `"${goldJson.replaceAll('"', '""')}"`;

  it("parses valid annotation CSV rows and omits empty note", () => {
    const csv = `${ANNOTATION_CSV_HEADER}\nq1,资源分配基本单位,${quotedGold},concept_definition,\nq1,资源分配基本单位,${quotedGold},concept_definition,有异议`;
    const result = parseAnnotationImport(csv, "csv");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.submissions).toHaveLength(2);
    expect(result.submissions[0]).toEqual({
      itemId: "q1",
      labels: {
        referenceAnswer: "资源分配基本单位",
        goldEvidence: [GOLD],
        questionType: "concept_definition",
      },
    });
    expect(result.submissions[0]?.note).toBeUndefined();
    expect(result.submissions[1]?.note).toBe("有异议");
  });

  it("rejects annotation CSV with invalid rows atomically with row numbers and paths", () => {
    const csv = `${ANNOTATION_CSV_HEADER}\nq1,资源分配基本单位,${quotedGold},unknown_type,\nq2,答案,"not-json",factual_query,`;
    const result = parseAnnotationImport(csv, "csv");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      { row: 2, itemId: "q1", path: "labels.questionType", reasonCode: "INVALID_FIELD" },
      { row: 3, itemId: "q2", path: "goldEvidence", reasonCode: "INVALID_JSON" },
    ]);
  });

  it("rejects annotation JSON self-reported identity and unknown fields", () => {
    const result = parseAnnotationImport(
      JSON.stringify([
        { itemId: "q1", labels: LABELS, annotatorId: "u1" },
        { itemId: "q1", labels: LABELS, note: "ok", extra: true },
      ]),
      "json",
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      { row: 1, itemId: "q1", path: "annotatorId", reasonCode: "SELF_REPORTED_IDENTITY" },
      { row: 2, itemId: "q1", path: "extra", reasonCode: "UNKNOWN_FIELD" },
    ]);
  });

  it("parses valid adjudication CSV / JSON and rejects invalid rows", () => {
    const csv = `${ADJUDICATION_CSV_HEADER}\nq1,资源分配基本单位,${quotedGold},concept_definition,"[]",一致`;
    const csvResult = parseAdjudicationImport(csv, "csv");
    expect(csvResult.ok).toBe(true);
    if (!csvResult.ok) return;
    expect(csvResult.submissions).toEqual([
      {
        itemId: "q1",
        finalLabels: {
          referenceAnswer: "资源分配基本单位",
          goldEvidence: [GOLD],
          questionType: "concept_definition",
        },
        disputedFields: [],
        disputeNote: "一致",
      },
    ]);

    const jsonResult = parseAdjudicationImport(
      JSON.stringify([
        { itemId: "q1", finalLabels: LABELS, disputedFields: ["badField"], disputeNote: "x" },
        {
          itemId: "q1",
          finalLabels: LABELS,
          disputedFields: [],
          disputeNote: "x",
          adjudicatorId: "u1",
        },
      ]),
      "json",
    );
    expect(jsonResult.ok).toBe(false);
    if (jsonResult.ok) return;
    expect(
      jsonResult.issues.map(
        (issue) => `${String(issue.row)}:${issue.path ?? ""}:${issue.reasonCode}`,
      ),
    ).toEqual(["1:disputedFields[0]:INVALID_FIELD", "2:adjudicatorId:SELF_REPORTED_IDENTITY"]);
  });

  it("rejects identity CSV columns, header mismatches and size limits", () => {
    const identity = parseAnnotationImport(`itemId,annotatorId\nq1,u1`, "csv");
    expect(identity).toEqual({
      ok: false,
      issues: [{ row: 1, path: "csv.header.annotatorId", reasonCode: "SELF_REPORTED_IDENTITY" }],
    });
    const mismatch = parseAnnotationImport(`itemId,question\nq1,x`, "csv");
    expect(mismatch).toEqual({
      ok: false,
      issues: [{ row: 1, path: "csv.header", reasonCode: "CSV_HEADER_MISMATCH" }],
    });
    const tooLarge = parseAnnotationImport(
      `${ANNOTATION_CSV_HEADER}\nq1,${"x".repeat(100)},"[]",factual_query,`,
      "csv",
      { maxBytes: 10 },
    );
    expect(tooLarge).toEqual({
      ok: false,
      issues: [{ path: "file", reasonCode: "IMPORT_FILE_TOO_LARGE" }],
    });
    const tooMany = parseAdjudicationImport(
      JSON.stringify([
        { itemId: "q1", finalLabels: LABELS, disputedFields: [], disputeNote: "x" },
        { itemId: "q2", finalLabels: LABELS, disputedFields: [], disputeNote: "x" },
      ]),
      "json",
      { maxItems: 1 },
    );
    expect(tooMany).toEqual({
      ok: false,
      issues: [{ path: "file", reasonCode: "IMPORT_TOO_MANY_ITEMS" }],
    });
  });
});
