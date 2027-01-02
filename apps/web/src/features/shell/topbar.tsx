"use client";

import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { isRendererFixtureMode } from "@/adapters/fixture-gate";
import { AccountMenu } from "./account-menu";
import { ContextSelector } from "./context-selector";
import { SyncBadge } from "./sync-badge";
import { useRuntimeStatus } from "./runtime-status";

/**
 * 顶栏（FOMA-33 T3 / AC-02）：课程 / 讲义 / 版本选择器、同步状态入口、账号 / 登录入口；
 * fixture 模式生效时固定显示「占位 / 示例数据」徽标（B5 / AC-43）。
 */
export function Topbar(): React.ReactNode {
  const { session } = useRuntimeStatus();
  const fixtureMode = isRendererFixtureMode();
  return (
    <header className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b bg-background px-4 py-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <ContextSelector />
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {fixtureMode ? (
          <Badge variant="secondary" data-testid="fixture-mode-badge">
            占位 / 示例数据
          </Badge>
        ) : null}
        <SyncBadge />
        <AccountMenu session={session} />
      </div>
    </header>
  );
}
