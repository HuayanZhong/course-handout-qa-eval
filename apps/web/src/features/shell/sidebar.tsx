"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { GraduationCap } from "lucide-react";

import { cn } from "@/lib/utils";
import { SHELL_NAV_ITEMS, isNavItemActive } from "./nav-items";

/**
 * 侧边导航（FOMA-33 T3 / AC-02）：讲义工作台 / 知识库视图 / 问答 / 评测 / 报告 / 设置。
 * 当前项同时以文字加粗、语义色、背景与 `aria-current="page"` 标识，不只靠颜色区分。
 */
export function Sidebar(): React.ReactNode {
  const pathname = usePathname();
  return (
    <aside
      aria-label="侧边导航"
      className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r bg-muted/30"
    >
      <div className="flex min-h-14 items-center gap-2 border-b px-4 py-2">
        <GraduationCap aria-hidden="true" className="size-5 shrink-0 text-primary" />
        <h1 className="text-sm leading-tight font-semibold">课程讲义问答与评估系统</h1>
      </div>
      <nav aria-label="功能导航" className="flex flex-1 flex-col gap-1 overflow-y-auto p-2">
        {SHELL_NAV_ITEMS.map((item) => {
          const active = isNavItemActive(item.href, pathname);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                active
                  ? "bg-primary/10 font-semibold text-primary"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              <span>{item.label}</span>
              {active ? <span className="sr-only">（当前页面）</span> : null}
            </Link>
          );
        })}
      </nav>
      <p className="border-t px-4 py-3 text-xs leading-relaxed text-muted-foreground">
        本机工作区 · 原始讲义不出本机
      </p>
    </aside>
  );
}
