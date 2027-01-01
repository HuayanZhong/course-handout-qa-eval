import { z } from "zod";

/** `compositeAlpha + compositeBeta` 浮点比较容差（架构师 C4-3）。 */
export const COMPOSITE_WEIGHT_EPSILON = 1e-9;

/**
 * 检索配置快照分组（完整快照校验，不含默认值字面量；默认值唯一来源在
 * `@handout/deterministic/src/config/`，调用方合并默认值后再 parse）。
 */
export const retrievalConfigSchema = z
  .object({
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
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.vectorCandidateLimit < value.topK) {
      ctx.addIssue({
        code: "custom",
        path: ["vectorCandidateLimit"],
        message: "vectorCandidateLimit 必须 >= topK",
      });
    }
    if (value.ftsCandidateLimit < value.topK) {
      ctx.addIssue({
        code: "custom",
        path: ["ftsCandidateLimit"],
        message: "ftsCandidateLimit 必须 >= topK",
      });
    }
    if (value.fusionTopN < value.topK) {
      ctx.addIssue({
        code: "custom",
        path: ["fusionTopN"],
        message: "fusionTopN 必须 >= topK",
      });
    }
    if (value.rerankTopN < value.topK) {
      ctx.addIssue({
        code: "custom",
        path: ["rerankTopN"],
        message: "rerankTopN 必须 >= topK",
      });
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
