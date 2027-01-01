import { describe, expect, it } from "vitest";

import { formatLabel } from "../src/lib/format";

describe("formatLabel", () => {
  it("trims labels", () => {
    expect(formatLabel(" ok ")).toBe("ok");
  });
});
