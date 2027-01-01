import path from "node:path";

import { app, BrowserWindow } from "electron";

import { healthResponseSchema, type HealthResponse } from "@handout/contracts";
import { summarizeOutcomes } from "@handout/deterministic";

import { registerIpcHandlers } from "./ipc";

export const mainOk = {
  dir: path.sep,
  app,
  BrowserWindow,
  healthResponseSchema,
  summarizeOutcomes,
  registerIpcHandlers,
} satisfies Record<string, unknown>;

export type MainHealth = HealthResponse;
