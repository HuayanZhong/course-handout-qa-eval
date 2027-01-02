import { z } from "zod";

import { isoTimestampSchema, sha256HexSchema } from "../structure/primitives.ts";
import { evaluationConfigSchema } from "./evaluation.ts";
import { qaConfigOverrideSchema, qaConfigSchema, qaConfigSnapshotSchema } from "./qa.ts";
import { retrievalConfigOverrideSchema, retrievalConfigSchema } from "./retrieval.ts";
import { splitConfigSchema } from "./split.ts";

/**
 * 配置快照共享契约（FOMA-36 / REQ-M6-001 F-10～F-16；计划 v3.1 / 架构师复核 v3 第 2、7 项）。
 *
 * **本文件为 M6 / M4 共享单文件**：
 * - 本 PR 只落**不依赖 `split` / `evaluation` 的部分**：五束 `promptBindings`、快照元数据、
 *   覆盖项（`retrieval` / `qa`；`split` / `evaluation` 覆盖项待 M4 PR-A 提供 schema 后在同文件扩展）、
 *   确定性 diff 契约、workspace 当前生效快照契约；
 * - `configSnapshotContentSchema`（`config: { split, retrieval, qa, evaluation }` + `promptBindings`）、
 *   `split` / `evaluation` 分组 schema 与 `computeConfigSnapshotContentHash` 由 **M4 PR-A / PR-B**
 *   在本文件与 `@handout/deterministic/src/config/snapshot.ts` 定义，M6 不写引用未定义 schema 的占位壳；
 * - 提示词错误语义（对齐 M4）：未注册 → `VALIDATION_ERROR` + `detail.field="promptBindings.<key>"`；
 *   哈希漂移 → `CONFLICT`(409) + `detail.reasonCode=PROMPT_HASH_DRIFT` + `detail.field="promptBindings.<key>"`；
 *   漂移检测仅对数据库快照行生效（内置默认快照按当前注册表解析）。
 */

/** 提示词内容哈希漂移的固定 `detail.reasonCode`（非独立错误码）。 */
export const PROMPT_HASH_DRIFT = "PROMPT_HASH_DRIFT" as const;

/** 提示词绑定五束键（`queryRewrite` 未启用时为 `null`）。 */
export const PROMPT_BINDING_KEYS = [
  "qa",
  "regenerate",
  "queryRewrite",
  "supportJudge",
  "faithfulness",
] as const;
export type PromptBindingKey = (typeof PROMPT_BINDING_KEYS)[number];

/** 提示词绑定条目：版本 + 模板内容 SHA-256（小写 64 位 hex）。 */
export const promptBindingSchema = z
  .object({
    version: z.string().trim().min(1),
    contentHash: sha256HexSchema,
  })
  .strict();
export type PromptBinding = z.infer<typeof promptBindingSchema>;

/** 服务端派生 `promptBindings`（五束；不含 `qaBundle` 等别名键）。 */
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

/** 已注册问答提示词模板束配对（`qa` 主模板 ↔ `regenerate` 反馈模板；M4 PR-C 一次落齐）。 */
export const PROMPT_BUNDLE_PAIR_BY_QA_VERSION = {
  "qa/v1": "regenerate/v1",
  "qa/v2": "regenerate/v2",
} as const;
export type QaPromptBundleVersion = keyof typeof PROMPT_BUNDLE_PAIR_BY_QA_VERSION;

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

export const CONFIG_SNAPSHOT_SOURCES = ["default", "created", "copied"] as const;
export const configSnapshotSourceSchema = z.enum(CONFIG_SNAPSHOT_SOURCES);
export type ConfigSnapshotSource = z.infer<typeof configSnapshotSourceSchema>;

export const CONFIG_VERSION_MAX_LENGTH = 128;
export const configVersionSchema = z.string().trim().min(1).max(CONFIG_VERSION_MAX_LENGTH);
export const CONFIG_SNAPSHOT_NAME_MAX_LENGTH = 200;
export const configSnapshotNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(CONFIG_SNAPSHOT_NAME_MAX_LENGTH);

/** 配置快照元数据（不可变；`contentHash = sha256(canonicalJson({ config, promptBindings }))`，与元数据无关）。 */
export const configSnapshotSummaryFields = {
  id: z.string().uuid(),
  configVersion: configVersionSchema,
  name: z.string().min(1),
  description: z.string().min(1).nullable(),
  isBaseline: z.boolean(),
  copiedFromSnapshotId: z.string().uuid().nullable(),
  source: configSnapshotSourceSchema,
  createdBy: z.string().uuid(),
  createdAt: isoTimestampSchema,
  contentHash: sha256HexSchema,
} as const;

export const configSnapshotSummarySchema = z.object(configSnapshotSummaryFields).strict();
export type ConfigSnapshotSummary = z.infer<typeof configSnapshotSummarySchema>;

/**
 * 配置快照创建覆盖项。当前只含 `retrieval` / `qa`（与完整快照字段同源）；
 * `split` / `evaluation` 覆盖项待 M4 PR-A 提供 `splitConfigOverrideSchema` / `evaluationConfigOverrideSchema`
 * 后在本 schema 扩展（不写占位字段）。
 */
export const configSnapshotOverridesSchema = z
  .object({
    retrieval: retrievalConfigOverrideSchema.optional(),
    qa: qaConfigOverrideSchema.optional(),
  })
  .strict();
export type ConfigSnapshotOverrides = z.infer<typeof configSnapshotOverridesSchema>;

/**
 * `POST /config-snapshots` 创建（F-11「从默认值创建 / 按覆盖项创建」）：
 * 服务端以 deterministic 默认值为底合并 `overrides` → 完整 schema 校验 → 派生 `promptBindings` →
 * 计算 `contentHash` 并落库；新行 `source="created"`、`copiedFromSnapshotId=null`。
 * `isBaseline` 可在创建时置 true（作为基线快照角色）；**不允许**后续原地修改。
 */
export const configSnapshotCreateRequestSchema = z
  .object({
    configVersion: configVersionSchema.optional(),
    name: configSnapshotNameSchema,
    description: z.string().trim().min(1).nullable().optional(),
    isBaseline: z.boolean().optional(),
    overrides: configSnapshotOverridesSchema.optional(),
  })
  .strict();
export type ConfigSnapshotCreateRequest = z.infer<typeof configSnapshotCreateRequestSchema>;

/**
 * `POST /config-snapshots/:id/copy` 复制既有快照并可选覆盖部分字段（F-11「从已有快照复制并覆盖部分
 * 字段创建新快照」）：从源快照 `content` 继承完整四组 `config` + `promptBindings` → 合并 `overrides`
 * （按 `split` / `retrieval` / `qa` / `evaluation` 分组合并；`split` / `evaluation` 覆盖项待 M4 PR-A 扩展）→
 * 完整 schema 校验 → 重新派生 `promptBindings` 并计算 `contentHash`。新行 `source="copied"`、
 * `copiedFromSnapshotId=源 id`、`isBaseline=false`；未给 `overrides` 时 `contentHash` 与源相同；
 * **不修改源快照行**。与「复制为基线」互斥：本接口不设 `isBaseline` 字段。
 */
export const configSnapshotCopyRequestSchema = z
  .object({
    configVersion: configVersionSchema.optional(),
    name: configSnapshotNameSchema.optional(),
    description: z.string().trim().min(1).nullable().optional(),
    overrides: configSnapshotOverridesSchema.optional(),
  })
  .strict();
export type ConfigSnapshotCopyRequest = z.infer<typeof configSnapshotCopyRequestSchema>;

/**
 * `POST /config-snapshots/:id/copy-as-baseline` 复制为基线（F-13）：内容与源快照完全一致、
 * `contentHash` 与源相同（**不接受 `overrides`**）；新行 `source="copied"`、`isBaseline=true`、
 * `copiedFromSnapshotId=源 id`；源行不变；不允许原地把既有快照改为基线（`CONFLICT`）。
 */
export const configSnapshotCopyAsBaselineRequestSchema = z
  .object({
    configVersion: configVersionSchema.optional(),
    name: configSnapshotNameSchema.optional(),
    description: z.string().trim().min(1).nullable().optional(),
  })
  .strict();
export type ConfigSnapshotCopyAsBaselineRequest = z.infer<
  typeof configSnapshotCopyAsBaselineRequestSchema
>;

/** 配置快照确定性比对差异项（只比 `config` 四组，不含 `promptBindings`；按 `path` 码点序稳定排序）。 */
export const CONFIG_SNAPSHOT_DIFF_KINDS = ["changed", "added", "removed"] as const;
export const configSnapshotDiffKindSchema = z.enum(CONFIG_SNAPSHOT_DIFF_KINDS);
export type ConfigSnapshotDiffKind = z.infer<typeof configSnapshotDiffKindSchema>;

export const configSnapshotDiffEntrySchema = z
  .object({
    path: z.string().trim().min(1),
    kind: configSnapshotDiffKindSchema,
    before: z.unknown().optional(),
    after: z.unknown().optional(),
  })
  .strict()
  .superRefine((entry, ctx) => {
    if (entry.kind === "changed") {
      if (entry.before === undefined || entry.after === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["kind"],
          message: "kind=changed 时 before 与 after 均必填",
        });
      }
    } else if (entry.kind === "added") {
      if (entry.after === undefined || entry.before !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["kind"],
          message: "kind=added 时仅 after 必填、before 必须省略",
        });
      }
    } else if (entry.before === undefined || entry.after !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["kind"],
        message: "kind=removed 时仅 before 必填、after 必须省略",
      });
    }
  });
export type ConfigSnapshotDiffEntry = z.infer<typeof configSnapshotDiffEntrySchema>;

export const configSnapshotDiffRequestSchema = z
  .object({
    fromSnapshotId: z.string().uuid(),
    toSnapshotId: z.string().uuid(),
  })
  .strict();
export type ConfigSnapshotDiffRequest = z.infer<typeof configSnapshotDiffRequestSchema>;

/** 配置快照比对结果（跨 workspace → `FORBIDDEN`；不存在 → `CONFIG_SNAPSHOT_NOT_FOUND`；不调用模型）。 */
/** diff 响应字段为 `entries`（非 `diffs`）；T4.1 / 客户端 / 实验对比统一按 `entries` 消费。 */
export const configSnapshotDiffResponseSchema = z
  .object({
    fromSnapshotId: z.string().uuid(),
    toSnapshotId: z.string().uuid(),
    fromContentHash: sha256HexSchema,
    toContentHash: sha256HexSchema,
    equal: z.boolean(),
    entries: z.array(configSnapshotDiffEntrySchema),
  })
  .strict()
  .superRefine((result, ctx) => {
    if (result.equal !== (result.entries.length === 0)) {
      ctx.addIssue({
        code: "custom",
        path: ["equal"],
        message: "equal 当且仅当 entries 为空",
      });
    }
    const seen = new Set<string>();
    result.entries.forEach((entry, index) => {
      if (seen.has(entry.path)) {
        ctx.addIssue({
          code: "custom",
          path: ["entries", index, "path"],
          message: `duplicate diff path: ${entry.path}`,
        });
      }
      seen.add(entry.path);
      const previous = result.entries[index - 1];
      if (previous !== undefined && previous.path >= entry.path) {
        ctx.addIssue({
          code: "custom",
          path: ["entries", index, "path"],
          message: "entries 必须按 path 严格升序稳定排序",
        });
      }
    });
  });
export type ConfigSnapshotDiffResponse = z.infer<typeof configSnapshotDiffResponseSchema>;

/** `GET /config-snapshots/effective` 响应：未设置指针时为内置默认快照（`isDefault=true`）。 */
export const effectiveConfigSnapshotSchema = z
  .object({
    configSnapshotId: z.string().uuid(),
    isDefault: z.boolean(),
    updatedAt: isoTimestampSchema.nullable(),
    updatedBy: z.string().uuid().nullable(),
  })
  .strict()
  .superRefine((effective, ctx) => {
    if (effective.isDefault) {
      if (effective.updatedAt !== null || effective.updatedBy !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["isDefault"],
          message: "isDefault=true 时 updatedAt 与 updatedBy 必须为 null",
        });
      }
    } else if (effective.updatedAt === null || effective.updatedBy === null) {
      ctx.addIssue({
        code: "custom",
        path: ["isDefault"],
        message: "isDefault=false 时 updatedAt 与 updatedBy 必填",
      });
    }
  });
export type EffectiveConfigSnapshot = z.infer<typeof effectiveConfigSnapshotSchema>;

export const setEffectiveConfigSnapshotRequestSchema = z
  .object({
    configSnapshotId: z.string().uuid(),
  })
  .strict();
export type SetEffectiveConfigSnapshotRequest = z.infer<
  typeof setEffectiveConfigSnapshotRequestSchema
>;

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
