import { z } from "zod";

import { citationFailureReasonSchema, errorCodeSchema } from "../errors/error-codes.ts";
import { outcomeSchema } from "../errors/outcome.ts";
import { qaCitationSchema, qaDroppedSummaryItemSchema } from "./qa.ts";

const finiteNumberSchema = z.number().refine(Number.isFinite, {
  message: "必须是有限数值",
});

const attemptSchema = z.union([z.literal(1), z.literal(2)]);
const regeneratedCountSchema = z.union([z.literal(0), z.literal(1)]);
const generationCallCountSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);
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

type OutcomeValue = z.infer<typeof outcomeSchema>;
type CountsValue = {
  outcome: OutcomeValue;
  answer: string | null;
  citations: readonly unknown[];
  regeneratedCount: 0 | 1;
  generationCallCount: 0 | 1 | 2;
};

function checkOutcomeConsistency(value: CountsValue, ctx: z.RefinementCtx): void {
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

const qaRecordFields = {
  workspaceId: z.string().uuid(),
  handoutVersionId: z.string().uuid(),
  configSnapshotId: z.string().uuid(),
  requestId: z.string().uuid(),
  userId: z.string().uuid(),
  question: z.string().min(1),
  source: qaRecordSourceSchema,
  batchId: z.string().uuid().nullable(),
  retrievalResult: z.array(qaRetrievalResultItemSchema),
  outcome: outcomeSchema,
  answer: z.string().nullable(),
  citations: z.array(qaCitationSchema),
  regeneratedCount: regeneratedCountSchema,
  generationCallCount: generationCallCountSchema,
};

/** 写入 `qa_record` 的入参（`id` / `createdAt` 由数据库生成）。 */
export const qaRecordCreateSchema = z
  .object(qaRecordFields)
  .strict()
  .superRefine((value, ctx) => {
    checkOutcomeConsistency(value, ctx);
  });

/** `qa_record` 行 schema（camelCase 映射 DB snake_case）。 */
export const qaRecordSchema = z
  .object({
    id: z.string().uuid(),
    createdAt: timestampSchema,
    ...qaRecordFields,
  })
  .strict()
  .superRefine((value, ctx) => {
    checkOutcomeConsistency(value, ctx);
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

function checkValidationConsistency(
  value: {
    outcome: OutcomeValue;
    regeneratedCount: 0 | 1;
    generationCallCount: 0 | 1 | 2;
    schemaChecks: readonly unknown[];
    citationChecks: readonly unknown[];
    droppedItems: readonly unknown[];
  },
  ctx: z.RefinementCtx,
): void {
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
  if (value.schemaChecks.length !== value.generationCallCount) {
    ctx.addIssue({
      code: "custom",
      path: ["schemaChecks"],
      message: "schemaChecks 每次生成尝试恰有 1 条",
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
    if (value.droppedItems.length !== 0) {
      ctx.addIssue({
        code: "custom",
        path: ["droppedItems"],
        message: "outcome=no_retrieval 时 droppedItems 必须为空",
      });
    }
  }
}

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

/** 写入 `validation_record` 的入参（与 `qa_record` 1—1 同事务写入）。 */
export const validationRecordCreateSchema = z
  .object(validationRecordFields)
  .strict()
  .superRefine((value, ctx) => {
    checkValidationConsistency(value, ctx);
  });

export const validationRecordSchema = z
  .object({
    id: z.string().uuid(),
    createdAt: timestampSchema,
    ...validationRecordFields,
  })
  .strict()
  .superRefine((value, ctx) => {
    checkValidationConsistency(value, ctx);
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
export type QaRecord = z.infer<typeof qaRecordSchema>;
export type ValidationSchemaCheck = z.infer<typeof validationSchemaCheckSchema>;
export type ValidationCitationCheck = z.infer<typeof validationCitationCheckSchema>;
export type ValidationRecordCreate = z.infer<typeof validationRecordCreateSchema>;
export type ValidationRecord = z.infer<typeof validationRecordSchema>;
export type BizTraceCreate = z.infer<typeof bizTraceCreateSchema>;
export type BizTrace = z.infer<typeof bizTraceSchema>;
