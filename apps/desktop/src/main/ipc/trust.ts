import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

export const IPC_UNTRUSTED_SOURCE_ERROR = "Blocked IPC call from untrusted sender";

/** 校验调用来源：只接受主窗口主 frame 的 IPC 调用（拒绝子 frame / 其他 webContents）。 */
export function isTrustedIpcSender(
  event: IpcMainInvokeEvent,
  mainWindow: BrowserWindow | null,
): boolean {
  if (!mainWindow || !event.senderFrame) {
    return false;
  }
  return (
    event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame
  );
}
