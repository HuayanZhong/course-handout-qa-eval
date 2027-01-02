import { z } from "zod";

import { isoTimestampSchema } from "../structure/primitives.ts";
import {
  paginationQueryFields,
  paginationResponseFields,
  resourceLabelSchema,
  resourceNameSchema,
} from "./common.ts";

/**
 * 实验 API 契约（FOMA-36 / REQ-M6-001 v3 F-18、F-19；计划 v3.1；架构师复核 v3 第 6 项）。
 *
 * 路径（NestJS / BFF `/api` 前缀）：`POST /experiments`、`GET /experiments`、`GET /experiments/:id`；
 * 批次入口 `POST /experiments/:id/batches`（转发 M4 `EVALUATION_BATCH_PORT.createBatch`，带 `experimentId`；
 * 校验 `configSnapshotId ∈ {基线} ∪ 变体` 且 `datasetVersionId` 一致）与 `GET /experiments/:id/batches`
 * （转发 M4 `listBatches`）待 M4 `EVALUATION_BATCH_PORT` / 批次契约就绪后接入；本文件不引用 M4 批次 schema。
 *
 * 单变量约束：每个变体与基线的差异至少一处且全部落在声明变量的允许字段集合内
 * （`split`：`split` 分组全部字段；`retrieval.rerankEnabled`：`rerankEnabled` / `rerankModelVersion` /
 * `rerankTopN`；`qa.promptVersion`：`qa.promptVersion`），由 `@handout/deterministic`
 * `validateExperimentVariants` 校验；越界 → `EXPERIMENT_VARIABLE_VIOLATION`(400) 并附字段路径。
 * 实验绑定 `datasetVersionId` 必须为已发布评测集版本；引用不存在 → 领域 404；跨 workspace → `FORBIDDEN`(403)。
 */

export const EXPERIMENT_TYPES = ["comparative", "ablation"] as const;
export const experimentTypeSchema = z.enum(EXPERIMENT_TYPES);
export type ExperimentType = z.infer<typeof experimentTypeSchema>;

export const EXPERIMENT_VARIABLES = [
  "split",
  "retrieval.rerankEnabled",
  "qa.promptVersion",
] as const;
export const experimentVariableSchema = z.enum(EXPERIMENT_VARIABLES);
export type ExperimentVariable = z.infer<typeof experimentVariableSchema>;

export const experimentVariantInputSchema = z
  .object({
    snapshotId: z.string().uuid(),
    label: resourceLabelSchema.optional(),
  })
  .strict();
export type ExperimentVariantInput = z.infer<typeof experimentVariantInputSchema>;

export const experimentCreateRequestSchema = z
  .object({
    name: resourceNameSchema,
    description: z.string().trim().min(1).nullable().optional(),
    type: experimentTypeSchema,
    datasetVersionId: z.string().uuid(),
    baselineSnapshotId: z.string().uuid(),
    variable: experimentVariableSchema,
    variants: z.array(experimentVariantInputSchema).min(1),
  })
  .strict()
  .superRefine((request, ctx) => {
    const seen = new Set<string>();
    request.variants.forEach((variant, index) => {
      if (seen.has(variant.snapshotId)) {
        ctx.addIssue({
          code: "custom",
          path: ["variants", index, "snapshotId"],
          message: `variants 内 snapshotId 不得重复: ${variant.snapshotId}`,
        });
      }
      seen.add(variant.snapshotId);
    });
  });
export type ExperimentCreateRequest = z.infer<typeof experimentCreateRequestSchema>;

export const experimentSummaryFields = {
  id: z.string().uuid(),
  name: z.string().min(1),
  description: z.string().min(1).nullable(),
  type: experimentTypeSchema,
  datasetVersionId: z.string().uuid(),
  baselineSnapshotId: z.string().uuid(),
  variable: experimentVariableSchema,
  createdBy: z.string().uuid(),
  createdAt: isoTimestampSchema,
} as const;

export const experimentSchema = z.object(experimentSummaryFields).strict();
export type Experiment = z.infer<typeof experimentSchema>;

export const experimentVariantSchema = z
  .object({
    id: z.string().uuid(),
    snapshotId: z.string().uuid(),
    label: z.string().min(1).nullable(),
    ordinal: z.number().int().min(1),
  })
  .strict();
export type ExperimentVariant = z.infer<typeof experimentVariantSchema>;

/**
 * 实验详情：基线快照 id、全部变体；关联批次（状态口径按 M4：
 * `queued → running → completed | partially_failed | failed`，`cancelled` P1，**不写 `pending`**）
 * 由 `GET /experiments/:id/batches`（转发 M4 `listBatches`）或后续接入 M4 批次契约后补充。
 */
export const experimentDetailSchema = z
  .object({
    ...experimentSummaryFields,
    variants: z.array(experimentVariantSchema).min(1),
  })
  .strict()
  .superRefine((detail, ctx) => {
    const seenOrdinals = new Set<number>();
    const seenSnapshotIds = new Set<string>();
    detail.variants.forEach((variant, index) => {
      if (seenOrdinals.has(variant.ordinal)) {
        ctx.addIssue({
          code: "custom",
          path: ["variants", index, "ordinal"],
          message: `variants.ordinal 不得重复: ${String(variant.ordinal)}`,
        });
      }
      seenOrdinals.add(variant.ordinal);
      if (seenSnapshotIds.has(variant.snapshotId)) {
        ctx.addIssue({
          code: "custom",
          path: ["variants", index, "snapshotId"],
          message: `variants.snapshotId 不得重复: ${variant.snapshotId}`,
        });
      }
      seenSnapshotIds.add(variant.snapshotId);
    });
  });
export type ExperimentDetail = z.infer<typeof experimentDetailSchema>;

export const experimentListQuerySchema = z
  .object({
    ...paginationQueryFields,
    type: experimentTypeSchema.optional(),
    datasetVersionId: z.string().uuid().optional(),
  })
  .strict();
export type ExperimentListQuery = z.infer<typeof experimentListQuerySchema>;

export const experimentListResponseSchema = z
  .object({
    items: z.array(experimentSchema),
    ...paginationResponseFields,
  })
  .strict();
export type ExperimentListResponse = z.infer<typeof experimentListResponseSchema>;
