import { describe, expect, it } from "vitest";

import {
  NOT_COVERED_MESSAGE,
  OUTCOMES,
  qaAskRequestSchema,
  qaAskResponseSchema,
  type QaAskResponse,
} from "../src/index";

const IDs = {
  requestId: "11111111-1111-4111-8111-111111111111",
  configSnapshotId: "22222222-2222-4222-8222-222222222222",
  handoutVersionId: "33333333-3333-4333-8333-333333333333",
  chunkId: "chunk-001",
};

const validCitation = {
  claimText: "RRF 融合按名次求和",
  citationId: IDs.chunkId,
  chunkId: IDs.chunkId,
  quotedText: "RRF 融合公式为 Σ 1/(k + rank)",
  citedPage: 3,
  rationale: "片段给出融合公式",
  handoutVersionId: IDs.handoutVersionId,
  headingPath: ["第一章", "1.2 检索"],
  pageRange: { start: 3, end: 4 },
  charRange: { start: 10, end: 48 },
};

function answeredResponse(): QaAskResponse {
  return {
    requestId: IDs.requestId,
    outcome: "answered",
    configSnapshotId: IDs.configSnapshotId,
    answer: "RRF 融合按两路名次求和。",
    citations: [validCitation],
    regeneratedCount: 0,
    droppedSummary: { count: 0, items: [] },
  };
}

describe("qaAskRequestSchema", () => {
  it("accepts a valid request and trims the question", () => {
    const parsed = qaAskRequestSchema.parse({
      handoutVersionId: IDs.handoutVersionId,
      question: "  RRF 是什么？  ",
      configSnapshotId: IDs.configSnapshotId,
    });
    expect(parsed.question).toBe("RRF 是什么？");
  });

  it("makes configSnapshotId optional", () => {
    expect(
      qaAskRequestSchema.parse({
        handoutVersionId: IDs.handoutVersionId,
        question: "RRF 是什么？",
      }).configSnapshotId,
    ).toBeUndefined();
  });

  it.each([
    ["empty question", { handoutVersionId: IDs.handoutVersionId, question: "" }],
    ["blank question", { handoutVersionId: IDs.handoutVersionId, question: "   " }],
    ["overlong question", { handoutVersionId: IDs.handoutVersionId, question: "题".repeat(2001) }],
    ["missing handoutVersionId", { question: "RRF 是什么？" }],
    ["non-uuid handoutVersionId", { handoutVersionId: "handout-1", question: "RRF" }],
    [
      "non-uuid configSnapshotId",
      { handoutVersionId: IDs.handoutVersionId, question: "RRF", configSnapshotId: "x" },
    ],
    ["mode in body", { handoutVersionId: IDs.handoutVersionId, question: "RRF", mode: "replay" }],
    [
      "requestId in body",
      { handoutVersionId: IDs.handoutVersionId, question: "RRF", requestId: IDs.requestId },
    ],
    ["unknown field", { handoutVersionId: IDs.handoutVersionId, question: "RRF", extra: true }],
  ])("rejects %s", (_label, input) => {
    expect(qaAskRequestSchema.safeParse(input).success).toBe(false);
  });

  it("accepts a question of exactly 2000 characters", () => {
    expect(
      qaAskRequestSchema.safeParse({
        handoutVersionId: IDs.handoutVersionId,
        question: "题".repeat(2000),
      }).success,
    ).toBe(true);
  });
});

describe("qaAskResponseSchema", () => {
  it("accepts an answered response with a citation", () => {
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
        items: [{ citationId: "chunk-002", reason: "quoted_text_not_found" }],
      },
    };
    expect(qaAskResponseSchema.safeParse(response).success).toBe(true);
  });

  it("rejects answered response without answer or citations", () => {
    const noAnswer = { ...answeredResponse(), answer: null };
    expect(qaAskResponseSchema.safeParse(noAnswer).success).toBe(false);

    const blankAnswer = { ...answeredResponse(), answer: "   " };
    expect(qaAskResponseSchema.safeParse(blankAnswer).success).toBe(false);

    const noCitations = { ...answeredResponse(), citations: [] };
    expect(qaAskResponseSchema.safeParse(noCitations).success).toBe(false);
  });

  it("rejects a citation where citationId differs from chunkId", () => {
    const response = {
      ...answeredResponse(),
      citations: [{ ...validCitation, chunkId: "chunk-other" }],
    };
    expect(qaAskResponseSchema.safeParse(response).success).toBe(false);
  });

  it.each([
    ["no_retrieval", 0, 0],
    ["citation_check_failed", 1, 1],
    ["model_judged_not_covered", 0, 0],
  ] as const)(
    "accepts non-answered outcome %s with null answer, no citations and unified message",
    (outcome, regeneratedCount, droppedCount) => {
      const response = {
        requestId: IDs.requestId,
        outcome,
        configSnapshotId: IDs.configSnapshotId,
        answer: null,
        citations: [],
        regeneratedCount,
        droppedSummary: {
          count: droppedCount,
          items:
            droppedCount === 1
              ? [{ citationId: IDs.chunkId, reason: "cited_page_mismatch" as const }]
              : [],
        },
        message: NOT_COVERED_MESSAGE,
      };
      expect(qaAskResponseSchema.safeParse(response).success).toBe(true);
    },
  );

  it("rejects non-answered outcome with answer, citations or wrong message", () => {
    const base = {
      requestId: IDs.requestId,
      outcome: "no_retrieval",
      configSnapshotId: IDs.configSnapshotId,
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

  it("rejects citation_check_failed with regeneratedCount=0", () => {
    const response = {
      requestId: IDs.requestId,
      outcome: "citation_check_failed",
      configSnapshotId: IDs.configSnapshotId,
      answer: null,
      citations: [],
      regeneratedCount: 0,
      droppedSummary: { count: 0, items: [] },
      message: NOT_COVERED_MESSAGE,
    };
    expect(qaAskResponseSchema.safeParse(response).success).toBe(false);
  });

  it("rejects droppedSummary count mismatching items length", () => {
    const response = {
      ...answeredResponse(),
      droppedSummary: {
        count: 2,
        items: [{ citationId: "chunk-002", reason: "quoted_text_not_found" }],
      },
    };
    expect(qaAskResponseSchema.safeParse(response).success).toBe(false);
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
