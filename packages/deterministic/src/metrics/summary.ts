/**
 * 评测批次汇总与结果摘要 `resultDigest`（模块 4，REQ-M4-001 F-17 / F-28 / AC-19 / AC-28）。
 *
 * - `assembleBatchSummary` 输出与契约 `evaluationBatchSummarySchema` 严格一致：
 *   9 项指标（含样本量 / bootstrap CI）、outcome 计数与占比、支持度来源计数与占比、
 *   模型—人工一致率（`{ agreementCount, humanGoldCount, agreementRate }`）、顶层标注计数、
 *   未覆盖题拒答统计、5 类错误计数与失败案例索引、`evaluatedItems / failedItems / totalItems`、
 *   版本记录与 `resultDigest`；
 * - `resultDigest = sha256Hex(canonicalJson({ v: "evaluation-result-digest-v1", items: 按 (itemOrder, itemId)
 *   排序的逐题确定性投影, summary: 去 resultDigest / 时间戳 / DB id / batchId 等非确定字段的汇总 }))`；
 * - 排除 `batchId`、各表 `id`、`qaRecordId`、`validationRecordId`、`requestId`、
 *   `createdAt / startedAt / completedAt / updatedAt`；两个独立批次同输入下 digest 相等，可独立复算。
 *
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

import type {
  ErrorType,
  EvaluationBatchSummary,
  EvaluationCiMethod,
  EvaluationErrorTypeCounts,
  EvaluationFailureCaseIndexItem,
  EvaluationMetricResult,
  EvaluationModelHumanAgreement,
  EvaluationOutcomeCounts,
  EvaluationOutcomeProportions,
  EvaluationRefusalSummary,
  EvaluationSupportSourceCounts,
  EvaluationSupportSourceProportions,
  EvaluationVersions,
  Outcome,
  QuestionType,
  SupportLevel,
} from "@handout/contracts";

import { sha256Hex } from "../citation/sha256.ts";
import { canonicalJson } from "../structure/canonicalize.ts";
import { compareCodePoints } from "../text/code-point.ts";
import {
  classifyItemErrors,
  summarizeErrorTypes,
  type ItemErrorClassification,
} from "./attribution.ts";
import { bootstrapCi, type EvaluationCiConfig, type MetricValueWithCi } from "./bootstrap.ts";
import {
  METRIC_IDS,
  compareMetricItems,
  computeMetricComputations,
  type EvaluationMetricId,
  type MetricItemInput,
} from "./indicators.ts";
import { summarizeOutcomes } from "./outcomes.ts";
import { computeRefusal, isRefusalCorrect } from "./refusal.ts";
import {
  summarizeResolvedSupport,
  type AnnotationStats,
  type ResolvedSupportSource,
} from "./support.ts";

export type {
  EvaluationBatchSummary,
  EvaluationFailureCaseIndexItem,
  EvaluationRefusalSummary,
  EvaluationVersions,
};

export const RESULT_DIGEST_VERSION = "evaluation-result-digest-v1" as const;

export interface SummaryCitationPairInput {
  citationPairIndex: number;
  citationId: string;
  goldHit: boolean;
  coveredAnchorIndices: readonly number[];
  modelSupportLevel: SupportLevel;
  resolvedSupportLevel: SupportLevel;
  resolvedSource: ResolvedSupportSource;
}

export interface SummaryAssertionInput {
  assertionIndex: number;
  grounded: boolean;
}

export interface SummaryGoldAnchorInput {
  anchorIndex: number;
  chunkIds: readonly string[];
}

export interface SummaryItemInput {
  itemId: string;
  itemOrder: number;
  questionType: QuestionType;
  outcome: Outcome;
  goldAnchors: readonly SummaryGoldAnchorInput[];
  topKChunkIds: readonly string[];
  citationPairs: readonly SummaryCitationPairInput[];
  assertions: readonly SummaryAssertionInput[];
  pageMismatch: boolean;
  pageMismatchAttempts?: readonly number[];
}

export interface AssembleBatchSummaryInput {
  items: readonly SummaryItemInput[];
  evaluationConfig: EvaluationCiConfig;
  annotationStats?: Partial<AnnotationStats>;
  versions: EvaluationVersions;
  failedItemCount: number;
  totalItemCount: number;
}

export interface EvaluationDigestItemProjection {
  itemId: string;
  itemOrder: number;
  questionType: QuestionType;
  outcome: Outcome;
  goldAnchors: { anchorIndex: number; chunkIds: string[] }[];
  topKChunkIds: string[];
  citationPairs: {
    citationPairIndex: number;
    citationId: string;
    goldHit: boolean;
    coveredAnchorIndices: number[];
    modelSupportLevel: SupportLevel;
    resolvedSupportLevel: SupportLevel;
    resolvedSource: ResolvedSupportSource;
  }[];
  assertions: { assertionIndex: number; grounded: boolean }[];
  errorTypes: ErrorType[];
  refusalCorrect: boolean;
}

const NON_DETERMINISTIC_KEYS: ReadonlySet<string> = new Set([
  "batchId",
  "resultDigest",
  "id",
  "evaluationResultId",
  "qaRecordId",
  "validationRecordId",
  "requestId",
  "createdAt",
  "startedAt",
  "completedAt",
  "updatedAt",
  "submittedAt",
  "adjudicatedAt",
]);

function stripNonDeterministicKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripNonDeterministicKeys(item));
  }
  if (value !== null && typeof value === "object") {
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      return value;
    }
    const record = value as Record<string, unknown>;
    const sanitized: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(record)) {
      if (NON_DETERMINISTIC_KEYS.has(key) || entry === undefined) {
        continue;
      }
      sanitized[key] = stripNonDeterministicKeys(entry);
    }
    return sanitized;
  }
  return value;
}

function sortedUniqueNumbers(values: Iterable<number>): number[] {
  return [...new Set(values)].toSorted((left, right) => left - right);
}

function uniqueChunkIds(chunkIds: Iterable<string>): string[] {
  return [...new Set(chunkIds)].toSorted(compareCodePoints);
}

function ratio(count: number, total: number): number | null {
  return total === 0 ? null : count / total;
}

/** 把单个题项投影为 `resultDigest` 的确定性逐题投影（不含 id / 时间戳 / 原文）。 */
export function projectSummaryItem(
  item: SummaryItemInput,
  errorTypes: readonly ErrorType[],
): EvaluationDigestItemProjection {
  const goldAnchors = item.goldAnchors
    .map((anchor) => ({
      anchorIndex: anchor.anchorIndex,
      chunkIds: uniqueChunkIds(anchor.chunkIds),
    }))
    .toSorted((left, right) => left.anchorIndex - right.anchorIndex);
  const citationPairs = item.citationPairs
    .map((pair) => ({
      citationPairIndex: pair.citationPairIndex,
      citationId: pair.citationId,
      goldHit: pair.goldHit,
      coveredAnchorIndices: sortedUniqueNumbers(pair.coveredAnchorIndices),
      modelSupportLevel: pair.modelSupportLevel,
      resolvedSupportLevel: pair.resolvedSupportLevel,
      resolvedSource: pair.resolvedSource,
    }))
    .toSorted((left, right) => left.citationPairIndex - right.citationPairIndex);
  const assertions = item.assertions
    .map((assertion) => ({
      assertionIndex: assertion.assertionIndex,
      grounded: assertion.grounded,
    }))
    .toSorted((left, right) => left.assertionIndex - right.assertionIndex);
  return {
    itemId: item.itemId,
    itemOrder: item.itemOrder,
    questionType: item.questionType,
    outcome: item.outcome,
    goldAnchors,
    topKChunkIds: [...item.topKChunkIds],
    citationPairs,
    assertions,
    errorTypes: [...errorTypes],
    refusalCorrect: isRefusalCorrect(item),
  };
}

/**
 * 计算 `resultDigest`：对排序后的逐题确定性投影与去掉非确定字段的汇总做 canonicalJson + SHA-256。
 */
export function computeResultDigest(input: {
  items: readonly EvaluationDigestItemProjection[];
  summary: unknown;
}): string {
  const sortedItems = input.items.toSorted(compareMetricItems);
  const preimage = {
    v: RESULT_DIGEST_VERSION,
    items: sortedItems,
    summary: stripNonDeterministicKeys(input.summary),
  };
  return sha256Hex(canonicalJson(preimage));
}

function toMetricItemInput(item: SummaryItemInput): MetricItemInput {
  return {
    itemId: item.itemId,
    itemOrder: item.itemOrder,
    citationPairs: item.citationPairs,
    goldAnchorCount: item.goldAnchors.length,
    goldChunkIds: [...new Set(item.goldAnchors.flatMap((anchor) => anchor.chunkIds))],
    topKChunkIds: item.topKChunkIds,
    assertions: item.assertions,
  };
}

function buildFailureCaseIndex(
  items: readonly SummaryItemInput[],
  classifications: readonly ItemErrorClassification[],
): EvaluationFailureCaseIndexItem[] {
  return items.flatMap((item, index) => {
    const classification = classifications[index];
    if (classification === undefined || classification.errorTypes.length === 0) {
      return [];
    }
    const citationPairIndices = new Set<number>();
    const anchorIndices = new Set<number>();
    for (const evidence of classification.evidence) {
      if (evidence.citationPairIndex !== undefined) {
        citationPairIndices.add(evidence.citationPairIndex);
      }
      if (evidence.anchorIndex !== undefined) {
        anchorIndices.add(evidence.anchorIndex);
      }
    }
    return [
      {
        itemId: item.itemId,
        itemOrder: item.itemOrder,
        questionType: item.questionType,
        outcome: item.outcome,
        errorTypes: [...classification.errorTypes],
        citationPairIndices: sortedUniqueNumbers(citationPairIndices),
        anchorIndices: sortedUniqueNumbers(anchorIndices),
      },
    ];
  });
}

/**
 * 组装批次终态汇总（输出与契约 `evaluationBatchSummarySchema` 严格一致）。
 */
export function assembleBatchSummary(input: AssembleBatchSummaryInput): EvaluationBatchSummary {
  const sortedItems = input.items.toSorted(compareMetricItems);
  const evaluatedItems = sortedItems.length;
  if (evaluatedItems + input.failedItemCount !== input.totalItemCount) {
    throw new RangeError(
      "assembleBatchSummary: evaluatedItems + failedItems must equal totalItems",
    );
  }

  const metricItems = sortedItems.map(toMetricItemInput);
  const computations = computeMetricComputations(metricItems);
  const metrics = {} as Record<EvaluationMetricId, MetricValueWithCi>;
  for (const metricId of METRIC_IDS) {
    const computation = computations[metricId];
    metrics[metricId] = bootstrapCi({
      metricId,
      clusters: computation.clusters,
      point: computation.point,
      config: input.evaluationConfig,
    });
  }

  const outcomeCounts: EvaluationOutcomeCounts = summarizeOutcomes(
    sortedItems.map((item) => item.outcome),
  );
  const outcomeProportions: EvaluationOutcomeProportions = {
    answered: ratio(outcomeCounts.answered, evaluatedItems),
    no_retrieval: ratio(outcomeCounts.no_retrieval, evaluatedItems),
    citation_check_failed: ratio(outcomeCounts.citation_check_failed, evaluatedItems),
    model_judged_not_covered: ratio(outcomeCounts.model_judged_not_covered, evaluatedItems),
  };

  const {
    sourceCounts,
    modelHumanAgreement,
  }: {
    sourceCounts: EvaluationSupportSourceCounts;
    modelHumanAgreement: EvaluationModelHumanAgreement;
  } = summarizeResolvedSupport(sortedItems.flatMap((item) => item.citationPairs));
  const supportUnits = metrics.support_rate.sampleSizeUnits;
  const supportSourceProportions: EvaluationSupportSourceProportions = {
    model_prejudgment: ratio(sourceCounts.model_prejudgment, supportUnits),
    human_review: ratio(sourceCounts.human_review, supportUnits),
    arbitration: ratio(sourceCounts.arbitration, supportUnits),
  };

  const refusal: EvaluationRefusalSummary = computeRefusal(sortedItems);
  const classifications = sortedItems.map((item) =>
    classifyItemErrors({
      itemId: item.itemId,
      questionType: item.questionType,
      outcome: item.outcome,
      goldAnchors: item.goldAnchors,
      topKChunkIds: item.topKChunkIds,
      citationPairs: item.citationPairs,
      pageMismatch: item.pageMismatch,
      pageMismatchAttempts: item.pageMismatchAttempts,
    }),
  );
  const errorTypeCounts: EvaluationErrorTypeCounts = summarizeErrorTypes(classifications);
  const failureCaseIndex = buildFailureCaseIndex(sortedItems, classifications);

  const summaryWithoutDigest: Omit<EvaluationBatchSummary, "resultDigest"> = {
    metrics: metrics as EvaluationBatchSummary["metrics"],
    outcomeCounts,
    outcomeProportions,
    supportSourceCounts: sourceCounts,
    supportSourceProportions,
    modelHumanAgreement,
    fingerprintMismatchCount: input.annotationStats?.fingerprintMismatchCount ?? 0,
    unresolvedArbitrationCount: input.annotationStats?.unresolvedArbitrationCount ?? 0,
    insufficientAnnotationCount: input.annotationStats?.insufficientAnnotationCount ?? 0,
    refusal,
    errorTypeCounts,
    failureCaseIndex,
    evaluatedItems,
    failedItems: input.failedItemCount,
    totalItems: input.totalItemCount,
    versions: input.versions,
  };

  const projections = sortedItems.map((item, index) => {
    const classification = classifications[index];
    return projectSummaryItem(item, classification?.errorTypes ?? []);
  });
  const resultDigest = computeResultDigest({
    items: projections,
    summary: summaryWithoutDigest,
  });

  return { ...summaryWithoutDigest, resultDigest };
}

/** 指标 CI 方法类型别名（供调用方从本模块导入时保持显式类型）。 */
export type { EvaluationCiMethod, EvaluationMetricResult };
