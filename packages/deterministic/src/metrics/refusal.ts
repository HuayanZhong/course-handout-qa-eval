/**
 * 未覆盖题正确拒答统计（模块 4，REQ-M4-001 F-16 / AC-18）。
 *
 * - 对 `questionType = not_covered_by_handout` 的题项：`refusalCorrect = outcome ∈
 *   { no_retrieval, citation_check_failed, model_judged_not_covered }`；`answered` 记为拒答错误；
 * - `refusalAccuracy = 正确拒答题项数 ÷ 未覆盖题项数`（无未覆盖题时为 `null`）；
 * - 非未覆盖题项不计入拒答正确数（只进入其它指标的分母 / 0 分口径）。
 *
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

import type { EvaluationRefusalSummary, Outcome, QuestionType } from "@handout/contracts";

export const REFUSAL_CORRECT_OUTCOMES = [
  "no_retrieval",
  "citation_check_failed",
  "model_judged_not_covered",
] as const;

export type RefusalCorrectOutcome = (typeof REFUSAL_CORRECT_OUTCOMES)[number];

export interface RefusalItemInput {
  questionType: QuestionType;
  outcome: Outcome;
}

/** 拒答统计（与契约 `evaluationRefusalSummarySchema` 严格一致）。 */
export type RefusalStats = EvaluationRefusalSummary;

const REFUSAL_CORRECT_OUTCOME_SET: ReadonlySet<string> = new Set(REFUSAL_CORRECT_OUTCOMES);

function isCorrectRefusalOutcome(outcome: Outcome): outcome is RefusalCorrectOutcome {
  return REFUSAL_CORRECT_OUTCOME_SET.has(outcome);
}

/** 题项级拒答是否正确：仅 `not_covered_by_handout` 题项可为 `true`，其余恒 `false`。 */
export function isRefusalCorrect(item: RefusalItemInput): boolean {
  return item.questionType === "not_covered_by_handout" && isCorrectRefusalOutcome(item.outcome);
}

/** 批量未覆盖题正确拒答统计。 */
export function computeRefusal(items: readonly RefusalItemInput[]): RefusalStats {
  let notCoveredItemCount = 0;
  let correctRefusalCount = 0;
  let incorrectAnswerCount = 0;
  for (const item of items) {
    if (item.questionType !== "not_covered_by_handout") {
      continue;
    }
    notCoveredItemCount += 1;
    if (isCorrectRefusalOutcome(item.outcome)) {
      correctRefusalCount += 1;
    } else {
      incorrectAnswerCount += 1;
    }
  }
  return {
    notCoveredItemCount,
    correctRefusalCount,
    incorrectAnswerCount,
    refusalAccuracy: notCoveredItemCount === 0 ? null : correctRefusalCount / notCoveredItemCount,
  };
}
