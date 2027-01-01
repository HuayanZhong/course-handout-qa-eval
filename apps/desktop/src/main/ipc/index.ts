import { app, ipcMain } from "electron";

import { appInfoSchema, IPC_CHANNELS } from "@handout/contracts/ipc";

/** 受控 IPC 注册：通道名与入出参 schema 均来自 @handout/contracts/ipc。 */
export function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.appInfo, () => {
    return appInfoSchema.parse({
      name: app.getName(),
      version: app.getVersion(),
    });
  });
}
