// @vitest-environment jsdom
import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({
  pathname: "/handouts",
  searchParams: new URLSearchParams(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => navigation.searchParams,
}));

vi.mock("next/link", () => ({
  default: (props: {
    href: string;
    children?: React.ReactNode;
    className?: string;
    "aria-current"?: "page";
    "aria-label"?: string;
  }) => (
    <a
      href={props.href}
      className={props.className}
      aria-current={props["aria-current"]}
      aria-label={props["aria-label"]}
    >
      {props.children}
    </a>
  ),
}));

import { AdapterProvider } from "../../src/adapters/provider";
import { throwAppError } from "../../src/adapters/app-error";
import { createFixtureCloudAdapter } from "../../src/adapters/fixtures/fixture-cloud-adapter";
import { createFixtureDesktopAdapter } from "../../src/adapters/fixtures/fixture-desktop-adapter";
import { FIXTURE_IDS } from "../../src/adapters/fixtures/fixture-data";
import { AccountMenu } from "../../src/features/shell/account-menu";
import { AppContextProvider, useAppContext } from "../../src/features/shell/app-context";
import { AppShell } from "../../src/features/shell/app-shell";
import { Sidebar } from "../../src/features/shell/sidebar";
import { RuntimeStatusProvider, useRuntimeStatus } from "../../src/features/shell/runtime-status";
import { APP_CONTEXT_STORAGE_KEY } from "../../src/lib/context-storage";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_HANDOUT_FIXTURE_MODE", "1");
  vi.stubEnv("NODE_ENV", "test");
  navigation.pathname = "/handouts";
  navigation.searchParams = new URLSearchParams();
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  window.sessionStorage.clear();
});

describe("全局壳（AppShell）", () => {
  it("渲染侧边导航、顶栏、上下文选择器、同步 / 账号状态与 fixture 徽标", async () => {
    render(
      <AppShell>
        <div>页面占位主体</div>
      </AppShell>,
    );

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.textContent).toContain("课程讲义问答与评估系统");
    expect(screen.getByText("页面占位主体")).toBeDefined();
    expect(screen.getByText("占位 / 示例数据")).toBeDefined();

    const nav = screen.getByRole("navigation", { name: "功能导航" });
    const links = within(nav).getAllByRole("link");
    expect(links).toHaveLength(6);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/handouts",
      "/knowledge-base",
      "/qa",
      "/evaluation",
      "/reports",
      "/settings",
    ]);
    expect(
      within(nav)
        .getByRole("link", { name: /讲义工作台/ })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(within(nav).getByRole("link", { name: /报告/ }).getAttribute("aria-current")).toBeNull();

    await waitFor(() => {
      expect(screen.getByLabelText("账号状态：已登录")).toBeDefined();
    });
    await waitFor(() => {
      expect(screen.getAllByText("同步已关闭").length).toBeGreaterThan(0);
    });
    // 不写 localStorage，sessionStorage 初始为空（仅选择后写 ID）
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("选择课程 → 讲义 → 版本后按 ID 持久化到 sessionStorage", async () => {
    render(
      <AppShell>
        <div>主体</div>
      </AppShell>,
    );

    const courseSelect = (await screen.findByLabelText("选择课程")) as HTMLSelectElement;
    await waitFor(() => {
      expect(courseSelect.disabled).toBe(false);
      expect(within(courseSelect).getAllByRole("option").length).toBeGreaterThan(1);
    });
    fireEvent.change(courseSelect, { target: { value: FIXTURE_IDS.courseDs } });

    const handoutSelect = (await screen.findByLabelText("选择讲义")) as HTMLSelectElement;
    await waitFor(() => {
      expect(handoutSelect.disabled).toBe(false);
      expect(within(handoutSelect).getAllByRole("option").length).toBeGreaterThan(1);
    });
    fireEvent.change(handoutSelect, { target: { value: FIXTURE_IDS.handoutDs } });

    const versionSelect = (await screen.findByLabelText("选择版本")) as HTMLSelectElement;
    await waitFor(() => {
      expect(versionSelect.disabled).toBe(false);
      expect(within(versionSelect).getAllByRole("option").length).toBeGreaterThan(1);
    });
    fireEvent.change(versionSelect, { target: { value: FIXTURE_IDS.versionPdf } });

    await waitFor(() => {
      const raw = window.sessionStorage.getItem(APP_CONTEXT_STORAGE_KEY);
      expect(raw).not.toBeNull();
      expect(JSON.parse(raw ?? "{}")).toEqual({
        selectedCourseId: FIXTURE_IDS.courseDs,
        selectedHandoutId: FIXTURE_IDS.handoutDs,
        selectedHandoutVersionId: FIXTURE_IDS.versionPdf,
      });
      expect(raw).not.toMatch(/token|question|answer|secret/i);
    });
    expect(window.localStorage.length).toBe(0);
  });

  it("从 sessionStorage 恢复上下文选择；URL 路径参数优先写入上下文", async () => {
    window.sessionStorage.setItem(
      APP_CONTEXT_STORAGE_KEY,
      JSON.stringify({ selectedCourseId: FIXTURE_IDS.courseDs }),
    );
    navigation.pathname = `/handouts/${FIXTURE_IDS.versionPdf}/structure`;
    render(
      <AppShell>
        <div>主体</div>
      </AppShell>,
    );

    await waitFor(() => {
      const courseSelect = screen.getByLabelText("选择课程") as HTMLSelectElement;
      expect(courseSelect.value).toBe(FIXTURE_IDS.courseDs);
    });
    await waitFor(() => {
      const versionSelect = screen.getByLabelText("选择版本") as HTMLSelectElement;
      expect(versionSelect.value).toBe(FIXTURE_IDS.versionPdf);
    });
    await waitFor(() => {
      const raw = window.sessionStorage.getItem(APP_CONTEXT_STORAGE_KEY);
      expect(JSON.parse(raw ?? "{}")).toMatchObject({
        selectedCourseId: FIXTURE_IDS.courseDs,
        selectedHandoutVersionId: FIXTURE_IDS.versionPdf,
      });
    });
    // 顶部导航继续高亮讲义工作台
    const nav = screen.getByRole("navigation", { name: "功能导航" });
    expect(
      within(nav)
        .getByRole("link", { name: /讲义工作台/ })
        .getAttribute("aria-current"),
    ).toBe("page");
  });

  it("知识库视图 query 参数 handoutVersionId 同步到上下文并回填所属课程 / 讲义", async () => {
    navigation.pathname = "/knowledge-base";
    navigation.searchParams = new URLSearchParams(`handoutVersionId=${FIXTURE_IDS.versionDocx}`);
    render(
      <AppShell>
        <div>主体</div>
      </AppShell>,
    );
    await waitFor(() => {
      const raw = window.sessionStorage.getItem(APP_CONTEXT_STORAGE_KEY);
      expect(JSON.parse(raw ?? "{}")).toEqual({
        selectedCourseId: FIXTURE_IDS.courseCn,
        selectedHandoutId: FIXTURE_IDS.handoutCn,
        selectedHandoutVersionId: FIXTURE_IDS.versionDocx,
      });
    });
    await waitFor(() => {
      expect((screen.getByLabelText("选择课程") as HTMLSelectElement).value).toBe(
        FIXTURE_IDS.courseCn,
      );
    });
    await waitFor(() => {
      expect((screen.getByLabelText("选择讲义") as HTMLSelectElement).value).toBe(
        FIXTURE_IDS.handoutCn,
      );
    });
    await waitFor(() => {
      expect((screen.getByLabelText("选择版本") as HTMLSelectElement).value).toBe(
        FIXTURE_IDS.versionDocx,
      );
    });
  });

  it("URL 同步后用户通过顶栏改选版本不被 URL 值改回", async () => {
    navigation.pathname = "/knowledge-base";
    navigation.searchParams = new URLSearchParams(`handoutVersionId=${FIXTURE_IDS.versionDocx}`);
    render(
      <AppShell>
        <div>主体</div>
      </AppShell>,
    );
    const versionSelect = (await screen.findByLabelText("选择版本")) as HTMLSelectElement;
    await waitFor(() => {
      expect(versionSelect.value).toBe(FIXTURE_IDS.versionDocx);
    });
    // 改选同一讲义下的另一版本（versionPptx 与 versionDocx 同属课程 / 讲义）
    fireEvent.change(versionSelect, { target: { value: FIXTURE_IDS.versionPptx } });
    await waitFor(() => {
      expect(versionSelect.value).toBe(FIXTURE_IDS.versionPptx);
    });
    await waitFor(() => {
      const raw = window.sessionStorage.getItem(APP_CONTEXT_STORAGE_KEY);
      expect(JSON.parse(raw ?? "{}")).toMatchObject({
        selectedHandoutVersionId: FIXTURE_IDS.versionPptx,
      });
    });
  });

  it("离开带版本参数的 URL 后改选版本，再返回同一 URL 会重新同步上下文（阻塞 1 回归）", async () => {
    navigation.pathname = `/handouts/${FIXTURE_IDS.versionDocx}/structure`;
    navigation.searchParams = new URLSearchParams();
    const { rerender } = render(
      <AppShell>
        <div>主体</div>
      </AppShell>,
    );
    const versionSelect = (await screen.findByLabelText("选择版本")) as HTMLSelectElement;
    await waitFor(() => {
      expect(versionSelect.value).toBe(FIXTURE_IDS.versionDocx);
    });

    // 离开带版本参数的 URL：去重标记重置
    navigation.pathname = "/handouts";
    rerender(
      <AppShell>
        <div>主体</div>
      </AppShell>,
    );
    await waitFor(() => {
      expect(versionSelect.value).toBe(FIXTURE_IDS.versionDocx);
    });

    // 通过顶栏改选另一版本
    fireEvent.change(versionSelect, { target: { value: FIXTURE_IDS.versionPptx } });
    await waitFor(() => {
      expect(versionSelect.value).toBe(FIXTURE_IDS.versionPptx);
    });

    // 返回同一 URL：URL 参数优先，重新同步回 versionDocx
    navigation.pathname = `/handouts/${FIXTURE_IDS.versionDocx}/structure`;
    rerender(
      <AppShell>
        <div>主体</div>
      </AppShell>,
    );
    await waitFor(() => {
      expect(versionSelect.value).toBe(FIXTURE_IDS.versionDocx);
    });
    await waitFor(() => {
      const raw = window.sessionStorage.getItem(APP_CONTEXT_STORAGE_KEY);
      expect(JSON.parse(raw ?? "{}")).toMatchObject({
        selectedHandoutVersionId: FIXTURE_IDS.versionDocx,
      });
    });
  });

  it("恢复旧讲义上下文后进入另一讲义版本的 URL，课程 / 讲义 / 版本联动更新且版本可选中（阻塞 2 回归）", async () => {
    window.sessionStorage.setItem(
      APP_CONTEXT_STORAGE_KEY,
      JSON.stringify({
        selectedCourseId: FIXTURE_IDS.courseDs,
        selectedHandoutId: FIXTURE_IDS.handoutDs,
      }),
    );
    navigation.pathname = `/handouts/${FIXTURE_IDS.versionDocx}/structure`;
    navigation.searchParams = new URLSearchParams();
    render(
      <AppShell>
        <div>主体</div>
      </AppShell>,
    );
    const versionSelect = (await screen.findByLabelText("选择版本")) as HTMLSelectElement;
    const courseSelect = screen.getByLabelText("选择课程") as HTMLSelectElement;
    const handoutSelect = screen.getByLabelText("选择讲义") as HTMLSelectElement;

    await waitFor(() => {
      expect(courseSelect.value).toBe(FIXTURE_IDS.courseCn);
    });
    await waitFor(() => {
      expect(handoutSelect.value).toBe(FIXTURE_IDS.handoutCn);
    });
    await waitFor(() => {
      expect(versionSelect.value).toBe(FIXTURE_IDS.versionDocx);
    });
    const raw = window.sessionStorage.getItem(APP_CONTEXT_STORAGE_KEY);
    expect(JSON.parse(raw ?? "{}")).toEqual({
      selectedCourseId: FIXTURE_IDS.courseCn,
      selectedHandoutId: FIXTURE_IDS.handoutCn,
      selectedHandoutVersionId: FIXTURE_IDS.versionDocx,
    });
  });

  it("同一版本 ID 出现在另一路由时仍按 URL 重新同步上下文（阻塞 1 补充回归）", async () => {
    navigation.pathname = `/handouts/${FIXTURE_IDS.versionDocx}/structure`;
    navigation.searchParams = new URLSearchParams();
    const { rerender } = render(
      <AppShell>
        <div>主体</div>
      </AppShell>,
    );
    const versionSelect = (await screen.findByLabelText("选择版本")) as HTMLSelectElement;
    await waitFor(() => {
      expect(versionSelect.value).toBe(FIXTURE_IDS.versionDocx);
    });

    // 用户通过顶栏改选同一讲义下的另一版本（URL 仍为 versionDocx）
    fireEvent.change(versionSelect, { target: { value: FIXTURE_IDS.versionPptx } });
    await waitFor(() => {
      expect(versionSelect.value).toBe(FIXTURE_IDS.versionPptx);
    });

    // 导航到携带同一版本 ID 的另一路由：去重键 pathname + versionId 变化，重新按 URL 同步
    navigation.pathname = "/knowledge-base";
    navigation.searchParams = new URLSearchParams(`handoutVersionId=${FIXTURE_IDS.versionDocx}`);
    rerender(
      <AppShell>
        <div>主体</div>
      </AppShell>,
    );
    await waitFor(() => {
      expect(versionSelect.value).toBe(FIXTURE_IDS.versionDocx);
    });
  });

  it("URL 指向不存在的版本时保留现有课程 / 讲义上下文，不误清空", async () => {
    window.sessionStorage.setItem(
      APP_CONTEXT_STORAGE_KEY,
      JSON.stringify({
        selectedCourseId: FIXTURE_IDS.courseDs,
        selectedHandoutId: FIXTURE_IDS.handoutDs,
      }),
    );
    navigation.pathname = "/handouts/00000000-0000-4000-8000-000000000000/structure";
    navigation.searchParams = new URLSearchParams();
    render(
      <AppShell>
        <div>主体</div>
      </AppShell>,
    );
    const courseSelect = (await screen.findByLabelText("选择课程")) as HTMLSelectElement;
    const versionSelect = screen.getByLabelText("选择版本") as HTMLSelectElement;
    await waitFor(() => {
      expect(courseSelect.value).toBe(FIXTURE_IDS.courseDs);
    });
    // 等待未知版本的 getVersion 解析失败后仍保持原上下文
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(courseSelect.value).toBe(FIXTURE_IDS.courseDs);
    expect((screen.getByLabelText("选择讲义") as HTMLSelectElement).value).toBe(
      FIXTURE_IDS.handoutDs,
    );
    expect(versionSelect.value).toBe("");
    const raw = window.sessionStorage.getItem(APP_CONTEXT_STORAGE_KEY);
    expect(JSON.parse(raw ?? "{}")).toEqual({
      selectedCourseId: FIXTURE_IDS.courseDs,
      selectedHandoutId: FIXTURE_IDS.handoutDs,
    });
  });
});

describe("Sidebar 高亮与路径匹配", () => {
  it("按当前路径高亮对应导航项（含子路由）", () => {
    navigation.pathname = "/reports/batch-1";
    const { unmount } = render(<Sidebar />);
    const nav = screen.getByRole("navigation", { name: "功能导航" });
    expect(within(nav).getByRole("link", { name: /报告/ }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(
      within(nav)
        .getByRole("link", { name: /讲义工作台/ })
        .getAttribute("aria-current"),
    ).toBeNull();
    unmount();

    navigation.pathname = "/handouts/v1/structure";
    render(<Sidebar />);
    const nav2 = screen.getByRole("navigation", { name: "功能导航" });
    expect(
      within(nav2)
        .getByRole("link", { name: /讲义工作台/ })
        .getAttribute("aria-current"),
    ).toBe("page");
  });
});

function RuntimeProbe(): React.ReactNode {
  const { online, sync, session, loading } = useRuntimeStatus();
  return (
    <div data-testid="runtime-probe">
      {`online=${String(online)};sync=${sync.switch}:${sync.availability};session=${session.status};loading=${String(loading)}`}
    </div>
  );
}

describe("RuntimeStatusProvider", () => {
  it("读取同步开关（IPC）与会话（BFF）并聚合在线状态", async () => {
    const desktop = createFixtureDesktopAdapter();
    desktop.sync.getState = async () => ({ switch: "on", availability: "available" });
    const cloud = createFixtureCloudAdapter({ session: "anonymous" });
    render(
      <AdapterProvider desktop={desktop} cloud={cloud}>
        <RuntimeStatusProvider>
          <RuntimeProbe />
        </RuntimeStatusProvider>
      </AdapterProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("runtime-probe").textContent).toBe(
        "online=true;sync=on:available;session=anonymous;loading=false",
      );
    });

    fireEvent(window, new Event("offline"));
    await waitFor(() => {
      expect(screen.getByTestId("runtime-probe").textContent).toContain("online=false");
    });
    fireEvent(window, new Event("online"));
    await waitFor(() => {
      expect(screen.getByTestId("runtime-probe").textContent).toContain("online=true");
    });
  });

  it("IPC 未接入 / 会话读取失败降级为 unknown + not_connected 与 unavailable（按关闭 / 未登录口径）", async () => {
    const desktop = createFixtureDesktopAdapter();
    desktop.sync.getState = async () => {
      throwAppError("IPC_UNAVAILABLE", "本地桌面服务不可用");
    };
    const cloud = createFixtureCloudAdapter();
    cloud.auth.getSession = async () => {
      throwAppError("NOT_IMPLEMENTED", "云端能力尚未接入");
    };
    render(
      <AdapterProvider desktop={desktop} cloud={cloud}>
        <RuntimeStatusProvider>
          <RuntimeProbe />
        </RuntimeStatusProvider>
      </AdapterProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("runtime-probe").textContent).toBe(
        "online=true;sync=unknown:not_connected;session=unavailable;loading=false",
      );
    });
  });

  it("Provider 外使用 hooks 抛出可读错误", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<RuntimeProbe />)).toThrow(/RuntimeStatusProvider/);
    expect(() =>
      render(<AccountMenu session={{ status: "anonymous", user: null, workspace: null }} />),
    ).not.toThrow();
    consoleError.mockRestore();
  });
});

function ContextProbe(): React.ReactNode {
  const { selectedCourseId, error } = useAppContext();
  return (
    <div data-testid="context-probe">{`course=${selectedCourseId ?? "none"};error=${error?.code ?? "none"}`}</div>
  );
}

describe("AppContextProvider 错误降级", () => {
  it("桌面适配器不可用时记录错误但不崩溃（上下文降级）", async () => {
    const desktop = createFixtureDesktopAdapter();
    desktop.course.list = async () => {
      throwAppError("IPC_UNAVAILABLE", "本地桌面服务不可用");
    };
    render(
      <AdapterProvider desktop={desktop} cloud={createFixtureCloudAdapter()}>
        <AppContextProvider>
          <ContextProbe />
        </AppContextProvider>
      </AdapterProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId("context-probe").textContent).toBe(
        "course=none;error=IPC_UNAVAILABLE",
      );
    });
  });
});

describe("AccountMenu 会话状态", () => {
  it("展示已登录 / 未登录 / 状态未知", () => {
    const { unmount } = render(
      <AccountMenu
        session={{
          status: "authenticated",
          user: { id: "user-1", displayName: "合成样例用户", email: "fixture@example.edu" },
          workspace: { id: "ws-1" },
        }}
      />,
    );
    expect(screen.getByLabelText("账号状态：已登录")).toBeDefined();
    expect(screen.getByText("已登录")).toBeDefined();
    expect(screen.queryByText("合成样例用户")).toBeNull();
    unmount();

    const anonymous = render(
      <AccountMenu session={{ status: "anonymous", user: null, workspace: null }} />,
    );
    expect(screen.getByLabelText("账号状态：未登录")).toBeDefined();
    anonymous.unmount();

    render(
      <AccountMenu
        session={{
          status: "unavailable",
          reason: "READ_FAILED",
          user: null,
          workspace: null,
        }}
      />,
    );
    expect(screen.getByLabelText("账号状态：状态未知")).toBeDefined();
  });
});
