import { z } from "zod";

/**
 * 模块 6 列表接口通用分页 / 标识约束（FOMA-36；计划 v3.1）。
 *
 * 分页：`page` 默认 1，`pageSize` 默认 20、上限 100；排序固定 `createdAt desc, id asc`。
 */

export const PAGE_DEFAULT = 1;
export const PAGE_SIZE_DEFAULT = 20;
export const PAGE_SIZE_MAX = 100;

export const pageQuerySchema = z.number().int().min(1).default(PAGE_DEFAULT);
export const pageSizeQuerySchema = z
  .number()
  .int()
  .min(1)
  .max(PAGE_SIZE_MAX)
  .default(PAGE_SIZE_DEFAULT);

export const paginationQueryFields = {
  page: pageQuerySchema,
  pageSize: pageSizeQuerySchema,
} as const;

export const paginationResponseFields = {
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1).max(PAGE_SIZE_MAX),
  total: z.number().int().min(0),
} as const;

/** 版本标识（`datasetVersion` / `configVersion`）最大长度。 */
export const RESOURCE_VERSION_MAX_LENGTH = 128;
export const resourceVersionSchema = z.string().trim().min(1).max(RESOURCE_VERSION_MAX_LENGTH);

/** 展示标签（实验变体 / 批次 `label`）最大长度与约束。 */
export const RESOURCE_LABEL_MAX_LENGTH = 120;
export const resourceLabelSchema = z.string().trim().min(1).max(RESOURCE_LABEL_MAX_LENGTH);

/** 资源名称（配置快照 / 实验 `name`）最大长度与约束。 */
export const RESOURCE_NAME_MAX_LENGTH = 200;
export const resourceNameSchema = z.string().trim().min(1).max(RESOURCE_NAME_MAX_LENGTH);
