import { z } from "zod";

import { citationFailureReasonSchema } from "../errors/codes.ts";
import { outcomeSchema, type Outcome } from "../errors/outcome.ts";

/** 问题长度上限（单一常量：前端不另写字面量）。 */
export const QA_QUESTION_MAX_LENGTH = 2000;

/** 非 `answered` 路径统一展示的用户文案。 */
export const NOT_COVERED_MESSAGE = "讲义未覆盖";

export const regeneratedCountSchema = z.union([z.literal(0), z.literal(1)]);
export const generationCallCountSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);

const isoTimestampSchema = z.string().datetime();

/** `POST /api/qa/ask` 入参（`mode` / `requestId` 不得出现在 HTTP 请求体）。 */
export const qaAskRequestSchema = z
  .object({
    handoutVersionId: z.string().uuid(),
    question: z.string().trim().min(1).max(QA_QUESTION_MAX_LENGTH),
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
export const qaCharRangeSchema = createRangeSchema(0, "chunkCharRange");

/**
 * 引用原文定位范围（相对对应讲义版本 `normalizedBodyText` 的 Unicode 码点偏移，左闭右开；
 * 仅模块 3 能把 `quotedText` 换算到 `normalizedBodyText` 码点时填充；做不出换算则省略，
 * `source:locate` 走 `page + quotedText` 由主进程定位）。
 */
export const qaCitationLocatorSchema = z
  .object({
    page: z.number().int().positive(),
    charStart: z.number().int().min(0),
    charEnd: z.number().int().min(1),
  })
  .strict()
  .superRefine((locator, ctx) => {
    if (locator.charEnd <= locator.charStart) {
      ctx.addIssue({
        code: "custom",
        path: ["charEnd"],
        message: "locator.charEnd 必须大于 charStart",
      });
    }
  });

/**
 * 响应引用条目（结论—引用对）：
 * - `claimId` 必填（服务端稳定生成，模块 4 逐条归因依赖）；
 * - `citationId` = `chunk_id`（唯一片段标识；不再有 `chunkId`，不再有相等断言）；
 * - `chunkCharRange` 仅内部校验 / 回放（相对 chunk 文本的 UTF-16 偏移），禁止用于 `source:locate`；
 * - `locator?` 为相对 `normalizedBodyText` 的 Unicode 码点范围（见上）。
 */
export const qaCitationSchema = z
  .object({
    claimId: z.string().min(1),
    claimText: z.string().min(1),
    citationId: z.string().min(1),
    quotedText: z.string().min(1),
    citedPage: z.number().int().positive(), // 引用起始页；语义随 pageIndexKind
    rationale: z.string().min(1),
    handoutVersionId: z.string().uuid(),
    headingPath: z.array(z.string()),
    pageRange: qaPageRangeSchema, // 跨页展示用；end >= start，起始页 = citedPage
    chunkCharRange: qaCharRangeSchema.optional(),
    locator: qaCitationLocatorSchema.optional(),
  })
  .strict()
  .superRefine((citation, ctx) => {
    if (citation.citedPage !== citation.pageRange.start) {
      ctx.addIssue({
        code: "custom",
        path: ["citedPage"],
        message: "citedPage 必须等于 pageRange.start（引用起始页）",
      });
    }
    if (citation.locator !== undefined && citation.locator.page !== citation.citedPage) {
      ctx.addIssue({
        code: "custom",
        path: ["locator", "page"],
        message: "locator.page 必须等于 citedPage",
      });
    }
  });

export const qaDroppedSummaryItemSchema = z
  .object({
    citationId: z.string().min(1).nullable(),
    reason: citationFailureReasonSchema,
    quotedText: z.string().min(1).optional(),
    citedPage: z.number().int().positive().optional(),
  })
  .strict()
  .superRefine((item, ctx) => {
    if (item.reason === "schema_invalid") {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "schema_invalid 不进 droppedSummary.items（仅 validation_record.schema_checks）",
      });
    }
  });

/** 已删项摘要：只计 V2 校验后删除的结论—引用对；`count === items.length`。 */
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

/** 四种 outcome 与生成 / 重生成计数的共享一致性规则（记录、校验记录共用）。 */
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

/** 同一响应 / 题项内 `citationId` 不重复。 */
export function addDuplicateCitationIdIssues(
  citations: readonly { citationId: string }[],
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  citations.forEach((citation, index) => {
    if (seen.has(citation.citationId)) {
      ctx.addIssue({
        code: "custom",
        path: ["citations", index, "citationId"],
        message: "同一响应内 citationId 不得重复",
      });
    }
    seen.add(citation.citationId);
  });
}

/**
 * `POST /api/qa/ask` 响应（成功与业务降级共用同一结构，含跨字段约束）。
 *
 * - `answered` ⇒ `answer` 非空且 `citations.length ≥ 1`；
 * - 其余三值 ⇒ `answer === null`、`citations.length === 0`、`message === "讲义未覆盖"`；
 * - `no_retrieval` ⇒ `regeneratedCount === 0`；`citation_check_failed` ⇒ `regeneratedCount === 1`；
 * - 非 `answered` 均 **HTTP 200 + `outcome`**（不是错误信封）；`question` 不回显。
 */
export const qaAskResponseSchema = z
  .object({
    requestId: z.string().uuid(),
    qaRecordId: z.string().uuid(),
    createdAt: isoTimestampSchema,
    configSnapshotId: z.string().uuid(),
    outcome: outcomeSchema,
    answer: z.string().nullable(),
    citations: z.array(qaCitationSchema),
    regeneratedCount: regeneratedCountSchema,
    droppedSummary: qaDroppedSummarySchema,
    message: z.string().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    addAnswerCitationIssues(value, ctx);
    addDuplicateCitationIdIssues(value.citations, ctx);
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
    // 未调用生成 / 模型判定未覆盖均不产生 V2 删除项；citation_check_failed 可保留删除项展示（schema_invalid 整答失败时 count=0 亦合法）
    if (
      (value.outcome === "no_retrieval" || value.outcome === "model_judged_not_covered") &&
      value.droppedSummary.count !== 0
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["droppedSummary", "count"],
        message: `outcome=${value.outcome} 时 droppedSummary.count 必须为 0`,
      });
    }
    if (value.droppedSummary.count > 0 && value.regeneratedCount !== 1) {
      ctx.addIssue({
        code: "custom",
        path: ["droppedSummary", "count"],
        message: "droppedSummary 仅计 V2 校验后删除项，count>0 时 regeneratedCount 必须为 1",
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

/** 记录列表默认 / 上限（`GET /api/qa/records?handoutVersionId=&limit=&offset=`）。 */
export const QA_RECORDS_DEFAULT_LIMIT = 20;
export const QA_RECORDS_MAX_LIMIT = 100;

export const qaRecordsQuerySchema = z
  .object({
    handoutVersionId: z.string().uuid(),
    limit: z.number().int().min(1).max(QA_RECORDS_MAX_LIMIT).default(QA_RECORDS_DEFAULT_LIMIT),
    offset: z.number().int().min(0).default(0),
  })
  .strict();

/**
 * 问答记录安全投影（`GET /api/qa/records` 返回项）：
 * 不外泄 `workspaceId` / `userId` / `configSnapshotId` / `retrievalResult` / `source` / `batchId`；
 * 默认只返回 `source = "online"`（`batchId IS NULL`）记录，按 `createdAt` 降序。
 */
export const qaRecordSchema = z
  .object({
    qaRecordId: z.string().uuid(),
    createdAt: z.string().min(1),
    handoutVersionId: z.string().uuid(),
    question: z.string().min(1),
    outcome: outcomeSchema,
    answer: z.string().nullable(),
    citations: z.array(qaCitationSchema),
    regeneratedCount: regeneratedCountSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    addAnswerCitationIssues(value, ctx);
    addDuplicateCitationIdIssues(value.citations, ctx);
  });

/** `GET /api/qa/records` 响应。 */
export const qaRecordsResponseSchema = z.object({
  records: z.array(qaRecordSchema),
});

export type QaAskRequest = z.infer<typeof qaAskRequestSchema>;
export type QaCitation = z.infer<typeof qaCitationSchema>;
export type QaDroppedSummaryItem = z.infer<typeof qaDroppedSummaryItemSchema>;
export type QaDroppedSummary = z.infer<typeof qaDroppedSummarySchema>;
export type QaAskResponse = z.infer<typeof qaAskResponseSchema>;
export type QaRecord = z.infer<typeof qaRecordSchema>;
export type QaRecordsQuery = z.infer<typeof qaRecordsQuerySchema>;
export type QaRecordsResponse = z.infer<typeof qaRecordsResponseSchema>;
