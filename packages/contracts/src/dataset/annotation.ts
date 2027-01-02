import { z } from "zod";

import { supportLevelSchema } from "../api/enums.ts";
import {
  SHA256_HEX_PATTERN,
  isoTimestampSchema,
  sha256HexSchema,
} from "../structure/primitives.ts";

/**
 * 支持度人工标注 / 裁决**共享读取契约**（与模块 6 共用同一份；REQ-M4-001 F-11 / F-17、计划 v3.1 §3.7）。
 *
 * - 存储、写入接口与版本化归模块 6（`support_annotation_record` / `support_adjudication_record`，
 *   append-only）；模块 4 不建标注表、不写标注接口，只经只读 `AnnotationPort` 消费；
 * - `citationPairFingerprint` 为 64 位小写 hex（**无 `cpf_` 前缀**），`^[0-9a-f]{64}$`；
 *   由模块 4 `resolveSupportJudgments` 单一处复算
 *   `sha256Hex(canonicalJson({ v: "citation-pair-fingerprint-v1", batchId, itemId,
 *   citationPairIndex, citationId, claimText, quotedText }))`，模块 6 写入时原样存档；
 * - 响应 / 记录主键统一用 `id`（不用 `recordId`）；时间 `submittedAt` / `adjudicatedAt`；
 *   字段形状与模块 6 支持度标注契约（`dataset/support-annotation.ts`，FOMA-36 阶段 A）对齐：
 *   含 `contentDigest`（`supportLevel + note/reason` 规范化串 sha256）、`adjudicatedRecordIds` / `disputed`；
 * - 指纹不匹配当前引用对的记录由模块 4 忽略并计 `fingerprintMismatchCount`
 *   （不进 `annotatorCount` / 一致率）。
 */

/** 评测集业务题项号：1–64 位可打印可见 ASCII（不含空白；与模块 6 `itemIdSchema` 同口径）。 */
export const EVALUATION_ITEM_ID_PATTERN = /^[\x21-\x7e]{1,64}$/;
export const evaluationItemIdSchema = z.string().regex(EVALUATION_ITEM_ID_PATTERN, {
  message: "itemId 必须为 1–64 位可打印可见 ASCII 字符（不含空白）",
});
export type EvaluationItemId = z.infer<typeof evaluationItemIdSchema>;

/** 引用对指纹：64 位小写 hex，无前缀（无 `cpf_`）。 */
export const citationPairFingerprintSchema = z.string().regex(SHA256_HEX_PATTERN, {
  message: "citationPairFingerprint 必须为 64 位小写 hex（无前缀）",
});
export type CitationPairFingerprint = z.infer<typeof citationPairFingerprintSchema>;

const supportRecordBaseFields = {
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  batchId: z.string().uuid(), // 弱引用模块 4 evaluation_batch（无跨模块 FK）
  itemId: evaluationItemIdSchema,
  citationPairIndex: z.number().int().min(0),
  citationPairFingerprint: citationPairFingerprintSchema,
  supportLevel: supportLevelSchema,
  contentDigest: sha256HexSchema,
  createdAt: isoTimestampSchema,
} as const;

export const supportAnnotationRecordSchema = z
  .object({
    ...supportRecordBaseFields,
    annotatorId: z.string().uuid(),
    note: z.string().min(1).nullable(),
    submittedAt: isoTimestampSchema,
  })
  .strict();
export type SupportAnnotationRecord = z.infer<typeof supportAnnotationRecordSchema>;

export const supportAdjudicationRecordSchema = z
  .object({
    ...supportRecordBaseFields,
    adjudicatorId: z.string().uuid(),
    reason: z.string().min(1),
    adjudicatedRecordIds: z.array(z.string().uuid()).nullable(),
    disputed: z.boolean().nullable(),
    adjudicatedAt: isoTimestampSchema,
  })
  .strict();
export type SupportAdjudicationRecord = z.infer<typeof supportAdjudicationRecordSchema>;
