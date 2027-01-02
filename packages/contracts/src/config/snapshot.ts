import { z } from "zod";

import { sha256HexSchema } from "../structure/primitives.ts";
import { evaluationConfigSchema } from "./evaluation.ts";
import { qaConfigSchema, qaConfigSnapshotSchema } from "./qa.ts";
import { retrievalConfigSchema } from "./retrieval.ts";
import { splitConfigSchema } from "./split.ts";

/**
 * 配置快照内容契约（共享文件；REQ-M4-001 F-02 / §6.2、计划 v3.1 M2）。
 *
 * - 本文件**只留 schema**：不引入 `crypto` / `canonicalJson`；
 *   `computeConfigSnapshotContentHash(content)` 与 `buildDefaultConfigSnapshot(...)` 的唯一实现
 *   在 `@handout/deterministic/src/config/snapshot.ts`（哈希覆盖 `config + promptBindings`）。
 * - `config` 仅含 `{ split, retrieval, qa, evaluation }` 四组（不设独立 model / prompt / tokenizer 分组）；
 *   `promptBindings` 五键 `{ qa, regenerate, queryRewrite: binding | null, supportJudge, faithfulness }`，
 *   由 `apps/api/src/model/prompts/registry.ts` 派生（版本 + 内容哈希）。
 * - 一致性断言（`superRefine`；`createBatch` 与模块 6 ConfigModule 快照创建 / 校验共用）：
 *   1. `promptBindings.qa.version === config.qa.promptVersion`；
 *   2. `promptBindings.regenerate.version` 为与 `qa.version` 配对的版本（`qa/v1 ↔ regenerate/v1`、
 *      `qa/v2 ↔ regenerate/v2`）；
 *   3. `promptBindings.queryRewrite` 非空 ⇔ `retrieval.queryRewriteEnabled=true`，且
 *      `version === config.qa.queryRewritePromptVersion`（未启用必须为 `null`）；
 *   4. `promptBindings.supportJudge.version === config.evaluation.supportJudgePromptVersion`；
 *   5. `promptBindings.faithfulness.version === config.evaluation.faithfulnessPromptVersion`；
 *   6. 检索 + 问答跨组规则（`queryRewriteEnabled=true` 时改写模型 / 提示词版本必填）复用
 *      `qaConfigSnapshotSchema`（单一实现）。
 * - 提示词未注册（`VALIDATION_ERROR` + `detail.field="promptBindings.<key>"`）与哈希漂移
 *   （`CONFLICT`(409) + `detail.reasonCode="PROMPT_HASH_DRIFT"`）与注册表的比对归 PR-C
 *   `prompts/registry.ts` 校验 helper（唯一实现）；本文件只导出版本配对表与原因码常量。
 */

/** 快照 `promptBindings` 五键（顺序固定，便于错误定位与遍历）。 */
export const PROMPT_BINDING_KEYS = [
  "qa",
  "regenerate",
  "queryRewrite",
  "supportJudge",
  "faithfulness",
] as const;
export type PromptBindingKey = (typeof PROMPT_BINDING_KEYS)[number];

/** 提示词内容哈希与注册表不一致时 `AppError.detail.reasonCode` 的值（`CONFLICT` 409）。 */
export const PROMPT_HASH_DRIFT = "PROMPT_HASH_DRIFT" as const;

/** 已注册问答提示词模板束配对（`qa` 主模板 ↔ `regenerate` 反馈模板；M4 PR-C 一次落齐）。 */
export const PROMPT_BUNDLE_PAIR_BY_QA_VERSION = {
  "qa/v1": "regenerate/v1",
  "qa/v2": "regenerate/v2",
} as const;
export type QaPromptBundleVersion = keyof typeof PROMPT_BUNDLE_PAIR_BY_QA_VERSION;

export const promptBindingSchema = z
  .object({
    version: z.string().trim().min(1),
    contentHash: sha256HexSchema,
  })
  .strict();
export type PromptBinding = z.infer<typeof promptBindingSchema>;

export const promptBindingsSchema = z
  .object({
    qa: promptBindingSchema,
    regenerate: promptBindingSchema,
    queryRewrite: promptBindingSchema.nullable(),
    supportJudge: promptBindingSchema,
    faithfulness: promptBindingSchema,
  })
  .strict();
export type PromptBindings = z.infer<typeof promptBindingsSchema>;

/** 断言 2：`regenerate` 必须为与 `qa.version` 配对的版本（配置快照与批次 `versions` 共用）。 */
export function addPromptBundlePairIssues(
  promptBindings: Pick<PromptBindings, "qa" | "regenerate">,
  ctx: z.RefinementCtx,
  basePath: readonly (string | number)[] = ["promptBindings"],
): void {
  const qaVersion = promptBindings.qa.version;
  const expectedRegenerate = Object.hasOwn(PROMPT_BUNDLE_PAIR_BY_QA_VERSION, qaVersion)
    ? PROMPT_BUNDLE_PAIR_BY_QA_VERSION[qaVersion as QaPromptBundleVersion]
    : undefined;
  if (expectedRegenerate === undefined) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "qa", "version"],
      message: "promptBindings.qa.version is not a known qa prompt bundle version",
    });
  } else if (promptBindings.regenerate.version !== expectedRegenerate) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "regenerate", "version"],
      message: "promptBindings.regenerate.version must be paired with promptBindings.qa.version",
    });
  }
}

/** 断言 4 / 5：`supportJudge` / `faithfulness` 版本与 evaluation 配置一致（快照与批次 `versions` 共用）。 */
export function addJudgePromptBindingIssues(
  promptBindings: Pick<PromptBindings, "supportJudge" | "faithfulness">,
  evaluation: { supportJudgePromptVersion: string; faithfulnessPromptVersion: string },
  ctx: z.RefinementCtx,
  basePath: readonly (string | number)[] = ["promptBindings"],
): void {
  if (promptBindings.supportJudge.version !== evaluation.supportJudgePromptVersion) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "supportJudge", "version"],
      message:
        "promptBindings.supportJudge.version must equal config.evaluation.supportJudgePromptVersion",
    });
  }
  if (promptBindings.faithfulness.version !== evaluation.faithfulnessPromptVersion) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "faithfulness", "version"],
      message:
        "promptBindings.faithfulness.version must equal config.evaluation.faithfulnessPromptVersion",
    });
  }
}

/** 快照 `config` 四组（严格对象，无未知分组）。 */
export const configSnapshotConfigSchema = z
  .object({
    split: splitConfigSchema,
    retrieval: retrievalConfigSchema,
    qa: qaConfigSchema,
    evaluation: evaluationConfigSchema,
  })
  .strict();
export type ConfigSnapshotConfig = z.infer<typeof configSnapshotConfigSchema>;

export const configSnapshotContentSchema = z
  .object({
    config: configSnapshotConfigSchema,
    promptBindings: promptBindingsSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    const { config, promptBindings } = value;

    // 1. qa 模板束版本与 qa.promptVersion 一致
    if (promptBindings.qa.version !== config.qa.promptVersion) {
      addIssue(
        ["promptBindings", "qa", "version"],
        "promptBindings.qa.version must equal config.qa.promptVersion",
      );
    }

    // 2. regenerate 与 qa.version 配对
    addPromptBundlePairIssues(promptBindings, ctx);

    // 3. queryRewrite 非空 ⇔ queryRewriteEnabled=true，且版本与 queryRewritePromptVersion 一致
    if (config.retrieval.queryRewriteEnabled) {
      if (promptBindings.queryRewrite === null) {
        addIssue(
          ["promptBindings", "queryRewrite"],
          "promptBindings.queryRewrite must be non-null when retrieval.queryRewriteEnabled=true",
        );
      } else if (promptBindings.queryRewrite.version !== config.qa.queryRewritePromptVersion) {
        addIssue(
          ["promptBindings", "queryRewrite", "version"],
          "promptBindings.queryRewrite.version must equal config.qa.queryRewritePromptVersion",
        );
      }
    } else if (promptBindings.queryRewrite !== null) {
      addIssue(
        ["promptBindings", "queryRewrite"],
        "promptBindings.queryRewrite must be null when retrieval.queryRewriteEnabled=false",
      );
    }

    // 6. 复用检索 + 问答跨组规则（queryRewriteEnabled=true 时改写模型 / 提示词版本必填）
    const qaCheck = qaConfigSnapshotSchema.safeParse({
      retrieval: config.retrieval,
      qa: config.qa,
    });
    if (!qaCheck.success) {
      for (const issue of qaCheck.error.issues) {
        const path = issue.path.filter(
          (segment): segment is string | number => typeof segment !== "symbol",
        );
        addIssue(["config", ...path], issue.message);
      }
    }

    // 4 / 5. supportJudge / faithfulness 版本与 evaluation 配置一致
    addJudgePromptBindingIssues(promptBindings, config.evaluation, ctx);
  });
export type ConfigSnapshotContent = z.infer<typeof configSnapshotContentSchema>;
