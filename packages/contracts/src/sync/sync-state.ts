import { z } from "zod";

import { errorCodeSchema } from "../errors/codes.ts";

/**
 * 同步状态机与索引状态（单一来源，FOMA-37 A-1 / 客户端开发对齐）。
 *
 * 同步状态（`syncState`）六态：
 * - 合法转换：`not_synced → pending → syncing → synced | failed`；
 *   `synced → pending | stale`；`failed → pending | syncing | stale`；`stale → pending`；
 *   其余转换非法，调用方拒绝并记录脱敏日志。
 * - 前端不可用 / 读取失败不进入本枚举（由 `syncSwitchSnapshotSchema.availability` 与 `AppError` 表达）。
 *
 * 索引状态（`indexStatus`）唯一规范名（DB 列 `chunk.index_status`，契约字段 `indexStatus`）：
 * - 取值 `absent | pendingIndex | ready | failed`；DB 只存 `pendingIndex | ready`；
 *   `absent` = 该讲义版本无活跃片段 / 未同步；`failed` = 派生值（`index_status='pendingIndex'`
 *   且 `index_error_code is not null`）；`unknown` 不进枚举（前端 `availability` 表达）。
 * - `api/enums.ts` 从本文件 re-export `syncStateSchema` / `indexStatusSchema`，不重复定义。
 */
export const SYNC_STATES = [
  "not_synced",
  "pending",
  "syncing",
  "synced",
  "failed",
  "stale",
] as const;

export const syncStateSchema = z.enum(SYNC_STATES);
export type SyncState = z.infer<typeof syncStateSchema>;

export const SYNC_STATE_TRANSITIONS: Readonly<Record<SyncState, readonly SyncState[]>> =
  Object.freeze({
    not_synced: Object.freeze(["pending"] as const),
    pending: Object.freeze(["syncing"] as const),
    syncing: Object.freeze(["synced", "failed"] as const),
    synced: Object.freeze(["pending", "stale"] as const),
    failed: Object.freeze(["pending", "syncing", "stale"] as const),
    stale: Object.freeze(["pending"] as const),
  });

export function canTransitionSyncState(from: SyncState, to: SyncState): boolean {
  return SYNC_STATE_TRANSITIONS[from].includes(to);
}

/** 索引状态（契约字段 `indexStatus`；DB 列 `chunk.index_status` 只存 `pendingIndex | ready`）。 */
export const INDEX_STATUSES = ["absent", "pendingIndex", "ready", "failed"] as const;

export const indexStatusSchema = z.enum(INDEX_STATUSES);
export type IndexStatus = z.infer<typeof indexStatusSchema>;

/**
 * FOMA-37 同步状态视图（供主进程内部状态 / T9/T10 后续增量组合返回使用；
 * FOMA-33 既有 `sync:getState` 当前仍返回 `syncSwitchSnapshotSchema`，两者字段不同名不冲突）。
 */
export const syncStateViewSchema = z
  .object({
    enabled: z.boolean(),
    disclosureAcknowledgedVersion: z.string().min(1).nullable(),
    state: syncStateSchema,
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
    syncState: syncStateSchema,
    pendingObjectCount: z.number().int().nonnegative(),
    pendingIndexCount: z.number().int().nonnegative(),
    lastSyncedAt: z.string().datetime().nullable(),
    indexStatus: indexStatusSchema,
    embeddingModelVersion: z.string().min(1).nullable(),
    tokenizerVersion: z.string().min(1).nullable(),
    lastErrorCode: errorCodeSchema.nullable(),
  })
  .strict();
export type SyncStatusView = z.infer<typeof syncStatusViewSchema>;
