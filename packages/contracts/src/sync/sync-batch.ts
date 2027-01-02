import { z } from "zod";

import { errorCodeSchema } from "../errors/codes.ts";
import { isoTimestampSchema, validationCodePointLength } from "../structure/primitives.ts";
import { canonicalSyncJson, syncSha256Hex, utf8ByteLength } from "./canonical-hash.ts";
import { SYNC_REASON_CODES } from "./reason-codes.ts";
import {
  SYNC_OBJECT_TYPES,
  findForbiddenSyncFieldPaths,
  isSyncObjectType,
  syncObjectSchema,
  syncObjectTypeSchema,
  type SyncObject,
  type SyncObjectType,
} from "./sync-objects.ts";

/**
 * 同步批次请求 / 回执 / 同步记录 / 上传披露契约（FOMA-37 计划 v2 §B-1）。
 */

export const SYNC_SCHEMA_VERSION = "1" as const;

// 批次 / 对象 / 体积上限（契约显式常量 + 单测冻结；超限 `VALIDATION_ERROR` + `SYNC_LIMIT_EXCEEDED`）
export const SYNC_MAX_OBJECTS_PER_BATCH = 500;
export const SYNC_MAX_CHUNKS_PER_BATCH = 2000;
export const SYNC_MAX_OBJECT_TEXT_CHARS = 200_000;
export const SYNC_MAX_OBJECT_JSON_BYTES = 1024 * 1024; // 1 MiB
export const SYNC_MAX_REQUEST_BYTES = 16 * 1024 * 1024; // 16 MiB
export const SYNC_MAX_EXPORT_BYTES = 20 * 1024 * 1024; // 20 MiB（导出产物，迁移 4 / 模块 5）
export const SYNC_MAX_CLIENT_BATCH_KEY_LENGTH = 128;
export const SYNC_MAX_CLIENT_APP_VERSION_LENGTH = 64;

export const SYNC_RECORDS_DEFAULT_LIMIT = 20;
export const SYNC_RECORDS_MAX_LIMIT = 100;

export const syncReasonHintSchema = z.enum(["initial", "resync", "reindex"]);
export type SyncReasonHint = z.infer<typeof syncReasonHintSchema>;

export const syncDisplayMetaSchema = z
  .object({
    clientAppVersion: z.string().trim().min(1).max(SYNC_MAX_CLIENT_APP_VERSION_LENGTH).optional(),
    syncStartedAt: isoTimestampSchema.optional(),
  })
  .strict();
export type SyncDisplayMeta = z.infer<typeof syncDisplayMetaSchema>;

/** 递归求最大字符串码点长度（用于单对象文本上限；UTF-16 长度已 ≤ 上限时无需逐码点计数）。 */
function maxStringCodePointLength(value: unknown): number {
  if (typeof value === "string") {
    return value.length <= SYNC_MAX_OBJECT_TEXT_CHARS
      ? value.length
      : validationCodePointLength(value);
  }
  if (Array.isArray(value)) {
    let maximum = 0;
    for (const item of value) {
      const candidate = maxStringCodePointLength(item);
      if (candidate > maximum) {
        maximum = candidate;
      }
    }
    return maximum;
  }
  if (value !== null && typeof value === "object") {
    let maximum = 0;
    for (const item of Object.values(value as Record<string, unknown>)) {
      const candidate = maxStringCodePointLength(item);
      if (candidate > maximum) {
        maximum = candidate;
      }
    }
    return maximum;
  }
  return 0;
}

function addBatchIssue(
  ctx: z.RefinementCtx,
  path: (string | number)[],
  reasonCode: string,
  detail: string,
): void {
  ctx.addIssue({
    code: "custom",
    path,
    message: `${reasonCode}: ${detail}`,
  });
}

/**
 * 对**原始入参**做体积 / 数量 / 禁止字段审计（在任何 Zod 剥离未知键之前执行）：
 * - 整批 JSON 体积（UTF-8 字节）≤ `SYNC_MAX_REQUEST_BYTES`；
 * - 递归禁止字段扫描（键名规范化后命中）→ `FORBIDDEN_FIELD`（含嵌套在 P0 schema 未知字段中的载荷）；
 * - `objects` 数量 ≤ `SYNC_MAX_OBJECTS_PER_BATCH`、`chunks` 批内总数 ≤ `SYNC_MAX_CHUNKS_PER_BATCH`；
 * - 单对象 payload 任一字符串码点长度 ≤ `SYNC_MAX_OBJECT_TEXT_CHARS`、payload JSON 体积 ≤
 *   `SYNC_MAX_OBJECT_JSON_BYTES`。
 */
function auditRawSyncBatchRequest(value: unknown, ctx: z.RefinementCtx): void {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return;
  }
  let rawBytes: number;
  try {
    const rawJson = JSON.stringify(value);
    rawBytes = rawJson === undefined ? 0 : utf8ByteLength(rawJson);
  } catch {
    return;
  }
  if (rawBytes > SYNC_MAX_REQUEST_BYTES) {
    addBatchIssue(
      ctx,
      [],
      SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED,
      `request exceeds ${SYNC_MAX_REQUEST_BYTES} bytes`,
    );
  }
  for (const hitPath of findForbiddenSyncFieldPaths(value)) {
    addBatchIssue(ctx, hitPath, SYNC_REASON_CODES.FORBIDDEN_FIELD, "forbidden field");
  }
  const objects = (value as Record<string, unknown>).objects;
  if (!Array.isArray(objects)) {
    return;
  }
  if (objects.length > SYNC_MAX_OBJECTS_PER_BATCH) {
    addBatchIssue(
      ctx,
      ["objects"],
      SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED,
      `objects exceed ${SYNC_MAX_OBJECTS_PER_BATCH} per batch`,
    );
  }
  let chunkCount = 0;
  objects.forEach((object, index) => {
    if (object === null || typeof object !== "object" || Array.isArray(object)) {
      return;
    }
    const objectRecord = object as Record<string, unknown>;
    const payload = objectRecord.payload;
    if (
      objectRecord.objectType === "chunks" &&
      payload !== null &&
      typeof payload === "object" &&
      !Array.isArray(payload)
    ) {
      const chunks = (payload as Record<string, unknown>).chunks;
      if (Array.isArray(chunks)) {
        chunkCount += chunks.length;
      }
    }
    if (maxStringCodePointLength(payload) > SYNC_MAX_OBJECT_TEXT_CHARS) {
      addBatchIssue(
        ctx,
        ["objects", index, "payload"],
        SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED,
        `object text exceeds ${SYNC_MAX_OBJECT_TEXT_CHARS} chars`,
      );
    }
    let payloadBytes = 0;
    try {
      const payloadJson = JSON.stringify(payload);
      payloadBytes = payloadJson === undefined ? 0 : utf8ByteLength(payloadJson);
    } catch {
      payloadBytes = 0;
    }
    if (payloadBytes > SYNC_MAX_OBJECT_JSON_BYTES) {
      addBatchIssue(
        ctx,
        ["objects", index, "payload"],
        SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED,
        `object JSON exceeds ${SYNC_MAX_OBJECT_JSON_BYTES} bytes`,
      );
    }
  });
  if (chunkCount > SYNC_MAX_CHUNKS_PER_BATCH) {
    addBatchIssue(
      ctx,
      ["objects"],
      SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED,
      `chunks exceed ${SYNC_MAX_CHUNKS_PER_BATCH} per batch`,
    );
  }
}

/** 批次头 `handoutVersionId` 必须与讲义链路对象 payload 内的版本标识一致。 */
function checkBatchVersionConsistency(
  batch: { handoutVersionId: string; objects: SyncObject[] },
  ctx: z.RefinementCtx,
): void {
  batch.objects.forEach((object, index) => {
    let payloadVersion: string | undefined;
    if (object.objectType === "structure_tree") {
      payloadVersion = object.payload.structureTree.handoutVersionId;
    } else if (object.objectType === "normalized_paragraphs") {
      payloadVersion = object.payload.normalizedParagraphSequence.handoutVersionId;
    } else if (object.objectType === "chunks") {
      payloadVersion = object.payload.chunkingBinding.handoutVersionId;
    } else if (object.objectType === "qa_record") {
      payloadVersion = object.payload.handoutVersionId;
    }
    if (payloadVersion !== undefined && payloadVersion !== batch.handoutVersionId) {
      ctx.addIssue({
        code: "custom",
        path: ["objects", index, "payload"],
        message: "handoutVersionId must equal batch.handoutVersionId",
      });
    }
  });
}

/**
 * `POST /sync/batches` 入参：`{ schemaVersion: "1", clientBatchKey, handoutVersionId, reasonHint?, objects, displayMeta? }`。
 *
 * - `reasonHint` 仅提示，不作为索引任务参数（任务由服务端按实际写入派生）；
 * - 原始入参审计（见 `auditRawSyncBatchRequest`）：数量 / 文本 / payload 体积 / 整批体积 / 禁止字段；
 * - 类型校验：顶层与对象信封 `.strict()`；讲义链路对象 payload 内 `handoutVersionId` 必须等于批次头。
 */
const syncBatchObjectSchema = z
  .object({
    schemaVersion: z.literal(SYNC_SCHEMA_VERSION),
    clientBatchKey: z.string().trim().min(1).max(SYNC_MAX_CLIENT_BATCH_KEY_LENGTH),
    handoutVersionId: z.string().uuid(),
    reasonHint: syncReasonHintSchema.optional(),
    objects: z.array(syncObjectSchema).min(1),
    displayMeta: syncDisplayMetaSchema.optional(),
  })
  .strict()
  .superRefine((batch, ctx) => {
    checkBatchVersionConsistency(batch, ctx);
  });

export const syncBatchRequestSchema = z.preprocess((value, ctx) => {
  auditRawSyncBatchRequest(value, ctx);
  return value;
}, syncBatchObjectSchema);
export type SyncBatchRequest = z.infer<typeof syncBatchRequestSchema>;

/**
 * 载荷哈希：`sha256(canonicalJson({ schemaVersion, handoutVersionId, reasonHint?, objects }))`。
 * 不含 `clientBatchKey` 与 `displayMeta`（同 key 重试同载荷才视为重放）。
 */
export interface SyncPayloadHashInput {
  schemaVersion: typeof SYNC_SCHEMA_VERSION;
  handoutVersionId: string;
  reasonHint?: SyncReasonHint;
  objects: readonly SyncObject[];
}

export function computeSyncPayloadHash(input: SyncPayloadHashInput): string {
  const preimage: Record<string, unknown> = {
    schemaVersion: input.schemaVersion,
    handoutVersionId: input.handoutVersionId,
    objects: input.objects,
  };
  if (input.reasonHint !== undefined) {
    preimage.reasonHint = input.reasonHint;
  }
  return syncSha256Hex(canonicalSyncJson(preimage));
}

// ---------------------------------------------------------------------------
// 同步计数 / 回执 / 记录 / 查询
// ---------------------------------------------------------------------------

export const syncObjectCountsSchema = z
  .record(z.string(), z.number().int().nonnegative())
  .superRefine((counts, ctx) => {
    for (const key of Object.keys(counts)) {
      if (!isSyncObjectType(key)) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "objectCounts keys must be sync object types",
        });
      }
    }
  });
export type SyncObjectCounts = z.infer<typeof syncObjectCountsSchema>;

/** 成功路径专用回执（去掉 `status` 字段；失败统一走 `{ error: AppError }` 封套）。 */
export const syncBatchReceiptSchema = z
  .object({
    syncRecordId: z.string().uuid(),
    clientBatchKey: z.string().min(1),
    replayed: z.boolean(),
    objectCounts: syncObjectCountsSchema,
    pendingIndexCount: z.number().int().nonnegative(),
    indexTaskEnqueued: z.boolean(),
    createdAt: z.string().datetime(),
  })
  .strict();
export type SyncBatchReceipt = z.infer<typeof syncBatchReceiptSchema>;

export const syncRecordStatusSchema = z.enum(["succeeded", "failed"]);
export type SyncRecordStatus = z.infer<typeof syncRecordStatusSchema>;

/** 同步记录对外投影（`GET /sync/records` 返回项；不含 `workspaceId` / `payloadHash` 等内部字段）。 */
export const syncRecordSchema = z
  .object({
    id: z.string().uuid(),
    clientBatchKey: z.string().min(1),
    handoutVersionId: z.string().uuid().nullable(),
    objectType: z.string().min(1).nullable(),
    objectId: z.string().min(1).nullable(),
    action: z.string().min(1),
    status: syncRecordStatusSchema,
    errorCode: errorCodeSchema.nullable(),
    objectCounts: syncObjectCountsSchema,
    durationMs: z.number().int().nonnegative().nullable(),
    createdAt: z.string().datetime(),
  })
  .strict();
export type SyncRecord = z.infer<typeof syncRecordSchema>;

export const syncRecordsQuerySchema = z
  .object({
    handoutVersionId: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(SYNC_RECORDS_MAX_LIMIT).default(SYNC_RECORDS_DEFAULT_LIMIT),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();
export type SyncRecordsQuery = z.infer<typeof syncRecordsQuerySchema>;

export const syncRecordsResponseSchema = z
  .object({
    items: z.array(syncRecordSchema),
    nextCursor: z.string().min(1).nullable(),
  })
  .strict();
export type SyncRecordsResponse = z.infer<typeof syncRecordsResponseSchema>;

export const syncStatusQuerySchema = z
  .object({
    handoutVersionId: z.string().uuid(),
  })
  .strict();
export type SyncStatusQuery = z.infer<typeof syncStatusQuerySchema>;

// ---------------------------------------------------------------------------
// 上传披露（版本化常量；桌面 IPC / BFF / 前端设置页共用）
// ---------------------------------------------------------------------------

export const UPLOAD_DISCLOSURE_VERSION = "1" as const;

export const uploadDisclosureSchema = z
  .object({
    version: z.literal(UPLOAD_DISCLOSURE_VERSION),
    upload: z.array(syncObjectTypeSchema).min(1),
    doNotUpload: z.array(z.string().min(1)).min(1),
  })
  .strict();
export type UploadDisclosure = z.infer<typeof uploadDisclosureSchema>;

export const UPLOAD_DISCLOSURE: Readonly<UploadDisclosure> = Object.freeze({
  version: UPLOAD_DISCLOSURE_VERSION,
  upload: Object.freeze([...SYNC_OBJECT_TYPES]) as unknown as SyncObjectType[],
  doNotUpload: Object.freeze([
    "原始讲义文件本体",
    "原始版面 / 坐标",
    "解析临时文件",
    "本地凭据与缓存",
    "客户端向量",
    "密钥",
  ]) as unknown as string[],
});
