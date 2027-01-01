/**
 * 问答 / 生成默认值常量（单一来源）。
 * 与 `./retrieval.ts` 同样只放纯常量与纯函数；调用方合并默认值后再交给 `@handout/contracts` 校验。
 */

import { stripUndefinedEntries } from "./retrieval.ts";

/** 问答 / 生成参数默认值（REQ-M3-001 §6.2 / AC-33）。 */
export const QA_DEFAULTS = {
  generationTimeoutMs: 60000,
  maxTransportRetries: 0,
  transportRetryBackoffMs: 500,
} as const;

/**
 * 默认提示词模板束版本：`qa/v1`（模板束含主模板 `qa/v1` + 重生成反馈模板 `regenerate/v1`，
 * 由 `apps/api/src/model/prompts` 注册表解析；版本 + 内容哈希进 trace）。
 */
export const DEFAULT_PROMPT_VERSION = "qa/v1";

/** 默认生成模型版本（`deepseek-v4.1-flash`，OpenCode Go OpenAI 兼容端点）。 */
export const DEFAULT_GENERATION_MODEL_VERSION = "deepseek-v4.1-flash";

/** 构造默认问答配置（可覆盖；覆盖值为 `undefined` 时忽略）。 */
export function buildDefaultQaConfig(
  overrides: Readonly<Record<string, unknown>> | null | undefined = undefined,
): Record<string, unknown> {
  return {
    ...QA_DEFAULTS,
    promptVersion: DEFAULT_PROMPT_VERSION,
    generationModelVersion: DEFAULT_GENERATION_MODEL_VERSION,
    queryRewriteModelVersion: null,
    queryRewritePromptVersion: null,
    ...stripUndefinedEntries(overrides),
  };
}

/** 把问答默认值合并进（可能不完整的）问答配置快照片段，供 contracts 完整快照校验前使用。 */
export function mergeQaConfigDefaults(
  raw: Readonly<Record<string, unknown>> | null | undefined,
): Record<string, unknown> {
  return {
    promptVersion: DEFAULT_PROMPT_VERSION,
    generationModelVersion: DEFAULT_GENERATION_MODEL_VERSION,
    queryRewriteModelVersion: null,
    queryRewritePromptVersion: null,
    ...QA_DEFAULTS,
    ...stripUndefinedEntries(raw),
  };
}
