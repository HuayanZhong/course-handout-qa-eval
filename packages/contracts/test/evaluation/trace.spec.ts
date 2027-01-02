import { describe, expect, it } from "vitest";

import { evaluationTraceErrorCodeSchema, evaluationTracePayloadSchema } from "../../src/index";
import { uuid, validMetricComponents, validTracePayload } from "./fixtures";

describe("evaluationTracePayloadSchema（strict 脱敏白名单）", () => {
  it("accepts a valid success payload (with optional replayRequestId)", () => {
    expect(evaluationTracePayloadSchema.parse(validTracePayload()).stage).toBe("evaluation");
    expect(
      evaluationTracePayloadSchema.safeParse(validTracePayload({ replayRequestId: uuid(200) }))
        .success,
    ).toBe(true);
  });

  it("rejects raw text / prompt / model response / reference answer fields", () => {
    const forbiddenKeys = [
      "question",
      "answer",
      "quotedText",
      "claimText",
      "chunkText",
      "chunks",
      "referenceAnswer",
      "standardAnswer",
      "prompt",
      "rawResponse",
      "modelResponse",
      "apiKey",
    ];
    for (const key of forbiddenKeys) {
      expect(
        evaluationTracePayloadSchema.safeParse({ ...validTracePayload(), [key]: "敏感内容" })
          .success,
      ).toBe(false);
    }
  });

  it("requires failureReason on failed attempts and forbids it on success", () => {
    const failed = validTracePayload({
      summary: {
        outcome: null,
        components: validMetricComponents({
          pairCount: 0,
          goldHitPairCount: 0,
          coveredAnchorCount: 0,
          topKHit: false,
          firstGoldChunkRank: null,
          assertionCount: 0,
          groundedAssertionCount: 0,
        }),
        errorTypes: [],
        refusalCorrect: false,
      },
      failureReason: "model_output_invalid",
    });
    expect(evaluationTracePayloadSchema.safeParse(failed).success).toBe(true);
    const withoutReason: Record<string, unknown> = { ...failed };
    delete withoutReason.failureReason;
    expect(evaluationTracePayloadSchema.safeParse(withoutReason).success).toBe(false);
    expect(
      evaluationTracePayloadSchema.safeParse(validTracePayload({ failureReason: "model_timeout" }))
        .success,
    ).toBe(false);
  });

  it("rejects failed summaries carrying pairs / assertions / errorTypes", () => {
    expect(
      evaluationTracePayloadSchema.safeParse(
        validTracePayload({
          summary: {
            outcome: null,
            components: validMetricComponents(),
            errorTypes: [],
            refusalCorrect: false,
          },
          failureReason: "internal_error",
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationTracePayloadSchema.safeParse(
        validTracePayload({
          summary: {
            outcome: null,
            components: validMetricComponents({
              pairCount: 0,
              goldHitPairCount: 0,
              coveredAnchorCount: 0,
              topKHit: false,
              firstGoldChunkRank: null,
              assertionCount: 0,
              groundedAssertionCount: 0,
            }),
            errorTypes: ["evidence_not_retrieved"],
            refusalCorrect: false,
          },
          failureReason: "internal_error",
        }),
      ).success,
    ).toBe(false);
  });

  it("requires answered summary to carry at least one pair and assertion", () => {
    expect(
      evaluationTracePayloadSchema.safeParse(
        validTracePayload({
          summary: {
            outcome: "answered",
            components: validMetricComponents({
              pairCount: 0,
              goldHitPairCount: 0,
              coveredAnchorCount: 0,
              assertionCount: 0,
              groundedAssertionCount: 0,
            }),
            errorTypes: [],
            refusalCorrect: false,
          },
        }),
      ).success,
    ).toBe(false);
  });

  it("constrains modelCallCounts by outcome", () => {
    expect(
      evaluationTracePayloadSchema.safeParse(
        validTracePayload({
          modelCallCounts: { generation: 1, queryRewrite: 0, supportJudge: 0, faithfulness: 1 },
        }),
      ).success,
    ).toBe(false);
    const noRetrieval = validTracePayload({
      summary: {
        outcome: "no_retrieval",
        components: validMetricComponents({
          pairCount: 0,
          goldHitPairCount: 0,
          coveredAnchorCount: 0,
          topKHit: false,
          firstGoldChunkRank: null,
          assertionCount: 0,
          groundedAssertionCount: 0,
        }),
        errorTypes: [],
        refusalCorrect: false,
      },
      modelCallCounts: { generation: 0, queryRewrite: 0, supportJudge: 0, faithfulness: 0 },
    });
    expect(evaluationTracePayloadSchema.safeParse(noRetrieval).success).toBe(true);
    expect(
      evaluationTracePayloadSchema.safeParse({
        ...noRetrieval,
        modelCallCounts: { generation: 1, queryRewrite: 0, supportJudge: 0, faithfulness: 0 },
      }).success,
    ).toBe(false);
  });

  it("enforces stage literal / attempt >= 1 / strict payload", () => {
    expect(
      evaluationTracePayloadSchema.safeParse(validTracePayload({ stage: "replay" })).success,
    ).toBe(false);
    expect(evaluationTracePayloadSchema.safeParse(validTracePayload({ attempt: 0 })).success).toBe(
      false,
    );
    expect(
      evaluationTracePayloadSchema.safeParse({ ...validTracePayload(), extra: 1 }).success,
    ).toBe(false);
  });
});

describe("evaluationTraceErrorCodeSchema（3 个新 404 码不入 biz_trace.error_code）", () => {
  it("accepts existing codes and null, rejects the three new 404 domain codes", () => {
    expect(evaluationTraceErrorCodeSchema.safeParse(null).success).toBe(true);
    expect(evaluationTraceErrorCodeSchema.safeParse("MODEL_TIMEOUT").success).toBe(true);
    expect(evaluationTraceErrorCodeSchema.safeParse("INTERNAL_ERROR").success).toBe(true);
    for (const code of [
      "DATASET_VERSION_NOT_FOUND",
      "CONFIG_SNAPSHOT_NOT_FOUND",
      "EVALUATION_BATCH_NOT_FOUND",
    ]) {
      expect(evaluationTraceErrorCodeSchema.safeParse(code).success).toBe(false);
    }
  });
});
