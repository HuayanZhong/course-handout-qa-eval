import { describe, expect, it } from "vitest";

import { healthResponseSchema } from "../src/index";

describe("healthResponseSchema", () => {
  it("accepts ok and degraded health responses", () => {
    expect(healthResponseSchema.parse({ status: "ok", service: "api" })).toEqual({
      status: "ok",
      service: "api",
    });
    expect(healthResponseSchema.parse({ status: "degraded", service: "api" })).toEqual({
      status: "degraded",
      service: "api",
    });
  });

  it("rejects an unknown status, empty service or missing field", () => {
    expect(healthResponseSchema.safeParse({ status: "down", service: "api" }).success).toBe(false);
    expect(healthResponseSchema.safeParse({ status: "ok", service: "" }).success).toBe(false);
    expect(healthResponseSchema.safeParse({ service: "api" }).success).toBe(false);
    expect(healthResponseSchema.safeParse({ status: "ok" }).success).toBe(false);
  });
});
