import { Module } from "@nestjs/common";

import type { ApiRuntimeConfig } from "@handout/contracts";

import { RUNTIME_CONFIG } from "../config/runtime-config";
import { LangChainChatProvider } from "./chat.provider";
import { LangChainEmbeddingProvider } from "./embedding.provider";
import { loadModelConfig } from "./model-config";
import {
  MockChatProvider,
  MockEmbeddingProvider,
  MockQueryRewriteProvider,
  MockRerankProvider,
  deterministicEmbedding,
} from "./mock-providers";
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
 *
 * 按 `MODEL_MODE` 装配 provider（配置来自注入的 `RUNTIME_CONFIG`，本模块不读 `process.env`）：
 * - `mock`（缺省 / 无配置 / 单测）：装配确定性 mock provider（零真实出网、不要求任何模型 Key）；
 *   向量 provider 以 `deterministicEmbedding` 生成 1024 维确定性向量；生成 / 重排 / 改写无脚本时按
 *   `MODEL_UNAVAILABLE` 明确失败（不静默伪装成功）；
 * - `real`：装配 LangChain / HTTP provider；Key 缺失由入口 `loadApiRuntimeConfig` fail-fast 拦截
 *   （错误只列变量名）；未经入口直接构造时调用会按 `MODEL_UNAVAILABLE` 失败、不发起请求。
 * 测试通过覆盖注入令牌（`EMBEDDING_PROVIDER` 等）注入脚本化 mock provider，不触网、不用真实密钥。
 */
@Module({
  providers: [
    {
      provide: MODEL_RUNTIME_CONFIG,
      useFactory: (runtimeConfig: ApiRuntimeConfig | null | undefined): ModelRuntimeConfig =>
        loadModelConfig(runtimeConfig ?? null),
      inject: [{ token: RUNTIME_CONFIG, optional: true }],
    },
    {
      provide: EMBEDDING_PROVIDER,
      useFactory: (config: ModelRuntimeConfig) =>
        config.mode === "mock"
          ? new MockEmbeddingProvider([], (text) => deterministicEmbedding(text))
          : new LangChainEmbeddingProvider(config.embedding),
      inject: [MODEL_RUNTIME_CONFIG],
    },
    {
      provide: RERANK_PROVIDER,
      useFactory: (config: ModelRuntimeConfig) =>
        config.mode === "mock" ? new MockRerankProvider() : new HttpRerankProvider(config.rerank),
      inject: [MODEL_RUNTIME_CONFIG],
    },
    {
      provide: CHAT_PROVIDER,
      useFactory: (config: ModelRuntimeConfig) =>
        config.mode === "mock" ? new MockChatProvider() : new LangChainChatProvider(config.chat),
      inject: [MODEL_RUNTIME_CONFIG],
    },
    {
      provide: QUERY_REWRITE_PROVIDER,
      useFactory: (config: ModelRuntimeConfig) =>
        config.mode === "mock"
          ? new MockQueryRewriteProvider()
          : new LangChainQueryRewriteProvider(config.chat),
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
