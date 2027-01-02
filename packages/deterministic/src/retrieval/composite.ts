/**
 * 综合排序（相似度 + 章节邻近性）—— 纯确定性实现。
 *
 * `compositeScore = alpha × simNorm + beta × proximity`；
 * - `simNorm`：对截断后的 `fusionTopN` 切片（实际进入综合排序的候选集）内 `rrfScore` 做 min-max 归一化；
 *   切片内分值全相同（含仅 1 条）取 1；
 * - `proximity`：候选相对融合第 1 名（锚点）的章节邻近性，仅使用稳定结构节点 id
 *   （`chapterId` / `sectionId` / `subsectionId`，可空），不使用标题文本：
 *   同小节 1.0 / 同节不同小节 0.7 / 同章不同节 0.4 / 不同章 0.1；
 * - 缺失降档：`subsectionId` 任一方缺失不能判同小节（降到同节 / 同章 / 异章）；
 *   `sectionId` 任一方缺失不能判同节（降到同章 / 异章）；`chapterId` 任一方缺失 → 0.1；
 * - tie-break：compositeScore 降序 → rrfScore 降序 → chunkId 字典序。
 */

import { compareChunkId, type RrfCandidate, type RrfRanks } from "./rrf.ts";

export interface StructureNodeIds {
  chapterId?: string | null;
  sectionId?: string | null;
  subsectionId?: string | null;
}

export interface ChunkStructure extends StructureNodeIds {
  chunkId: string;
}

export interface ComposeRankingInput {
  fused: readonly RrfCandidate[];
  chunks: readonly ChunkStructure[];
  alpha: number;
  beta: number;
  fusionTopN: number;
}

export interface RankedCandidate {
  chunkId: string;
  rrfScore: number;
  ranks: RrfRanks;
  simNorm: number;
  proximity: number;
  compositeScore: number;
}

export const PROXIMITY_SAME_SUBSECTION = 1.0;
export const PROXIMITY_SAME_SECTION = 0.7;
export const PROXIMITY_SAME_CHAPTER = 0.4;
export const PROXIMITY_DIFFERENT_CHAPTER = 0.1;

function present(value: string | null | undefined): value is string {
  return typeof value === "string" && value.length > 0;
}

/** 章节邻近性：基于稳定结构节点 id 比较，缺失按降档口径处理。 */
export function computeProximity(
  anchor: StructureNodeIds | undefined,
  candidate: StructureNodeIds | undefined,
): number {
  if (anchor === undefined || candidate === undefined) {
    return PROXIMITY_DIFFERENT_CHAPTER;
  }
  const bothSubsection =
    present(anchor.subsectionId) &&
    present(candidate.subsectionId) &&
    anchor.subsectionId === candidate.subsectionId;
  const bothSection =
    present(anchor.sectionId) &&
    present(candidate.sectionId) &&
    anchor.sectionId === candidate.sectionId;
  const bothChapter =
    present(anchor.chapterId) &&
    present(candidate.chapterId) &&
    anchor.chapterId === candidate.chapterId;

  if (bothSubsection) {
    return PROXIMITY_SAME_SUBSECTION;
  }
  if (bothSection) {
    return PROXIMITY_SAME_SECTION;
  }
  if (bothChapter) {
    return PROXIMITY_SAME_CHAPTER;
  }
  return PROXIMITY_DIFFERENT_CHAPTER;
}

export function composeRanking(input: ComposeRankingInput): RankedCandidate[] {
  if (!Number.isInteger(input.fusionTopN) || input.fusionTopN < 0) {
    throw new RangeError(
      `composeRanking: fusionTopN must be a non-negative integer, got ${String(input.fusionTopN)}`,
    );
  }
  const slice = input.fused.slice(0, input.fusionTopN);
  if (slice.length === 0) {
    return [];
  }

  // 首个出现的 chunk 元数据为准（同一 chunkId 重复时确定性取第一个）。
  const chunkById = new Map<string, ChunkStructure>();
  for (const chunk of input.chunks) {
    if (!chunkById.has(chunk.chunkId)) {
      chunkById.set(chunk.chunkId, chunk);
    }
  }

  let minScore = Number.POSITIVE_INFINITY;
  let maxScore = Number.NEGATIVE_INFINITY;
  for (const candidate of slice) {
    if (candidate.rrfScore < minScore) {
      minScore = candidate.rrfScore;
    }
    if (candidate.rrfScore > maxScore) {
      maxScore = candidate.rrfScore;
    }
  }
  const span = maxScore - minScore;

  const anchor = chunkById.get(slice[0]?.chunkId ?? "");

  const ranked: RankedCandidate[] = slice.map((candidate) => {
    const simNorm = maxScore === minScore ? 1 : (candidate.rrfScore - minScore) / span;
    const proximity = computeProximity(anchor, chunkById.get(candidate.chunkId));
    const compositeScore = input.alpha * simNorm + input.beta * proximity;
    const ranks: RrfRanks = { ...candidate.ranks };
    return {
      chunkId: candidate.chunkId,
      rrfScore: candidate.rrfScore,
      ranks,
      simNorm,
      proximity,
      compositeScore,
    };
  });

  ranked.sort((left, right) => {
    if (left.compositeScore !== right.compositeScore) {
      return right.compositeScore - left.compositeScore;
    }
    if (left.rrfScore !== right.rrfScore) {
      return right.rrfScore - left.rrfScore;
    }
    return compareChunkId(left.chunkId, right.chunkId);
  });

  return ranked;
}
