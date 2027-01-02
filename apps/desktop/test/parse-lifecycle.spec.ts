import { afterEach, describe, expect, it } from "vitest";

import { parseProgressEventSchema } from "@handout/contracts/ipc";
import type { ParseProgressEvent } from "@handout/contracts/ipc";
import type { ParseExecutionOutcome, ParseExecutor } from "../src/main/parse/worker-host.ts";
import { InProcessParseExecutor } from "../src/main/parse/worker-host.ts";
import { createTestRuntime } from "./helpers.ts";
import type { TestRuntime } from "./helpers.ts";
import { buildPdf } from "./fixtures/documents.ts";
import { expectAppError } from "./test-utils.ts";

let harness: TestRuntime | null = null;

afterEach(async () => {
  if (harness !== null) {
    await harness.cleanup();
    harness = null;
  }
});

async function pickAndImport(testHarness: TestRuntime, filePath: string): Promise<string> {
  testHarness.setPickPath(filePath);
  const picked = await testHarness.runtime.importService.pickFile();
  const imported = await testHarness.runtime.importService.importCandidate({
    candidateId: picked.candidateId,
    title: "生命周期测试",
  });
  return imported.handoutVersionId;
}

class HangingExecutor implements ParseExecutor {
  run(): Promise<ParseExecutionOutcome> {
    return new Promise<ParseExecutionOutcome>(() => undefined);
  }
}

class CrashExecutor implements ParseExecutor {
  async run(): Promise<ParseExecutionOutcome> {
    return { ok: false, kind: "crash" };
  }
}

class AdapterErrorExecutor implements ParseExecutor {
  constructor(private readonly errorType: "CORRUPTED_FILE" | "ENCRYPTED_FILE") {}

  async run(): Promise<ParseExecutionOutcome> {
    return { ok: false, kind: "error", errorType: this.errorType };
  }
}

class AbortableSlowExecutor implements ParseExecutor {
  started = false;

  async run(
    _request: unknown,
    callbacks: {
      onProgress: (p: { processed: number; total: number }) => void;
      signal: AbortSignal;
    },
  ): Promise<ParseExecutionOutcome> {
    this.started = true;
    callbacks.onProgress({ processed: 1, total: 4 });
    return new Promise<ParseExecutionOutcome>((resolve) => {
      const timer = setTimeout(() => {
        resolve({ ok: false, kind: "cancelled" });
      }, 200);
      callbacks.signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          resolve({ ok: false, kind: "cancelled" });
        },
        { once: true },
      );
    });
  }
}

class AbortCancelsSyncExecutor implements ParseExecutor {
  run(
    _request: Parameters<ParseExecutor["run"]>[0],
    callbacks: Parameters<ParseExecutor["run"]>[1],
  ): Promise<ParseExecutionOutcome> {
    return new Promise<ParseExecutionOutcome>((resolve) => {
      callbacks.signal.addEventListener("abort", () => resolve({ ok: false, kind: "cancelled" }), {
        once: true,
      });
    });
  }
}

class LateProgressExecutor implements ParseExecutor {
  emit: ((progress: { processed: number; total: number }) => void) | null = null;

  run(
    _request: Parameters<ParseExecutor["run"]>[0],
    callbacks: Parameters<ParseExecutor["run"]>[1],
  ): Promise<ParseExecutionOutcome> {
    this.emit = callbacks.onProgress;
    return new Promise<ParseExecutionOutcome>(() => undefined);
  }
}

class SwitchableExecutor implements ParseExecutor {
  constructor(public current: ParseExecutor) {}

  run(
    request: Parameters<ParseExecutor["run"]>[0],
    callbacks: Parameters<ParseExecutor["run"]>[1],
  ): Promise<ParseExecutionOutcome> {
    return this.current.run(request, callbacks);
  }
}

describe("parse lifecycle: timeout / cancel / crash / state machine / progress", () => {
  it("emits schema-valid progress events and succeeds with a real parser", async () => {
    harness = await createTestRuntime();
    const events: ParseProgressEvent[] = [];
    harness.runtime.parseService.setProgressEmitter((event) => {
      events.push(event);
      expect(() => parseProgressEventSchema.parse(event)).not.toThrow();
    });
    const pdf = buildPdf([[{ size: 12, text: "Progress event content." }]]);
    const file = harness.writeSource("progress.pdf", pdf);
    const versionId = await pickAndImport(harness, file);
    await harness.runtime.parseService.startParse({ handoutVersionId: versionId });
    await harness.runtime.parseService.waitForParseCompletion(versionId);

    const stages = events.map((event) => event.stage);
    expect(stages[0]).toBe("queued");
    expect(stages).toContain("extracting");
    expect(stages).toContain("structuring");
    expect(stages).toContain("persisting");
    expect(stages.at(-1)).toBe("done");
    expect(
      events.every((event) => event.status === "running" || event.status === "succeeded"),
    ).toBe(true);
    const done = events.at(-1);
    expect(done?.percent).toBe(100);
    expect(done?.error).toBeNull();
    expect(events.every((event) => event.handoutVersionId === versionId)).toBe(true);
  });

  it("fails with PARSE_TIMEOUT and cleans partial artifacts; retry is allowed", async () => {
    harness = await createTestRuntime({
      configOverrides: { parseTimeoutMs: 30 },
      executor: new HangingExecutor(),
    });
    const file = harness.writeSource(
      "timeout.pdf",
      buildPdf([[{ size: 12, text: "Timeout sample." }]]),
    );
    const versionId = await pickAndImport(harness, file);
    const events: ParseProgressEvent[] = [];
    harness.runtime.parseService.setProgressEmitter((event) => events.push(event));
    await harness.runtime.parseService.startParse({ handoutVersionId: versionId });
    await harness.runtime.parseService.waitForParseCompletion(versionId);

    const meta = await harness.runtime.store.readMeta(versionId);
    expect(meta.versionStatus).toBe("failed");
    expect(meta.lastParseAttempt?.error?.code).toBe("PARSE_FAILED");
    expect(meta.lastParseAttempt?.error?.detail?.errorType).toBe("PARSE_TIMEOUT");
    expect(meta.lastParseAttempt?.error?.retryable).toBe(true);
    expect(meta.structureVersion).toBeNull();
    expect(events.at(-1)?.status).toBe("failed");
    expect(events.at(-1)?.error?.detail?.errorType).toBe("PARSE_TIMEOUT");
  });

  it("classifies timeout as PARSE_TIMEOUT even when executor resolves cancelled synchronously on abort", async () => {
    harness = await createTestRuntime({
      configOverrides: { parseTimeoutMs: 30 },
      executor: new AbortCancelsSyncExecutor(),
    });
    const file = harness.writeSource(
      "timeout-abort.pdf",
      buildPdf([[{ size: 12, text: "Timeout abort race." }]]),
    );
    const versionId = await pickAndImport(harness, file);
    await harness.runtime.parseService.startParse({ handoutVersionId: versionId });
    await harness.runtime.parseService.waitForParseCompletion(versionId);
    const meta = await harness.runtime.store.readMeta(versionId);
    expect(meta.versionStatus).toBe("failed");
    expect(meta.lastParseAttempt?.error?.detail?.errorType).toBe("PARSE_TIMEOUT");
    expect(meta.lastParseAttempt?.error?.retryable).toBe(true);
  });

  it("drops late worker progress after a timeout terminal event", async () => {
    const executor = new LateProgressExecutor();
    harness = await createTestRuntime({
      configOverrides: { parseTimeoutMs: 30 },
      executor,
    });
    const events: ParseProgressEvent[] = [];
    harness.runtime.parseService.setProgressEmitter((event) => events.push(event));
    const file = harness.writeSource(
      "late-progress.pdf",
      buildPdf([[{ size: 12, text: "Late progress sample." }]]),
    );
    const versionId = await pickAndImport(harness, file);
    await harness.runtime.parseService.startParse({ handoutVersionId: versionId });
    await harness.runtime.parseService.waitForParseCompletion(versionId);
    expect(events.at(-1)?.status).toBe("failed");
    const countAfterTerminal = events.length;
    executor.emit?.({ processed: 9, total: 9 });
    expect(events).toHaveLength(countAfterTerminal);
  });

  it("cancels a running parse (not an error) and then allows retry", async () => {
    const executor = new AbortableSlowExecutor();
    const switchable = new SwitchableExecutor(executor);
    harness = await createTestRuntime({ executor: switchable });
    const file = harness.writeSource(
      "cancel.pdf",
      buildPdf([[{ size: 12, text: "Cancel sample." }]]),
    );
    const versionId = await pickAndImport(harness, file);
    const events: ParseProgressEvent[] = [];
    harness.runtime.parseService.setProgressEmitter((event) => events.push(event));

    const started = await harness.runtime.parseService.startParse({ handoutVersionId: versionId });
    expect(started.status).toBe("running");
    // 运行中再启动 → PARSE_IN_PROGRESS
    const conflict = await expectAppError(() =>
      harness!.runtime.parseService.startParse({ handoutVersionId: versionId }),
    );
    expect(conflict.code).toBe("PARSE_IN_PROGRESS");
    // 解析中读取结构 → PARSE_IN_PROGRESS
    const readWhileParsing = await expectAppError(() =>
      harness!.runtime.structureService.getTree({ handoutVersionId: versionId }),
    );
    expect(readWhileParsing.code).toBe("PARSE_IN_PROGRESS");

    const cancelled = await harness.runtime.parseService.cancelParse({
      handoutVersionId: versionId,
    });
    expect(cancelled).toEqual({ status: "cancelled" });
    const again = await harness.runtime.parseService.cancelParse({
      handoutVersionId: versionId,
    });
    expect(again).toEqual({ status: "not_running" });

    const meta = await harness.runtime.store.readMeta(versionId);
    expect(meta.versionStatus).toBe("cancelled");
    expect(meta.lastParseAttempt?.status).toBe("cancelled");
    expect(meta.lastParseAttempt?.error).toBeNull();
    expect(meta.structureVersion).toBeNull();
    expect(events.at(-1)?.status).toBe("cancelled");
    expect(events.at(-1)?.error).toBeNull();
    expect(executor.started).toBe(true);

    // 取消后允许重试（换正常执行器）
    switchable.current = new InProcessParseExecutor();
    const retried = await harness.runtime.parseService.startParse({ handoutVersionId: versionId });
    expect(retried.status).toBe("running");
    await harness.runtime.parseService.waitForParseCompletion(versionId);
    const succeededMeta = await harness.runtime.store.readMeta(versionId);
    expect(succeededMeta.versionStatus).toBe("succeeded");
    expect(succeededMeta.structureVersion).toBe(1);
  });

  it("maps worker crash to retryable PARSE_INTERNAL_ERROR and adapter errors to PARSE_FAILED", async () => {
    harness = await createTestRuntime({ executor: new CrashExecutor() });
    const file = harness.writeSource(
      "crash.pdf",
      buildPdf([[{ size: 12, text: "Crash sample." }]]),
    );
    const versionId = await pickAndImport(harness, file);
    await harness.runtime.parseService.startParse({ handoutVersionId: versionId });
    await harness.runtime.parseService.waitForParseCompletion(versionId);
    let meta = await harness.runtime.store.readMeta(versionId);
    expect(meta.versionStatus).toBe("failed");
    expect(meta.lastParseAttempt?.error?.detail?.errorType).toBe("PARSE_INTERNAL_ERROR");
    expect(meta.lastParseAttempt?.error?.retryable).toBe(true);
    expect(meta.lastParseAttempt?.durationMs).toBeGreaterThanOrEqual(0);

    const encryptedRuntime = await createTestRuntime({
      executor: new AdapterErrorExecutor("ENCRYPTED_FILE"),
    });
    try {
      const file2 = encryptedRuntime.writeSource("enc.pdf", buildPdf([[{ size: 12, text: "x" }]]));
      const version2 = await pickAndImport(encryptedRuntime, file2);
      await encryptedRuntime.runtime.parseService.startParse({ handoutVersionId: version2 });
      await encryptedRuntime.runtime.parseService.waitForParseCompletion(version2);
      meta = await encryptedRuntime.runtime.store.readMeta(version2);
      expect(meta.lastParseAttempt?.error?.detail?.errorType).toBe("ENCRYPTED_FILE");
      expect(meta.lastParseAttempt?.error?.retryable).toBe(false);
    } finally {
      await encryptedRuntime.cleanup();
    }
  });

  it("rejects parse:start on succeeded version with VERSION_ALREADY_PARSED and on missing version", async () => {
    harness = await createTestRuntime();
    const file = harness.writeSource("done.pdf", buildPdf([[{ size: 12, text: "Done sample." }]]));
    const versionId = await pickAndImport(harness, file);
    await harness.runtime.parseService.startParse({ handoutVersionId: versionId });
    await harness.runtime.parseService.waitForParseCompletion(versionId);
    const error = await expectAppError(() =>
      harness!.runtime.parseService.startParse({ handoutVersionId: versionId }),
    );
    expect(error.code).toBe("VERSION_ALREADY_PARSED");
    const missing = await expectAppError(() =>
      harness!.runtime.parseService.startParse({ handoutVersionId: "hv-missing" }),
    );
    expect(missing.code).toBe("HANDOUT_VERSION_NOT_FOUND");
  });

  it("parses a real file after a failed attempt succeeds on retry", async () => {
    const switchable = new SwitchableExecutor(new AdapterErrorExecutor("CORRUPTED_FILE"));
    harness = await createTestRuntime({ executor: switchable });
    const file = harness.writeSource(
      "retry.pdf",
      buildPdf([[{ size: 12, text: "Retry sample." }]]),
    );
    const versionId = await pickAndImport(harness, file);
    // 首次解析失败
    await harness.runtime.parseService.startParse({ handoutVersionId: versionId });
    await harness.runtime.parseService.waitForParseCompletion(versionId);
    let meta = await harness.runtime.store.readMeta(versionId);
    expect(meta.versionStatus).toBe("failed");
    expect(meta.lastParseAttempt?.error?.detail?.errorType).toBe("CORRUPTED_FILE");

    // 恢复真实执行器重试（同版本允许重试）
    switchable.current = new InProcessParseExecutor();
    const retried = await harness.runtime.parseService.startParse({ handoutVersionId: versionId });
    expect(retried.status).toBe("running");
    await harness.runtime.parseService.waitForParseCompletion(versionId);
    meta = await harness.runtime.store.readMeta(versionId);
    expect(meta.versionStatus).toBe("succeeded");
    expect(meta.structureVersion).toBe(1);
    expect(meta.lastParseAttempt?.error).toBeNull();
  });
});
