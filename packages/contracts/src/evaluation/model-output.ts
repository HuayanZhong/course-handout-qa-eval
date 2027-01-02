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

/** 生成带「覆盖 `0..expectedPairCount-1` 恰一次」校验的支持度输出 schema。 */
export function createSupportJudgeOutputSchema(expectedPairCount: number) {
  return supportJudgeOutputSchema.superRefine((output, ctx) => {
    const seen = new Set<number>();
    output.results.forEach((item, index) => {
      if (item.citationPairIndex >= expectedPairCount) {
        ctx.addIssue({
          code: "custom",
          path: ["results", index, "citationPairIndex"],
          message: "citationPairIndex must be < expectedPairCount",
        });
      }
      seen.add(item.citationPairIndex);
    });
    for (let index = 0; index < expectedPairCount; index += 1) {
      if (!seen.has(index)) {
        ctx.addIssue({
          code: "custom",
          path: ["results"],
          message: `missing citationPairIndex ${index}`,
        });
      }
    }
    if (output.results.length !== expectedPairCount) {
      ctx.addIssue({
        code: "custom",
        path: ["results"],
        message: "results must cover each citation pair exactly once",
      });
    }
  });
}

export const faithfulnessResultItemSchema = z
  .object({
    assertionIndex: z.number().int().min(0),
    grounded: z.boolean(),
    supportingCitationIds: z.array(nonEmptyTextSchema),
  })
  .strict()
  .superRefine((item, ctx) => {
    if (new Set(item.supportingCitationIds).size !== item.supportingCitationIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["supportingCitationIds"],
        message: "supportingCitationIds must be unique",
      });
    }
    if (item.grounded) {
      if (item.supportingCitationIds.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["supportingCitationIds"],
          message: "supportingCitationIds must be non-empty when grounded=true",
        });
      }
    } else if (item.supportingCitationIds.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["supportingCitationIds"],
        message: "supportingCitationIds must be empty when grounded=false",
      });
    }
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

/** 生成带断言覆盖 + 支撑引用编号白名单校验的忠实度输出 schema。 */
export function createFaithfulnessOutputSchema(
  assertions: readonly FaithfulnessAssertionCitationSet[],
) {
  return faithfulnessOutputSchema.superRefine((output, ctx) => {
    const seen = new Set<number>();
    output.results.forEach((item, index) => {
      const assertion = assertions[item.assertionIndex];
      seen.add(item.assertionIndex);
      if (assertion === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["results", index, "assertionIndex"],
          message: "assertionIndex must be < assertions.length",
        });
        return;
      }
      const allowed = new Set(assertion.citationIds);
      const invalidIds = item.supportingCitationIds.filter((id) => !allowed.has(id));
      if (invalidIds.length > 0) {
        ctx.addIssue({
          code: "custom",
          path: ["results", index, "supportingCitationIds"],
          message: "supportingCitationIds must be a subset of the assertion citationIds",
        });
      }
    });
    for (let index = 0; index < assertions.length; index += 1) {
      if (!seen.has(index)) {
        ctx.addIssue({
          code: "custom",
          path: ["results"],
          message: `missing assertionIndex ${index}`,
        });
      }
    }
    if (output.results.length !== assertions.length) {
      ctx.addIssue({
        code: "custom",
        path: ["results"],
        message: "results must cover each assertion exactly once",
      });
    }
  });
}
