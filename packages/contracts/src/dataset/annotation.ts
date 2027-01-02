import { z } from "zod";

import { questionTypeSchema, supportLevelSchema } from "../api/enums.ts";
import {
  SHA256_HEX_PATTERN,
  isoTimestampSchema,
  sha256HexSchema,
} from "../structure/primitives.ts";
import {
  addDuplicateGoldEvidenceIssues,
  goldEvidenceSchema,
  type GoldEvidence,
} from "./gold-evidence.ts";
import { itemIdSchema } from "./item.ts";

/**
 * 标注与裁决记录共享契约（FOMA-36 / REQ-M6-001 F-06、F-07、F-38、F-41 / AC-43；计划 v3.1）。
 *
 * **本文件为 M6 / M4 共享单文件（`@handout/contracts/src/dataset/annotation.ts`）**：
 * - 评测题项级单表 `annotation_adjudication_record`（`recordType: annotation | adjudication`）schema；
 * - 批次作用域支持度标注 / 裁决**共享读取契约** `supportAnnotationRecordSchema` /
 *   `supportAdjudicationRecordSchema`（M4 `AnnotationPort` 只读消费，主键 `id`、时间
 *   `submittedAt` / `adjudicatedAt`，含审计字段 `workspaceId` / `contentDigest` / `createdAt`）；
 * - 支持度标注写入 / 导入契约在 `./support-annotation.ts`，只引用本文件的指纹与读取 schema。
 *
 * 评测题项级单表 `annotation_adjudication_record`，以 `recordType: annotation | adjudication` 区分：
 *
 * 单一对象 `annotation_adjudication_record`，以 `recordType: annotation | adjudication` 区分：
 * - `annotation`（独立标注）：`labels`（`referenceAnswer` / `goldEvidence[]` / `questionType`）+ 可选 `note`；
 *   同一用户对同一题项重复提交更新本人行，不增加独立标注人数；
 * - `adjudication`（裁决，append-only）：`finalLabels` + `disputedFields[]` +
 *   `disputeNote` + `adjudicatedAt`；`adjudicatorId` 不得等于该题项任一标注人（硬规则在服务层校验）。
 *
 * 身份（`annotatorId` / `adjudicatorId`）只取自已校验 Supabase JWT：提交入参与导入 JSON
 * **不含**身份字段（`.strict()` 拒绝自报 `annotatorId` / `adjudicatorId` → `VALIDATION_ERROR`）。
 * 硬规则（≥2 名不同标注人、裁决人 ≠ 任一标注人）不在 RLS / 本 schema 内，由服务层统一强制。
 */

export const ANNOTATION_RECORD_TYPES = ["annotation", "adjudication"] as const;
export const annotationRecordTypeSchema = z.enum(ANNOTATION_RECORD_TYPES);
export type AnnotationRecordType = z.infer<typeof annotationRecordTypeSchema>;

export const DISPUTED_FIELDS = ["referenceAnswer", "goldEvidence", "questionType"] as const;
export const disputedFieldSchema = z.enum(DISPUTED_FIELDS);
export type DisputedField = z.infer<typeof disputedFieldSchema>;

export const annotationLabelsSchema = z
  .object({
    referenceAnswer: z.string().trim().min(1),
    goldEvidence: z.array(goldEvidenceSchema),
    questionType: questionTypeSchema,
  })
  .strict()
  .superRefine((labels, ctx) => {
    addDuplicateGoldEvidenceIssues(labels.goldEvidence, ctx, ["goldEvidence"]);
    if (labels.questionType !== "not_covered_by_handout" && labels.goldEvidence.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["goldEvidence"],
        message: `questionType=${labels.questionType} 时至少 1 条金标证据`,
      });
    }
  });
export type AnnotationLabels = z.infer<typeof annotationLabelsSchema>;

export const disputedFieldsSchema = z.array(disputedFieldSchema).superRefine((fields, ctx) => {
  const seen = new Set<string>();
  fields.forEach((field, index) => {
    if (seen.has(field)) {
      ctx.addIssue({
        code: "custom",
        path: [index],
        message: "disputedFields 不得重复",
      });
    }
    seen.add(field);
  });
});
export type DisputedFields = z.infer<typeof disputedFieldsSchema>;

/** 标注提交入参（`POST /dataset-versions/:id/annotations` 与标注导入 JSON 元素）。 */
export const annotationSubmissionSchema = z
  .object({
    itemId: itemIdSchema,
    labels: annotationLabelsSchema,
    note: z.string().trim().min(1).nullable().optional(),
  })
  .strict();
export type AnnotationSubmission = z.infer<typeof annotationSubmissionSchema>;

/** 裁决提交入参（`POST /dataset-versions/:id/adjudications` 与裁决导入 JSON 元素）。 */
export const adjudicationSubmissionSchema = z
  .object({
    itemId: itemIdSchema,
    finalLabels: annotationLabelsSchema,
    disputedFields: disputedFieldsSchema,
    disputeNote: z.string().trim().min(1),
  })
  .strict();
export type AdjudicationSubmission = z.infer<typeof adjudicationSubmissionSchema>;

/** 标注记录响应（`recordType=annotation`，含服务端从 JWT 写入的 `annotatorId`）。 */
export const annotationRecordSchema = z
  .object({
    recordId: z.string().uuid(),
    recordType: z.literal("annotation"),
    itemId: itemIdSchema,
    annotatorId: z.string().uuid(),
    labels: annotationLabelsSchema,
    note: z.string().min(1).nullable(),
    submittedAt: isoTimestampSchema,
  })
  .strict();
export type AnnotationRecord = z.infer<typeof annotationRecordSchema>;

/** 裁决记录响应（`recordType=adjudication`，append-only，最新一条为最终标签）。 */
export const adjudicationRecordSchema = z
  .object({
    recordId: z.string().uuid(),
    recordType: z.literal("adjudication"),
    itemId: itemIdSchema,
    adjudicatorId: z.string().uuid(),
    finalLabels: annotationLabelsSchema,
    disputedFields: disputedFieldsSchema,
    disputeNote: z.string().min(1),
    adjudicatedAt: isoTimestampSchema,
  })
  .strict();
export type AdjudicationRecord = z.infer<typeof adjudicationRecordSchema>;

export const annotationAdjudicationRecordSchema = z.discriminatedUnion("recordType", [
  annotationRecordSchema,
  adjudicationRecordSchema,
]);
export type AnnotationAdjudicationRecord = z.infer<typeof annotationAdjudicationRecordSchema>;

/**
 * 单表 `annotation_adjudication_record` 的 DB 行契约（计划 v2.1 A7 显式列 + 按 `recordType` 互斥 CHECK）。
 * - `annotation`：`annotatorId` / `labels` 非空，`note` 可空；`adjudicatorId` / `finalLabels` /
 *   `disputedFields` / `disputeNote` / `adjudicatedAt` 必须为空；
 * - `adjudication`：`adjudicatorId` / `finalLabels` / `disputedFields` / `disputeNote` /
 *   `adjudicatedAt` 非空；`annotatorId` / `labels` / `note` 必须为空。
 */

type AnnotationAdjudicationRowField =
  | "annotatorId"
  | "adjudicatorId"
  | "labels"
  | "note"
  | "finalLabels"
  | "disputedFields"
  | "disputeNote"
  | "adjudicatedAt";

interface AnnotationAdjudicationRowRule {
  field: AnnotationAdjudicationRowField;
  mustBeNull: boolean;
}

const annotationRowRules: readonly AnnotationAdjudicationRowRule[] = [
  { field: "annotatorId", mustBeNull: false },
  { field: "labels", mustBeNull: false },
  { field: "adjudicatorId", mustBeNull: true },
  { field: "finalLabels", mustBeNull: true },
  { field: "disputedFields", mustBeNull: true },
  { field: "disputeNote", mustBeNull: true },
  { field: "adjudicatedAt", mustBeNull: true },
];

const adjudicationRowRules: readonly AnnotationAdjudicationRowRule[] = [
  { field: "annotatorId", mustBeNull: true },
  { field: "labels", mustBeNull: true },
  { field: "note", mustBeNull: true },
  { field: "adjudicatorId", mustBeNull: false },
  { field: "finalLabels", mustBeNull: false },
  { field: "disputedFields", mustBeNull: false },
  { field: "disputeNote", mustBeNull: false },
  { field: "adjudicatedAt", mustBeNull: false },
];

const annotationAdjudicationRowRules = {
  annotation: annotationRowRules,
  adjudication: adjudicationRowRules,
} as const;

export const annotationAdjudicationRecordRowSchema = z
  .object({
    id: z.string().uuid(),
    workspaceId: z.string().uuid(),
    datasetVersionId: z.string().uuid(),
    evalItemId: z.string().uuid(),
    recordType: annotationRecordTypeSchema,
    annotatorId: z.string().uuid().nullable(),
    adjudicatorId: z.string().uuid().nullable(),
    labels: annotationLabelsSchema.nullable(),
    note: z.string().min(1).nullable(),
    finalLabels: annotationLabelsSchema.nullable(),
    disputedFields: disputedFieldsSchema.nullable(),
    disputeNote: z.string().min(1).nullable(),
    adjudicatedAt: isoTimestampSchema.nullable(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((row, ctx) => {
    for (const rule of annotationAdjudicationRowRules[row.recordType]) {
      const isNull = row[rule.field] === null;
      if (rule.mustBeNull ? !isNull : isNull) {
        ctx.addIssue({
          code: "custom",
          path: [rule.field],
          message: `recordType=${row.recordType} 时 ${rule.field} ${rule.mustBeNull ? "必须为空" : "必填"}`,
        });
      }
    }
  });
export type AnnotationAdjudicationRecordRow = z.infer<typeof annotationAdjudicationRecordRowSchema>;

/** 标注导入 JSON 模板：`[{ itemId, labels: { referenceAnswer, goldEvidence, questionType }, note? }]`。 */
export const annotationImportJsonSchema = z.array(annotationSubmissionSchema).min(1);
/** 裁决导入 JSON 模板：`[{ itemId, finalLabels: {...}, disputedFields, disputeNote }]`。 */
export const adjudicationImportJsonSchema = z.array(adjudicationSubmissionSchema).min(1);

// ---------------------------------------------------------------------------
// 引用对级支持度标注 / 裁决：共享读取契约（F-38、F-41 / AC-39、AC-43；M4 `AnnotationPort` 只读）
// ---------------------------------------------------------------------------

/** 引用对指纹：64 位小写 hex，无前缀（无 `cpf_`；preimage 由 M4 `citationPairFingerprint` 纯函数定义）。 */
export const CITATION_PAIR_FINGERPRINT_PATTERN = SHA256_HEX_PATTERN;
export const citationPairFingerprintSchema = z.string().regex(CITATION_PAIR_FINGERPRINT_PATTERN, {
  message: "citationPairFingerprint 必须为 64 位小写 hex（无前缀）",
});
export type CitationPairFingerprint = z.infer<typeof citationPairFingerprintSchema>;

/** 两表读取契约共用基础字段（DB 列 `citation_pair_fingerprint`；响应 / 共享读取主键 `id`）。 */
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
 * 支持度标注共享读取契约（`support_annotation_record`；append-only）：
 * 主键 `id`（不用 `recordId`）、时间 `submittedAt`、`note` 可空。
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

/**
 * 支持度裁决共享读取契约（`support_adjudication_record`；append-only）：
 * 时间 `adjudicatedAt`；`adjudicatedRecordIds` / `disputed` 可空。
 */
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

export type { GoldEvidence };
