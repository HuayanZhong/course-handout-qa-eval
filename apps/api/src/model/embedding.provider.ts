import { OpenAIEmbeddings } from "@langchain/openai";

import { buildModelHeaders } from "./model-config";
import { classifyModelError, ModelCallError } from "./model-error";
import type { EmbeddingCallOptions, EmbeddingProvider, ModelRuntimeConfig } from "./provider.types";
import { runWithTimeout } from "./timeout";

/** 向量维度（Qwen3-Embedding-8B `dimensions: 1024`）。 */
export const EMBEDDING_DIMENSION = 1024;

function isValidEmbedding(vector: unknown): vector is number[] {
  if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSION) {
    return false;
  }
  return vector.every((value) => typeof value === "number" && Number.isFinite(value));
}

/** 构造 LangChain.js 向量客户端（OpenAI 兼容 `/embeddings`；`dimensions: 1024`）。 */
export function createEmbeddingModel(
  config: ModelRuntimeConfig["embedding"],
  options: EmbeddingCallOptions,
): OpenAIEmbeddings {
  if (config.baseURL === null) {
    throw new ModelCallError("MODEL_UNAVAILABLE", "embedding");
  }
  return new OpenAIEmbeddings({
    apiKey: config.apiKey ?? "not-required",
    model: options.modelVersion,
    dimensions: EMBEDDING_DIMENSION,
    configuration: {
      baseURL: config.baseURL,
      defaultHeaders: buildModelHeaders(config.sessionId, config.userAgent),
    },
    timeout: options.timeoutMs,
    maxRetries: 0,
    encodingFormat: "float",
    stripNewLines: false,
  });
}

/**
 * Qwen3-Embedding-8B 查询向量化适配器（托管 API，OpenAI 兼容 `/embeddings` 端点，经 LangChain.js；
 * 请求携带 `dimensions: 1024`，与 pgvector 1024 维 HNSW 设计一致）。
 * 端点基址与凭据经运行环境变量注入（`EMBEDDING_BASE_URL` / `EMBEDDING_API_KEY`，缺省复用生成端点）。
 */
export class LangChainEmbeddingProvider implements EmbeddingProvider {
  constructor(private readonly config: ModelRuntimeConfig["embedding"]) {}

  async embedQuery(text: string, options: EmbeddingCallOptions): Promise<number[]> {
    if (this.config.baseURL === null) {
      throw new ModelCallError("MODEL_UNAVAILABLE", "embedding");
    }
    const controller = new AbortController();
    try {
      const embeddings = createEmbeddingModel(this.config, options);
      const vector = await runWithTimeout(
        embeddings.embedQuery(text),
        options.timeoutMs,
        "embedding",
        () => controller.abort(),
      );
      if (!isValidEmbedding(vector)) {
        throw new ModelCallError("MODEL_UNAVAILABLE", "embedding");
      }
      return vector;
    } catch (error) {
      if (error instanceof ModelCallError) {
        throw error;
      }
      throw classifyModelError(error, "embedding");
    }
  }
}
