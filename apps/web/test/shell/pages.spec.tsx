// @vitest-environment jsdom
import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${url};307;`,
    });
  },
}));

vi.mock("next/link", () => ({
  default: (props: { href: string; children?: React.ReactNode }) => (
    <a href={props.href}>{props.children}</a>
  ),
}));

import ErrorPage from "../../src/app/error";
import GlobalError from "../../src/app/global-error";
import NotFoundPage from "../../src/app/not-found";
import HomePage from "../../src/app/page";
import LoginPage from "../../src/app/(auth)/login/page";
import StructurePage from "../../src/app/(workspace)/handouts/[handoutVersionId]/structure/page";
import HandoutsPage from "../../src/app/(workspace)/handouts/page";
import KnowledgeBasePage from "../../src/app/(workspace)/knowledge-base/page";
import QaPage from "../../src/app/(workspace)/qa/page";
import EvaluationPage from "../../src/app/(workspace)/evaluation/page";
import ReportsPage from "../../src/app/(workspace)/reports/page";
import ReportBatchPage from "../../src/app/(workspace)/reports/[batchId]/page";
import SettingsPage from "../../src/app/(workspace)/settings/page";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("路由与错误边界（AC-01）", () => {
  it("/ 重定向到 /handouts", () => {
    let caught: unknown;
    try {
      HomePage();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    const digest = (caught as { digest?: string }).digest ?? "";
    expect(digest).toContain("NEXT_REDIRECT");
    expect(digest).toContain("/handouts");
  });

  it("error.tsx：显示页面异常与重试 / 返回，不展示原始错误信息与堆栈，日志仅脱敏元数据", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const retry = vi.fn<() => void>();
    const { container } = render(
      <ErrorPage error={new Error("secret token=abc stack trace")} retry={retry} />,
    );
    expect(screen.getByText("页面出现异常")).toBeDefined();
    expect(screen.getByText("UNKNOWN_ERROR")).toBeDefined();
    expect(container.textContent).not.toContain("secret token");
    expect(container.textContent).not.toContain("stack trace");
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "返回讲义工作台" }).getAttribute("href")).toBe(
      "/handouts",
    );

    expect(consoleError).toHaveBeenCalledTimes(1);
    const logged = String(consoleError.mock.calls[0]?.[0]);
    expect(logged).not.toContain("secret");
    expect(JSON.parse(logged)).toMatchObject({ event: "render.error", errorCode: "UNKNOWN_ERROR" });
  });

  it("error.tsx：已知 AppError 错误码原样展示，digest 作为错误标识记录", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ErrorPage
        error={{
          code: "FORBIDDEN",
          message: "无权访问该资源",
          retryable: false,
          digest: "digest-123",
        }}
        retry={vi.fn<() => void>()}
      />,
    );
    expect(screen.getByText("页面出现异常")).toBeDefined();
    expect(screen.getByText("FORBIDDEN")).toBeDefined();
    const logged = String(consoleError.mock.calls[0]?.[0]);
    expect(JSON.parse(logged)).toMatchObject({
      event: "render.error",
      errorCode: "FORBIDDEN",
      digest: "digest-123",
    });
  });

  it("global-error.tsx：自带 html/body，可重试", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const retry = vi.fn<() => void>();
    render(<GlobalError error={new Error("boom")} retry={retry} />);
    expect(screen.getByText("页面出现异常")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(retry).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it("not-found.tsx：404 与返回入口", () => {
    render(<NotFoundPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("404");
    expect(screen.getByRole("link", { name: "返回讲义工作台" }).getAttribute("href")).toBe(
      "/handouts",
    );
  });
});

describe("路由占位页（切片 2）与 /login 独立布局", () => {
  it("讲义工作台等占位页渲染页面标题与占位标记", () => {
    const pages: Array<[React.ReactElement, string]> = [
      [<HandoutsPage key="handouts" />, "讲义工作台"],
      [<KnowledgeBasePage key="kb" />, "知识库视图"],
      [<QaPage key="qa" />, "问答"],
      [<EvaluationPage key="evaluation" />, "评测"],
      [<ReportsPage key="reports" />, "报告"],
      [<SettingsPage key="settings" />, "设置"],
    ];
    for (const [element, title] of pages) {
      const { unmount } = render(element);
      expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(title);
      expect(screen.getByText("占位页面")).toBeDefined();
      unmount();
    }
  });

  it("动态路由占位页展示路径参数", async () => {
    const structureElement = await StructurePage({
      params: Promise.resolve({ handoutVersionId: "version-123" }),
    });
    const { unmount } = render(structureElement);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("结构校正");
    expect(screen.getByText("当前讲义版本：version-123")).toBeDefined();
    unmount();

    const reportElement = await ReportBatchPage({
      params: Promise.resolve({ batchId: "batch-456" }),
    });
    render(reportElement);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("单批次分析报告");
    expect(screen.getByText("当前评测批次：batch-456")).toBeDefined();
  });

  it("/login：独立极简布局（无全局壳导航）与返回入口", () => {
    render(<LoginPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("登录");
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.getByRole("link", { name: "返回讲义工作台" }).getAttribute("href")).toBe(
      "/handouts",
    );
  });
});
