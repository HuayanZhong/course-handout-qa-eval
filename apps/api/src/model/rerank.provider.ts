import { classifyModelError, ModelCallError } from "./model-error";
import type {
  ModelRuntimeConfig,
  RerankCallOptions,
  RerankDocument,
  RerankProvider,
  RerankResult,
} from "./provider.types";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

interface ParsedRerankItem {
  index: number;
  score: number;
}

function readNumber(value: unknown, key: string): number | null {
  if (value === null || typeof value !== "object") {
    return null;
  }
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "number" && Number.isFinite(field) ? field : null;
}

function parseItemList(value: unknown): ParsedRerankItem[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const items: ParsedRerankItem[] = [];
  for (const entry of value) {
    const index = readNumber(entry, "index");
    const score = readNumber(entry, "relevance_score") ?? readNumber(entry, "score");
    if (index === null || !Number.isInteger(index) || index < 0 || score === null) {
      return null;
    }
    items.push({ index, score });
  }
  return items;
}

/** 兼容常见托管重排响应形态：数组 / `{ results: [...] }` / `{ data: [...] }`。 */
function parseRerankPayload(payload: unknown): ParsedRerankItem[] | null {
  const direct = parseItemList(payload);
  if (direct !== null) {
    return direct;
  }
  if (payload !== null && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    return parseItemList(record.results) ?? parseItemList(record.data);
  }
  return null;
}

function statusToError(status: number): ModelCallError {
  if (status === 429) {
    return new ModelCallError("RATE_LIMITED", "rerank");
  }
  if (status >= 500) {
    return new ModelCallError("MODEL_UNAVAILABLE", "rerank", { transportRetryable: true });
  }
  return new ModelCallError("MODEL_UNAVAILABLE", "rerank");
}

/**
 * `bge-reranker-v2-m3` 托管 API 适配器（供应商 HTTP 仅存在于 `src/model/**`，架构师 C8-2）。
 * 请求：`POST <BGE_RERANKER_BASE_URL>`，`{ model, query, documents: string[], top_n }`；
 * 响应兼容 `[{ index, score | relevance_score }]`、`{ results: [...] }`、`{ data: [...] }`。
 */
export class HttpRerankProvider implements RerankProvider {
  private readonly fetchImpl: FetchLike;

  constructor(
    private readonly config: ModelRuntimeConfig["rerank"],
    fetchImpl?: FetchLike,
  ) {
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async rerank(
    query: string,
    documents: readonly RerankDocument[],
    options: RerankCallOptions,
  ): Promise<RerankResult[]> {
    if (documents.length === 0) {
      return [];
    }
    if (this.config.baseURL === null) {
      throw new ModelCallError("MODEL_UNAVAILABLE", "rerank");
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (this.config.apiKey !== null) {
        headers.authorization = `Bearer ${this.config.apiKey}`;
      }
      const response = await this.fetchImpl(this.config.baseURL, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: options.modelVersion,
          query,
          documents: documents.map((document) => document.text),
          top_n: options.topN,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw statusToError(response.status);
      }
      const payload: unknown = await response.json();
      const parsed = parseRerankPayload(payload);
      if (parsed === null) {
        throw new ModelCallError("MODEL_UNAVAILABLE", "rerank");
      }
      const scored: { chunkId: string; score: number; originalIndex: number }[] = [];
      for (const item of parsed) {
        const document = documents[item.index];
        if (document !== undefined) {
          scored.push({
            chunkId: document.chunkId,
            score: item.score,
            originalIndex: item.index,
          });
        }
      }
      scored.sort((left, right) => {
        if (left.score !== right.score) {
          return right.score - left.score;
        }
        return left.originalIndex - right.originalIndex;
      });
      const seen = new Set<string>();
      const results: RerankResult[] = [];
      for (const entry of scored) {
        if (seen.has(entry.chunkId)) {
          continue;
        }
        seen.add(entry.chunkId);
        results.push({ chunkId: entry.chunkId, score: entry.score });
        if (results.length >= options.topN) {
          break;
        }
      }
      return results;
    } catch (error) {
      if (error instanceof ModelCallError) {
        throw error;
      }
      throw classifyModelError(error, "rerank");
    } finally {
      clearTimeout(timer);
    }
  }
}
