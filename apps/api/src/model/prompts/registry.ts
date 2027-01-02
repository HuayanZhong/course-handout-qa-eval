import { createHash } from "node:crypto";

import { QA_V1_TEMPLATE_CONTENT, QA_V1_VERSION } from "./qa/v1";
import { QUERY_REWRITE_V1_TEMPLATE_CONTENT, QUERY_REWRITE_V1_VERSION } from "./query-rewrite/v1";
import { REGENERATE_V1_TEMPLATE_CONTENT, REGENERATE_V1_VERSION } from "./regenerate/v1";

/** 提示词注册表条目：版本 + 内容哈希（进 trace / 配置核对）。 */
export interface PromptTemplateRecord {
  version: string;
  content: string;
  contentHash: string;
}

/** 主问答提示词模板束：`qa/v1` + `regenerate/v1`（`qa.promptVersion` 绑定此模板束）。 */
export interface PromptBundle {
  version: string;
  qa: PromptTemplateRecord;
  regenerate: PromptTemplateRecord;
  contentHash: string;
}

export function hashPromptContent(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function createRecord(version: string, content: string): PromptTemplateRecord {
  return { version, content, contentHash: hashPromptContent(content) };
}

export const QA_V1_PROMPT: PromptTemplateRecord = createRecord(
  QA_V1_VERSION,
  QA_V1_TEMPLATE_CONTENT,
);
export const REGENERATE_V1_PROMPT: PromptTemplateRecord = createRecord(
  REGENERATE_V1_VERSION,
  REGENERATE_V1_TEMPLATE_CONTENT,
);
export const QUERY_REWRITE_V1_PROMPT: PromptTemplateRecord = createRecord(
  QUERY_REWRITE_V1_VERSION,
  QUERY_REWRITE_V1_TEMPLATE_CONTENT,
);

export const PROMPT_REGISTRY = {
  qa: { [QA_V1_VERSION]: QA_V1_PROMPT },
  regenerate: { [REGENERATE_V1_VERSION]: REGENERATE_V1_PROMPT },
  queryRewrite: { [QUERY_REWRITE_V1_VERSION]: QUERY_REWRITE_V1_PROMPT },
} as const;

export const DEFAULT_PROMPT_BUNDLE_VERSION = QA_V1_VERSION;

const PROMPT_BUNDLES: Readonly<Record<string, PromptBundle>> = {
  [QA_V1_VERSION]: {
    version: QA_V1_VERSION,
    qa: QA_V1_PROMPT,
    regenerate: REGENERATE_V1_PROMPT,
    contentHash: hashPromptContent(
      `${QA_V1_PROMPT.contentHash}:${REGENERATE_V1_PROMPT.contentHash}`,
    ),
  },
};

/** 解析主问答提示词模板束版本（`qa.promptVersion`）；未注册返回 null。 */
export function resolvePromptBundle(promptVersion: string): PromptBundle | null {
  return Object.hasOwn(PROMPT_BUNDLES, promptVersion)
    ? (PROMPT_BUNDLES[promptVersion] ?? null)
    : null;
}

/** 解析查询改写提示词版本；未注册返回 null。 */
export function resolveQueryRewritePrompt(promptVersion: string): PromptTemplateRecord | null {
  if (!Object.hasOwn(PROMPT_REGISTRY.queryRewrite, promptVersion)) {
    return null;
  }
  return PROMPT_REGISTRY.queryRewrite[promptVersion as keyof typeof PROMPT_REGISTRY.queryRewrite];
}

export {
  QA_V1_SYSTEM_PROMPT,
  QA_V1_USER_TEMPLATE,
  QA_V1_VERSION,
  renderQaChunkBlock,
  renderQaPrompt,
  type QaPromptChunk,
  type RenderQaPromptInput,
} from "./qa/v1";
export {
  REGENERATE_V1_TEMPLATE,
  REGENERATE_V1_VERSION,
  buildRegenerateFailureEntries,
  describeFailureReason,
  renderRegenerateFeedbackMessage,
  renderRegenerateFeedbackText,
  type RegenerateFailureEntry,
} from "./regenerate/v1";
export {
  QUERY_REWRITE_V1_SYSTEM_PROMPT,
  QUERY_REWRITE_V1_USER_TEMPLATE,
  QUERY_REWRITE_V1_VERSION,
  renderQueryRewritePrompt,
} from "./query-rewrite/v1";
