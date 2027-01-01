import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const exposed = new Map<string, Record<string, (...args: unknown[]) => unknown>>();
  const invoke = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    name: "course-handout-qa-eval",
    version: "0.0.0",
  }));
  return { exposed, invoke };
});

vi.mock("electron", () => ({
  contextBridge: {
    exposeInMainWorld: vi.fn<
      (apiKey: string, api: Record<string, (...args: unknown[]) => unknown>) => void
    >((apiKey, api) => {
      mocks.exposed.set(apiKey, api);
    }),
  },
  ipcRenderer: { invoke: mocks.invoke },
}));

describe("desktop preload", () => {
  it("exposes only the whitelisted desktopAPI and validates responses", async () => {
    await import("../src/preload/index");
    const api = mocks.exposed.get("desktopAPI");
    expect(api).toBeDefined();
    expect(Object.keys(api ?? {})).toEqual(["getAppInfo"]);
    await expect(api?.getAppInfo?.()).resolves.toEqual({
      name: "course-handout-qa-eval",
      version: "0.0.0",
    });
    expect(mocks.invoke).toHaveBeenCalledWith("app:info");
  });

  it("rejects malformed IPC responses", async () => {
    await import("../src/preload/index");
    const api = mocks.exposed.get("desktopAPI");
    mocks.invoke.mockResolvedValueOnce({ name: "" });
    const pending = api?.getAppInfo?.() as Promise<unknown>;
    await expect(pending).rejects.toThrow(/too small/i);
  });
});
