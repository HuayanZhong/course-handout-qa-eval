import { describe, expect, it } from "vitest";

import { appInfoSchema, IPC_CHANNELS } from "../src/ipc/index";

describe("ipc app contract", () => {
  it("uses a namespaced channel name", () => {
    expect(IPC_CHANNELS.appInfo).toBe("app:info");
  });

  it("accepts valid app info", () => {
    const parsed = appInfoSchema.parse({ name: "course-handout-qa-eval", version: "0.0.0" });
    expect(parsed).toEqual({ name: "course-handout-qa-eval", version: "0.0.0" });
  });

  it("rejects app info with an empty name", () => {
    expect(appInfoSchema.safeParse({ name: "", version: "0.0.0" }).success).toBe(false);
    expect(appInfoSchema.safeParse({ name: "app" }).success).toBe(false);
  });
});
