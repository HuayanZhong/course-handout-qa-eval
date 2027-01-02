import { describe, expect, it } from "vitest";

import {
  addEvaluationBatchInvariantIssues,
  evaluationBatchChunkSchema,
  evaluationBatchItemSchema,
  evaluationBatchSchema,
  evaluationBatchValidationRecordSchema,
  evaluationHandoutBindingsSchema,
  evaluationVersionsSchema,
  EVALUATION_BATCH_LEGAL_TRANSITIONS,
  EVALUATION_BATCH_P1_TRANSITIONS,
  EVALUATION_FAILURE_CODE_MAP,
  isLegalEvaluationBatchTransition,
  isP1EvaluationBatchTransition,
  validateEvaluationBatchTransition,
} from "../../src/index";
import {
  HASH_E,
  TS,
  uuid,
  validBatch,
  validBatchItem,
  validHandoutBindings,
  validVersions,
} from "./fixtures";

const completedBatch = () =>
  validBatch({
    state: "completed",
    processedItems: 2,
    succeededItems: 2,
    failedItems: 0,
    startedAt: TS,
    completedAt: TS,
  });

const prepFailedContext = {
  processedItems: 0,
  succeededItems: 0,
  failedItems: 0,
  failedStage: "batch_prep" as const,
  failureReason: "prep_failed" as const,
  errorCode: "INTERNAL_ERROR",
};

describe("评测契约钉死名（M1）", () => {
  it("exposes pinned schemas with their key fields (M1)", () => {
    expect(evaluationBatchSchema).toBeDefined();
    expect(evaluationBatchItemSchema).toBeDefined();
    expect(evaluationHandoutBindingsSchema).toBeDefined();
    expect(typeof validateEvaluationBatchTransition).toBe("function");
    expect(Object.keys(evaluationBatchChunkSchema.shape)).toContain("chunkId");
    expect(Object.keys(evaluationBatchValidationRecordSchema.shape)).toContain(
      "validationRecordId",
    );
    expect(Object.keys(evaluationBatchValidationRecordSchema.shape)).not.toContain(
      "onlineValidationRecordId",
    );
    expect(Object.keys(evaluationBatchItemSchema.shape)).toContain("status");
    expect(Object.keys(evaluationBatchSchema.shape)).toContain("state");
  });
});

describe("合法迁移表（含 queued → failed 补记）", () => {
  it("lists exactly the legal transition table", () => {
    expect(EVALUATION_BATCH_LEGAL_TRANSITIONS.queued).toEqual(["running", "failed", "cancelled"]);
    expect(EVALUATION_BATCH_LEGAL_TRANSITIONS.running).toEqual([
      "completed",
      "partially_failed",
      "failed",
      "cancelled",
    ]);
    expect(EVALUATION_BATCH_LEGAL_TRANSITIONS.completed).toEqual([]);
    expect(EVALUATION_BATCH_LEGAL_TRANSITIONS.partially_failed).toEqual([
      "completed",
      "partially_failed",
      "failed",
    ]);
    expect(EVALUATION_BATCH_LEGAL_TRANSITIONS.failed).toEqual([
      "completed",
      "partially_failed",
      "failed",
    ]);
    expect(EVALUATION_BATCH_LEGAL_TRANSITIONS.cancelled).toEqual([]);
    expect(EVALUATION_BATCH_P1_TRANSITIONS).toEqual([
      { from: "queued", to: "cancelled" },
      { from: "running", to: "cancelled" },
    ]);
  });

  it("accepts queued→running, running→terminal, retry recompute and P1 cancel", () => {
    expect(validateEvaluationBatchTransition("queued", "running", prepFailedContext).ok).toBe(true);
    for (const to of ["completed", "partially_failed", "failed"] as const) {
      expect(
        validateEvaluationBatchTransition("running", to, {
          ...prepFailedContext,
          failedStage: null,
          failureReason: null,
          errorCode: null,
          processedItems: 2,
          succeededItems: to === "failed" ? 0 : 2,
          failedItems: to === "failed" ? 2 : 0,
        }).ok,
      ).toBe(true);
    }
    for (const from of ["partially_failed", "failed"] as const) {
      for (const to of ["completed", "partially_failed", "failed"] as const) {
        expect(isLegalEvaluationBatchTransition(from, to)).toBe(true);
      }
      expect(isLegalEvaluationBatchTransition(from, "running")).toBe(false);
    }
    expect(isP1EvaluationBatchTransition("queued", "cancelled")).toBe(true);
    expect(isP1EvaluationBatchTransition("running", "cancelled")).toBe(true);
    expect(isP1EvaluationBatchTransition("completed", "cancelled")).toBe(false);
  });

  it("rejects illegal transitions (completed immutable, queued→completed, etc.)", () => {
    for (const [from, to] of [
      ["completed", "running"],
      ["completed", "partially_failed"],
      ["completed", "failed"],
      ["queued", "completed"],
      ["cancelled", "running"],
      ["failed", "running"],
    ] as const) {
      const result = validateEvaluationBatchTransition(from, to, prepFailedContext);
      expect(result).toMatchObject({
        ok: false,
        code: "CONFLICT",
        reasonCode: "ILLEGAL_STATE_TRANSITION",
      });
    }
  });

  it("allows queued→failed ONLY for batch_prep failure with zero counts and failure fields", () => {
    const ok = validateEvaluationBatchTransition("queued", "failed", prepFailedContext);
    expect(ok).toEqual({ ok: true });
    expect(
      validateEvaluationBatchTransition("queued", "failed", {
        ...prepFailedContext,
        allItemsPending: true,
      }).ok,
    ).toBe(true);

    const invalidContexts = [
      { ...prepFailedContext, failedStage: null },
      { ...prepFailedContext, processedItems: 1 },
      { ...prepFailedContext, succeededItems: 1 },
      { ...prepFailedContext, failedItems: 1 },
      { ...prepFailedContext, failureReason: null },
      { ...prepFailedContext, errorCode: null },
      { ...prepFailedContext, allItemsPending: false },
    ];
    for (const context of invalidContexts) {
      const result = validateEvaluationBatchTransition("queued", "failed", context);
      expect(result).toMatchObject({
        ok: false,
        code: "CONFLICT",
        reasonCode: "PREP_FAILED_TRANSITION_INVALID",
      });
    }
  });
});

describe("evaluationBatchSchema 状态 / 计数 CHECK", () => {
  it("accepts queued / running / completed / partially_failed / failed / prep-failed / cancelled", () => {
    expect(evaluationBatchSchema.parse(validBatch()).state).toBe("queued");
    expect(
      evaluationBatchSchema.parse(
        validBatch({
          state: "running",
          processedItems: 1,
          succeededItems: 1,
          startedAt: TS,
        }),
      ).state,
    ).toBe("running");
    expect(evaluationBatchSchema.parse(completedBatch()).state).toBe("completed");
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({
          state: "partially_failed",
          processedItems: 2,
          succeededItems: 1,
          failedItems: 1,
          startedAt: TS,
          completedAt: TS,
        }),
      ).success,
    ).toBe(true);
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({
          state: "failed",
          processedItems: 2,
          succeededItems: 0,
          failedItems: 2,
          startedAt: TS,
          completedAt: TS,
        }),
      ).success,
    ).toBe(true);
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({
          state: "failed",
          failedStage: "batch_prep",
          failureReason: "prep_failed",
          errorCode: "INTERNAL_ERROR",
          completedAt: TS,
        }),
      ).success,
    ).toBe(true);
    expect(evaluationBatchSchema.safeParse(validBatch({ state: "cancelled" })).success).toBe(true);
  });

  it("rejects count identity violations", () => {
    expect(evaluationBatchSchema.safeParse(completedBatch()).success).toBe(true);
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({
          state: "completed",
          processedItems: 2,
          succeededItems: 1,
          failedItems: 0,
          startedAt: TS,
          completedAt: TS,
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({ totalItems: 1, processedItems: 2, succeededItems: 2 }),
      ).success,
    ).toBe(false);
  });

  it("rejects queued / running with counts or missing timestamps", () => {
    expect(evaluationBatchSchema.safeParse(validBatch({ processedItems: 1 })).success).toBe(false);
    expect(evaluationBatchSchema.safeParse(validBatch({ startedAt: TS })).success).toBe(false);
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({ state: "running", processedItems: 0, succeededItems: 0, startedAt: null }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({
          state: "running",
          processedItems: 0,
          succeededItems: 0,
          startedAt: TS,
          completedAt: TS,
        }),
      ).success,
    ).toBe(false);
  });

  it("enforces terminal state constraints and prep-failure shape", () => {
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({ ...completedBatch(), failedItems: 1, processedItems: 3 }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({
          state: "failed",
          processedItems: 2,
          succeededItems: 1,
          failedItems: 1,
          completedAt: TS,
        }),
      ).success,
    ).toBe(false);
    // prep 失败必须零计数 + failureReason + errorCode
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({
          state: "failed",
          failedStage: "batch_prep",
          failureReason: null,
          errorCode: "INTERNAL_ERROR",
          completedAt: TS,
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({
          state: "failed",
          failedStage: "batch_prep",
          failureReason: "prep_failed",
          errorCode: null,
          completedAt: TS,
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({
          state: "failed",
          failedStage: "batch_prep",
          failureReason: "prep_failed",
          errorCode: "INTERNAL_ERROR",
          processedItems: 1,
          failedItems: 1,
          completedAt: TS,
        }),
      ).success,
    ).toBe(false);
    // failedStage 仅允许出现在 failed 批次
    expect(
      evaluationBatchSchema.safeParse(
        validBatch({ state: "running", startedAt: TS, failedStage: "batch_prep" }),
      ).success,
    ).toBe(false);
  });

  it("direct helper reports issues for inconsistent counts", () => {
    const issues: unknown[] = [];
    const ctx = { addIssue: (issue: unknown) => issues.push(issue) } as never;
    addEvaluationBatchInvariantIssues(
      {
        state: "completed",
        totalItems: 2,
        processedItems: 1,
        succeededItems: 0,
        failedItems: 1,
        errorCode: null,
        failureReason: null,
        failedStage: null,
        startedAt: TS,
        completedAt: TS,
      },
      ctx,
    );
    expect(issues.length).toBeGreaterThan(0);
  });
});

describe("evaluationBatchItemSchema（status / 失败映射 / requestId）", () => {
  it("accepts pending / running / succeeded / failed states", () => {
    expect(evaluationBatchItemSchema.parse(validBatchItem()).status).toBe("pending");
    expect(
      evaluationBatchItemSchema.safeParse(
        validBatchItem({
          status: "running",
          requestId: uuid(99),
          attemptCount: 1,
          startedAt: TS,
        }),
      ).success,
    ).toBe(true);
    expect(
      evaluationBatchItemSchema.safeParse(
        validBatchItem({
          status: "succeeded",
          requestId: uuid(99),
          attemptCount: 1,
          startedAt: TS,
          completedAt: TS,
          qaRecordId: uuid(51),
          validationRecordId: uuid(52),
          evaluationResultId: uuid(50),
        }),
      ).success,
    ).toBe(true);
    expect(
      evaluationBatchItemSchema.safeParse(
        validBatchItem({
          status: "failed",
          requestId: uuid(99),
          attemptCount: 3,
          startedAt: TS,
          completedAt: TS,
          errorCode: "INTERNAL_ERROR",
          failureReason: "internal_error",
        }),
      ).success,
    ).toBe(true);
  });

  it("enforces status=failed iff errorCode and failureReason are both set and mapped", () => {
    const failedBase = {
      status: "failed",
      requestId: uuid(99),
      attemptCount: 1,
      startedAt: TS,
      completedAt: TS,
    };
    expect(
      evaluationBatchItemSchema.safeParse({
        ...validBatchItem(failedBase),
        errorCode: null,
        failureReason: null,
      }).success,
    ).toBe(false);
    expect(
      evaluationBatchItemSchema.safeParse({
        ...validBatchItem(failedBase),
        errorCode: "MODEL_TIMEOUT",
        failureReason: null,
      }).success,
    ).toBe(false);
    expect(
      evaluationBatchItemSchema.safeParse({
        ...validBatchItem(failedBase),
        errorCode: "MODEL_TIMEOUT",
        failureReason: "model_unavailable",
      }).success,
    ).toBe(false);
    expect(EVALUATION_FAILURE_CODE_MAP).toEqual({
      model_output_invalid: "INVALID_RESPONSE",
      model_unavailable: "MODEL_UNAVAILABLE",
      model_timeout: "MODEL_TIMEOUT",
      rate_limited: "RATE_LIMITED",
      internal_error: "INTERNAL_ERROR",
    });
    // failed 必须已开始（startedAt 非空）
    expect(
      evaluationBatchItemSchema.safeParse({
        ...validBatchItem({ ...failedBase, startedAt: null }),
        errorCode: "INTERNAL_ERROR",
        failureReason: "internal_error",
      }).success,
    ).toBe(false);
    // 非 failed 状态不得残留错误字段
    expect(
      evaluationBatchItemSchema.safeParse(
        validBatchItem({ errorCode: "MODEL_TIMEOUT", failureReason: "model_timeout" }),
      ).success,
    ).toBe(false);
  });

  it("enforces pending clears requestId and retry resets attemptCount is preserved", () => {
    expect(
      evaluationBatchItemSchema.safeParse(validBatchItem({ requestId: uuid(99) })).success,
    ).toBe(false);
    // running 不得引用结果 / 记录 id
    expect(
      evaluationBatchItemSchema.safeParse(
        validBatchItem({
          status: "running",
          requestId: uuid(99),
          attemptCount: 1,
          startedAt: TS,
          qaRecordId: uuid(51),
        }),
      ).success,
    ).toBe(false);
    // 人工 /retry 重入 pending：attempt_count 保留、request_id / started_at 清空
    expect(
      evaluationBatchItemSchema.safeParse(validBatchItem({ status: "pending", attemptCount: 3 }))
        .success,
    ).toBe(true);
    expect(
      evaluationBatchItemSchema.safeParse(
        validBatchItem({ status: "pending", attemptCount: 3, startedAt: TS, requestId: uuid(99) }),
      ).success,
    ).toBe(false);
  });
});

describe("evaluationHandoutBindingsSchema / evaluationVersionsSchema", () => {
  it("validates strict handout bindings map", () => {
    expect(evaluationHandoutBindingsSchema.parse(validHandoutBindings())).toBeTruthy();
    expect(evaluationHandoutBindingsSchema.safeParse({}).success).toBe(false);
    expect(
      evaluationHandoutBindingsSchema.safeParse({
        [uuid(20)]: { normalizedBodyDigest: HASH_E, structureVersion: 1, extra: true },
      }).success,
    ).toBe(false);
    expect(
      evaluationHandoutBindingsSchema.safeParse({
        [uuid(20)]: { normalizedBodyDigest: "not-a-hash", structureVersion: 1 },
      }).success,
    ).toBe(false);
  });

  it("validates strict version record and cross-field consistency", () => {
    expect(evaluationVersionsSchema.parse(validVersions()).commit).toBe("unknown");
    expect(
      evaluationVersionsSchema.safeParse({
        ...validVersions(),
        models: {
          ...(validVersions().models as Record<string, unknown>),
          supportJudgeModelVersion: "other-model",
        },
      }).success,
    ).toBe(false);
    expect(
      evaluationVersionsSchema.safeParse({
        ...validVersions(),
        promptBindings: {
          ...(validVersions().promptBindings as Record<string, unknown>),
          supportJudge: { version: "supportJudge/v2", contentHash: HASH_E },
        },
      }).success,
    ).toBe(false);
    expect(
      evaluationVersionsSchema.safeParse({ ...validVersions(), commit: "abc123" }).success,
    ).toBe(false);
    expect(
      evaluationVersionsSchema.safeParse({
        ...validVersions(),
        promptBindings: {
          ...(validVersions().promptBindings as Record<string, unknown>),
          qa: { version: "qa/v2", contentHash: HASH_E },
        },
      }).success,
    ).toBe(false);
  });
});
