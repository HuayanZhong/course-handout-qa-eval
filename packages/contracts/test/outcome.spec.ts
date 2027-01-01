import { describe, expect, it } from "vitest";

import { OUTCOMES, outcomeSchema } from "../src/index";

describe("outcomeSchema", () => {
  it("accepts every documented outcome value", () => {
    for (const outcome of OUTCOMES) {
      expect(outcomeSchema.parse(outcome)).toBe(outcome);
    }
  });

  it("rejects an unknown outcome", () => {
    expect(outcomeSchema.safeParse("unknown_outcome").success).toBe(false);
  });
});
