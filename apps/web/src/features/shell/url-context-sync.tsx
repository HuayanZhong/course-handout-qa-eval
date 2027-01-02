"use client";

import * as React from "react";
import { usePathname, useSearchParams } from "next/navigation";

import { useAppContext } from "./app-context";

const STRUCTURE_PATH_PATTERN = /^\/handouts\/([^/]+)\/structure\/?$/;

/**
 * URL → 上下文同步（FOMA-33 计划 v2 §3.4 / AC-03）：
 * - `/handouts/[handoutVersionId]/structure` 路径参数与 `/knowledge-base?handoutVersionId=` 查询参数
 *   在进入时写入上下文（URL 参数优先于会话值），使顶栏选择器与页面路径保持一致；
 * - 使用 `useSearchParams`，由 `AppShell` 以 `<Suspense>` 包裹以满足生产构建要求。
 */
export function UrlContextSync(): null {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { ready, selectVersion, selectedHandoutVersionId } = useAppContext();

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
    if (versionId !== null && versionId !== "" && versionId !== selectedHandoutVersionId) {
      selectVersion(versionId);
    }
  }, [ready, pathname, searchParams, selectVersion, selectedHandoutVersionId]);

  return null;
}
