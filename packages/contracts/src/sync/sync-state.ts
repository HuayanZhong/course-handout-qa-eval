import { z } from "zod";

import { errorCodeSchema } from "../errors/codes.ts";

/**
 * 同步状态机（模块 7，计划 §3.6.3 / v2 §B-1）。
 *
 * 合法转换：
 * - `not_synced → pending`（本地有变更入队）
 * - `pending → syncing`（同步协调器开始发送）
 * - `syncing → synced | failed`
 * - `synced → pending`（本地新变更）| `stale`（版本被更新结构取代且旧版本未替换）
 * - `failed → pending | syncing`（重试）| `stale`
 * - `stale → pending`（重新入队待同步）
 * 其余转换非法，调用方拒绝并记录脱敏日志。
 */
export const SYNC_STATES = [
  "not_synced",
  "pending",
  "syncing",
  "synced",
  "failed",
  "stale",
] as const;

export const syncLifecycleStateSchema = z.enum(SYNC_STATES);
export type SyncLifecycleState = z.infer<typeof syncLifecycleStateSchema>;

export const SYNC_STATE_TRANSITIONS: Readonly<Record<SyncLifecycleState, readonly SyncLifecycleState[]>> =
  Object.freeze({
    not_synced: Object.freeze(["pending"] as const),
    pending: Object.freeze(["syncing"] as const),
    syncing: Object.freeze(["synced", "failed"] as const),
    synced: Object.freeze(["pending", "stale"] as const),
    failed: Object.freeze(["pending", "syncing", "stale"] as const),
    stale: Object.freeze(["pending"] as const),
  });

export function canTransitionSyncState(from: SyncLifecycleState, to: SyncLifecycleState): boolean {
  return SYNC_STATE_TRANSITIONS[from].includes(to);
}

/** 索引状态投影（`absent` = 尚未写入索引元数据）。 */
export const syncIndexStateSchema = z.enum(["absent", "pendingIndex", "ready", "failed"]);
export type SyncIndexState = z.infer<typeof syncIndexStateSchema>;

/** 同步批次回执（成功路径专用；首次写入 `201`，重放 `200` + `replayed=true`）。 */
export const syncStateViewSchema = z
  .object({
    enabled: z.boolean(),
    disclosureAcknowledgedVersion: z.string().min(1).nullable(),
    state: syncLifecycleStateSchema,
    pendingCount: z.number().int().nonnegative(),
    pendingIndexCount: z.number().int().nonnegative(),
    lastSyncedAt: z.string().datetime().nullable(),
    lastErrorCode: errorCodeSchema.nullable(),
  })
  .strict();
export type SyncStateView = z.infer<typeof syncStateViewSchema>;

/** `GET /sync/status` 响应（BFF / 前端状态与问答预检）。 */
export const syncStatusViewSchema = z
  .object({
    handoutVersionId: z.string().uuid(),
    syncState: syncLifecycleStateSchema,
    pendingObjectCount: z.number().int().nonnegative(),
    pendingIndexCount: z.number().int().nonnegative(),
    lastSyncedAt: z.string().datetime().nullable(),
    indexState: syncIndexStateSchema,
    embeddingModelVersion: z.string().min(1).nullable(),
    tokenizerVersion: z.string().min(1).nullable(),
    lastErrorCode: errorCodeSchema.nullable(),
  })
  .strict();
export type SyncStatusView = z.infer<typeof syncStatusViewSchema>;
