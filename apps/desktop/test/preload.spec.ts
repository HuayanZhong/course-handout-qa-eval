import { beforeEach, describe, expect, it, vi } from "vitest";

import { HANDOUT_IPC_CHANNELS, IPC_CHANNELS } from "@handout/contracts/ipc";

type Listener = (...args: unknown[]) => void;

const mocks = vi.hoisted(() => {
  const exposed = new Map<string, Record<string, (...args: unknown[]) => unknown>>();
  const invoke = vi.fn<(...args: unknown[]) => Promise<unknown>>();
  const listeners = new Map<string, Set<Listener>>();
  const on = vi.fn<(channel: string, listener: Listener) => void>((channel, listener) => {
    const set = listeners.get(channel) ?? new Set<Listener>();
    set.add(listener);
    listeners.set(channel, set);
  });
  const removeListener = vi.fn<(channel: string, listener: Listener) => void>(
    (channel, listener) => {
      listeners.get(channel)?.delete(listener);
    },
  );
  const emit = (channel: string, payload: unknown): void => {
    for (const listener of listeners.get(channel) ?? []) {
      listener({}, payload);
    }
  };
  return { exposed, invoke, listeners, on, removeListener, emit };
});

vi.mock("electron", () => ({
  contextBridge: {
    exposeInMainWorld: vi.fn<
      (apiKey: string, api: Record<string, (...args: unknown[]) => unknown>) => void
    >((apiKey, api) => {
      mocks.exposed.set(apiKey, api);
    }),
  },
  ipcRenderer: {
    invoke: mocks.invoke,
    on: mocks.on,
    removeListener: mocks.removeListener,
  },
}));

function ok(data: unknown): { ok: true; data: unknown } {
  return { ok: true, data };
}

function getApi() {
  const api = mocks.exposed.get("desktopAPI");
  if (api === undefined) {
    throw new Error("desktopAPI not exposed");
  }
  return api as Record<string, any>;
}

describe("desktop preload", () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.exposed.clear();
    mocks.invoke.mockReset();
    mocks.on.mockClear();
    mocks.removeListener.mockClear();
    mocks.listeners.clear();
  });

  it("exposes only the whitelisted desktopAPI domains and validates responses", async () => {
    mocks.invoke.mockImplementation(async (channel: unknown) => {
      if (channel === IPC_CHANNELS.appInfo) {
        return { name: "course-handout-qa-eval", version: "0.0.0" };
      }
      if (channel === HANDOUT_IPC_CHANNELS.listVersions) {
        return ok({ schemaVersion: 1, versions: [] });
      }
      throw new Error(`unexpected channel ${String(channel)}`);
    });
    await import("../src/preload/index");
    const api = getApi();
    expect(Object.keys(api)).toEqual(["getAppInfo", "handout", "parse", "structure"]);
    expect(Object.keys(api.handout ?? {})).toEqual([
      "pickFile",
      "import",
      "discardCandidate",
      "listVersions",
    ]);
    expect(Object.keys(api.parse ?? {})).toEqual(["start", "cancel", "onProgress"]);
    expect(Object.keys(api.structure ?? {})).toEqual([
      "getTree",
      "getParagraphs",
      "getMetadata",
      "changeLevel",
      "mergeNodes",
      "previewDelete",
      "deleteHeaderFooter",
      "listCorrections",
      "revert",
      "getHeaderFooterCandidates",
      "exportJson",
      "previewSource",
    ]);
    await expect(api.getAppInfo()).resolves.toEqual({
      name: "course-handout-qa-eval",
      version: "0.0.0",
    });
    expect(mocks.invoke).toHaveBeenCalledWith("app:info");
    await expect(api.handout.listVersions()).resolves.toEqual(
      ok({ schemaVersion: 1, versions: [] }),
    );
    expect(mocks.invoke).toHaveBeenLastCalledWith(HANDOUT_IPC_CHANNELS.listVersions, {});
  });

  it("rejects malformed IPC responses and invalid local inputs", async () => {
    await import("../src/preload/index");
    const api = getApi();
    mocks.invoke.mockResolvedValueOnce({ name: "" });
    await expect(api.getAppInfo()).rejects.toThrow(/too small/i);

    mocks.invoke.mockReset();
    await expect(api.handout.import({ title: "" })).rejects.toThrow(/too small/i);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("passes through ok:false envelopes unchanged", async () => {
    await import("../src/preload/index");
    const api = getApi();
    const envelope = {
      ok: false,
      error: {
        code: "HANDOUT_VERSION_NOT_FOUND",
        message: "未找到指定讲义版本",
        retryable: false,
      },
    };
    mocks.invoke.mockResolvedValue(envelope);
    await expect(api.structure.getTree({ handoutVersionId: "hv-1" })).resolves.toEqual(envelope);
  });

  it("validates progress events and unsubscribes cleanly", async () => {
    await import("../src/preload/index");
    const api = getApi();
    const received: unknown[] = [];
    const unsubscribe = api.parse.onProgress((event: unknown) => {
      received.push(event);
    });
    expect(mocks.on).toHaveBeenCalledWith(HANDOUT_IPC_CHANNELS.parseProgress, expect.any(Function));
    mocks.emit(HANDOUT_IPC_CHANNELS.parseProgress, { invalid: true });
    expect(received).toEqual([]);
    const event = {
      schemaVersion: 1,
      handoutVersionId: "hv-1",
      parseJobId: "pj-1",
      stage: "extracting",
      processed: 1,
      total: 2,
      percent: 50,
      status: "running",
      error: null,
    };
    mocks.emit(HANDOUT_IPC_CHANNELS.parseProgress, event);
    expect(received).toEqual([event]);
    unsubscribe();
    unsubscribe();
    expect(mocks.removeListener).toHaveBeenCalledTimes(1);
    mocks.emit(HANDOUT_IPC_CHANNELS.parseProgress, event);
    expect(received).toHaveLength(1);
  });
});
