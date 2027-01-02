import type { CitationFailureReason } from "@handout/contracts";
import type { ValidationResult } from "@handout/deterministic";

import type { ModelChatMessage } from "../../provider.types";

/** 重生成反馈模板版本（随 `qa.promptVersion` 模板束进入配置快照与 trace）。 */
export const REGENERATE_V1_VERSION = "regenerate/v1";

export const REGENERATE_V1_TEMPLATE = `上一次输出未通过在线引用校验。请仅依据给定片段修正后严格按 Schema 重新输出，只返回合法 JSON 对象，不要输出解释，也不要复述片段全文。
失败条目：
{{failures}}`;

const FAILURE_REASON_DESCRIPTIONS: Record<CitationFailureReason, string> = {
  schema_invalid: "结构化输出未通过 Schema 校验（字段缺失、类型不符、未知字段或业务规则不满足）",
  citation_id_not_in_retrieval: "引用编号不在本次给定的片段编号集合中",
  quoted_text_not_found: "引用原文未在所引片段中逐字定位",
  cited_page_mismatch: "引用页码与引用原文起始位置所在讲义页码不一致",
};

export interface RegenerateFailureEntry {
  /** 1-based 失败条目序号。 */
  ordinal: number;
  /** 模型给出的引用编号；缺失时为 null（渲染为「缺失」）。 */
  citationId: string | null;
  reasons: readonly CitationFailureReason[];
  /** 仅 schema_invalid 时附带的确定性 Schema 问题摘要（路径 + 固定文案，不含原始输出）。 */
  schemaIssueSummary?: string;
}

export function describeFailureReason(reason: CitationFailureReason): string {
  return FAILURE_REASON_DESCRIPTIONS[reason];
}

/** 由确定性校验结果构造失败条目（不含片段全文与模型原始输出全文，满足 AC-35 / F-19）。 */
export function buildRegenerateFailureEntries(
  validation: ValidationResult,
): RegenerateFailureEntry[] {
  if (!validation.schemaOk) {
    const issueSummary =
      validation.schemaIssues.length > 0
        ? validation.schemaIssues
            .map((issue) => `${issue.path.length > 0 ? issue.path : "(根)"}: ${issue.message}`)
            .join("；")
        : "输出不是合法的结构化 JSON";
    return [
      {
        ordinal: 1,
        citationId: null,
        reasons: ["schema_invalid"],
        schemaIssueSummary: issueSummary,
      },
    ];
  }
  const entries: RegenerateFailureEntry[] = [];
  let ordinal = 0;
  for (const item of validation.items) {
    if (item.passed) {
      continue;
    }
    ordinal += 1;
    entries.push({
      ordinal,
      citationId: item.citationId,
      reasons: item.failureReasonCodes,
    });
  }
  if (entries.length === 0) {
    entries.push({
      ordinal: 1,
      citationId: null,
      reasons: validation.failureReasonCodes,
    });
  }
  return entries;
}

/** 渲染失败条目清单（不含片段全文与模型原始输出；供 `regenerate/v1` 与 `regenerate/v2` 共用）。 */
export function formatRegenerateFailureLines(entries: readonly RegenerateFailureEntry[]): string {
  return entries
    .map((entry) => {
      const citationLabel = entry.citationId === null ? "缺失" : entry.citationId;
      const reasonLabels = entry.reasons.map((reason) => {
        const description = describeFailureReason(reason);
        if (reason === "schema_invalid" && entry.schemaIssueSummary !== undefined) {
          return `${reason}（${description}：${entry.schemaIssueSummary}）`;
        }
        return `${reason}（${description}）`;
      });
      return `${entry.ordinal}. 条目序号 ${entry.ordinal}；引用编号：${citationLabel}；失败原因：${reasonLabels.join("、")}`;
    })
    .join("\n");
}

export function renderRegenerateFeedbackText(entries: readonly RegenerateFailureEntry[]): string {
  return REGENERATE_V1_TEMPLATE.replace("{{failures}}", () =>
    formatRegenerateFailureLines(entries),
  );
}

/** 追加给重生成请求的反馈消息（以 user 角色附加在原问答提示之后）。 */
export function renderRegenerateFeedbackMessage(validation: ValidationResult): ModelChatMessage {
  const entries = buildRegenerateFailureEntries(validation);
  return { role: "user", content: renderRegenerateFeedbackText(entries) };
}

export const REGENERATE_V1_TEMPLATE_CONTENT = REGENERATE_V1_TEMPLATE;
