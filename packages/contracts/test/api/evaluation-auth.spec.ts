import { describe, expect, it } from "vitest";

import {
  authLoginRequestSchema,
  authSessionSchema,
  evalBatchCreateRequestSchema,
  evalBatchProgressSchema,
  evalBatchSummarySchema,
  evalOptionsSchema,
  kbCloudStatusSchema,
} from "../../src/index";

describe("authSessionSchema", () => {
  it("accepts authenticated / anonymous / unavailable sessions", () => {
    expect(
      authSessionSchema.parse({
        status: "authenticated",
        user: { id: "u-1", displayName: "教师甲", email: "teacher@example.test" },
        workspace: { id: "ws-1", name: "示例课程组" },
      }).status,
    ).toBe("authenticated");
    expect(authSessionSchema.parse({ status: "anonymous", user: null, workspace: null })).toEqual({
      status: "anonymous",
      user: null,
      workspace: null,
    });
    expect(
      authSessionSchema.parse({
        status: "unavailable",
        reason: "NOT_CONFIGURED",
        user: null,
        workspace: null,
      }).reason,
    ).toBe("NOT_CONFIGURED");
    expect(
      authSessionSchema.safeParse({
        status: "unavailable",
        reason: "READ_FAILED",
        user: null,
        workspace: null,
      }).success,
    ).toBe(true);
  });

  it("allows reason only when status is unavailable", () => {
    expect(
      authSessionSchema.safeParse({
        status: "anonymous",
        reason: "NOT_CONFIGURED",
        user: null,
        workspace: null,
      }).success,
    ).toBe(false);
    expect(
      authSessionSchema.safeParse({
        status: "authenticated",
        reason: "READ_FAILED",
        user: { id: "u-1" },
        workspace: null,
      }).success,
    ).toBe(false);
  });

  it("enforces user/workspace invariants per status", () => {
    expect(
      authSessionSchema.safeParse({ status: "authenticated", user: null, workspace: null }).success,
    ).toBe(false);
    expect(
      authSessionSchema.safeParse({
        status: "anonymous",
        user: { id: "u-1" },
        workspace: null,
      }).success,
    ).toBe(false);
    expect(
      authSessionSchema.safeParse({
        status: "unavailable",
        user: null,
        workspace: { id: "ws-1" },
      }).success,
    ).toBe(false);
  });

  it("rejects unknown status / reason", () => {
    expect(
      authSessionSchema.safeParse({ status: "unknown", user: null, workspace: null }).success,
    ).toBe(false);
    expect(
      authSessionSchema.safeParse({
        status: "unavailable",
        reason: "EXPIRED",
        user: null,
        workspace: null,
      }).success,
    ).toBe(false);
  });

  it("validates login request input strictly", () => {
    expect(authLoginRequestSchema.parse({ email: "a@b.test", password: "secret" })).toBeTruthy();
    expect(authLoginRequestSchema.safeParse({ email: "", password: "x" }).success).toBe(false);
    expect(
      authLoginRequestSchema.safeParse({ email: "a@b.test", password: "x", extra: 1 }).success,
    ).toBe(false);
  });
});

describe("evaluation contracts", () => {
  const batch = {
    batchId: "batch-1",
    evalDatasetVersionId: "ds-v1",
    configSnapshotId: "cfg-1",
    status: "running",
    processed: 10,
    total: 150,
    createdAt: "2027-01-02T00:00:00.000Z",
    finishedAt: null,
    error: null,
  };

  it("uses status field (not state) and accepts null boundaries", () => {
    expect(evalBatchSummarySchema.parse(batch).status).toBe("running");
    expect(evalBatchSummarySchema.safeParse({ ...batch, status: "completed" }).success).toBe(true);
    expect(evalBatchSummarySchema.safeParse({ ...batch, status: "partially_failed" }).success).toBe(
      true,
    );
    expect(evalBatchSummarySchema.safeParse({ ...batch, status: "failed" }).success).toBe(true);
    expect(evalBatchSummarySchema.safeParse({ ...batch, status: "cancelled" }).success).toBe(true);
    expect(evalBatchSummarySchema.safeParse({ ...batch, status: "succeeded" }).success).toBe(false);
    expect(
      evalBatchSummarySchema.safeParse({
        ...batch,
        label: "基线批次",
        experimentId: "11111111-1111-4111-8111-111111111111",
      }).success,
    ).toBe(true);
    expect(
      evalBatchSummarySchema.safeParse({ ...batch, label: null, experimentId: null }).success,
    ).toBe(true);
    expect(evalBatchSummarySchema.safeParse({ ...batch, experimentId: "not-a-uuid" }).success).toBe(
      false,
    );
    const { status: _status, ...withoutStatus } = batch;
    expect(evalBatchSummarySchema.safeParse({ ...withoutStatus, state: "running" }).success).toBe(
      false,
    );
    expect(
      evalBatchSummarySchema.safeParse({
        ...batch,
        status: "failed",
        error: { code: "MODEL_UNAVAILABLE", message: "模型不可用", retryable: true },
      }).success,
    ).toBe(true);
  });

  it("accepts 0 processed / 0 total boundaries", () => {
    expect(
      evalBatchSummarySchema.parse({ ...batch, processed: 0, total: 0, finishedAt: undefined })
        .processed,
    ).toBe(0);
    expect(
      evalBatchProgressSchema.parse({
        batchId: "batch-1",
        status: "queued",
        processed: 0,
        total: 0,
      }),
    ).toBeTruthy();
    expect("state" in evalBatchProgressSchema.shape).toBe(false);
    expect("status" in evalBatchProgressSchema.shape).toBe(true);
    expect(
      evalBatchProgressSchema.safeParse({ batchId: "batch-1", status: "queued", processed: 0 })
        .success,
    ).toBe(false);
  });

  it("validates create request strictly", () => {
    expect(
      evalBatchCreateRequestSchema.parse({
        evalDatasetVersionId: "ds-v1",
        configSnapshotId: "cfg-1",
        handoutVersionIds: ["hv-1"],
      }),
    ).toBeTruthy();
    expect(
      evalBatchCreateRequestSchema.safeParse({
        evalDatasetVersionId: "ds-v1",
        configSnapshotId: "cfg-1",
        unknownField: true,
      }).success,
    ).toBe(false);
  });

  it("allows empty options with disabled placeholder semantics", () => {
    expect(evalOptionsSchema.parse({ datasetVersions: [], configSnapshots: [] })).toEqual({
      datasetVersions: [],
      configSnapshots: [],
    });
    expect(
      evalOptionsSchema.parse({
        datasetVersions: [{ id: "ds-v1", label: "评测集 v1" }],
        configSnapshots: [{ id: "cfg-1", label: "基线配置", isBaseline: true }],
      }).configSnapshots[0]?.isBaseline,
    ).toBe(true);
  });
});

describe("kbCloudStatusSchema", () => {
  it("accepts frozen syncState / indexStatus values", () => {
    expect(
      kbCloudStatusSchema.parse({
        handoutVersionId: "hv-1",
        syncState: "synced",
        indexStatus: "pendingIndex",
        updatedAt: "2027-01-02T00:00:00.000Z",
      }).indexStatus,
    ).toBe("pendingIndex");
    expect(
      kbCloudStatusSchema.safeParse({
        handoutVersionId: "hv-1",
        syncState: "pendingIndex",
        indexStatus: "ready",
      }).success,
    ).toBe(false);
    expect(
      kbCloudStatusSchema.safeParse({
        handoutVersionId: "hv-1",
        syncState: "failed",
        indexStatus: "absent",
      }).success,
    ).toBe(true);
    // A-1：indexStatus 取值 absent | pendingIndex | ready | failed；unknown / not_indexed 非法
    expect(
      kbCloudStatusSchema.safeParse({
        handoutVersionId: "hv-1",
        syncState: "synced",
        indexStatus: "unknown",
      }).success,
    ).toBe(false);
    expect(
      kbCloudStatusSchema.safeParse({
        handoutVersionId: "hv-1",
        syncState: "synced",
        indexStatus: "not_indexed",
      }).success,
    ).toBe(false);
    expect(
      kbCloudStatusSchema.safeParse({
        handoutVersionId: "hv-1",
        syncState: "syncing",
        indexStatus: "absent",
      }).success,
    ).toBe(true);
    expect(
      kbCloudStatusSchema.safeParse({
        handoutVersionId: "hv-1",
        syncState: "unknown",
        indexStatus: "absent",
      }).success,
    ).toBe(false);
  });
});
