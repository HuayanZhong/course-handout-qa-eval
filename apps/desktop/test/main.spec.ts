import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const windowOptions: Record<string, unknown>[] = [];
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const onHeadersReceived = vi.fn<(listener: (...args: unknown[]) => void) => void>();
  const whenReady = vi.fn<() => Promise<void>>(() => Promise.resolve());
  return { windowOptions, handlers, onHeadersReceived, whenReady };
});

vi.mock("electron", () => {
  class MockBrowserWindow {
    static getAllWindows = vi.fn<() => unknown[]>(() => []);
    webContents = {
      setWindowOpenHandler: vi.fn<(handler: unknown) => void>(),
      on: vi.fn<(event: string, listener: (...args: unknown[]) => void) => void>(),
    };
    once = vi.fn<(event: string, listener: (...args: unknown[]) => void) => void>();
    show = vi.fn<() => void>();
    loadURL = vi.fn<(url: string) => Promise<void>>(() => Promise.resolve());
    constructor(options: Record<string, unknown>) {
      mocks.windowOptions.push(options);
    }
  }

  return {
    app: {
      getName: vi.fn<() => string>(() => "course-handout-qa-eval"),
      getVersion: vi.fn<() => string>(() => "0.0.0"),
      whenReady: mocks.whenReady,
      on: vi.fn<(event: string, listener: (...args: unknown[]) => void) => void>(),
      quit: vi.fn<() => void>(),
    },
    BrowserWindow: MockBrowserWindow,
    ipcMain: {
      handle: vi.fn<(channel: string, handler: (...args: unknown[]) => unknown) => void>(
        (channel, handler) => {
          mocks.handlers.set(channel, handler);
        },
      ),
    },
    session: {
      defaultSession: {
        webRequest: { onHeadersReceived: mocks.onHeadersReceived },
      },
    },
  };
});

describe("desktop main process", () => {
  it("bootstraps a hardened window and registers the whitelisted IPC handler", async () => {
    const mainModule = await import("../src/main/index");

    await vi.waitFor(() => {
      expect(mocks.windowOptions.length).toBe(1);
    });

    const options = mocks.windowOptions[0];
    expect(options?.webPreferences).toEqual({
      preload: expect.stringMatching(/preload[\\/]index\.js$/),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    });
    expect(mainModule.CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
    expect(mocks.onHeadersReceived).toHaveBeenCalledTimes(1);

    const handler = mocks.handlers.get("app:info");
    expect(handler).toBeTypeOf("function");
    expect(handler?.()).toEqual({ name: "course-handout-qa-eval", version: "0.0.0" });
  });
});
