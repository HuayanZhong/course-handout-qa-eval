import { classifyModelError, ModelCallError } from "./model-error";
import { runWithTimeout } from "./timeout";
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
    const baseURL = this.config.baseURL;
    if (this.config.enabled === false || baseURL === null) {
      throw new ModelCallError("MODEL_UNAVAILABLE", "rerank");
    }
    const controller = new AbortController();
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (this.config.apiKey !== null) {
        headers.authorization = `Bearer ${this.config.apiKey}`;
      }
      const { ok, status, payload } = await runWithTimeout(
        (async () => {
          const response = await this.fetchImpl(baseURL, {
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
            return { ok: false, status: response.status, payload: null as unknown };
          }
          // 响应体读取也必须处于阶段超时内，避免上游发送响应头后卡住导致请求永久挂起。
          const body: unknown = await response.json();
          return { ok: true, status: response.status, payload: body };
        })(),
        options.timeoutMs,
        "rerank",
        () => controller.abort(),
      );
      if (!ok) {
        throw classifyModelError(
          Object.assign(new Error("rerank upstream error"), { status }),
          "rerank",
        );
      }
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
    }
  }
}
