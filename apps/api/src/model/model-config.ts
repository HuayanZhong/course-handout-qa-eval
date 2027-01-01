import { randomUUID } from "node:crypto";

import type { ModelRuntimeConfig } from "./provider.types";

/** OpenCode Go OpenAI 兼容端点（生成 / 向量；可由环境变量覆盖）。 */
export const DEFAULT_MODEL_BASE_URL = "https://opencode.ai/inference/go/openai/v1";

/** 自定义非通用 User-Agent（OpenCode Go 要求，避免被默认 SDK UA 拒绝）。 */
export const MODEL_USER_AGENT = "course-handout-qa-eval/0.1 (handout-qa-api-model-adapter)";

/** 每进程会话 ID（OpenCode Go 要求 `x-opencode-session` 头；可由 `OPENCODE_SESSION_ID` 固定）。 */
const PROCESS_SESSION_ID = `handout-qa-${randomUUID()}`;

function readEnv(env: NodeJS.ProcessEnv, key: string): string | null {
  const value = env[key];
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * 从运行环境读取模型适配层配置（密钥只从环境变量读取，不进代码 / 日志 / trace / fixture）。
 * 变量名（候选名，最终以 `.env.example` / DD-31 定稿为准，对齐 `docs/conventions.md` §7）：
 * - 生成 / 向量共用 OpenCode Go 网关：`OPENCODE_GO_API_KEY`、`OPENCODE_GO_BASE_URL`（默认 OpenCode Go 端点）、
 *   `OPENCODE_SESSION_ID`（可选，缺省每进程稳定生成）
 * - 向量可单独覆盖：`EMBEDDING_BASE_URL` / `EMBEDDING_API_KEY`（缺省回退到 OpenCode Go 基址与密钥）
 * - 可选重排：`RERANK_BASE_URL` / `RERANK_API_KEY`（兼容 `BGE_RERANKER_BASE_URL` / `BGE_RERANKER_API_KEY`）
 */
export function loadModelRuntimeConfig(env: NodeJS.ProcessEnv = process.env): ModelRuntimeConfig {
  const chatBaseURL =
    readEnv(env, "OPENCODE_GO_BASE_URL") ??
    readEnv(env, "MODEL_BASE_URL") ??
    DEFAULT_MODEL_BASE_URL;
  const chatApiKey = readEnv(env, "OPENCODE_GO_API_KEY") ?? readEnv(env, "MODEL_API_KEY");
  const sessionId = readEnv(env, "OPENCODE_SESSION_ID") ?? PROCESS_SESSION_ID;
  const embeddingBaseURL =
    readEnv(env, "EMBEDDING_BASE_URL") ??
    readEnv(env, "OPENCODE_GO_BASE_URL") ??
    readEnv(env, "MODEL_BASE_URL");
  const embeddingApiKey =
    readEnv(env, "EMBEDDING_API_KEY") ??
    readEnv(env, "OPENCODE_GO_API_KEY") ??
    readEnv(env, "MODEL_API_KEY");
  return {
    chat: {
      apiKey: chatApiKey,
      baseURL: chatBaseURL,
      sessionId,
      userAgent: MODEL_USER_AGENT,
    },
    embedding: {
      // 未显式配置向量端点时复用生成端点（同一 OpenCode Go OpenAI 兼容端点）。
      baseURL: embeddingBaseURL ?? chatBaseURL,
      apiKey: embeddingApiKey ?? chatApiKey,
      sessionId,
      userAgent: MODEL_USER_AGENT,
    },
    rerank: {
      baseURL: readEnv(env, "RERANK_BASE_URL") ?? readEnv(env, "BGE_RERANKER_BASE_URL"),
      apiKey: readEnv(env, "RERANK_API_KEY") ?? readEnv(env, "BGE_RERANKER_API_KEY"),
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
