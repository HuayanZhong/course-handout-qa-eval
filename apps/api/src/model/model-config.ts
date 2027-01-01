import type { ModelRuntimeConfig } from "./provider.types";

export const DEFAULT_DEEPSEEK_BASE_URL = "https://api.deepseek.com/v1";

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
 * 变量名（以 `.env.example` / DD-31 最终定稿为准）：
 * - `DEEPSEEK_API_KEY`、`DEEPSEEK_BASE_URL`
 * - `BGE_M3_BASE_URL`、`BGE_M3_API_KEY`（可选）
 * - `BGE_RERANKER_BASE_URL`、`BGE_RERANKER_API_KEY`（可选）
 */
export function loadModelRuntimeConfig(
  env: NodeJS.ProcessEnv = process.env,
): ModelRuntimeConfig {
  return {
    deepseek: {
      apiKey: readEnv(env, "DEEPSEEK_API_KEY"),
      baseURL: readEnv(env, "DEEPSEEK_BASE_URL") ?? DEFAULT_DEEPSEEK_BASE_URL,
    },
    embedding: {
      baseURL: readEnv(env, "BGE_M3_BASE_URL"),
      apiKey: readEnv(env, "BGE_M3_API_KEY"),
    },
    rerank: {
      baseURL: readEnv(env, "BGE_RERANKER_BASE_URL"),
      apiKey: readEnv(env, "BGE_RERANKER_API_KEY"),
    },
  };
}
