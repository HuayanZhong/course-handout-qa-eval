import {
  CHUNK_SHORT_REASONS,
  type Chunk,
  type ChunkingParams,
  type ChunkingStats,
} from "@handout/contracts";

/**
 * 切分统计与只读筛选（模块 2，F-14 / AC-16）。
 *
 * 统计只读取引擎产出的 `Chunk` 字段，不重算片段、不改写正文；原因分类与 `shortChunkReason` 一一对应。
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

type ChunkShortReason = (typeof CHUNK_SHORT_REASONS)[number];

export interface ChunkingStatsInput {
  chunks: readonly Chunk[];
  params: ChunkingParams;
  emptyChapterCount: number;
}

function emptyReasonCounts(): Record<ChunkShortReason, number> {
  return Object.fromEntries(CHUNK_SHORT_REASONS.map((reason) => [reason, 0])) as Record<
    ChunkShortReason,
    number
  >;
}

/** 按片段与参数快照计算 `ChunkingStats`（字段顺序固定）。 */
export function computeChunkingStats(input: ChunkingStatsInput): ChunkingStats {
  const { chunks, params, emptyChapterCount } = input;
  let inBudgetCount = 0;
  let belowMinCount = 0;
  let oversizedSplitChunkCount = 0;
  let aboveMaxCount = 0;
  const belowMinByReason = emptyReasonCounts();
  for (const chunk of chunks) {
    if (chunk.charCount > params.maxChars) {
      aboveMaxCount += 1;
    }
    if (chunk.charCount >= params.minChars && chunk.charCount <= params.maxChars) {
      inBudgetCount += 1;
    }
    if (chunk.charCount < params.minChars) {
      belowMinCount += 1;
      if (chunk.shortChunkReason !== null) {
        belowMinByReason[chunk.shortChunkReason] += 1;
      }
    }
    if (chunk.oversizedSplit) {
      oversizedSplitChunkCount += 1;
    }
  }
  return {
    chunkCount: chunks.length,
    inBudgetCount,
    belowMinCount,
    belowMinByReason,
    oversizedSplitChunkCount,
    emptyChapterCount,
    aboveMaxCount,
  };
}

/**
 * 按边界节点筛选片段（只读）：`chapterBoundaryNodeId` 缺省返回全部；
 * 传 `__unattached__` 返回全部 unattached run 的片段；其余按节点 ID 精确匹配。
 */
export function filterChunksByBoundaryNode(
  chunks: readonly Chunk[],
  chapterBoundaryNodeId?: string,
): Chunk[] {
  if (chapterBoundaryNodeId === undefined) {
    return [...chunks];
  }
  return chunks.filter((chunk) => chunk.chapterBoundaryNodeId === chapterBoundaryNodeId);
}
