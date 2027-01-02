import { OpenAIEmbeddings } from "@langchain/openai";

import { buildModelHeaders } from "./model-config";
import { classifyModelError, ModelCallError } from "./model-error";
import type { EmbeddingCallOptions, EmbeddingProvider, ModelRuntimeConfig } from "./provider.types";
import { runWithTimeout } from "./timeout";

/** 向量维度（Qwen3-Embedding-8B `dimensions: 1024`）。 */
export const EMBEDDING_DIMENSION = 1024;

/** 批量向量化每批文档数上限（避免单次 `/embeddings` 请求超 token 上限或整体超时）。 */
export const EMBEDDING_BATCH_SIZE = 64;

function isValidEmbedding(vector: unknown): vector is number[] {
  if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSION) {
    return false;
  }
  return vector.every((value) => typeof value === "number" && Number.isFinite(value));
}

/**
 * 构造 LangChain.js 向量客户端（OpenAI 兼容 `/embeddings`；`dimensions: 1024`）。
 * 基址或凭据缺失时与 `createChatModel` 一致 fail fast 抛 `MODEL_UNAVAILABLE`，不发起真实请求。
 */
export function createEmbeddingModel(
  config: ModelRuntimeConfig["embedding"],
  options: EmbeddingCallOptions,
): OpenAIEmbeddings {
  if (config.baseURL === null || config.apiKey === null) {
    throw new ModelCallError("MODEL_UNAVAILABLE", "embedding");
  }
  return new OpenAIEmbeddings({
    apiKey: config.apiKey,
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
    try {
      const embeddings = createEmbeddingModel(this.config, options);
      const vector = await runWithTimeout(
        embeddings.embedQuery(text),
        options.timeoutMs,
        "embedding",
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

  async embedDocuments(
    texts: readonly string[],
    options: EmbeddingCallOptions,
  ): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }
    try {
      const embeddings = createEmbeddingModel(this.config, options);
      const vectors: number[][] = [];
      // 按 `EMBEDDING_BATCH_SIZE` 分批顺序请求，每批独立受 `timeoutMs` 约束。
      for (let start = 0; start < texts.length; start += EMBEDDING_BATCH_SIZE) {
        const batch = texts.slice(start, start + EMBEDDING_BATCH_SIZE);
        const batchVectors = await runWithTimeout(
          embeddings.embedDocuments(batch),
          options.timeoutMs,
          "embedding",
        );
        if (
          !Array.isArray(batchVectors) ||
          batchVectors.length !== batch.length ||
          !batchVectors.every((vector) => isValidEmbedding(vector))
        ) {
          throw new ModelCallError("MODEL_UNAVAILABLE", "embedding");
        }
        vectors.push(...batchVectors);
      }
      return vectors;
    } catch (error) {
      if (error instanceof ModelCallError) {
        throw error;
      }
      throw classifyModelError(error, "embedding");
    }
  }
}
