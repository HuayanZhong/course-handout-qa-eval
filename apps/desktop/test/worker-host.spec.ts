import { describe, expect, it, vi } from "vitest";

import type { ParseWorkerOutput, ParseWorkerRequest } from "../src/main/parse/parse-types.ts";

const mocks = vi.hoisted(() => {
  const children: FakeChild[] = [];
  const forkOptions: unknown[] = [];
  const fork = vi.fn<(path: string, args: string[], options: unknown) => FakeChild>(
    (_path, _args, options) => {
      forkOptions.push(options);
      const child = new FakeChild();
      children.push(child);
      return child;
    },
  );
  return { children, fork, forkOptions };
});

class FakeChild {
  listeners = new Map<string, ((value: unknown) => void)[]>();
  posted: unknown[] = [];
  killCalls = 0;

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  kill(): boolean {
    this.killCalls += 1;
    return true;
  }

  on(event: string, listener: (value: unknown) => void): this {
    const list = this.listeners.get(event) ?? [];
    list.push(listener);
    this.listeners.set(event, list);
    return this;
  }

  emit(event: string, value?: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(value);
    }
  }
}

vi.mock("electron", () => ({
  utilityProcess: { fork: mocks.fork },
}));

import { UtilityProcessParseExecutor } from "../src/main/parse/worker-host.ts";

const request: ParseWorkerRequest = {
  handoutVersionId: "hv-1",
  parseJobId: "pj-1",
  filePath: "/tmp/source.pdf",
  format: "pdf",
  tmpDir: "/tmp/tmp",
};

const output: ParseWorkerOutput = {
  schemaVersion: 1,
  document: {
    format: "pdf",
    totalPages: 1,
    pageIndexKind: "pdf_physical",
    parserName: "pdfjs-dist",
    parserVersion: "6.5.438",
    blocks: [],
  },
  pagesWithoutText: [],
};

describe("UtilityProcessParseExecutor", () => {
  it("forks the worker with temp dir env, forwards progress and resolves result", async () => {
    const executor = new UtilityProcessParseExecutor("/fake/worker-entry.mjs");
    const progress: { processed: number; total: number }[] = [];
    const controller = new AbortController();
    process.env.HANDOUT_TEST_SECRET = "must-not-leak";
    const pending = executor.run(request, {
      signal: controller.signal,
      onProgress: (p) => progress.push(p),
    });
    await vi.waitFor(() => {
      expect(mocks.children.length).toBeGreaterThan(0);
    });
    const child = mocks.children.at(-1);
    expect(child).toBeDefined();
    expect(mocks.fork).toHaveBeenCalledWith(
      "/fake/worker-entry.mjs",
      [],
      expect.objectContaining({
        env: expect.objectContaining({
          TEMP: "/tmp/tmp",
          TMP: "/tmp/tmp",
          TMPDIR: "/tmp/tmp",
        }),
      }),
    );
    expect(child?.posted[0]).toEqual({ type: "parse", request });
    const options = mocks.forkOptions.at(-1) as {
      env: Record<string, string | undefined>;
    };
    expect(options.env.HANDOUT_TEST_SECRET).toBeUndefined();
    delete process.env.HANDOUT_TEST_SECRET;
    child?.emit("message", { type: "progress", processed: 1, total: 2 });
    child?.emit("message", { type: "result", output });
    // 结束后迟到的 progress 不再转发
    child?.emit("message", { type: "progress", processed: 2, total: 2 });
    const outcome = await pending;
    expect(progress).toEqual([{ processed: 1, total: 2 }]);
    expect(outcome).toEqual({ ok: true, output });
    expect(child?.killCalls).toBeGreaterThanOrEqual(1);
  });

  it("maps worker error, cancelled, exit crash and abort", async () => {
    const executor = new UtilityProcessParseExecutor("/fake/worker-entry.mjs");
    const run = async (
      onChild: (child: FakeChild, controller: AbortController) => void,
    ): Promise<Awaited<ReturnType<UtilityProcessParseExecutor["run"]>>> => {
      const before = mocks.children.length;
      const controller = new AbortController();
      const pending = executor.run(request, {
        signal: controller.signal,
        onProgress: () => undefined,
      });
      await vi.waitFor(() => {
        expect(mocks.children.length).toBe(before + 1);
      });
      const child = mocks.children.at(-1);
      if (child !== undefined) {
        onChild(child, controller);
      }
      return pending;
    };
    await expect(
      run((child) => child.emit("message", { type: "error", errorType: "ENCRYPTED_FILE" })),
    ).resolves.toEqual({ ok: false, kind: "error", errorType: "ENCRYPTED_FILE" });
    await expect(run((child) => child.emit("message", { type: "cancelled" }))).resolves.toEqual({
      ok: false,
      kind: "cancelled",
    });
    await expect(run((child) => child.emit("exit", 1))).resolves.toEqual({
      ok: false,
      kind: "crash",
    });
    await expect(
      run((_child, controller) => {
        controller.abort();
      }),
    ).resolves.toEqual({ ok: false, kind: "cancelled" });
    await expect(
      run((_child, controller) => {
        controller.abort();
        _child.emit("exit", 0);
      }),
    ).resolves.toEqual({ ok: false, kind: "cancelled" });
  });
});
