import { z } from "zod";

import { errorCodeSchema } from "../errors/codes.ts";
import { isoTimestampSchema } from "../structure/primitives.ts";
import { canonicalSyncJson, syncSha256Hex, utf8ByteLength } from "./canonical-hash.ts";
import { SYNC_REASON_CODES } from "./reason-codes.ts";
import {
  SYNC_OBJECT_TYPES,
  isForbiddenSyncFieldName,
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

/** 递归求最大字符串码点长度（用于单对象文本上限）。 */
function maxStringCodePointLength(value: unknown): number {
  if (typeof value === "string") {
    let count = 0;
    for (const _ of value) {
      count += 1;
    }
    return count;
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

/**
 * `POST /sync/batches` 入参：`{ schemaVersion: "1", clientBatchKey, handoutVersionId, reasonHint?, objects, displayMeta? }`。
 *
 * - `reasonHint` 仅提示，不作为索引任务参数（任务由服务端按实际写入派生）；
 * - `objects` 非空且 ≤ `SYNC_MAX_OBJECTS_PER_BATCH`；`chunks` 批内总数 ≤ `SYNC_MAX_CHUNKS_PER_BATCH`；
 * - 单对象任一字符串码点长度 ≤ `SYNC_MAX_OBJECT_TEXT_CHARS`、payload JSON 体积 ≤
 *   `SYNC_MAX_OBJECT_JSON_BYTES`；整批请求 JSON 体积 ≤ `SYNC_MAX_REQUEST_BYTES`；
 * - 禁止字段递归扫描（键名规范化后命中）→ 自定义 issue 消息以 `FORBIDDEN_FIELD` 开头；
 * - 超限 → 自定义 issue 消息以 `SYNC_LIMIT_EXCEEDED` 开头。
 */
export const syncBatchRequestSchema = z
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
    if (batch.objects.length > SYNC_MAX_OBJECTS_PER_BATCH) {
      ctx.addIssue({
        code: "custom",
        path: ["objects"],
        message: `${SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED}: objects exceed ${SYNC_MAX_OBJECTS_PER_BATCH} per batch`,
      });
    }
    let chunkCount = 0;
    batch.objects.forEach((object, index) => {
      if (object.objectType === "chunks") {
        chunkCount += object.payload.chunks.length;
      }
      // payload 递归禁止字段扫描（纵深防御；.strict() 白名单仍是主防线）。
      scanForbiddenKeys(object.payload, ["objects", index, "payload"], ctx);
      const textLength = maxStringCodePointLength(object.payload);
      if (textLength > SYNC_MAX_OBJECT_TEXT_CHARS) {
        ctx.addIssue({
          code: "custom",
          path: ["objects", index, "payload"],
          message: `${SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED}: object text exceeds ${SYNC_MAX_OBJECT_TEXT_CHARS} chars`,
        });
      }
      const objectBytes = utf8ByteLength(JSON.stringify(object.payload));
      if (objectBytes > SYNC_MAX_OBJECT_JSON_BYTES) {
        ctx.addIssue({
          code: "custom",
          path: ["objects", index, "payload"],
          message: `${SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED}: object JSON exceeds ${SYNC_MAX_OBJECT_JSON_BYTES} bytes`,
        });
      }
    });
    if (chunkCount > SYNC_MAX_CHUNKS_PER_BATCH) {
      ctx.addIssue({
        code: "custom",
        path: ["objects"],
        message: `${SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED}: chunks exceed ${SYNC_MAX_CHUNKS_PER_BATCH} per batch`,
      });
    }
    const requestBytes = utf8ByteLength(JSON.stringify(batch));
    if (requestBytes > SYNC_MAX_REQUEST_BYTES) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: `${SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED}: request exceeds ${SYNC_MAX_REQUEST_BYTES} bytes`,
      });
    }
  });
export type SyncBatchRequest = z.infer<typeof syncBatchRequestSchema>;

function scanForbiddenKeys(
  value: unknown,
  basePath: (string | number)[],
  ctx: z.RefinementCtx,
): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanForbiddenKeys(item, [...basePath, index], ctx));
    return;
  }
  if (value === null || typeof value !== "object") {
    return;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (isForbiddenSyncFieldName(key)) {
      ctx.addIssue({
        code: "custom",
        path: [...basePath, key],
        message: `${SYNC_REASON_CODES.FORBIDDEN_FIELD}: forbidden field`,
      });
      continue;
    }
    scanForbiddenKeys(record[key], [...basePath, key], ctx);
  }
}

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
  upload: [...SYNC_OBJECT_TYPES] as SyncObjectType[],
  doNotUpload: [
    "原始讲义文件本体",
    "原始版面 / 坐标",
    "解析临时文件",
    "本地凭据与缓存",
    "客户端向量",
    "密钥",
  ],
});
