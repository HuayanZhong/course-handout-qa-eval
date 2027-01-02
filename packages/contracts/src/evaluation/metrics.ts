import { z } from "zod";

import { evaluationCiMethodSchema } from "../config/evaluation.ts";
import { errorTypeSchema, questionTypeSchema } from "../api/enums.ts";
import { itemIdSchema as evaluationItemIdSchema } from "../dataset/item.ts";
import { OUTCOMES, outcomeSchema } from "../errors/outcome.ts";
import { sha256HexSchema } from "../structure/primitives.ts";
import { evaluationVersionsSchema } from "./batch.ts";
import {
  evaluationCiNullReasonSchema,
  EVALUATION_METRIC_IDS,
  EVALUATION_SUPPORT_SOURCES,
} from "./enums.ts";

const METRIC_IDS_EXCEPT_FIRST = EVALUATION_METRIC_IDS.slice(1);
const ERROR_TYPE_KEYS = errorTypeSchema.options;
const ZERO_ERROR_TYPE_COUNTS: Record<string, number> = Object.fromEntries(
  ERROR_TYPE_KEYS.map((key) => [key, 0]),
);

/**
 * 9 项指标、样本量 / 置信区间与批次汇总契约（REQ-M4-001 F-13 / F-14 / F-16 / F-17 / AC-28、计划 v3.1 §3.4）。
 *
 * - 指标 ID 固定 9 项（8 项核心 + `partially_supported_rate` 单列）；
 * - `metricResultSchema` 的 CI 语义：点估计 `null` ⇒ CI `null` 且 `ciNullReason="undefined_metric"`；
 *   `n < minSampleSizeForCi` ⇒ CI `null` 且 `ciNullReason="insufficient_sample"`（点估计与 n 仍输出）；
 *   否则 `ciLower` / `ciUpper` 非空且 `ciLower <= ciUpper`；
 * - 汇总只含成功评测题项（失败题项不进指标分母，另报失败数）；`evaluatedItems + failedItems = totalItems`；
 * - 汇总不存 `state` / `errorCode` / `batchId` / DB id / 时间戳；`resultDigest` preimage 为
 *   `{ v: "evaluation-result-digest-v1", items, summary(去 resultDigest / 时间戳 / DB id) }`（计算归 PR-B）。
 */

const proportionSchema = z.number().min(0).max(1);
const countSchema = z.number().int().min(0);
const RATE_TOLERANCE = 1e-9;

function addRatioIssues(
  count: number,
  total: number,
  ratio: number | null,
  path: (string | number)[],
  ctx: z.RefinementCtx,
): void {
  if (total === 0) {
    if (ratio !== null) {
      ctx.addIssue({
        code: "custom",
        path,
        message: "ratio must be null when denominator is 0",
      });
    }
    return;
  }
  if (ratio === null) {
    ctx.addIssue({
      code: "custom",
      path,
      message: "ratio must be non-null when denominator is > 0",
    });
    return;
  }
  if (Math.abs(ratio - count / total) > RATE_TOLERANCE) {
    ctx.addIssue({
      code: "custom",
      path,
      message: "ratio must equal count / total",
    });
  }
}

export const evaluationMetricResultSchema = z
  .object({
    value: proportionSchema.nullable(),
    sampleSizeItems: countSchema, // 贡献该指标的题项簇数 n
    sampleSizeUnits: countSchema, // 统计单元数（引用对 / 锚点 / 断言 / 题项，口径见 F-13）
    confidenceLevel: z.number().gt(0).lt(1),
    ciMethod: evaluationCiMethodSchema,
    ciLower: proportionSchema.nullable(),
    ciUpper: proportionSchema.nullable(),
    ciNullReason: evaluationCiNullReasonSchema.optional(),
  })
  .strict()
  .superRefine((metric, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    if (metric.value === null) {
      if (metric.ciLower !== null || metric.ciUpper !== null) {
        addIssue(["ciLower"], "ciLower / ciUpper must be null when value is null");
      }
      if (metric.ciNullReason !== "undefined_metric") {
        addIssue(["ciNullReason"], "ciNullReason must be undefined_metric when value is null");
      }
      return;
    }
    if (metric.ciNullReason === "undefined_metric") {
      addIssue(["ciNullReason"], "undefined_metric is only allowed when value is null");
    }
    if (metric.ciNullReason === "insufficient_sample") {
      if (metric.ciLower !== null || metric.ciUpper !== null) {
        addIssue(["ciLower"], "ciLower / ciUpper must be null for insufficient_sample");
      }
      return;
    }
    if (metric.ciLower === null || metric.ciUpper === null) {
      addIssue(
        ["ciLower"],
        "ciLower / ciUpper must be non-null when value is non-null and CI is available",
      );
      return;
    }
    if (metric.ciLower > metric.ciUpper) {
      addIssue(["ciUpper"], "ciLower must be <= ciUpper");
    }
  });
export type EvaluationMetricResult = z.infer<typeof evaluationMetricResultSchema>;

/** 9 项指标（键集合穷尽、顺序固定；键名 = `EVALUATION_METRIC_IDS`）。 */
export const evaluationMetricsSchema = z
  .object({
    citation_precision: evaluationMetricResultSchema,
    citation_recall: evaluationMetricResultSchema,
    citation_f1: evaluationMetricResultSchema,
    support_rate: evaluationMetricResultSchema,
    unsupported_citation_rate: evaluationMetricResultSchema,
    partially_supported_rate: evaluationMetricResultSchema,
    retrieval_hit_rate: evaluationMetricResultSchema,
    mrr: evaluationMetricResultSchema,
    answer_faithfulness: evaluationMetricResultSchema,
  })
  .strict()
  .superRefine((metrics, ctx) => {
    const first = metrics.citation_precision;
    for (const id of METRIC_IDS_EXCEPT_FIRST) {
      const metric = metrics[id];
      if (metric.confidenceLevel !== first.confidenceLevel) {
        ctx.addIssue({
          code: "custom",
          path: [id, "confidenceLevel"],
          message: "all metrics must share the same confidenceLevel",
        });
      }
      if (metric.ciMethod !== first.ciMethod) {
        ctx.addIssue({
          code: "custom",
          path: [id, "ciMethod"],
          message: "all metrics must share the same ciMethod",
        });
      }
    }
    const trio = [
      metrics.support_rate,
      metrics.unsupported_citation_rate,
      metrics.partially_supported_rate,
    ];
    const nullCount = trio.filter((metric) => metric.value === null).length;
    if (nullCount !== 0 && nullCount !== 3) {
      ctx.addIssue({
        code: "custom",
        path: ["partially_supported_rate", "value"],
        message:
          "support_rate / unsupported_citation_rate / partially_supported_rate must be null together",
      });
    } else if (nullCount === 0) {
      const sum = trio.reduce((total, metric) => total + (metric.value ?? 0), 0);
      if (Math.abs(sum - 1) > RATE_TOLERANCE) {
        ctx.addIssue({
          code: "custom",
          path: ["partially_supported_rate", "value"],
          message:
            "support_rate + unsupported_citation_rate + partially_supported_rate must equal 1",
        });
      }
    }
    const precision = metrics.citation_precision.value;
    const recall = metrics.citation_recall.value;
    const f1 = metrics.citation_f1.value;
    if (precision === null || recall === null) {
      if (f1 !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["citation_f1", "value"],
          message: "citation_f1 must be null when citation_precision or citation_recall is null",
        });
      }
    } else if (precision + recall === 0) {
      if (f1 !== 0) {
        ctx.addIssue({
          code: "custom",
          path: ["citation_f1", "value"],
          message: "citation_f1 must be 0 when precision + recall = 0",
        });
      }
    } else {
      const expectedF1 = (2 * precision * recall) / (precision + recall);
      if (f1 === null || Math.abs(f1 - expectedF1) > RATE_TOLERANCE) {
        ctx.addIssue({
          code: "custom",
          path: ["citation_f1", "value"],
          message: "citation_f1 must equal 2PR/(P+R)",
        });
      }
    }
  });
export type EvaluationMetrics = z.infer<typeof evaluationMetricsSchema>;

export const evaluationOutcomeCountsSchema = z
  .object({
    answered: countSchema,
    no_retrieval: countSchema,
    citation_check_failed: countSchema,
    model_judged_not_covered: countSchema,
  })
  .strict();
export type EvaluationOutcomeCounts = z.infer<typeof evaluationOutcomeCountsSchema>;

export const evaluationOutcomeProportionsSchema = z
  .object({
    answered: proportionSchema.nullable(),
    no_retrieval: proportionSchema.nullable(),
    citation_check_failed: proportionSchema.nullable(),
    model_judged_not_covered: proportionSchema.nullable(),
  })
  .strict();
export type EvaluationOutcomeProportions = z.infer<typeof evaluationOutcomeProportionsSchema>;

export const evaluationSupportSourceCountsSchema = z
  .object({
    model_prejudgment: countSchema,
    human_review: countSchema,
    arbitration: countSchema,
  })
  .strict();
export type EvaluationSupportSourceCounts = z.infer<typeof evaluationSupportSourceCountsSchema>;

export const evaluationSupportSourceProportionsSchema = z
  .object({
    model_prejudgment: proportionSchema.nullable(),
    human_review: proportionSchema.nullable(),
    arbitration: proportionSchema.nullable(),
  })
  .strict();
export type EvaluationSupportSourceProportions = z.infer<
  typeof evaluationSupportSourceProportionsSchema
>;

export const evaluationModelHumanAgreementSchema = z
  .object({
    agreementCount: countSchema,
    humanGoldCount: countSchema,
    agreementRate: proportionSchema.nullable(),
  })
  .strict()
  .superRefine((agreement, ctx) => {
    if (agreement.agreementCount > agreement.humanGoldCount) {
      ctx.addIssue({
        code: "custom",
        path: ["agreementCount"],
        message: "agreementCount must be <= humanGoldCount",
      });
    }
    addRatioIssues(
      agreement.agreementCount,
      agreement.humanGoldCount,
      agreement.agreementRate,
      ["agreementRate"],
      ctx,
    );
  });
export type EvaluationModelHumanAgreement = z.infer<typeof evaluationModelHumanAgreementSchema>;

export const evaluationRefusalSummarySchema = z
  .object({
    notCoveredItemCount: countSchema,
    correctRefusalCount: countSchema,
    incorrectAnswerCount: countSchema,
    refusalAccuracy: proportionSchema.nullable(),
  })
  .strict()
  .superRefine((refusal, ctx) => {
    if (
      refusal.correctRefusalCount + refusal.incorrectAnswerCount !==
      refusal.notCoveredItemCount
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["notCoveredItemCount"],
        message: "correctRefusalCount + incorrectAnswerCount must equal notCoveredItemCount",
      });
    }
    addRatioIssues(
      refusal.correctRefusalCount,
      refusal.notCoveredItemCount,
      refusal.refusalAccuracy,
      ["refusalAccuracy"],
      ctx,
    );
  });
export type EvaluationRefusalSummary = z.infer<typeof evaluationRefusalSummarySchema>;

export const evaluationErrorTypeCountsSchema = z
  .object({
    evidence_not_retrieved: countSchema,
    retrieved_not_cited: countSchema,
    wrong_page_citation: countSchema,
    cited_chunk_does_not_support: countSchema,
    answer_omits_evidence: countSchema,
  })
  .strict();
export type EvaluationErrorTypeCounts = z.infer<typeof evaluationErrorTypeCountsSchema>;

/** 失败案例索引项：只含定位字段与错误类型（不含问题 / 答案 / 引用原文）。 */
export const evaluationFailureCaseIndexItemSchema = z
  .object({
    itemId: evaluationItemIdSchema,
    itemOrder: z.number().int().min(1),
    questionType: questionTypeSchema,
    outcome: outcomeSchema,
    errorTypes: z.array(errorTypeSchema).min(1),
    citationPairIndices: z.array(z.number().int().min(0)),
    anchorIndices: z.array(z.number().int().min(0)),
  })
  .strict()
  .superRefine((item, ctx) => {
    if (new Set(item.errorTypes).size !== item.errorTypes.length) {
      ctx.addIssue({ code: "custom", path: ["errorTypes"], message: "errorTypes must be unique" });
    }
    if (new Set(item.citationPairIndices).size !== item.citationPairIndices.length) {
      ctx.addIssue({
        code: "custom",
        path: ["citationPairIndices"],
        message: "citationPairIndices must be unique",
      });
    }
    if (new Set(item.anchorIndices).size !== item.anchorIndices.length) {
      ctx.addIssue({
        code: "custom",
        path: ["anchorIndices"],
        message: "anchorIndices must be unique",
      });
    }
  });
export type EvaluationFailureCaseIndexItem = z.infer<typeof evaluationFailureCaseIndexItemSchema>;

/** 批次终态汇总（`evaluation_batch_summary.summary` 内容；不含 state / errorCode / DB id / 时间戳）。 */
export const evaluationBatchSummarySchema = z
  .object({
    metrics: evaluationMetricsSchema,
    outcomeCounts: evaluationOutcomeCountsSchema,
    outcomeProportions: evaluationOutcomeProportionsSchema,
    supportSourceCounts: evaluationSupportSourceCountsSchema,
    supportSourceProportions: evaluationSupportSourceProportionsSchema,
    modelHumanAgreement: evaluationModelHumanAgreementSchema,
    fingerprintMismatchCount: countSchema,
    unresolvedArbitrationCount: countSchema,
    insufficientAnnotationCount: countSchema,
    refusal: evaluationRefusalSummarySchema,
    errorTypeCounts: evaluationErrorTypeCountsSchema,
    failureCaseIndex: z.array(evaluationFailureCaseIndexItemSchema),
    evaluatedItems: countSchema,
    failedItems: countSchema,
    totalItems: countSchema,
    versions: evaluationVersionsSchema,
    resultDigest: sha256HexSchema,
  })
  .strict()
  .superRefine((summary, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    if (summary.evaluatedItems + summary.failedItems !== summary.totalItems) {
      addIssue(["totalItems"], "evaluatedItems + failedItems must equal totalItems");
    }

    // 指标 CI 参数必须与 versions.evaluation 一致；sampleSizeItems < minSampleSizeForCi ⇔ insufficient_sample
    const evaluationConfig = summary.versions.evaluation;
    for (const id of EVALUATION_METRIC_IDS) {
      const metric = summary.metrics[id];
      if (metric.confidenceLevel !== evaluationConfig.confidenceLevel) {
        addIssue(
          ["metrics", id, "confidenceLevel"],
          "metric confidenceLevel must equal versions.evaluation.confidenceLevel",
        );
      }
      if (metric.ciMethod !== evaluationConfig.ciMethod) {
        addIssue(
          ["metrics", id, "ciMethod"],
          "metric ciMethod must equal versions.evaluation.ciMethod",
        );
      }
      if (metric.value !== null) {
        const insufficient = metric.sampleSizeItems < evaluationConfig.minSampleSizeForCi;
        if (insufficient && metric.ciNullReason !== "insufficient_sample") {
          addIssue(
            ["metrics", id, "ciNullReason"],
            "sampleSizeItems < minSampleSizeForCi requires ciNullReason=insufficient_sample",
          );
        }
        if (!insufficient && metric.ciNullReason === "insufficient_sample") {
          addIssue(
            ["metrics", id, "ciNullReason"],
            "insufficient_sample is only allowed when sampleSizeItems < minSampleSizeForCi",
          );
        }
      }
    }

    let outcomeSum = 0;
    for (const key of OUTCOMES) {
      outcomeSum += summary.outcomeCounts[key];
      addRatioIssues(
        summary.outcomeCounts[key],
        summary.evaluatedItems,
        summary.outcomeProportions[key],
        ["outcomeProportions", key],
        ctx,
      );
    }
    if (outcomeSum !== summary.evaluatedItems) {
      addIssue(["outcomeCounts"], "outcomeCounts must sum to evaluatedItems");
    }

    const supportUnits = summary.metrics.support_rate.sampleSizeUnits;
    let sourceSum = 0;
    for (const key of EVALUATION_SUPPORT_SOURCES) {
      sourceSum += summary.supportSourceCounts[key];
      addRatioIssues(
        summary.supportSourceCounts[key],
        supportUnits,
        summary.supportSourceProportions[key],
        ["supportSourceProportions", key],
        ctx,
      );
    }
    if (sourceSum !== supportUnits) {
      addIssue(
        ["supportSourceCounts"],
        "supportSourceCounts must sum to metrics.support_rate.sampleSizeUnits",
      );
    }

    const humanGoldCount =
      summary.supportSourceCounts.human_review + summary.supportSourceCounts.arbitration;
    if (summary.modelHumanAgreement.humanGoldCount !== humanGoldCount) {
      addIssue(
        ["modelHumanAgreement", "humanGoldCount"],
        "humanGoldCount must equal human_review + arbitration counts",
      );
    }

    const failureCountByType: Record<string, number> = { ...ZERO_ERROR_TYPE_COUNTS };
    const seenItemIds = new Set<string>();
    summary.failureCaseIndex.forEach((entry, index) => {
      if (seenItemIds.has(entry.itemId)) {
        addIssue(
          ["failureCaseIndex", index, "itemId"],
          "failureCaseIndex must not contain duplicate itemId",
        );
      }
      seenItemIds.add(entry.itemId);
      const prev = summary.failureCaseIndex[index - 1];
      if (
        prev !== undefined &&
        (entry.itemOrder < prev.itemOrder ||
          (entry.itemOrder === prev.itemOrder && entry.itemId <= prev.itemId))
      ) {
        addIssue(
          ["failureCaseIndex", index],
          "failureCaseIndex must be sorted by (itemOrder, itemId) ascending",
        );
      }
      for (const errorType of entry.errorTypes) {
        failureCountByType[errorType] = (failureCountByType[errorType] ?? 0) + 1;
      }
    });
    for (const [errorType, count] of Object.entries(failureCountByType)) {
      const declared = summary.errorTypeCounts[errorType as keyof EvaluationErrorTypeCounts];
      if (declared !== count) {
        addIssue(
          ["errorTypeCounts", errorType],
          "errorTypeCounts must equal failureCaseIndex occurrences",
        );
      }
    }
  });
export type EvaluationBatchSummary = z.infer<typeof evaluationBatchSummarySchema>;
