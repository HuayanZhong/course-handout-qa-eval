/**
 * 默认配置快照与快照内容哈希（模块 4 / 模块 6 共用，AC-26）。
 *
 * - 默认值全部来自 `./split.ts` / `./retrieval.ts` / `./qa.ts` / `./evaluation.ts`（单一来源）；
 * - 快照内容 `{ config: { split, retrieval, qa, evaluation }, promptBindings }` 的 `contentHash`
 *   按 `sha256Hex(canonicalJson(content))` 计算，覆盖 `config + promptBindings`；
 *   `@handout/contracts` 只保留 schema（`configSnapshotContentSchema` / `promptBindingSchema`），不引 crypto；
 * - `promptBindings` 五束由 `apps/api/src/model/prompts/registry.ts` 从注册表派生后传入，本文件不硬编码提示词哈希；
 * - `buildDefaultConfigSnapshotContent` 通过契约 `configSnapshotContentSchema` 校验四组配置与五束绑定一致性后再返回；
 * - 本文件只放纯常量与纯函数（不读环境变量、不读时钟 / 随机源）。
 */

import {
  configSnapshotContentSchema,
  evaluationHandoutBindingsSchema,
  type ConfigSnapshotContent,
  type EvaluationHandoutBindings,
  type PromptBinding,
  type PromptBindings,
} from "@handout/contracts";

import { sha256Hex } from "../citation/sha256.ts";
import { canonicalJson } from "../structure/canonicalize.ts";
import { buildDefaultEvaluationConfig } from "./evaluation.ts";
import { buildDefaultQaConfig } from "./qa.ts";
import { buildDefaultRetrievalConfig } from "./retrieval.ts";
import { mergeSplitConfigDefaults } from "./split.ts";

export type { ConfigSnapshotContent, EvaluationHandoutBindings, PromptBinding, PromptBindings };

/** 默认配置快照 id（workspace 生效快照缺失时使用的内置快照）。 */
export const DEFAULT_CONFIG_SNAPSHOT_ID = "00000000-0000-4000-8000-000000000001";

export interface DefaultConfigSnapshot {
  id: string;
  split: Record<string, unknown>;
  retrieval: Record<string, unknown>;
  qa: Record<string, unknown>;
  evaluation: Record<string, unknown>;
}

export interface DefaultConfigSnapshotOverrides {
  split?: Readonly<Record<string, unknown>> | null;
  retrieval?: Readonly<Record<string, unknown>> | null;
  qa?: Readonly<Record<string, unknown>> | null;
  evaluation?: Readonly<Record<string, unknown>> | null;
}

/**
 * 构造默认配置快照（可覆盖；覆盖值为 `undefined` 时忽略）。
 * 保留 M3 阶段的 `id` / `retrieval` / `qa` 字段兼容，同时补充 `split` / `evaluation` 分组。
 */
export function buildDefaultConfigSnapshot(
  overrides: DefaultConfigSnapshotOverrides = {},
): DefaultConfigSnapshot {
  return {
    id: DEFAULT_CONFIG_SNAPSHOT_ID,
    split: mergeSplitConfigDefaults(overrides.split),
    retrieval: buildDefaultRetrievalConfig(overrides.retrieval),
    qa: buildDefaultQaConfig(overrides.qa),
    evaluation: buildDefaultEvaluationConfig(overrides.evaluation),
  };
}

/**
 * 校验批次 `handout_bindings`（`handoutVersionId (uuid) → { normalizedBodyDigest, structureVersion }`，
 * strict 对象、至少一条）；供创建批次固化与 prep 阶段比对前共用。
 */
export function validateHandoutBindings(bindings: unknown): EvaluationHandoutBindings {
  return evaluationHandoutBindingsSchema.parse(bindings);
}

/** 计算配置快照内容哈希：`sha256Hex(canonicalJson(content))`，覆盖 `config + promptBindings`。 */
export function computeConfigSnapshotContentHash(content: unknown): string {
  return sha256Hex(canonicalJson(content));
}

export interface BuildDefaultConfigSnapshotContentOptions {
  /** 由提示词注册表派生的五束绑定（`{ version, contentHash }`）。 */
  promptBindings: PromptBindings;
  overrides?: DefaultConfigSnapshotOverrides;
}

/**
 * 构造默认配置快照内容（四组配置 + 五束 `promptBindings`），并经契约 schema 校验完整性 / 一致性
 * （`qa.version === config.qa.promptVersion`、`regenerate` 配对、`queryRewrite` 开关一致、
 * `supportJudge` / `faithfulness` 版本一致、检索 + 问答跨组规则）。
 */
export function buildDefaultConfigSnapshotContent(
  options: BuildDefaultConfigSnapshotContentOptions,
): ConfigSnapshotContent {
  const { split, retrieval, qa, evaluation } = buildDefaultConfigSnapshot(options.overrides);
  return configSnapshotContentSchema.parse({
    config: { split, retrieval, qa, evaluation },
    promptBindings: options.promptBindings,
  });
}
