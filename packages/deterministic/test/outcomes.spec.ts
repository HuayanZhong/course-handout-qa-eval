import { describe, expect, it } from "vitest";

import { summarizeOutcomes } from "../src/index";

describe("summarizeOutcomes", () => {
  it("counts each outcome value deterministically", () => {
    expect(
      summarizeOutcomes(["answered", "answered", "no_retrieval", "citation_check_failed"]),
    ).toEqual({
      answered: 2,
      no_retrieval: 1,
      citation_check_failed: 1,
      model_judged_not_covered: 0,
    });
  });

  it("returns zero counts for an empty sample", () => {
    expect(summarizeOutcomes([])).toEqual({
      answered: 0,
      no_retrieval: 0,
      citation_check_failed: 0,
      model_judged_not_covered: 0,
    });
  });
});
