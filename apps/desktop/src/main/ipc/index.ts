import { app, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";

import { appInfoSchema, IPC_CHANNELS } from "@handout/contracts/ipc";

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

/** 受控 IPC 注册：通道名与入出参 schema 来自 @handout/contracts/ipc，仅响应主窗口主 frame。 */
export function registerIpcHandlers(getMainWindow: () => BrowserWindow | null): void {
  ipcMain.handle(IPC_CHANNELS.appInfo, (event: IpcMainInvokeEvent) => {
    if (!isTrustedIpcSender(event, getMainWindow())) {
      throw new Error(IPC_UNTRUSTED_SOURCE_ERROR);
    }
    return appInfoSchema.parse({
      name: app.getName(),
      version: app.getVersion(),
    });
  });
}
