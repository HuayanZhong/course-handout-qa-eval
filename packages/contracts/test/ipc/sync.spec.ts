import { describe, expect, it } from "vitest";

import {
  SYNC_IPC_CHANNELS,
  syncGetVersionStatusInputSchema,
  syncSetEnabledInputSchema,
  syncSwitchSnapshotSchema,
  versionSyncStatusSchema,
} from "../../src/ipc/index";

describe("sync IPC contracts", () => {
  it("uses namespaced channel names", () => {
    expect(SYNC_IPC_CHANNELS).toEqual({
      getState: "sync:getState",
      getUploadDisclosure: "sync:getUploadDisclosure",
      setEnabled: "sync:setEnabled",
      trigger: "sync:trigger",
      getPendingSummary: "sync:getPendingSummary",
      progress: "sync:progress",
      getVersionStatus: "sync:getVersionStatus",
    });
  });

  it("accepts on/off snapshots when available", () => {
    expect(syncSwitchSnapshotSchema.parse({ switch: "on", availability: "available" })).toEqual({
      switch: "on",
      availability: "available",
    });
    expect(syncSwitchSnapshotSchema.parse({ switch: "off", availability: "available" })).toEqual({
      switch: "off",
      availability: "available",
    });
  });

  it("represents not-connected / read-failed as unknown switch", () => {
    expect(
      syncSwitchSnapshotSchema.parse({ switch: "unknown", availability: "not_connected" }),
    ).toEqual({ switch: "unknown", availability: "not_connected" });
    expect(
      syncSwitchSnapshotSchema.parse({ switch: "unknown", availability: "read_failed" }),
    ).toEqual({ switch: "unknown", availability: "read_failed" });
    expect(
      syncSwitchSnapshotSchema.safeParse({ switch: "on", availability: "not_connected" }).success,
    ).toBe(false);
    expect(
      syncSwitchSnapshotSchema.safeParse({ switch: "unknown", availability: "available" }).success,
    ).toBe(false);
  });

  it("validates setEnabled input strictly", () => {
    expect(syncSetEnabledInputSchema.parse({ enabled: true })).toEqual({ enabled: true });
    expect(syncSetEnabledInputSchema.safeParse({ enabled: "1" }).success).toBe(false);
    expect(syncSetEnabledInputSchema.safeParse({ enabled: true, extra: 1 }).success).toBe(false);
  });

  it("validates version sync status for each syncState / indexStatus combo", () => {
    const status = {
      handoutVersionId: "hv-1",
      syncState: "synced",
      indexStatus: "pendingIndex",
    };
    expect(versionSyncStatusSchema.parse(status)).toEqual(status);
    expect(
      syncGetVersionStatusInputSchema.safeParse({ handoutVersionId: "hv-1", extra: 1 }).success,
    ).toBe(false);
    expect(
      versionSyncStatusSchema.safeParse({ ...status, indexStatus: "pending_index" }).success,
    ).toBe(false);
    expect(
      versionSyncStatusSchema.safeParse({ ...status, syncState: "unknown", indexStatus: "ready" })
        .success,
    ).toBe(false);
    expect(versionSyncStatusSchema.safeParse({ ...status, indexStatus: "unknown" }).success).toBe(
      false,
    );
    expect(
      versionSyncStatusSchema.safeParse({ ...status, indexStatus: "not_indexed" }).success,
    ).toBe(false);
    expect(
      versionSyncStatusSchema.safeParse({ ...status, syncState: "syncing", indexStatus: "absent" })
        .success,
    ).toBe(true);
  });
});
