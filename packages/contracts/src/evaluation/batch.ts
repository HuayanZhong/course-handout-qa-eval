import { z } from "zod";

import { evaluationConfigSchema } from "../config/evaluation.ts";
import {
  addJudgePromptBindingIssues,
  addPromptBundlePairIssues,
  promptBindingsSchema,
} from "../config/snapshot.ts";
import { splitConfigSchema } from "../config/split.ts";
import { itemIdSchema as evaluationItemIdSchema } from "../dataset/item.ts";
import { isoTimestampSchema, sha256HexSchema } from "../structure/primitives.ts";
import {
  evaluationBatchErrorCodeSchema,
  evaluationBatchFailedStageSchema,
  evaluationBatchFailureReasonSchema,
  evaluationBatchStateSchema,
  evaluationItemErrorCodeSchema,
  evaluationItemFailureReasonSchema,
  evaluationItemStatusSchema,
  EVALUATION_FAILURE_CODE_MAP,
  EVALUATION_LABEL_MAX_LENGTH,
  type EvaluationBatchFailedStage,
  type EvaluationBatchFailureReason,
  type EvaluationBatchState,
  type EvaluationItemErrorCode,
  type EvaluationItemFailureReason,
  type EvaluationItemStatus,
} from "./enums.ts";

/**
 * 评测批次 / 题项 / 版本绑定 / 合法迁移表契约（REQ-M4-001 F-01 / F-03 / F-04 / F-17、计划 v3.1 M4 / M5 与架构师补记）。
 *
 * - 批次列名 `state`、题项列名 `status`；
 * - 计数恒等式与状态约束由 `addEvaluationBatchInvariantIssues` 在 `evaluationBatchSchema` 中强制；
 * - 合法迁移表：`queued→running`、`running→{completed,partially_failed,failed}`、重试重算
 *   `{partially_failed,failed}→{completed,partially_failed,failed}`、`completed` 不可变、
 *   P1 `queued|running→cancelled`；另架构师补记 **`queued→failed` 仅允许**：
 *   `failed_stage="batch_prep"`、`processed_items = succeeded_items = failed_items = 0`、
 *   题项保持 `pending`、`failure_reason` 必填、`error_code` 必填（其余迁移不合法 → `CONFLICT`）。
 * - 准备失败写 `failed` 必须带条件更新 `WHERE state='queued'`（影响 0 行属并发后到者，不得改 `failed`，
 *   只回滚并归档消息；仅影响 1 行时记录失败与终态事件）——由编排层 / 迁移触发器落实，
 *   本契约提供纯函数校验供单测与触发器对照。
 */

const nonEmptyTextSchema = z.string().trim().min(1);

/** `handout_bindings`：`handoutVersionId → { normalizedBodyDigest, structureVersion }`（创建时固化，prep 比对）。 */
export const evaluationHandoutBindingSchema = z
  .object({
    normalizedBodyDigest: sha256HexSchema,
    structureVersion: z.number().int().min(1),
  })
  .strict();
export type EvaluationHandoutBinding = z.infer<typeof evaluationHandoutBindingSchema>;

/** strict：键为 handoutVersionId（uuid），值严格校验（写入 `evaluation_batch.handout_bindings` 前校验）。 */
export const evaluationHandoutBindingsSchema = z
  .record(z.string().uuid(), evaluationHandoutBindingSchema)
  .refine((bindings) => Object.keys(bindings).length > 0, {
    message: "handoutBindings must contain at least one handoutVersionId",
  });
export type EvaluationHandoutBindings = z.infer<typeof evaluationHandoutBindingsSchema>;

/** 批次版本记录中的模型版本分组（模型 / 分词器字段沿用各分组既有字段，不设独立 model 分组）。 */
export const evaluationModelVersionsSchema = z
  .object({
    generationModelVersion: nonEmptyTextSchema,
    supportJudgeModelVersion: nonEmptyTextSchema,
    faithfulnessModelVersion: nonEmptyTextSchema,
    embeddingModelVersion: nonEmptyTextSchema,
    queryRewriteModelVersion: nonEmptyTextSchema.nullable(),
    rerankEnabled: z.boolean(),
    rerankModelVersion: nonEmptyTextSchema.nullable(),
  })
  .strict()
  .superRefine((models, ctx) => {
    if (models.rerankEnabled && models.rerankModelVersion === null) {
      ctx.addIssue({
        code: "custom",
        path: ["rerankModelVersion"],
        message: "rerankEnabled=true 时 rerankModelVersion 必填",
      });
    }
  });
export type EvaluationModelVersions = z.infer<typeof evaluationModelVersionsSchema>;

/**
 * 批次 `versions` 严格版本记录：数据集版本 + 配置快照内容哈希 + 切分（模式 / 参数 / 算法与规则版本）
 * + 模型版本 + 提示词五束（版本 + 哈希）+ 分词器 + 评测配置 9 字段 + `commit: "unknown"`。
 */
export const evaluationVersionsSchema = z
  .object({
    datasetVersionId: z.string().uuid(),
    configContentHash: sha256HexSchema,
    split: splitConfigSchema,
    models: evaluationModelVersionsSchema,
    promptBindings: promptBindingsSchema,
    tokenizerVersion: nonEmptyTextSchema,
    evaluation: evaluationConfigSchema,
    commit: z.literal("unknown"),
  })
  .strict()
  .superRefine((versions, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    addPromptBundlePairIssues(versions.promptBindings, ctx);
    if (versions.models.supportJudgeModelVersion !== versions.evaluation.supportJudgeModelVersion) {
      addIssue(
        ["models", "supportJudgeModelVersion"],
        "models.supportJudgeModelVersion must equal evaluation.supportJudgeModelVersion",
      );
    }
    if (versions.models.faithfulnessModelVersion !== versions.evaluation.faithfulnessModelVersion) {
      addIssue(
        ["models", "faithfulnessModelVersion"],
        "models.faithfulnessModelVersion must equal evaluation.faithfulnessModelVersion",
      );
    }
    addJudgePromptBindingIssues(versions.promptBindings, versions.evaluation, ctx);
    if (
      (versions.promptBindings.queryRewrite !== null) !==
      (versions.models.queryRewriteModelVersion !== null)
    ) {
      addIssue(
        ["models", "queryRewriteModelVersion"],
        "queryRewriteModelVersion 非空当且仅当 promptBindings.queryRewrite 非空",
      );
    }
  });
export type EvaluationVersions = z.infer<typeof evaluationVersionsSchema>;

/** 批次计数与状态公共字段（schema 与纯函数校验共用）。 */
export interface EvaluationBatchInvariantFields {
  state: EvaluationBatchState;
  totalItems: number;
  processedItems: number;
  succeededItems: number;
  failedItems: number;
  errorCode: string | null;
  failureReason: EvaluationBatchFailureReason | null;
  failedStage: EvaluationBatchFailedStage | null;
  startedAt: string | null;
  completedAt: string | null;
}

/**
 * 批次计数 / 状态不变量（DB CHECK + 契约双层；失败后重算终态、prep 失败 `queued→failed` 同口径）：
 * - `processedItems = succeededItems + failedItems`、`0 <= processedItems <= totalItems`；
 * - `queued`：计数全 0、`startedAt = completedAt = null`；
 * - `running`：`startedAt` 非空、`completedAt` 为空；
 * - `completed`：`succeededItems = totalItems`、`failedItems = 0`、`processedItems = totalItems`；
 * - `partially_failed`：全部终态（`processedItems = totalItems`）且成功 / 失败各至少 1；
 * - `failed`：`succeededItems = 0`；prep 失败（`failedStage="batch_prep"`）计数全 0 且
 *   `failureReason` 与 `errorCode` 必填；题项全失败（无 `failedStage`）时 `failedItems = totalItems >= 1`；
 * - `completed` / `partially_failed` / `failed` 终态 `completedAt` 非空；`errorCode` 仅在
 *   prep 失败的 `failed` 批次上允许非空。
 */
export function addEvaluationBatchInvariantIssues(
  value: EvaluationBatchInvariantFields,
  ctx: z.RefinementCtx,
): void {
  const addIssue = (path: (string | number)[], message: string): void => {
    ctx.addIssue({ code: "custom", path, message });
  };
  const { state } = value;
  const prepFailed = state === "failed" && value.failedStage === "batch_prep";

  if (value.processedItems !== value.succeededItems + value.failedItems) {
    addIssue(["processedItems"], "processedItems must equal succeededItems + failedItems");
  }
  if (value.processedItems > value.totalItems) {
    addIssue(["processedItems"], "processedItems must be <= totalItems");
  }

  if (value.failedStage !== null) {
    if (state !== "failed" || value.failedStage !== "batch_prep") {
      addIssue(["failedStage"], "failedStage is only allowed as batch_prep on a failed batch");
    }
    if (value.failureReason === null) {
      addIssue(["failureReason"], "failureReason is required when failedStage is set");
    }
    if (value.errorCode === null) {
      addIssue(["errorCode"], "errorCode is required when failedStage is set");
    }
  }
  if (value.failureReason !== null && value.failedStage !== "batch_prep") {
    addIssue(["failureReason"], "failureReason is only allowed with failedStage=batch_prep");
  }
  if (
    state !== "failed" &&
    (value.errorCode !== null || value.failureReason !== null || value.failedStage !== null)
  ) {
    addIssue(["errorCode"], "non-failed batch must not have errorCode/failureReason/failedStage");
  }

  switch (state) {
    case "queued": {
      if (value.processedItems !== 0 || value.succeededItems !== 0 || value.failedItems !== 0) {
        addIssue(
          ["processedItems"],
          "queued batch must have zero processed/succeeded/failed items",
        );
      }
      if (value.startedAt !== null || value.completedAt !== null) {
        addIssue(["startedAt"], "queued batch must have startedAt and completedAt null");
      }
      break;
    }
    case "running": {
      if (value.startedAt === null) {
        addIssue(["startedAt"], "running batch must have startedAt");
      }
      if (value.completedAt !== null) {
        addIssue(["completedAt"], "running batch must have completedAt null");
      }
      break;
    }
    case "completed": {
      if (value.succeededItems !== value.totalItems || value.failedItems !== 0) {
        addIssue(
          ["succeededItems"],
          "completed batch requires succeededItems = totalItems and failedItems = 0",
        );
      }
      if (value.processedItems !== value.totalItems) {
        addIssue(["processedItems"], "completed batch requires processedItems = totalItems");
      }
      if (value.completedAt === null) {
        addIssue(["completedAt"], "completed batch must have completedAt");
      }
      break;
    }
    case "partially_failed": {
      if (value.processedItems !== value.totalItems) {
        addIssue(["processedItems"], "partially_failed batch requires processedItems = totalItems");
      }
      if (value.succeededItems < 1 || value.failedItems < 1) {
        addIssue(
          ["succeededItems"],
          "partially_failed batch requires at least one succeeded and one failed item",
        );
      }
      if (value.completedAt === null) {
        addIssue(["completedAt"], "partially_failed batch must have completedAt");
      }
      break;
    }
    case "failed": {
      if (value.succeededItems !== 0) {
        addIssue(["succeededItems"], "failed batch requires succeededItems = 0");
      }
      if (value.completedAt === null) {
        addIssue(["completedAt"], "failed batch must have completedAt");
      }
      if (prepFailed) {
        if (value.processedItems !== 0 || value.succeededItems !== 0 || value.failedItems !== 0) {
          addIssue(
            ["processedItems"],
            "prep-failed batch must have processed/succeeded/failed items all 0",
          );
        }
      } else {
        if (value.failedItems !== value.totalItems || value.totalItems < 1) {
          addIssue(
            ["failedItems"],
            "failed batch without batch_prep stage requires all items failed (totalItems >= 1)",
          );
        }
        if (value.failureReason !== null) {
          addIssue(["failureReason"], "failureReason is only allowed for prep-failed batch");
        }
        if (value.errorCode !== null) {
          addIssue(["errorCode"], "errorCode is only allowed for prep-failed batch");
        }
      }
      break;
    }
    case "cancelled": {
      break;
    }
  }
}

function jsonValuesEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) {
    return false;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) => jsonValuesEqual(item, right[index]))
    );
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  return (
    leftKeys.length === Object.keys(rightRecord).length &&
    leftKeys.every(
      (key) =>
        Object.hasOwn(rightRecord, key) && jsonValuesEqual(leftRecord[key], rightRecord[key]),
    )
  );
}

/** 批次绑定列与 `versions` 一致（datasetVersionId / configContentHash / split）。 */
/** 深比较两份 `evaluationVersionsSchema` 记录（键序无关；供详情汇总 ↔ 批次版本全等校验）。 */
export function areEvaluationVersionsEqual(
  left: EvaluationVersions,
  right: EvaluationVersions,
): boolean {
  return jsonValuesEqual(left, right);
}

export function addEvaluationVersionsBindingIssues(
  versions: EvaluationVersions,
  binding: { datasetVersionId: string; configSnapshotHash: string; splitSummary: unknown },
  ctx: z.RefinementCtx,
  basePath: readonly (string | number)[] = ["versions"],
): void {
  if (versions.datasetVersionId !== binding.datasetVersionId) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "datasetVersionId"],
      message: "versions.datasetVersionId must equal datasetVersionId",
    });
  }
  if (versions.configContentHash !== binding.configSnapshotHash) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "configContentHash"],
      message: "versions.configContentHash must equal configSnapshotHash",
    });
  }
  if (!jsonValuesEqual(versions.split, binding.splitSummary)) {
    ctx.addIssue({
      code: "custom",
      path: [...basePath, "split"],
      message: "versions.split must equal splitSummary",
    });
  }
}

/** `evaluation_batch` 行 / DTO 契约（camelCase 映射 DB snake_case）。 */
export const evaluationBatchSchema = z
  .object({
    id: z.string().uuid(), // batchId
    workspaceId: z.string().uuid(),
    datasetVersionId: z.string().uuid(), // 弱引用模块 6
    configSnapshotId: z.string().uuid(), // 弱引用模块 6
    configSnapshotHash: sha256HexSchema,
    experimentId: z.string().uuid().nullable(), // 弱引用模块 6
    label: z.string().trim().min(1).max(EVALUATION_LABEL_MAX_LENGTH).nullable(),
    state: evaluationBatchStateSchema,
    totalItems: z.number().int().min(1),
    processedItems: z.number().int().min(0),
    succeededItems: z.number().int().min(0),
    failedItems: z.number().int().min(0),
    errorCode: evaluationBatchErrorCodeSchema.nullable(),
    failureReason: evaluationBatchFailureReasonSchema.nullable(),
    failedStage: evaluationBatchFailedStageSchema.nullable(),
    splitSummary: splitConfigSchema,
    versions: evaluationVersionsSchema,
    handoutBindings: evaluationHandoutBindingsSchema,
    createdBy: z.string().uuid(),
    createdAt: isoTimestampSchema,
    startedAt: isoTimestampSchema.nullable(),
    completedAt: isoTimestampSchema.nullable(),
    updatedAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((batch, ctx) => {
    addEvaluationBatchInvariantIssues(batch, ctx);
    addEvaluationVersionsBindingIssues(batch.versions, batch, ctx);
  });
export type EvaluationBatch = z.infer<typeof evaluationBatchSchema>;

/** 题项失败字段公共不变量：`status = 'failed' ⇔ errorCode 非空 ∧ failureReason 非空` 且映射一致。 */
export interface EvaluationItemFailureInvariantFields {
  status: EvaluationItemStatus;
  errorCode: EvaluationItemErrorCode | null;
  failureReason: EvaluationItemFailureReason | null;
}

export function addEvaluationItemFailureIssues(
  value: EvaluationItemFailureInvariantFields,
  ctx: z.RefinementCtx,
): void {
  if (value.status === "failed") {
    if (value.errorCode === null || value.failureReason === null) {
      ctx.addIssue({
        code: "custom",
        path: ["failureReason"],
        message: "status=failed 时 errorCode 与 failureReason 必须同时非空",
      });
      return;
    }
    if (EVALUATION_FAILURE_CODE_MAP[value.failureReason] !== value.errorCode) {
      ctx.addIssue({
        code: "custom",
        path: ["errorCode"],
        message: "errorCode must equal EVALUATION_FAILURE_CODE_MAP[failureReason]",
      });
    }
    return;
  }
  if (value.errorCode !== null || value.failureReason !== null) {
    ctx.addIssue({
      code: "custom",
      path: ["failureReason"],
      message: `status=${value.status} 时 errorCode 与 failureReason 必须为 null`,
    });
  }
}

/**
 * `evaluation_batch_item` 行 / DTO 契约（列名 `status`；`request_id` 可空 + 部分唯一索引；
 * 失败重入 `pending` / 人工 `/retry` 时清空错误字段并把 `request_id` 置 `NULL`，下次 claim 生成）。
 */
export const evaluationBatchItemSchema = z
  .object({
    id: z.string().uuid(),
    workspaceId: z.string().uuid(),
    batchId: z.string().uuid(),
    evalItemId: z.string().uuid(), // 弱引用模块 6 eval_item.id（无跨模块 FK）
    itemId: evaluationItemIdSchema, // 评测集业务题项号 text
    itemOrder: z.number().int().min(1),
    status: evaluationItemStatusSchema,
    requestId: z.string().uuid().nullable(),
    attemptCount: z.number().int().min(0),
    errorCode: evaluationItemErrorCodeSchema.nullable(),
    failureReason: evaluationItemFailureReasonSchema.nullable(),
    qaRecordId: z.string().uuid().nullable(),
    validationRecordId: z.string().uuid().nullable(),
    evaluationResultId: z.string().uuid().nullable(),
    lockedAt: isoTimestampSchema.nullable(),
    startedAt: isoTimestampSchema.nullable(),
    completedAt: isoTimestampSchema.nullable(),
    updatedAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((item, ctx) => {
    addEvaluationItemFailureIssues(item, ctx);
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    if (item.status === "pending") {
      if (item.requestId !== null || item.startedAt !== null || item.completedAt !== null) {
        addIssue(["requestId"], "pending item must have requestId / startedAt / completedAt null");
      }
      if (
        item.qaRecordId !== null ||
        item.validationRecordId !== null ||
        item.evaluationResultId !== null
      ) {
        addIssue(
          ["qaRecordId"],
          "pending item must not reference qaRecordId / validationRecordId / evaluationResultId",
        );
      }
    }
    if (item.status === "running") {
      if (item.requestId === null || item.startedAt === null) {
        addIssue(["requestId"], "running item must have requestId and startedAt");
      }
      if (item.completedAt !== null) {
        addIssue(["completedAt"], "running item must have completedAt null");
      }
      if (item.attemptCount < 1) {
        addIssue(["attemptCount"], "running item must have attemptCount >= 1");
      }
      if (
        item.qaRecordId !== null ||
        item.validationRecordId !== null ||
        item.evaluationResultId !== null
      ) {
        addIssue(
          ["qaRecordId"],
          "running item must not reference qaRecordId / validationRecordId / evaluationResultId",
        );
      }
    }
    if (item.status === "succeeded") {
      if (item.requestId === null || item.startedAt === null || item.completedAt === null) {
        addIssue(["requestId"], "succeeded item must have requestId, startedAt and completedAt");
      }
      if (item.attemptCount < 1) {
        addIssue(["attemptCount"], "succeeded item must have attemptCount >= 1");
      }
      if (
        item.qaRecordId === null ||
        item.validationRecordId === null ||
        item.evaluationResultId === null
      ) {
        addIssue(
          ["qaRecordId"],
          "succeeded item must reference qaRecordId / validationRecordId / evaluationResultId",
        );
      }
    }
    if (item.status === "failed") {
      if (item.requestId === null || item.startedAt === null || item.completedAt === null) {
        addIssue(["requestId"], "failed item must have requestId, startedAt and completedAt");
      }
      if (item.attemptCount < 1) {
        addIssue(["attemptCount"], "failed item must have attemptCount >= 1");
      }
      if (
        item.qaRecordId !== null ||
        item.validationRecordId !== null ||
        item.evaluationResultId !== null
      ) {
        addIssue(
          ["evaluationResultId"],
          "failed item must not reference qaRecordId / validationRecordId / evaluationResultId",
        );
      }
    }
  });
export type EvaluationBatchItem = z.infer<typeof evaluationBatchItemSchema>;

/**
 * 批次合法迁移表（`from → to[]`）。重试重算不回到 `running`；`completed` 不可变（无出边）；
 * `queued|running→cancelled` 为 P1（`EVALUATION_BATCH_P1_TRANSITIONS`），其余迁移恒不合法。
 */
export const EVALUATION_BATCH_LEGAL_TRANSITIONS = {
  queued: ["running", "failed", "cancelled"],
  running: ["completed", "partially_failed", "failed", "cancelled"],
  completed: [],
  partially_failed: ["completed", "partially_failed", "failed"],
  failed: ["completed", "partially_failed", "failed"],
  cancelled: [],
} as const satisfies Record<EvaluationBatchState, readonly EvaluationBatchState[]>;

/** P1 取消迁移（`queued|running → cancelled`）。 */
export const EVALUATION_BATCH_P1_TRANSITIONS = [
  { from: "queued", to: "cancelled" },
  { from: "running", to: "cancelled" },
] as const satisfies readonly { from: EvaluationBatchState; to: EvaluationBatchState }[];

export function isP1EvaluationBatchTransition(
  from: EvaluationBatchState,
  to: EvaluationBatchState,
): boolean {
  return EVALUATION_BATCH_P1_TRANSITIONS.some((item) => item.from === from && item.to === to);
}

/** 迁移合法性（不含 `queued → failed` 的上下文约束；完整校验请用 `validateEvaluationBatchTransition`）。 */
export function isLegalEvaluationBatchTransition(
  from: EvaluationBatchState,
  to: EvaluationBatchState,
): boolean {
  return (EVALUATION_BATCH_LEGAL_TRANSITIONS[from] as readonly EvaluationBatchState[]).includes(to);
}

export interface EvaluationBatchTransitionContext {
  processedItems: number;
  succeededItems: number;
  failedItems: number;
  failedStage: EvaluationBatchFailedStage | null;
  failureReason: EvaluationBatchFailureReason | null;
  errorCode: string | null;
  /** 可选：题项是否全部保持 `pending`（`queued → failed` 必须为 `true`）。 */
  allItemsPending?: boolean;
}

export type EvaluationBatchTransitionReasonCode =
  | "ILLEGAL_STATE_TRANSITION"
  | "PREP_FAILED_TRANSITION_INVALID";

export type EvaluationBatchTransitionValidation =
  | { ok: true }
  | {
      ok: false;
      code: "CONFLICT";
      reasonCode: EvaluationBatchTransitionReasonCode;
      message: string;
    };

/**
 * 批次状态迁移校验（纯函数，供状态机单测 / 触发器对照 / 编排层统一调用）：
 * - 非法迁移 → `{ ok:false, code:"CONFLICT", reasonCode:"ILLEGAL_STATE_TRANSITION" }`；
 * - `queued → failed` 仅允许 `failedStage="batch_prep"` 且三项计数全 0、`failureReason` 与
 *   `errorCode` 非空、题项保持 `pending`（提供 `allItemsPending` 时必须为 `true`）；
 * - 其余迁移（`queued→running`、`running→{completed,partially_failed,failed}`、重试重算
 *   `{partially_failed,failed}→{completed,partially_failed,failed}`、P1 `queued|running→cancelled`）合法。
 */
export function validateEvaluationBatchTransition(
  from: EvaluationBatchState,
  to: EvaluationBatchState,
  context: EvaluationBatchTransitionContext,
): EvaluationBatchTransitionValidation {
  if (!isLegalEvaluationBatchTransition(from, to)) {
    return {
      ok: false,
      code: "CONFLICT",
      reasonCode: "ILLEGAL_STATE_TRANSITION",
      message: `illegal evaluation batch transition: ${from} -> ${to}`,
    };
  }
  if (from === "queued" && to === "failed") {
    const invalid =
      context.failedStage !== "batch_prep" ||
      context.processedItems !== 0 ||
      context.succeededItems !== 0 ||
      context.failedItems !== 0 ||
      context.failureReason === null ||
      context.errorCode === null ||
      context.allItemsPending === false;
    if (invalid) {
      return {
        ok: false,
        code: "CONFLICT",
        reasonCode: "PREP_FAILED_TRANSITION_INVALID",
        message:
          "queued -> failed is only allowed for batch_prep failure with zero counts, items pending, failureReason and errorCode set",
      };
    }
  }
  return { ok: true };
}
