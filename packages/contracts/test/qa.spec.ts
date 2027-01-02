import { describe, expect, it } from "vitest";

import {
  NOT_COVERED_MESSAGE,
  OUTCOMES,
  QA_QUESTION_MAX_LENGTH,
  QA_RECORDS_DEFAULT_LIMIT,
  QA_RECORDS_MAX_LIMIT,
  qaAskRequestSchema,
  qaAskResponseSchema,
  qaCitationSchema,
  qaRecordSchema,
  qaRecordsQuerySchema,
  qaRecordsResponseSchema,
  type QaAskResponse,
} from "../src/index";

const IDS = {
  requestId: "11111111-1111-4111-8111-111111111111",
  qaRecordId: "12121212-1212-4212-8212-121212121212",
  configSnapshotId: "22222222-2222-4222-8222-222222222222",
  handoutVersionId: "33333333-3333-4333-8333-333333333333",
  createdAt: "2027-01-02T00:00:00.000Z",
  chunkId: "chunk-001",
};

const validCitation = {
  claimId: "claim-1",
  claimText: "RRF 融合按名次求和",
  citationId: IDS.chunkId,
  quotedText: "RRF 融合公式为 Σ 1/(k + rank) 😀",
  citedPage: 3,
  rationale: "片段给出融合公式",
  handoutVersionId: IDS.handoutVersionId,
  headingPath: ["第一章", "1.2 检索"],
  pageRange: { start: 3, end: 4 },
  chunkCharRange: { start: 10, end: 48 },
  locator: { page: 3, charStart: 12, charEnd: 40 },
};

function answeredResponse(): QaAskResponse {
  return {
    requestId: IDS.requestId,
    qaRecordId: IDS.qaRecordId,
    createdAt: IDS.createdAt,
    configSnapshotId: IDS.configSnapshotId,
    outcome: "answered",
    answer: "RRF 融合按两路名次求和。",
    citations: [validCitation],
    regeneratedCount: 0,
    droppedSummary: { count: 0, items: [] },
  };
}

describe("qaAskRequestSchema", () => {
  it("accepts a valid request and trims the question", () => {
    const parsed = qaAskRequestSchema.parse({
      handoutVersionId: IDS.handoutVersionId,
      question: "  RRF 是什么？  ",
      configSnapshotId: IDS.configSnapshotId,
    });
    expect(parsed.question).toBe("RRF 是什么？");
    expect(QA_QUESTION_MAX_LENGTH).toBe(2000);
  });

  it("makes configSnapshotId optional", () => {
    expect(
      qaAskRequestSchema.parse({
        handoutVersionId: IDS.handoutVersionId,
        question: "RRF 是什么？",
      }).configSnapshotId,
    ).toBeUndefined();
  });

  it.each([
    ["empty question", { handoutVersionId: IDS.handoutVersionId, question: "" }],
    ["blank question", { handoutVersionId: IDS.handoutVersionId, question: "   " }],
    ["overlong question", { handoutVersionId: IDS.handoutVersionId, question: "题".repeat(2001) }],
    ["missing handoutVersionId", { question: "RRF 是什么？" }],
    ["non-uuid handoutVersionId", { handoutVersionId: "handout-1", question: "RRF" }],
    [
      "non-uuid configSnapshotId",
      { handoutVersionId: IDS.handoutVersionId, question: "RRF", configSnapshotId: "x" },
    ],
    ["mode in body", { handoutVersionId: IDS.handoutVersionId, question: "RRF", mode: "replay" }],
    [
      "requestId in body",
      { handoutVersionId: IDS.handoutVersionId, question: "RRF", requestId: IDS.requestId },
    ],
    ["unknown field", { handoutVersionId: IDS.handoutVersionId, question: "RRF", extra: true }],
  ])("rejects %s", (_label, input) => {
    expect(qaAskRequestSchema.safeParse(input).success).toBe(false);
  });

  it("accepts a question of exactly 2000 characters", () => {
    expect(
      qaAskRequestSchema.safeParse({
        handoutVersionId: IDS.handoutVersionId,
        question: "题".repeat(2000),
      }).success,
    ).toBe(true);
  });
});

describe("qaCitationSchema", () => {
  it("requires claimId, keeps citationId and has no chunkId", () => {
    expect(qaCitationSchema.parse(validCitation).claimId).toBe("claim-1");
    expect(qaCitationSchema.parse(validCitation).citationId).toBe(IDS.chunkId);
    expect("chunkId" in qaCitationSchema.shape).toBe(false);
    const { claimId: _omitted, ...withoutClaimId } = validCitation;
    expect(qaCitationSchema.safeParse(withoutClaimId).success).toBe(false);
    // 旧 chunkId / charRange 字段被 strict 拒绝（chunkCharRange 取代 charRange）
    expect(qaCitationSchema.safeParse({ ...validCitation, chunkId: IDS.chunkId }).success).toBe(
      false,
    );
    const { chunkCharRange: _range, ...withoutRange } = validCitation;
    expect(
      qaCitationSchema.safeParse({ ...withoutRange, charRange: { start: 0, end: 4 } }).success,
    ).toBe(false);
  });

  it("accepts locator with emoji / astral code point coordinates and page + pageRange pairing", () => {
    const parsed = qaCitationSchema.parse({
      ...validCitation,
      quotedText: "𠀀 辅助平面字符 😀",
      pageRange: { start: 2, end: 3 },
      citedPage: 2,
      locator: { page: 2, charStart: 4, charEnd: 12 },
    });
    expect(parsed.locator).toEqual({ page: 2, charStart: 4, charEnd: 12 });
    expect(
      qaCitationSchema.safeParse({
        ...validCitation,
        locator: { page: 3, charStart: 8, charEnd: 8 },
      }).success,
    ).toBe(false);
  });

  it("requires citedPage to equal pageRange.start and locator.page to equal citedPage", () => {
    expect(
      qaCitationSchema.safeParse({
        ...validCitation,
        citedPage: 4,
        pageRange: { start: 3, end: 4 },
      }).success,
    ).toBe(false);
    expect(
      qaCitationSchema.safeParse({
        ...validCitation,
        pageRange: { start: 4, end: 3 },
        citedPage: 4,
      }).success,
    ).toBe(false);
    expect(
      qaCitationSchema.safeParse({
        ...validCitation,
        locator: { page: 4, charStart: 12, charEnd: 40 },
      }).success,
    ).toBe(false);
  });
});

describe("qaAskResponseSchema", () => {
  it("accepts an answered response with citations", () => {
    expect(qaAskResponseSchema.parse(answeredResponse())).toMatchObject({
      outcome: "answered",
      answer: "RRF 融合按两路名次求和。",
    });
  });

  it("accepts answered response with dropped items and regeneratedCount=1", () => {
    const response = {
      ...answeredResponse(),
      regeneratedCount: 1,
      droppedSummary: {
        count: 1,
        items: [
          {
            citationId: "chunk-002",
            reason: "quoted_text_not_found",
            quotedText: "被删引用",
            citedPage: 4,
          },
        ],
      },
    };
    expect(qaAskResponseSchema.safeParse(response).success).toBe(true);
  });

  it("rejects answered response without answer, citations or with duplicate citationId", () => {
    expect(qaAskResponseSchema.safeParse({ ...answeredResponse(), answer: null }).success).toBe(
      false,
    );
    expect(qaAskResponseSchema.safeParse({ ...answeredResponse(), answer: "   " }).success).toBe(
      false,
    );
    expect(qaAskResponseSchema.safeParse({ ...answeredResponse(), citations: [] }).success).toBe(
      false,
    );
    expect(
      qaAskResponseSchema.safeParse({
        ...answeredResponse(),
        citations: [validCitation, { ...validCitation, claimId: "claim-2" }],
      }).success,
    ).toBe(false);
  });

  it.each([
    ["no_retrieval", 0, 0],
    ["citation_check_failed", 1, 1],
    ["model_judged_not_covered", 0, 0],
  ] as const)(
    "accepts non-answered outcome %s with null answer, no citations and unified message",
    (outcome, regeneratedCount, droppedCount) => {
      const response = {
        requestId: IDS.requestId,
        qaRecordId: IDS.qaRecordId,
        createdAt: IDS.createdAt,
        outcome,
        configSnapshotId: IDS.configSnapshotId,
        answer: null,
        citations: [],
        regeneratedCount,
        droppedSummary: {
          count: droppedCount,
          items:
            droppedCount === 1
              ? [{ citationId: IDS.chunkId, reason: "cited_page_mismatch" as const }]
              : [],
        },
        message: NOT_COVERED_MESSAGE,
      };
      expect(qaAskResponseSchema.safeParse(response).success).toBe(true);
    },
  );

  it("rejects non-answered outcome with answer, citations, wrong message or missing message", () => {
    const base = {
      requestId: IDS.requestId,
      qaRecordId: IDS.qaRecordId,
      createdAt: IDS.createdAt,
      outcome: "no_retrieval",
      configSnapshotId: IDS.configSnapshotId,
      answer: null,
      citations: [],
      regeneratedCount: 0,
      droppedSummary: { count: 0, items: [] },
      message: NOT_COVERED_MESSAGE,
    };
    expect(qaAskResponseSchema.safeParse({ ...base, answer: "有答案" }).success).toBe(false);
    expect(qaAskResponseSchema.safeParse({ ...base, citations: [validCitation] }).success).toBe(
      false,
    );
    expect(qaAskResponseSchema.safeParse({ ...base, message: "系统错误" }).success).toBe(false);
    expect(qaAskResponseSchema.safeParse({ ...base, message: undefined }).success).toBe(false);
    expect(qaAskResponseSchema.safeParse({ ...base, regeneratedCount: 1 }).success).toBe(false);
  });

  it("rejects no_retrieval with dropped items (generation never called)", () => {
    expect(
      qaAskResponseSchema.safeParse({
        requestId: IDS.requestId,
        qaRecordId: IDS.qaRecordId,
        createdAt: IDS.createdAt,
        configSnapshotId: IDS.configSnapshotId,
        outcome: "no_retrieval",
        answer: null,
        citations: [],
        regeneratedCount: 0,
        droppedSummary: {
          count: 1,
          items: [{ citationId: "chunk-002", reason: "quoted_text_not_found" }],
        },
        message: NOT_COVERED_MESSAGE,
      }).success,
    ).toBe(false);
  });

  it("rejects citation_check_failed with regeneratedCount=0 and model_judged_not_covered with 1", () => {
    const base = {
      requestId: IDS.requestId,
      qaRecordId: IDS.qaRecordId,
      createdAt: IDS.createdAt,
      configSnapshotId: IDS.configSnapshotId,
      answer: null,
      citations: [],
      droppedSummary: { count: 0, items: [] },
      message: NOT_COVERED_MESSAGE,
    };
    expect(
      qaAskResponseSchema.safeParse({
        ...base,
        outcome: "citation_check_failed",
        regeneratedCount: 0,
      }).success,
    ).toBe(false);
    expect(
      qaAskResponseSchema.safeParse({
        ...base,
        outcome: "model_judged_not_covered",
        regeneratedCount: 1,
      }).success,
    ).toBe(true);
  });

  it("rejects droppedSummary for outcomes that cannot drop V2 citations and dropped items without regeneration", () => {
    expect(
      qaAskResponseSchema.safeParse({
        requestId: IDS.requestId,
        qaRecordId: IDS.qaRecordId,
        createdAt: IDS.createdAt,
        outcome: "model_judged_not_covered",
        configSnapshotId: IDS.configSnapshotId,
        answer: null,
        citations: [],
        regeneratedCount: 0,
        droppedSummary: {
          count: 1,
          items: [{ citationId: "chunk-002", reason: "quoted_text_not_found" }],
        },
        message: NOT_COVERED_MESSAGE,
      }).success,
    ).toBe(false);
    expect(
      qaAskResponseSchema.safeParse({
        ...answeredResponse(),
        regeneratedCount: 0,
        droppedSummary: {
          count: 1,
          items: [{ citationId: "chunk-002", reason: "quoted_text_not_found" }],
        },
      }).success,
    ).toBe(false);
  });

  it("rejects droppedSummary count mismatch and schema_invalid in items", () => {
    expect(
      qaAskResponseSchema.safeParse({
        ...answeredResponse(),
        droppedSummary: {
          count: 2,
          items: [{ citationId: "chunk-002", reason: "quoted_text_not_found" }],
        },
      }).success,
    ).toBe(false);
    expect(
      qaAskResponseSchema.safeParse({
        ...answeredResponse(),
        droppedSummary: {
          count: 1,
          items: [{ citationId: "chunk-002", reason: "schema_invalid" }],
        },
      }).success,
    ).toBe(false);
  });

  it("rejects unknown fields on response and citation", () => {
    expect(qaAskResponseSchema.safeParse({ ...answeredResponse(), extra: 1 }).success).toBe(false);
    expect(
      qaAskResponseSchema.safeParse({
        ...answeredResponse(),
        citations: [{ ...validCitation, support: "fully_supported" }],
      }).success,
    ).toBe(false);
  });

  it("accepts every outcome value from OUTCOMES for its matching shape", () => {
    expect(OUTCOMES).toEqual([
      "answered",
      "no_retrieval",
      "citation_check_failed",
      "model_judged_not_covered",
    ]);
  });
});

describe("QaRecord safe projection / records query", () => {
  const record = {
    qaRecordId: IDS.qaRecordId,
    createdAt: IDS.createdAt,
    handoutVersionId: IDS.handoutVersionId,
    question: "RRF 是什么？",
    outcome: "answered" as const,
    answer: "RRF 融合按两路名次求和。",
    citations: [validCitation],
    regeneratedCount: 0 as const,
  };

  it("projects only safe fields (no workspaceId / userId / configSnapshotId / retrievalResult / source / batchId)", () => {
    expect(qaRecordSchema.parse(record)).toEqual(record);
    for (const leaked of [
      "workspaceId",
      "userId",
      "configSnapshotId",
      "retrievalResult",
      "source",
      "batchId",
      "requestId",
    ]) {
      expect(qaRecordSchema.safeParse({ ...record, [leaked]: "x" }).success).toBe(false);
    }
    expect(qaRecordsResponseSchema.parse({ records: [record] }).records).toHaveLength(1);
  });

  it("keeps answer / citations consistency on projected record", () => {
    expect(qaRecordSchema.safeParse({ ...record, outcome: "no_retrieval" }).success).toBe(false);
    expect(qaRecordSchema.safeParse({ ...record, answer: null }).success).toBe(false);
  });

  it("defaults records query to online-only pagination (limit 20, max 100, offset 0)", () => {
    expect(QA_RECORDS_DEFAULT_LIMIT).toBe(20);
    expect(QA_RECORDS_MAX_LIMIT).toBe(100);
    expect(qaRecordsQuerySchema.parse({ handoutVersionId: IDS.handoutVersionId })).toEqual({
      handoutVersionId: IDS.handoutVersionId,
      limit: 20,
      offset: 0,
    });
    expect(
      qaRecordsQuerySchema.safeParse({ handoutVersionId: IDS.handoutVersionId, limit: 101 })
        .success,
    ).toBe(false);
    expect(
      qaRecordsQuerySchema.safeParse({ handoutVersionId: IDS.handoutVersionId, limit: 0 }).success,
    ).toBe(false);
    expect(
      qaRecordsQuerySchema.safeParse({ handoutVersionId: IDS.handoutVersionId, offset: -1 })
        .success,
    ).toBe(false);
    // 不得通过查询参数读取 replay / batch 记录（默认仅 online）
    expect(
      qaRecordsQuerySchema.safeParse({ handoutVersionId: IDS.handoutVersionId, source: "replay" })
        .success,
    ).toBe(false);
  });
});
