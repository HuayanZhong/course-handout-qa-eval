import type { BrowserWindow } from "electron";

import { HANDOUT_IPC_CHANNELS, parseProgressEventSchema } from "@handout/contracts/ipc";
import type { ParseProgressEvent } from "@handout/contracts/ipc";

import type { DesktopRuntime } from "../runtime.ts";

/**
 * 向主窗口发送解析进度事件（仅主窗口；窗口已销毁 / 事件不符合契约时不发送）。
 * 返回是否已发送。
 */
export function sendParseProgress(
  mainWindow: BrowserWindow | null,
  event: ParseProgressEvent,
): boolean {
  if (mainWindow === null) {
    return false;
  }
  const destroyed = typeof mainWindow.isDestroyed === "function" ? mainWindow.isDestroyed() : false;
  if (destroyed) {
    return false;
  }
  const parsed = parseProgressEventSchema.safeParse(event);
  if (!parsed.success) {
    return false;
  }
  mainWindow.webContents.send(HANDOUT_IPC_CHANNELS.parseProgress, parsed.data);
  return true;
}

export function attachParseProgressEmitter(
  runtime: DesktopRuntime,
  getMainWindow: () => BrowserWindow | null,
): void {
  runtime.setProgressEmitter((event) => {
    sendParseProgress(getMainWindow(), event);
  });
}
