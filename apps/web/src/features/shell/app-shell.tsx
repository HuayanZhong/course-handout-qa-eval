"use client";

import * as React from "react";

import { AdapterProvider } from "@/adapters/provider";
import { AppContextProvider } from "./app-context";
import { RuntimeStatusProvider } from "./runtime-status";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { UrlContextSync } from "./url-context-sync";

/**
 * 全局壳（FOMA-33 T3）：侧边导航 + 顶栏 + 内容区；Provider 链：
 * `AdapterProvider` → `RuntimeStatusProvider` → `AppContextProvider`。
 * 页面（children）在后续切片实现，本切片为路由占位页。
 */
export function AppShell({ children }: { children: React.ReactNode }): React.ReactNode {
  return (
    <AdapterProvider>
      <RuntimeStatusProvider>
        <AppContextProvider>
          <div className="flex min-h-screen w-full min-w-0 bg-background">
            <Sidebar />
            <div className="flex min-w-0 flex-1 flex-col">
              <Topbar />
              <main className="min-w-0 flex-1 p-6">{children}</main>
            </div>
            <React.Suspense fallback={null}>
              <UrlContextSync />
            </React.Suspense>
          </div>
        </AppContextProvider>
      </RuntimeStatusProvider>
    </AdapterProvider>
  );
}
