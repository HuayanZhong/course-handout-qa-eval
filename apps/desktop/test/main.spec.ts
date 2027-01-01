import { describe, expect, it, vi } from "vitest";

type Listener = (...args: unknown[]) => unknown;

interface MockWebContents {
  id: number;
  mainFrame: { id: number };
  setWindowOpenHandler: (handler: (details: unknown) => unknown) => void;
  on: (event: string, listener: Listener) => void;
}

interface MockWindow {
  webContents: MockWebContents;
  once: (event: string, listener: Listener) => void;
  on: (event: string, listener: Listener) => void;
  show: () => void;
  loadURL: (url: string) => Promise<void>;
}

const mocks = vi.hoisted(() => {
  const windowOptions: Record<string, unknown>[] = [];
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const securityHeaderListeners: Listener[] = [];
  const onHeadersReceived = vi.fn<(listener: Listener) => void>((listener) => {
    securityHeaderListeners.push(listener);
  });
  const whenReady = vi.fn<() => Promise<void>>(() => Promise.resolve());
  const windows: MockWindow[] = [];
  const webContentsListeners = new Map<string, Listener>();
  const windowListeners = new Map<string, Listener>();
  const windowOpenHandler: { current?: (details: unknown) => unknown } = {};
  let nextWebContentsId = 1;
  return {
    windowOptions,
    handlers,
    onHeadersReceived,
    securityHeaderListeners,
    whenReady,
    windows,
    webContentsListeners,
    windowListeners,
    windowOpenHandler,
    nextWebContentsId: () => nextWebContentsId++,
  };
});

vi.mock("electron", () => {
  class MockBrowserWindow {
    static getAllWindows = vi.fn<() => unknown[]>(() => []);
    webContents: MockWebContents;
    once = vi.fn<(event: string, listener: Listener) => void>((event, listener) => {
      mocks.windowListeners.set(event, listener);
    });
    on = vi.fn<(event: string, listener: Listener) => void>((event, listener) => {
      mocks.windowListeners.set(event, listener);
    });
    show = vi.fn<() => void>();
    loadURL = vi.fn<(url: string) => Promise<void>>(() => Promise.resolve());

    constructor(options: Record<string, unknown>) {
      const webContents: MockWebContents = {
        id: mocks.nextWebContentsId(),
        mainFrame: { id: 1 },
        setWindowOpenHandler: vi.fn<(handler: (details: unknown) => unknown) => void>((handler) => {
          mocks.windowOpenHandler.current = handler;
        }),
        on: vi.fn<(event: string, listener: Listener) => void>((event, listener) => {
          mocks.webContentsListeners.set(event, listener);
        }),
      };
      this.webContents = webContents;
      mocks.windowOptions.push(options);
      mocks.windows.push(this);
    }
  }

  return {
    app: {
      getName: vi.fn<() => string>(() => "course-handout-qa-eval"),
      getVersion: vi.fn<() => string>(() => "0.0.0"),
      whenReady: mocks.whenReady,
      on: vi.fn<(event: string, listener: Listener) => void>(),
      quit: vi.fn<() => void>(),
    },
    BrowserWindow: MockBrowserWindow,
    ipcMain: {
      handle: vi.fn<
        (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => void
      >((channel, handler) => {
        mocks.handlers.set(channel, handler);
      }),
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

    const mainWindow = mocks.windows[0];
    expect(mainWindow).toBeDefined();
    const handler = mocks.handlers.get("app:info");
    expect(handler).toBeTypeOf("function");
    expect(
      handler?.({
        sender: mainWindow?.webContents,
        senderFrame: mainWindow?.webContents.mainFrame,
      }),
    ).toEqual({ name: "course-handout-qa-eval", version: "0.0.0" });
  });

  it("rejects IPC calls from a non-main-window source", async () => {
    await import("../src/main/index");

    await vi.waitFor(() => {
      expect(mocks.windows.length).toBe(1);
    });

    const mainWindow = mocks.windows[0];
    expect(mainWindow).toBeDefined();
    const handler = mocks.handlers.get("app:info");
    expect(handler).toBeTypeOf("function");
    const mainWebContents = mainWindow?.webContents;
    const otherWebContents = { id: 99, mainFrame: { id: 1 } };

    // 子 frame（同一 webContents 但非主 frame）
    expect(() => handler?.({ sender: mainWebContents, senderFrame: { id: 2 } })).toThrow(
      /untrusted sender/i,
    );
    // senderFrame 为空
    expect(() => handler?.({ sender: mainWebContents, senderFrame: null })).toThrow(
      /untrusted sender/i,
    );
    // 其他 webContents（即便 frame 看起来相同）
    expect(() =>
      handler?.({
        sender: otherWebContents,
        senderFrame: mainWindow?.webContents.mainFrame,
      }),
    ).toThrow(/untrusted sender/i);
  });

  it("guards navigation, new windows and applies key CSP directives", async () => {
    const mainModule = await import("../src/main/index");

    await vi.waitFor(() => {
      expect(mocks.windows.length).toBe(1);
    });

    const preventDefault = vi.fn<() => void>();
    const willNavigate = mocks.webContentsListeners.get("will-navigate");
    expect(willNavigate).toBeTypeOf("function");
    willNavigate?.({ preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);

    expect(mocks.windowOpenHandler.current).toBeTypeOf("function");
    expect(mocks.windowOpenHandler.current?.({ url: "https://example.com" })).toEqual({
      action: "deny",
    });

    for (const directive of [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "connect-src 'self'",
    ]) {
      expect(mainModule.CONTENT_SECURITY_POLICY).toContain(directive);
    }

    const onHeadersReceived = mocks.securityHeaderListeners[0];
    expect(onHeadersReceived).toBeTypeOf("function");
    const callback = vi.fn<(details: { responseHeaders: Record<string, string[]> }) => void>();
    onHeadersReceived?.({ responseHeaders: { "X-Test": ["1"] } }, callback);
    expect(callback).toHaveBeenCalledWith({
      responseHeaders: {
        "X-Test": ["1"],
        "Content-Security-Policy": [mainModule.CONTENT_SECURITY_POLICY],
      },
    });
  });
});
