import { describe, expect, it } from "vitest";

import {
  evalBatchSummarySchema,
  evaluationBatchCreateRequestSchema,
  evaluationBatchCreateResponseSchema,
  evaluationBatchDetailSchema,
  evaluationBatchListQuerySchema,
  evaluationBatchListItemSchema,
  evaluationBatchProgressPayloadSchema,
  evaluationBatchResultItemSchema,
  evaluationBatchResultsQuerySchema,
  evaluationBatchRetryRequestSchema,
  EVALUATION_PAGE_DEFAULT_LIMIT,
  EVALUATION_PROGRESS_EVENT,
  evaluationProgressTopic,
} from "../../src/index";
import {
  HASH_D,
  TS,
  uuid,
  validBatchItem,
  validHandoutBindings,
  validItemResult,
  validProgressPayload,
  validSplitStructureAware,
  validSummary,
  validVersions,
} from "./fixtures";

const validDetail = (overrides: Record<string, unknown> = {}) => ({
  batchId: uuid(10),
  datasetVersionId: uuid(1),
  configSnapshotId: uuid(2),
  configSnapshotHash: HASH_D,
  experimentId: null,
  label: "对比实验 1",
  state: "completed",
  totalItems: 1,
  processedItems: 1,
  succeededItems: 1,
  failedItems: 0,
  estimatedRemaining: 0,
  errorCode: null,
  failureReason: null,
  failedStage: null,
  splitSummary: validSplitStructureAware(),
  versions: validVersions(),
  handoutBindings: validHandoutBindings(),
  summary: validSummary(),
  createdAt: TS,
  startedAt: TS,
  completedAt: TS,
  updatedAt: TS,
  ...overrides,
});

describe("POST /evaluation/batches 契约", () => {
  it("accepts strict create request and rejects self-reported / config-override fields", () => {
    expect(
      evaluationBatchCreateRequestSchema.parse({
        datasetVersionId: uuid(1),
        configSnapshotId: uuid(2),
      }),
    ).toBeTruthy();
    expect(
      evaluationBatchCreateRequestSchema.safeParse({
        datasetVersionId: uuid(1),
        configSnapshotId: uuid(2),
        experimentId: uuid(3),
        label: "基线",
      }).success,
    ).toBe(true);
    for (const extra of [
      { workspaceId: uuid(11) },
      { userId: uuid(12) },
      { source: "replay" },
      { requestId: uuid(13) },
      { config: {} },
      { unknownField: true },
      { label: "x".repeat(121) },
      { label: "   " },
    ]) {
      expect(
        evaluationBatchCreateRequestSchema.safeParse({
          datasetVersionId: uuid(1),
          configSnapshotId: uuid(2),
          ...extra,
        }).success,
      ).toBe(false);
    }
  });

  it("accepts create response with state=queued and no datasetId", () => {
    const response = {
      requestId: uuid(90),
      batchId: uuid(10),
      state: "queued",
      datasetVersionId: uuid(1),
      configSnapshotId: uuid(2),
      totalItems: 3,
      createdAt: TS,
    };
    expect(evaluationBatchCreateResponseSchema.parse(response).state).toBe("queued");
    expect(
      evaluationBatchCreateResponseSchema.safeParse({ ...response, state: "running" }).success,
    ).toBe(false);
    expect(
      evaluationBatchCreateResponseSchema.safeParse({ ...response, datasetId: uuid(1) }).success,
    ).toBe(false);
  });
});

describe("GET /evaluation/batches 列表 / 详情契约", () => {
  it("applies default pagination and validates filters strictly", () => {
    const query = evaluationBatchListQuerySchema.parse({});
    expect(query.limit).toBe(EVALUATION_PAGE_DEFAULT_LIMIT);
    expect(query.offset).toBe(0);
    expect(
      evaluationBatchListQuerySchema.safeParse({
        experimentId: uuid(3),
        datasetVersionId: uuid(1),
        configSnapshotId: uuid(2),
        state: "partially_failed",
        limit: 100,
        offset: 20,
      }).success,
    ).toBe(true);
    expect(evaluationBatchListQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(evaluationBatchListQuerySchema.safeParse({ state: "pending" }).success).toBe(false);
    expect(evaluationBatchListQuerySchema.safeParse({ extra: 1 }).success).toBe(false);
  });

  it("validates list item counts / estimatedRemaining / state shape", () => {
    const item = {
      batchId: uuid(10),
      datasetVersionId: uuid(1),
      configSnapshotId: uuid(2),
      experimentId: null,
      label: null,
      state: "running",
      totalItems: 4,
      processedItems: 2,
      succeededItems: 2,
      failedItems: 0,
      estimatedRemaining: 2,
      errorCode: null,
      failureReason: null,
      failedStage: null,
      createdAt: TS,
      startedAt: TS,
      completedAt: null,
      updatedAt: TS,
    };
    expect(evaluationBatchListItemSchema.parse(item).estimatedRemaining).toBe(2);
    expect(
      evaluationBatchListItemSchema.safeParse({ ...item, estimatedRemaining: 1 }).success,
    ).toBe(false);
    expect(evaluationBatchListItemSchema.safeParse({ ...item, processedItems: 3 }).success).toBe(
      false,
    );
  });

  it("requires summary for completed / partially_failed and forbids it for queued / running", () => {
    expect(evaluationBatchDetailSchema.parse(validDetail()).summary).toBeTruthy();
    expect(evaluationBatchDetailSchema.safeParse(validDetail({ summary: null })).success).toBe(
      false,
    );
    expect(
      evaluationBatchDetailSchema.safeParse(
        validDetail({
          state: "running",
          processedItems: 0,
          succeededItems: 0,
          completedAt: null,
          summary: validSummary(),
          summaryMetrics: undefined,
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchDetailSchema.safeParse(
        validDetail({
          state: "running",
          totalItems: 2,
          processedItems: 0,
          succeededItems: 0,
          estimatedRemaining: 2,
          completedAt: null,
          summary: null,
        }),
      ).success,
    ).toBe(true);
    expect(
      evaluationBatchDetailSchema.safeParse(
        validDetail({
          state: "partially_failed",
          totalItems: 2,
          processedItems: 2,
          succeededItems: 1,
          failedItems: 1,
          estimatedRemaining: 0,
          summary: validSummary({
            evaluatedItems: 1,
            failedItems: 1,
            totalItems: 2,
          }),
        }),
      ).success,
    ).toBe(true);
    expect(
      evaluationBatchDetailSchema.safeParse(
        validDetail({
          state: "failed",
          failedStage: "batch_prep",
          failureReason: "prep_failed",
          errorCode: "INTERNAL_ERROR",
          totalItems: 2,
          processedItems: 0,
          succeededItems: 0,
          failedItems: 0,
          estimatedRemaining: 2,
          completedAt: TS,
          summary: validSummary({ evaluatedItems: 0, failedItems: 0, totalItems: 2 }),
        }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchDetailSchema.safeParse(
        validDetail({
          state: "failed",
          failedStage: "batch_prep",
          failureReason: "body_digest_mismatch",
          errorCode: "INTERNAL_ERROR",
          totalItems: 2,
          processedItems: 0,
          succeededItems: 0,
          failedItems: 0,
          estimatedRemaining: 2,
          completedAt: TS,
          summary: null,
        }),
      ).success,
    ).toBe(true);
  });
});

describe("GET .../results 与 POST .../retry 契约", () => {
  it("validates results query pagination / filters", () => {
    const query = evaluationBatchResultsQuerySchema.parse({});
    expect(query.limit).toBe(EVALUATION_PAGE_DEFAULT_LIMIT);
    expect(
      evaluationBatchResultsQuerySchema.safeParse({
        status: "failed",
        itemId: "item-1",
        questionType: "cross_chapter_synthesis",
        outcome: "no_retrieval",
        errorType: "evidence_not_retrieved",
      }).success,
    ).toBe(true);
    expect(evaluationBatchResultsQuerySchema.safeParse({ status: "pending" }).success).toBe(false);
    expect(evaluationBatchResultsQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
  });

  it("accepts succeeded and failed result rows and enforces failure mapping", () => {
    const succeeded = {
      status: "succeeded",
      itemId: "item-1",
      itemOrder: 1,
      evalItemId: uuid(31),
      questionType: "factual_query",
      outcome: "answered",
      attemptCount: 1,
      result: validItemResult(),
    };
    expect(evaluationBatchResultItemSchema.parse(succeeded).status).toBe("succeeded");
    expect(
      evaluationBatchResultItemSchema.safeParse({
        ...succeeded,
        result: validItemResult({ itemId: "item-2" }),
      }).success,
    ).toBe(false);
    const failed = {
      status: "failed",
      itemId: "item-2",
      itemOrder: 2,
      evalItemId: uuid(32),
      questionType: "factual_query",
      errorCode: "MODEL_TIMEOUT",
      failureReason: "model_timeout",
      attemptCount: 3,
    };
    expect(evaluationBatchResultItemSchema.parse(failed).status).toBe("failed");
    expect(
      evaluationBatchResultItemSchema.safeParse({
        ...failed,
        errorCode: "RATE_LIMITED",
      }).success,
    ).toBe(false);
    expect(evaluationBatchResultItemSchema.safeParse({ ...failed, attemptCount: 0 }).success).toBe(
      false,
    );
    expect(
      evaluationBatchResultItemSchema.safeParse({ ...validBatchItem(), status: "failed" }).success,
    ).toBe(false);
  });

  it("validates retry request (optional itemIds, non-empty, unique)", () => {
    expect(evaluationBatchRetryRequestSchema.parse({})).toEqual({});
    expect(evaluationBatchRetryRequestSchema.parse({ itemIds: ["item-1"] })).toEqual({
      itemIds: ["item-1"],
    });
    expect(evaluationBatchRetryRequestSchema.safeParse({ itemIds: [] }).success).toBe(false);
    expect(evaluationBatchRetryRequestSchema.safeParse({ itemIds: ["a", "a"] }).success).toBe(
      false,
    );
    expect(evaluationBatchRetryRequestSchema.safeParse({ extra: 1 }).success).toBe(false);
  });
});

describe("Realtime 进度事件 payload（strict 7 字段）", () => {
  it("accepts valid count-only payload and topic / event constants", () => {
    const payload = evaluationBatchProgressPayloadSchema.parse(validProgressPayload());
    expect(Object.keys(payload).toSorted()).toEqual([
      "batchId",
      "failedItems",
      "processedItems",
      "state",
      "succeededItems",
      "totalItems",
      "updatedAt",
    ]);
    expect(EVALUATION_PROGRESS_EVENT).toBe("batch_progress");
    expect(evaluationProgressTopic(uuid(11))).toBe(`workspace:${uuid(11)}:evaluation`);
  });

  it("rejects content fields and inconsistent counts / states", () => {
    for (const key of ["question", "answer", "quotedText", "chunkText", "errorMessage"]) {
      expect(
        evaluationBatchProgressPayloadSchema.safeParse({
          ...validProgressPayload(),
          [key]: "敏感内容",
        }).success,
      ).toBe(false);
    }
    expect(
      evaluationBatchProgressPayloadSchema.safeParse(validProgressPayload({ failedItems: 1 }))
        .success,
    ).toBe(false);
    expect(
      evaluationBatchProgressPayloadSchema.safeParse(
        validProgressPayload({ state: "queued", processedItems: 2 }),
      ).success,
    ).toBe(false);
    expect(
      evaluationBatchProgressPayloadSchema.safeParse(
        validProgressPayload({
          state: "failed",
          totalItems: 1,
          processedItems: 1,
          succeededItems: 1,
          failedItems: 0,
        }),
      ).success,
    ).toBe(false);
  });
});

describe("evalBatchSummarySchema（保留 main #56 的 label / experimentId 可选字段，B2 回归）", () => {
  const batch = {
    batchId: "batch-1",
    evalDatasetVersionId: "ds-v1",
    configSnapshotId: "cfg-1",
    status: "running",
    processed: 10,
    total: 150,
    createdAt: TS,
    finishedAt: null,
    error: null,
  };

  it("accepts optional label / experimentId and rejects invalid experimentId", () => {
    const parsed = evalBatchSummarySchema.parse({
      ...batch,
      label: "基线批次",
      experimentId: uuid(3),
    });
    expect(parsed.label).toBe("基线批次");
    expect(parsed.experimentId).toBe(uuid(3));
    expect(
      evalBatchSummarySchema.safeParse({ ...batch, label: null, experimentId: null }).success,
    ).toBe(true);
    expect(evalBatchSummarySchema.safeParse({ ...batch, experimentId: "not-a-uuid" }).success).toBe(
      false,
    );
    expect(
      evalBatchSummarySchema.safeParse({ ...batch, label: "基线", experimentId: uuid(3) }).success,
    ).toBe(true);
  });
});
