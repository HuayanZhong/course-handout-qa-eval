import type { ZodType } from "zod";

/** 模型消息（纯数据，避免提示词与 LangChain 消息类型耦合）。 */
export interface ModelChatMessage {
  role: "system" | "user";
  content: string;
}

export type ModelStage = "embedding" | "rerank" | "generation" | "regenerate" | "query_rewrite";

export interface EmbeddingCallOptions {
  modelVersion: string;
  timeoutMs: number;
}

export interface EmbeddingProvider {
  /** 查询向量化（Qwen3-Embedding-8B，1024 维）。 */
  embedQuery(text: string, options: EmbeddingCallOptions): Promise<number[]>;
}

export interface RerankDocument {
  chunkId: string;
  text: string;
}

export interface RerankCallOptions {
  modelVersion: string;
  topN: number;
  timeoutMs: number;
}

export interface RerankResult {
  chunkId: string;
  score: number;
}

export interface RerankProvider {
  rerank(
    query: string,
    documents: readonly RerankDocument[],
    options: RerankCallOptions,
  ): Promise<RerankResult[]>;
}

export interface GenerateStructuredInput {
  modelVersion: string;
  promptVersion: string;
  stage: "generation" | "regenerate";
  messages: readonly ModelChatMessage[];
  schema: ZodType;
  timeoutMs: number;
}

export interface ChatProvider {
  /**
   * 经 LangChain.js 调用模型并解析结构化输出。
   * 模型已返回但非 JSON / 不符合 Schema 时返回可被确定性 Schema 校验判为 `schema_invalid` 的原始值，
   * 不抛出 `MODEL_UNAVAILABLE`（架构师 C8-3）。
   */
  generateStructured(input: GenerateStructuredInput): Promise<unknown>;
}

export interface QueryRewriteCallOptions {
  modelVersion: string;
  promptVersion: string;
  timeoutMs: number;
}

export interface QueryRewriteProvider {
  rewrite(question: string, options: QueryRewriteCallOptions): Promise<string>;
}

export interface ModelRuntimeConfig {
  /** `mock` 装配确定性 mock provider、零真实出网；`real` 装配 LangChain / HTTP provider。 */
  mode: "mock" | "real";
  /** 生成 / 查询改写（OpenCode Go OpenAI 兼容端点；chat 请求必须携带会话与自定义 UA 头）。 */
  chat: {
    apiKey: string | null;
    baseURL: string;
    sessionId: string;
    userAgent: string;
  };
  /** 向量（Qwen3-Embedding-8B，`dimensions: 1024`）。 */
  embedding: {
    baseURL: string | null;
    apiKey: string | null;
    sessionId: string;
    userAgent: string;
  };
  /** 可选重排（`bge-reranker-v2-m3` 托管端点；`enabled=false`（RERANK_ENABLED 未启用）时调用直接失败、不出网）。 */
  rerank: {
    enabled?: boolean;
    baseURL: string | null;
    apiKey: string | null;
  };
}
