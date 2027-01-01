import { contextBridge, ipcRenderer } from "electron";

import { appInfoSchema, IPC_CHANNELS, type AppInfo } from "@handout/contracts/ipc";

// preload 只暴露领域级白名单方法，不暴露 raw ipcRenderer / 通用 fs / 任意路径。
const desktopAPI = {
  async getAppInfo(): Promise<AppInfo> {
    const raw: unknown = await ipcRenderer.invoke(IPC_CHANNELS.appInfo);
    return appInfoSchema.parse(raw);
  },
} as const;

contextBridge.exposeInMainWorld("desktopAPI", desktopAPI);
