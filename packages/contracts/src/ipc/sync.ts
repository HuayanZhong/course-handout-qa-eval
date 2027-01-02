import { z } from "zod";

import { handoutSyncStatusSchema, syncToggleStateSchema } from "../api/enums.ts";

/** 同步协调器（模块 7）受控 IPC 通道。 */
export const SYNC_IPC_CHANNELS = {
  getState: "sync:getState",
  setEnabled: "sync:setEnabled",
  getVersionStatus: "sync:getVersionStatus",
} as const;

export type SyncIpcChannel = (typeof SYNC_IPC_CHANNELS)[keyof typeof SYNC_IPC_CHANNELS];

/** 同步能力可用性：未接入 / 读取失败时按关闭口径门控。 */
export const syncAvailabilitySchema = z.enum(["available", "not_connected", "read_failed"]);
export type SyncAvailability = z.infer<typeof syncAvailabilitySchema>;

/**
 * 同步开关快照（`sync:getState` / `sync:setEnabled` 结果）。
 * 未接入返回 `unknown` + `not_connected`；读取失败返回 `unknown` + `read_failed`。
 */
export const syncSwitchSnapshotSchema = z
  .object({
    switch: syncToggleStateSchema,
    availability: syncAvailabilitySchema,
  })
  .superRefine((snapshot, ctx) => {
    if (snapshot.availability !== "available" && snapshot.switch !== "unknown") {
      ctx.addIssue({
        code: "custom",
        path: ["switch"],
        message: "switch must be unknown when availability is not available",
      });
    }
    if (snapshot.availability === "available" && snapshot.switch === "unknown") {
      ctx.addIssue({
        code: "custom",
        path: ["switch"],
        message: "available snapshot must have switch on or off",
      });
    }
  });
export type SyncSwitchSnapshot = z.infer<typeof syncSwitchSnapshotSchema>;

/** `sync:getState`：无入参 → `SyncSwitchSnapshot`。 */
export const syncGetStateResultSchema = syncSwitchSnapshotSchema;
export type SyncGetStateResult = z.infer<typeof syncGetStateResultSchema>;

/** `sync:setEnabled`：未接入返回 `NOT_IMPLEMENTED`。 */
export const syncSetEnabledInputSchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict();
export type SyncSetEnabledInput = z.infer<typeof syncSetEnabledInputSchema>;

export const syncSetEnabledResultSchema = syncSwitchSnapshotSchema;
export type SyncSetEnabledResult = z.infer<typeof syncSetEnabledResultSchema>;

/** 讲义版本同步 / 索引状态（与 `KbCloudStatus` 共用 `handoutSyncStatusSchema` 基础形状）。 */
export const versionSyncStatusSchema = handoutSyncStatusSchema;
export type VersionSyncStatus = z.infer<typeof versionSyncStatusSchema>;

export const syncGetVersionStatusInputSchema = z
  .object({
    handoutVersionId: z.string().min(1),
  })
  .strict();
export type SyncGetVersionStatusInput = z.infer<typeof syncGetVersionStatusInputSchema>;

export const syncGetVersionStatusResultSchema = versionSyncStatusSchema;
export type SyncGetVersionStatusResult = z.infer<typeof syncGetVersionStatusResultSchema>;
