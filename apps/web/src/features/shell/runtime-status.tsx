"use client";

import * as React from "react";
import type { AuthSession, AuthUnavailableReason } from "@handout/contracts";
import type { SyncSwitchSnapshot } from "@handout/contracts/ipc";

import { useCloudAdapter, useDesktopAdapter } from "@/adapters/provider";

/**
 * 运行时状态（FOMA-33 计划 v2 §3.4）：聚合在线状态、同步开关（本地 IPC）与会话（同源 BFF）。
 *
 * - 同步读取失败 / IPC 未接入 → `unknown` + `not_connected` / `read_failed`，按关闭口径门控；
 * - 会话读取失败 / 认证未接入 → `unavailable` + `NOT_CONFIGURED` / `READ_FAILED`，按未登录口径门控；
 * - 同步 / 会话状态不持久化到浏览器存储。
 */
export interface RuntimeStatusValue {
  online: boolean;
  sync: SyncSwitchSnapshot;
  session: AuthSession;
  /** 首次读取是否进行中。 */
  loading: boolean;
  refresh: () => Promise<void>;
}

export const UNKNOWN_SYNC_SNAPSHOT: SyncSwitchSnapshot = {
  switch: "unknown",
  availability: "not_connected",
};

function unavailableSession(reason: AuthUnavailableReason): AuthSession {
  return { status: "unavailable", reason, user: null, workspace: null };
}

export const INITIAL_SESSION: AuthSession = unavailableSession("NOT_CONFIGURED");

const RuntimeStatusContext = React.createContext<RuntimeStatusValue | null>(null);

function readOnline(): boolean {
  if (typeof navigator === "undefined") {
    return true;
  }
  return navigator.onLine;
}

function syncFailureReason(error: unknown): "not_connected" | "read_failed" {
  const code =
    typeof error === "object" &&
    error !== null &&
    typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : undefined;
  return code === "IPC_UNAVAILABLE" || code === "NOT_IMPLEMENTED" ? "not_connected" : "read_failed";
}

export interface RuntimeStatusProviderProps {
  children: React.ReactNode;
}

export function RuntimeStatusProvider({ children }: RuntimeStatusProviderProps): React.ReactNode {
  const desktop = useDesktopAdapter();
  const cloud = useCloudAdapter();
  const [online, setOnline] = React.useState<boolean>(readOnline);
  const [sync, setSync] = React.useState<SyncSwitchSnapshot>(UNKNOWN_SYNC_SNAPSHOT);
  const [session, setSession] = React.useState<AuthSession>(INITIAL_SESSION);
  const [loading, setLoading] = React.useState<boolean>(true);

  const refresh = React.useCallback(async (): Promise<void> => {
    const [syncResult, sessionResult] = await Promise.allSettled([
      desktop.sync.getState(),
      cloud.auth.getSession(),
    ]);
    if (syncResult.status === "fulfilled") {
      setSync(syncResult.value);
    } else {
      setSync((previous) => ({
        switch: "unknown",
        availability:
          previous.availability === "read_failed"
            ? "read_failed"
            : syncFailureReason(syncResult.reason),
      }));
    }
    if (sessionResult.status === "fulfilled") {
      setSession(sessionResult.value);
    } else {
      const code =
        typeof sessionResult.reason === "object" &&
        sessionResult.reason !== null &&
        typeof (sessionResult.reason as { code?: unknown }).code === "string"
          ? (sessionResult.reason as { code: string }).code
          : undefined;
      setSession(unavailableSession(code === "NOT_IMPLEMENTED" ? "NOT_CONFIGURED" : "READ_FAILED"));
    }
    setLoading(false);
  }, [desktop, cloud]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  React.useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const handleOnline = (): void => setOnline(true);
    const handleOffline = (): void => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const value = React.useMemo<RuntimeStatusValue>(
    () => ({ online, sync, session, loading, refresh }),
    [online, sync, session, loading, refresh],
  );

  return <RuntimeStatusContext.Provider value={value}>{children}</RuntimeStatusContext.Provider>;
}

export function useRuntimeStatus(): RuntimeStatusValue {
  const value = React.useContext(RuntimeStatusContext);
  if (value === null) {
    throw new Error("useRuntimeStatus 必须在 RuntimeStatusProvider 内使用");
  }
  return value;
}
