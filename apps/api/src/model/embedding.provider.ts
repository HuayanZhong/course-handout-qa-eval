import { OpenAIEmbeddings } from "@langchain/openai";

import { classifyModelError, ModelCallError } from "./model-error";
import type {
  EmbeddingCallOptions,
  EmbeddingProvider,
  ModelRuntimeConfig,
} from "./provider.types";
import { runWithTimeout } from "./timeout";

/** BGE-M3 向量维度。 */
export const EMBEDDING_DIMENSION = 1024;

function isValidEmbedding(vector: unknown): vector is number[] {
  if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSION) {
    return false;
  }
  return vector.every((value) => typeof value === "number" && Number.isFinite(value));
}

/**
 * BGE-M3 查询向量化适配器（托管 API，OpenAI 兼容 `/embeddings` 端点，经 LangChain.js）。
 * 端点基址与凭据经运行环境变量注入（`BGE_M3_BASE_URL` / `BGE_M3_API_KEY`）。
 */
export class LangChainEmbeddingProvider implements EmbeddingProvider {
  constructor(private readonly config: ModelRuntimeConfig["embedding"]) {}

  async embedQuery(text: string, options: EmbeddingCallOptions): Promise<number[]> {
    if (this.config.baseURL === null) {
      throw new ModelCallError("MODEL_UNAVAILABLE", "embedding");
    }
    const controller = new AbortController();
    try {
      const embeddings = new OpenAIEmbeddings({
        apiKey: this.config.apiKey ?? "not-required",
        model: options.modelVersion,
        configuration: { baseURL: this.config.baseURL },
        timeout: options.timeoutMs,
        maxRetries: 0,
        encodingFormat: "float",
        stripNewLines: false,
      });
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
