import { describe, expect, it } from "vitest";

import {
  evaluationAnnotationSummarySchema,
  evaluationBatchSummarySchema,
  evaluationBatchValidationRecordSchema,
  evaluationCitationPairResultSchema,
  evaluationItemResultSchema,
  evaluationMetricResultSchema,
} from "../../src/index";
import {
  FIXED_CHUNK_ID,
  HASH_F,
  TS,
  uuid,
  validAnnotationSummary,
  validFaithfulnessAssertion,
  validItemResult,
  validMetricComponents,
  validPairResult,
  validPairSummary,
  validSummary,
  validValidationRecord,
} from "./fixtures";

const annotator = (n: number, supportLevel: string) => ({
  id: uuid(80 + n),
  annotatorId: uuid(90 + n),
  supportLevel,
  submittedAt: TS,
});

describe("evaluationCitationPairResultSchema（支持度合并 / 来源 / 指纹）", () => {
  it("accepts model_prejudgment fallback with 0 or 1 annotator", () => {
    expect(evaluationCitationPairResultSchema.parse(validPairResult()).resolvedSource).toBe(
      "model_prejudgment",
    );
    const oneAnnotator = validPairResult({
      annotationSummary: validAnnotationSummary({
        annotatorCount: 1,
        validAnnotations: [annotator(1, "not_supported")],
      }),
      insufficientAnnotation: true,
    });
    expect(evaluationCitationPairResultSchema.parse(oneAnnotator).insufficientAnnotation).toBe(
      true,
    );
    expect(
      evaluationCitationPairResultSchema.safeParse(
        validPairResult({
          annotationSummary: validAnnotationSummary({
            annotatorCount: 1,
            validAnnotations: [annotator(1, "not_supported")],
          }),
        }),
      ).success,
    ).toBe(false);
  });

  it("accepts human_review when two annotators agree, arbitration on adjudicated disagreement", () => {
    const agree = validPairResult({
      annotationSummary: validAnnotationSummary({
        annotatorCount: 2,
        validAnnotations: [
          annotator(1, "partially_supported"),
          annotator(2, "partially_supported"),
        ],
      }),
      resolvedSource: "human_review",
      resolvedSupportLevel: "partially_supported",
    });
    expect(evaluationCitationPairResultSchema.parse(agree).resolvedSource).toBe("human_review");

    const disagree = validPairResult({
      modelSupportLevel: "fully_supported",
      annotationSummary: validAnnotationSummary({
        annotatorCount: 2,
        validAnnotations: [annotator(1, "fully_supported"), annotator(2, "not_supported")],
      }),
      unresolvedArbitration: true,
    });
    expect(evaluationCitationPairResultSchema.safeParse(disagree).success).toBe(true);
    expect(evaluationCitationPairResultSchema.parse(disagree).resolvedSource).toBe(
      "model_prejudgment",
    );

    const arbitrated = validPairResult({
      annotationSummary: validAnnotationSummary({
        annotatorCount: 2,
        validAnnotations: [annotator(1, "fully_supported"), annotator(2, "not_supported")],
        adjudicated: true,
        adjudicationLevel: "not_supported",
      }),
      resolvedSource: "arbitration",
      resolvedSupportLevel: "not_supported",
    });
    expect(evaluationCitationPairResultSchema.parse(arbitrated).resolvedSupportLevel).toBe(
      "not_supported",
    );
  });

  it("rejects source mismatches, unresolved mislabels, goldHit inconsistency and bad fingerprint", () => {
    const base = validPairResult({
      annotationSummary: validAnnotationSummary({
        annotatorCount: 2,
        validAnnotations: [annotator(1, "fully_supported"), annotator(2, "not_supported")],
      }),
    });
    // 分歧无裁决必须 unresolvedArbitration=true 且回退模型初判
    expect(evaluationCitationPairResultSchema.safeParse(base).success).toBe(false);
    expect(
      evaluationCitationPairResultSchema.safeParse(
        validPairResult({ resolvedSource: "human_review" }),
      ).success,
    ).toBe(false);
    expect(
      evaluationCitationPairResultSchema.safeParse(
        validPairResult({ goldHit: false, coveredAnchorIndices: [0] }),
      ).success,
    ).toBe(false);
    expect(
      evaluationCitationPairResultSchema.safeParse(
        validPairResult({ goldHit: false, coveredAnchorIndices: [] }),
      ).success,
    ).toBe(true);
    expect(
      evaluationCitationPairResultSchema.safeParse(
        validPairResult({ citationPairFingerprint: "cpf_1234" }),
      ).success,
    ).toBe(false);
    expect(
      evaluationCitationPairResultSchema.safeParse(
        validPairResult({ citationPairFingerprint: HASH_F.toUpperCase() }),
      ).success,
    ).toBe(false);
  });

  it("validates annotation summary strictness / adjudicationLevel coupling", () => {
    expect(
      evaluationAnnotationSummarySchema.safeParse(
        validAnnotationSummary({ adjudicated: true, adjudicationLevel: null }),
      ).success,
    ).toBe(false);
    expect(
      evaluationAnnotationSummarySchema.safeParse(
        validAnnotationSummary({ adjudicated: false, adjudicationLevel: "fully_supported" }),
      ).success,
    ).toBe(false);
    expect(
      evaluationAnnotationSummarySchema.safeParse({
        ...validAnnotationSummary(),
        annotatorCount: 1,
      }).success,
    ).toBe(false);
  });
});

describe("evaluationItemResultSchema / evaluationBatchValidationRecordSchema", () => {
  it("accepts valid succeeded item result and rejects inconsistent components", () => {
    expect(evaluationItemResultSchema.parse(validItemResult()).outcome).toBe("answered");
    expect(
      evaluationItemResultSchema.safeParse(
        validItemResult({
          metricComponents: validMetricComponents({ anchorCount: 2 }),
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationItemResultSchema.safeParse(
        validItemResult({
          pairSummary: validPairSummary({
            citationPairCount: 2,
            goldHitPairCount: 1,
            resolvedSupportCounts: {
              fully_supported: 1,
              partially_supported: 1,
              not_supported: 0,
            },
            sourceCounts: { model_prejudgment: 2, human_review: 0, arbitration: 0 },
          }),
          metricComponents: validMetricComponents({ pairCount: 2, goldHitPairCount: 1 }),
        }),
      ).success,
    ).toBe(true);
    expect(
      evaluationItemResultSchema.safeParse(
        validItemResult({
          outcome: "no_retrieval",
          pairSummary: validPairSummary({
            citationPairCount: 0,
            goldHitPairCount: 0,
            coveredAnchorCount: 0,
            resolvedSupportCounts: { fully_supported: 0, partially_supported: 0, not_supported: 0 },
            sourceCounts: { model_prejudgment: 0, human_review: 0, arbitration: 0 },
          }),
          assertionSummary: { assertionCount: 0, groundedCount: 0 },
          metricComponents: validMetricComponents({
            pairCount: 0,
            goldHitPairCount: 0,
            coveredAnchorCount: 0,
            topKHit: false,
            firstGoldChunkRank: null,
            assertionCount: 0,
            groundedAssertionCount: 0,
          }),
        }),
      ).success,
    ).toBe(true);
  });

  it("enforces refusalCorrect only for not-covered non-answered items", () => {
    const zeroPairs = {
      citationPairCount: 0,
      goldHitPairCount: 0,
      coveredAnchorCount: 0,
      resolvedSupportCounts: { fully_supported: 0, partially_supported: 0, not_supported: 0 },
      sourceCounts: { model_prejudgment: 0, human_review: 0, arbitration: 0 },
    };
    const zeroComponents = {
      pairCount: 0,
      goldHitPairCount: 0,
      anchorCount: 0,
      coveredAnchorCount: 0,
      topKHit: false,
      firstGoldChunkRank: null,
      assertionCount: 0,
      groundedAssertionCount: 0,
      notCoveredQuestion: true,
    };
    // 未覆盖题被误作答（answered）：无金标锚点 / 无命中 / 无覆盖，refusalCorrect 必须为 false
    const misanswered = validItemResult({
      outcome: "answered",
      goldMapping: { anchors: [], anchorCount: 0 },
      pairSummary: validPairSummary({
        goldHitPairCount: 0,
        coveredAnchorCount: 0,
      }),
      metricComponents: validMetricComponents({
        goldHitPairCount: 0,
        anchorCount: 0,
        coveredAnchorCount: 0,
        topKHit: false,
        firstGoldChunkRank: null,
        notCoveredQuestion: true,
      }),
      refusalCorrect: false,
    });
    expect(evaluationItemResultSchema.safeParse(misanswered).success).toBe(true);
    expect(
      evaluationItemResultSchema.safeParse({ ...misanswered, refusalCorrect: true }).success,
    ).toBe(false);
    // 未覆盖题正确拒答（非 answered）：refusalCorrect 必须为 true
    const refused = validItemResult({
      outcome: "no_retrieval",
      goldMapping: { anchors: [], anchorCount: 0 },
      pairSummary: validPairSummary(zeroPairs),
      assertionSummary: { assertionCount: 0, groundedCount: 0 },
      metricComponents: validMetricComponents(zeroComponents),
      refusalCorrect: true,
    });
    expect(evaluationItemResultSchema.safeParse(refused).success).toBe(true);
    expect(
      evaluationItemResultSchema.safeParse({ ...refused, refusalCorrect: false }).success,
    ).toBe(false);
    // 未覆盖题带金标锚点非法
    expect(
      evaluationItemResultSchema.safeParse({
        ...refused,
        goldMapping: validItemResult().goldMapping,
      }).success,
    ).toBe(false);
  });

  it("accepts valid validation record and rejects bad call counts / pair ordering / fingerprint", () => {
    expect(evaluationBatchValidationRecordSchema.parse(validValidationRecord()).outcome).toBe(
      "answered",
    );

    expect(
      evaluationBatchValidationRecordSchema.safeParse(
        validValidationRecord({
          modelCallCounts: { generation: 1, queryRewrite: 0, supportJudge: 0, faithfulness: 1 },
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchValidationRecordSchema.safeParse(
        validValidationRecord({ citationPairResults: [validPairResult({ citationPairIndex: 1 })] }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchValidationRecordSchema.safeParse(
        validValidationRecord({
          citationPairResults: [validPairResult(), validPairResult({ citationPairIndex: 1 })],
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchValidationRecordSchema.safeParse(
        validValidationRecord({ citationPairFingerprint: undefined }),
      ).success,
    ).toBe(false);
  });

  it("dedupes kept citationChecks by citationId (multi-claim same chunk → 1 citation pair, blocking 1)", () => {
    const keptCheck = (index: number, claimText: string, citationId = FIXED_CHUNK_ID) => ({
      attempt: 1,
      index,
      citationId,
      claimText,
      citationIdInRetrieval: true,
      quotedTextLocated: true,
      citedPage: 1,
      pageMatches: true,
      failureReasons: [],
      kept: true,
    });
    // ① 两条同 citationId 的 kept checks → 合并为 1 个 pair result
    const merged = validValidationRecord({
      citationChecks: [keptCheck(0, "结论一"), keptCheck(1, "结论二")],
      citationPairResults: [validPairResult()],
    });
    expect(evaluationBatchValidationRecordSchema.safeParse(merged).success).toBe(true);
    // ② 乱序重复 [X, Y, X] → 去重 [X, Y] 通过
    const secondChunkId = "chk_1111111111111111";
    const deduped = validValidationRecord({
      citationChecks: [
        keptCheck(0, "结论一", FIXED_CHUNK_ID),
        keptCheck(1, "结论三", secondChunkId),
        keptCheck(2, "结论一同片段追加", FIXED_CHUNK_ID),
      ],
      citationPairResults: [
        validPairResult({ citationPairIndex: 0, citationId: FIXED_CHUNK_ID }),
        validPairResult({
          citationPairIndex: 1,
          citationId: secondChunkId,
          citationPairFingerprint: "2".repeat(64),
        }),
      ],
    });
    expect(evaluationBatchValidationRecordSchema.safeParse(deduped).success).toBe(true);
    // 与去重序列不符（[Y, X]）仍拒绝
    const wrongOrder = validValidationRecord({
      citationChecks: [
        keptCheck(0, "结论一", FIXED_CHUNK_ID),
        keptCheck(1, "结论三", secondChunkId),
        keptCheck(2, "结论一同片段追加", FIXED_CHUNK_ID),
      ],
      citationPairResults: [
        validPairResult({ citationPairIndex: 0, citationId: secondChunkId }),
        validPairResult({
          citationPairIndex: 1,
          citationId: FIXED_CHUNK_ID,
          citationPairFingerprint: "2".repeat(64),
        }),
      ],
    });
    expect(evaluationBatchValidationRecordSchema.safeParse(wrongOrder).success).toBe(false);
  });

  it("cross-checks model / prompt versions with versions record and rejects null kept citationId", () => {
    expect(
      evaluationBatchValidationRecordSchema.safeParse(
        validValidationRecord({
          citationPairResults: [
            validPairResult({
              modelCall: {
                modelVersion: "deepseek-v4.1-flash",
                promptVersion: "supportJudge/v1",
                promptContentHash: "9".repeat(64),
              },
            }),
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchValidationRecordSchema.safeParse(
        validValidationRecord({
          faithfulnessResults: [validFaithfulnessAssertion({ promptVersion: "faithfulness/v9" })],
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchValidationRecordSchema.safeParse(
        validValidationRecord({
          citationChecks: [
            {
              attempt: 1,
              index: 0,
              citationId: null,
              claimText: "结论一",
              citationIdInRetrieval: true,
              quotedTextLocated: true,
              citedPage: 1,
              pageMatches: true,
              failureReasons: [],
              kept: true,
            },
          ],
        }),
      ).success,
    ).toBe(false);
  });

  it("enforces faithfulness grounded semantics and answered ↔ non-answered emptiness", () => {
    expect(
      evaluationBatchValidationRecordSchema.safeParse(
        validValidationRecord({
          faithfulnessResults: [
            validFaithfulnessAssertion({ grounded: true, supportingCitationIds: [] }),
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchValidationRecordSchema.safeParse(
        validValidationRecord({
          faithfulnessResults: [
            validFaithfulnessAssertion({ grounded: false, supportingCitationIds: [uuid(1)] }),
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchValidationRecordSchema.safeParse(
        validValidationRecord({
          outcome: "no_retrieval",
          regeneratedCount: 0,
          generationCallCount: 0,
          schemaChecks: [],
          citationChecks: [],
          citationPairResults: [],
          faithfulnessResults: [],
          modelCallCounts: { generation: 0, queryRewrite: 0, supportJudge: 0, faithfulness: 0 },
        }),
      ).success,
    ).toBe(true);
    expect(
      evaluationBatchValidationRecordSchema.safeParse(
        validValidationRecord({
          outcome: "no_retrieval",
          generationCallCount: 1,
          schemaChecks: [{ attempt: 1, schemaOk: true, issues: [] }],
          citationPairResults: [],
          faithfulnessResults: [],
        }),
      ).success,
    ).toBe(false);
  });
});

describe("evaluationMetricResultSchema / evaluationBatchSummarySchema", () => {
  it("validates CI null semantics", () => {
    expect(
      evaluationMetricResultSchema.safeParse({
        value: null,
        sampleSizeItems: 0,
        sampleSizeUnits: 0,
        confidenceLevel: 0.95,
        ciMethod: "bootstrap",
        ciLower: null,
        ciUpper: null,
        ciNullReason: "undefined_metric",
      }).success,
    ).toBe(true);
    expect(
      evaluationMetricResultSchema.safeParse({
        value: 0.5,
        sampleSizeItems: 1,
        sampleSizeUnits: 2,
        confidenceLevel: 0.95,
        ciMethod: "bootstrap",
        ciLower: null,
        ciUpper: null,
        ciNullReason: "insufficient_sample",
      }).success,
    ).toBe(true);
    expect(
      evaluationMetricResultSchema.safeParse({
        value: 0.5,
        sampleSizeItems: 1,
        sampleSizeUnits: 2,
        confidenceLevel: 0.95,
        ciMethod: "bootstrap",
        ciLower: 0.4,
        ciUpper: 0.6,
        ciNullReason: "insufficient_sample",
      }).success,
    ).toBe(false);
    expect(
      evaluationMetricResultSchema.safeParse({
        value: null,
        sampleSizeItems: 0,
        sampleSizeUnits: 0,
        confidenceLevel: 0.95,
        ciMethod: "bootstrap",
        ciLower: null,
        ciUpper: null,
      }).success,
    ).toBe(false);
    expect(
      evaluationMetricResultSchema.safeParse({
        value: null,
        sampleSizeItems: 0,
        sampleSizeUnits: 0,
        confidenceLevel: 0.95,
        ciMethod: "bootstrap",
        ciLower: null,
        ciUpper: null,
        ciNullReason: "insufficient_sample",
      }).success,
    ).toBe(false);
    expect(
      evaluationMetricResultSchema.safeParse({
        value: 0.5,
        sampleSizeItems: 2,
        sampleSizeUnits: 2,
        confidenceLevel: 0.95,
        ciMethod: "bootstrap",
        ciLower: 0.7,
        ciUpper: 0.6,
      }).success,
    ).toBe(false);
  });

  it("accepts a complete summary and rejects count / ratio / source inconsistencies", () => {
    expect(evaluationBatchSummarySchema.parse(validSummary()).resultDigest).toHaveLength(64);

    expect(
      evaluationBatchSummarySchema.safeParse(
        validSummary({
          outcomeCounts: {
            answered: 0,
            no_retrieval: 1,
            citation_check_failed: 0,
            model_judged_not_covered: 0,
          },
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchSummarySchema.safeParse(
        validSummary({
          supportSourceCounts: { model_prejudgment: 0, human_review: 1, arbitration: 0 },
          supportSourceProportions: { model_prejudgment: 0, human_review: 1, arbitration: 0 },
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchSummarySchema.safeParse(
        validSummary({
          modelHumanAgreement: { agreementCount: 1, humanGoldCount: 1, agreementRate: 1 },
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchSummarySchema.safeParse(
        validSummary({
          failureCaseIndex: [
            {
              itemId: "item-2",
              itemOrder: 2,
              questionType: "factual_query",
              outcome: "answered",
              errorTypes: ["retrieved_not_cited"],
              citationPairIndices: [],
              anchorIndices: [],
            },
            {
              itemId: "item-1",
              itemOrder: 1,
              questionType: "factual_query",
              outcome: "answered",
              errorTypes: ["evidence_not_retrieved"],
              citationPairIndices: [],
              anchorIndices: [],
            },
          ],
          errorTypeCounts: {
            evidence_not_retrieved: 1,
            retrieved_not_cited: 1,
            wrong_page_citation: 0,
            cited_chunk_does_not_support: 0,
            answer_omits_evidence: 0,
          },
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchSummarySchema.safeParse(
        validSummary({
          failureCaseIndex: [
            {
              itemId: "item-1",
              itemOrder: 1,
              questionType: "factual_query",
              outcome: "answered",
              errorTypes: ["evidence_not_retrieved"],
              citationPairIndices: [],
              anchorIndices: [],
            },
          ],
          errorTypeCounts: {
            evidence_not_retrieved: 1,
            retrieved_not_cited: 0,
            wrong_page_citation: 0,
            cited_chunk_does_not_support: 0,
            answer_omits_evidence: 0,
          },
        }),
      ).success,
    ).toBe(true);
  });
});
