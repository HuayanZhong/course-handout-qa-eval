/** 一次问答请求内的模型实际请求次数计数（含传输重试；与逻辑生成次数分离，架构师 C8-3 / F-17）。 */
export interface ModelAttemptCounters {
  embedding: number;
  rerank: number;
  queryRewrite: number;
  generation: number;
}

export function createModelAttemptCounters(): ModelAttemptCounters {
  return { embedding: 0, rerank: 0, queryRewrite: 0, generation: 0 };
}

export function totalModelAttempts(counters: ModelAttemptCounters): number {
  return counters.embedding + counters.rerank + counters.queryRewrite + counters.generation;
}
