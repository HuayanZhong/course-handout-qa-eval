import { z } from "zod";

import { appErrorSchema } from "../errors/app.ts";
import {
  PAGE_INDEX_KIND_BY_FORMAT,
  documentFormatSchema,
  isoTimestampSchema,
  pageIndexKindSchema,
  schemaVersionSchema,
  sha256HexSchema,
} from "./primitives.ts";

export const versionStatusSchema = z.enum([
  "pending",
  "parsing",
  "succeeded",
  "failed",
  "cancelled",
]);
export type VersionStatus = z.infer<typeof versionStatusSchema>;

export const parseAttemptStatusSchema = z.enum(["running", "succeeded", "failed", "cancelled"]);
export type ParseAttemptStatus = z.infer<typeof parseAttemptStatusSchema>;

export const partialExtractionSchema = z
  .object({
    pagesWithoutText: z.array(z.number().int().min(1)),
  })
  .strict();
export type PartialExtraction = z.infer<typeof partialExtractionSchema>;

/** 最近一次解析尝试（状态与尝试分离；取消不是错误）。 */
export const parseAttemptSchema = z
  .object({
    parseJobId: z.string().min(1),
    startedAt: isoTimestampSchema,
    /** 运行中为 null；启动对账恢复的中断尝试保留 null（不伪造耗时）。 */
    durationMs: z.number().int().min(0).nullable(),
    status: parseAttemptStatusSchema,
    error: appErrorSchema.nullable(),
    partial: partialExtractionSchema.nullable(),
  })
  .superRefine((attempt, ctx) => {
    if (attempt.status === "succeeded" && attempt.error !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["error"],
        message: "succeeded attempt must have null error",
      });
    }
    if (attempt.status === "failed" && attempt.error === null) {
      ctx.addIssue({
        code: "custom",
        path: ["error"],
        message: "failed attempt must have a non-null error",
      });
    }
    if (attempt.status === "cancelled" && attempt.error !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["error"],
        message: "cancelled attempt must have null error",
      });
    }
    if (attempt.status === "running" && attempt.error !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["error"],
        message: "running attempt must have null error",
      });
    }
    if (attempt.status === "running" && attempt.durationMs !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["durationMs"],
        message: "running attempt durationMs must be null",
      });
    }
  });
export type ParseAttempt = z.infer<typeof parseAttemptSchema>;

/**
 * 解析元数据（`meta.json` 为唯一事实来源 / 提交点）。
 *
 * 状态相关不变量（v2.1 已采纳补充 1）：
 * - `pending`：`lastParseAttempt === null`，成功字段全部为 null；
 * - `parsing`：`lastParseAttempt.status === 'running'`，未提交结构版本 / 内容哈希；
 * - `succeeded`：`totalPages` / `pageIndexKind` / `parserName` / `parserVersion` / `structureVersion` /
 *   `contentHash` 非空，`lastParseAttempt.status === 'succeeded'` 且 `error === null`；
 * - `failed`：`lastParseAttempt.status === 'failed'` 且 `error` 非空，不提交结构版本 / 内容哈希；
 * - `cancelled`：`lastParseAttempt.status === 'cancelled'` 且 `error === null`，不提交结构版本 / 内容哈希。
 */
export const parseMetadataSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    handoutVersionId: z.string().min(1),
    courseId: z.string().min(1),
    handoutId: z.string().min(1),
    title: z.string().min(1),
    sourceSha256: sha256HexSchema,
    format: documentFormatSchema,
    versionStatus: versionStatusSchema,
    totalPages: z.number().int().min(1).nullable(),
    pageIndexKind: pageIndexKindSchema.nullable(),
    parserName: z.string().min(1).nullable(),
    parserVersion: z.string().min(1).nullable(),
    structureRuleVersion: z.string().min(1),
    textNormalizationVersion: z.string().min(1),
    headerFooterRuleVersion: z.string().min(1),
    paginationRuleVersion: z.string().min(1),
    structureVersion: z.number().int().min(1).nullable(),
    contentHash: sha256HexSchema.nullable(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
    lastParseAttempt: parseAttemptSchema.nullable(),
  })
  .superRefine((metadata, ctx) => {
    if (metadata.pageIndexKind !== null) {
      const expectedKind = PAGE_INDEX_KIND_BY_FORMAT[metadata.format];
      if (metadata.pageIndexKind !== expectedKind) {
        ctx.addIssue({
          code: "custom",
          path: ["pageIndexKind"],
          message: `pageIndexKind must be ${expectedKind} for format ${metadata.format}`,
        });
      }
    }

    const attempt = metadata.lastParseAttempt;
    switch (metadata.versionStatus) {
      case "pending": {
        if (attempt !== null) {
          ctx.addIssue({
            code: "custom",
            path: ["lastParseAttempt"],
            message: "pending version must have lastParseAttempt null",
          });
        }
        if (
          metadata.totalPages !== null ||
          metadata.pageIndexKind !== null ||
          metadata.parserName !== null ||
          metadata.parserVersion !== null ||
          metadata.structureVersion !== null ||
          metadata.contentHash !== null
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["versionStatus"],
            message: "pending version must not carry parse result fields",
          });
        }
        return;
      }
      case "parsing": {
        if (attempt === null || attempt.status !== "running") {
          ctx.addIssue({
            code: "custom",
            path: ["lastParseAttempt"],
            message: "parsing version requires a running lastParseAttempt",
          });
        }
        if (metadata.structureVersion !== null || metadata.contentHash !== null) {
          ctx.addIssue({
            code: "custom",
            path: ["versionStatus"],
            message: "parsing version must not have committed structureVersion/contentHash",
          });
        }
        return;
      }
      case "succeeded": {
        if (attempt === null || attempt.status !== "succeeded") {
          ctx.addIssue({
            code: "custom",
            path: ["lastParseAttempt"],
            message: "succeeded version requires a succeeded lastParseAttempt",
          });
        }
        if (
          metadata.totalPages === null ||
          metadata.pageIndexKind === null ||
          metadata.parserName === null ||
          metadata.parserVersion === null ||
          metadata.structureVersion === null ||
          metadata.contentHash === null
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["versionStatus"],
            message: "succeeded version requires complete parse result fields",
          });
        }
        return;
      }
      case "failed": {
        if (attempt === null || attempt.status !== "failed" || attempt.error === null) {
          ctx.addIssue({
            code: "custom",
            path: ["lastParseAttempt"],
            message: "failed version requires a failed lastParseAttempt with a non-null error",
          });
        }
        if (metadata.structureVersion !== null || metadata.contentHash !== null) {
          ctx.addIssue({
            code: "custom",
            path: ["versionStatus"],
            message: "failed version must not have committed structureVersion/contentHash",
          });
        }
        return;
      }
      case "cancelled": {
        if (attempt === null || attempt.status !== "cancelled") {
          ctx.addIssue({
            code: "custom",
            path: ["lastParseAttempt"],
            message: "cancelled version requires a cancelled lastParseAttempt",
          });
        }
        if (metadata.structureVersion !== null || metadata.contentHash !== null) {
          ctx.addIssue({
            code: "custom",
            path: ["versionStatus"],
            message: "cancelled version must not have committed structureVersion/contentHash",
          });
        }
        return;
      }
      default: {
        return;
      }
    }
  });
export type ParseMetadata = z.infer<typeof parseMetadataSchema>;

/** 讲义版本摘要（由 `handouts/<handoutVersionId>/meta.json` 派生，v2.1 方案 A）。 */
export const handoutVersionSummarySchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    handoutVersionId: z.string().min(1),
    courseId: z.string().min(1),
    handoutId: z.string().min(1),
    title: z.string().min(1),
    format: documentFormatSchema,
    versionStatus: versionStatusSchema,
    structureVersion: z.number().int().min(1).nullable(),
    totalPages: z.number().int().min(1).nullable(),
    pageIndexKind: pageIndexKindSchema.nullable(),
    /** FOMA-33 唯一增量：本地原件是否存在（缺失时前端 R4 降级展示，不显示为已核对）。 */
    localSourceAvailable: z.boolean(),
    createdAt: isoTimestampSchema,
    updatedAt: isoTimestampSchema,
  })
  .superRefine((summary, ctx) => {
    if (summary.versionStatus === "succeeded") {
      if (summary.structureVersion === null) {
        ctx.addIssue({
          code: "custom",
          path: ["structureVersion"],
          message: "succeeded version summary requires non-null structureVersion",
        });
      }
    } else if (summary.structureVersion !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["structureVersion"],
        message: "non-succeeded version summary must have null structureVersion",
      });
    }
  });
export type HandoutVersionSummary = z.infer<typeof handoutVersionSummarySchema>;
