import { z } from "zod";

import { QA_QUESTION_MAX_LENGTH } from "../api/qa.ts";
import { addDuplicateGoldEvidenceIssues, goldEvidenceSchema } from "./gold-evidence.ts";

/**
 * 评测题项契约（FOMA-36 / REQ-M6-001 v3 F-03；计划 v3.1）。
 *
 * - `itemId`：非空可打印可见 ASCII（0x21–0x7E）、≤ 64 字符，版本内唯一（唯一性由服务层 / DB 约束校验）；
 * - `itemOrder`：题项在版本内的稳定正整数顺序（落库列 `eval_item.item_order`，`NOT NULL` +
 *   `unique(dataset_version_id, item_order)`）。**输入可省略**（CSV 按物理数据行序 / JSON 按数组序 /
 *   手工录入追加 `max+1` 由服务端生成 1..N；显式提供须为正整数且版本内不重复）；**持久化与响应中必填**。
 *   复制草稿保持相对顺序并重排 1..N；发布后不可变。
 * - `handoutVersionId` 必填（uuid）；`question` trim 后非空且 ≤ `QA_QUESTION_MAX_LENGTH`（2000）；
 * - `questionType` 六值枚举；`referenceAnswer` trim 后非空；`goldEvidence[]` 每条合法且
 *   `handoutVersionId` 等于题项值、同题不重复；
 * - `not_covered_by_handout` 允许 0 条金标证据，其余五类至少 1 条；
 * - 未知字段拒绝（`.strict()`；出现 `chunkId` 等字段直接拒绝）。
 */

export const QUESTION_TYPES = [
  "factual_query",
  "concept_definition",
  "process_explanation",
  "comparative_analysis",
  "cross_chapter_synthesis",
  "not_covered_by_handout",
] as const;
export const questionTypeSchema = z.enum(QUESTION_TYPES);
export type QuestionType = z.infer<typeof questionTypeSchema>;

export const ITEM_ID_MAX_LENGTH = 64;
/** 可打印可见 ASCII（不含空白），1–64 字符。 */
export const ITEM_ID_PATTERN = /^[\x21-\x7e]{1,64}$/;
export const itemIdSchema = z.string().regex(ITEM_ID_PATTERN, {
  message: "itemId 必须为 1–64 位可打印 ASCII 字符（不含空白）",
});

/** 题项稳定顺序（版本内正整数，从 1 起；唯一性 / 连续性由服务层与 DB 约束保证）。 */
export const itemOrderSchema = z.number().int().min(1);
export type ItemOrder = z.infer<typeof itemOrderSchema>;

export const evalItemBaseFields = {
  itemId: itemIdSchema,
  handoutVersionId: z.string().uuid(),
  question: z.string().trim().min(1).max(QA_QUESTION_MAX_LENGTH),
  questionType: questionTypeSchema,
  referenceAnswer: z.string().trim().min(1),
  goldEvidence: z.array(goldEvidenceSchema),
} as const;

/** 响应 / 持久化题项字段（`itemOrder` 必填）。 */
export const evalItemFields = {
  ...evalItemBaseFields,
  itemOrder: itemOrderSchema,
} as const;

export function addEvalItemRuleIssues(
  item: {
    handoutVersionId: string;
    questionType: QuestionType;
    goldEvidence: readonly {
      handoutVersionId: string;
      contentHash: string;
      page: number | null;
      charStart: number;
      charEnd: number;
      quote: string;
    }[];
  },
  ctx: z.RefinementCtx,
  basePath: readonly (string | number)[] = [],
): void {
  item.goldEvidence.forEach((evidence, index) => {
    if (evidence.handoutVersionId !== item.handoutVersionId) {
      ctx.addIssue({
        code: "custom",
        path: [...basePath, "goldEvidence", index, "handoutVersionId"],
        message: "金标证据 handoutVersionId 必须等于题项 handoutVersionId",
      });
    }
  });
  if (item.questionType !== "not_covered_by_handout" && item.goldEvidence.length === 0) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "goldEvidence"],
      message: `questionType=${item.questionType} 时至少 1 条金标证据`,
    });
  }
}

/** 题项全部业务规则（金标讲义版本一致 / 非未覆盖至少 1 条 / 金标不重复），各 schema 复用。 */
export function refineEvalItem(
  item: Parameters<typeof addEvalItemRuleIssues>[0] & {
    goldEvidence: Parameters<typeof addDuplicateGoldEvidenceIssues>[0];
  },
  ctx: z.RefinementCtx,
): void {
  addEvalItemRuleIssues(item, ctx);
  addDuplicateGoldEvidenceIssues(item.goldEvidence, ctx, ["goldEvidence"]);
}

/** 题项写入入参（新增 / 修改 / JSON 模板元素）：`itemOrder` 可省略，由服务端按顺序生成。 */
export const evalItemInputSchema = z
  .object({
    ...evalItemBaseFields,
    itemOrder: itemOrderSchema.optional(),
  })
  .strict()
  .superRefine(refineEvalItem);
export type EvalItemInput = z.infer<typeof evalItemInputSchema>;

/** 题项持久化 / 响应（`itemOrder` 必填）。 */
export const evalItemSchema = z.object(evalItemFields).strict().superRefine(refineEvalItem);
export type EvalItem = z.infer<typeof evalItemSchema>;
