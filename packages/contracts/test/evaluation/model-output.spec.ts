import { describe, expect, it } from "vitest";

import {
  createFaithfulnessOutputSchema,
  createSupportJudgeOutputSchema,
  faithfulnessOutputSchema,
  supportJudgeOutputSchema,
} from "../../src/index";
import { FIXED_CHUNK_ID } from "./fixtures";

describe("supportJudgeOutputSchema / createSupportJudgeOutputSchema", () => {
  const valid = {
    results: [
      { citationPairIndex: 0, supportLevel: "fully_supported", reason: "直接支持" },
      { citationPairIndex: 1, supportLevel: "partially_supported", reason: "部分支持" },
    ],
  };

  it("accepts valid output covering 0..N-1", () => {
    expect(supportJudgeOutputSchema.parse(valid)).toEqual(valid);
    expect(createSupportJudgeOutputSchema(2).safeParse(valid).success).toBe(true);
  });

  it("rejects missing / extra / duplicate / out-of-range pairs", () => {
    const schema = createSupportJudgeOutputSchema(2);
    expect(schema.safeParse({ results: [valid.results[0]] }).success).toBe(false);
    expect(
      schema.safeParse({
        results: [
          ...valid.results,
          { citationPairIndex: 2, supportLevel: "not_supported", reason: "越界" },
        ],
      }).success,
    ).toBe(false);
    expect(
      schema.safeParse({
        results: [valid.results[0], { ...valid.results[1], citationPairIndex: 0 }],
      }).success,
    ).toBe(false);
    expect(
      schema.safeParse({
        results: [
          { ...valid.results[0], citationPairIndex: 2 },
          { ...valid.results[1], citationPairIndex: 0 },
        ],
      }).success,
    ).toBe(false);
  });

  it("rejects unknown level / empty reason / unknown fields / illegal JSON shape", () => {
    const schema = createSupportJudgeOutputSchema(1);
    const baseItem = { citationPairIndex: 0, supportLevel: "fully_supported", reason: "理由" };
    for (const results of [
      [{ ...baseItem, supportLevel: "supported" }],
      [{ ...baseItem, reason: "   " }],
      [{ ...baseItem, extra: true }],
      [{ ...baseItem, claimId: "claim-1" }],
    ]) {
      expect(schema.safeParse({ results }).success).toBe(false);
    }
    expect(schema.safeParse("not-json-object").success).toBe(false);
    expect(schema.safeParse({ results: [baseItem], extra: true }).success).toBe(false);
  });
});

describe("faithfulnessOutputSchema / createFaithfulnessOutputSchema", () => {
  const assertions = [{ citationIds: [FIXED_CHUNK_ID, "chk_1111111111111111"] }];
  const schema = createFaithfulnessOutputSchema(assertions);

  it("accepts grounded with valid supporting citation ids and ungrounded with empty list", () => {
    expect(
      schema.safeParse({
        results: [{ assertionIndex: 0, grounded: true, supportingCitationIds: [FIXED_CHUNK_ID] }],
      }).success,
    ).toBe(true);
    expect(
      schema.safeParse({
        results: [{ assertionIndex: 0, grounded: false, supportingCitationIds: [] }],
      }).success,
    ).toBe(true);
    expect(faithfulnessOutputSchema).toBeDefined();
  });

  it("rejects grounded=true with empty ids and grounded=false with non-empty ids", () => {
    expect(
      schema.safeParse({
        results: [{ assertionIndex: 0, grounded: true, supportingCitationIds: [] }],
      }).success,
    ).toBe(false);
    expect(
      schema.safeParse({
        results: [{ assertionIndex: 0, grounded: false, supportingCitationIds: [FIXED_CHUNK_ID] }],
      }).success,
    ).toBe(false);
  });

  it("rejects supporting ids outside assertion citation set / duplicates", () => {
    expect(
      schema.safeParse({
        results: [
          { assertionIndex: 0, grounded: true, supportingCitationIds: ["chk_9999999999999999"] },
        ],
      }).success,
    ).toBe(false);
    expect(
      schema.safeParse({
        results: [
          {
            assertionIndex: 0,
            grounded: true,
            supportingCitationIds: [FIXED_CHUNK_ID, FIXED_CHUNK_ID],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("rejects missing / extra / duplicate assertions and unknown fields", () => {
    expect(schema.safeParse({ results: [] }).success).toBe(false);
    expect(
      schema.safeParse({
        results: [
          { assertionIndex: 0, grounded: true, supportingCitationIds: [FIXED_CHUNK_ID] },
          { assertionIndex: 0, grounded: false, supportingCitationIds: [] },
        ],
      }).success,
    ).toBe(false);
    expect(
      schema.safeParse({
        results: [{ assertionIndex: 1, grounded: false, supportingCitationIds: [] }],
      }).success,
    ).toBe(false);
    expect(
      schema.safeParse({
        results: [
          {
            assertionIndex: 0,
            grounded: true,
            supportingCitationIds: [FIXED_CHUNK_ID],
            extra: true,
          },
        ],
      }).success,
    ).toBe(false);
  });
});
