/**
 * RRF（Reciprocal Rank Fusion）融合 —— 纯确定性实现。
 *
 * 公式：`rrfScore(c) = Σ_{通道 i 命中 c} 1 / (rrfK + rank_i(c))`；
 * 通道固定顺序 vector → fts（浮点求值顺序固定）；每路名次 1-based；
 * tie-break：rrfScore 降序 → 最佳名次（各命中通道 rank 最小值）升序 → chunkId 字典序（码点比较）。
 */

export interface ChannelCandidate {
  chunkId: string;
  /** 1-based 名次（由 RPC 给出）。 */
  rank: number;
  score: number;
}

export interface RrfRanks {
  vector?: number;
  fts?: number;
}

export interface RrfCandidate {
  chunkId: string;
  rrfScore: number;
  ranks: RrfRanks;
}

export interface RrfFuseInput {
  vector: readonly ChannelCandidate[];
  fts: readonly ChannelCandidate[];
  rrfK: number;
  /** 可选：融合后按 rrfScore 降序截取前 fusionTopN 项（进入综合排序的候选集）。 */
  fusionTopN?: number;
}

/** 码点字典序比较（不依赖 locale / 时钟 / 运行环境）。 */
export function compareChunkId(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function collectChannelRanks(
  channelName: "vector" | "fts",
  candidates: readonly ChannelCandidate[],
  collected: Map<string, { ranks: RrfRanks; bestRank: number }>,
): void {
  // 同一通道内重复 chunkId 时取最小（最佳）名次，结果与输入顺序无关。
  const bestByChunk = new Map<string, number>();
  for (const candidate of candidates) {
    if (!Number.isInteger(candidate.rank) || candidate.rank < 1) {
      throw new RangeError(
        `rrfFuse: ${channelName} rank must be a positive integer, got ${String(candidate.rank)} for ${candidate.chunkId}`,
      );
    }
    const existing = bestByChunk.get(candidate.chunkId);
    if (existing === undefined || candidate.rank < existing) {
      bestByChunk.set(candidate.chunkId, candidate.rank);
    }
  }
  for (const [chunkId, rank] of bestByChunk) {
    const entry = collected.get(chunkId);
    if (entry === undefined) {
      collected.set(chunkId, { ranks: { [channelName]: rank }, bestRank: rank });
    } else {
      entry.ranks[channelName] = rank;
      entry.bestRank = Math.min(entry.bestRank, rank);
    }
  }
}

export function rrfFuse(input: RrfFuseInput): RrfCandidate[] {
  const { rrfK } = input;
  if (!Number.isFinite(rrfK) || rrfK <= 0) {
    throw new RangeError(`rrfFuse: rrfK must be a positive finite number, got ${String(rrfK)}`);
  }
  if (
    input.fusionTopN !== undefined &&
    (!Number.isInteger(input.fusionTopN) || input.fusionTopN < 0)
  ) {
    throw new RangeError(
      `rrfFuse: fusionTopN must be a non-negative integer, got ${String(input.fusionTopN)}`,
    );
  }

  // 固定通道顺序：vector → fts。
  const collected = new Map<string, { ranks: RrfRanks; bestRank: number }>();
  collectChannelRanks("vector", input.vector, collected);
  collectChannelRanks("fts", input.fts, collected);

  const fused: { candidate: RrfCandidate; bestRank: number }[] = [];
  for (const [chunkId, entry] of collected) {
    const ranks: RrfRanks = {};
    let rrfScore = 0;
    // 固定按 vector → fts 顺序累加，保证浮点结果可复现。
    const vectorRank = entry.ranks.vector;
    if (vectorRank !== undefined) {
      ranks.vector = vectorRank;
      rrfScore += 1 / (rrfK + vectorRank);
    }
    const ftsRank = entry.ranks.fts;
    if (ftsRank !== undefined) {
      ranks.fts = ftsRank;
      rrfScore += 1 / (rrfK + ftsRank);
    }
    fused.push({ candidate: { chunkId, rrfScore, ranks }, bestRank: entry.bestRank });
  }

  fused.sort((left, right) => {
    if (left.candidate.rrfScore !== right.candidate.rrfScore) {
      return right.candidate.rrfScore - left.candidate.rrfScore;
    }
    if (left.bestRank !== right.bestRank) {
      return left.bestRank - right.bestRank;
    }
    return compareChunkId(left.candidate.chunkId, right.candidate.chunkId);
  });

  const result = fused.map((entry) => entry.candidate);
  if (input.fusionTopN !== undefined) {
    return result.slice(0, input.fusionTopN);
  }
  return result;
}
