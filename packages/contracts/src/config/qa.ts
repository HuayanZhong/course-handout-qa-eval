import { z } from "zod";

import { retrievalConfigSchema } from "./retrieval.ts";

/**
 * 问答配置快照分组（完整快照校验，不含默认值字面量）。
 * `promptVersion` 为 `qa/v1` + `regenerate/v1` 模板束版本。
 */
export const qaConfigSchema = z
  .object({
    promptVersion: z.string().trim().min(1),
    generationModelVersion: z.string().trim().min(1),
    generationTimeoutMs: z.number().int().positive(),
    maxTransportRetries: z.union([z.literal(0), z.literal(1)]),
    transportRetryBackoffMs: z.number().int().nonnegative(),
    queryRewriteModelVersion: z.string().trim().min(1).nullable().optional(),
    queryRewritePromptVersion: z.string().trim().min(1).nullable().optional(),
  })
  .strict();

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
    if (!value.retrieval.queryRewriteEnabled) {
      return;
    }
    if ((value.qa.queryRewriteModelVersion ?? "").length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["qa", "queryRewriteModelVersion"],
        message: "queryRewriteEnabled=true 时 queryRewriteModelVersion 必填",
      });
    }
    if ((value.qa.queryRewritePromptVersion ?? "").length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["qa", "queryRewritePromptVersion"],
        message: "queryRewriteEnabled=true 时 queryRewritePromptVersion 必填",
      });
    }
  });

export type QaConfig = z.infer<typeof qaConfigSchema>;
export type QaConfigSnapshot = z.infer<typeof qaConfigSnapshotSchema>;
