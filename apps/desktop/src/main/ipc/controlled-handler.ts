import { ipcMain } from "electron";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

import type { AppError, IpcResult } from "@handout/contracts";
import { collectInvalidFieldPaths } from "@handout/contracts/ipc";

import { AppErrorException, createAppError } from "../errors.ts";
import { NOOP_LOGGER } from "../observability/structured-logger.ts";
import type { StructuredLogger } from "../observability/structured-logger.ts";
import { IPC_UNTRUSTED_SOURCE_ERROR, isTrustedIpcSender } from "./trust.ts";

export interface SchemaLike<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false; error: unknown };
}

export interface ControlledHandlerOptions<I, O> {
  channel: string;
  inputSchema: SchemaLike<I>;
  outputSchema: SchemaLike<O>;
  getMainWindow: () => BrowserWindow | null;
  handler: (input: I) => Promise<O>;
  /** 可选：未传参时使用的默认入参（如 `listVersions` 省略参数时视为 `{}`）。 */
  undefinedInputReplacement?: unknown;
  logger?: StructuredLogger;
}

function invalidArgument(error: unknown): AppError {
  let field: string | undefined;
  try {
    const paths = collectInvalidFieldPaths(error as Parameters<typeof collectInvalidFieldPaths>[0]);
    field = paths[0];
  } catch {
    field = undefined;
  }
  return createAppError({
    code: "IPC_INVALID_ARGUMENT",
    ...(field !== undefined && field.length > 0 ? { detail: { field } } : {}),
  });
}

/**
 * 受控 IPC 通道注册：来源校验（仅主窗口主 frame）→ 入参 Zod 校验 → 领域处理 → 出参校验 → `IpcResult<T>`。
 * 不向渲染端透出堆栈、路径或正文；来源不受信任时直接拒绝（throw）。
 */
export function registerControlledHandler<I, O>(options: ControlledHandlerOptions<I, O>): void {
  const logger = options.logger ?? NOOP_LOGGER;
  ipcMain.handle(options.channel, async (event: IpcMainInvokeEvent, ...args: unknown[]) => {
    if (!isTrustedIpcSender(event, options.getMainWindow())) {
      throw new Error(IPC_UNTRUSTED_SOURCE_ERROR);
    }
    const rawInput = args.length > 0 ? args[0] : options.undefinedInputReplacement;
    const parsedInput = options.inputSchema.safeParse(rawInput);
    if (!parsedInput.success) {
      return {
        ok: false,
        error: invalidArgument(parsedInput.error),
      } satisfies IpcResult<O>;
    }
    try {
      const data = await options.handler(parsedInput.data);
      const parsedOutput = options.outputSchema.safeParse(data);
      if (!parsedOutput.success) {
        logger.error("ipc.output_invalid", { errorCode: "IPC_INTERNAL_ERROR" });
        return {
          ok: false,
          error: createAppError({ code: "IPC_INTERNAL_ERROR" }),
        } satisfies IpcResult<O>;
      }
      return { ok: true, data: parsedOutput.data } satisfies IpcResult<O>;
    } catch (error) {
      if (error instanceof AppErrorException) {
        return { ok: false, error: error.appError } satisfies IpcResult<O>;
      }
      logger.error("ipc.handler_failed", { errorCode: "IPC_INTERNAL_ERROR" });
      return {
        ok: false,
        error: createAppError({ code: "IPC_INTERNAL_ERROR" }),
      } satisfies IpcResult<O>;
    }
  });
}
