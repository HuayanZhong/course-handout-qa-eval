import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { buildPdf } from "./fixtures/documents.ts";

interface ParentPort {
  postMessage(message: unknown): void;
  on(event: "message", listener: (event: { data: unknown }) => void): void;
}

let tempRoot: string | null = null;

afterEach(async () => {
  delete (process as unknown as { parentPort?: ParentPort }).parentPort;
  vi.resetModules();
  if (tempRoot !== null) {
    await fs.promises.rm(tempRoot, { recursive: true, force: true });
    tempRoot = null;
  }
});

describe("parse worker entry", () => {
  it("handles parse messages through parentPort and posts progress + result", async () => {
    tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), "handout-worker-entry-"));
    const sourcePath = path.join(tempRoot, "source.pdf");
    const tmpDir = path.join(tempRoot, "tmp");
    fs.writeFileSync(
      sourcePath,
      buildPdf([
        [
          { size: 18, text: "Worker Chapter" },
          { size: 12, text: "Worker paragraph body." },
        ],
      ]),
    );
    const messages: unknown[] = [];
    const slot: { listener: ((event: { data: unknown }) => void) | null } = {
      listener: null,
    };
    const getListener = (): ((event: { data: unknown }) => void) | null => slot.listener;
    const parentPort: ParentPort = {
      postMessage: (message) => messages.push(message),
      on: (_event, callback) => {
        slot.listener = callback;
      },
    };
    Object.defineProperty(process, "parentPort", {
      value: parentPort,
      configurable: true,
      writable: true,
    });
    await import("../src/main/parse/worker-entry.ts");
    expect(getListener()).toBeTypeOf("function");
    // 非法消息被忽略
    getListener()?.({ data: { type: "unknown" } });
    getListener()?.({
      data: {
        type: "parse",
        request: {
          handoutVersionId: "hv-1",
          parseJobId: "pj-1",
          filePath: sourcePath,
          format: "pdf",
          tmpDir,
        },
      },
    });
    await vi.waitFor(
      () => {
        expect(messages.some((message) => (message as { type?: string }).type === "result")).toBe(
          true,
        );
      },
      { timeout: 10_000 },
    );
    const result = messages.find(
      (
        message,
      ): message is {
        type: "result";
        output: { document: { format: string; blocks: unknown[] } };
      } => (message as { type?: string }).type === "result",
    );
    expect(result?.output.document.format).toBe("pdf");
    expect(result?.output.document.blocks.length).toBeGreaterThan(0);
    expect(messages.some((message) => (message as { type?: string }).type === "progress")).toBe(
      true,
    );
  }, 20_000);

  it("posts a structured error for missing source files", async () => {
    tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), "handout-worker-entry-"));
    const messages: unknown[] = [];
    const slot: { listener: ((event: { data: unknown }) => void) | null } = {
      listener: null,
    };
    const getListener = (): ((event: { data: unknown }) => void) | null => slot.listener;
    Object.defineProperty(process, "parentPort", {
      value: {
        postMessage: (message: unknown) => messages.push(message),
        on: (_event: string, callback: (event: { data: unknown }) => void) => {
          slot.listener = callback;
        },
      },
      configurable: true,
      writable: true,
    });
    await import("../src/main/parse/worker-entry.ts");
    getListener()?.({
      data: {
        type: "parse",
        request: {
          handoutVersionId: "hv-1",
          parseJobId: "pj-2",
          filePath: path.join(tempRoot, "missing.pdf"),
          format: "pdf",
          tmpDir: path.join(tempRoot, "tmp"),
        },
      },
    });
    await vi.waitFor(
      () => {
        expect(messages.some((message) => (message as { type?: string }).type === "error")).toBe(
          true,
        );
      },
      { timeout: 10_000 },
    );
    const errorMessage = messages.find(
      (message): message is { type: "error"; errorType: string } =>
        (message as { type?: string }).type === "error",
    );
    expect(errorMessage?.errorType).toBe("PARSE_INTERNAL_ERROR");
  }, 20_000);
});
