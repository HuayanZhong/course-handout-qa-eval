// @vitest-environment jsdom
import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { StatusBadge } from "../../src/components/status-badge";
import {
  DegradedState,
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingState,
} from "../../src/components/states";
import { getVersionStatusCopy, UNKNOWN_STATUS_COPY } from "../../src/lib/status-copy";

describe("五态组件（AC-04）", () => {
  it("空态：标题、说明与引导 CTA", () => {
    const { container } = render(
      <EmptyState
        title="还没有讲义"
        description="导入第一份讲义后即可开始结构校正与问答"
        action={<button type="button">导入讲义</button>}
      />,
    );
    expect(screen.getByRole("heading", { name: "还没有讲义" })).toBeDefined();
    expect(screen.getByText("导入第一份讲义后即可开始结构校正与问答")).toBeDefined();
    expect(screen.getByRole("button", { name: "导入讲义" })).toBeDefined();
    expect(container.querySelector('[data-state="empty"]')).not.toBeNull();
  });

  it("加载态：role=status、可见文案与骨架占位", () => {
    const { container } = render(<LoadingState label="正在加载课程…" rows={2} />);
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(screen.getByText("正在加载课程…")).toBeDefined();
    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(2);

    const withoutRows = render(<LoadingState rows={0} />);
    expect(withoutRows.container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0);
  });

  it("错误态：错误码 + 文案 + 建议 + 重试 / 返回", () => {
    const onRetry = vi.fn<() => void>();
    render(
      <ErrorState
        error={{
          code: "MODEL_TIMEOUT",
          message: "模型响应超时",
          guidance: "请稍后重试",
          retryable: true,
          requestId: "b5555555-5555-4555-8555-555555555502",
        }}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByRole("alert")).toBeDefined();
    expect(screen.getByText("加载失败")).toBeDefined();
    expect(screen.getByText("模型响应超时")).toBeDefined();
    expect(screen.getByText("请稍后重试")).toBeDefined();
    expect(screen.getByText("MODEL_TIMEOUT")).toBeDefined();
    expect(screen.getByText("b5555555-5555-4555-8555-555555555502")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    const back = screen.getByRole("link", { name: "返回讲义工作台" });
    expect(back.getAttribute("href")).toBe("/handouts");
  });

  it("错误态：401 提示登录并给登录入口；403 提示无权限", () => {
    const { unmount } = render(
      <ErrorState
        error={{
          code: "UNAUTHENTICATED",
          message: "未认证或登录状态无效",
          retryable: false,
        }}
      />,
    );
    expect(screen.getByText("请先登录")).toBeDefined();
    expect(screen.getByText("UNAUTHENTICATED")).toBeDefined();
    expect(screen.getByRole("link", { name: "前往登录" }).getAttribute("href")).toBe("/login");
    unmount();

    render(
      <ErrorState error={{ code: "FORBIDDEN", message: "无权访问该资源", retryable: false }} />,
    );
    expect(screen.getByText("无权限访问")).toBeDefined();
    expect(screen.getByText("FORBIDDEN")).toBeDefined();
  });

  it("错误态：未知 / 缺失错误码落通用错误态，原始未知标识不进 DOM", () => {
    const { container } = render(
      <ErrorState
        error={{
          code: "SOME_RAW_UPSTREAM_CODE",
          message: "raw upstream failure message",
          retryable: false,
        }}
      />,
    );
    expect(screen.getByText("UNKNOWN_ERROR")).toBeDefined();
    expect(container.textContent).not.toContain("SOME_RAW_UPSTREAM_CODE");
    expect(container.textContent).not.toContain("raw upstream failure message");
    expect(container.textContent).toContain("未知错误");
  });

  it("无权限态：说明原因与返回入口", () => {
    render(<ForbiddenState />);
    expect(screen.getByRole("alert")).toBeDefined();
    expect(screen.getByText("无权限访问")).toBeDefined();
    expect(screen.getByRole("link", { name: "返回讲义工作台" }).getAttribute("href")).toBe(
      "/handouts",
    );
  });

  it("降级态：写明原因与下一步，可重试", () => {
    const onRetry = vi.fn<() => void>();
    const { container } = render(
      <DegradedState
        title="原文定位降级"
        reason="未在本地原件中定位（降级展示）"
        suggestion="重新导入原件后再试"
        onRetry={onRetry}
      />,
    );
    expect(container.querySelector('[data-state="degraded"]')).not.toBeNull();
    expect(screen.getByText("未在本地原件中定位（降级展示）")).toBeDefined();
    expect(screen.getByText("下一步：重新导入原件后再试")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("StatusBadge（文字 + 图标 + 语义色）", () => {
  it("已知枚举渲染文案、图标与语义色类", () => {
    const copy = getVersionStatusCopy("succeeded");
    const { container } = render(<StatusBadge copy={copy} contextLabel="解析状态" />);
    expect(screen.getByText("解析成功")).toBeDefined();
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.textContent).toContain("解析成功");
    const badge = screen.getByLabelText("解析状态：解析成功");
    expect(badge.className).toContain("text-status-success");
  });

  it("未知枚举显示「未知状态」", () => {
    render(<StatusBadge copy={UNKNOWN_STATUS_COPY} />);
    expect(screen.getByText("未知状态")).toBeDefined();
  });
});
