import { z } from "zod";

/** `compositeAlpha + compositeBeta` 浮点比较容差（架构师 C4-3）。 */
export const COMPOSITE_WEIGHT_EPSILON = 1e-9;

/**
 * 检索配置分组字段定义（完整快照与覆盖项共用，单一来源，不写默认值字面量）。
 */
const retrievalConfigFields = {
  topK: z.number().int().min(5).max(8),
  vectorCandidateLimit: z.number().int().positive(),
  ftsCandidateLimit: z.number().int().positive(),
  fusionTopN: z.number().int().positive(),
  rrfK: z.number().int().min(1),
  compositeAlpha: z.number().min(0).max(1),
  compositeBeta: z.number().min(0).max(1),
  minVectorSimilarity: z.number().min(0).max(1),
  rerankEnabled: z.boolean(),
  rerankTopN: z.number().int().positive(),
  rerankModelVersion: z.string().trim().min(1).nullable().optional(),
  queryRewriteEnabled: z.boolean(),
  embeddingModelVersion: z.string().trim().min(1),
  tokenizerVersion: z.string().trim().min(1),
  embeddingTimeoutMs: z.number().int().positive(),
  rerankTimeoutMs: z.number().int().positive(),
  queryRewriteTimeoutMs: z.number().int().positive(),
} as const;

/**
 * 检索配置快照分组（完整快照校验，不含默认值字面量；默认值唯一来源在
 * `@handout/deterministic/src/config/`，调用方合并默认值后再 parse）。
 */
const retrievalCandidateLimitKeys = [
  "vectorCandidateLimit",
  "ftsCandidateLimit",
  "fusionTopN",
  "rerankTopN",
] as const;

export const retrievalConfigSchema = z
  .object(retrievalConfigFields)
  .strict()
  .superRefine((value, ctx) => {
    for (const key of retrievalCandidateLimitKeys) {
      if (value[key] < value.topK) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${key} 必须 >= topK`,
        });
      }
    }
    if (Math.abs(value.compositeAlpha + value.compositeBeta - 1) > COMPOSITE_WEIGHT_EPSILON) {
      ctx.addIssue({
        code: "custom",
        path: ["compositeBeta"],
        message: "compositeAlpha 与 compositeBeta 之和必须等于 1",
      });
    }
    if (value.rerankEnabled && (value.rerankModelVersion ?? "").length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["rerankModelVersion"],
        message: "rerankEnabled=true 时 rerankModelVersion 必填",
      });
    }
  });

export type RetrievalConfig = z.infer<typeof retrievalConfigSchema>;

/**
 * `retrieval` 覆盖项（创建配置快照 `overrides.retrieval`）：与完整快照字段 / 约束同源（`optional`），
 * 跨字段约束（`topK` 候选上限、权重和、`rerankEnabled` 必填模型版本）在合并默认值后由
 * `retrievalConfigSchema` 统一校验。
 */
export const retrievalConfigOverrideSchema = z
  .object({
    topK: retrievalConfigFields.topK.optional(),
    vectorCandidateLimit: retrievalConfigFields.vectorCandidateLimit.optional(),
    ftsCandidateLimit: retrievalConfigFields.ftsCandidateLimit.optional(),
    fusionTopN: retrievalConfigFields.fusionTopN.optional(),
    rrfK: retrievalConfigFields.rrfK.optional(),
    compositeAlpha: retrievalConfigFields.compositeAlpha.optional(),
    compositeBeta: retrievalConfigFields.compositeBeta.optional(),
    minVectorSimilarity: retrievalConfigFields.minVectorSimilarity.optional(),
    rerankEnabled: retrievalConfigFields.rerankEnabled.optional(),
    rerankTopN: retrievalConfigFields.rerankTopN.optional(),
    rerankModelVersion: retrievalConfigFields.rerankModelVersion.optional(),
    queryRewriteEnabled: retrievalConfigFields.queryRewriteEnabled.optional(),
    embeddingModelVersion: retrievalConfigFields.embeddingModelVersion.optional(),
    tokenizerVersion: retrievalConfigFields.tokenizerVersion.optional(),
    embeddingTimeoutMs: retrievalConfigFields.embeddingTimeoutMs.optional(),
    rerankTimeoutMs: retrievalConfigFields.rerankTimeoutMs.optional(),
    queryRewriteTimeoutMs: retrievalConfigFields.queryRewriteTimeoutMs.optional(),
  })
  .strict();
export type RetrievalConfigOverride = z.infer<typeof retrievalConfigOverrideSchema>;
