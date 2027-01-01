import { describe, expect, it } from "vitest";

import { cn } from "../src/lib/utils";

describe("cn", () => {
  it("merges conflicting tailwind classes", () => {
    expect(cn("px-2", "px-4")).toBe("px-4");
  });

  it("keeps falsy and array inputs out of the result", () => {
    expect(cn("text-sm", undefined, false, ["font-semibold"])).toBe("text-sm font-semibold");
  });
});
