import { z } from "zod";

import {
  SHA256_HEX_PATTERN,
  isoTimestampSchema,
  sha256HexSchema,
} from "../structure/primitives.ts";
import { itemIdSchema } from "./item.ts";
import { textImportRequestSchema } from "./templates.ts";

/**
 * 引用对级支持度人工标注 / 裁决契约（FOMA-36 / REQ-M6-001 v3 F-06B、F-07、AC-39；
 * 计划 v3.1 + 架构师复核 v3 第 3、4 项 + 首领勘误口径统一 2）。
 *
 * - 两张 append-only 表 `support_annotation_record` / `support_adjudication_record`（批次作用域、
 *   `batch_id` 弱引用 M4 `evaluation_batch` 无跨模块 FK；`authenticated` 仅 SELECT / INSERT，
 *   无 UPDATE / DELETE；无按人唯一约束）；
 * - **`citationPairFingerprint` 为 64 位小写 hex（无 `cpf_` 前缀）**，preimage 见 M4
 *   `citationPairFingerprint` 纯函数；M6 写入时原样存档、不重算改写；DB 列名 `citation_pair_fingerprint`；
 * - 同写者对同一 `(batch_id, item_id, citation_pair_index, citation_pair_fingerprint)` 重复提交相同内容
 *   （`supportLevel` + `note` / `reason`）幂等返回已有记录，**不同内容追加新行**（保留历史，M4 取每人最新）；
 *   确定性 `content_digest = sha256(supportLevel + note/reason 规范化串)` 由 `@handout/deterministic` 计算，
 *   DB 唯一索引兜底并发；
 * - 硬规则（服务层强制，不进 RLS）：裁决写入时该指纹下须已有 ≥2 名不同 `annotatorId`，且
 *   `adjudicatorId` ≠ 任一标注人，否则 `ANNOTATION_RULE_VIOLATION`(409) 不落库；身份只取 JWT
 *   （`annotatorId` / `adjudicatorId` 自报字段 → `VALIDATION_ERROR`）；
 * - `citationId` / `claimText` / `quotedText` 仅作为请求模板上下文接收，**不落库、不进日志 / trace**；
 *   `note` / `reason` 同样不写日志；
 * - `batchId` 存在 / 归属经 M4 `EVALUATION_BATCH_PORT.checkBatchAccess` 校验：不存在 →
 *   `EVALUATION_BATCH_NOT_FOUND`(404，由 M4 定义并加入共享 `ERROR_CODES`)，跨 workspace → `FORBIDDEN`(403)。
 */

export const SUPPORT_LEVELS = ["fully_supported", "partially_supported", "not_supported"] as const;
export const supportLevelSchema = z.enum(SUPPORT_LEVELS);
export type SupportLevel = z.infer<typeof supportLevelSchema>;

export const SUPPORT_RECORD_TYPES = ["annotation", "adjudication"] as const;
export const supportRecordTypeSchema = z.enum(SUPPORT_RECORD_TYPES);
export type SupportRecordType = z.infer<typeof supportRecordTypeSchema>;

/** 引用对指纹：64 位小写 hex，无前缀（无 `cpf_`）。 */
export const CITATION_PAIR_FINGERPRINT_PATTERN = SHA256_HEX_PATTERN;
export const citationPairFingerprintSchema = z.string().regex(CITATION_PAIR_FINGERPRINT_PATTERN, {
  message: "citationPairFingerprint 必须为 64 位小写 hex（无前缀）",
});

const supportContextFields = {
  batchId: z.string().uuid(),
  itemId: itemIdSchema,
  citationPairIndex: z.number().int().min(0),
  // 上下文列：仅接收、不落库、不进日志 / trace（CSV 空单元格或 JSON 省略均允许）
  citationId: z.string().optional(),
  claimText: z.string().optional(),
  quotedText: z.string().optional(),
  citationPairFingerprint: citationPairFingerprintSchema,
  supportLevel: supportLevelSchema,
} as const;

/** 单条提交（`POST /annotations/support`）：
 * `recordType="annotation"`：`note?`（可选）；
 * `recordType="adjudication"`：`reason`（必填非空）+ 可选 `adjudicatedRecordIds` / `disputed`。
 * 身份字段（`annotatorId` / `adjudicatorId`）由 `.strict()` 拒绝。 */
export const supportAnnotationSubmissionSchema = z
  .object({
    recordType: z.literal("annotation"),
    ...supportContextFields,
    note: z.string().trim().min(1).nullable().optional(),
  })
  .strict();
export type SupportAnnotationSubmission = z.infer<typeof supportAnnotationSubmissionSchema>;

export const supportAdjudicationSubmissionSchema = z
  .object({
    recordType: z.literal("adjudication"),
    ...supportContextFields,
    reason: z.string().trim().min(1),
    adjudicatedRecordIds: z.array(z.string().uuid()).min(1).optional(),
    disputed: z.boolean().optional(),
  })
  .strict();
export type SupportAdjudicationSubmission = z.infer<typeof supportAdjudicationSubmissionSchema>;

export const supportSubmissionSchema = z.discriminatedUnion("recordType", [
  supportAnnotationSubmissionSchema,
  supportAdjudicationSubmissionSchema,
]);
export type SupportSubmission = z.infer<typeof supportSubmissionSchema>;

/** 两表读取契约共用的基础字段（共享：M4 `AnnotationPort` 只读；响应主键 `id` 不用 `recordId`）。 */
const supportRecordBaseFields = {
  id: z.string().uuid(),
  workspaceId: z.string().uuid(),
  batchId: z.string().uuid(),
  itemId: itemIdSchema,
  citationPairIndex: z.number().int().min(0),
  citationPairFingerprint: citationPairFingerprintSchema,
  supportLevel: supportLevelSchema,
  contentDigest: sha256HexSchema,
  createdAt: isoTimestampSchema,
} as const;

/**
 * 支持度标注读取契约（共享：M4 `AnnotationPort` 只读本表；时间 `submittedAt`；
 * 不含草稿 / 批次状态字段）。
 */
export const supportAnnotationRecordSchema = z
  .object({
    ...supportRecordBaseFields,
    annotatorId: z.string().uuid(),
    note: z.string().min(1).nullable(),
    submittedAt: isoTimestampSchema,
  })
  .strict();
export type SupportAnnotationRecord = z.infer<typeof supportAnnotationRecordSchema>;

/** 支持度裁决读取契约（共享；时间 `adjudicatedAt`；`adjudicatedRecordIds` / `disputed` 可空）。 */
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

/**
 * 支持度标注导入统一 CSV 表头（`POST /annotations/support/import`，无身份列；
 * `recordType` 决定行规则：`annotation` 用 `note`、`reason` 留空；`adjudication` 用 `reason`、`note` 留空）。
 * 出现 `annotatorId` / `adjudicatorId` 列 → 拒绝。
 */
export const SUPPORT_ANNOTATION_CSV_COLUMNS = [
  "recordType",
  "batchId",
  "itemId",
  "citationPairIndex",
  "citationId",
  "claimText",
  "quotedText",
  "citationPairFingerprint",
  "supportLevel",
  "note",
  "reason",
] as const;
export type SupportAnnotationCsvColumn = (typeof SUPPORT_ANNOTATION_CSV_COLUMNS)[number];

export const SUPPORT_ANNOTATION_CSV_HEADER = SUPPORT_ANNOTATION_CSV_COLUMNS.join(",");

const emptyCellSchema = z.literal("");

/**
 * 支持度标注导入行（`recordType=annotation`）：按 F-40 / AC-42，`note` 必填非空、`reason` 留空
 * （CSV 空单元格 `""` 或 JSON 省略）；可选上下文列 `citationId` / `claimText` / `quotedText` 仅接收不落库。
 */
export const supportAnnotationImportItemSchema = z
  .object({
    recordType: z.literal("annotation"),
    ...supportContextFields,
    note: z.string().trim().min(1),
    reason: emptyCellSchema.nullable().optional(),
  })
  .strict();
export type SupportAnnotationImportItem = z.infer<typeof supportAnnotationImportItemSchema>;

/**
 * 支持度裁决导入行（`recordType=adjudication`）：按 F-40 / AC-42，`reason` 必填非空、`note` 留空；
 * 可选 `adjudicatedRecordIds` / `disputed`（JSON；CSV 不设这两列）。
 */
export const supportAdjudicationImportItemSchema = z
  .object({
    recordType: z.literal("adjudication"),
    ...supportContextFields,
    reason: z.string().trim().min(1),
    note: emptyCellSchema.nullable().optional(),
    adjudicatedRecordIds: z.array(z.string().uuid()).min(1).optional(),
    disputed: z.boolean().optional(),
  })
  .strict();
export type SupportAdjudicationImportItem = z.infer<typeof supportAdjudicationImportItemSchema>;

/** 导入 JSON 模板：统一字段名的对象数组（含 `recordType` 与上下文列；无身份字段）。 */
export const supportAnnotationsImportJsonSchema = z
  .array(
    z.discriminatedUnion("recordType", [
      supportAnnotationImportItemSchema,
      supportAdjudicationImportItemSchema,
    ]),
  )
  .min(1);

/** 导入请求（CSV / JSON 共用；不调用模型；单次默认上限 2000 行 / 5 MB 由服务端校验）。 */
export const supportAnnotationsImportRequestSchema = textImportRequestSchema;
export type SupportAnnotationsImportRequest = z.infer<typeof supportAnnotationsImportRequestSchema>;

/** 导入结果：新增条数 + 幂等命中条数 + 处理条数（`processedCount = addedCount + idempotentCount`）。 */
export const supportAnnotationsImportResponseSchema = z
  .object({
    addedCount: z.number().int().min(0),
    idempotentCount: z.number().int().min(0),
    processedCount: z.number().int().min(0),
  })
  .strict()
  .superRefine((result, ctx) => {
    if (result.processedCount !== result.addedCount + result.idempotentCount) {
      ctx.addIssue({
        code: "custom",
        path: ["processedCount"],
        message: "processedCount 必须等于 addedCount + idempotentCount",
      });
    }
  });
export type SupportAnnotationsImportResponse = z.infer<
  typeof supportAnnotationsImportResponseSchema
>;
