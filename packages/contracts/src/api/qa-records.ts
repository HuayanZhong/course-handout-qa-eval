import { z } from "zod";

import { citationFailureReasonSchema, errorCodeSchema } from "../errors/codes.ts";
import { outcomeSchema } from "../errors/outcome.ts";
import {
  addAnswerCitationIssues,
  addDuplicateCitationIdIssues,
  addGenerationCountIssues,
  generationCallCountSchema,
  qaCitationSchema,
  qaDroppedSummaryItemSchema,
  regeneratedCountSchema,
} from "./qa.ts";

const finiteNumberSchema = z.number().refine(Number.isFinite, {
  message: "必须是有限数值",
});

const attemptSchema = z.union([z.literal(1), z.literal(2)]);
const timestampSchema = z.string().min(1);

export const qaRecordSourceSchema = z.enum(["online", "replay"]);
export const retrievalChannelSchema = z.enum(["vector", "fts"]);

/** `qa_record.retrieval_result` 的最小子集（完整候选 / 重排明细在 trace）。 */
export const qaRetrievalResultItemSchema = z
  .object({
    chunkId: z.string().min(1),
    rank: z.number().int().positive(),
    score: finiteNumberSchema,
    channels: z.array(retrievalChannelSchema).min(1),
    rrfScore: finiteNumberSchema.optional(),
    compositeScore: finiteNumberSchema.optional(),
  })
  .strict();

const nonBlankStringSchema = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0, { message: "不能为空白" });

function addEvaluationItemIdIssues(
  value: { source: "online" | "replay"; batchId: string | null; evaluationItemId?: string | null },
  ctx: z.RefinementCtx,
): void {
  const evaluationItemId = value.evaluationItemId;
  if (evaluationItemId === undefined || evaluationItemId === null) {
    return;
  }
  if (value.source !== "replay" || value.batchId === null) {
    ctx.addIssue({
      code: "custom",
      path: ["evaluationItemId"],
      message: "evaluationItemId 仅允许在 source=replay 且 batchId 非空时出现",
    });
  }
}

const qaRecordRowFields = {
  workspaceId: z.string().uuid(),
  handoutVersionId: z.string().uuid(),
  configSnapshotId: z.string().uuid(),
  requestId: z.string().uuid(),
  userId: z.string().uuid(),
  question: nonBlankStringSchema,
  source: qaRecordSourceSchema,
  batchId: z.string().uuid().nullable(),
  /**
   * 评测题项 id = **`evaluation_batch_item.id`（批次题项行主键 uuid）**——不是业务 `item_id` text，
   * 也不是模块 6 `eval_item.id`。仅 source="replay" 且 batchId 非空时允许（单向 CHECK 同口径）；
   * PR-E worker 用 claim 到的 `evaluation_batch_item.id` 写入，`findReplayByBatchItem` 按
   * `(batch_id, evaluation_item_id)` 查；在线记录恒为 null / 省略。部分唯一索引归 PR-D 迁移。
   */
  evaluationItemId: z.string().uuid().nullable().optional(),
  retrievalResult: z.array(qaRetrievalResultItemSchema),
  outcome: outcomeSchema,
  answer: z.string().nullable(),
  citations: z.array(qaCitationSchema),
  regeneratedCount: regeneratedCountSchema,
  generationCallCount: generationCallCountSchema,
};

/** 写入 `qa_record` 的入参（`id` / `createdAt` 由数据库生成）；`citations` 持久化 `QaCitation`（含 `claimId`）。 */
export const qaRecordCreateSchema = z
  .object(qaRecordRowFields)
  .strict()
  .superRefine((value, ctx) => {
    addGenerationCountIssues(value, ctx);
    addAnswerCitationIssues(value, ctx);
    addDuplicateCitationIdIssues(value.citations, ctx);
    addEvaluationItemIdIssues(value, ctx);
  });

/**
 * `qa_record` 数据库行 schema（camelCase 映射 DB snake_case）。
 * 对外安全投影见 `api/qa.ts` 的 `QaRecord` / `qaRecordSchema`（不泄露 workspaceId / userId 等内部字段）。
 */
export const qaRecordRowSchema = z
  .object({
    id: z.string().uuid(),
    createdAt: timestampSchema,
    ...qaRecordRowFields,
  })
  .strict()
  .superRefine((value, ctx) => {
    addGenerationCountIssues(value, ctx);
    addAnswerCitationIssues(value, ctx);
    addDuplicateCitationIdIssues(value.citations, ctx);
    addEvaluationItemIdIssues(value, ctx);
  });

export const schemaCheckIssueSchema = z
  .object({
    path: z.string(),
    message: z.string(),
  })
  .strict();

export const validationSchemaCheckSchema = z
  .object({
    attempt: attemptSchema,
    schemaOk: z.boolean(),
    issues: z.array(schemaCheckIssueSchema),
  })
  .strict();

export const validationCitationCheckSchema = z
  .object({
    attempt: attemptSchema,
    index: z.number().int().nonnegative(),
    citationId: z.string().nullable(),
    claimText: z.string().nullable(),
    citationIdInRetrieval: z.boolean(),
    quotedTextLocated: z.boolean(),
    citedPage: z.number().int().positive().nullable(),
    pageMatches: z.boolean(),
    failureReasons: z.array(citationFailureReasonSchema),
    kept: z.boolean(),
  })
  .strict();

const validationRecordFields = {
  workspaceId: z.string().uuid(),
  qaRecordId: z.string().uuid(),
  outcome: outcomeSchema,
  regeneratedCount: regeneratedCountSchema,
  generationCallCount: generationCallCountSchema,
  schemaChecks: z.array(validationSchemaCheckSchema),
  citationChecks: z.array(validationCitationCheckSchema),
  droppedItems: z.array(qaDroppedSummaryItemSchema),
};

export function addValidationRecordIssues(
  value: Omit<z.infer<z.ZodObject<typeof validationRecordFields>>, "droppedItems"> & {
    droppedItems?: readonly z.infer<typeof qaDroppedSummaryItemSchema>[];
  },
  ctx: z.RefinementCtx,
): void {
  const droppedItems = value.droppedItems ?? [];
  addGenerationCountIssues(value, ctx);
  if (value.schemaChecks.length !== value.generationCallCount) {
    ctx.addIssue({
      code: "custom",
      path: ["schemaChecks"],
      message: "schemaChecks 每次生成尝试恰有 1 条",
    });
  }
  if (value.schemaChecks.some((check, index) => check.attempt !== index + 1)) {
    ctx.addIssue({
      code: "custom",
      path: ["schemaChecks"],
      message: "schemaChecks.attempt 必须按 1..generationCallCount 递增",
    });
  }
  if (value.citationChecks.some((check) => check.attempt > value.generationCallCount)) {
    ctx.addIssue({
      code: "custom",
      path: ["citationChecks"],
      message: "citationChecks.attempt 不得超过 generationCallCount",
    });
  }
  const hasKeptCitation = value.citationChecks.some((check) => check.kept);
  if (value.outcome === "answered" && !hasKeptCitation) {
    ctx.addIssue({
      code: "custom",
      path: ["citationChecks"],
      message: "outcome=answered 时至少 1 条 citationChecks.kept=true",
    });
  }
  if (value.outcome !== "answered" && hasKeptCitation) {
    ctx.addIssue({
      code: "custom",
      path: ["citationChecks"],
      message: `outcome=${value.outcome} 时不得存在 kept=true 的引用`,
    });
  }
  if (droppedItems.length > 0 && value.generationCallCount !== 2) {
    ctx.addIssue({
      code: "custom",
      path: ["droppedItems"],
      message: "droppedItems 仅来自 V2 校验，非空时 generationCallCount 必须为 2",
    });
  }
  if (value.outcome === "no_retrieval") {
    if (value.citationChecks.length !== 0) {
      ctx.addIssue({
        code: "custom",
        path: ["citationChecks"],
        message: "outcome=no_retrieval 时 citationChecks 必须为空",
      });
    }
    if (droppedItems.length !== 0) {
      ctx.addIssue({
        code: "custom",
        path: ["droppedItems"],
        message: "outcome=no_retrieval 时 droppedItems 必须为空",
      });
    }
  }
}

/** 写入 `validation_record` 的入参（与 `qa_record` 1—1 同事务写入）。 */
export const validationRecordCreateSchema = z
  .object(validationRecordFields)
  .strict()
  .superRefine((value, ctx) => {
    addValidationRecordIssues(value, ctx);
  });

export const validationRecordSchema = z
  .object({
    id: z.string().uuid(),
    createdAt: timestampSchema,
    ...validationRecordFields,
  })
  .strict()
  .superRefine((value, ctx) => {
    addValidationRecordIssues(value, ctx);
  });

const bizTraceFields = {
  requestId: z.string().uuid(),
  workspaceId: z.string().uuid(),
  userId: z.string().uuid().nullable(),
  qaRecordId: z.string().uuid().nullable(),
  handoutVersionId: z.string().uuid().nullable(),
  configSnapshotId: z.string().uuid().nullable(),
  errorCode: errorCodeSchema.nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  payload: z.record(z.string(), z.unknown()),
};

/** 写入 `biz_trace` 的入参（`id` / `createdAt` 由数据库生成）。 */
export const bizTraceCreateSchema = z.object(bizTraceFields).strict();

export const bizTraceSchema = z
  .object({
    id: z.string().uuid(),
    createdAt: timestampSchema,
    ...bizTraceFields,
  })
  .strict();

export type QaRecordSource = z.infer<typeof qaRecordSourceSchema>;
export type RetrievalChannel = z.infer<typeof retrievalChannelSchema>;
export type QaRetrievalResultItem = z.infer<typeof qaRetrievalResultItemSchema>;
export type QaRecordCreate = z.infer<typeof qaRecordCreateSchema>;
export type QaRecordRow = z.infer<typeof qaRecordRowSchema>;
export type ValidationSchemaCheck = z.infer<typeof validationSchemaCheckSchema>;
export type ValidationCitationCheck = z.infer<typeof validationCitationCheckSchema>;
export type ValidationRecordCreate = z.infer<typeof validationRecordCreateSchema>;
export type ValidationRecord = z.infer<typeof validationRecordSchema>;
export type BizTraceCreate = z.infer<typeof bizTraceCreateSchema>;
export type BizTrace = z.infer<typeof bizTraceSchema>;
