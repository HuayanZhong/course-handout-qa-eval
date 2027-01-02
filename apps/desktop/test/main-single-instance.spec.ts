import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const quit = vi.fn<() => void>();
  const whenReady = vi.fn<() => Promise<void>>(() => Promise.resolve());
  const requestSingleInstanceLock = vi.fn<() => boolean>(() => false);
  const windowCtor = vi.fn<() => void>();
  const appOn = vi.fn<(...args: unknown[]) => unknown>();
  return { quit, whenReady, requestSingleInstanceLock, windowCtor, appOn };
});

vi.mock("electron", () => ({
  app: {
    isPackaged: false,
    getName: () => "course-handout-qa-eval",
    getVersion: () => "0.0.0",
    getPath: () => "C:\\unused",
    requestSingleInstanceLock: mocks.requestSingleInstanceLock,
    whenReady: mocks.whenReady,
    on: mocks.appOn,
    quit: mocks.quit,
  },
  BrowserWindow: class {
    readonly kind = "window";
    constructor() {
      mocks.windowCtor();
    }
  },
  ipcMain: { handle: vi.fn<(...args: unknown[]) => unknown>() },
  session: {
    defaultSession: { webRequest: { onHeadersReceived: vi.fn<(...args: unknown[]) => unknown>() } },
  },
}));

describe("desktop main single instance guard", () => {
  it("quits without bootstrapping when another instance holds the lock", async () => {
    await import("../src/main/index");
    expect(mocks.requestSingleInstanceLock).toHaveBeenCalledTimes(1);
    expect(mocks.quit).toHaveBeenCalledTimes(1);
    expect(mocks.whenReady).not.toHaveBeenCalled();
    expect(mocks.windowCtor).not.toHaveBeenCalled();
    expect(mocks.appOn).not.toHaveBeenCalledWith("second-instance", expect.any(Function));
  }, 20_000);
});
