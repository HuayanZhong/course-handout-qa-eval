import type { ValidationResult } from "@handout/deterministic";

import type { ModelChatMessage } from "../../provider.types";
import {
  buildRegenerateFailureEntries,
  formatRegenerateFailureLines,
  type RegenerateFailureEntry,
} from "./v1";

/**
 * 重生成反馈模板 `regenerate/v2`（与 `qa/v2` 配对的模板束成员，用于 AC-27 引用提示消融前置）。
 * `regenerate/v1` 原样保留；两套模板束由 `qa.promptVersion` 选择。
 */
export const REGENERATE_V2_VERSION = "regenerate/v2";

export const REGENERATE_V2_TEMPLATE = `上一次输出未通过在线引用校验。请严格依据给定片段修正后按 Schema 重新输出，只返回合法 JSON 对象，不要输出解释，也不要复述片段全文；只保留被所引片段直接支撑的结论，不得为凑引用编造或改写结论。
失败条目：
{{failures}}`;

/** 按 `regenerate/v2` 反馈模板渲染失败条目文本。 */
export function renderRegenerateFeedbackTextV2(entries: readonly RegenerateFailureEntry[]): string {
  return REGENERATE_V2_TEMPLATE.replace("{{failures}}", () =>
    formatRegenerateFailureLines(entries),
  );
}

/** 追加给 `qa/v2` 重生成请求的反馈消息（user 角色，附加在原问答提示之后）。 */
export function renderRegenerateFeedbackMessageV2(validation: ValidationResult): ModelChatMessage {
  const entries = buildRegenerateFailureEntries(validation);
  return { role: "user", content: renderRegenerateFeedbackTextV2(entries) };
}

export const REGENERATE_V2_TEMPLATE_CONTENT = REGENERATE_V2_TEMPLATE;
