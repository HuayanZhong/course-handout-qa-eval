import { z } from "zod";

import { isoTimestampSchema } from "../structure/primitives.ts";
import { syncIndexStateSchema, syncLifecycleStateSchema } from "../sync/sync-state.ts";

/**
 * Realtime 契约（FOMA-37 计划 §3.5 E / v2 §B-3 迁移 4）。
 *
 * - 私有频道 topic：`workspace:<workspaceId>:sync` / `workspace:<workspaceId>:eval`；
 * - 事件载荷 `.strict()` 且**只含计数 / 状态**：禁止问题、答案、讲义原文、引用原文、提示词、
 *   模型原始响应；写入仅服务端（`SUPABASE_SECRET_KEY`），客户端只订阅；
 * - BFF `GET /api/sync/events` 转 SSE；断开降级轮询 `GET /api/sync/status`。
 */

export const REALTIME_CHANNELS = ["sync", "eval"] as const;
export const realtimeChannelSchema = z.enum(REALTIME_CHANNELS);
export type RealtimeChannel = z.infer<typeof realtimeChannelSchema>;

const UUID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** topic 严格正则：`^workspace:<uuid>:(sync|eval)$`（与迁移 4 的 `realtime_topic_workspace()` 同口径）。 */
export const REALTIME_TOPIC_REGEX = new RegExp(`^workspace:${UUID_PATTERN}:(sync|eval)$`, "i");

export const realtimeTopicSchema = z.string().regex(REALTIME_TOPIC_REGEX, {
  message: "topic must match workspace:<uuid>:(sync|eval)",
});
export type RealtimeTopic = z.infer<typeof realtimeTopicSchema>;

export function buildRealtimeTopic(workspaceId: string, channel: RealtimeChannel): RealtimeTopic {
  return realtimeTopicSchema.parse(`workspace:${workspaceId}:${channel}`);
}

export const syncStateEventSchema = z
  .object({
    type: z.literal("sync_state"),
    handoutVersionId: z.string().uuid(),
    syncState: syncLifecycleStateSchema,
    pendingObjectCount: z.number().int().nonnegative(),
    pendingIndexCount: z.number().int().nonnegative(),
    updatedAt: isoTimestampSchema,
  })
  .strict();
export type SyncStateEvent = z.infer<typeof syncStateEventSchema>;

export const indexStateEventSchema = z
  .object({
    type: z.literal("index_state"),
    handoutVersionId: z.string().uuid(),
    indexState: syncIndexStateSchema,
    pendingIndexCount: z.number().int().nonnegative(),
    updatedAt: isoTimestampSchema,
  })
  .strict();
export type IndexStateEvent = z.infer<typeof indexStateEventSchema>;

export const batchProgressStateSchema = z.enum([
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);
export type BatchProgressState = z.infer<typeof batchProgressStateSchema>;

export const batchProgressEventSchema = z
  .object({
    type: z.literal("batch_progress"),
    batchId: z.string().uuid(),
    state: batchProgressStateSchema,
    processed: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
    updatedAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((event, ctx) => {
    if (event.processed > event.total) {
      ctx.addIssue({
        code: "custom",
        path: ["processed"],
        message: "processed must be <= total",
      });
    }
  });
export type BatchProgressEvent = z.infer<typeof batchProgressEventSchema>;

export const realtimeEventSchema = z.discriminatedUnion("type", [
  syncStateEventSchema,
  indexStateEventSchema,
  batchProgressEventSchema,
]);
export type RealtimeEvent = z.infer<typeof realtimeEventSchema>;
