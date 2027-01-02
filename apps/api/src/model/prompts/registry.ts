import { createHash } from "node:crypto";

import {
  PROMPT_BUNDLE_PAIR_BY_QA_VERSION,
  PROMPT_HASH_DRIFT,
  type EvaluationConfig,
  type PromptBinding,
  type PromptBindingKey,
  type PromptBindings,
  type QaConfig,
  type RetrievalConfig,
} from "@handout/contracts";
import type { ValidationResult } from "@handout/deterministic";

import type { ModelChatMessage } from "../provider.types";
import { FAITHFULNESS_V1_TEMPLATE_CONTENT, FAITHFULNESS_V1_VERSION } from "./faithfulness/v1";
import {
  QA_V1_TEMPLATE_CONTENT,
  QA_V1_VERSION,
  renderQaPrompt,
  type RenderQaPromptInput,
} from "./qa/v1";
import { QA_V2_TEMPLATE_CONTENT, QA_V2_VERSION, renderQaPromptV2 } from "./qa/v2";
import { QUERY_REWRITE_V1_TEMPLATE_CONTENT, QUERY_REWRITE_V1_VERSION } from "./query-rewrite/v1";
import {
  REGENERATE_V1_TEMPLATE_CONTENT,
  REGENERATE_V1_VERSION,
  renderRegenerateFeedbackMessage,
} from "./regenerate/v1";
import {
  REGENERATE_V2_TEMPLATE_CONTENT,
  REGENERATE_V2_VERSION,
  renderRegenerateFeedbackMessageV2,
} from "./regenerate/v2";
import { SUPPORT_JUDGE_V1_TEMPLATE_CONTENT, SUPPORT_JUDGE_V1_VERSION } from "./support-judge/v1";

/** 提示词注册表条目：版本 + 内容哈希（进 trace / 配置核对）。 */
export interface PromptTemplateRecord {
  version: string;
  content: string;
  contentHash: string;
}

/** 主问答提示词模板束：`qa/v1` + `regenerate/v1` 或 `qa/v2` + `regenerate/v2`（`qa.promptVersion` 绑定此模板束）。 */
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
export const QA_V2_PROMPT: PromptTemplateRecord = createRecord(
  QA_V2_VERSION,
  QA_V2_TEMPLATE_CONTENT,
);
export const REGENERATE_V1_PROMPT: PromptTemplateRecord = createRecord(
  REGENERATE_V1_VERSION,
  REGENERATE_V1_TEMPLATE_CONTENT,
);
export const REGENERATE_V2_PROMPT: PromptTemplateRecord = createRecord(
  REGENERATE_V2_VERSION,
  REGENERATE_V2_TEMPLATE_CONTENT,
);
export const QUERY_REWRITE_V1_PROMPT: PromptTemplateRecord = createRecord(
  QUERY_REWRITE_V1_VERSION,
  QUERY_REWRITE_V1_TEMPLATE_CONTENT,
);
export const SUPPORT_JUDGE_V1_PROMPT: PromptTemplateRecord = createRecord(
  SUPPORT_JUDGE_V1_VERSION,
  SUPPORT_JUDGE_V1_TEMPLATE_CONTENT,
);
export const FAITHFULNESS_V1_PROMPT: PromptTemplateRecord = createRecord(
  FAITHFULNESS_V1_VERSION,
  FAITHFULNESS_V1_TEMPLATE_CONTENT,
);

const QA_PROMPTS: Readonly<Record<string, PromptTemplateRecord>> = {
  [QA_V1_VERSION]: QA_V1_PROMPT,
  [QA_V2_VERSION]: QA_V2_PROMPT,
};
const REGENERATE_PROMPTS: Readonly<Record<string, PromptTemplateRecord>> = {
  [REGENERATE_V1_VERSION]: REGENERATE_V1_PROMPT,
  [REGENERATE_V2_VERSION]: REGENERATE_V2_PROMPT,
};
const QUERY_REWRITE_PROMPTS: Readonly<Record<string, PromptTemplateRecord>> = {
  [QUERY_REWRITE_V1_VERSION]: QUERY_REWRITE_V1_PROMPT,
};
const SUPPORT_JUDGE_PROMPTS: Readonly<Record<string, PromptTemplateRecord>> = {
  [SUPPORT_JUDGE_V1_VERSION]: SUPPORT_JUDGE_V1_PROMPT,
};
const FAITHFULNESS_PROMPTS: Readonly<Record<string, PromptTemplateRecord>> = {
  [FAITHFULNESS_V1_VERSION]: FAITHFULNESS_V1_PROMPT,
};

export const PROMPT_REGISTRY = {
  qa: QA_PROMPTS,
  regenerate: REGENERATE_PROMPTS,
  queryRewrite: QUERY_REWRITE_PROMPTS,
  supportJudge: SUPPORT_JUDGE_PROMPTS,
  faithfulness: FAITHFULNESS_PROMPTS,
} as const;

export const DEFAULT_PROMPT_BUNDLE_VERSION = QA_V1_VERSION;

function createBundle(
  version: string,
  qa: PromptTemplateRecord,
  regenerate: PromptTemplateRecord,
): PromptBundle {
  return {
    version,
    qa,
    regenerate,
    contentHash: hashPromptContent(`${qa.contentHash}:${regenerate.contentHash}`),
  };
}

// 模板束配对唯一来源为契约 `PROMPT_BUNDLE_PAIR_BY_QA_VERSION`（qa ↔ regenerate）。
const PROMPT_BUNDLES: Readonly<Record<string, PromptBundle>> = Object.fromEntries(
  Object.entries(PROMPT_BUNDLE_PAIR_BY_QA_VERSION).map(([qaVersion, regenerateVersion]) => {
    const qa = QA_PROMPTS[qaVersion];
    const regenerate = REGENERATE_PROMPTS[regenerateVersion];
    if (qa === undefined || regenerate === undefined) {
      throw new Error(`incomplete prompt bundle registration: ${qaVersion}`);
    }
    return [qaVersion, createBundle(qaVersion, qa, regenerate)];
  }),
);

function lookup<T>(records: Readonly<Record<string, T>>, version: string): T | null {
  return Object.hasOwn(records, version) ? (records[version] ?? null) : null;
}

/** 解析主问答提示词模板束版本（`qa.promptVersion`）；未注册返回 null。 */
export function resolvePromptBundle(promptVersion: string): PromptBundle | null {
  return lookup(PROMPT_BUNDLES, promptVersion);
}

/** 解析查询改写提示词版本；未注册返回 null。 */
export function resolveQueryRewritePrompt(promptVersion: string): PromptTemplateRecord | null {
  return lookup(QUERY_REWRITE_PROMPTS, promptVersion);
}

/** 解析支持度初判提示词版本（`supportJudge/v1`）；未注册返回 null。 */
export function resolveSupportJudgePrompt(promptVersion: string): PromptTemplateRecord | null {
  return lookup(SUPPORT_JUDGE_PROMPTS, promptVersion);
}

/** 解析回答忠实度提示词版本（`faithfulness/v1`）；未注册返回 null。 */
export function resolveFaithfulnessPrompt(promptVersion: string): PromptTemplateRecord | null {
  return lookup(FAITHFULNESS_PROMPTS, promptVersion);
}

/** 解析重生成反馈模板版本；未注册返回 null。 */
export function resolveRegeneratePrompt(promptVersion: string): PromptTemplateRecord | null {
  return lookup(REGENERATE_PROMPTS, promptVersion);
}

const QA_RENDERERS: ReadonlyMap<string, (input: RenderQaPromptInput) => ModelChatMessage[]> =
  new Map([
    [QA_V1_VERSION, renderQaPrompt],
    [QA_V2_VERSION, renderQaPromptV2],
  ]);

const REGENERATE_RENDERERS: ReadonlyMap<
  string,
  (validation: ValidationResult) => ModelChatMessage
> = new Map([
  [QA_V1_VERSION, renderRegenerateFeedbackMessage],
  [QA_V2_VERSION, renderRegenerateFeedbackMessageV2],
]);

/** 按模板束版本渲染主问答提示（`qa/v1` / `qa/v2`）；未注册返回 null。 */
export function renderQaPromptForVersion(
  promptVersion: string,
  input: RenderQaPromptInput,
): ModelChatMessage[] | null {
  return QA_RENDERERS.get(promptVersion)?.(input) ?? null;
}

/** 按模板束版本渲染重生成反馈消息（`qa/v1` / `qa/v2`）；未注册返回 null。 */
export function renderRegenerateFeedbackMessageForVersion(
  promptVersion: string,
  validation: ValidationResult,
): ModelChatMessage | null {
  return REGENERATE_RENDERERS.get(promptVersion)?.(validation) ?? null;
}

// ---------------------------------------------------------------------------
// 五束 `promptBindings` 校验 helper（唯一实现；M4 createBatch 与 M6 快照创建共用）
// ---------------------------------------------------------------------------

/** 配置快照中参与 `promptBindings` 派生的字段子集（字段类型复用契约配置分组类型）。 */
export interface PromptBindingConfig {
  retrieval: Pick<RetrievalConfig, "queryRewriteEnabled">;
  qa: Pick<QaConfig, "promptVersion" | "queryRewritePromptVersion">;
  evaluation: Pick<EvaluationConfig, "supportJudgePromptVersion" | "faithfulnessPromptVersion">;
}

export interface PromptBindingConfigInput {
  config: PromptBindingConfig;
}

export type PromptBindingField = `promptBindings.${PromptBindingKey}`;

type PromptBindingFailure =
  | { ok: false; code: "VALIDATION_ERROR"; detail: { field: PromptBindingField } }
  | {
      ok: false;
      code: "CONFLICT";
      detail: { reasonCode: typeof PROMPT_HASH_DRIFT; field: PromptBindingField };
    };

export type PromptBindingsDeriveResult =
  | { ok: true; promptBindings: PromptBindings }
  | Extract<PromptBindingFailure, { code: "VALIDATION_ERROR" }>;

export type PromptBindingsValidationResult =
  | { ok: true; promptBindings: PromptBindings }
  | PromptBindingFailure;

function bindingOf(record: PromptTemplateRecord): PromptBinding {
  return { version: record.version, contentHash: record.contentHash };
}

function unregistered(
  key: PromptBindingKey,
): Extract<PromptBindingFailure, { code: "VALIDATION_ERROR" }> {
  return { ok: false, code: "VALIDATION_ERROR", detail: { field: `promptBindings.${key}` } };
}

function hashDrift(key: PromptBindingKey): Extract<PromptBindingFailure, { code: "CONFLICT" }> {
  return {
    ok: false,
    code: "CONFLICT",
    detail: { reasonCode: PROMPT_HASH_DRIFT, field: `promptBindings.${key}` },
  };
}

function sameBinding(
  left: Pick<PromptBinding, "version" | "contentHash">,
  right: Pick<PromptBinding, "version" | "contentHash">,
): boolean {
  return left.version === right.version && left.contentHash === right.contentHash;
}

interface QueryRewriteResolution {
  ok: true;
  /** 启用时的期望绑定；未启用时为 null。 */
  binding: PromptBinding | null;
}

function resolveConfiguredQueryRewrite(
  config: PromptBindingConfig,
): QueryRewriteResolution | Extract<PromptBindingFailure, { code: "VALIDATION_ERROR" }> {
  const configuredVersion = config.qa.queryRewritePromptVersion ?? null;
  if (configuredVersion !== null) {
    // 配置引用了改写提示词版本（即使未启用）也必须已注册，避免快照指向不存在版本。
    const record = resolveQueryRewritePrompt(configuredVersion);
    if (record === null) {
      return unregistered("queryRewrite");
    }
    return { ok: true, binding: config.retrieval.queryRewriteEnabled ? bindingOf(record) : null };
  }
  if (config.retrieval.queryRewriteEnabled) {
    return unregistered("queryRewrite");
  }
  return { ok: true, binding: null };
}

/**
 * 从提示词注册表派生五束 `promptBindings`（`{ version, contentHash }`）。
 * 供 M6 ConfigModule 快照创建 / 校验与默认配置组装使用；任一版本未注册 → `VALIDATION_ERROR`
 * + `detail.field="promptBindings.<key>"`。
 */
export function derivePromptBindingsFromRegistry(
  input: PromptBindingConfigInput,
): PromptBindingsDeriveResult {
  const { config } = input;
  const bundle = resolvePromptBundle(config.qa.promptVersion);
  if (bundle === null) {
    return unregistered("qa");
  }
  const queryRewrite = resolveConfiguredQueryRewrite(config);
  if (!queryRewrite.ok) {
    return queryRewrite;
  }
  const supportJudge = resolveSupportJudgePrompt(config.evaluation.supportJudgePromptVersion);
  if (supportJudge === null) {
    return unregistered("supportJudge");
  }
  const faithfulness = resolveFaithfulnessPrompt(config.evaluation.faithfulnessPromptVersion);
  if (faithfulness === null) {
    return unregistered("faithfulness");
  }
  return {
    ok: true,
    promptBindings: {
      qa: bindingOf(bundle.qa),
      regenerate: bindingOf(bundle.regenerate),
      queryRewrite: queryRewrite.binding,
      supportJudge: bindingOf(supportJudge),
      faithfulness: bindingOf(faithfulness),
    },
  };
}

function checkRegisteredAndMatching(
  key: PromptBindingKey,
  configuredRecord: PromptTemplateRecord | null,
  provided: PromptBinding,
  resolveProvided: (version: string) => PromptTemplateRecord | null,
): PromptBindingFailure | null {
  if (configuredRecord === null || resolveProvided(provided.version) === null) {
    return unregistered(key);
  }
  if (!sameBinding(provided, configuredRecord)) {
    return hashDrift(key);
  }
  return null;
}

/**
 * 校验快照 `promptBindings` 与提示词注册表一致（M4 `createBatch` 预检与 M6 快照创建 / 校验共用）：
 * - 引用未注册提示词版本 → `{ code: "VALIDATION_ERROR", detail: { field: "promptBindings.<key>" } }`；
 * - 版本 / 内容哈希与注册表当前值不一致 → `{ code: "CONFLICT", detail: { reasonCode: "PROMPT_HASH_DRIFT", field } }`；
 * - 检查顺序固定为 `qa → regenerate → queryRewrite → supportJudge → faithfulness`（首个失败返回）。
 */
export function validatePromptBindingsAgainstRegistry(input: {
  config: PromptBindingConfig;
  promptBindings: PromptBindings;
}): PromptBindingsValidationResult {
  const { config } = input;
  const provided = input.promptBindings;

  // 1. qa
  const expectedBundle = resolvePromptBundle(config.qa.promptVersion);
  const qaFailure = checkRegisteredAndMatching(
    "qa",
    expectedBundle?.qa ?? null,
    provided.qa,
    (version) => resolvePromptBundle(version)?.qa ?? null,
  );
  if (qaFailure !== null) {
    return qaFailure;
  }

  // 2. regenerate（与 qa 模板束配对）
  const regenerateFailure = checkRegisteredAndMatching(
    "regenerate",
    expectedBundle?.regenerate ?? null,
    provided.regenerate,
    resolveRegeneratePrompt,
  );
  if (regenerateFailure !== null) {
    return regenerateFailure;
  }

  // 3. queryRewrite（启用 ⇔ 非空；引用版本必须已注册；版本 / 哈希须与注册表一致）
  const queryRewrite = resolveConfiguredQueryRewrite(config);
  if (!queryRewrite.ok) {
    return queryRewrite;
  }
  if (queryRewrite.binding === null) {
    if (provided.queryRewrite !== null) {
      // 未启用却携带改写绑定：属绑定开关矛盾（VALIDATION_ERROR），非哈希漂移
      return unregistered("queryRewrite");
    }
  } else {
    if (provided.queryRewrite === null) {
      return unregistered("queryRewrite");
    }
    if (resolveQueryRewritePrompt(provided.queryRewrite.version) === null) {
      return unregistered("queryRewrite");
    }
    if (!sameBinding(provided.queryRewrite, queryRewrite.binding)) {
      return hashDrift("queryRewrite");
    }
  }

  // 4. supportJudge
  const supportJudgeFailure = checkRegisteredAndMatching(
    "supportJudge",
    resolveSupportJudgePrompt(config.evaluation.supportJudgePromptVersion),
    provided.supportJudge,
    resolveSupportJudgePrompt,
  );
  if (supportJudgeFailure !== null) {
    return supportJudgeFailure;
  }

  // 5. faithfulness
  const faithfulnessFailure = checkRegisteredAndMatching(
    "faithfulness",
    resolveFaithfulnessPrompt(config.evaluation.faithfulnessPromptVersion),
    provided.faithfulness,
    resolveFaithfulnessPrompt,
  );
  if (faithfulnessFailure !== null) {
    return faithfulnessFailure;
  }

  return { ok: true, promptBindings: provided };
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
export { QA_V2_SYSTEM_PROMPT, QA_V2_USER_TEMPLATE, QA_V2_VERSION, renderQaPromptV2 } from "./qa/v2";
export {
  REGENERATE_V1_TEMPLATE,
  REGENERATE_V1_VERSION,
  buildRegenerateFailureEntries,
  describeFailureReason,
  formatRegenerateFailureLines,
  renderRegenerateFeedbackMessage,
  renderRegenerateFeedbackText,
  type RegenerateFailureEntry,
} from "./regenerate/v1";
export {
  REGENERATE_V2_TEMPLATE,
  REGENERATE_V2_VERSION,
  renderRegenerateFeedbackMessageV2,
  renderRegenerateFeedbackTextV2,
} from "./regenerate/v2";
export {
  QUERY_REWRITE_V1_SYSTEM_PROMPT,
  QUERY_REWRITE_V1_USER_TEMPLATE,
  QUERY_REWRITE_V1_VERSION,
  renderQueryRewritePrompt,
} from "./query-rewrite/v1";
export {
  FAITHFULNESS_V1_SYSTEM_PROMPT,
  FAITHFULNESS_V1_USER_TEMPLATE,
  FAITHFULNESS_V1_VERSION,
  renderFaithfulnessPrompt,
  type FaithfulnessPromptAssertion,
  type FaithfulnessPromptEvidence,
  type RenderFaithfulnessPromptInput,
} from "./faithfulness/v1";
export {
  SUPPORT_JUDGE_V1_SYSTEM_PROMPT,
  SUPPORT_JUDGE_V1_USER_TEMPLATE,
  SUPPORT_JUDGE_V1_VERSION,
  renderSupportJudgePrompt,
  type RenderSupportJudgePromptInput,
  type SupportJudgePromptPair,
} from "./support-judge/v1";
