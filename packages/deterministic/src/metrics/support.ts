/**
 * 支持度人工复核 / 裁决合并、引用对指纹与来源判定（模块 4，REQ-M4-001 F-11 / AC-12）。
 *
 * - `citationPairFingerprint` 唯一实现：
 *   `sha256Hex(canonicalJson({ v: "citation-pair-fingerprint-v1", batchId, itemId, citationPairIndex,
 *   citationId, claimText, quotedText }))`（64 位小写 hex，无前缀）；
 * - 标注 / 裁决记录字段与共享契约 `supportAnnotationRecordSchema` / `supportAdjudicationRecordSchema`
 *   对齐（主键 `id`、`submittedAt` / `adjudicatedAt` 等）；测试 / 端口可直接传入契约对象；
 * - 指纹不匹配当前引用对的标注 / 裁决记录忽略并计 `fingerprintMismatchCount`（不进 `annotatorCount` / 一致率）；
 * - 独立标注人 ≥ 2 且全部一致 → `human_review`；分歧且存在有效裁决（裁决人 ≠ 任一标注人）→ `arbitration`；
 *   分歧无有效裁决 → `unresolvedArbitrationCount += 1` 并回退模型初判；仅 1 名标注人 → `insufficientAnnotationCount += 1`
 *   并回退模型初判；无标注 → `model_prejudgment`；模型初判永不标为人工来源；
 * - 模型—人工一致率只在有效人工金标（`human_review` / `arbitration`）引用对上计算，无有效人工金标时为 `null`。
 *
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

import {
  EVALUATION_SUPPORT_SOURCES,
  type EvaluationAnnotationSummary,
  type EvaluationModelHumanAgreement,
  type EvaluationSupportSourceCounts,
  type EvaluationValidAnnotation,
  type ResolvedSupportSource,
  type SupportAdjudicationRecord,
  type SupportAnnotationRecord,
  type SupportLevel,
} from "@handout/contracts";

import { sha256Hex } from "../citation/sha256.ts";
import { canonicalJson } from "../structure/canonicalize.ts";
import { compareCodePoints } from "../text/code-point.ts";

export const CITATION_PAIR_FINGERPRINT_VERSION = "citation-pair-fingerprint-v1" as const;

export const RESOLVED_SUPPORT_SOURCES = EVALUATION_SUPPORT_SOURCES;
export type { ResolvedSupportSource };

export interface CitationPairFingerprintInput {
  batchId: string;
  itemId: string;
  citationPairIndex: number;
  citationId: string;
  claimText: string;
  quotedText: string;
}

/** 引用对指纹：`sha256Hex(canonicalJson({ v, batchId, itemId, citationPairIndex, citationId, claimText, quotedText }))`。 */
export function citationPairFingerprint(input: CitationPairFingerprintInput): string {
  return sha256Hex(
    canonicalJson({
      v: CITATION_PAIR_FINGERPRINT_VERSION,
      batchId: input.batchId,
      itemId: input.itemId,
      citationPairIndex: input.citationPairIndex,
      citationId: input.citationId,
      claimText: input.claimText,
      quotedText: input.quotedText,
    }),
  );
}

/** 标注记录输入：与共享读取契约 `supportAnnotationRecordSchema` 对应字段对齐（`id` 为主键）。 */
export type SupportAnnotationRecordInput = Pick<
  SupportAnnotationRecord,
  "id" | "annotatorId" | "supportLevel" | "submittedAt" | "citationPairFingerprint"
>;

/** 裁决记录输入：与共享读取契约 `supportAdjudicationRecordSchema` 对应字段对齐（`id` 为主键）。 */
export type SupportAdjudicationRecordInput = Pick<
  SupportAdjudicationRecord,
  "id" | "adjudicatorId" | "supportLevel" | "reason" | "adjudicatedAt" | "citationPairFingerprint"
>;

export interface CitationPairSupportInput {
  citationPairIndex: number;
  citationId: string;
  claimText: string;
  quotedText: string;
  modelSupportLevel: SupportLevel;
  annotations?: readonly SupportAnnotationRecordInput[];
  adjudications?: readonly SupportAdjudicationRecordInput[];
}

export interface ResolveSupportJudgmentsInput {
  batchId: string;
  itemId: string;
  citationPairs: readonly CitationPairSupportInput[];
}

export type ValidSupportAnnotation = EvaluationValidAnnotation;
export type SupportSourceCounts = EvaluationSupportSourceCounts;

export interface ResolvedSupportPair {
  citationPairIndex: number;
  citationId: string;
  citationPairFingerprint: string;
  modelSupportLevel: SupportLevel;
  resolvedSupportLevel: SupportLevel;
  resolvedSource: ResolvedSupportSource;
  annotationSummary: EvaluationAnnotationSummary;
  unresolvedArbitration: boolean;
  insufficientAnnotation: boolean;
}

export interface ResolveSupportJudgmentsResult {
  pairs: ResolvedSupportPair[];
  unresolvedArbitrationCount: number;
  insufficientAnnotationCount: number;
  fingerprintMismatchCount: number;
  sourceCounts: SupportSourceCounts;
  modelHumanAgreement: EvaluationModelHumanAgreement;
}

function compareTimedFields(
  leftId: string,
  leftTime: string,
  rightId: string,
  rightTime: string,
): number {
  if (leftTime !== rightTime) {
    return leftTime < rightTime ? -1 : 1;
  }
  return compareCodePoints(leftId, rightId);
}

function emptySupportSourceCounts(): SupportSourceCounts {
  return {
    model_prejudgment: 0,
    human_review: 0,
    arbitration: 0,
  };
}

function resolveOnePair(
  batchId: string,
  itemId: string,
  citationPair: CitationPairSupportInput,
): ResolvedSupportPair {
  const expectedFingerprint = citationPairFingerprint({
    batchId,
    itemId,
    citationPairIndex: citationPair.citationPairIndex,
    citationId: citationPair.citationId,
    claimText: citationPair.claimText,
    quotedText: citationPair.quotedText,
  });
  const annotations = citationPair.annotations ?? [];
  const adjudications = citationPair.adjudications ?? [];

  const matchedAnnotations = annotations.filter(
    (annotation) => annotation.citationPairFingerprint === expectedFingerprint,
  );
  const matchedAdjudications = adjudications.filter(
    (adjudication) => adjudication.citationPairFingerprint === expectedFingerprint,
  );
  const fingerprintMismatchCount =
    annotations.length -
    matchedAnnotations.length +
    (adjudications.length - matchedAdjudications.length);

  // 按 annotatorId 去重取最新（submittedAt 升序，时间相同按 id 词典序确定）。
  const latestByAnnotator = new Map<string, SupportAnnotationRecordInput>();
  const sortedAnnotations = matchedAnnotations.toSorted((left, right) =>
    compareTimedFields(left.id, left.submittedAt, right.id, right.submittedAt),
  );
  for (const annotation of sortedAnnotations) {
    latestByAnnotator.set(annotation.annotatorId, annotation);
  }
  const validAnnotations: ValidSupportAnnotation[] = [...latestByAnnotator.values()]
    .map((annotation) => ({
      id: annotation.id,
      annotatorId: annotation.annotatorId,
      supportLevel: annotation.supportLevel,
      submittedAt: annotation.submittedAt,
    }))
    .toSorted((left, right) => compareCodePoints(left.annotatorId, right.annotatorId));
  const annotatorCount = validAnnotations.length;

  let resolvedSupportLevel: SupportLevel = citationPair.modelSupportLevel;
  let resolvedSource: ResolvedSupportSource = "model_prejudgment";
  let unresolvedArbitration = false;
  const insufficientAnnotation = annotatorCount === 1;
  let adjudicated = false;
  let adjudicationLevel: SupportLevel | null = null;

  if (annotatorCount >= 2) {
    const levels = validAnnotations.map((annotation) => annotation.supportLevel);
    const firstLevel = levels[0] as SupportLevel;
    const unanimous = levels.every((level) => level === firstLevel);
    if (unanimous) {
      resolvedSupportLevel = firstLevel;
      resolvedSource = "human_review";
    } else {
      const annotatorIds = new Set(validAnnotations.map((annotation) => annotation.annotatorId));
      const validAdjudications = matchedAdjudications
        .filter((adjudication) => !annotatorIds.has(adjudication.adjudicatorId))
        .toSorted((left, right) =>
          compareTimedFields(left.id, left.adjudicatedAt, right.id, right.adjudicatedAt),
        );
      const selectedAdjudication = validAdjudications[validAdjudications.length - 1];
      if (selectedAdjudication !== undefined) {
        resolvedSupportLevel = selectedAdjudication.supportLevel;
        resolvedSource = "arbitration";
        adjudicated = true;
        adjudicationLevel = selectedAdjudication.supportLevel;
      } else {
        unresolvedArbitration = true;
      }
    }
  }

  return {
    citationPairIndex: citationPair.citationPairIndex,
    citationId: citationPair.citationId,
    citationPairFingerprint: expectedFingerprint,
    modelSupportLevel: citationPair.modelSupportLevel,
    resolvedSupportLevel,
    resolvedSource,
    annotationSummary: {
      annotatorCount,
      validAnnotations,
      fingerprintMismatchCount,
      adjudicated,
      adjudicationLevel,
    },
    unresolvedArbitration,
    insufficientAnnotation,
  };
}

export interface ResolvedSupportView {
  modelSupportLevel: SupportLevel;
  resolvedSupportLevel: SupportLevel;
  resolvedSource: ResolvedSupportSource;
}

export interface ResolvedSupportSummary {
  sourceCounts: SupportSourceCounts;
  modelHumanAgreement: EvaluationModelHumanAgreement;
}

/** 汇总支持度来源计数与模型—人工一致率（有效人工金标对 = 非 `model_prejudgment`）。 */
export function summarizeResolvedSupport(
  pairs: readonly ResolvedSupportView[],
): ResolvedSupportSummary {
  const sourceCounts = emptySupportSourceCounts();
  let humanGoldCount = 0;
  let agreementCount = 0;
  for (const pair of pairs) {
    sourceCounts[pair.resolvedSource] += 1;
    if (pair.resolvedSource !== "model_prejudgment") {
      humanGoldCount += 1;
      if (pair.modelSupportLevel === pair.resolvedSupportLevel) {
        agreementCount += 1;
      }
    }
  }
  return {
    sourceCounts,
    modelHumanAgreement: {
      agreementCount,
      humanGoldCount,
      agreementRate: humanGoldCount === 0 ? null : agreementCount / humanGoldCount,
    },
  };
}

/** 合并支持度模型初判与人工标注 / 裁决（逐题引用对集合）。 */
export function resolveSupportJudgments(
  input: ResolveSupportJudgmentsInput,
): ResolveSupportJudgmentsResult {
  const sortedPairs = input.citationPairs.toSorted(
    (left, right) => left.citationPairIndex - right.citationPairIndex,
  );
  const pairs = sortedPairs.map((pair) => resolveOnePair(input.batchId, input.itemId, pair));

  let unresolvedArbitrationCount = 0;
  let insufficientAnnotationCount = 0;
  let fingerprintMismatchCount = 0;
  for (const pair of pairs) {
    if (pair.unresolvedArbitration) {
      unresolvedArbitrationCount += 1;
    }
    if (pair.insufficientAnnotation) {
      insufficientAnnotationCount += 1;
    }
    fingerprintMismatchCount += pair.annotationSummary.fingerprintMismatchCount;
  }
  const { sourceCounts, modelHumanAgreement } = summarizeResolvedSupport(pairs);

  return {
    pairs,
    unresolvedArbitrationCount,
    insufficientAnnotationCount,
    fingerprintMismatchCount,
    sourceCounts,
    modelHumanAgreement,
  };
}

export interface AnnotationStats {
  unresolvedArbitrationCount: number;
  insufficientAnnotationCount: number;
  fingerprintMismatchCount: number;
}

/** 汇总逐题支持度解析结果的标注统计计数。 */
export function aggregateAnnotationStats(
  results: readonly ResolveSupportJudgmentsResult[],
): AnnotationStats {
  let unresolvedArbitrationCount = 0;
  let insufficientAnnotationCount = 0;
  let fingerprintMismatchCount = 0;
  for (const result of results) {
    unresolvedArbitrationCount += result.unresolvedArbitrationCount;
    insufficientAnnotationCount += result.insufficientAnnotationCount;
    fingerprintMismatchCount += result.fingerprintMismatchCount;
  }
  return { unresolvedArbitrationCount, insufficientAnnotationCount, fingerprintMismatchCount };
}
