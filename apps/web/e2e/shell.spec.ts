import { expect, test, type Page } from "@playwright/test";

/** 渲染端 fixture 模式（NEXT_PUBLIC_HANDOUT_FIXTURE_MODE=1）下的合成 ID（与 fixture-data.ts 同值）。 */
const RENDERER_FIXTURES = {
  courseDs: "11111111-1111-4111-8111-111111111101",
  handoutDs: "22222222-2222-4222-8222-222222222201",
  versionPdf: "33333333-3333-4333-8333-333333333301",
  versionDocx: "33333333-3333-4333-8333-333333333303",
  batchCompleted: "66666666-6666-4666-8666-666666666601",
} as const;

interface BrowserIssues {
  consoleErrors: string[];
  pageErrors: string[];
  hydrationWarnings: string[];
  externalRequests: string[];
}

const originOf = (url: string): string => {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
};

/**
 * 收集页面运行期问题：console.error、未捕获异常、hydration 警告与外部域请求（FOMA-33 T3 / AC-01 / AC-42）。
 * Next.js dev 模式下的 HMR / 资源与同源 BFF 请求不计入外部请求。
 */
async function attachIssueCollector(page: Page, baseURL: string): Promise<BrowserIssues> {
  const issues: BrowserIssues = {
    consoleErrors: [],
    pageErrors: [],
    hydrationWarnings: [],
    externalRequests: [],
  };
  const baseOrigin = originOf(baseURL);
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error") {
      issues.consoleErrors.push(text);
    }
    if (/hydrat/i.test(text)) {
      issues.hydrationWarnings.push(text);
    }
  });
  page.on("pageerror", (error) => {
    issues.pageErrors.push(error.message);
  });
  page.on("request", (request) => {
    const url = request.url();
    if (url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("about:")) {
      return;
    }
    if (originOf(url) !== baseOrigin) {
      issues.externalRequests.push(url);
    }
  });
  return issues;
}

test.describe("全局壳与路由（FOMA-33 切片 2：T3）", () => {
  test("/ 重定向 /handouts；全局壳、导航高亮、同步 / 账号状态与 fixture 徽标可见且无 hydration 报错", async ({
    page,
    baseURL,
  }) => {
    const issues = await attachIssueCollector(page, baseURL ?? "http://127.0.0.1:3100");
    await page.goto("/");

    await expect(page).toHaveURL(/\/handouts$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("课程讲义问答与评估系统");
    await expect(page.getByRole("heading", { level: 2 })).toHaveText("讲义工作台");
    await expect(page.getByTestId("fixture-mode-badge")).toHaveText("占位 / 示例数据");

    const nav = page.getByRole("navigation", { name: "功能导航" });
    for (const label of ["讲义工作台", "知识库视图", "问答", "评测", "报告", "设置"]) {
      await expect(nav.getByRole("link", { name: new RegExp(label) })).toBeVisible();
    }
    await expect(nav.getByRole("link", { name: /讲义工作台/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("link", { name: /同步状态：同步已关闭/ })).toBeVisible();
    await expect(page.getByLabel("账号状态：已登录")).toBeVisible();

    // 1280×800 下无横向溢出
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);

    // 无浏览器持久化数据（初始不写 localStorage / sessionStorage）
    const storage = await page.evaluate(() => ({
      local: window.localStorage.length,
      session: window.sessionStorage.length,
    }));
    expect(storage).toEqual({ local: 0, session: 0 });

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.pageErrors).toEqual([]);
    expect(issues.hydrationWarnings).toEqual([]);
    expect(issues.externalRequests).toEqual([]);
  });

  test("顶栏上下文选择器：课程 → 讲义 → 版本；仅 ID 持久化到 sessionStorage", async ({
    page,
  }) => {
    await page.goto("/handouts");
    const courseSelect = page.getByLabel("选择课程");
    await expect(courseSelect).toBeEnabled();
    await courseSelect.selectOption(RENDERER_FIXTURES.courseDs);

    const handoutSelect = page.getByLabel("选择讲义");
    await expect(handoutSelect).toBeEnabled();
    await handoutSelect.selectOption(RENDERER_FIXTURES.handoutDs);

    const versionSelect = page.getByLabel("选择版本");
    await expect(versionSelect).toBeEnabled();
    await versionSelect.selectOption(RENDERER_FIXTURES.versionPdf);

    const stored = await page.evaluate(() => {
      const raw = window.sessionStorage.getItem("handout:app-context");
      return {
        raw,
        local: window.localStorage.length,
        keys: Object.keys(window.sessionStorage),
      };
    });
    expect(stored.raw).not.toBeNull();
    expect(JSON.parse(stored.raw ?? "{}")).toMatchObject({
      selectedCourseId: RENDERER_FIXTURES.courseDs,
      selectedHandoutId: RENDERER_FIXTURES.handoutDs,
      selectedHandoutVersionId: RENDERER_FIXTURES.versionPdf,
    });
    expect(stored.raw ?? "").not.toMatch(/token|secret|password|question/i);
    expect(stored.local).toBe(0);
    expect(stored.keys).toEqual(["handout:app-context"]);
  });

  test("全部工作区路由可渲染，导航点击更新 URL，无运行时错误", async ({ page, baseURL }) => {
    const issues = await attachIssueCollector(page, baseURL ?? "http://127.0.0.1:3100");
    const routes: Array<[string, string]> = [
      ["/handouts", "讲义工作台"],
      ["/knowledge-base", "知识库视图"],
      ["/qa", "问答"],
      ["/evaluation", "评测"],
      ["/reports", "报告"],
      [`/reports/${RENDERER_FIXTURES.batchCompleted}`, "单批次分析报告"],
      ["/settings", "设置"],
      [`/handouts/${RENDERER_FIXTURES.versionPdf}/structure`, "结构校正"],
    ];
    for (const [route, title] of routes) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 2 })).toHaveText(title);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(
        "课程讲义问答与评估系统",
      );
    }

    // 点击侧边导航更新 URL 并高亮当前项
    await page.goto("/handouts");
    const nav = page.getByRole("navigation", { name: "功能导航" });
    await nav.getByRole("link", { name: /报告/ }).click();
    await expect(page).toHaveURL(/\/reports$/);
    await expect(nav.getByRole("link", { name: /报告/ })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { level: 2 })).toHaveText("报告");

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.pageErrors).toEqual([]);
    expect(issues.hydrationWarnings).toEqual([]);
    expect(issues.externalRequests).toEqual([]);
  });

  test("结构校正路径参数与知识库查询参数同步到顶栏版本选择器", async ({ page }) => {
    await page.goto(`/handouts/${RENDERER_FIXTURES.versionPdf}/structure`);
    await expect(page.getByText(`当前讲义版本：${RENDERER_FIXTURES.versionPdf}`)).toBeVisible();
    const versionSelect = page.getByLabel("选择版本");
    await expect(versionSelect).toHaveValue(RENDERER_FIXTURES.versionPdf);

    await page.goto(`/knowledge-base?handoutVersionId=${RENDERER_FIXTURES.versionDocx}`);
    await expect(page.getByLabel("选择版本")).toHaveValue(RENDERER_FIXTURES.versionDocx);
  });

  test("/login 独立极简布局；未知路径显示 404 并可返回", async ({ page, baseURL }) => {
    const issues = await attachIssueCollector(page, baseURL ?? "http://127.0.0.1:3100");
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("登录");
    await expect(page.getByRole("navigation", { name: "功能导航" })).toHaveCount(0);

    await page.goto("/this-route-does-not-exist");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("404");
    await page.getByRole("link", { name: "返回讲义工作台" }).click();
    await expect(page).toHaveURL(/\/handouts$/);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText("讲义工作台");

    expect(issues.pageErrors).toEqual([]);
    expect(issues.hydrationWarnings).toEqual([]);
  });
});
