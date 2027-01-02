import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  HANDOUT_IPC_CHANNELS,
  IPC_CHANNELS,
  ipcResultSchema,
  pickFileResultSchema,
} from "@handout/contracts/ipc";
import { buildPdf } from "./fixtures/documents.ts";

type Listener = (...args: unknown[]) => void;

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  const sent: { channel: string; payload: unknown }[] = [];
  const windows: MockWindow[] = [];
  const appListeners = new Map<string, Listener>();
  let userData = "";
  let openFile = "";
  const saveFile = "";
  return {
    handlers,
    sent,
    windows,
    appListeners,
    setUserData(value: string) {
      userData = value;
    },
    getUserData() {
      return userData;
    },
    setOpenFile(value: string) {
      openFile = value;
    },
    getOpenFile() {
      return openFile;
    },
    getSaveFile() {
      return saveFile;
    },
  };
});

interface MockWindow {
  destroyed: boolean;
  webContents: {
    id: number;
    mainFrame: { id: number };
    send: (channel: string, payload: unknown) => void;
    setWindowOpenHandler: (handler: unknown) => void;
    on: (event: string, listener: Listener) => void;
  };
  once: (event: string, listener: Listener) => void;
  on: (event: string, listener: Listener) => void;
  show: () => void;
  loadURL: (url: string) => Promise<void>;
  isDestroyed: () => boolean;
}

vi.mock("electron", () => {
  class MockBrowserWindow {
    static getAllWindows = () => mocks.windows;
    destroyed = false;
    webContents: MockWindow["webContents"];
    once = (_event: string, _listener: Listener) => undefined;
    on = (_event: string, _listener: Listener) => undefined;
    show = () => undefined;
    focus = () => undefined;
    restore = () => undefined;
    isMinimized = () => false;
    loadURL = async (_url: string) => undefined;
    isDestroyed = () => this.destroyed;

    constructor() {
      this.webContents = {
        id: mocks.windows.length + 1,
        mainFrame: { id: 1 },
        send: (channel, payload) => {
          mocks.sent.push({ channel, payload });
        },
        setWindowOpenHandler: () => undefined,
        on: () => undefined,
      };
      mocks.windows.push(this);
    }
  }
  return {
    app: {
      getName: () => "course-handout-qa-eval",
      getVersion: () => "0.0.0",
      getPath: () => mocks.getUserData(),
      requestSingleInstanceLock: () => true,
      whenReady: () => Promise.resolve(),
      on: (event: string, listener: Listener) => {
        mocks.appListeners.set(event, listener);
      },
      quit: () => undefined,
    },
    BrowserWindow: MockBrowserWindow,
    ipcMain: {
      handle: (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => {
        mocks.handlers.set(channel, handler);
      },
    },
    session: {
      defaultSession: { webRequest: { onHeadersReceived: () => undefined } },
    },
    dialog: {
      showOpenDialog: async () => ({
        canceled: mocks.getOpenFile().length === 0,
        filePaths: mocks.getOpenFile().length === 0 ? [] : [mocks.getOpenFile()],
      }),
      showSaveDialog: async () => ({
        canceled: mocks.getSaveFile().length === 0,
        filePath: mocks.getSaveFile(),
      }),
    },
    shell: {
      openPath: async () => "",
    },
  };
});

let root: string;

beforeAll(async () => {
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "handout-main-runtime-"));
  mocks.setUserData(path.join(root, "user-data"));
  await import("../src/main/index.ts");
  const deadline = Date.now() + 15_000;
  while ((mocks.handlers.size < 19 || mocks.windows.length < 1) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
});

afterAll(async () => {
  await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe("desktop main bootstrap with runtime", () => {
  it("wires runtime services into controlled IPC handlers and uses Electron dialogs", async () => {
    const window = mocks.windows[0];
    expect(window).toBeDefined();
    const event = {
      sender: window?.webContents,
      senderFrame: window?.webContents.mainFrame,
    };
    const appInfo = mocks.handlers.get(IPC_CHANNELS.appInfo)?.(event);
    expect(appInfo).toEqual({ name: "course-handout-qa-eval", version: "0.0.0" });
    expect(mocks.handlers.has(HANDOUT_IPC_CHANNELS.getTree)).toBe(true);

    const sourcePath = path.join(root, "main-source.pdf");
    fs.writeFileSync(
      sourcePath,
      buildPdf([[{ size: 12, text: "Main runtime wiring paragraph." }]]),
    );
    mocks.setOpenFile(sourcePath);

    const pickRaw = await mocks.handlers.get(HANDOUT_IPC_CHANNELS.pickFile)?.(event);
    const picked = ipcResultSchema(pickFileResultSchema).parse(pickRaw);
    if (!picked.ok) {
      throw new Error(`pickFile failed: ${picked.error.code}`);
    }
    const importRaw = await mocks.handlers.get(HANDOUT_IPC_CHANNELS.import)?.(event, {
      candidateId: picked.data.candidateId,
      title: "主进程联调讲义",
    });
    const imported = importRaw as { ok: boolean; data?: { handoutVersionId: string } };
    expect(imported.ok).toBe(true);
    const versionId = imported.data?.handoutVersionId ?? "";
    const startRaw = await mocks.handlers.get(HANDOUT_IPC_CHANNELS.parseStart)?.(event, {
      handoutVersionId: versionId,
    });
    expect(startRaw).toMatchObject({ ok: true, data: { status: "running" } });
    await vi.waitFor(
      async () => {
        const metaRaw = await mocks.handlers.get(HANDOUT_IPC_CHANNELS.getMetadata)?.(event, {
          handoutVersionId: versionId,
        });
        const meta = metaRaw as { ok: boolean; data?: { versionStatus: string } };
        if (meta.data?.versionStatus !== "succeeded") {
          throw new Error("parse not finished yet");
        }
      },
      { timeout: 20_000 },
    );
    await vi.waitFor(
      () => {
        const found = mocks.sent.some(
          (item) =>
            item.channel === HANDOUT_IPC_CHANNELS.parseProgress &&
            (item.payload as { stage?: string }).stage === "done",
        );
        if (!found) {
          throw new Error("done progress event not sent yet");
        }
      },
      { timeout: 20_000 },
    );
  }, 20_000);
});
