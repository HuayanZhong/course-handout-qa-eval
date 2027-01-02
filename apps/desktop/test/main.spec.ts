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
  focus: () => void;
  restore: () => void;
  isMinimized: () => boolean;
  isDestroyed: () => boolean;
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
  const appListeners = new Map<string, Listener>();
  const requestSingleInstanceLock = vi.fn<() => boolean>(() => true);
  const quit = vi.fn<() => void>();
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
    appListeners,
    requestSingleInstanceLock,
    quit,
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
    focus = vi.fn<() => void>();
    restore = vi.fn<() => void>();
    isMinimized = vi.fn<() => boolean>(() => true);
    isDestroyed = vi.fn<() => boolean>(() => false);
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
      isPackaged: false,
      getName: vi.fn<() => string>(() => "course-handout-qa-eval"),
      getVersion: vi.fn<() => string>(() => "0.0.0"),
      whenReady: mocks.whenReady,
      requestSingleInstanceLock: mocks.requestSingleInstanceLock,
      on: vi.fn<(event: string, listener: Listener) => void>((event, listener) => {
        mocks.appListeners.set(event, listener);
      }),
      quit: mocks.quit,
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

const EXPECTED_PRODUCTION_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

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
    expect(mainModule.PRODUCTION_CONTENT_SECURITY_POLICY).toBe(EXPECTED_PRODUCTION_CSP);
    expect(mocks.requestSingleInstanceLock).toHaveBeenCalled();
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
  }, 20_000);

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
  }, 20_000);

  it("guards navigation, new windows and applies the production CSP baseline", async () => {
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

    const production = mainModule.PRODUCTION_CONTENT_SECURITY_POLICY;
    for (const directive of [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ]) {
      expect(production).toContain(directive);
    }
    expect(production).not.toContain("unsafe-eval");
    expect(production).not.toMatch(/https?:\/\//);
    expect(production).not.toMatch(/wss?:\/\//);
    expect(production).not.toContain("*");
  }, 20_000);

  it("removes existing CSP headers case-insensitively and writes a single policy", async () => {
    const mainModule = await import("../src/main/index");
    await vi.waitFor(() => {
      expect(mocks.windows.length).toBe(1);
    });

    const onHeadersReceived = mocks.securityHeaderListeners[0];
    expect(onHeadersReceived).toBeTypeOf("function");
    const callback = vi.fn<(details: { responseHeaders: Record<string, string[]> }) => void>();
    onHeadersReceived?.(
      {
        responseHeaders: {
          "X-Test": ["1"],
          "content-security-policy": ["script-src 'none'"],
          "Content-Security-Policy": ["default-src *"],
          "CONTENT-SECURITY-POLICY": ["img-src *"],
        },
      },
      callback,
    );

    const result = callback.mock.calls[0]?.[0];
    expect(result).toBeDefined();
    const headers = result?.responseHeaders ?? {};
    const cspKeys = Object.keys(headers).filter(
      (key) => key.toLowerCase() === "content-security-policy",
    );
    expect(cspKeys).toEqual(["Content-Security-Policy"]);
    expect(headers["Content-Security-Policy"]).toEqual([
      mainModule.PRODUCTION_CONTENT_SECURITY_POLICY,
    ]);
    expect(headers["X-Test"]).toEqual(["1"]);
  }, 20_000);

  it("resolves production CSP unless explicitly running next dev with a runtime port", async () => {
    const mainModule = await import("../src/main/index");

    // 打包产物 / 生产环境：即使误设 MULTICA_PORT 也不命中开发分支
    expect(
      mainModule.resolveContentSecurityPolicy({
        isPackaged: true,
        env: { NODE_ENV: "development", MULTICA_PORT: "3100" },
      }),
    ).toBe(EXPECTED_PRODUCTION_CSP);
    expect(
      mainModule.resolveContentSecurityPolicy({
        isPackaged: false,
        env: { NODE_ENV: "production", MULTICA_PORT: "3100" },
      }),
    ).toBe(EXPECTED_PRODUCTION_CSP);

    // 未设置 / 非法端口 / 非显式 development：保持生产常量
    for (const env of [
      { NODE_ENV: "development" },
      { NODE_ENV: "development", MULTICA_PORT: "" },
      { NODE_ENV: "development", MULTICA_PORT: "abc" },
      { NODE_ENV: "development", MULTICA_PORT: "70000" },
      { MULTICA_PORT: "3100" },
      { NODE_ENV: "test", MULTICA_PORT: "3100" },
      { NODE_ENV: "staging", MULTICA_PORT: "3100" },
    ]) {
      expect(mainModule.resolveContentSecurityPolicy({ isPackaged: false, env })).toBe(
        EXPECTED_PRODUCTION_CSP,
      );
    }

    // 显式开发模式（未打包 + NODE_ENV=development + 运行期端口）：追加 HMR 与 unsafe-eval
    const devA = mainModule.resolveContentSecurityPolicy({
      isPackaged: false,
      env: { NODE_ENV: "development", MULTICA_PORT: "3100" },
    });
    expect(devA).toContain("ws://localhost:3100");
    expect(devA).toContain("'unsafe-eval'");
    expect(devA).toContain("connect-src 'self' ws://localhost:3100");
    expect(devA).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
    // 生产常量的其余指令保持不变
    expect(mainModule.resolveContentSecurityPolicy({ isPackaged: false, env: {} })).not.toContain(
      "unsafe-eval",
    );

    // 端口取自运行期实际端口，不写死
    const devB = mainModule.resolveContentSecurityPolicy({
      isPackaged: false,
      env: { NODE_ENV: "development", MULTICA_PORT: "4123" },
    });
    expect(devB).toContain("ws://localhost:4123");
    expect(devB).not.toContain("3100");
    expect(mainModule.parseDevServerPort("4123")).toBe(4123);
    expect(mainModule.parseDevServerPort("0")).toBeNull();
    expect(mainModule.parseDevServerPort("-1")).toBeNull();
    expect(mainModule.parseDevServerPort(" 3100 ")).toBe(3100);
    expect(mainModule.parseDevServerPort(undefined)).toBeNull();
  }, 20_000);

  it("acquires the single instance lock and focuses the existing window on second-instance", async () => {
    await import("../src/main/index");
    await vi.waitFor(() => {
      expect(mocks.windows.length).toBe(1);
    });
    const listener = mocks.appListeners.get("second-instance");
    expect(listener).toBeTypeOf("function");
    const window = mocks.windows[0];
    listener?.({}, [], process.cwd(), {});
    expect(window?.isMinimized).toHaveBeenCalled();
    expect(window?.restore).toHaveBeenCalledTimes(1);
    expect(window?.show).toHaveBeenCalled();
    expect(window?.focus).toHaveBeenCalledTimes(1);
  });
});
