/**
 * Top K 选取 —— 纯确定性实现。
 * 最终送入提示的候选片段数 K = topK（5 ≤ K ≤ 8，约束由配置校验保证）；
 * 候选不足时按实际数量返回（至少 1 条由非空候选保证）。
 */

export interface TopKSelection<T extends { chunkId: string }> {
  chunks: T[];
  topKChunkIds: string[];
}

export function selectTopK<T extends { chunkId: string }>(
  ranked: readonly T[],
  topK: number,
): TopKSelection<T> {
  if (!Number.isInteger(topK) || topK < 1) {
    throw new RangeError(`selectTopK: topK must be a positive integer, got ${String(topK)}`);
  }
  const chunks = ranked.slice(0, topK);
  return { chunks, topKChunkIds: chunks.map((chunk) => chunk.chunkId) };
}
