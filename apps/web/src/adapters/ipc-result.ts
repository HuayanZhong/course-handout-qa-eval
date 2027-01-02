import type { IpcResult } from "@handout/contracts";

/**
 * 受控 IPC 结果解包（桌面适配器唯一解包入口）：
 * `ok: true` 返回 `data`；`ok: false` 原样抛出 `AppError`（错误保真，不丢失 code / message /
 * guidance / retryable / detail / partial / requestId）。
 */
export function unwrapIpcResult<T>(result: IpcResult<T>): T {
  if (result.ok) {
    return result.data;
  }
  throw result.error;
}
