import { describe, expect, it } from "vitest";

import {
  bizTraceCreateSchema,
  bizTraceSchema,
  qaRecordCreateSchema,
  qaRecordRowSchema,
  validationRecordCreateSchema,
  validationRecordSchema,
} from "../src/index";

const IDS = {
  id: "11111111-1111-4111-8111-111111111111",
  workspaceId: "22222222-2222-4222-8222-222222222222",
  handoutVersionId: "33333333-3333-4333-8333-333333333333",
  configSnapshotId: "44444444-4444-4444-8444-444444444444",
  requestId: "55555555-5555-4555-8555-555555555555",
  userId: "66666666-6666-4666-8666-666666666666",
  qaRecordId: "77777777-7777-4777-8777-777777777777",
};

const citation = {
  claimId: "claim-1",
  claimText: "RRF 融合按名次求和",
  citationId: "chunk-001",
  quotedText: "RRF 融合公式为 Σ 1/(k + rank)",
  citedPage: 3,
  rationale: "片段给出融合公式",
  handoutVersionId: IDS.handoutVersionId,
  headingPath: ["第一章"],
  pageRange: { start: 3, end: 3 },
  chunkCharRange: { start: 0, end: 20 },
};

function qaRecordCreate(overrides: Record<string, unknown> = {}) {
  return {
    workspaceId: IDS.workspaceId,
    handoutVersionId: IDS.handoutVersionId,
    configSnapshotId: IDS.configSnapshotId,
    requestId: IDS.requestId,
    userId: IDS.userId,
    question: "RRF 是什么？",
    source: "online",
    batchId: null,
    retrievalResult: [
      {
        chunkId: "chunk-001",
        rank: 1,
        score: 0.92,
        channels: ["vector", "fts"],
        rrfScore: 0.032,
        compositeScore: 0.86,
      },
    ],
    outcome: "answered",
    answer: "RRF 融合按两路名次求和。",
    citations: [citation],
    regeneratedCount: 0,
    generationCallCount: 1,
    ...overrides,
  };
}

function validationRecordCreate(overrides: Record<string, unknown> = {}) {
  return {
    workspaceId: IDS.workspaceId,
    qaRecordId: IDS.qaRecordId,
    outcome: "answered",
    regeneratedCount: 0,
    generationCallCount: 1,
    schemaChecks: [{ attempt: 1, schemaOk: true, issues: [] }],
    citationChecks: [
      {
        attempt: 1,
        index: 0,
        citationId: "chunk-001",
        claimText: "RRF 融合按名次求和",
        citationIdInRetrieval: true,
        quotedTextLocated: true,
        citedPage: 3,
        pageMatches: true,
        failureReasons: [],
        kept: true,
      },
    ],
    droppedItems: [],
    ...overrides,
  };
}

describe("qaRecordCreateSchema / qaRecordRowSchema", () => {
  it("accepts a valid create payload and full row", () => {
    expect(qaRecordCreateSchema.parse(qaRecordCreate())).toMatchObject({ outcome: "answered" });
    expect(
      qaRecordRowSchema.parse({
        id: IDS.id,
        createdAt: "2027-01-02T00:00:00.000Z",
        ...qaRecordCreate(),
      }).source,
    ).toBe("online");
  });

  it("accepts no_retrieval with zero generation calls and empty result", () => {
    expect(
      qaRecordCreateSchema.safeParse(
        qaRecordCreate({
          outcome: "no_retrieval",
          answer: null,
          citations: [],
          retrievalResult: [],
          generationCallCount: 0,
          regeneratedCount: 0,
        }),
      ).success,
    ).toBe(true);
  });

  it("accepts replay source with batchId", () => {
    expect(
      qaRecordCreateSchema.safeParse(
        qaRecordCreate({ source: "replay", batchId: "88888888-8888-4888-8888-888888888888" }),
      ).success,
    ).toBe(true);
  });

  it.each([
    [
      "no_retrieval with generation call",
      {
        outcome: "no_retrieval",
        answer: null,
        citations: [],
        generationCallCount: 1,
        regeneratedCount: 0,
      },
    ],
    ["answered with null answer", { outcome: "answered", answer: null, citations: [citation] }],
    ["answered without citations", { outcome: "answered", answer: "有答案", citations: [] }],
    [
      "model_judged_not_covered with answer",
      {
        outcome: "model_judged_not_covered",
        answer: "有答案",
        citations: [],
        generationCallCount: 1,
        regeneratedCount: 0,
      },
    ],
    [
      "regeneratedCount=1 with generationCallCount=1",
      { regeneratedCount: 1, generationCallCount: 1 },
    ],
    [
      "generationCallCount=2 without regeneratedCount=1",
      { generationCallCount: 2, regeneratedCount: 0 },
    ],
    [
      "citation_check_failed with regeneratedCount=0",
      {
        outcome: "citation_check_failed",
        answer: null,
        citations: [],
        generationCallCount: 0,
        regeneratedCount: 0,
      },
    ],
  ])("rejects inconsistent record: %s", (_label, patch) => {
    expect(qaRecordCreateSchema.safeParse(qaRecordCreate(patch)).success).toBe(false);
  });

  it("persists citations with claimId and rejects legacy chunkId", () => {
    expect(
      qaRecordCreateSchema.safeParse(
        qaRecordCreate({ citations: [{ ...citation, claimId: undefined }] }),
      ).success,
    ).toBe(false);
    const { claimId: _claimId, ...legacyCitation } = citation;
    expect(
      qaRecordCreateSchema.safeParse(
        qaRecordCreate({ citations: [{ ...legacyCitation, chunkId: "chunk-001" }] }),
      ).success,
    ).toBe(false);
  });

  it("rejects duplicate citationId in a record", () => {
    expect(
      qaRecordCreateSchema.safeParse(
        qaRecordCreate({
          citations: [citation, { ...citation, claimId: "claim-2" }],
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects a whitespace-only question to match the database check constraint", () => {
    expect(qaRecordCreateSchema.safeParse(qaRecordCreate({ question: "   " })).success).toBe(false);
  });

  it("rejects unknown fields and invalid outcome/source", () => {
    expect(qaRecordCreateSchema.safeParse(qaRecordCreate({ extra: true })).success).toBe(false);
    expect(qaRecordCreateSchema.safeParse(qaRecordCreate({ outcome: "unknown" })).success).toBe(
      false,
    );
    expect(qaRecordCreateSchema.safeParse(qaRecordCreate({ source: "manual" })).success).toBe(
      false,
    );
  });
});

describe("validationRecordSchema", () => {
  it("accepts a valid create payload and full row", () => {
    expect(validationRecordCreateSchema.parse(validationRecordCreate()).qaRecordId).toBe(
      IDS.qaRecordId,
    );
    expect(
      validationRecordSchema.parse({
        id: IDS.id,
        createdAt: "2027-01-02T00:00:00.000Z",
        ...validationRecordCreate(),
      }).outcome,
    ).toBe("answered");
  });

  it("accepts no_retrieval with zero attempts", () => {
    expect(
      validationRecordCreateSchema.safeParse(
        validationRecordCreate({
          outcome: "no_retrieval",
          regeneratedCount: 0,
          generationCallCount: 0,
          schemaChecks: [],
          citationChecks: [],
          droppedItems: [],
        }),
      ).success,
    ).toBe(true);
  });

  it("requires one schema check per generation attempt", () => {
    expect(
      validationRecordCreateSchema.safeParse(
        validationRecordCreate({
          regeneratedCount: 1,
          generationCallCount: 2,
          schemaChecks: [{ attempt: 1, schemaOk: true, issues: [] }],
        }),
      ).success,
    ).toBe(false);
  });

  it("ties kept citations, attempts and dropped items to outcome and generation counts", () => {
    const keptCheck = {
      attempt: 1 as const,
      index: 0,
      citationId: "chunk-001",
      claimText: "RRF 融合按名次求和",
      citationIdInRetrieval: true,
      quotedTextLocated: true,
      citedPage: 3,
      pageMatches: true,
      failureReasons: [],
      kept: true,
    };
    expect(
      validationRecordCreateSchema.safeParse(
        validationRecordCreate({ citationChecks: [{ ...keptCheck, kept: false }] }),
      ).success,
    ).toBe(false);
    expect(
      validationRecordCreateSchema.safeParse(
        validationRecordCreate({
          outcome: "model_judged_not_covered",
          regeneratedCount: 0,
          generationCallCount: 1,
          citationChecks: [keptCheck],
        }),
      ).success,
    ).toBe(false);
    expect(
      validationRecordCreateSchema.safeParse(
        validationRecordCreate({
          regeneratedCount: 1,
          generationCallCount: 2,
          schemaChecks: [{ attempt: 2, schemaOk: true, issues: [] }],
        }),
      ).success,
    ).toBe(false);
    expect(
      validationRecordCreateSchema.safeParse(
        validationRecordCreate({
          droppedItems: [{ citationId: "chunk-001", reason: "cited_page_mismatch" }],
          citationChecks: [{ ...keptCheck, kept: false }],
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects no_retrieval with validation entries", () => {
    expect(
      validationRecordCreateSchema.safeParse(
        validationRecordCreate({
          outcome: "no_retrieval",
          generationCallCount: 0,
          schemaChecks: [],
          citationChecks: validationRecordCreate().citationChecks,
        }),
      ).success,
    ).toBe(false);
  });
});

describe("bizTraceSchema", () => {
  it("accepts a valid trace create payload and full row", () => {
    const payload = {
      retrievalScope: { handoutVersionId: IDS.handoutVersionId },
      topK: [{ chunkId: "chunk-001", rank: 1 }],
      outcome: "answered",
    };
    expect(
      bizTraceCreateSchema.parse({
        requestId: IDS.requestId,
        workspaceId: IDS.workspaceId,
        userId: IDS.userId,
        qaRecordId: IDS.qaRecordId,
        handoutVersionId: IDS.handoutVersionId,
        configSnapshotId: IDS.configSnapshotId,
        errorCode: null,
        durationMs: 1234,
        payload,
      }).payload,
    ).toEqual(payload);
    expect(
      bizTraceSchema.parse({
        id: IDS.id,
        createdAt: "2027-01-02T00:00:00.000Z",
        requestId: IDS.requestId,
        workspaceId: IDS.workspaceId,
        userId: null,
        qaRecordId: null,
        handoutVersionId: null,
        configSnapshotId: null,
        errorCode: "MODEL_TIMEOUT",
        durationMs: 60001,
        payload: { stage: "generation" },
      }).errorCode,
    ).toBe("MODEL_TIMEOUT");
  });

  it("rejects unknown error code and negative duration", () => {
    const base = {
      requestId: IDS.requestId,
      workspaceId: IDS.workspaceId,
      userId: null,
      qaRecordId: null,
      handoutVersionId: null,
      configSnapshotId: null,
      errorCode: null,
      durationMs: 1,
      payload: {},
    };
    expect(bizTraceCreateSchema.safeParse({ ...base, errorCode: "NO_RETRIEVAL" }).success).toBe(
      false,
    );
    expect(bizTraceCreateSchema.safeParse({ ...base, durationMs: -1 }).success).toBe(false);
    expect(bizTraceCreateSchema.safeParse({ ...base, payload: [] }).success).toBe(false);
  });
});

describe("qa_record.evaluationItemId 单向 CHECK（M7.5 / 迁移前向 CHECK 同口径）", () => {
  const batchId = "88888888-8888-4888-8888-888888888888";
  const evaluationItemId = "99999999-9999-4999-8999-999999999999";

  it("allows evaluationItemId only when source=replay and batchId is non-null", () => {
    expect(
      qaRecordCreateSchema.safeParse(
        qaRecordCreate({ source: "replay", batchId, evaluationItemId }),
      ).success,
    ).toBe(true);
    // 单向：replay + batchId 仍允许 evaluationItemId 为空 / 省略
    expect(
      qaRecordCreateSchema.safeParse(qaRecordCreate({ source: "replay", batchId })).success,
    ).toBe(true);
    expect(
      qaRecordCreateSchema.safeParse(
        qaRecordCreate({ source: "replay", batchId, evaluationItemId: null }),
      ).success,
    ).toBe(true);
  });

  it("rejects evaluationItemId on online records or replay without batchId", () => {
    expect(qaRecordCreateSchema.safeParse(qaRecordCreate({ evaluationItemId })).success).toBe(
      false,
    );
    expect(
      qaRecordCreateSchema.safeParse(
        qaRecordCreate({ source: "replay", batchId: null, evaluationItemId }),
      ).success,
    ).toBe(false);
    expect(
      qaRecordRowSchema.safeParse({
        id: IDS.id,
        createdAt: "2027-01-02T00:00:00.000Z",
        ...qaRecordCreate({ evaluationItemId }),
      }).success,
    ).toBe(false);
    expect(
      qaRecordRowSchema.parse({
        id: IDS.id,
        createdAt: "2027-01-02T00:00:00.000Z",
        ...qaRecordCreate({ source: "replay", batchId, evaluationItemId }),
      }).evaluationItemId,
    ).toBe(evaluationItemId);
  });

  it("keeps online record projection fields unchanged when evaluationItemId is omitted", () => {
    const parsed = qaRecordCreateSchema.parse(qaRecordCreate());
    expect(parsed.evaluationItemId).toBeUndefined();
  });
});
