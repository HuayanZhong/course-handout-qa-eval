import { evaluationAnnotationSummarySchema } from "@handout/contracts";
import { describe, expect, it } from "vitest";

import {
  aggregateAnnotationStats,
  citationPairFingerprint,
  resolveSupportJudgments,
  type CitationPairSupportInput,
} from "../../src/index.ts";

function fp(overrides: Partial<Parameters<typeof citationPairFingerprint>[0]> = {}): string {
  return citationPairFingerprint({
    batchId: "batch-1",
    itemId: "item-1",
    citationPairIndex: 0,
    citationId: "chk_0123456789abcdef",
    claimText: "结论 A",
    quotedText: "引文 β",
    ...overrides,
  });
}

function pair(
  overrides: Partial<CitationPairSupportInput> &
    Pick<CitationPairSupportInput, "citationPairIndex">,
): CitationPairSupportInput {
  return {
    citationId: "chk_0123456789abcdef",
    claimText: "结论 A",
    quotedText: "引文 β",
    modelSupportLevel: "fully_supported",
    annotations: [],
    adjudications: [],
    ...overrides,
  };
}

const WRONG_FP = "0".repeat(64);

describe("citationPairFingerprint（AC-12 指纹 golden）", () => {
  it("按钉死 preimage 计算 SHA-256（canonicalJson 键按码点序）", () => {
    expect(
      citationPairFingerprint({
        batchId: "batch-1",
        itemId: "item-1",
        citationPairIndex: 0,
        citationId: "chk_0123456789abcdef",
        claimText: "结论 A",
        quotedText: "引文 β",
      }),
    ).toBe("fe38f6a143a33e3ffe95e5acf51084456c9ea943ef07b587e6351a84d75c46ea");
  });

  it("任一字段变化 → 指纹变化", () => {
    const base = fp();
    expect(fp({ citationPairIndex: 1 })).not.toBe(base);
    expect(fp({ citationId: "chk_ffffffffffffffff" })).not.toBe(base);
    expect(fp({ claimText: "结论 B" })).not.toBe(base);
    expect(fp({ quotedText: "引文 γ" })).not.toBe(base);
  });
});

describe("resolveSupportJudgments（AC-12 表驱动）", () => {
  it("P1 两名不同标注人一致 → human_review，取人工等级", () => {
    const expectedFp = fp();
    const result = resolveSupportJudgments({
      batchId: "batch-1",
      itemId: "item-1",
      citationPairs: [
        pair({
          citationPairIndex: 0,
          modelSupportLevel: "partially_supported",
          annotations: [
            {
              id: "a1",
              annotatorId: "u1",
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:00:00Z",
              citationPairFingerprint: expectedFp,
            },
            {
              id: "a2",
              annotatorId: "u2",
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:01:00Z",
              citationPairFingerprint: expectedFp,
            },
          ],
        }),
      ],
    });
    expect(result.pairs[0]).toMatchObject({
      resolvedSupportLevel: "fully_supported",
      resolvedSource: "human_review",
      annotationSummary: {
        annotatorCount: 2,
        adjudicated: false,
        adjudicationLevel: null,
        fingerprintMismatchCount: 0,
      },
      unresolvedArbitration: false,
      insufficientAnnotation: false,
    });
    expect(result.sourceCounts).toEqual({ model_prejudgment: 0, human_review: 1, arbitration: 0 });
    // 模型部分支持 vs 人工完全支持 → 不一致
    expect(result.modelHumanAgreement).toEqual({
      agreementCount: 0,
      humanGoldCount: 1,
      agreementRate: 0,
    });
  });

  it("P2 分歧且存在有效裁决（裁决人 ≠ 任一标注人）→ arbitration", () => {
    const expectedFp = fp();
    const result = resolveSupportJudgments({
      batchId: "batch-1",
      itemId: "item-1",
      citationPairs: [
        pair({
          citationPairIndex: 0,
          modelSupportLevel: "partially_supported",
          annotations: [
            {
              id: "a1",
              annotatorId: "u1",
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:00:00Z",
              citationPairFingerprint: expectedFp,
            },
            {
              id: "a2",
              annotatorId: "u2",
              supportLevel: "partially_supported",
              submittedAt: "2027-01-02T01:01:00Z",
              citationPairFingerprint: expectedFp,
            },
          ],
          adjudications: [
            {
              id: "d1",
              adjudicatorId: "u3",
              supportLevel: "not_supported",
              reason: "证据不支持",
              adjudicatedAt: "2027-01-02T02:00:00Z",
              citationPairFingerprint: expectedFp,
            },
          ],
        }),
      ],
    });
    expect(result.pairs[0]).toMatchObject({
      resolvedSupportLevel: "not_supported",
      resolvedSource: "arbitration",
      annotationSummary: { adjudicated: true, adjudicationLevel: "not_supported" },
      unresolvedArbitration: false,
    });
    expect(result.sourceCounts).toEqual({ model_prejudgment: 0, human_review: 0, arbitration: 1 });
    expect(result.modelHumanAgreement).toEqual({
      agreementCount: 0,
      humanGoldCount: 1,
      agreementRate: 0,
    });
  });

  it("P3 分歧无裁决 → unresolvedArbitrationCount=1，回退模型初判", () => {
    const expectedFp = fp();
    const result = resolveSupportJudgments({
      batchId: "batch-1",
      itemId: "item-1",
      citationPairs: [
        pair({
          citationPairIndex: 0,
          modelSupportLevel: "partially_supported",
          annotations: [
            {
              id: "a1",
              annotatorId: "u1",
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:00:00Z",
              citationPairFingerprint: expectedFp,
            },
            {
              id: "a2",
              annotatorId: "u2",
              supportLevel: "not_supported",
              submittedAt: "2027-01-02T01:01:00Z",
              citationPairFingerprint: expectedFp,
            },
          ],
        }),
      ],
    });
    expect(result.pairs[0]).toMatchObject({
      resolvedSupportLevel: "partially_supported",
      resolvedSource: "model_prejudgment",
      unresolvedArbitration: true,
    });
    expect(result.unresolvedArbitrationCount).toBe(1);
    expect(result.modelHumanAgreement).toEqual({
      agreementCount: 0,
      humanGoldCount: 0,
      agreementRate: null,
    });
  });

  it("裁决人 = 任一标注人 → 裁决无效并计未裁决", () => {
    const expectedFp = fp();
    const result = resolveSupportJudgments({
      batchId: "batch-1",
      itemId: "item-1",
      citationPairs: [
        pair({
          citationPairIndex: 0,
          annotations: [
            {
              id: "a1",
              annotatorId: "u1",
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:00:00Z",
              citationPairFingerprint: expectedFp,
            },
            {
              id: "a2",
              annotatorId: "u2",
              supportLevel: "not_supported",
              submittedAt: "2027-01-02T01:01:00Z",
              citationPairFingerprint: expectedFp,
            },
          ],
          adjudications: [
            {
              id: "d1",
              adjudicatorId: "u1",
              supportLevel: "not_supported",
              reason: "自裁",
              adjudicatedAt: "2027-01-02T02:00:00Z",
              citationPairFingerprint: expectedFp,
            },
          ],
        }),
      ],
    });
    expect(result.pairs[0]).toMatchObject({
      resolvedSource: "model_prejudgment",
      unresolvedArbitration: true,
      annotationSummary: { adjudicated: false, adjudicationLevel: null },
    });
    expect(result.unresolvedArbitrationCount).toBe(1);
  });

  it("P4 仅 1 名标注人 → insufficientAnnotationCount=1，回退模型初判", () => {
    const expectedFp = fp();
    const result = resolveSupportJudgments({
      batchId: "batch-1",
      itemId: "item-1",
      citationPairs: [
        pair({
          citationPairIndex: 0,
          modelSupportLevel: "not_supported",
          annotations: [
            {
              id: "a1",
              annotatorId: "u1",
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:00:00Z",
              citationPairFingerprint: expectedFp,
            },
          ],
        }),
      ],
    });
    expect(result.pairs[0]).toMatchObject({
      resolvedSupportLevel: "not_supported",
      resolvedSource: "model_prejudgment",
      annotationSummary: { annotatorCount: 1 },
      insufficientAnnotation: true,
    });
    expect(result.insufficientAnnotationCount).toBe(1);
  });

  it("P5 无人工标注 → model_prejudgment（不计数、不标人工来源）", () => {
    const result = resolveSupportJudgments({
      batchId: "batch-1",
      itemId: "item-1",
      citationPairs: [pair({ citationPairIndex: 0, modelSupportLevel: "not_supported" })],
    });
    expect(result.pairs[0]).toMatchObject({
      resolvedSupportLevel: "not_supported",
      resolvedSource: "model_prejudgment",
      annotationSummary: { annotatorCount: 0 },
    });
    expect(result.unresolvedArbitrationCount).toBe(0);
    expect(result.insufficientAnnotationCount).toBe(0);
    expect(result.fingerprintMismatchCount).toBe(0);
    expect(result.sourceCounts).toEqual({ model_prejudgment: 1, human_review: 0, arbitration: 0 });
    expect(result.modelHumanAgreement).toEqual({
      agreementCount: 0,
      humanGoldCount: 0,
      agreementRate: null,
    });
  });

  it("P6 指纹不匹配 → 忽略并计 fingerprintMismatchCount（不进 annotatorCount / 一致率）", () => {
    const expectedFp = fp();
    const result = resolveSupportJudgments({
      batchId: "batch-1",
      itemId: "item-1",
      citationPairs: [
        pair({
          citationPairIndex: 0,
          annotations: [
            {
              id: "a1",
              annotatorId: "u1",
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:00:00Z",
              citationPairFingerprint: expectedFp,
            },
            {
              id: "a2",
              annotatorId: "u2",
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:01:00Z",
              citationPairFingerprint: WRONG_FP,
            },
            {
              id: "a3",
              annotatorId: "u3",
              supportLevel: "not_supported",
              submittedAt: "2027-01-02T01:02:00Z",
              citationPairFingerprint: WRONG_FP,
            },
          ],
          adjudications: [
            {
              id: "d1",
              adjudicatorId: "u3",
              supportLevel: "not_supported",
              reason: "x",
              adjudicatedAt: "2027-01-02T02:00:00Z",
              citationPairFingerprint: WRONG_FP,
            },
          ],
        }),
      ],
    });
    expect(result.pairs[0]).toMatchObject({
      resolvedSource: "model_prejudgment",
      annotationSummary: { annotatorCount: 1, fingerprintMismatchCount: 3, adjudicated: false },
      insufficientAnnotation: true,
    });
    expect(result.fingerprintMismatchCount).toBe(3);
    // 指纹不匹配的裁决也不参与
    expect(result.insufficientAnnotationCount).toBe(1);
  });

  it("按 annotatorId 去重取最新；模型—人工一致率按有效人工金标对计算", () => {
    const fp0 = fp({ citationPairIndex: 0 });
    const fp1 = fp({ citationPairIndex: 1, citationId: "chk_1111111111111111" });
    const fp2 = fp({ citationPairIndex: 2, citationId: "chk_2222222222222222" });
    const result = resolveSupportJudgments({
      batchId: "batch-1",
      itemId: "item-1",
      citationPairs: [
        pair({
          citationPairIndex: 0,
          citationId: "chk_0123456789abcdef",
          modelSupportLevel: "fully_supported",
          annotations: [
            {
              id: "a1",
              annotatorId: "u1",
              supportLevel: "not_supported",
              submittedAt: "2027-01-02T01:00:00Z",
              citationPairFingerprint: fp0,
            },
            {
              id: "a2",
              annotatorId: "u1",
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:05:00Z",
              citationPairFingerprint: fp0,
            },
            {
              id: "a3",
              annotatorId: "u2",
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:06:00Z",
              citationPairFingerprint: fp0,
            },
          ],
        }),
        pair({
          citationPairIndex: 1,
          citationId: "chk_1111111111111111",
          modelSupportLevel: "not_supported",
          annotations: [
            {
              id: "b1",
              annotatorId: "u1",
              supportLevel: "partially_supported",
              submittedAt: "2027-01-02T01:00:00Z",
              citationPairFingerprint: fp1,
            },
            {
              id: "b2",
              annotatorId: "u2",
              supportLevel: "partially_supported",
              submittedAt: "2027-01-02T01:00:00Z",
              citationPairFingerprint: fp1,
            },
          ],
        }),
        pair({
          citationPairIndex: 2,
          citationId: "chk_2222222222222222",
          modelSupportLevel: "fully_supported",
          annotations: [
            {
              id: "c1",
              annotatorId: "u1",
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:00:00Z",
              citationPairFingerprint: fp2,
            },
          ],
        }),
      ],
    });
    // pair0: u1 最新为 fully_supported，与 u2 一致 → human_review；模型一致
    expect(result.pairs[0]?.resolvedSource).toBe("human_review");
    expect(result.pairs[0]?.annotationSummary.validAnnotations.map((a) => a.id)).toEqual([
      "a2",
      "a3",
    ]);
    // pair1: 两人一致 partially_supported → human_review；模型 not_supported 不一致
    expect(result.pairs[1]?.resolvedSource).toBe("human_review");
    // pair2: 仅 1 人 → insufficient，回退模型
    expect(result.pairs[2]?.resolvedSource).toBe("model_prejudgment");
    expect(result.sourceCounts).toEqual({ model_prejudgment: 1, human_review: 2, arbitration: 0 });
    expect(result.insufficientAnnotationCount).toBe(1);
    // 有效人工金标对 = 2，模型一致 1 → 1/2
    expect(result.modelHumanAgreement).toEqual({
      agreementCount: 1,
      humanGoldCount: 2,
      agreementRate: 0.5,
    });
    // aggregateAnnotationStats 汇总计数
    expect(aggregateAnnotationStats([result, result])).toEqual({
      unresolvedArbitrationCount: 0,
      insufficientAnnotationCount: 2,
      fingerprintMismatchCount: 0,
    });
  });

  it("annotationSummary 与契约 evaluationAnnotationSummarySchema 严格一致", () => {
    const expectedFp = fp();
    const uuidA = "11111111-1111-4111-8111-111111111111";
    const uuidB = "22222222-2222-4222-8222-222222222222";
    const result = resolveSupportJudgments({
      batchId: "batch-1",
      itemId: "item-1",
      citationPairs: [
        pair({
          citationPairIndex: 0,
          annotations: [
            {
              id: uuidA,
              annotatorId: uuidA,
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:00:00.000Z",
              citationPairFingerprint: expectedFp,
            },
            {
              id: uuidB,
              annotatorId: uuidB,
              supportLevel: "fully_supported",
              submittedAt: "2027-01-02T01:01:00.000Z",
              citationPairFingerprint: expectedFp,
            },
          ],
        }),
      ],
    });
    const summary = result.pairs[0]?.annotationSummary;
    expect(summary).toBeDefined();
    if (summary === undefined) return;
    expect(evaluationAnnotationSummarySchema.parse(summary)).toEqual(summary);
  });

  it("输出按 citationPairIndex 稳定排序，模型初判永不被无标注地标为人工来源", () => {
    const result = resolveSupportJudgments({
      batchId: "batch-1",
      itemId: "item-1",
      citationPairs: [
        pair({ citationPairIndex: 2, citationId: "c2" }),
        pair({ citationPairIndex: 0, citationId: "c0" }),
        pair({ citationPairIndex: 1, citationId: "c1" }),
      ],
    });
    expect(result.pairs.map((p) => p.citationPairIndex)).toEqual([0, 1, 2]);
    for (const resolved of result.pairs) {
      expect(resolved.resolvedSource).toBe("model_prejudgment");
      expect(resolved.annotationSummary.annotatorCount).toBe(0);
    }
  });
});
