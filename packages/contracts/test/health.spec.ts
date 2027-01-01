import { describe, expect, it } from "vitest";

import { healthResponseSchema } from "../src/index";

describe("healthResponseSchema", () => {
  it("accepts a valid health response", () => {
    expect(healthResponseSchema.parse({ status: "ok", service: "api" })).toEqual({
      status: "ok",
      service: "api",
    });
  });

  it("rejects a non-ok status or empty service", () => {
    expect(healthResponseSchema.safeParse({ status: "degraded", service: "api" }).success).toBe(
      false,
    );
    expect(healthResponseSchema.safeParse({ status: "ok", service: "" }).success).toBe(false);
  });
});
