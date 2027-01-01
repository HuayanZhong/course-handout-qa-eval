import { z } from "zod";

/** 结构化输出中的单条结论—引用对（所有对象层 strict）。 */
export const qaModelCitationSchema = z
  .object({
    claimText: z.string().trim().min(1),
    citationId: z.string().trim().min(1),
    quotedText: z.string().trim().min(1),
    citedPage: z.number().int().positive(),
    rationale: z.string().trim().min(1),
  })
  .strict();

/**
 * 模型结构化输出 schema（F-15 / AC-21）。
 * - `notCovered=true` ⇒ `citations` 必须为空（`answer` 可为空串）；
 * - `notCovered=false` ⇒ `answer` trim 后非空且 `citations` 至少 1 条。
 */
export const qaModelOutputSchema = z
  .object({
    answer: z.string(),
    notCovered: z.boolean(),
    citations: z.array(qaModelCitationSchema),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.notCovered) {
      if (value.citations.length > 0) {
        ctx.addIssue({
          code: "custom",
          path: ["citations"],
          message: "notCovered=true 时 citations 必须为空",
        });
      }
      return;
    }
    if (value.answer.trim().length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["answer"],
        message: "notCovered=false 时 answer 必须非空",
      });
    }
    if (value.citations.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["citations"],
        message: "notCovered=false 时 citations 至少 1 条",
      });
    }
  });

export type QaModelCitation = z.infer<typeof qaModelCitationSchema>;
export type QaModelOutput = z.infer<typeof qaModelOutputSchema>;
