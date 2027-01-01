/**
 * outcome 唯一判定纯函数（架构师 C5-8）—— 只产出 `OUTCOMES` 四值之一（中间态 `needsRegeneration`
 * 时 outcome 为 null，由编排层触发重生成后再次调用；`no_retrieval` 由检索层在无候选时直接输出同枚举）。
 *
 * 判定顺序（REQ F-16 / F-19～F-21、架构师 C3-2）：
 * 1. V1 Schema 通过且 `notCovered=true` → `model_judged_not_covered`（regen=0、genCall=1）；
 * 2. V1 通过 → `answered`（regen=0、genCall=1）；
 * 3. V1 不通过且尚未重生成 → `needsRegeneration=true`（outcome=null，genCall=1）；
 * 4. V2 Schema 通过且 `notCovered=true` → `model_judged_not_covered`（regen=1、genCall=2）；
 * 5. V2 通过 → `answered`（regen=1、genCall=2）；
 * 6. V2 仍不通过 → 仅按 V2 输出逐条删不通过项：
 *    - 有通过项 → `answered`（regen=1、genCall=2）+ `droppedItems`；
 *    - 无通过项 / 两次 Schema 均失败 → `citation_check_failed`（regen=1、genCall=2）。
 *    `schema_invalid` 是整答级失败，不进 `droppedItems`。
 */

import { OUTCOMES, type CitationFailureReason, type Outcome } from "@handout/contracts";

import type { CitationValidationItem, ValidationResult } from "./validate.ts";

/** 被删除的结论—引用对（只计 V2 校验后删除的项；`schema_invalid` 不入此）。 */
export interface DroppedCitationItem {
  citationId: string | null;
  reason: CitationFailureReason;
  index: number;
}

export interface DecideAfterValidationInput {
  v1: ValidationResult;
  v2?: ValidationResult | null;
  /** 是否已执行 V2 重生成。 */
  regenerated: boolean;
}

export interface DecideAfterValidationResult {
  /** 最终 outcome（四值之一）；仅 `needsRegeneration=true` 的中间态为 null。 */
  outcome: Outcome | null;
  /** V1 不通过且尚未重生成时为 true：编排层应带失败反馈重生成一次。 */
  needsRegeneration: boolean;
  regeneratedCount: 0 | 1;
  generationCallCount: 1 | 2;
  /** 保留的结论—引用对（来自最终生效的那次输出；`answered` 时非空）。 */
  keptItems: CitationValidationItem[];
  /** 仅 V2 校验后删除的结论—引用对。 */
  droppedItems: DroppedCitationItem[];
  /** 是否由模型显式判定未覆盖（`model_judged_not_covered`）。 */
  modelJudgedNotCovered: boolean;
}

function answerFrom(
  outcome: "answered" | "model_judged_not_covered",
  items: readonly CitationValidationItem[],
  regeneratedCount: 0 | 1,
  generationCallCount: 1 | 2,
): DecideAfterValidationResult {
  return {
    outcome,
    needsRegeneration: false,
    regeneratedCount,
    generationCallCount,
    keptItems: outcome === "answered" ? items.filter((item) => item.passed) : [],
    droppedItems: [],
    modelJudgedNotCovered: outcome === "model_judged_not_covered",
  };
}

function dropFailedV2Items(v2: ValidationResult): DroppedCitationItem[] {
  if (!v2.schemaOk || v2.notCovered !== false) {
    return [];
  }
  const dropped: DroppedCitationItem[] = [];
  for (const item of v2.items) {
    if (item.passed) {
      continue;
    }
    const reason = item.failureReasonCodes[0];
    if (reason === undefined || reason === "schema_invalid") {
      continue;
    }
    dropped.push({ citationId: item.citationId, reason, index: item.index });
  }
  return dropped;
}

export function decideAfterValidation(
  input: DecideAfterValidationInput,
): DecideAfterValidationResult {
  if (input.regenerated && (input.v2 === undefined || input.v2 === null)) {
    throw new RangeError("decideAfterValidation: regenerated=true 时必须提供 v2 校验结果");
  }
  const { v1 } = input;

  // 1. V1 显式未覆盖（Schema 通过且 notCovered=true）。
  if (v1.schemaOk && v1.notCovered === true) {
    return answerFrom("model_judged_not_covered", [], 0, 1);
  }
  // 2. V1 通过。
  if (v1.passed) {
    return answerFrom("answered", v1.items, 0, 1);
  }
  // 3. V1 不通过且尚未重生成。
  if (!input.regenerated || input.v2 === undefined || input.v2 === null) {
    return {
      outcome: null,
      needsRegeneration: true,
      regeneratedCount: 0,
      generationCallCount: 1,
      keptItems: [],
      droppedItems: [],
      modelJudgedNotCovered: false,
    };
  }

  const v2 = input.v2;
  // 4. V2 显式未覆盖边界（C3-2）。
  if (v2.schemaOk && v2.notCovered === true) {
    return answerFrom("model_judged_not_covered", [], 1, 2);
  }
  // 5. V2 通过。
  if (v2.passed) {
    return answerFrom("answered", v2.items, 1, 2);
  }
  // 6. V2 仍不通过：仅按 V2 输出逐条删。
  const droppedItems = dropFailedV2Items(v2);
  const keptItems =
    v2.schemaOk && v2.notCovered === false ? v2.items.filter((item) => item.passed) : [];
  if (keptItems.length > 0) {
    return {
      outcome: "answered",
      needsRegeneration: false,
      regeneratedCount: 1,
      generationCallCount: 2,
      keptItems,
      droppedItems,
      modelJudgedNotCovered: false,
    };
  }
  return {
    outcome: "citation_check_failed",
    needsRegeneration: false,
    regeneratedCount: 1,
    generationCallCount: 2,
    keptItems: [],
    droppedItems,
    modelJudgedNotCovered: false,
  };
}

/** 断言结果 outcome 属于 `OUTCOMES` 四值（测试 / 编排防御用）。 */
export function isOutcome(value: string): value is Outcome {
  return (OUTCOMES as readonly string[]).includes(value);
}
