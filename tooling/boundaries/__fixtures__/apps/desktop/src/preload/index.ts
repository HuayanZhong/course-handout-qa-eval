import { contextBridge } from "electron";

import { appInfoSchema, IPC_CHANNELS } from "@handout/contracts/ipc";

import { preloadHelper } from "./ok-helper";

export const exposePreload = () =>
  contextBridge.exposeInMainWorld("desktopAPI", { appInfoSchema, IPC_CHANNELS, preloadHelper });
