import { z } from "zod";

import {
  adjudicationRecordSchema,
  annotationRecordSchema,
  type AnnotationRecord,
  type AdjudicationRecord,
} from "../dataset/annotation.ts";
import type { GoldEvidence } from "../dataset/gold-evidence.ts";
import {
  evalItemBaseFields,
  evalItemFields,
  evalItemInputSchema,
  evalItemSchema,
  itemIdSchema,
  refineEvalItem,
} from "../dataset/item.ts";
import { datasetManifestSchema, datasetSchemaVersionSchema } from "../dataset/manifest.ts";
import { textImportRequestSchema } from "../dataset/templates.ts";
import { errorIssueSchema } from "../errors/app.ts";
import { isoTimestampSchema } from "../structure/primitives.ts";
import {
  paginationQueryFields,
  paginationResponseFields,
  resourceVersionSchema,
} from "./common.ts";

/**
 * 评测集版本 / 题项 / 标注裁决 API 契约（FOMA-36 / REQ-M6-001 F-01～F-08；计划 v2.1 §3.4）。
 *
 * 路径（NestJS / BFF `/api` 前缀）：
 * - `POST /dataset-versions`、`GET /dataset-versions`、`GET /dataset-versions/:id`
 * - `POST /dataset-versions/:id/copy`、`POST /dataset-versions/:id/items`、
 *   `PATCH /dataset-versions/:id/items/:itemId`、`DELETE /dataset-versions/:id/items/:itemId`
 * - `POST /dataset-versions/:id/import`、`POST /dataset-versions/:id/gold-evidence/validate`
 * - `POST /dataset-versions/:id/annotations`、`POST /dataset-versions/:id/adjudications`、
 *   `POST /dataset-versions/:id/annotations/import`、`POST /dataset-versions/:id/adjudications/import`
 * - `POST /dataset-versions/:id/publish`
 * 跨 workspace → `FORBIDDEN`(403)；不存在 → `DATASET_VERSION_NOT_FOUND` / `DATASET_ITEM_NOT_FOUND`(404)；
 * 重复版本号 / 已发布只读 → `CONFLICT`(409)；非法入参 / 自报身份 → `VALIDATION_ERROR`(400)；
 * 导入原子拒绝 → `IMPORT_REJECTED`(400 + `detail.issues[]`)；发布失败 → `DATASET_PUBLISH_REJECTED`(409)；
 * 标注裁决硬规则 → `ANNOTATION_RULE_VIOLATION`(409)。
 */

export const DATASET_VERSION_STATUSES = ["draft", "published"] as const;
export const datasetVersionStatusSchema = z.enum(DATASET_VERSION_STATUSES);
export type DatasetVersionStatus = z.infer<typeof datasetVersionStatusSchema>;

export const DATASET_VERSION_SOURCES = ["import", "copy", "manual"] as const;
export const datasetVersionSourceSchema = z.enum(DATASET_VERSION_SOURCES);
export type DatasetVersionSource = z.infer<typeof datasetVersionSourceSchema>;

const DATASET_VERSION_CREATE_SOURCES = ["import", "manual"] as const;
export const datasetVersionCreateSourceSchema = z.enum(DATASET_VERSION_CREATE_SOURCES);

export const datasetVersionCreateRequestSchema = z
  .object({
    datasetVersion: resourceVersionSchema,
    schemaVersion: datasetSchemaVersionSchema.optional(),
    source: datasetVersionCreateSourceSchema.optional(),
  })
  .strict();
export type DatasetVersionCreateRequest = z.infer<typeof datasetVersionCreateRequestSchema>;

export const datasetVersionCopyRequestSchema = z
  .object({
    datasetVersion: resourceVersionSchema,
  })
  .strict();
export type DatasetVersionCopyRequest = z.infer<typeof datasetVersionCopyRequestSchema>;

export const datasetVersionSummaryFields = {
  id: z.string().uuid(),
  datasetVersion: resourceVersionSchema,
  schemaVersion: datasetSchemaVersionSchema,
  status: datasetVersionStatusSchema,
  source: datasetVersionSourceSchema,
  parentVersionId: z.string().uuid().nullable(),
  createdBy: z.string().uuid(),
  createdAt: isoTimestampSchema,
  publishedAt: isoTimestampSchema.nullable(),
} as const;

export const datasetVersionSummarySchema = z.object(datasetVersionSummaryFields).strict();
export type DatasetVersionSummary = z.infer<typeof datasetVersionSummarySchema>;

/**
 * 题项新增请求体（`POST /dataset-versions/:id/items`）：`itemOrder` 可省略（按顺序追加 `max+1`）；
 * 显式提供须为正整数且版本内不重复（由服务端 / DB `unique(dataset_version_id, item_order)` 校验）。
 */
export const datasetItemUpsertRequestSchema = evalItemInputSchema;
export type DatasetItemUpsertRequest = z.infer<typeof datasetItemUpsertRequestSchema>;

/**
 * 题项修改请求体（`PATCH /dataset-versions/:id/items/:itemId`）：**不接受 `itemOrder`**——
 * 题项稳定顺序仅由新增 / 导入 / 复制重排赋值，修改不得改序（出现 `itemOrder` 字段按
 * `VALIDATION_ERROR` 拒绝，`.strict()`）；路径 `:itemId` 必须与请求体 `itemId` 一致（服务端校验）。
 */
export const datasetItemUpdateRequestSchema = z
  .object(evalItemBaseFields)
  .strict()
  .superRefine(refineEvalItem);
export type DatasetItemUpdateRequest = z.infer<typeof datasetItemUpdateRequestSchema>;

/** 题项响应（单条）。 */
export const datasetItemResponseSchema = z.object({ item: evalItemSchema }).strict();
export type DatasetItemResponse = z.infer<typeof datasetItemResponseSchema>;

export const datasetItemDeleteResponseSchema = z
  .object({
    itemId: itemIdSchema,
    deleted: z.literal(true),
  })
  .strict();
export type DatasetItemDeleteResponse = z.infer<typeof datasetItemDeleteResponseSchema>;

/** 详情中的题项：题项字段 + 标注与裁决记录（按最新排序由服务端保证）。 */
export const datasetItemDetailSchema = z
  .object({
    ...evalItemFields,
    annotations: z.array(annotationRecordSchema),
    adjudications: z.array(adjudicationRecordSchema),
  })
  .strict()
  .superRefine((item, ctx) => {
    refineEvalItem(item as Parameters<typeof refineEvalItem>[0], ctx);
  });
export type DatasetItemDetail = z.infer<typeof datasetItemDetailSchema>;

export const datasetVersionDetailSchema = z
  .object({
    ...datasetVersionSummaryFields,
    manifest: datasetManifestSchema.nullable(),
    items: z.array(datasetItemDetailSchema),
  })
  .strict()
  .superRefine((version, ctx) => {
    if (version.status === "published") {
      if (version.manifest === null) {
        ctx.addIssue({
          code: "custom",
          path: ["manifest"],
          message: "published 版本必须带 manifest",
        });
      }
      if (version.publishedAt === null) {
        ctx.addIssue({
          code: "custom",
          path: ["publishedAt"],
          message: "published 版本 publishedAt 必填",
        });
      } else if (
        version.manifest !== null &&
        version.manifest.publishedAt !== version.publishedAt
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["manifest", "publishedAt"],
          message: "manifest.publishedAt 必须等于 version.publishedAt",
        });
      }
    }
    if (version.status === "draft" && (version.manifest !== null || version.publishedAt !== null)) {
      ctx.addIssue({
        code: "custom",
        path: ["manifest"],
        message: "draft 版本 manifest 与 publishedAt 必须为 null",
      });
    }
  });
export type DatasetVersionDetail = z.infer<typeof datasetVersionDetailSchema>;

export const datasetVersionListQuerySchema = z
  .object({
    ...paginationQueryFields,
    status: datasetVersionStatusSchema.optional(),
  })
  .strict();
export type DatasetVersionListQuery = z.infer<typeof datasetVersionListQuerySchema>;

export const datasetVersionListResponseSchema = z
  .object({
    items: z.array(datasetVersionSummarySchema),
    ...paginationResponseFields,
  })
  .strict();
export type DatasetVersionListResponse = z.infer<typeof datasetVersionListResponseSchema>;

/** CSV / JSON 导入请求（评测集、标注、裁决导入共用；模型调用 0 次）。 */
export const datasetImportRequestSchema = textImportRequestSchema;
export type DatasetImportRequest = z.infer<typeof datasetImportRequestSchema>;

/** 导入结果：新增条数 + 导入后汇总条数。 */
export const datasetImportResponseSchema = z
  .object({
    addedCount: z.number().int().min(0),
    totalCount: z.number().int().min(0),
  })
  .strict()
  .superRefine((result, ctx) => {
    if (result.totalCount < result.addedCount) {
      ctx.addIssue({
        code: "custom",
        path: ["totalCount"],
        message: "totalCount 必须 >= addedCount",
      });
    }
  });
export type DatasetImportResponse = z.infer<typeof datasetImportResponseSchema>;

/** 金标证据原文位置预检请求（校验版本内全部草稿题项，不落库）。 */
export const goldEvidenceValidateRequestSchema = z.object({}).strict();
export type GoldEvidenceValidateRequest = z.infer<typeof goldEvidenceValidateRequestSchema>;

export const goldEvidenceValidateResponseSchema = z
  .object({
    valid: z.boolean(),
    issues: z.array(errorIssueSchema),
  })
  .strict()
  .superRefine((result, ctx) => {
    if (result.valid !== (result.issues.length === 0)) {
      ctx.addIssue({
        code: "custom",
        path: ["valid"],
        message: "valid 当且仅当 issues 为空",
      });
    }
  });
export type GoldEvidenceValidateResponse = z.infer<typeof goldEvidenceValidateResponseSchema>;

export const datasetPublishRequestSchema = z.object({}).strict();
export type DatasetPublishRequest = z.infer<typeof datasetPublishRequestSchema>;

export const datasetPublishResponseSchema = z
  .object({
    version: datasetVersionSummarySchema,
    manifest: datasetManifestSchema,
  })
  .strict()
  .superRefine((result, ctx) => {
    if (result.version.status !== "published") {
      ctx.addIssue({
        code: "custom",
        path: ["version", "status"],
        message: "发布响应 version.status 必须为 published",
      });
    }
    if (result.version.publishedAt === null) {
      ctx.addIssue({
        code: "custom",
        path: ["version", "publishedAt"],
        message: "发布响应 version.publishedAt 必填",
      });
    } else if (result.manifest.publishedAt !== result.version.publishedAt) {
      ctx.addIssue({
        code: "custom",
        path: ["manifest", "publishedAt"],
        message: "manifest.publishedAt 必须等于 version.publishedAt",
      });
    }
    if (result.manifest.datasetVersion !== result.version.datasetVersion) {
      ctx.addIssue({
        code: "custom",
        path: ["manifest", "datasetVersion"],
        message: "manifest.datasetVersion 必须等于 version.datasetVersion",
      });
    }
  });
export type DatasetPublishResponse = z.infer<typeof datasetPublishResponseSchema>;

export type { AnnotationRecord, AdjudicationRecord, GoldEvidence };
