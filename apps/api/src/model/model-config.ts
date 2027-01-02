import { randomUUID } from "node:crypto";

import { DEFAULT_OPENCODE_GO_BASE_URL, type ModelMode } from "@handout/contracts";

import type { ModelRuntimeConfig } from "./provider.types";

/** OpenCode Go OpenAI 兼容端点（生成 / 向量；可由运行配置覆盖）。 */
export const DEFAULT_MODEL_BASE_URL = DEFAULT_OPENCODE_GO_BASE_URL;

/** 自定义非通用 User-Agent（OpenCode Go 要求，避免被默认 SDK UA 拒绝）。 */
export const MODEL_USER_AGENT = "course-handout-qa-eval/0.1 (handout-qa-api-model-adapter)";

/** 每进程会话 ID（OpenCode Go 要求 `x-opencode-session` 头；可由 `OPENCODE_SESSION_ID` 固定）。 */
const PROCESS_SESSION_ID = `handout-qa-${randomUUID()}`;

/**
 * 模型配置来源（结构兼容入口校验后的 `ApiRuntimeConfig`；测试可注入夹具对象）。
 * 旧别名 `MODEL_BASE_URL` / `MODEL_API_KEY` / `BGE_RERANKER_BASE_URL` / `BGE_RERANKER_API_KEY`
 * deprecated：规范名优先，仅在规范名缺省时回退。
 */
export interface ModelConfigSource {
  MODEL_MODE?: ModelMode;
  OPENCODE_GO_API_KEY?: string;
  OPENCODE_GO_BASE_URL?: string;
  OPENCODE_SESSION_ID?: string;
  EMBEDDING_BASE_URL?: string;
  EMBEDDING_API_KEY?: string;
  RERANK_ENABLED?: boolean;
  RERANK_BASE_URL?: string;
  RERANK_API_KEY?: string;
  MODEL_BASE_URL?: string;
  MODEL_API_KEY?: string;
  BGE_RERANKER_BASE_URL?: string;
  BGE_RERANKER_API_KEY?: string;
}

function nonEmpty(value: string | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * 由已校验的运行配置构建模型适配层配置（不读 `process.env`；`null` = 无配置默认 mock）。
 * 变量口径（对齐 `docs/conventions.md` §7 与 DD-31）：
 * - 生成 / 向量共用 OpenCode Go 网关：`OPENCODE_GO_API_KEY`、`OPENCODE_GO_BASE_URL`（默认 OpenCode Go 端点）、
 *   `OPENCODE_SESSION_ID`（可选，缺省每进程稳定生成）；
 * - 向量可单独覆盖：`EMBEDDING_BASE_URL` / `EMBEDDING_API_KEY`（缺省回退到 OpenCode Go 基址与密钥）；
 * - 可选重排：`RERANK_BASE_URL` / `RERANK_API_KEY`（兼容 `BGE_RERANKER_BASE_URL` / `BGE_RERANKER_API_KEY`）。
 * 密钥只从运行时配置注入，不进入日志 / trace。
 */
export function loadModelConfig(source: ModelConfigSource | null): ModelRuntimeConfig {
  const config: ModelConfigSource = source ?? {};
  const mode: ModelMode = config.MODEL_MODE ?? "mock";
  const chatBaseURL =
    nonEmpty(config.OPENCODE_GO_BASE_URL) ??
    nonEmpty(config.MODEL_BASE_URL) ??
    DEFAULT_MODEL_BASE_URL;
  const chatApiKey = nonEmpty(config.OPENCODE_GO_API_KEY) ?? nonEmpty(config.MODEL_API_KEY);
  const sessionId = nonEmpty(config.OPENCODE_SESSION_ID) ?? PROCESS_SESSION_ID;
  const embeddingBaseURL = nonEmpty(config.EMBEDDING_BASE_URL) ?? chatBaseURL;
  const embeddingApiKey = nonEmpty(config.EMBEDDING_API_KEY) ?? chatApiKey;
  return {
    mode,
    chat: {
      apiKey: chatApiKey,
      baseURL: chatBaseURL,
      sessionId,
      userAgent: MODEL_USER_AGENT,
    },
    embedding: {
      // 未显式配置向量端点时复用生成端点（同一 OpenCode Go OpenAI 兼容端点）。
      baseURL: embeddingBaseURL,
      apiKey: embeddingApiKey,
      sessionId,
      userAgent: MODEL_USER_AGENT,
    },
    rerank: {
      enabled: config.RERANK_ENABLED === true,
      baseURL: nonEmpty(config.RERANK_BASE_URL) ?? nonEmpty(config.BGE_RERANKER_BASE_URL),
      apiKey: nonEmpty(config.RERANK_API_KEY) ?? nonEmpty(config.BGE_RERANKER_API_KEY),
    },
  };
}

/** OpenCode Go 请求头（会话 ID + 自定义 User-Agent）。 */
export function buildModelHeaders(sessionId: string, userAgent: string): Record<string, string> {
  return {
    "x-opencode-session": sessionId,
    "user-agent": userAgent,
  };
}
