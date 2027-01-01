import { z } from "zod";

/** 受控 IPC 通道名（主进程注册与 preload 白名单共用）。 */
export const IPC_CHANNELS = {
  appInfo: "app:info",
} as const;

export const appInfoSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
});

export type AppInfo = z.infer<typeof appInfoSchema>;
