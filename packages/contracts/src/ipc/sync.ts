import { z } from "zod";

import { handoutSyncStatusSchema, syncToggleStateSchema } from "../api/enums.ts";
import { ipcResultSchema } from "../errors/app.ts";
import { errorCodeSchema } from "../errors/codes.ts";
import { isoTimestampSchema } from "../structure/primitives.ts";
import { uploadDisclosureSchema } from "../sync/sync-batch.ts";

/**
 * 同步协调器（模块 7）受控 IPC 通道（FOMA-33 既有三通道 + FOMA-37 增量四通道：
 * `getUploadDisclosure` / `trigger` / `getPendingSummary` / `progress`）。
 */
export const SYNC_IPC_CHANNELS = {
  getState: "sync:getState",
  getUploadDisclosure: "sync:getUploadDisclosure",
  setEnabled: "sync:setEnabled",
  trigger: "sync:trigger",
  getPendingSummary: "sync:getPendingSummary",
  progress: "sync:progress",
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

/** `sync:setEnabled`：未接入返回 `NOT_IMPLEMENTED`；首次开启须确认当前上传披露版本（FOMA-37）。 */
export const syncSetEnabledInputSchema = z
  .object({
    enabled: z.boolean(),
    disclosureAcknowledgedVersion: z.string().min(1).optional(),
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

// ---------------------------------------------------------------------------
// FOMA-37 T1 增补：上传披露 / 触发 / 待同步摘要 / 进度事件（增量不重定义既有 FOMA-33 符号）
// ---------------------------------------------------------------------------

export const syncGetUploadDisclosureInputSchema = z.void();
export type SyncGetUploadDisclosureInput = z.infer<typeof syncGetUploadDisclosureInputSchema>;

/** `sync:getUploadDisclosure` 结果：版本化披露内容 + 当前已确认版本（未确认 null）。 */
export const syncGetUploadDisclosureResultSchema = z
  .object({
    disclosure: uploadDisclosureSchema,
    acknowledgedVersion: z.string().min(1).nullable(),
  })
  .strict();
export type SyncGetUploadDisclosureResult = z.infer<typeof syncGetUploadDisclosureResultSchema>;
export const syncGetUploadDisclosureResponseSchema = ipcResultSchema(
  syncGetUploadDisclosureResultSchema,
);

export const syncGetStateInputSchema = z.void();
export type SyncGetStateInput = z.infer<typeof syncGetStateInputSchema>;
export const syncGetStateResponseSchema = ipcResultSchema(syncGetStateResultSchema);
export const syncSetEnabledResponseSchema = ipcResultSchema(syncSetEnabledResultSchema);

/**
 * 仅可触发指定讲义版本（可选）；不接受任意本地路径 / 文件名。
 * 与 FOMA-30/33 桌面 IPC（`syncGetVersionStatusInputSchema`）一致用 `min(1)`（本地工作区 ID 可为非 UUID 字符串）；
 * 云端同步载荷仍按 A-1 使用 UUID（T9/T10 负责本地 ID ↔ 云端 UUID 映射）。
 */
export const syncTriggerInputSchema = z
  .object({
    handoutVersionId: z.string().min(1).optional(),
  })
  .strict();
export type SyncTriggerInput = z.infer<typeof syncTriggerInputSchema>;

export const syncTriggerResultSchema = z
  .object({
    jobId: z.string().min(1),
    state: z.literal("syncing"),
  })
  .strict();
export type SyncTriggerResult = z.infer<typeof syncTriggerResultSchema>;
export const syncTriggerResponseSchema = ipcResultSchema(syncTriggerResultSchema);

export const syncGetPendingSummaryInputSchema = z.void();
export type SyncGetPendingSummaryInput = z.infer<typeof syncGetPendingSummaryInputSchema>;

export const syncGetPendingSummaryResultSchema = z
  .object({
    pendingCount: z.number().int().nonnegative(),
    failedCount: z.number().int().nonnegative(),
    lastSyncedAt: isoTimestampSchema.nullable(),
    lastErrorCode: errorCodeSchema.nullable(),
  })
  .strict();
export type SyncGetPendingSummaryResult = z.infer<typeof syncGetPendingSummaryResultSchema>;
export const syncGetPendingSummaryResponseSchema = ipcResultSchema(
  syncGetPendingSummaryResultSchema,
);

export const syncProgressStateSchema = z.enum(["syncing", "succeeded", "failed", "cancelled"]);
export type SyncProgressState = z.infer<typeof syncProgressStateSchema>;

/** 主 → 渲染进度事件（仅计数 / 状态 / 错误码，无正文）。 */
export const syncProgressEventSchema = z
  .object({
    jobId: z.string().min(1),
    handoutVersionId: z.string().min(1).optional(),
    state: syncProgressStateSchema,
    processed: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
    errorCode: errorCodeSchema.optional(),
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
export type SyncProgressEvent = z.infer<typeof syncProgressEventSchema>;

// ---------------------------------------------------------------------------
// 业务 trace payload 白名单 / 禁止键（计划 §3.5 H；T11 统一脱敏出口消费）
// ---------------------------------------------------------------------------

export const TRACE_PAYLOAD_ALLOWED_KEYS = [
  "stage",
  "route",
  "attempt",
  "outcome",
  "regeneratedCount",
  "modelVersions",
  "promptVersions",
  "retrievalCandidateCount",
  "topK",
  "promptHash",
  "citationCount",
  "droppedCount",
  "syncState",
  "pendingIndexCount",
  "errorName",
] as const;

export const TRACE_PAYLOAD_FORBIDDEN_KEYS = [
  "question",
  "answer",
  "content",
  "text",
  "chunkText",
  "quotedText",
  "citationText",
  "prompt",
  "messages",
  "rawResponse",
  "rawError",
  "authorization",
  "token",
  "apiKey",
  "secret",
  "password",
  "connectionString",
  "databaseUrl",
  "filePath",
  "absolutePath",
  "stack",
] as const;

export type TracePayloadAllowedKey = (typeof TRACE_PAYLOAD_ALLOWED_KEYS)[number];
export type TracePayloadForbiddenKey = (typeof TRACE_PAYLOAD_FORBIDDEN_KEYS)[number];
