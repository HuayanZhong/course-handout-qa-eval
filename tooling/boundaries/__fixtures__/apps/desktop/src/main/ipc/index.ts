import { ipcMain } from "electron";

import { appInfoSchema, IPC_CHANNELS } from "@handout/contracts/ipc";

export const registerIpcHandlers = () => ({ ipcMain, appInfoSchema, IPC_CHANNELS });
