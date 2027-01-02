import { z } from "zod";

import {
  supportAnnotationsImportRequestSchema,
  supportAnnotationsImportResponseSchema,
  supportAdjudicationRecordSchema,
  supportAdjudicationSubmissionSchema,
  supportAnnotationRecordSchema,
  supportAnnotationSubmissionSchema,
  supportSubmissionSchema,
} from "../dataset/support-annotation.ts";

/**
 * 支持度标注 / 裁决 API 契约（FOMA-36 / REQ-M6-001 v3 F-06B、F-07、AC-39；首领勘误口径统一 2）。
 *
 * 路径（NestJS，BFF 前缀 `/api`）：
 * - `POST /annotations/support`：单条提交，body `supportSubmissionSchema`（`recordType: "annotation" | "adjudication"`）；
 *   响应为落库 / 幂等返回的记录（`supportAnnotationRecordSchema` / `supportAdjudicationRecordSchema`，
 *   主键字段 `id`，时间 `submittedAt` / `adjudicatedAt`）；
 * - `POST /annotations/support/import`：CSV（统一表头含 `recordType` 列）或 JSON（对象数组），
 *   body `supportAnnotationsImportRequestSchema`；响应 `supportAnnotationsImportResponseSchema`。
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

/** 单条提交响应（annotation 或 adjudication 记录，主键 `id`）。 */
export const supportAnnotationSubmitResponseSchema = z.union([
  supportAnnotationRecordSchema,
  supportAdjudicationRecordSchema,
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
