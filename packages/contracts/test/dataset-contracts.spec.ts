import { describe, expect, it } from "vitest";

import {
  ADJUDICATION_CSV_HEADER,
  ANNOTATION_CSV_HEADER,
  DATASET_CSV_HEADER,
  QUESTION_TYPES,
  adjudicationRecordSchema,
  adjudicationSubmissionSchema,
  annotationAdjudicationRecordRowSchema,
  annotationAdjudicationRecordSchema,
  annotationImportJsonSchema,
  annotationRecordSchema,
  annotationSubmissionSchema,
  datasetContentHashPreimageSchema,
  datasetCourseCountSchema,
  datasetImportJsonSchema,
  datasetImportResponseSchema,
  datasetIssueSchema,
  datasetItemDetailSchema,
  datasetItemUpsertRequestSchema,
  datasetManifestSchema,
  datasetPublishResponseSchema,
  datasetVersionDetailSchema,
  datasetVersionListQuerySchema,
  datasetVersionSummarySchema,
  errorIssueSchema,
  evalItemInputSchema,
  evalItemSchema,
  goldEvidenceValidateResponseSchema,
  goldEvidenceSchema,
  itemIdSchema,
  questionTypeCountsSchema,
  sourceFileNameSchema,
} from "../src/index";

const HANDOUT_ID = "11111111-1111-4111-8111-111111111111";
const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_C = "c".repeat(64);

function evidence(overrides: Record<string, unknown> = {}) {
  return {
    handoutVersionId: HANDOUT_ID,
    contentHash: HASH_A,
    page: 1,
    charStart: 0,
    charEnd: 5,
    quote: "hello",
    ...overrides,
  };
}

function itemInput(overrides: Record<string, unknown> = {}) {
  return {
    itemId: "q-001",
    handoutVersionId: HANDOUT_ID,
    question: "  什么是栈？  ",
    questionType: "concept_definition",
    referenceAnswer: " 后进先出 ",
    goldEvidence: [evidence()],
    ...overrides,
  };
}

function item(overrides: Record<string, unknown> = {}) {
  return { ...itemInput(), itemOrder: 1, ...overrides };
}

describe("itemId / questionType / goldEvidence", () => {
  it("accepts printable ASCII itemId (1..64) and rejects others", () => {
    expect(itemIdSchema.safeParse("Q_01-a.b").success).toBe(true);
    expect(itemIdSchema.safeParse("a".repeat(64)).success).toBe(true);
    for (const bad of ["", "a b", "a".repeat(65), "中文", "a\x7fb", "a\tb"]) {
      expect(itemIdSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("enumerates the six question types", () => {
    expect(QUESTION_TYPES).toEqual([
      "factual_query",
      "concept_definition",
      "process_explanation",
      "comparative_analysis",
      "cross_chapter_synthesis",
      "not_covered_by_handout",
    ]);
  });

  it("requires pageUnavailableReason when page is null and forbids it otherwise", () => {
    expect(goldEvidenceSchema.safeParse(evidence({ page: null })).success).toBe(false);
    expect(
      goldEvidenceSchema.safeParse(
        evidence({ page: null, pageUnavailableReason: "PAGE_INFO_UNAVAILABLE" }),
      ).success,
    ).toBe(true);
    expect(
      goldEvidenceSchema.safeParse(
        evidence({ page: 1, pageUnavailableReason: "PAGE_INFO_UNAVAILABLE" }),
      ).success,
    ).toBe(false);
    expect(goldEvidenceSchema.safeParse(evidence({ charEnd: 0 })).success).toBe(false);
    expect(
      goldEvidenceSchema.safeParse(evidence({ chunkId: "chk_deadbeefdeadbeef" })).success,
    ).toBe(false);
  });
});

describe("evalItem input vs persisted schema", () => {
  it("trims question/referenceAnswer and allows omitted itemOrder on input", () => {
    const parsed = evalItemInputSchema.parse(itemInput());
    expect(parsed.question).toBe("什么是栈？");
    expect(parsed.referenceAnswer).toBe("后进先出");
    expect("itemOrder" in parsed).toBe(false);
    expect(evalItemInputSchema.safeParse(itemInput({ itemOrder: 2 })).success).toBe(true);
    for (const badOrder of [0, -1, 1.5]) {
      expect(evalItemInputSchema.safeParse(itemInput({ itemOrder: badOrder })).success).toBe(false);
    }
  });

  it("requires itemOrder in persisted schema and rejects missing / zero", () => {
    expect(evalItemSchema.parse(item()).itemOrder).toBe(1);
    expect(evalItemSchema.safeParse(itemInput()).success).toBe(false);
    expect(evalItemSchema.safeParse(item({ itemOrder: 0 })).success).toBe(false);
  });

  it("enforces question length, gold evidence rules and unknown-field rejection", () => {
    expect(evalItemInputSchema.safeParse(itemInput({ question: "   " })).success).toBe(false);
    expect(evalItemInputSchema.safeParse(itemInput({ question: "x".repeat(2001) })).success).toBe(
      false,
    );
    expect(
      evalItemInputSchema.parse(itemInput({ question: "x".repeat(2000) })).question.length,
    ).toBe(2000);
    expect(evalItemInputSchema.safeParse(itemInput({ questionType: "unknown" })).success).toBe(
      false,
    );
    expect(evalItemInputSchema.safeParse(itemInput({ referenceAnswer: " " })).success).toBe(false);
    expect(evalItemInputSchema.safeParse(itemInput({ goldEvidence: [] })).success).toBe(false);
    expect(
      evalItemInputSchema.safeParse(
        itemInput({ questionType: "not_covered_by_handout", goldEvidence: [] }),
      ).success,
    ).toBe(true);
    expect(
      evalItemInputSchema.safeParse(
        itemInput({
          goldEvidence: [evidence({ handoutVersionId: "22222222-2222-4222-8222-222222222222" })],
        }),
      ).success,
    ).toBe(false);
    expect(
      evalItemInputSchema.safeParse(itemInput({ goldEvidence: [evidence(), evidence()] })).success,
    ).toBe(false);
    expect(
      evalItemInputSchema.safeParse(itemInput({ chunkId: "chk_deadbeefdeadbeef" })).success,
    ).toBe(false);
    expect(evalItemInputSchema.safeParse(itemInput({ itemId: "bad id" })).success).toBe(false);
  });

  it("keeps item upsert API schema aligned with input schema", () => {
    expect(datasetItemUpsertRequestSchema.safeParse(itemInput()).success).toBe(true);
    expect(datasetItemUpsertRequestSchema.safeParse(itemInput({ itemOrder: 3 })).success).toBe(
      true,
    );
  });
});

describe("annotation_adjudication_record (single table + API shapes)", () => {
  const labels = {
    referenceAnswer: "最终答案",
    goldEvidence: [evidence()],
    questionType: "factual_query",
  };

  it("rejects non-not_covered labels without gold evidence and accepts row note=null", () => {
    expect(
      annotationSubmissionSchema.safeParse({
        itemId: "q-001",
        labels: { referenceAnswer: "a", goldEvidence: [], questionType: "factual_query" },
      }).success,
    ).toBe(false);
    expect(
      annotationSubmissionSchema.safeParse({
        itemId: "q-001",
        labels: { referenceAnswer: "a", goldEvidence: [], questionType: "not_covered_by_handout" },
      }).success,
    ).toBe(true);
  });

  it("validates annotation submission and rejects self-reported identity", () => {
    const submission = { itemId: "q-001", labels, note: "note" };
    expect(annotationSubmissionSchema.safeParse(submission).success).toBe(true);
    expect(annotationSubmissionSchema.safeParse({ itemId: "q-001", labels }).success).toBe(true);
    expect(
      annotationSubmissionSchema.safeParse({ ...submission, annotatorId: HANDOUT_ID }).success,
    ).toBe(false);
  });

  it("validates adjudication submission with disputedFields subset and uniqueness", () => {
    const submission = {
      itemId: "q-001",
      finalLabels: labels,
      disputedFields: ["referenceAnswer", "questionType"],
      disputeNote: "以更严谨答案为准",
    };
    expect(adjudicationSubmissionSchema.safeParse(submission).success).toBe(true);
    expect(
      adjudicationSubmissionSchema.safeParse({
        ...submission,
        disputedFields: ["referenceAnswer", "referenceAnswer"],
      }).success,
    ).toBe(false);
    expect(
      adjudicationSubmissionSchema.safeParse({ ...submission, disputedFields: ["other"] }).success,
    ).toBe(false);
    expect(
      adjudicationSubmissionSchema.safeParse({ ...submission, disputeNote: " " }).success,
    ).toBe(false);
    expect(
      adjudicationSubmissionSchema.safeParse({ ...submission, adjudicatorId: HANDOUT_ID }).success,
    ).toBe(false);
  });

  it("validates API records and JSON templates", () => {
    expect(
      annotationRecordSchema.safeParse({
        recordId: HANDOUT_ID,
        recordType: "annotation",
        itemId: "q-001",
        annotatorId: HANDOUT_ID,
        labels,
        note: null,
        submittedAt: "2027-01-02T10:00:00.000Z",
      }).success,
    ).toBe(true);
    expect(
      adjudicationRecordSchema.safeParse({
        recordId: HANDOUT_ID,
        recordType: "adjudication",
        itemId: "q-001",
        adjudicatorId: HANDOUT_ID,
        finalLabels: labels,
        disputedFields: [],
        disputeNote: "无分歧说明",
        adjudicatedAt: "2027-01-02T10:00:00.000Z",
      }).success,
    ).toBe(true);
    const union = annotationAdjudicationRecordSchema;
    expect(
      union.safeParse({
        recordId: HANDOUT_ID,
        recordType: "annotation",
        itemId: "q-001",
        annotatorId: HANDOUT_ID,
        labels,
        note: null,
        submittedAt: "2027-01-02T10:00:00.000Z",
      }).success,
    ).toBe(true);
    expect(annotationImportJsonSchema.safeParse([{ itemId: "q-001", labels }]).success).toBe(true);
    expect(datasetIssueSchema).toBe(errorIssueSchema);
  });

  it("enforces single-table row mutual exclusivity by recordType", () => {
    const baseRow = {
      id: HANDOUT_ID,
      workspaceId: HANDOUT_ID,
      datasetVersionId: HANDOUT_ID,
      evalItemId: HANDOUT_ID,
      recordType: "annotation" as const,
      annotatorId: HANDOUT_ID,
      adjudicatorId: null,
      labels,
      note: "n",
      finalLabels: null,
      disputedFields: null,
      disputeNote: null,
      adjudicatedAt: null,
      createdAt: "2027-01-02T10:00:00.000Z",
      updatedAt: "2027-01-02T10:00:00.000Z",
    };
    expect(annotationAdjudicationRecordRowSchema.safeParse(baseRow).success).toBe(true);
    expect(
      annotationAdjudicationRecordRowSchema.safeParse({ ...baseRow, note: null }).success,
    ).toBe(true);
    expect(
      annotationAdjudicationRecordRowSchema.safeParse({ ...baseRow, adjudicatorId: HANDOUT_ID })
        .success,
    ).toBe(false);
    const adjudicationRow = {
      ...baseRow,
      recordType: "adjudication" as const,
      annotatorId: null,
      adjudicatorId: HANDOUT_ID,
      labels: null,
      note: null,
      finalLabels: labels,
      disputedFields: ["goldEvidence"],
      disputeNote: "裁决",
      adjudicatedAt: "2027-01-02T10:00:00.000Z",
    };
    expect(annotationAdjudicationRecordRowSchema.safeParse(adjudicationRow).success).toBe(true);
    expect(
      annotationAdjudicationRecordRowSchema.safeParse({ ...adjudicationRow, note: "x" }).success,
    ).toBe(false);
  });
});

describe("manifest / content hash preimage", () => {
  const counts = {
    factual_query: 1,
    concept_definition: 1,
    process_explanation: 0,
    comparative_analysis: 0,
    cross_chapter_synthesis: 0,
    not_covered_by_handout: 1,
  };

  it("requires exhaustive question-type counts and consistent manifest totals", () => {
    expect(questionTypeCountsSchema.safeParse(counts).success).toBe(true);
    expect(questionTypeCountsSchema.safeParse({ factual_query: 1 }).success).toBe(false);
    const manifest = {
      datasetVersion: "v1.0.0",
      schemaVersion: "dataset-schema/v1",
      itemCount: 3,
      courseCounts: [
        {
          courseId: "course-1",
          courseName: "数据结构",
          itemCount: 3,
          questionTypeCounts: counts,
        },
      ],
      questionTypeCounts: counts,
      contentHash: HASH_A,
      sourceFileSha256: HASH_B,
      publishedAt: "2027-01-02T10:00:00.000Z",
    };
    expect(datasetManifestSchema.safeParse(manifest).success).toBe(true);
    expect(datasetManifestSchema.safeParse({ ...manifest, itemCount: 4 }).success).toBe(false);
    expect(
      datasetManifestSchema.safeParse({
        ...manifest,
        sourceFileSha256: null,
      }).success,
    ).toBe(true);
    expect(
      datasetCourseCountSchema.safeParse({
        courseId: "c1",
        courseName: "课",
        itemCount: 2,
        questionTypeCounts: counts,
      }).success,
    ).toBe(false);
  });

  it("validates hash preimage with normalized nullable fields and unique itemIds", () => {
    const hashEvidence = {
      handoutVersionId: HANDOUT_ID,
      contentHash: HASH_A,
      page: 1,
      pageUnavailableReason: null,
      charStart: 0,
      charEnd: 5,
      quote: "hello",
      headingPath: null,
      keyPoint: null,
    };
    const hashItem = (itemId: string) => ({
      itemId,
      handoutVersionId: HANDOUT_ID,
      question: "q",
      questionType: "factual_query",
      referenceAnswer: "a",
      goldEvidence: [hashEvidence],
    });
    const preimage = {
      schemaVersion: "dataset-schema/v1",
      items: [hashItem("q-001"), hashItem("q-002")],
      annotationDigest: HASH_B,
      adjudicationDigest: HASH_C,
    };
    expect(datasetContentHashPreimageSchema.safeParse(preimage).success).toBe(true);
    expect(
      datasetContentHashPreimageSchema.safeParse({
        ...preimage,
        items: [hashItem("q-001"), hashItem("q-001")],
      }).success,
    ).toBe(false);
    // itemOrder 不得写入 preimage item 对象
    expect(
      datasetContentHashPreimageSchema.safeParse({
        ...preimage,
        items: [{ ...hashItem("q-001"), itemOrder: 1 }, hashItem("q-002")],
      }).success,
    ).toBe(false);
    // preimage 复用题项规则：非 not_covered 缺金标被拒
    expect(
      datasetContentHashPreimageSchema.safeParse({
        ...preimage,
        items: [{ ...hashItem("q-001"), goldEvidence: [] }, hashItem("q-002")],
      }).success,
    ).toBe(false);
    // 可选字段缺失（未显式 null）不接受
    const { keyPoint: _keyPoint, ...withoutKeyPoint } = hashEvidence;
    expect(
      datasetContentHashPreimageSchema.safeParse({
        ...preimage,
        items: [{ ...hashItem("q-001"), goldEvidence: [withoutKeyPoint] }, hashItem("q-002")],
      }).success,
    ).toBe(false);
  });
});

describe("templates / issues / API response invariants", () => {
  it("locks CSV headers and sanitized sourceFileName", () => {
    expect(DATASET_CSV_HEADER).toBe(
      "itemId,handoutVersionId,question,questionType,referenceAnswer,goldEvidence",
    );
    expect(datasetImportJsonSchema.safeParse([itemInput()]).success).toBe(true);
    expect(datasetImportJsonSchema.safeParse([itemInput({ itemOrder: 2 })]).success).toBe(true);
    expect(datasetImportJsonSchema.safeParse([itemInput({ itemOrder: 0 })]).success).toBe(false);
    expect(ANNOTATION_CSV_HEADER).toBe("itemId,referenceAnswer,goldEvidence,questionType,note");
    expect(ADJUDICATION_CSV_HEADER).toBe(
      "itemId,finalReferenceAnswer,finalGoldEvidence,finalQuestionType,disputedFields,disputeNote",
    );
    expect(sourceFileNameSchema.safeParse("questions-v1.csv").success).toBe(true);
    for (const bad of ["../a.csv", "a/b.csv", "a\\b.csv", "", "a".repeat(129), "a\nb"]) {
      expect(sourceFileNameSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("makes errorIssueSchema strict with only row/itemId/ordinal/path/reasonCode", () => {
    expect(
      errorIssueSchema.safeParse({
        row: 2,
        itemId: "q-001",
        ordinal: 1,
        path: "goldEvidence",
        reasonCode: "X",
      }).success,
    ).toBe(true);
    expect(errorIssueSchema.safeParse({ row: 0, reasonCode: "X" }).success).toBe(false);
    expect(errorIssueSchema.safeParse({ reasonCode: "X", value: "echo" }).success).toBe(false);
    expect(errorIssueSchema.safeParse({ itemId: "q-001" }).success).toBe(false);
  });

  it("enforces gold-evidence validate response valid ⇔ issues empty", () => {
    expect(goldEvidenceValidateResponseSchema.safeParse({ valid: true, issues: [] }).success).toBe(
      true,
    );
    expect(goldEvidenceValidateResponseSchema.safeParse({ valid: false, issues: [] }).success).toBe(
      false,
    );
    expect(
      goldEvidenceValidateResponseSchema.safeParse({
        valid: true,
        issues: [{ itemId: "q-001", reasonCode: "X" }],
      }).success,
    ).toBe(false);
  });

  it("validates dataset version detail / item detail / publish response", () => {
    const summary = {
      id: HANDOUT_ID,
      datasetVersion: "v1.0.0",
      schemaVersion: "dataset-schema/v1",
      status: "draft",
      source: "manual",
      parentVersionId: null,
      createdBy: HANDOUT_ID,
      createdAt: "2027-01-02T10:00:00.000Z",
      publishedAt: null,
    };
    expect(datasetVersionSummarySchema.safeParse(summary).success).toBe(true);
    expect(
      datasetVersionDetailSchema.safeParse({ ...summary, manifest: null, items: [] }).success,
    ).toBe(true);
    expect(
      datasetVersionDetailSchema.safeParse({
        ...summary,
        status: "published",
        manifest: null,
        publishedAt: "2027-01-02T10:00:00.000Z",
        items: [],
      }).success,
    ).toBe(false);
    expect(
      datasetVersionDetailSchema.safeParse({
        ...summary,
        status: "published",
        publishedAt: null,
        manifest: { some: "manifest" },
        items: [],
      }).success,
    ).toBe(false);
    expect(
      datasetVersionDetailSchema.safeParse({
        ...summary,
        manifest: { some: "manifest" },
        items: [],
      }).success,
    ).toBe(false);

    const detail = {
      ...item(),
      annotations: [],
      adjudications: [],
    };
    expect(datasetItemDetailSchema.safeParse(detail).success).toBe(true);
    expect(datasetItemDetailSchema.safeParse({ ...detail, itemOrder: undefined }).success).toBe(
      false,
    );

    const publish = datasetPublishResponseSchema;
    expect(
      publish.safeParse({
        version: { ...summary, status: "published", publishedAt: "2027-01-02T10:00:00.000Z" },
        manifest: {
          datasetVersion: "v1.0.0",
          schemaVersion: "dataset-schema/v1",
          itemCount: 0,
          courseCounts: [],
          questionTypeCounts: {
            factual_query: 0,
            concept_definition: 0,
            process_explanation: 0,
            comparative_analysis: 0,
            cross_chapter_synthesis: 0,
            not_covered_by_handout: 0,
          },
          contentHash: HASH_A,
          sourceFileSha256: null,
          publishedAt: "2027-01-02T10:00:00.000Z",
        },
      }).success,
    ).toBe(true);
  });

  it("requires import response totalCount >= addedCount", () => {
    expect(datasetImportResponseSchema.safeParse({ addedCount: 2, totalCount: 5 }).success).toBe(
      true,
    );
    expect(datasetImportResponseSchema.safeParse({ addedCount: 5, totalCount: 0 }).success).toBe(
      false,
    );
  });

  it("applies list pagination defaults and upper bound", () => {
    expect(datasetVersionListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(datasetVersionListQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);
    expect(datasetVersionListQuerySchema.safeParse({ status: "draft" }).success).toBe(true);
    expect(datasetVersionListQuerySchema.safeParse({ status: "archived" }).success).toBe(false);
  });
});
