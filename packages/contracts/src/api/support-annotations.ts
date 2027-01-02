import { z } from "zod";

import { citationPairFingerprintSchema } from "../dataset/annotation.ts";
import { itemIdSchema } from "../dataset/item.ts";
import {
  supportAnnotationsImportRequestSchema,
  supportAnnotationsImportResponseSchema,
  supportAdjudicationSubmissionSchema,
  supportAnnotationSubmissionSchema,
  supportSubmissionSchema,
} from "../dataset/support-annotation.ts";
import { isoTimestampSchema } from "../structure/primitives.ts";
import { supportLevelSchema } from "./enums.ts";

/**
 * 支持度标注 / 裁决 API 契约（FOMA-36 / REQ-M6-001 F-38、F-40 / AC-39～AC-43；
 * 计划 v3.1 + 首领勘误口径统一 2）。
 *
 * 路径（NestJS，BFF 前缀 `/api`）：
 * - `POST /annotations/support`：单条提交，body `supportSubmissionSchema`（`recordType: "annotation" | "adjudication"`）；
 *   响应为对外投影 `supportAnnotationSubmitResponseSchema`（含 `recordType` 判别、主键 `id`、时间
 *   `submittedAt` / `adjudicatedAt`；**不暴露**共享读取模型的 `workspaceId` / `contentDigest` / `createdAt`）；
 * - `POST /annotations/support/import`：CSV（统一表头含 `recordType` 列）或 JSON（对象数组），
 *   body `supportAnnotationsImportRequestSchema`；响应 `supportAnnotationsImportResponseSchema`。
 *
 * 共享读取契约（M4 `AnnotationPort` 只读，含审计字段）见 `dataset/annotation.ts` 的
 * `supportAnnotationRecordSchema` / `supportAdjudicationRecordSchema`。
 *
 * 错误：未认证 `UNAUTHENTICATED`(401)；跨 workspace / 批次归属不符 `FORBIDDEN`(403)；
 * 批次不存在 `EVALUATION_BATCH_NOT_FOUND`(404，M4 定义，经 `EVALUATION_BATCH_PORT.checkBatchAccess`)；
 * 入参 / 自报身份 / 未知字段 `VALIDATION_ERROR`(400)；导入格式 / 行 schema 错误整次拒绝
 * `IMPORT_REJECTED`(400 + `detail.issues[]`，只含 row / itemId / ordinal / path / reasonCode)；
 * 行校验通过但违反硬规则（裁决人 = 标注人、裁决前不足 2 名不同标注人）→ `ANNOTATION_RULE_VIOLATION`(409)；
 * 不调用模型、不写 `biz_trace`、无 UPDATE / DELETE 接口。
 */

/** 单条提交请求（`recordType` 判别 annotation / adjudication）。 */
export const supportAnnotationSubmitRequestSchema = supportSubmissionSchema;
export type SupportAnnotationSubmitRequest = z.infer<typeof supportAnnotationSubmitRequestSchema>;

const supportSubmitResponseFields = {
  id: z.string().uuid(),
  batchId: z.string().uuid(),
  itemId: itemIdSchema,
  citationPairIndex: z.number().int().min(0),
  citationPairFingerprint: citationPairFingerprintSchema,
  supportLevel: supportLevelSchema,
} as const;

/** 单条提交响应投影：`recordType=annotation`（`submittedAt`；不含 `workspaceId` / `contentDigest` / `createdAt`）。 */
export const supportAnnotationSubmitRecordSchema = z
  .object({
    recordType: z.literal("annotation"),
    ...supportSubmitResponseFields,
    annotatorId: z.string().uuid(),
    note: z.string().min(1).nullable(),
    submittedAt: isoTimestampSchema,
  })
  .strict();
export type SupportAnnotationSubmitRecord = z.infer<typeof supportAnnotationSubmitRecordSchema>;

/** 单条提交响应投影：`recordType=adjudication`（`adjudicatedAt`；可选字段可空）。 */
export const supportAdjudicationSubmitRecordSchema = z
  .object({
    recordType: z.literal("adjudication"),
    ...supportSubmitResponseFields,
    adjudicatorId: z.string().uuid(),
    reason: z.string().min(1),
    adjudicatedRecordIds: z.array(z.string().uuid()).nullable(),
    disputed: z.boolean().nullable(),
    adjudicatedAt: isoTimestampSchema,
  })
  .strict();
export type SupportAdjudicationSubmitRecord = z.infer<typeof supportAdjudicationSubmitRecordSchema>;

/** 单条提交响应（按 `recordType` 判别的对外投影）。 */
export const supportAnnotationSubmitResponseSchema = z.discriminatedUnion("recordType", [
  supportAnnotationSubmitRecordSchema,
  supportAdjudicationSubmitRecordSchema,
]);
export type SupportAnnotationSubmitResponse = z.infer<typeof supportAnnotationSubmitResponseSchema>;

/** 导入请求（`POST /annotations/support/import`；CSV 统一表头 / JSON 对象数组）。 */
export const supportAnnotationImportRequestSchema = supportAnnotationsImportRequestSchema;
export type SupportAnnotationImportRequest = z.infer<typeof supportAnnotationImportRequestSchema>;

/** 导入响应（新增 / 幂等 / 处理计数）。 */
export const supportAnnotationImportResponseSchema = supportAnnotationsImportResponseSchema;
export type SupportAnnotationImportResponse = z.infer<typeof supportAnnotationImportResponseSchema>;

export {
  supportAdjudicationSubmissionSchema,
  supportAnnotationSubmissionSchema,
  supportSubmissionSchema,
};
