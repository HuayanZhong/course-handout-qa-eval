import { describe, expect, it } from "vitest";

import { GET } from "../src/app/api/health/route";

describe("GET /api/health", () => {
  it("returns ok JSON without external services", async () => {
    const response = GET();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "ok", service: "web" });
  });
});
