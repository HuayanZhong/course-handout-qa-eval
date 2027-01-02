import { z } from "zod";

import { errorTypeSchema } from "../api/enums.ts";
import { itemIdSchema as evaluationItemIdSchema } from "../dataset/item.ts";
import { outcomeSchema } from "../errors/outcome.ts";
import { evaluationVersionsSchema } from "./batch.ts";
import { evaluationItemFailureReasonSchema } from "./enums.ts";
import { evaluationMetricComponentsSchema, evaluationModelCallCountsSchema } from "./result.ts";

/**
 * 评估阶段业务 trace payload 契约（`biz_trace.payload`；REQ-M4-001 F-23 / AC-23、计划 v3.1 M3）。
 *
 * - 成功：与 `evaluation_item_result` + `evaluation_batch_validation_record` **同一 RLS 事务**写入
 *   `biz_trace`（失败回滚 → 恰好一次；幂等重试不重复）；**独立新 uuid `request_id`**（不使用重放
 *   尝试的 `requestId`，重放 trace 由 `QaService` 写）；
 * - 失败：每次尝试失败**各写一行**（独立新 uuid `request_id`，`qa_record_id` 可空关联当次重放记录）；
 * - `payload` strict 白名单：**不含**问题 / 答案 / 引用原文 / 片段文本 / 标准答案 / 提示词 /
 *   模型原始响应 / 密钥；`replayRequestId` 仅作数据字段；
 * - `biz_trace.error_code` 只写既有允许码或 `null`（3 个新 404 领域码不入）。
 */

const countSchema = z.number().int().min(0);

/** 脱敏摘要：仅计数 / outcome / 错误类型枚举（不含任何原文）。 */
export const evaluationTraceSummarySchema = z
  .object({
    outcome: outcomeSchema.nullable(),
    components: evaluationMetricComponentsSchema,
    errorTypes: z.array(errorTypeSchema),
    refusalCorrect: z.boolean(),
  })
  .strict()
  .superRefine((summary, ctx) => {
    if (new Set(summary.errorTypes).size !== summary.errorTypes.length) {
      ctx.addIssue({ code: "custom", path: ["errorTypes"], message: "errorTypes must be unique" });
    }
    if (summary.outcome === null) {
      if (summary.components.pairCount !== 0 || summary.components.assertionCount !== 0) {
        ctx.addIssue({
          code: "custom",
          path: ["components"],
          message: "failed evaluation trace must not carry citation pairs or assertions",
        });
      }
      if (summary.errorTypes.length !== 0) {
        ctx.addIssue({
          code: "custom",
          path: ["errorTypes"],
          message: "failed evaluation trace must not carry errorTypes",
        });
      }
      if (summary.refusalCorrect) {
        ctx.addIssue({
          code: "custom",
          path: ["refusalCorrect"],
          message: "failed evaluation trace must have refusalCorrect=false",
        });
      }
      return;
    }
    const pairOrAssertionCount = summary.components.pairCount + summary.components.assertionCount;
    if (summary.outcome === "answered") {
      if (summary.components.pairCount === 0 || summary.components.assertionCount === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["components"],
          message: "answered evaluation trace requires at least one pair and one assertion",
        });
      }
    } else if (pairOrAssertionCount !== 0) {
      ctx.addIssue({
        code: "custom",
        path: ["components"],
        message: `outcome=${summary.outcome} must not carry citation pairs or assertions`,
      });
    }
    const expectedRefusalCorrect =
      summary.components.notCoveredQuestion && summary.outcome !== "answered";
    if (summary.refusalCorrect !== expectedRefusalCorrect) {
      ctx.addIssue({
        code: "custom",
        path: ["refusalCorrect"],
        message: "refusalCorrect must equal (notCoveredQuestion && outcome !== answered)",
      });
    }
  });
export type EvaluationTraceSummary = z.infer<typeof evaluationTraceSummarySchema>;

export const evaluationTracePayloadSchema = z
  .object({
    stage: z.literal("evaluation"),
    batchId: z.string().uuid(),
    itemId: evaluationItemIdSchema,
    attempt: z.number().int().min(1),
    versions: evaluationVersionsSchema,
    durationMs: countSchema,
    modelCallCounts: evaluationModelCallCountsSchema,
    summary: evaluationTraceSummarySchema,
    replayRequestId: z.string().uuid().optional(),
    failureReason: evaluationItemFailureReasonSchema.optional(),
  })
  .strict()
  .superRefine((payload, ctx) => {
    if (payload.summary.outcome !== null) {
      const answered = payload.summary.outcome === "answered";
      const expectedJudgeCalls = answered ? 1 : 0;
      if (payload.modelCallCounts.supportJudge !== expectedJudgeCalls) {
        ctx.addIssue({
          code: "custom",
          path: ["modelCallCounts", "supportJudge"],
          message: "supportJudge calls must be 1 for answered items and 0 otherwise",
        });
      }
      if (payload.modelCallCounts.faithfulness !== expectedJudgeCalls) {
        ctx.addIssue({
          code: "custom",
          path: ["modelCallCounts", "faithfulness"],
          message: "faithfulness calls must be 1 for answered items and 0 otherwise",
        });
      }
      if (payload.summary.outcome === "no_retrieval") {
        if (payload.modelCallCounts.generation !== 0) {
          ctx.addIssue({
            code: "custom",
            path: ["modelCallCounts", "generation"],
            message: "no_retrieval outcome requires generation call count 0",
          });
        }
      } else if (payload.modelCallCounts.generation < 1 || payload.modelCallCounts.generation > 2) {
        ctx.addIssue({
          code: "custom",
          path: ["modelCallCounts", "generation"],
          message: "generation call count must be 1 or 2 for non-no_retrieval outcomes",
        });
      }
    }
    if (payload.summary.outcome === null) {
      if (payload.failureReason === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["failureReason"],
          message: "failed evaluation trace requires failureReason",
        });
      }
    } else if (payload.failureReason !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["failureReason"],
        message: "succeeded evaluation trace must not carry failureReason",
      });
    }
  });
export type EvaluationTracePayload = z.infer<typeof evaluationTracePayloadSchema>;
