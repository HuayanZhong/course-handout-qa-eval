/**
 * 评测配置快照 `evaluation` 分组默认值（模块 4，REQ-M4-001 §6.2 / AC-26）。
 *
 * - 默认值唯一来源在此（`@handout/contracts` 的 `evaluationConfigSchema` 只校验完整快照、不写默认值字面量；
 *   调用方先合并本文件默认值再交给契约校验）；
 * - `ciMethod = "t"` 仅作 P1 向前兼容保留；P0 在创建批次预检被拒绝（`CI_METHOD_UNSUPPORTED`），本文件默认 `bootstrap`；
 * - `EVALUATION_CI_METHODS` / `EvaluationCiMethod` 复用契约 `config/evaluation.ts` 单一枚举；
 * - 本文件只放纯常量与纯函数（不读环境变量、不读时钟 / 随机源）。
 */

import {
  EVALUATION_CI_METHODS as CONTRACT_EVALUATION_CI_METHODS,
  type EvaluationCiMethod,
  type EvaluationConfig,
} from "@handout/contracts";

import { DEFAULT_GENERATION_MODEL_VERSION } from "./qa.ts";
import { stripUndefinedEntries } from "./retrieval.ts";

/** 默认生成 / 判定模型版本（沿用问答默认模型 `deepseek-v4.1-flash`，单一来源 `./qa.ts`）。 */
export const DEFAULT_EVALUATION_MODEL_VERSION = DEFAULT_GENERATION_MODEL_VERSION;

/** 默认支持度判定提示词版本。 */
export const DEFAULT_SUPPORT_JUDGE_PROMPT_VERSION = "supportJudge/v1";

/** 默认忠实度判定提示词版本。 */
export const DEFAULT_FAITHFULNESS_PROMPT_VERSION = "faithfulness/v1";

/** 评测 CI 方法枚举（`t` 为 P1，P0 不可用；与契约同源）。 */
export const EVALUATION_CI_METHODS = CONTRACT_EVALUATION_CI_METHODS;
export type { EvaluationCiMethod };

/** 评测配置 9 字段默认值（§6.2）。 */
export const EVALUATION_DEFAULTS = {
  ciMethod: "bootstrap",
  confidenceLevel: 0.95,
  bootstrapResamples: 1000,
  bootstrapSeed: 42,
  minSampleSizeForCi: 2,
  supportJudgeModelVersion: DEFAULT_EVALUATION_MODEL_VERSION,
  faithfulnessModelVersion: DEFAULT_EVALUATION_MODEL_VERSION,
  supportJudgePromptVersion: DEFAULT_SUPPORT_JUDGE_PROMPT_VERSION,
  faithfulnessPromptVersion: DEFAULT_FAITHFULNESS_PROMPT_VERSION,
} as const satisfies EvaluationConfig;

/** 构造默认评测配置（可覆盖；覆盖值为 `undefined` 时忽略）。 */
export function buildDefaultEvaluationConfig(
  overrides: Readonly<Record<string, unknown>> | null | undefined = undefined,
): Record<string, unknown> {
  return {
    ...EVALUATION_DEFAULTS,
    ...stripUndefinedEntries(overrides),
  };
}

/** 把评测默认值合并进（可能不完整的）评测配置快照片段，供 contracts 完整快照校验前使用。 */
export function mergeEvaluationConfigDefaults(
  raw: Readonly<Record<string, unknown>> | null | undefined,
): Record<string, unknown> {
  return buildDefaultEvaluationConfig(raw);
}

/** 默认评测配置的契约类型（`EvaluationConfig`）。 */
export type { EvaluationConfig };
