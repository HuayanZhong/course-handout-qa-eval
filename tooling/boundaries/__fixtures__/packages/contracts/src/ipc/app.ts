import { z } from "zod";

export const IPC_CHANNELS = { appInfo: "app:info" } as const;
export const appInfoSchema = z.object({ name: z.string() });
