import { z } from "zod";

import { retrievalConfigSchema } from "./retrieval.ts";

/**
 * 问答配置分组字段定义（完整快照与覆盖项共用，单一来源，不含默认值字面量）。
 */
const qaConfigFields = {
  promptVersion: z.string().trim().min(1),
  generationModelVersion: z.string().trim().min(1),
  generationTimeoutMs: z.number().int().positive(),
  maxTransportRetries: z.union([z.literal(0), z.literal(1)]),
  transportRetryBackoffMs: z.number().int().nonnegative(),
  queryRewriteModelVersion: z.string().trim().min(1).nullable().optional(),
  queryRewritePromptVersion: z.string().trim().min(1).nullable().optional(),
} as const;

/**
 * 问答配置快照分组（完整快照校验，不含默认值字面量）。
 * `promptVersion` 为提示词模板束版本（如 `qa/v1` + `regenerate/v1`、`qa/v2` + `regenerate/v2`）。
 */
export const qaConfigSchema = z.object(qaConfigFields).strict();

export type QaConfig = z.infer<typeof qaConfigSchema>;

/**
 * 检索 + 问答跨组规则：`queryRewriteEnabled=true` 时改写模型 / 提示词版本必填。
 * `basePath` 用于把 issue 路径映射到调用方所在位置（如 `["config"]`）；`qaConfigSnapshotSchema` 与
 * `configSnapshotContentSchema` 共用本函数，不重复实现。
 */
export function addQueryRewriteRequirementIssues(
  value: {
    retrieval: { queryRewriteEnabled: boolean };
    qa: Pick<QaConfig, "queryRewriteModelVersion" | "queryRewritePromptVersion">;
  },
  ctx: z.RefinementCtx,
  basePath: readonly (string | number)[] = [],
): void {
  if (!value.retrieval.queryRewriteEnabled) {
    return;
  }
  if ((value.qa.queryRewriteModelVersion ?? "").length === 0) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "qa", "queryRewriteModelVersion"],
      message: "queryRewriteEnabled=true 时 queryRewriteModelVersion 必填",
    });
  }
  if ((value.qa.queryRewritePromptVersion ?? "").length === 0) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "qa", "queryRewritePromptVersion"],
      message: "queryRewriteEnabled=true 时 queryRewritePromptVersion 必填",
    });
  }
}

/**
 * 检索 + 问答两组合并的跨组校验（如 `queryRewriteEnabled=true` 时改写模型 /
 * 提示词版本必填）。使用非 strict 外层对象：完整配置快照还含 split / model 等
 * 其他分组，此处只校验并提取 `retrieval` / `qa` 两组。
 */
export const qaConfigSnapshotSchema = z
  .object({
    retrieval: retrievalConfigSchema,
    qa: qaConfigSchema,
  })
  .superRefine((value, ctx) => {
    addQueryRewriteRequirementIssues(value, ctx);
  });

/**
 * `qa` 覆盖项（创建配置快照 `overrides.qa`）：与完整快照字段 / 约束同源（`optional`），
 * 跨组约束（`queryRewriteEnabled=true` 时改写模型 / 提示词版本必填）在合并默认值后由
 * `configSnapshotContentSchema` 统一校验。
 */
export const qaConfigOverrideSchema = z
  .object({
    promptVersion: qaConfigFields.promptVersion.optional(),
    generationModelVersion: qaConfigFields.generationModelVersion.optional(),
    generationTimeoutMs: qaConfigFields.generationTimeoutMs.optional(),
    maxTransportRetries: qaConfigFields.maxTransportRetries.optional(),
    transportRetryBackoffMs: qaConfigFields.transportRetryBackoffMs.optional(),
    queryRewriteModelVersion: qaConfigFields.queryRewriteModelVersion.optional(),
    queryRewritePromptVersion: qaConfigFields.queryRewritePromptVersion.optional(),
  })
  .strict();
export type QaConfigOverride = z.infer<typeof qaConfigOverrideSchema>;

export type QaConfigSnapshot = z.infer<typeof qaConfigSnapshotSchema>;
