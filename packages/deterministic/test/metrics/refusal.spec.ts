import { describe, expect, it } from "vitest";

import { computeRefusal, isRefusalCorrect } from "../../src/index.ts";

describe("computeRefusal / isRefusalCorrect（AC-18）", () => {
  it("未覆盖题 3 种拒答 outcome 均算正确拒答，answered 算拒答错误", () => {
    for (const outcome of [
      "no_retrieval",
      "citation_check_failed",
      "model_judged_not_covered",
    ] as const) {
      expect(isRefusalCorrect({ questionType: "not_covered_by_handout", outcome })).toBe(true);
    }
    expect(isRefusalCorrect({ questionType: "not_covered_by_handout", outcome: "answered" })).toBe(
      false,
    );
  });

  it("非未覆盖题无论 outcome 均不计为拒答正确", () => {
    for (const outcome of [
      "answered",
      "no_retrieval",
      "citation_check_failed",
      "model_judged_not_covered",
    ] as const) {
      expect(isRefusalCorrect({ questionType: "factual_query", outcome })).toBe(false);
    }
  });

  it("批量统计：正确拒答率 = 正确拒答 ÷ 未覆盖题数；无未覆盖题返回 null", () => {
    const stats = computeRefusal([
      { questionType: "not_covered_by_handout", outcome: "no_retrieval" },
      { questionType: "not_covered_by_handout", outcome: "citation_check_failed" },
      { questionType: "not_covered_by_handout", outcome: "model_judged_not_covered" },
      { questionType: "not_covered_by_handout", outcome: "answered" },
      { questionType: "factual_query", outcome: "answered" },
      { questionType: "factual_query", outcome: "no_retrieval" },
    ]);
    expect(stats).toEqual({
      notCoveredItemCount: 4,
      correctRefusalCount: 3,
      incorrectAnswerCount: 1,
      refusalAccuracy: 0.75,
    });

    expect(
      computeRefusal([
        { questionType: "factual_query", outcome: "no_retrieval" },
        { questionType: "concept_definition", outcome: "answered" },
      ]),
    ).toEqual({
      notCoveredItemCount: 0,
      correctRefusalCount: 0,
      incorrectAnswerCount: 0,
      refusalAccuracy: null,
    });
  });
});
