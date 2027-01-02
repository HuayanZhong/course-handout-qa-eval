import { describe, expect, it } from "vitest";

import {
  REALTIME_TOPIC_REGEX,
  authSessionSchema,
  SYNC_API_ROUTES,
  batchProgressEventSchema,
  buildRealtimeTopic,
  realtimeEventSchema,
  realtimeTopicSchema,
} from "../../src/index";
import {
  SYNC_IPC_CHANNELS,
  TRACE_PAYLOAD_ALLOWED_KEYS,
  TRACE_PAYLOAD_FORBIDDEN_KEYS,
  syncGetPendingSummaryResponseSchema,
  syncGetStateResponseSchema,
  syncProgressEventSchema,
  syncSetEnabledInputSchema,
  syncTriggerInputSchema,
  syncTriggerResultSchema,
  syncTriggerResponseSchema,
} from "../../src/ipc/index";
import * as ipcContracts from "../../src/ipc/index";

const WORKSPACE_ID = "aaaaaaaa-0000-4000-8000-000000000001";
const HANDOUT_VERSION_ID = "33333333-3333-4333-8333-333333333333";

describe("auth session strictness (FOMA-33 shape + FOMA-37 strict / no credentials)", () => {
  it("rejects token / credential fields and accepts optional expiresAt only when authenticated", () => {
    const authenticated = {
      status: "authenticated",
      user: { id: "11111111-1111-4111-8111-111111111111", displayName: "教师甲" },
      workspace: { id: "aaaaaaaa-0000-4000-8000-000000000001", name: "合成工作区" },
      expiresAt: "2027-01-02T01:00:00.000Z",
    };
    expect(authSessionSchema.parse(authenticated)).toEqual(authenticated);
    expect(authSessionSchema.parse({ status: "anonymous", user: null, workspace: null })).toEqual({
      status: "anonymous",
      user: null,
      workspace: null,
    });
    for (const field of ["token", "accessToken", "refreshToken", "cookie"]) {
      expect(authSessionSchema.safeParse({ ...authenticated, [field]: "secret" }).success).toBe(
        false,
      );
    }
    expect(
      authSessionSchema.safeParse({
        status: "anonymous",
        user: null,
        workspace: null,
        expiresAt: "2027-01-02T01:00:00.000Z",
      }).success,
    ).toBe(false);
  });
});

describe("realtime contracts (counts/status only)", () => {
  it("builds and validates strict workspace topics", () => {
    expect(buildRealtimeTopic(WORKSPACE_ID, "sync")).toBe(`workspace:${WORKSPACE_ID}:sync`);
    expect(buildRealtimeTopic(WORKSPACE_ID, "eval")).toBe(`workspace:${WORKSPACE_ID}:eval`);
    expect(REALTIME_TOPIC_REGEX.test(`workspace:${WORKSPACE_ID}:sync`)).toBe(true);
    expect(realtimeTopicSchema.safeParse(`workspace:${WORKSPACE_ID}:other`).success).toBe(false);
    expect(realtimeTopicSchema.safeParse("workspace:not-a-uuid:sync").success).toBe(false);
    expect(realtimeTopicSchema.safeParse(`prefix:workspace:${WORKSPACE_ID}:sync`).success).toBe(
      false,
    );
  });

  it("accepts count/status events and rejects content-bearing fields", () => {
    const syncEvent = {
      type: "sync_state",
      handoutVersionId: HANDOUT_VERSION_ID,
      syncState: "synced",
      pendingObjectCount: 0,
      pendingIndexCount: 2,
      updatedAt: "2027-01-02T00:00:00.000Z",
    };
    expect(realtimeEventSchema.parse(syncEvent)).toEqual(syncEvent);
    expect(realtimeEventSchema.safeParse({ ...syncEvent, answer: "leaked" }).success).toBe(false);

    const indexEvent = {
      type: "index_state",
      handoutVersionId: HANDOUT_VERSION_ID,
      indexStatus: "pendingIndex",
      pendingIndexCount: 1,
      updatedAt: "2027-01-02T00:00:00.000Z",
    };
    expect(realtimeEventSchema.parse(indexEvent)).toEqual(indexEvent);

    const progress = {
      type: "batch_progress",
      batchId: WORKSPACE_ID,
      state: "running",
      processed: 3,
      total: 10,
      updatedAt: "2027-01-02T00:00:00.000Z",
    };
    expect(realtimeEventSchema.parse(progress)).toEqual(progress);
    expect(batchProgressEventSchema.safeParse({ ...progress, processed: 11 }).success).toBe(false);
    expect(batchProgressEventSchema.safeParse({ ...progress, state: "completed" }).success).toBe(
      false,
    );
  });
});

describe("sync API routes and IPC contracts", () => {
  it("exposes unprefixed sync routes", () => {
    expect(SYNC_API_ROUTES).toEqual({
      batches: { method: "POST", path: "/sync/batches" },
      status: { method: "GET", path: "/sync/status" },
      records: { method: "GET", path: "/sync/records" },
    });
  });

  it("extends FOMA-33 sync IPC channels incrementally with the FOMA-37 activity channels", () => {
    expect(SYNC_IPC_CHANNELS).toEqual({
      getState: "sync:getState",
      getUploadDisclosure: "sync:getUploadDisclosure",
      setEnabled: "sync:setEnabled",
      trigger: "sync:trigger",
      getPendingSummary: "sync:getPendingSummary",
      progress: "sync:progress",
      getVersionStatus: "sync:getVersionStatus",
    });
    expect(Object.values(ipcContracts.SYNC_IPC_CHANNELS)).toEqual(Object.values(SYNC_IPC_CHANNELS));
  });

  it("validates strict IPC inputs without path arguments", () => {
    expect(syncSetEnabledInputSchema.parse({ enabled: true }).enabled).toBe(true);
    expect(
      syncSetEnabledInputSchema.parse({
        enabled: true,
        disclosureAcknowledgedVersion: "1",
      }).disclosureAcknowledgedVersion,
    ).toBe("1");
    expect(syncSetEnabledInputSchema.safeParse({ enabled: true, path: "C:/tmp" }).success).toBe(
      false,
    );
    expect(syncTriggerInputSchema.safeParse({}).success).toBe(true);
    expect(syncTriggerInputSchema.safeParse({ handoutVersionId: HANDOUT_VERSION_ID }).success).toBe(
      true,
    );
    expect(syncTriggerInputSchema.safeParse({ handoutVersionId: "hv-1" }).success).toBe(true);
    expect(syncTriggerInputSchema.safeParse({ handoutVersionId: "" }).success).toBe(false);
    expect(syncTriggerInputSchema.safeParse({ path: "/tmp/x" }).success).toBe(false);
  });

  it("wraps results in IpcResult and keeps progress event count-only", () => {
    const switchSnapshot = { switch: "on", availability: "available" };
    expect(syncGetStateResponseSchema.parse({ ok: true, data: switchSnapshot })).toEqual({
      ok: true,
      data: switchSnapshot,
    });
    expect(
      syncGetPendingSummaryResponseSchema.parse({
        ok: false,
        error: {
          code: "SYNC_DISABLED",
          message: "同步功能已关闭",
          retryable: false,
          detail: { reasonCode: "SYNC_DISABLED_LOCAL" },
          requestId: "req-1",
        },
      }),
    ).toMatchObject({ ok: false });

    expect(syncTriggerResultSchema.parse({ jobId: "job-1", state: "syncing" })).toEqual({
      jobId: "job-1",
      state: "syncing",
    });
    expect(
      syncTriggerResponseSchema.safeParse({ ok: true, data: { jobId: "job-1", state: "synced" } })
        .success,
    ).toBe(false);

    const progress = {
      jobId: "job-1",
      handoutVersionId: HANDOUT_VERSION_ID,
      state: "syncing",
      processed: 1,
      total: 4,
    };
    expect(syncProgressEventSchema.parse(progress)).toEqual(progress);
    expect(syncProgressEventSchema.safeParse({ ...progress, processed: 5 }).success).toBe(false);
    expect(syncProgressEventSchema.safeParse({ ...progress, text: "讲义原文" }).success).toBe(
      false,
    );
  });

  it("registers trace payload allow / forbid key lists", () => {
    expect(TRACE_PAYLOAD_ALLOWED_KEYS).toContain("route");
    expect(TRACE_PAYLOAD_ALLOWED_KEYS).toContain("pendingIndexCount");
    expect(TRACE_PAYLOAD_FORBIDDEN_KEYS).toEqual(
      expect.arrayContaining(["question", "answer", "prompt", "authorization", "apiKey", "stack"]),
    );
  });
});
