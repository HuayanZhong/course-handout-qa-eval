import { z } from "zod";

/**
 * 评测配置分组（REQ-M4-001 §6.2；配置快照 `config.evaluation` 九字段，计划 v3.1 §3.3）。
 *
 * - 只定义形状与约束，**不写 `.default()` 字面量**；默认值唯一来源：
 *   `@handout/deterministic/src/config/evaluation.ts`（`EVALUATION_DEFAULTS`：`bootstrap` /
 *   0.95 / 1000 / 42 / min 2 / `deepseek-v4.1-flash` / `supportJudge/v1` / `faithfulness/v1`）。
 * - `ciMethod="t"` 保留枚举向前兼容（P1），P0 创建批次预检由
 *   `validateEvaluationCiMethodForP0` 拒绝（`VALIDATION_ERROR` + 同时带
 *   `detail.reasonCode="CI_METHOD_UNSUPPORTED"` 与 `detail.field="evaluation.ciMethod"`；
 *   不得静默回退 `bootstrap`）。
 */

export const EVALUATION_CI_METHODS = ["bootstrap", "t"] as const;
export const evaluationCiMethodSchema = z.enum(EVALUATION_CI_METHODS);
export type EvaluationCiMethod = z.infer<typeof evaluationCiMethodSchema>;

/** P0 支持的区间方法（仅 `bootstrap`）。 */
export const P0_SUPPORTED_CI_METHODS = ["bootstrap"] as const;

export const EVALUATION_CI_METHOD_FIELD = "evaluation.ciMethod" as const;
export const CI_METHOD_UNSUPPORTED_REASON = "CI_METHOD_UNSUPPORTED" as const;

export const evaluationConfigSchema = z
  .object({
    ciMethod: evaluationCiMethodSchema,
    confidenceLevel: z.number().gt(0).lt(1),
    bootstrapResamples: z.number().int().positive(),
    bootstrapSeed: z.number().int().nonnegative(),
    minSampleSizeForCi: z.number().int().min(2),
    supportJudgeModelVersion: z.string().trim().min(1),
    faithfulnessModelVersion: z.string().trim().min(1),
    supportJudgePromptVersion: z.string().trim().min(1),
    faithfulnessPromptVersion: z.string().trim().min(1),
  })
  .strict();
export type EvaluationConfig = z.infer<typeof evaluationConfigSchema>;

export interface CiMethodUnsupportedDetail {
  reasonCode: typeof CI_METHOD_UNSUPPORTED_REASON;
  field: typeof EVALUATION_CI_METHOD_FIELD;
}

export type EvaluationCiMethodCheckResult =
  | { ok: true; ciMethod: "bootstrap" }
  | {
      ok: false;
      reasonCode: typeof CI_METHOD_UNSUPPORTED_REASON;
      field: typeof EVALUATION_CI_METHOD_FIELD;
      detail: CiMethodUnsupportedDetail;
    };

/**
 * P0 创建批次预检：`evaluation.ciMethod="t"` 拒绝，`detail` **同时**带
 * `reasonCode="CI_METHOD_UNSUPPORTED"` 与 `field="evaluation.ciMethod"`（v3.1 M7.1）；
 * 其余值（`bootstrap`）通过。调用方映射为 `VALIDATION_ERROR`（400）。
 */
export function validateEvaluationCiMethodForP0(
  ciMethod: EvaluationCiMethod,
): EvaluationCiMethodCheckResult {
  if (ciMethod === "bootstrap") {
    return { ok: true, ciMethod: "bootstrap" };
  }
  return {
    ok: false,
    reasonCode: CI_METHOD_UNSUPPORTED_REASON,
    field: EVALUATION_CI_METHOD_FIELD,
    detail: {
      reasonCode: CI_METHOD_UNSUPPORTED_REASON,
      field: EVALUATION_CI_METHOD_FIELD,
    },
  };
}
