import { describe, expect, it } from "vitest";
import { OUTCOMES } from "@handout/contracts";

import {
  decideAfterValidation,
  validateModelOutput,
  type ValidationChunk,
  type ValidationResult,
} from "../src/index";

const chunks: ValidationChunk[] = [
  {
    chunkId: "chunk-a",
    text: "进程调度采用时间片轮转算法。",
    pageSpans: [{ page: 12, charStart: 0, charEnd: 14 }],
  },
  {
    chunkId: "chunk-b",
    text: "内存管理采用分页机制。",
    pageSpans: [{ page: 20, charStart: 0, charEnd: 11 }],
  },
];
const allowed = ["chunk-a", "chunk-b"];

const goodCitationA = {
  claimText: "进程调度采用时间片轮转算法",
  citationId: "chunk-a",
  quotedText: "时间片轮转算法",
  citedPage: 12,
  rationale: "片段明确说明",
};
const goodCitationB = {
  claimText: "内存管理采用分页机制",
  citationId: "chunk-b",
  quotedText: "分页机制",
  citedPage: 20,
  rationale: "片段明确说明",
};
const badPageCitationB = { ...goodCitationB, citedPage: 99 };

function validate(rawOutput: unknown): ValidationResult {
  return validateModelOutput({ rawOutput, allowedChunkIds: allowed, chunks });
}

const v1Pass = validate({
  answer: "进程调度采用时间片轮转算法。",
  notCovered: false,
  citations: [goodCitationA],
});
const v1NotCovered = validate({ answer: "", notCovered: true, citations: [] });
const v1Fail = validate({
  answer: "混合作答",
  notCovered: false,
  citations: [goodCitationA, badPageCitationB],
});
const v1SchemaInvalid = validate({ answer: "答案", notCovered: false, citations: [] });
const v2Pass = validate({
  answer: "内存管理采用分页机制。",
  notCovered: false,
  citations: [goodCitationB],
});
const v2Partial = validate({
  answer: "进程调度采用时间片轮转算法。内存管理采用分页机制。",
  notCovered: false,
  citations: [goodCitationA, badPageCitationB],
});
const v2AllFail = validate({
  answer: "混合作答",
  notCovered: false,
  citations: [badPageCitationB, { ...goodCitationA, citedPage: 99 }],
});
const v2NotCovered = validate({ answer: "", notCovered: true, citations: [] });
const v2SchemaInvalid = validate({ answer: "", notCovered: false, citations: [] });

describe("decideAfterValidation", () => {
  it("returns answered with regeneratedCount=0 when V1 passes", () => {
    const decision = decideAfterValidation({ v1: v1Pass, v2: null, regenerated: false });
    expect(decision.outcome).toBe("answered");
    expect(decision.needsRegeneration).toBe(false);
    expect(decision.regeneratedCount).toBe(0);
    expect(decision.generationCallCount).toBe(1);
    expect(decision.keptItems).toHaveLength(1);
    expect(decision.keptItems[0]?.citationId).toBe("chunk-a");
    expect(decision.droppedItems).toEqual([]);
  });

  it("returns model_judged_not_covered with regeneratedCount=0 when V1 declares notCovered", () => {
    const decision = decideAfterValidation({ v1: v1NotCovered, v2: null, regenerated: false });
    expect(decision.outcome).toBe("model_judged_not_covered");
    expect(decision.needsRegeneration).toBe(false);
    expect(decision.regeneratedCount).toBe(0);
    expect(decision.generationCallCount).toBe(1);
    expect(decision.keptItems).toEqual([]);
  });

  it("requests regeneration once when V1 fails localization checks (manual or schema)", () => {
    for (const v1 of [v1Fail, v1SchemaInvalid]) {
      const decision = decideAfterValidation({ v1, v2: null, regenerated: false });
      expect(decision.needsRegeneration).toBe(true);
      expect(decision.outcome).toBeNull();
      expect(decision.regeneratedCount).toBe(0);
      expect(decision.generationCallCount).toBe(1);
    }
  });

  it("handles the V2 notCovered boundary (architect C3-2)", () => {
    const decision = decideAfterValidation({ v1: v1Fail, v2: v2NotCovered, regenerated: true });
    expect(decision.outcome).toBe("model_judged_not_covered");
    expect(decision.needsRegeneration).toBe(false);
    expect(decision.regeneratedCount).toBe(1);
    expect(decision.generationCallCount).toBe(2);
    expect(decision.keptItems).toEqual([]);
    expect(decision.droppedItems).toEqual([]);
  });

  it("returns answered with regeneratedCount=1 when V2 passes", () => {
    const decision = decideAfterValidation({ v1: v1Fail, v2: v2Pass, regenerated: true });
    expect(decision.outcome).toBe("answered");
    expect(decision.regeneratedCount).toBe(1);
    expect(decision.generationCallCount).toBe(2);
    expect(decision.keptItems).toHaveLength(1);
    expect(decision.keptItems[0]?.citationId).toBe("chunk-b");
    expect(decision.droppedItems).toEqual([]);
  });

  it("drops only failed V2 items and keeps passing ones (1 pass + 1 fail)", () => {
    const decision = decideAfterValidation({ v1: v1Fail, v2: v2Partial, regenerated: true });
    expect(decision.outcome).toBe("answered");
    expect(decision.regeneratedCount).toBe(1);
    expect(decision.generationCallCount).toBe(2);
    expect(decision.keptItems.map((item) => item.citationId)).toEqual(["chunk-a"]);
    expect(decision.droppedItems).toEqual([
      { citationId: "chunk-b", reason: "cited_page_mismatch", index: 1 },
    ]);
  });

  it("does not merge V1 passing items when deciding from V2 output", () => {
    // V1 有 1 条通过（chunk-a），V2 全部不通过 → 只看 V2 → 整答降级。
    const v2OnlyBad = validate({
      answer: "混合作答",
      notCovered: false,
      citations: [badPageCitationB],
    });
    const decision = decideAfterValidation({ v1: v1Fail, v2: v2OnlyBad, regenerated: true });
    expect(decision.outcome).toBe("citation_check_failed");
    expect(decision.keptItems).toEqual([]);
    expect(decision.droppedItems).toEqual([
      { citationId: "chunk-b", reason: "cited_page_mismatch", index: 0 },
    ]);
  });

  it("degrades to citation_check_failed when all V2 items fail", () => {
    const decision = decideAfterValidation({ v1: v1Fail, v2: v2AllFail, regenerated: true });
    expect(decision.outcome).toBe("citation_check_failed");
    expect(decision.regeneratedCount).toBe(1);
    expect(decision.generationCallCount).toBe(2);
    expect(decision.keptItems).toEqual([]);
    expect(decision.droppedItems).toHaveLength(2);
    expect(decision.droppedItems.every((item) => item.reason === "cited_page_mismatch")).toBe(true);
  });

  it("degrades to citation_check_failed when both attempts fail schema, without schema_invalid in droppedItems", () => {
    const decision = decideAfterValidation({
      v1: v1SchemaInvalid,
      v2: v2SchemaInvalid,
      regenerated: true,
    });
    expect(decision.outcome).toBe("citation_check_failed");
    expect(decision.regeneratedCount).toBe(1);
    expect(decision.generationCallCount).toBe(2);
    expect(decision.keptItems).toEqual([]);
    expect(decision.droppedItems).toEqual([]);
  });

  it("only ever produces one of the four OUTCOMES for final decisions", () => {
    const scenarios: Array<[ValidationResult, ValidationResult | null, boolean]> = [
      [v1Pass, null, false],
      [v1NotCovered, null, false],
      [v1Fail, v2Pass, true],
      [v1Fail, v2Partial, true],
      [v1Fail, v2AllFail, true],
      [v1Fail, v2NotCovered, true],
      [v1SchemaInvalid, v2SchemaInvalid, true],
    ];
    for (const [v1, v2, regenerated] of scenarios) {
      const decision = decideAfterValidation({ v1, v2, regenerated });
      expect(decision.outcome).not.toBeNull();
      expect(OUTCOMES).toContain(decision.outcome);
      expect((decision.regeneratedCount === 1) === (decision.generationCallCount === 2)).toBe(true);
    }
  });

  it("throws when regenerated=true without v2", () => {
    expect(() => decideAfterValidation({ v1: v1Fail, v2: null, regenerated: true })).toThrow(
      RangeError,
    );
  });
});
