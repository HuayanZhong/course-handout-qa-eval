import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { structureTreeSchema } from "@handout/contracts";
import type { AppError } from "@handout/contracts";
import {
  HANDOUT_IPC_CHANNELS,
  IPC_CHANNELS,
  changeLevelInputSchema,
  correctionResultSchema,
  importResultSchema,
  ipcResultSchema,
  listCorrectionsResultSchema,
  listVersionsResultSchema,
  parseCancelResultSchema,
  parseProgressEventSchema,
  parseStartResultSchema,
  pickFileResultSchema,
  previewDeleteInputSchema,
} from "@handout/contracts/ipc";
import type { IpcResult, ParseProgressEvent } from "@handout/contracts/ipc";

import { registerIpcHandlers } from "../src/main/ipc/index.ts";
import { attachParseProgressEmitter, sendParseProgress } from "../src/main/ipc/progress.ts";
import { createTestRuntime } from "./helpers.ts";
import type { TestRuntime } from "./helpers.ts";
import { buildPdf } from "./fixtures/documents.ts";

const mocks = vi.hoisted(() => {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  return { handlers };
});

vi.mock("electron", () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => {
      mocks.handlers.set(channel, handler);
    },
  },
  app: {
    getName: () => "course-handout-qa-eval",
    getVersion: () => "0.0.0",
  },
}));

interface FakeWindow {
  destroyed: boolean;
  webContents: {
    id: number;
    mainFrame: { id: number };
    send: (channel: string, payload: unknown) => void;
    setWindowOpenHandler: (handler: unknown) => void;
    on: (event: string, listener: unknown) => void;
  };
  once: (event: string, listener: unknown) => void;
  on: (event: string, listener: unknown) => void;
  show: () => void;
  loadURL: (url: string) => Promise<void>;
  isDestroyed: () => boolean;
}

function createFakeWindow(): { window: FakeWindow; sent: { channel: string; payload: unknown }[] } {
  const sent: { channel: string; payload: unknown }[] = [];
  const window: FakeWindow = {
    destroyed: false,
    webContents: {
      id: 7,
      mainFrame: { id: 1 },
      send: (channel, payload) => {
        sent.push({ channel, payload });
      },
      setWindowOpenHandler: () => undefined,
      on: () => undefined,
    },
    once: () => undefined,
    on: () => undefined,
    show: () => undefined,
    loadURL: async () => undefined,
    isDestroyed: () => window.destroyed,
  };
  return { window, sent };
}

function expectOk<T>(result: IpcResult<T>): T {
  if (!result.ok) {
    throw new Error(`expected ok result, got ${result.error.code}`);
  }
  return result.data;
}

function expectError<T>(result: IpcResult<T>): AppError {
  if (result.ok) {
    throw new Error("expected error result");
  }
  return result.error;
}

let harness: TestRuntime | null = null;

beforeEach(() => {
  mocks.handlers.clear();
});

afterEach(async () => {
  if (harness !== null) {
    await harness.cleanup();
    harness = null;
  }
});

function trustedEvent(window: FakeWindow) {
  return {
    sender: window.webContents,
    senderFrame: window.webContents.mainFrame,
  };
}

async function call(channel: string, event: unknown, ...args: unknown[]): Promise<unknown> {
  const handler = mocks.handlers.get(channel);
  if (handler === undefined) {
    throw new Error(`handler not registered for ${channel}`);
  }
  return handler(event, ...args);
}

describe("controlled IPC registration", () => {
  it("registers app:info and every handout/parse/structure channel", async () => {
    harness = await createTestRuntime();
    const { window } = createFakeWindow();
    registerIpcHandlers(() => window as never, harness.runtime);
    const expected = [
      IPC_CHANNELS.appInfo,
      ...Object.values(HANDOUT_IPC_CHANNELS).filter(
        (channel) => channel !== HANDOUT_IPC_CHANNELS.parseProgress,
      ),
    ].toSorted();
    expect([...mocks.handlers.keys()].toSorted()).toEqual(expected);
  });

  it("rejects untrusted senders and invalid inputs with IPC_INVALID_ARGUMENT", async () => {
    harness = await createTestRuntime();
    const { window } = createFakeWindow();
    registerIpcHandlers(() => window as never, harness.runtime);

    const otherSender = { id: 99, mainFrame: { id: 1 } };
    await expect(
      call(HANDOUT_IPC_CHANNELS.listVersions, {
        sender: otherSender,
        senderFrame: window.webContents.mainFrame,
      }),
    ).rejects.toThrow(/untrusted sender/i);

    const badImport = await call(HANDOUT_IPC_CHANNELS.import, trustedEvent(window), {
      candidateId: "cand-1",
      title: "ok",
      actorId: "spoofed",
    });
    const badImportError = expectError(ipcResultSchema(importResultSchema).parse(badImport));
    expect(badImportError.code).toBe("IPC_INVALID_ARGUMENT");

    const badStart = await call(HANDOUT_IPC_CHANNELS.parseStart, trustedEvent(window), {
      handoutVersionId: "",
    });
    const badStartError = expectError(ipcResultSchema(parseStartResultSchema).parse(badStart));
    expect(badStartError.code).toBe("IPC_INVALID_ARGUMENT");
    expect(badStartError.detail?.field).toBe("handoutVersionId");

    const missingVersion = await call(HANDOUT_IPC_CHANNELS.getTree, trustedEvent(window), {
      handoutVersionId: "hv-missing",
    });
    const missingError = expectError(ipcResultSchema(structureTreeSchema).parse(missingVersion));
    expect(missingError.code).toBe("HANDOUT_VERSION_NOT_FOUND");
  });

  it("serves the full local flow through IPC envelopes and emits progress to the main window", async () => {
    harness = await createTestRuntime();
    const { window, sent } = createFakeWindow();
    registerIpcHandlers(() => window as never, harness.runtime);
    attachParseProgressEmitter(harness.runtime, () => window as never);
    const event = trustedEvent(window);

    const file = harness.writeSource(
      "ipc.pdf",
      buildPdf([
        [
          { size: 18, text: "Chapter One" },
          { size: 12, text: "Alpha paragraph." },
          { size: 12, text: "Beta paragraph." },
        ],
      ]),
    );
    harness.setPickPath(file);

    const picked = expectOk(
      ipcResultSchema(pickFileResultSchema).parse(await call(HANDOUT_IPC_CHANNELS.pickFile, event)),
    );
    const imported = expectOk(
      ipcResultSchema(importResultSchema).parse(
        await call(HANDOUT_IPC_CHANNELS.import, event, {
          candidateId: picked.candidateId,
          title: "IPC 流程讲义",
        }),
      ),
    );
    const versionId = imported.handoutVersionId;
    const started = expectOk(
      ipcResultSchema(parseStartResultSchema).parse(
        await call(HANDOUT_IPC_CHANNELS.parseStart, event, { handoutVersionId: versionId }),
      ),
    );
    expect(started.status).toBe("running");
    await harness.runtime.parseService.waitForParseCompletion(versionId);

    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((item) => item.channel === HANDOUT_IPC_CHANNELS.parseProgress)).toBe(true);
    for (const item of sent) {
      expect(() => parseProgressEventSchema.parse(item.payload)).not.toThrow();
    }
    const doneEvent = sent.at(-1)?.payload as ParseProgressEvent;
    expect(doneEvent.stage).toBe("done");
    expect(doneEvent.status).toBe("succeeded");

    const tree = expectOk(
      ipcResultSchema(structureTreeSchema).parse(
        await call(HANDOUT_IPC_CHANNELS.getTree, event, { handoutVersionId: versionId }),
      ),
    );
    const paragraph = tree.nodes.find((node) => node.text === "Alpha paragraph.");
    const changed = expectOk(
      ipcResultSchema(correctionResultSchema).parse(
        await call(HANDOUT_IPC_CHANNELS.changeLevel, event, {
          handoutVersionId: versionId,
          expectedStructureVersion: 1,
          nodeId: paragraph?.nodeId ?? "missing",
          action: "reparent",
          newParentId: tree.rootId,
        }),
      ),
    );
    expect(changed.structureVersion).toBe(2);
    const corrections = expectOk(
      ipcResultSchema(listCorrectionsResultSchema).parse(
        await call(HANDOUT_IPC_CHANNELS.listCorrections, event, {
          handoutVersionId: versionId,
        }),
      ),
    );
    expect(corrections.records).toHaveLength(1);
    const versions = expectOk(
      ipcResultSchema(listVersionsResultSchema).parse(
        await call(HANDOUT_IPC_CHANNELS.listVersions, event),
      ),
    );
    expect(versions.versions).toHaveLength(1);
    const cancelResult = expectOk(
      ipcResultSchema(parseCancelResultSchema).parse(
        await call(HANDOUT_IPC_CHANNELS.parseCancel, event, { handoutVersionId: versionId }),
      ),
    );
    expect(cancelResult).toEqual({ status: "not_running" });
    // 输入 schema 引用（合并 / 删除预览等通道已注册）
    expect(previewDeleteInputSchema).toBeDefined();
    expect(changeLevelInputSchema).toBeDefined();
    expect(correctionResultSchema).toBeDefined();
  });

  it("routes progress only to the live main window", async () => {
    harness = await createTestRuntime();
    const { window, sent } = createFakeWindow();
    const parsedEvent = parseProgressEventSchema.parse({
      schemaVersion: 1,
      handoutVersionId: "hv-1",
      parseJobId: "pj-1",
      stage: "extracting",
      processed: 1,
      total: 2,
      percent: 50,
      status: "running",
      error: null,
    });
    expect(sendParseProgress(window as never, parsedEvent)).toBe(true);
    expect(sent).toHaveLength(1);
    window.destroyed = true;
    expect(sendParseProgress(window as never, parsedEvent)).toBe(false);
    expect(sendParseProgress(null, parsedEvent)).toBe(false);
    expect(sent).toHaveLength(1);
    const invalid = { ...parsedEvent, total: 0 } as unknown as ParseProgressEvent;
    window.destroyed = false;
    expect(sendParseProgress(window as never, invalid)).toBe(false);
  });
});
