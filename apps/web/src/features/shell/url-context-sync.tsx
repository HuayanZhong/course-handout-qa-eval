"use client";

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";

import { useAppContext } from "./app-context";

const STRUCTURE_PATH_PATTERN = /^\/handouts\/([^/]+)\/structure\/?$/;

/**
 * URL → 上下文同步（FOMA-33 计划 v2 §3.4 / AC-03）：
 * - `/handouts/[handoutVersionId]/structure` 路径参数与 `/knowledge-base?handoutVersionId=` 查询参数
 *   在进入时写入上下文（URL 参数优先于会话值），使顶栏选择器与页面路径保持一致；
 * - 仅在 URL 来源变化时写入上下文（不在依赖里跟随 `selectedHandoutVersionId`，
 *   否则用户在该路由上通过顶栏改选版本会被立即改回 URL 值）；
 * - 去重键为 `pathname + versionId`：离开带版本参数的 URL 时重置；同一版本 ID 出现在另一路由
 *   （例如 `/handouts/V1/structure` → `/knowledge-base?handoutVersionId=V1`）时仍按 URL 重新同步；
 * - 版本所属课程 / 讲义由 `selectVersionFromUrl` 按版本元数据解析，未知版本保持现有上下文不变；
 * - 使用 `useSearchParams`，由 `AppShell` 以 `<Suspense>` 包裹以满足生产构建要求。
 */
export function UrlContextSync(): null {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { ready, selectVersionFromUrl } = useAppContext();
  const lastSyncedKeyRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!ready || pathname === null) {
      return;
    }
    let versionId: string | null = null;
    const structureMatch = STRUCTURE_PATH_PATTERN.exec(pathname);
    if (structureMatch !== null) {
      versionId = structureMatch[1] ?? null;
    } else if (pathname === "/knowledge-base") {
      versionId = searchParams.get("handoutVersionId");
    }
    if (versionId === null || versionId === "") {
      // 离开带版本参数的 URL：重置去重标记，返回同一 URL 时重新写入上下文。
      lastSyncedKeyRef.current = null;
      return;
    }
    const syncKey = `${pathname}|${versionId}`;
    if (syncKey === lastSyncedKeyRef.current) {
      return;
    }
    lastSyncedKeyRef.current = syncKey;
    void selectVersionFromUrl(versionId);
  }, [ready, pathname, searchParams, selectVersionFromUrl]);

  return null;
}
