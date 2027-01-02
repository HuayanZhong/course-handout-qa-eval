import fs from "node:fs";
import path from "node:path";

import { app, BrowserWindow, dialog, session, shell } from "electron";
import type { OpenDialogOptions, SaveDialogOptions } from "electron";

import { registerIpcHandlers } from "./ipc";
import { attachParseProgressEmitter } from "./ipc/progress";
import { InProcessParseExecutor, UtilityProcessParseExecutor } from "./parse/worker-host";
import { createDesktopRuntime } from "./runtime";
import type { DesktopRuntime } from "./runtime";

/**
 * 桌面端 CSP 基线（FOMA-33 计划 v2 §3.7 / B4；主进程为唯一权威，`next.config.ts` 不设第二份 CSP）。
 *
 * 生产指令基线：不含 `'unsafe-eval'`、不含任何外域；`connect-src 'self'` 保持渲染端只同源请求本机 BFF。
 * `script-src` 的 `'unsafe-inline'` 为 Next.js App Router 内联引导脚本所需（P1 可评估 nonce 收紧）。
 * 仅此一份指令来源：开发期在相同指令上覆盖 `script-src` / `connect-src`（追加 HMR），避免两处漂移。
 */
const BASE_DIRECTIVES: ReadonlyArray<readonly [string, string]> = [
  ["default-src", "'self'"],
  ["script-src", "'self' 'unsafe-inline'"],
  ["style-src", "'self' 'unsafe-inline'"],
  ["img-src", "'self' data:"],
  ["font-src", "'self'"],
  ["connect-src", "'self'"],
  ["object-src", "'none'"],
  ["base-uri", "'self'"],
  ["frame-ancestors", "'none'"],
];

function serializeDirectives(directives: ReadonlyArray<readonly [string, string]>): string {
  return directives.map(([name, values]) => `${name} ${values}`).join("; ");
}

function withDirectiveOverrides(
  overrides: Readonly<Record<string, string>>,
): ReadonlyArray<readonly [string, string]> {
  return BASE_DIRECTIVES.map(([name, values]) => [name, overrides[name] ?? values] as const);
}

export const PRODUCTION_CONTENT_SECURITY_POLICY = serializeDirectives(BASE_DIRECTIVES);

/**
 * 开发期 `next dev` 专用 CSP：仅在生产指令基础上追加 HMR（`ws://localhost:<运行期端口>` 与 `'unsafe-eval'`）。
 * 端口由运行期环境变量 `MULTICA_PORT` 提供（不写死），且只在显式开发模式下命中。
 */
export function buildDevContentSecurityPolicy(port: number): string {
  return serializeDirectives(
    withDirectiveOverrides({
      "script-src": "'self' 'unsafe-inline' 'unsafe-eval'",
      "connect-src": `'self' ws://localhost:${port}`,
    }),
  );
}

/** 解析运行期 `MULTICA_PORT`（仅接受 1..65535 的纯数字端口，否则视为未配置）。 */
export function parseDevServerPort(raw: string | undefined): number | null {
  if (raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const port = Number(trimmed);
  return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null;
}

export interface ContentSecurityPolicyEnvironment {
  /** `app.isPackaged`：打包产物恒为 true，不命中开发分支。 */
  isPackaged: boolean;
  /** 缺省读取 `process.env`（测试可注入）。 */
  env?: Record<string, string | undefined>;
}

/**
 * 解析当前运行的 CSP：
 * - 仅显式开发模式（未打包 + `NODE_ENV === "development"` + 运行期 `MULTICA_PORT` 为合法端口，对齐 `next dev`）走开发常量；
 * - 打包 / 生产 / `NODE_ENV` 缺失（即使误设 `MULTICA_PORT`）一律返回生产常量（不含 `'unsafe-eval'` 与 HMR 外域）。
 */
export function resolveContentSecurityPolicy(options: ContentSecurityPolicyEnvironment): string {
  const env = options.env ?? process.env;
  if (!options.isPackaged && env.NODE_ENV === "development") {
    const port = parseDevServerPort(env.MULTICA_PORT);
    if (port !== null) {
      return buildDevContentSecurityPolicy(port);
    }
  }
  return PRODUCTION_CONTENT_SECURITY_POLICY;
}

/**
 * 大小写不敏感删除已存在的 CSP 响应头后写入唯一值，避免重复头 / 双策略取交集。
 */
export function withSingleContentSecurityPolicy(
  responseHeaders: Record<string, string[]> | undefined,
  policy: string,
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(responseHeaders ?? {})) {
    if (key.toLowerCase() === "content-security-policy") {
      continue;
    }
    next[key] = [...value];
  }
  next["Content-Security-Policy"] = [policy];
  return next;
}

function applyContentSecurityPolicy(): void {
  const policy = resolveContentSecurityPolicy({ isPackaged: app.isPackaged });
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({ responseHeaders: withSingleContentSecurityPolicy(details.responseHeaders, policy) });
  });
}

export function createMainWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
  });

  // 骨架阶段不加载业务页面；后续加载 apps/web 的本机构建产物或本机 dev 服务。
  void mainWindow.loadURL("about:blank");

  return mainWindow;
}

let mainWindow: BrowserWindow | null = null;

function openMainWindow(): BrowserWindow {
  const window = createMainWindow();
  mainWindow = window;
  window.on("closed", () => {
    if (mainWindow === window) {
      mainWindow = null;
    }
  });
  return window;
}

function createRuntime(): DesktopRuntime {
  const workspaceRoot = path.join(app.getPath("userData"), "workspace");
  const workerEntryPath = path.join(__dirname, "parse", "worker-entry.mjs");
  const workerAvailable = fs.existsSync(workerEntryPath);
  if (!workerAvailable && app.isPackaged === true) {
    throw new Error("parse worker bundle is missing from packaged application");
  }
  const executor = workerAvailable
    ? new UtilityProcessParseExecutor(workerEntryPath)
    : new InProcessParseExecutor();

  const runtime = createDesktopRuntime({
    workspaceRoot,
    executor,
    pickFileDialog: async () => {
      const options: OpenDialogOptions = {
        properties: ["openFile"],
        filters: [{ name: "讲义文件", extensions: ["pdf", "pptx", "docx"] }],
      };
      const window = mainWindow;
      const result =
        window !== null
          ? await dialog.showOpenDialog(window, options)
          : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }
      return result.filePaths[0] ?? null;
    },
    saveJsonDialog: async (defaultFileName: string) => {
      const options: SaveDialogOptions = {
        defaultPath: defaultFileName,
        filters: [{ name: "JSON", extensions: ["json"] }],
      };
      const window = mainWindow;
      const result =
        window !== null
          ? await dialog.showSaveDialog(window, options)
          : await dialog.showSaveDialog(options);
      if (result.canceled || result.filePath === undefined || result.filePath.length === 0) {
        return null;
      }
      return result.filePath;
    },
    openPath: (filePath: string) => shell.openPath(filePath),
  });

  attachParseProgressEmitter(runtime, () => mainWindow);
  return runtime;
}

function bootstrap(): void {
  void app
    .whenReady()
    .then(() => {
      applyContentSecurityPolicy();
      let runtime: DesktopRuntime | undefined;
      if (typeof app.getPath === "function") {
        try {
          runtime = createRuntime();
        } catch {
          dialog.showErrorBox("启动失败", "本地解析组件缺失或损坏，无法启动应用。");
          app.quit();
          return;
        }
        void runtime.ensureReady().catch(() => {
          runtime?.logger.error("desktop.runtime_init_failed", {
            errorCode: "IPC_INTERNAL_ERROR",
          });
        });
      }
      registerIpcHandlers(() => mainWindow, runtime);
      openMainWindow();

      app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          openMainWindow();
        }
      });
    })
    .catch(() => {
      app.quit();
    });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}

function focusMainWindow(): void {
  const window = mainWindow;
  if (window === null || window.isDestroyed()) {
    return;
  }
  if (window.isMinimized()) {
    window.restore();
  }
  window.show();
  window.focus();
}

// 单实例锁：避免第二个实例启动对账清理首个实例正在使用的 staging / 工作区数据。
if (app.requestSingleInstanceLock()) {
  app.on("second-instance", () => {
    focusMainWindow();
  });
  bootstrap();
} else {
  app.quit();
}
