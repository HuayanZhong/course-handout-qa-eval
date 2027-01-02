"use client";

import * as React from "react";
import Link from "next/link";

import { StatusBadge } from "@/components/status-badge";
import { getSyncToggleCopy } from "@/lib/status-copy";
import { useRuntimeStatus } from "./runtime-status";

/** 顶栏同步状态入口（FOMA-33 T3）：展示同步开关快照并跳转设置页，不只靠颜色区分状态。 */
export function SyncBadge(): React.ReactNode {
  const { sync } = useRuntimeStatus();
  const copy = getSyncToggleCopy(sync.switch);
  return (
    <Link
      href="/settings"
      aria-label={`同步状态：${copy.label}。前往设置`}
      className="rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <StatusBadge copy={copy} contextLabel="同步状态" />
    </Link>
  );
}
