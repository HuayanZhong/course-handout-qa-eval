import type { ParseErrorType } from "@handout/contracts";

import { parseDocumentToExtracted } from "./parse-document.ts";
import { classifyParseFailure } from "./parse-errors.ts";
import type { ParseWorkerOutput, ParseWorkerRequest } from "./parse-types.ts";
import {
  isWorkerToMainMessage,
  type MainToWorkerMessage,
  type WorkerToMainMessage,
} from "./worker-protocol.ts";

export interface ParseExecutorCallbacks {
  onProgress: (progress: { processed: number; total: number }) => void;
  signal: AbortSignal;
}

export type ParseExecutionOutcome =
  | { ok: true; output: ParseWorkerOutput }
  | { ok: false; kind: "error"; errorType: ParseErrorType }
  | { ok: false; kind: "cancelled" }
  | { ok: false; kind: "crash" };

const WORKER_ENV_ALLOWLIST = [
  "PATH",
  "SystemRoot",
  "windir",
  "HOME",
  "USERPROFILE",
  "LANG",
  "LC_ALL",
] as const;

/** worker 仅继承运行所需的最小环境变量，不传播模型密钥等主进程凭据。 */
export function buildWorkerEnvironment(tmpDir: string): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};
  for (const key of WORKER_ENV_ALLOWLIST) {
    const value = process.env[key];
    if (value !== undefined) {
      env[key] = value;
    }
  }
  env.TEMP = tmpDir;
  env.TMP = tmpDir;
  env.TMPDIR = tmpDir;
  return env;
}

export interface ParseExecutor {
  run(
    request: ParseWorkerRequest,
    callbacks: ParseExecutorCallbacks,
  ): Promise<ParseExecutionOutcome>;
}

/** 测试与单进程回退执行器：直接在当前进程内调用解析适配器。 */
export class InProcessParseExecutor implements ParseExecutor {
  async run(
    request: ParseWorkerRequest,
    callbacks: ParseExecutorCallbacks,
  ): Promise<ParseExecutionOutcome> {
    try {
      const output = await parseDocumentToExtracted(
        { filePath: request.filePath, format: request.format, tmpDir: request.tmpDir },
        { signal: callbacks.signal, onProgress: callbacks.onProgress },
      );
      return { ok: true, output };
    } catch (error) {
      const failure = classifyParseFailure(error, callbacks.signal.aborted);
      if (failure.kind === "error") {
        return { ok: false, kind: "error", errorType: failure.errorType };
      }
      return { ok: false, kind: failure.kind };
    }
  }
}

interface UtilityProcessLike {
  postMessage(message: unknown): void;
  kill(): boolean;
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "exit", listener: (code: number) => void): unknown;
}

interface ElectronUtilityProcessModule {
  utilityProcess: {
    fork(
      modulePath: string,
      args: string[],
      options: { env?: Record<string, string | undefined>; stdio?: string },
    ): UtilityProcessLike;
  };
}

/**
 * 生产执行器：`utilityProcess.fork` 独立进程运行解析工作单元（独立内存 / 崩溃隔离 / 可终止）。
 * worker 入口为构建产物 `dist/main/parse/worker-entry.mjs`（ESM，包含解析库）。
 */
export class UtilityProcessParseExecutor implements ParseExecutor {
  private readonly workerEntryPath: string;

  constructor(workerEntryPath: string) {
    this.workerEntryPath = workerEntryPath;
  }

  async run(
    request: ParseWorkerRequest,
    callbacks: ParseExecutorCallbacks,
  ): Promise<ParseExecutionOutcome> {
    const electron = (await import("electron")) as unknown as ElectronUtilityProcessModule;
    const env = buildWorkerEnvironment(request.tmpDir);
    const child = electron.utilityProcess.fork(this.workerEntryPath, [], {
      env,
      stdio: "ignore",
    });

    return new Promise<ParseExecutionOutcome>((resolve) => {
      let settled = false;
      const finish = (outcome: ParseExecutionOutcome): void => {
        if (settled) {
          return;
        }
        settled = true;
        callbacks.signal.removeEventListener("abort", handleAbort);
        try {
          child.kill();
        } catch {
          // 进程可能已退出
        }
        resolve(outcome);
      };
      const handleAbort = (): void => {
        finish({ ok: false, kind: "cancelled" });
      };
      child.on("message", (raw) => {
        if (settled || !isWorkerToMainMessage(raw)) {
          return;
        }
        const message: WorkerToMainMessage = raw;
        switch (message.type) {
          case "progress":
            callbacks.onProgress({ processed: message.processed, total: message.total });
            break;
          case "result":
            finish({ ok: true, output: message.output });
            break;
          case "error":
            finish({ ok: false, kind: "error", errorType: message.errorType });
            break;
          case "cancelled":
            finish({ ok: false, kind: "cancelled" });
            break;
        }
      });
      child.on("exit", () => {
        if (settled) {
          return;
        }
        finish(
          callbacks.signal.aborted
            ? { ok: false, kind: "cancelled" }
            : { ok: false, kind: "crash" },
        );
      });
      if (callbacks.signal.aborted) {
        finish({ ok: false, kind: "cancelled" });
        return;
      }
      callbacks.signal.addEventListener("abort", handleAbort, { once: true });
      const message: MainToWorkerMessage = { type: "parse", request };
      // Electron utilityProcess 子进程消息端口不是 window 消息端口，无需 targetOrigin。
      // oxlint-disable-next-line unicorn/require-post-message-target-origin
      child.postMessage(message);
    });
  }
}
