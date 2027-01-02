"use client";

import * as React from "react";

import { createCloudAdapter, createDesktopAdapter } from "./factory";
import type { CloudAdapter, DesktopAdapter } from "./types";

export interface AdapterContextValue {
  desktop: DesktopAdapter;
  cloud: CloudAdapter;
}

const AdapterContext = React.createContext<AdapterContextValue | null>(null);

export interface AdapterProviderProps {
  children: React.ReactNode;
  /** 测试 / 页面可注入替代实现；缺省经工厂按 fixture 双条件硬门禁创建。 */
  desktop?: DesktopAdapter;
  cloud?: CloudAdapter;
}

/**
 * 适配器 Provider（FOMA-33 计划 v2 §3.2 / §3.6）：
 * 页面 / 组件 / feature 只经 `useDesktopAdapter()` / `useCloudAdapter()` 获取适配器，
 * 不裸用 `window.desktopAPI` / `fetch` / `EventSource`；切换 fixture ↔ 真实实现不修改页面代码。
 */
export function AdapterProvider({
  children,
  desktop,
  cloud,
}: AdapterProviderProps): React.ReactNode {
  const [adapters] = React.useState<AdapterContextValue>(() => ({
    desktop: desktop ?? createDesktopAdapter(),
    cloud: cloud ?? createCloudAdapter(),
  }));
  return <AdapterContext.Provider value={adapters}>{children}</AdapterContext.Provider>;
}

export function useAdapters(): AdapterContextValue {
  const value = React.useContext(AdapterContext);
  if (value === null) {
    throw new Error("useAdapters 必须在 AdapterProvider 内使用");
  }
  return value;
}

export function useDesktopAdapter(): DesktopAdapter {
  return useAdapters().desktop;
}

export function useCloudAdapter(): CloudAdapter {
  return useAdapters().cloud;
}
