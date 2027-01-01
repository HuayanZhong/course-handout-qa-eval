import { z } from "zod";

import { citationFailureReasonSchema } from "../errors/error-codes.ts";
import { outcomeSchema, type Outcome } from "../errors/outcome.ts";

/** 非 `answered` 路径统一展示的用户文案。 */
export const NOT_COVERED_MESSAGE = "讲义未覆盖";

export const regeneratedCountSchema = z.union([z.literal(0), z.literal(1)]);
export const generationCallCountSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);

/** `POST /qa/ask` 入参（`mode` / `requestId` 不得出现在 HTTP 请求体）。 */
export const qaAskRequestSchema = z
  .object({
    handoutVersionId: z.string().uuid(),
    question: z.string().trim().min(1).max(2000),
    configSnapshotId: z.string().uuid().optional(),
  })
  .strict();

function createRangeSchema(minimum: number, label: string) {
  return z
    .object({
      start: z.number().int().min(minimum),
      end: z.number().int().min(minimum),
    })
    .strict()
    .refine((range) => range.end >= range.start, {
      message: `${label}.end 不能小于 start`,
      path: ["end"],
    });
}

export const qaPageRangeSchema = createRangeSchema(1, "pageRange");
export const qaCharRangeSchema = createRangeSchema(0, "charRange");

/** 响应引用条目（含定位元数据）；保留项断言 `citationId === chunkId`（C1-3）。 */
export const qaCitationSchema = z
  .object({
    claimText: z.string().min(1),
    citationId: z.string().min(1),
    chunkId: z.string().min(1),
    quotedText: z.string().min(1),
    citedPage: z.number().int().positive(),
    rationale: z.string().min(1),
    handoutVersionId: z.string().uuid(),
    headingPath: z.array(z.string()),
    pageRange: qaPageRangeSchema,
    charRange: qaCharRangeSchema,
  })
  .strict()
  .superRefine((citation, ctx) => {
    if (citation.citationId !== citation.chunkId) {
      ctx.addIssue({
        code: "custom",
        path: ["chunkId"],
        message: "citationId 必须等于 chunkId",
      });
    }
  });

export const qaDroppedSummaryItemSchema = z
  .object({
    citationId: z.string().min(1).nullable(),
    reason: citationFailureReasonSchema,
  })
  .strict();

/** 已删项摘要：只计 V2 校验后删除的结论—引用对。 */
export const qaDroppedSummarySchema = z
  .object({
    count: z.number().int().nonnegative(),
    items: z.array(qaDroppedSummaryItemSchema),
  })
  .strict()
  .superRefine((summary, ctx) => {
    if (summary.count !== summary.items.length) {
      ctx.addIssue({
        code: "custom",
        path: ["count"],
        message: "droppedSummary.count 必须等于 items.length",
      });
    }
  });

export interface OutcomeCountFields {
  outcome: Outcome;
  regeneratedCount: 0 | 1;
  generationCallCount: 0 | 1 | 2;
}

/** 四种 outcome 与生成 / 重生成计数的共享一致性规则（响应、记录、校验记录共用）。 */
export function addGenerationCountIssues(value: OutcomeCountFields, ctx: z.RefinementCtx): void {
  if ((value.outcome === "no_retrieval") !== (value.generationCallCount === 0)) {
    ctx.addIssue({
      code: "custom",
      path: ["generationCallCount"],
      message: "generationCallCount=0 当且仅当 outcome=no_retrieval",
    });
  }
  if ((value.regeneratedCount === 1) !== (value.generationCallCount === 2)) {
    ctx.addIssue({
      code: "custom",
      path: ["regeneratedCount"],
      message: "regeneratedCount=1 当且仅当 generationCallCount=2",
    });
  }
  if (value.outcome === "citation_check_failed" && value.regeneratedCount !== 1) {
    ctx.addIssue({
      code: "custom",
      path: ["regeneratedCount"],
      message: "outcome=citation_check_failed 时 regeneratedCount 必须为 1",
    });
  }
}

export interface OutcomeAnswerFields {
  outcome: Outcome;
  answer: string | null;
  citations: readonly unknown[];
}

/** `answered` 与非 `answered` 的 answer / citations 共享一致性规则（响应与记录共用）。 */
export function addAnswerCitationIssues(value: OutcomeAnswerFields, ctx: z.RefinementCtx): void {
  if (value.outcome === "answered") {
    if (value.answer === null || value.answer.trim().length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["answer"],
        message: "outcome=answered 时 answer 必须非空",
      });
    }
    if (value.citations.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["citations"],
        message: "outcome=answered 时 citations 至少 1 条",
      });
    }
    return;
  }
  if (value.answer !== null) {
    ctx.addIssue({
      code: "custom",
      path: ["answer"],
      message: `outcome=${value.outcome} 时 answer 必须为 null`,
    });
  }
  if (value.citations.length !== 0) {
    ctx.addIssue({
      code: "custom",
      path: ["citations"],
      message: `outcome=${value.outcome} 时 citations 必须为空`,
    });
  }
}

/** `POST /qa/ask` 响应（成功与业务降级共用同一结构，含跨字段约束）。 */
export const qaAskResponseSchema = z
  .object({
    requestId: z.string().uuid(),
    outcome: outcomeSchema,
    configSnapshotId: z.string().uuid(),
    answer: z.string().nullable(),
    citations: z.array(qaCitationSchema),
    regeneratedCount: regeneratedCountSchema,
    droppedSummary: qaDroppedSummarySchema,
    message: z.string().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    addAnswerCitationIssues(value, ctx);
    if (value.outcome !== "answered" && value.message !== NOT_COVERED_MESSAGE) {
      ctx.addIssue({
        code: "custom",
        path: ["message"],
        message: `outcome=${value.outcome} 时 message 必须为「${NOT_COVERED_MESSAGE}」`,
      });
    }
    if (value.outcome === "no_retrieval" && value.regeneratedCount !== 0) {
      ctx.addIssue({
        code: "custom",
        path: ["regeneratedCount"],
        message: "outcome=no_retrieval 时 regeneratedCount 必须为 0",
      });
    }
    if (value.outcome === "citation_check_failed" && value.regeneratedCount !== 1) {
      ctx.addIssue({
        code: "custom",
        path: ["regeneratedCount"],
        message: "outcome=citation_check_failed 时 regeneratedCount 必须为 1",
      });
    }
  });

export type QaAskRequest = z.infer<typeof qaAskRequestSchema>;
export type QaCitation = z.infer<typeof qaCitationSchema>;
export type QaDroppedSummaryItem = z.infer<typeof qaDroppedSummaryItemSchema>;
export type QaDroppedSummary = z.infer<typeof qaDroppedSummarySchema>;
export type QaAskResponse = z.infer<typeof qaAskResponseSchema>;
