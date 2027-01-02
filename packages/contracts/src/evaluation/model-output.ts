import { z } from "zod";

import { supportLevelSchema } from "../api/enums.ts";

/**
 * 支持度初判 / 回答忠实度模型结构化输出契约（REQ-M4-001 F-10 / F-12 / AC-11 / AC-13、计划 v3.1 §3.4）。
 *
 * 所有对象 `.strict()`（拒绝未知字段）；输出不合 schema / 覆盖规则 → 题项 `failed`
 * （`errorCode="INVALID_RESPONSE"`、`failureReason="model_output_invalid"`），
 * 不默认任何支持度 / grounded 标签、不写半成品评测结果。
 *
 * 覆盖规则需知道当前题的引用对数量 / 断言列表，因此由工厂函数生成带覆盖校验的 schema：
 * - `createSupportJudgeOutputSchema(expectedPairCount)`：`citationPairIndex` 覆盖 `0..N-1` 恰一次，
 *   缺项 / 多项 / 重复 / 越界均非法；
 * - `createFaithfulnessOutputSchema(assertions)`：`assertionIndex` 覆盖 `0..M-1` 恰一次；
 *   `grounded=true` ⇒ `supportingCitationIds` 非空且 ⊆ 该断言引用编号集合；
 *   `grounded=false` ⇒ `supportingCitationIds` 为空。
 */

const nonEmptyTextSchema = z.string().trim().min(1);

export const supportJudgeResultItemSchema = z
  .object({
    citationPairIndex: z.number().int().min(0),
    supportLevel: supportLevelSchema,
    reason: nonEmptyTextSchema,
  })
  .strict();
export type SupportJudgeResultItem = z.infer<typeof supportJudgeResultItemSchema>;

export const supportJudgeOutputSchema = z
  .object({
    results: z.array(supportJudgeResultItemSchema),
  })
  .strict()
  .superRefine((output, ctx) => {
    const seen = new Set<number>();
    output.results.forEach((item, index) => {
      if (seen.has(item.citationPairIndex)) {
        ctx.addIssue({
          code: "custom",
          path: ["results", index, "citationPairIndex"],
          message: "citationPairIndex must not be duplicated",
        });
      }
      seen.add(item.citationPairIndex);
    });
  });
export type SupportJudgeOutput = z.infer<typeof supportJudgeOutputSchema>;

/**
 * 生成带「覆盖 `0..expectedPairCount-1` 恰一次」校验的支持度输出 schema。
 * 依赖基础 schema 已保证索引唯一：索引均 `< N` 且条数 `=== N` 即覆盖 `0..N-1`。
 */
export function createSupportJudgeOutputSchema(expectedPairCount: number) {
  return supportJudgeOutputSchema.superRefine((output, ctx) => {
    output.results.forEach((item, index) => {
      if (item.citationPairIndex >= expectedPairCount) {
        ctx.addIssue({
          code: "custom",
          path: ["results", index, "citationPairIndex"],
          message: "citationPairIndex must be < expectedPairCount",
        });
      }
    });
    if (output.results.length !== expectedPairCount) {
      ctx.addIssue({
        code: "custom",
        path: ["results"],
        message: "results must cover each citation pair exactly once",
      });
    }
  });
}

export interface FaithfulnessSupportFields {
  grounded: boolean;
  supportingCitationIds: readonly string[];
}

/**
 * 断言 grounded 与支撑引用编号关系（模型输出与落库忠实度结果共用）：
 * - `supportingCitationIds` 不重复；
 * - `grounded=true` ⇒ 非空；`grounded=false` ⇒ 为空；
 * - 提供 `allowedCitationIds` 时 `supportingCitationIds ⊆ allowedCitationIds`。
 */
export function addFaithfulnessSupportIssues(
  value: FaithfulnessSupportFields,
  ctx: z.RefinementCtx,
  options: {
    basePath?: readonly (string | number)[];
    allowedCitationIds?: ReadonlySet<string>;
  } = {},
): void {
  const basePath = options.basePath ?? [];
  if (new Set(value.supportingCitationIds).size !== value.supportingCitationIds.length) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "supportingCitationIds"],
      message: "supportingCitationIds must be unique",
    });
  }
  if (value.grounded) {
    if (value.supportingCitationIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: [...basePath, "supportingCitationIds"],
        message: "supportingCitationIds must be non-empty when grounded=true",
      });
    }
    if (
      options.allowedCitationIds !== undefined &&
      value.supportingCitationIds.some((id) => !options.allowedCitationIds?.has(id))
    ) {
      ctx.addIssue({
        code: "custom",
        path: [...basePath, "supportingCitationIds"],
        message: "supportingCitationIds must be a subset of the assertion citationIds",
      });
    }
  } else if (value.supportingCitationIds.length > 0) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "supportingCitationIds"],
      message: "supportingCitationIds must be empty when grounded=false",
    });
  }
}

export const faithfulnessResultItemSchema = z
  .object({
    assertionIndex: z.number().int().min(0),
    grounded: z.boolean(),
    supportingCitationIds: z.array(nonEmptyTextSchema),
  })
  .strict()
  .superRefine((item, ctx) => {
    addFaithfulnessSupportIssues(item, ctx);
  });
export type FaithfulnessResultItem = z.infer<typeof faithfulnessResultItemSchema>;

export const faithfulnessOutputSchema = z
  .object({
    results: z.array(faithfulnessResultItemSchema),
  })
  .strict()
  .superRefine((output, ctx) => {
    const seen = new Set<number>();
    output.results.forEach((item, index) => {
      if (seen.has(item.assertionIndex)) {
        ctx.addIssue({
          code: "custom",
          path: ["results", index, "assertionIndex"],
          message: "assertionIndex must not be duplicated",
        });
      }
      seen.add(item.assertionIndex);
    });
  });
export type FaithfulnessOutput = z.infer<typeof faithfulnessOutputSchema>;

export interface FaithfulnessAssertionCitationSet {
  citationIds: readonly string[];
}

/** 生成带断言覆盖 + 支撑引用编号白名单校验的忠实度输出 schema（预计算各断言引用集合）。 */
export function createFaithfulnessOutputSchema(
  assertions: readonly FaithfulnessAssertionCitationSet[],
) {
  const allowedByAssertion = assertions.map((assertion) => new Set(assertion.citationIds));
  return faithfulnessOutputSchema.superRefine((output, ctx) => {
    output.results.forEach((item, index) => {
      const allowed = allowedByAssertion[item.assertionIndex];
      if (allowed === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["results", index, "assertionIndex"],
          message: "assertionIndex must be < assertions.length",
        });
        return;
      }
      if (item.supportingCitationIds.some((id) => !allowed.has(id))) {
        ctx.addIssue({
          code: "custom",
          path: ["results", index, "supportingCitationIds"],
          message: "supportingCitationIds must be a subset of the assertion citationIds",
        });
      }
    });
    if (output.results.length !== assertions.length) {
      ctx.addIssue({
        code: "custom",
        path: ["results"],
        message: "results must cover each assertion exactly once",
      });
    }
  });
}
