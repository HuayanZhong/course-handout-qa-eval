import type { ZodType } from "zod";

/** 模型消息（纯数据，避免提示词与 LangChain 消息类型耦合）。 */
export interface ModelChatMessage {
  role: "system" | "user";
  content: string;
}

/** 经 `ChatProvider.generateStructured` 调用的结构化输出阶段（问答生成 / 重生成 / 支持度初判 / 忠实度初判）。 */
export type ChatModelStage = "generation" | "regenerate" | "support_judge" | "faithfulness";

export type ModelStage = "embedding" | "rerank" | "query_rewrite" | ChatModelStage;

export interface EmbeddingCallOptions {
  modelVersion: string;
  timeoutMs: number;
}

export interface EmbeddingProvider {
  /** 查询向量化（Qwen3-Embedding-8B，1024 维）。 */
  embedQuery(text: string, options: EmbeddingCallOptions): Promise<number[]>;
  /** 批量文档向量化（批次隔离索引构建；每条 1024 维；模型 / 超时取快照 `retrieval.*`）。 */
  embedDocuments(texts: readonly string[], options: EmbeddingCallOptions): Promise<number[][]>;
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
  stage: ChatModelStage;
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
  /** 可选重排（`bge-reranker-v2-m3` 托管端点，默认关闭）。 */
  rerank: {
    baseURL: string | null;
    apiKey: string | null;
  };
}
