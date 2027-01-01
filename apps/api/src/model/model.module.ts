import { Module } from "@nestjs/common";

import { LangChainChatProvider } from "./chat.provider";
import { LangChainEmbeddingProvider } from "./embedding.provider";
import { loadModelRuntimeConfig } from "./model-config";
import type { ModelRuntimeConfig } from "./provider.types";
import { LangChainQueryRewriteProvider } from "./query-rewrite.provider";
import { HttpRerankProvider } from "./rerank.provider";

export const MODEL_RUNTIME_CONFIG = "HANDOUT_MODEL_RUNTIME_CONFIG";
export const EMBEDDING_PROVIDER = "HANDOUT_EMBEDDING_PROVIDER";
export const RERANK_PROVIDER = "HANDOUT_RERANK_PROVIDER";
export const CHAT_PROVIDER = "HANDOUT_CHAT_PROVIDER";
export const QUERY_REWRITE_PROVIDER = "HANDOUT_QUERY_REWRITE_PROVIDER";

/**
 * 模型适配层模块：唯一允许引入模型 SDK / 供应商 HTTP 的目录（`apps/api/src/model/**`）。
 * 测试通过覆盖注入令牌（`EMBEDDING_PROVIDER` 等）注入 mock provider，不触网、不用真实密钥。
 */
@Module({
  providers: [
    {
      provide: MODEL_RUNTIME_CONFIG,
      useFactory: (): ModelRuntimeConfig => loadModelRuntimeConfig(process.env),
    },
    {
      provide: EMBEDDING_PROVIDER,
      useFactory: (config: ModelRuntimeConfig) => new LangChainEmbeddingProvider(config.embedding),
      inject: [MODEL_RUNTIME_CONFIG],
    },
    {
      provide: RERANK_PROVIDER,
      useFactory: (config: ModelRuntimeConfig) => new HttpRerankProvider(config.rerank),
      inject: [MODEL_RUNTIME_CONFIG],
    },
    {
      provide: CHAT_PROVIDER,
      useFactory: (config: ModelRuntimeConfig) => new LangChainChatProvider(config.deepseek),
      inject: [MODEL_RUNTIME_CONFIG],
    },
    {
      provide: QUERY_REWRITE_PROVIDER,
      useFactory: (config: ModelRuntimeConfig) =>
        new LangChainQueryRewriteProvider(config.deepseek),
      inject: [MODEL_RUNTIME_CONFIG],
    },
  ],
  exports: [
    MODEL_RUNTIME_CONFIG,
    EMBEDDING_PROVIDER,
    RERANK_PROVIDER,
    CHAT_PROVIDER,
    QUERY_REWRITE_PROVIDER,
  ],
})
export class ModelModule {}
