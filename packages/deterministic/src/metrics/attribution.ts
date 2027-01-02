/**
 * 5 类错误归因（模块 4，REQ-M4-001 F-15 / AC-17）。
 *
 * 规则（全部复用金标映射与既有记录，不依赖模型判定）：
 * 1. `evidence_not_retrieved`：`|G_i| > 0` 且 `GChunk_i` 与 top-K 检索结果无交集；
 * 2. `retrieved_not_cited`：`GChunk_i` 与 top-K 有交集，但无任何保留引用对覆盖任一金标锚点；
 * 3. `wrong_page_citation`：在线校验记录（V1 / V2 全部尝试）或评测复核存在 `pageMatches = false` / `cited_page_mismatch`；
 * 4. `cited_chunk_does_not_support`：存在保留引用对 `resolvedSupportLevel = "not_supported"`
 *    （`partially_supported` 不计入，单列部分支持率）；
 * 5. `answer_omits_evidence`：存在至少一条金标锚点被保留引用覆盖，且存在至少一条其他金标锚点未被覆盖、
 *    但其金标片段出现在 top-K 中。
 *
 * 证据只记录定位字段（题项 ID / 引用对序号 / 锚点序号 / 校验尝试序号），不记录原文。
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

import {
  errorTypeSchema,
  type ErrorType,
  type EvaluationErrorTypeCounts,
  type Outcome,
  type QuestionType,
  type SupportLevel,
} from "@handout/contracts";

/** 归因类型固定输出顺序（与契约 `errorTypeSchema` 枚举同源）。 */
export const ATTRIBUTION_ERROR_TYPES = errorTypeSchema.options;

export interface AttributionAnchorInput {
  anchorIndex: number;
  /** 该锚点映射到的批次片段 ID 集合（`GChunk_i` 中属于该锚点的部分）。 */
  chunkIds: readonly string[];
}

export interface AttributionCitationPairInput {
  citationPairIndex: number;
  /** 该引用对覆盖的金标锚点序号。 */
  coveredAnchorIndices: readonly number[];
  resolvedSupportLevel: SupportLevel;
}

export interface ItemAttributionInput {
  itemId: string;
  questionType: QuestionType;
  outcome: Outcome;
  goldAnchors: readonly AttributionAnchorInput[];
  /** 重放问答记录 top-K 检索结果（按名次升序）。 */
  topKChunkIds: readonly string[];
  citationPairs: readonly AttributionCitationPairInput[];
  /** 该题在线校验记录（含 V1 / V2 尝试）或评测复核是否存在页码不符。 */
  pageMismatch: boolean;
  /** 页码不符的校验尝试序号（如 V1 / V2），用于证据引用。 */
  pageMismatchAttempts?: readonly number[];
}

export interface ErrorEvidence {
  errorType: ErrorType;
  itemId: string;
  citationPairIndex?: number;
  anchorIndex?: number;
  attemptIndex?: number;
}

export interface ItemErrorClassification {
  itemId: string;
  questionType: QuestionType;
  outcome: Outcome;
  errorTypes: ErrorType[];
  evidence: ErrorEvidence[];
}

/** 对单个成功评测题项执行 5 类错误归因（可多标，按固定顺序输出）。 */
export function classifyItemErrors(input: ItemAttributionInput): ItemErrorClassification {
  const topKSet = new Set(input.topKChunkIds);
  const anchorHitsTopK = (anchor: AttributionAnchorInput): boolean =>
    anchor.chunkIds.some((chunkId) => topKSet.has(chunkId));

  const anyGoldRetrieved = input.goldAnchors.some(anchorHitsTopK);
  const coveredAnchorSet = new Set<number>();
  for (const pair of input.citationPairs) {
    for (const anchorIndex of pair.coveredAnchorIndices) {
      coveredAnchorSet.add(anchorIndex);
    }
  }
  const anyCovered = coveredAnchorSet.size > 0;

  const errorTypes: ErrorType[] = [];
  const evidence: ErrorEvidence[] = [];
  const addError = (errorType: ErrorType, items: Omit<ErrorEvidence, "errorType" | "itemId">[]) => {
    errorTypes.push(errorType);
    if (items.length === 0) {
      evidence.push({ errorType, itemId: input.itemId });
      return;
    }
    for (const item of items) {
      evidence.push({ errorType, itemId: input.itemId, ...item });
    }
  };

  // 1. evidence_not_retrieved
  if (input.goldAnchors.length > 0 && !anyGoldRetrieved) {
    addError("evidence_not_retrieved", []);
  }

  // 2. retrieved_not_cited
  if (anyGoldRetrieved && !anyCovered) {
    addError("retrieved_not_cited", []);
  }

  // 3. wrong_page_citation
  if (input.pageMismatch) {
    const attempts =
      input.pageMismatchAttempts !== undefined && input.pageMismatchAttempts.length > 0
        ? input.pageMismatchAttempts
        : [undefined];
    addError(
      "wrong_page_citation",
      attempts.map((attemptIndex) => (attemptIndex === undefined ? {} : { attemptIndex })),
    );
  }

  // 4. cited_chunk_does_not_support（partially_supported 不触发）
  const unsupportedPairs = input.citationPairs
    .filter((pair) => pair.resolvedSupportLevel === "not_supported")
    .toSorted((left, right) => left.citationPairIndex - right.citationPairIndex);
  if (unsupportedPairs.length > 0) {
    addError(
      "cited_chunk_does_not_support",
      unsupportedPairs.map((pair) => ({ citationPairIndex: pair.citationPairIndex })),
    );
  }

  // 5. answer_omits_evidence
  if (anyCovered) {
    const omittedRetrievedAnchors = input.goldAnchors
      .filter((anchor) => !coveredAnchorSet.has(anchor.anchorIndex) && anchorHitsTopK(anchor))
      .toSorted((left, right) => left.anchorIndex - right.anchorIndex);
    if (omittedRetrievedAnchors.length > 0) {
      addError(
        "answer_omits_evidence",
        omittedRetrievedAnchors.map((anchor) => ({ anchorIndex: anchor.anchorIndex })),
      );
    }
  }

  return {
    itemId: input.itemId,
    questionType: input.questionType,
    outcome: input.outcome,
    errorTypes,
    evidence,
  };
}

export type ErrorTypeCounts = EvaluationErrorTypeCounts;

/** 汇总 5 类错误计数（键顺序稳定，含全部 5 类）。 */
export function summarizeErrorTypes(
  classifications: readonly { errorTypes: readonly ErrorType[] }[],
): ErrorTypeCounts {
  const counts = Object.fromEntries(
    ATTRIBUTION_ERROR_TYPES.map((errorType) => [errorType, 0]),
  ) as ErrorTypeCounts;
  for (const classification of classifications) {
    for (const errorType of classification.errorTypes) {
      counts[errorType] += 1;
    }
  }
  return counts;
}
