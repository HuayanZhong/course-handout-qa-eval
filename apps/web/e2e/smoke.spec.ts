import { expect, test, type Page } from "@playwright/test";

import {
  E2E_DESKTOP_API_FIXTURES as FIXTURES,
  installMockDesktopApi,
} from "./fixtures/mock-desktop-api";

interface DesktopApiInvocation {
  /** `getAppInfo` 返回裸 `AppInfo`（无 `ok` 信封）；其余通道为 `IpcResult<T>`。 */
  ok?: boolean;
  data?: Record<string, unknown>;
  error?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * 经页面上下文调用注入的 mock `window.desktopAPI`（模拟渲染端 adapter 的解包前原始响应）。
 * 仅用于测试基建 smoke：确认 addInitScript 注入与 IpcResult 信封 / 裸 AppInfo 形状。
 */
async function invokeDesktopApi(
  page: Page,
  method: string,
  input?: unknown,
): Promise<DesktopApiInvocation> {
  const result = await page.evaluate(
    async ({ method: methodPath, input: arg }) => {
      const root = (window as unknown as { desktopAPI?: Record<string, unknown> }).desktopAPI;
      const keys = methodPath.split(".");
      let owner: unknown = root;
      for (const key of keys.slice(0, -1)) {
        owner = (owner as Record<string, unknown> | undefined)?.[key];
      }
      const fn = (owner as Record<string, unknown> | undefined)?.[keys[keys.length - 1] ?? ""];
      if (typeof fn !== "function") {
        return {
          ok: false,
          error: { code: "IPC_UNAVAILABLE", message: `mock 缺少通道 ${methodPath}` },
        };
      }
      const value = await (fn as (arg?: unknown) => unknown).call(owner, arg);
      return value as Record<string, unknown>;
    },
    { method, input },
  );
  return result as unknown as DesktopApiInvocation;
}

test.describe("测试基建 smoke：mock desktopAPI 注入与同源约束（FOMA-33 T2）", () => {
  test("根页面可渲染；getAppInfo 返回裸 AppInfo、其余返回 IpcResult 信封且不写浏览器存储", async ({
    page,
  }) => {
    await installMockDesktopApi(page);
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1 })).toContainText("课程讲义问答与评估系统");

    // 契约 getAppInfo(): Promise<AppInfo> 返回裸 { name, version }（非 IpcResult，与真实 preload 一致）。
    const appInfo = await invokeDesktopApi(page, "getAppInfo");
    expect(appInfo).toMatchObject({
      name: "课程讲义问答与评估系统",
      version: "0.0.0-e2e-fixture",
    });
    expect("ok" in appInfo).toBe(false);

    const courses = await invokeDesktopApi(page, "course.list");
    expect(courses).toMatchObject({
      ok: true,
      data: { courses: [{ courseId: FIXTURES.courseId }] },
    });

    const version = await invokeDesktopApi(page, "handout.getVersion", {
      handoutVersionId: FIXTURES.pdfVersionId,
    });
    expect(version).toMatchObject({
      ok: true,
      data: {
        handoutVersionId: FIXTURES.pdfVersionId,
        versionStatus: "succeeded",
        pageIndexKind: "pdf_physical",
        localSourceAvailable: true,
      },
    });

    const storage = await page.evaluate(() => ({
      local: window.localStorage.length,
      session: window.sessionStorage.length,
    }));
    expect(storage).toEqual({ local: 0, session: 0 });
  });

  test("错误保真：未知讲义版本返回 ok:false + HANDOUT_VERSION_NOT_FOUND，脱敏无堆栈", async ({
    page,
  }) => {
    await installMockDesktopApi(page);
    await page.goto("/");

    const result = await invokeDesktopApi(page, "handout.getVersion", {
      handoutVersionId: "e2e-unknown-version",
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "HANDOUT_VERSION_NOT_FOUND", retryable: false },
    });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("stack");
    expect(serialized).not.toContain("token");
    expect(serialized).not.toContain("secret");
  });

  test("source.locate 四状态均为 ok:true 结果（R4 降级不当错误）", async ({ page }) => {
    await installMockDesktopApi(page);
    await page.goto("/");

    const located = await invokeDesktopApi(page, "source.locate", {
      handoutVersionId: FIXTURES.pdfVersionId,
      page: 3,
      charStart: 0,
      charEnd: 5,
    });
    expect(located).toMatchObject({
      ok: true,
      data: { status: "located", pageIndexKind: "pdf_physical", page: 3 },
    });

    const degraded = await invokeDesktopApi(page, "source.locate", {
      handoutVersionId: FIXTURES.docxVersionId,
      page: 2,
      charStart: 0,
      charEnd: 5,
    });
    expect(degraded).toMatchObject({
      ok: true,
      data: { status: "located_degraded", pageIndexKind: "docx_logical_page" },
    });

    const sourceMissing = await invokeDesktopApi(page, "source.locate", {
      handoutVersionId: FIXTURES.missingSourceVersionId,
      page: 1,
    });
    expect(sourceMissing).toMatchObject({
      ok: true,
      data: { status: "source_missing" },
    });

    // locate_failed 为契约合法入参下的预期降级：quotedText 未在正文中匹配 / 区间越界。
    const locateFailed = await invokeDesktopApi(page, "source.locate", {
      handoutVersionId: FIXTURES.pdfVersionId,
      page: 1,
      quotedText: "未出现在合成讲义正文中的引用文本（E2E）",
    });
    expect(locateFailed).toMatchObject({
      ok: true,
      data: { status: "locate_failed" },
    });

    // 契约非法入参不是降级结果：按 sourceLocateInputSchema 返回 VALIDATION_ERROR + detail.field。
    const invalidRange = await invokeDesktopApi(page, "source.locate", {
      handoutVersionId: FIXTURES.pdfVersionId,
      page: 1,
      charStart: 10,
      charEnd: 10,
    });
    expect(invalidRange).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR", detail: { field: "charEnd" } },
    });
    const unpairedRange = await invokeDesktopApi(page, "source.locate", {
      handoutVersionId: FIXTURES.pdfVersionId,
      page: 1,
      charStart: 0,
    });
    expect(unpairedRange).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR", detail: { field: "charStart" } },
    });
  });

  test("sync 未接入（availability != available）时 setEnabled 返回 NOT_IMPLEMENTED，状态保持契约合法", async ({
    page,
  }) => {
    await installMockDesktopApi(page, {
      sync: { switch: "unknown", availability: "not_connected" },
    });
    await page.goto("/");

    const state = await invokeDesktopApi(page, "sync.getState");
    expect(state).toMatchObject({
      ok: true,
      data: { switch: "unknown", availability: "not_connected" },
    });
    const setEnabled = await invokeDesktopApi(page, "sync.setEnabled", { enabled: true });
    expect(setEnabled).toMatchObject({ ok: false, error: { code: "NOT_IMPLEMENTED" } });
    const after = await invokeDesktopApi(page, "sync.getState");
    expect(after).toMatchObject({
      ok: true,
      data: { switch: "unknown", availability: "not_connected" },
    });
  });

  test("sync 默认关闭且可切换；course:create 与 export.printToPdf 校验/展示名", async ({
    page,
  }) => {
    await installMockDesktopApi(page);
    await page.goto("/");

    const initial = await invokeDesktopApi(page, "sync.getState");
    expect(initial).toMatchObject({
      ok: true,
      data: { switch: "off", availability: "available" },
    });

    const enabled = await invokeDesktopApi(page, "sync.setEnabled", { enabled: true });
    expect(enabled).toMatchObject({ ok: true, data: { switch: "on" } });

    const invalidCourse = await invokeDesktopApi(page, "course.create", { name: "   " });
    expect(invalidCourse).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR", detail: { field: "name" } },
    });
    const duplicatedCourse = await invokeDesktopApi(page, "course.create", {
      name: "数据结构（合成样例）",
    });
    expect(duplicatedCourse).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
    const createdCourse = await invokeDesktopApi(page, "course.create", {
      name: "计算机网络（合成样例）",
    });
    expect(createdCourse).toMatchObject({
      ok: true,
      data: { course: { name: "计算机网络（合成样例）" } },
    });
    const createdCourseId = createdCourse.data?.course as { courseId?: string } | undefined;
    expect(createdCourseId?.courseId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );

    const exported = await invokeDesktopApi(page, "export.printToPdf", {
      batchId: FIXTURES.batchId,
      suggestedFileName: "../../etc/报告.pdf",
    });
    expect(exported).toMatchObject({
      ok: true,
      data: { status: "saved", fileName: "报告.pdf" },
    });

    const invalid = await invokeDesktopApi(page, "export.printToPdf", { batchId: "" });
    expect(invalid).toMatchObject({
      ok: false,
      error: { code: "VALIDATION_ERROR", detail: { field: "batchId" } },
    });
  });

  test("网络与隐私边界：页面仅向同源发请求，无外域请求", async ({ page }) => {
    const origins = new Set<string>();
    page.on("request", (request) => {
      origins.add(new URL(request.url()).origin);
    });
    await installMockDesktopApi(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const pageOrigin = new URL(page.url()).origin;
    const allowedOrigins = new Set([
      pageOrigin,
      pageOrigin.replace(/^http/, "ws"),
      "null", // data: / blob: 资源
    ]);
    expect([...origins].filter((origin) => !allowedOrigins.has(origin))).toEqual([]);
  });
});
