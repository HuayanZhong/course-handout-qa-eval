import { z } from "zod";

import { qaRecordCreateSchema, validationRecordCreateSchema } from "../api/qa-records.ts";
import { chunkSchema } from "../chunk/chunk.ts";
import { chunkingBindingSchema } from "../chunk/chunking-result.ts";
import { isoTimestampSchema, sha256HexSchema } from "../structure/primitives.ts";
import { normalizedParagraphSequenceSchema } from "../structure/normalized-paragraph.ts";
import { structureTreeSchema } from "../structure/structure-tree.ts";

/**
 * 同步对象白名单（Q-11，FOMA-37 计划 v2 §B-1）。
 *
 * - 客户端只能上传本表列出的对象类型；`index_task_meta` 已删除（索引任务一律服务端依据本批
 *   实际写入派生，客户端不能决定任务参数）；`sync_record` 由服务端生成（客户端不可传）。
 * - P0 处理器：讲义链路（`handout_metadata` / `structure_tree` / `normalized_paragraphs` /
 *   `chunks`）+ `qa_record` / `validation_record`；其余类型契约先定稿，P0 服务端返回
 *   `VALIDATION_ERROR` + `reasonCode=UNSUPPORTED_OBJECT_TYPE`（零落库）。
 * - 全部对象 `.strict()`：未知字段 / 禁止字段统一 `VALIDATION_ERROR` + `reasonCode=FORBIDDEN_FIELD`
 *   （不区分以免形成 oracle）；本文件另导出递归禁止字段扫描作为纵深防御。
 */

export const SYNC_OBJECT_TYPES = [
  // P0 处理器
  "handout_metadata",
  "structure_tree",
  "normalized_paragraphs",
  "chunks",
  "qa_record",
  "validation_record",
  // 随模块 4/5/6 接入（契约类型先入枚举，P0 无处理器）
  "dataset_version",
  "dataset_item",
  "gold_evidence",
  "annotation_record",
  "arbitration_record",
  "config_snapshot",
  "eval_batch",
  "eval_result",
  "eval_validation_record",
] as const;
export const syncObjectTypeSchema = z.enum(SYNC_OBJECT_TYPES);
export type SyncObjectType = z.infer<typeof syncObjectTypeSchema>;

export const P0_SUPPORTED_SYNC_OBJECT_TYPES = [
  "handout_metadata",
  "structure_tree",
  "normalized_paragraphs",
  "chunks",
  "qa_record",
  "validation_record",
] as const satisfies readonly SyncObjectType[];
export type P0SupportedSyncObjectType = (typeof P0_SUPPORTED_SYNC_OBJECT_TYPES)[number];

/** 客户端不得上传的对象类型（拒绝；`index_task_meta` 已从对象集删除，`sync_record` 由服务端生成）。 */
export const FORBIDDEN_SYNC_OBJECT_TYPES = ["index_task_meta", "sync_record"] as const;

export function isSyncObjectType(value: unknown): value is SyncObjectType {
  return typeof value === "string" && (SYNC_OBJECT_TYPES as readonly string[]).includes(value);
}

export function isP0SupportedSyncObjectType(value: unknown): value is P0SupportedSyncObjectType {
  return (
    typeof value === "string" &&
    (P0_SUPPORTED_SYNC_OBJECT_TYPES as readonly string[]).includes(value)
  );
}

export function isForbiddenSyncObjectType(value: unknown): boolean {
  return (
    typeof value === "string" && (FORBIDDEN_SYNC_OBJECT_TYPES as readonly string[]).includes(value)
  );
}

// ---------------------------------------------------------------------------
// P0 负载 schema（复用既有结构 / 片段 / 问答记录契约）
// ---------------------------------------------------------------------------

const nonBlankString = (maxLength: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maxLength)
    .refine((value) => value.length > 0, { message: "must not be blank" });

/** `handout_metadata` 负载。 */
export const handoutMetadataSyncPayloadSchema = z
  .object({
    handoutId: z.string().uuid(),
    courseId: z.string().uuid().nullable().optional(),
    title: nonBlankString(500),
    version: nonBlankString(64).optional(),
    generatedAt: isoTimestampSchema.optional(),
  })
  .strict();
export type HandoutMetadataSyncPayload = z.infer<typeof handoutMetadataSyncPayloadSchema>;

/** `structure_tree` 负载：结构树 + 版本 / 内容哈希（三者一致）。 */
export const structureTreeSyncPayloadSchema = z
  .object({
    structureTree: structureTreeSchema,
    structureContentHash: sha256HexSchema,
    structureVersion: z.number().int().min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.structureTree.structureVersion !== value.structureVersion) {
      ctx.addIssue({
        code: "custom",
        path: ["structureVersion"],
        message: "structureVersion must equal structureTree.structureVersion",
      });
    }
  });
export type StructureTreeSyncPayload = z.infer<typeof structureTreeSyncPayloadSchema>;

/** `normalized_paragraphs` 负载：规范化正文段落序列（已去页眉页脚、保留页码 / 字符区间）。 */
export const normalizedParagraphsSyncPayloadSchema = z
  .object({
    normalizedParagraphSequence: normalizedParagraphSequenceSchema,
  })
  .strict();
export type NormalizedParagraphsSyncPayload = z.infer<typeof normalizedParagraphsSyncPayloadSchema>;

/**
 * `chunks` 负载：片段文本 + 定位元数据 + 切分绑定；**不含向量 / tsvector / 索引版本列**
 * （`chunkSchema` 为 `.strict()`，未知字段如 `embedding` 直接拒绝）。
 * 服务端写入后置 `pendingIndex` 并派生索引任务。
 */
export const chunksSyncPayloadSchema = z
  .object({
    chunks: z.array(chunkSchema),
    chunkingBinding: chunkingBindingSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.chunks.forEach((chunk, index) => {
      if (chunk.handoutVersionId !== value.chunkingBinding.handoutVersionId) {
        ctx.addIssue({
          code: "custom",
          path: ["chunks", index, "handoutVersionId"],
          message: "chunk.handoutVersionId must equal chunkingBinding.handoutVersionId",
        });
      }
      if (seen.has(chunk.chunkId)) {
        ctx.addIssue({
          code: "custom",
          path: ["chunks", index, "chunkId"],
          message: "chunks must not contain duplicate chunkId",
        });
      }
      seen.add(chunk.chunkId);
    });
  });
export type ChunksSyncPayload = z.infer<typeof chunksSyncPayloadSchema>;

/** `qa_record` 负载：复用既有 `qaRecordCreateSchema`。 */
export const qaRecordSyncPayloadSchema = qaRecordCreateSchema;
export type QaRecordSyncPayload = z.infer<typeof qaRecordSyncPayloadSchema>;

/** `validation_record` 负载：复用既有 `validationRecordCreateSchema`。 */
export const validationRecordSyncPayloadSchema = validationRecordCreateSchema;
export type ValidationRecordSyncPayload = z.infer<typeof validationRecordSyncPayloadSchema>;

/**
 * 尚未接入处理器的对象类型负载占位：接受严格 JSON 对象（仍受递归禁止字段扫描与体积上限约束），
 * P0 服务端在处理器注册表查找失败时返回 `UNSUPPORTED_OBJECT_TYPE`。
 */
export const futureSyncPayloadSchema = z.record(z.string(), z.unknown());
export type FutureSyncPayload = z.infer<typeof futureSyncPayloadSchema>;

function objectEnvelope<TType extends SyncObjectType, TPayload extends z.ZodType>(
  objectType: TType,
  payload: TPayload,
) {
  return z.object({ objectType: z.literal(objectType), payload }).strict();
}

export const syncObjectSchema = z.discriminatedUnion("objectType", [
  objectEnvelope("handout_metadata", handoutMetadataSyncPayloadSchema),
  objectEnvelope("structure_tree", structureTreeSyncPayloadSchema),
  objectEnvelope("normalized_paragraphs", normalizedParagraphsSyncPayloadSchema),
  objectEnvelope("chunks", chunksSyncPayloadSchema),
  objectEnvelope("qa_record", qaRecordSyncPayloadSchema),
  objectEnvelope("validation_record", validationRecordSyncPayloadSchema),
  objectEnvelope("dataset_version", futureSyncPayloadSchema),
  objectEnvelope("dataset_item", futureSyncPayloadSchema),
  objectEnvelope("gold_evidence", futureSyncPayloadSchema),
  objectEnvelope("annotation_record", futureSyncPayloadSchema),
  objectEnvelope("arbitration_record", futureSyncPayloadSchema),
  objectEnvelope("config_snapshot", futureSyncPayloadSchema),
  objectEnvelope("eval_batch", futureSyncPayloadSchema),
  objectEnvelope("eval_result", futureSyncPayloadSchema),
  objectEnvelope("eval_validation_record", futureSyncPayloadSchema),
]);
export type SyncObject = z.infer<typeof syncObjectSchema>;

// ---------------------------------------------------------------------------
// 禁止字段 denylist（纵深防御；`.strict()` 白名单是主防线）
// ---------------------------------------------------------------------------

export const FORBIDDEN_SYNC_FIELDS = [
  // 原始文件字节 / Base64 / 数据 URL
  "rawFile",
  "fileBytes",
  "fileBase64",
  "sourceFile",
  "originalFile",
  "dataUrl",
  // 版面坐标
  "layoutCoordinates",
  "boundingBox",
  "bbox",
  "ocrBoxes",
  // 临时文件路径
  "tempFile",
  "tempPath",
  "localPath",
  "absolutePath",
  // 本地凭据
  "credential",
  "credentials",
  "refreshToken",
  "accessToken",
  "session",
  "cookie",
  // 客户端向量
  "embedding",
  "embeddings",
  "vector",
  "vectors",
  // 密钥
  "apiKey",
  "secretKey",
  "secret",
  "authorization",
  "password",
] as const;

/** 键名规范化：小写 + 去除 `_` / `-`（覆盖大小写 / 下划线 / 连字符变体）。 */
export function normalizeSyncFieldName(key: string): string {
  return key.toLowerCase().replace(/[_-]/g, "");
}

const FORBIDDEN_SYNC_FIELD_SET: ReadonlySet<string> = new Set(
  FORBIDDEN_SYNC_FIELDS.map(normalizeSyncFieldName),
);

export function isForbiddenSyncFieldName(key: string): boolean {
  return FORBIDDEN_SYNC_FIELD_SET.has(normalizeSyncFieldName(key));
}

/**
 * 递归收集值对象中命中禁止字段的键路径（含数组内对象；路径由键名 / 数字下标组成，不含字段值）。
 */
export function findForbiddenSyncFieldPaths(
  value: unknown,
  path: (string | number)[] = [],
  hits: (string | number)[][] = [],
): (string | number)[][] {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      findForbiddenSyncFieldPaths(item, [...path, index], hits);
    });
    return hits;
  }
  if (value === null || typeof value !== "object") {
    return hits;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (isForbiddenSyncFieldName(key)) {
      hits.push([...path, key]);
      continue;
    }
    findForbiddenSyncFieldPaths(record[key], [...path, key], hits);
  }
  return hits;
}

/**
 * 递归扫描值对象中的键名（含数组内对象），返回首个命中禁止字段的路径
 * （以 `.` 连接的键路径 / 数字下标，不含字段值）；未命中返回 `null`。
 */
export function findForbiddenSyncFieldPath(value: unknown): string | null {
  const first = findForbiddenSyncFieldPaths(value)[0];
  return first === undefined ? null : first.join(".");
}
