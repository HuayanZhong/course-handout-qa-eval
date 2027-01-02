import type { HandoutVersionSummary } from "@handout/contracts";
import type { Page } from "@playwright/test";

/**
 * E2E 用 `window.desktopAPI` mock（经 `page.addInitScript` 注入；FOMA-33 计划 v2 + v2.1 §3.5.2 / §3.8）。
 *
 * 约束：
 * - 只含合成 / 脱敏小样本与合成 UUID，不含真实讲义正文、密钥、token 或个人凭据；
 * - 除既有 `getAppInfo`（返回裸 `AppInfo`，与契约 `DesktopApi` / 真实 preload 一致）外，所有通道返回
 *   `IpcResult<T>` 信封（`{ ok: true; data }` | `{ ok: false; error }`），错误码按 v2.1
 *   （入参校验 `VALIDATION_ERROR` + `detail.field`、重名 `CONFLICT`、领域 `*_NOT_FOUND`）；
 * - 预期降级用 `ok: true` 结果状态表达（`source:locate` 的 `source_missing` / `located_degraded` / `locate_failed`），
 *   界面按 R4「未在本地原件中定位（降级展示）」呈现，不当成错误；
 * - 仅覆盖 FOMA-33 新增通道（`course:*`、`handout.list`、`handout.getVersion`、`sync:*`、`source:locate`、
 *   `export:printToPdf`）与既有 `app:info`；FOMA-30 通道（`handout.pickFile` / `handout.import` /
 *   `handout.discardCandidate` / `handout.listVersions`、`parse.*`、`structure.*`）待 FOMA-30 T1 契约合入后，
 *   以 `@handout/contracts/ipc` 的 `DesktopApi` 对齐补齐（此处不自造契约类型）。
 * - 状态保存在当前文档内存中，刷新 / 重新导航后回到初始夹具状态（mock 不写真实本地存储）。
 */

/** 合成讲义正文（E2E mock 用于合法触发 `locate_failed`：`quotedText` 未匹配或区间越界）。 */
export const E2E_HANDOUT_BODY_TEXT =
  "定义：栈是后进先出的线性表。结论：栈与队列都是受限的线性结构。";

export const E2E_DESKTOP_API_FIXTURES = {
  // 合法 UUID（计划 v2.1：夹具 ID 用有效 UUID，与契约 schema 对齐）；全部为合成 ID。
  courseId: "0b8f3c1e-2a4d-4e6f-8a01-000000000001",
  handoutId: "0b8f3c1e-2a4d-4e6f-8a01-000000000002",
  pdfVersionId: "0b8f3c1e-2a4d-4e6f-8a01-000000000101",
  pptxVersionId: "0b8f3c1e-2a4d-4e6f-8a01-000000000102",
  docxVersionId: "0b8f3c1e-2a4d-4e6f-8a01-000000000103",
  missingSourceVersionId: "0b8f3c1e-2a4d-4e6f-8a01-000000000104",
  batchId: "0b8f3c1e-2a4d-4e6f-8a01-000000000201",
  createdAt: "2027-01-01T00:00:00.000Z",
  updatedAt: "2027-01-01T00:05:00.000Z",
} as const;

/** 注入到页面的可序列化夹具状态（仅 E2E mock 数据；`versions` 直接复用契约 `HandoutVersionSummary`）。 */
export interface E2eDesktopApiState {
  courses: Array<{ courseId: string; name: string; createdAt?: string }>;
  handouts: Array<{ handoutId: string; courseId: string; title: string }>;
  versions: HandoutVersionSummary[];
  sync: {
    switch: "on" | "off" | "unknown";
    availability: "available" | "not_connected" | "read_failed";
  };
  versionSync: Record<string, { syncState: string; indexStatus: string }>;
  /** 合成讲义正文（相对 `normalizedBodyText` 的 locate 合法边界）。 */
  bodyText: string;
}

export function createE2eDesktopApiState(
  overrides: Partial<E2eDesktopApiState> = {},
): E2eDesktopApiState {
  const { courseId, handoutId, createdAt, updatedAt } = E2E_DESKTOP_API_FIXTURES;
  const baseVersion = {
    schemaVersion: 1 as const,
    courseId,
    handoutId,
    versionStatus: "succeeded" as const,
    structureVersion: 1,
    createdAt,
    updatedAt,
  };
  return {
    courses: [{ courseId, name: "数据结构（合成样例）", createdAt }],
    handouts: [{ handoutId, courseId, title: "第 1 章 线性表（合成样例）" }],
    versions: [
      {
        ...baseVersion,
        handoutVersionId: E2E_DESKTOP_API_FIXTURES.pdfVersionId,
        title: "第 1 章 线性表（合成样例 · PDF）",
        format: "pdf",
        totalPages: 12,
        pageIndexKind: "pdf_physical",
        localSourceAvailable: true,
      },
      {
        ...baseVersion,
        handoutVersionId: E2E_DESKTOP_API_FIXTURES.pptxVersionId,
        title: "第 2 章 计算机网络概述（合成样例 · PPTX）",
        format: "pptx",
        totalPages: 24,
        pageIndexKind: "pptx_slide",
        localSourceAvailable: true,
      },
      {
        ...baseVersion,
        handoutVersionId: E2E_DESKTOP_API_FIXTURES.docxVersionId,
        title: "第 3 章 关系模型（合成样例 · DOCX 逻辑页降级）",
        format: "docx",
        totalPages: 9,
        // DOCX 只有逻辑页，不得表述为 Word 物理页（计划 v2 §3.5 坐标口径）。
        pageIndexKind: "docx_logical_page",
        localSourceAvailable: true,
      },
      {
        ...baseVersion,
        handoutVersionId: E2E_DESKTOP_API_FIXTURES.missingSourceVersionId,
        title: "第 4 章 本地原件缺失（合成样例 · R4 降级）",
        format: "docx",
        totalPages: 6,
        pageIndexKind: "docx_logical_page",
        localSourceAvailable: false,
      },
    ],
    bodyText: E2E_HANDOUT_BODY_TEXT,
    sync: { switch: "off", availability: "available" },
    versionSync: {
      [E2E_DESKTOP_API_FIXTURES.pdfVersionId]: {
        syncState: "not_synced",
        indexStatus: "not_indexed",
      },
      [E2E_DESKTOP_API_FIXTURES.pptxVersionId]: { syncState: "synced", indexStatus: "ready" },
      [E2E_DESKTOP_API_FIXTURES.docxVersionId]: {
        syncState: "pending",
        indexStatus: "pendingIndex",
      },
      [E2E_DESKTOP_API_FIXTURES.missingSourceVersionId]: {
        syncState: "failed",
        indexStatus: "failed",
      },
    },
    ...overrides,
  };
}

/** 在页面加载前注入 mock `window.desktopAPI`（每次导航 / 刷新回到初始夹具状态）。 */
export async function installMockDesktopApi(
  page: Page,
  overrides: Partial<E2eDesktopApiState> = {},
): Promise<void> {
  await page.addInitScript(injectMockDesktopApi, createE2eDesktopApiState(overrides));
}

/** 浏览器端注入脚本：由 Playwright 序列化后在页面文档创建时执行（仅使用浏览器可用 API）。 */
function injectMockDesktopApi(rawState: unknown): void {
  const state = rawState as E2eDesktopApiState;
  type Envelope = { ok: true; data: unknown } | { ok: false; error: Record<string, unknown> };
  // 注入脚本会经序列化在页面内独立执行，助手函数必须留在函数体内、不得提到模块外层。
  // oxlint-disable-next-line unicorn/consistent-function-scoping
  const ok = (data: unknown): Envelope => ({ ok: true, data });
  // oxlint-disable-next-line unicorn/consistent-function-scoping
  const fail = (code: string, message: string, extra: Record<string, unknown> = {}): Envelope => ({
    ok: false,
    error: { code, message, retryable: false, ...extra },
  });
  // oxlint-disable-next-line unicorn/consistent-function-scoping
  const stripControlChars = (value: string): string =>
    Array.from(value)
      .filter((char) => {
        const code = char.codePointAt(0) ?? 0;
        return code >= 0x20 && code !== 0x7f;
      })
      .join("");
  // oxlint-disable-next-line unicorn/consistent-function-scoping
  const sanitizePdfDisplayName = (rawName: string, fallbackBase: string): string => {
    const baseName = rawName.split(/[\\/]/).pop() ?? "";
    const cleaned = stripControlChars(baseName).replace(/[. ]+$/g, "");
    const fallback = stripControlChars(fallbackBase).replace(/[. ]+$/g, "");
    const candidate =
      cleaned.length > 0 && cleaned !== "." && cleaned !== ".." ? cleaned : fallback;
    return candidate.toLowerCase().endsWith(".pdf") ? candidate : `${candidate}.pdf`;
  };
  const findVersion = (handoutVersionId?: string) =>
    state.versions.find((version) => version.handoutVersionId === handoutVersionId);

  const api = {
    // 既有通道：返回裸 `AppInfo`（契约 `DesktopApi.getAppInfo(): Promise<AppInfo>`，与真实 preload 一致）。
    getAppInfo: () =>
      Promise.resolve({ name: "课程讲义问答与评估系统", version: "0.0.0-e2e-fixture" }),
    course: {
      list: () => Promise.resolve(ok({ courses: state.courses })),
      create: (input: { name?: string } = {}) => {
        const name = typeof input.name === "string" ? input.name.trim() : "";
        if (name.length === 0) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "课程名称不能为空", { detail: { field: "name" } }),
          );
        }
        if (state.courses.some((course) => course.name === name)) {
          return Promise.resolve(fail("CONFLICT", "课程名称已存在"));
        }
        const course = {
          // 合法的合成 UUID（计划 v2.1：夹具 ID 用有效 UUID）。
          courseId: `0b8f3c1e-2a4d-4e6f-8a01-${String(state.courses.length + 1).padStart(12, "0")}`,
          name,
          createdAt: "2027-01-01T00:00:00.000Z",
        };
        state.courses.push(course);
        return Promise.resolve(ok({ course }));
      },
    },
    handout: {
      list: (input: { courseId?: string } = {}) => {
        if (!state.courses.some((course) => course.courseId === input.courseId)) {
          return Promise.resolve(fail("COURSE_NOT_FOUND", "未找到课程（E2E 合成数据）"));
        }
        return Promise.resolve(
          ok({ handouts: state.handouts.filter((h) => h.courseId === input.courseId) }),
        );
      },
      getVersion: (input: { handoutVersionId?: string } = {}) => {
        const version = findVersion(input.handoutVersionId);
        if (!version) {
          return Promise.resolve(
            fail("HANDOUT_VERSION_NOT_FOUND", "未找到讲义版本（E2E 合成数据）"),
          );
        }
        return Promise.resolve(ok({ ...version }));
      },
    },
    sync: {
      getState: () => Promise.resolve(ok({ ...state.sync })),
      setEnabled: (rawInput: unknown = {}) => {
        if (typeof rawInput !== "object" || rawInput === null || Array.isArray(rawInput)) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "同步开关入参必须为对象", { detail: { field: "enabled" } }),
          );
        }
        const input = rawInput as Record<string, unknown>;
        const unknownKey = Object.keys(input).find((key) => key !== "enabled");
        if (unknownKey !== undefined) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", `同步开关入参包含未声明字段 ${unknownKey}`, {
              detail: { field: unknownKey },
            }),
          );
        }
        if (typeof input.enabled !== "boolean") {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "同步开关入参不合法", { detail: { field: "enabled" } }),
          );
        }
        if (state.sync.availability !== "available") {
          return Promise.resolve(fail("NOT_IMPLEMENTED", "同步协调器尚未接入（E2E 合成数据）"));
        }
        state.sync = { ...state.sync, switch: input.enabled ? "on" : "off" };
        return Promise.resolve(ok({ ...state.sync }));
      },
      getVersionStatus: (input: { handoutVersionId?: string } = {}) => {
        const status = state.versionSync[input.handoutVersionId ?? ""];
        if (!status) {
          return Promise.resolve(
            fail("HANDOUT_VERSION_NOT_FOUND", "未找到讲义版本（E2E 合成数据）"),
          );
        }
        return Promise.resolve(ok({ handoutVersionId: input.handoutVersionId, ...status }));
      },
    },
    source: {
      locate: (rawInput: unknown = {}) => {
        // 契约 sourceLocateInputSchema（.strict()）：先校验入参，非法返回 VALIDATION_ERROR + detail.field。
        if (typeof rawInput !== "object" || rawInput === null || Array.isArray(rawInput)) {
          return Promise.resolve(fail("VALIDATION_ERROR", "定位入参必须为对象"));
        }
        const input = rawInput as Record<string, unknown>;
        const allowedKeys = ["handoutVersionId", "page", "charStart", "charEnd", "quotedText"];
        const unknownKey = Object.keys(input).find((key) => !allowedKeys.includes(key));
        if (unknownKey !== undefined) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", `定位入参包含未声明字段 ${unknownKey}`, {
              detail: { field: unknownKey },
            }),
          );
        }
        const handoutVersionId = input.handoutVersionId;
        if (typeof handoutVersionId !== "string" || handoutVersionId.length === 0) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "handoutVersionId 必填", {
              detail: { field: "handoutVersionId" },
            }),
          );
        }
        const page = input.page;
        if (typeof page !== "number" || !Number.isInteger(page) || page < 1) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "page 必须为不小于 1 的整数", {
              detail: { field: "page" },
            }),
          );
        }
        const charStart = input.charStart;
        if (
          charStart !== undefined &&
          (typeof charStart !== "number" || !Number.isInteger(charStart) || charStart < 0)
        ) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "charStart 必须为非负整数", {
              detail: { field: "charStart" },
            }),
          );
        }
        const charEnd = input.charEnd;
        if (
          charEnd !== undefined &&
          (typeof charEnd !== "number" || !Number.isInteger(charEnd) || charEnd < 1)
        ) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "charEnd 必须为不小于 1 的整数", {
              detail: { field: "charEnd" },
            }),
          );
        }
        if ((charStart === undefined) !== (charEnd === undefined)) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "charStart 与 charEnd 必须同时提供", {
              detail: { field: "charStart" },
            }),
          );
        }
        if (typeof charStart === "number" && typeof charEnd === "number" && charEnd <= charStart) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "charEnd 必须大于 charStart", {
              detail: { field: "charEnd" },
            }),
          );
        }
        const quotedText = input.quotedText;
        if (
          quotedText !== undefined &&
          (typeof quotedText !== "string" || quotedText.length === 0)
        ) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "quotedText 必须为非空字符串", {
              detail: { field: "quotedText" },
            }),
          );
        }

        const version = findVersion(handoutVersionId);
        if (!version) {
          return Promise.resolve(
            fail("HANDOUT_VERSION_NOT_FOUND", "未找到讲义版本（E2E 合成数据）"),
          );
        }
        if (version.pageIndexKind === null) {
          return Promise.resolve(
            fail("VERSION_NOT_PARSED", "讲义尚未解析成功（E2E 合成数据）", {
              retryable: false,
            }),
          );
        }
        const base = {
          schemaVersion: 1 as const,
          handoutVersionId: version.handoutVersionId,
          pageIndexKind: version.pageIndexKind,
          page,
        };
        if (!version.localSourceAvailable) {
          return Promise.resolve(
            ok({
              ...base,
              status: "source_missing",
              notice: "本地无原件，未在本地原件中定位（降级展示）",
            }),
          );
        }
        // 契约合法触发 locate_failed：quotedText 未在正文匹配，或码点区间越界（不把非法入参当降级）。
        const bodyCodePointLength = Array.from(state.bodyText).length;
        const quotedTextNotMatched =
          typeof quotedText === "string" && !state.bodyText.includes(quotedText);
        const rangeOutOfBounds =
          typeof charEnd === "number" &&
          (charEnd > bodyCodePointLength ||
            (typeof charStart === "number" && charStart >= bodyCodePointLength));
        if (quotedTextNotMatched || rangeOutOfBounds) {
          return Promise.resolve(
            ok({
              ...base,
              status: "locate_failed",
              notice: "引用内容未在本地原件中定位（降级展示）",
            }),
          );
        }
        if (version.pageIndexKind === "docx_logical_page") {
          return Promise.resolve(
            ok({
              ...base,
              status: "located_degraded",
              notice: "DOCX 仅有逻辑页，未在本地原件中定位（降级展示）",
            }),
          );
        }
        return Promise.resolve(ok({ ...base, status: "located" }));
      },
    },
    export: {
      printToPdf: (rawInput: unknown = {}) => {
        if (typeof rawInput !== "object" || rawInput === null || Array.isArray(rawInput)) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "PDF 导出入参必须为对象", {
              detail: { field: "batchId" },
            }),
          );
        }
        const input = rawInput as Record<string, unknown>;
        const allowedKeys = ["batchId", "filters", "suggestedFileName"];
        const unknownKey = Object.keys(input).find((key) => !allowedKeys.includes(key));
        if (unknownKey !== undefined) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", `PDF 导出入参包含未声明字段 ${unknownKey}`, {
              detail: { field: unknownKey },
            }),
          );
        }
        if (typeof input.batchId !== "string" || input.batchId.trim().length === 0) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "缺少 batchId", { detail: { field: "batchId" } }),
          );
        }
        const suggestedFileName = input.suggestedFileName;
        if (
          suggestedFileName !== undefined &&
          (typeof suggestedFileName !== "string" ||
            suggestedFileName.length === 0 ||
            suggestedFileName.length > 255)
        ) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "suggestedFileName 不合法", {
              detail: { field: "suggestedFileName" },
            }),
          );
        }
        // 展示名净化（与 fixture 适配器 / 契约 displayFileNameSchema 同口径）：取 basename、
        // 去控制字符与末尾点 / 空格，非法结果不伪装成功。
        const fallbackBase = `${input.batchId}.pdf`;
        const rawName =
          typeof suggestedFileName === "string" && suggestedFileName.trim().length > 0
            ? suggestedFileName
            : fallbackBase;
        const fileName = sanitizePdfDisplayName(rawName, fallbackBase);
        if (
          /[\\/]/.test(fileName) ||
          /^[A-Za-z]:/.test(fileName) ||
          /[. ]$/.test(fileName) ||
          fileName.length === 0
        ) {
          return Promise.resolve(
            fail("VALIDATION_ERROR", "导出文件名不合法", {
              detail: {
                field: input.suggestedFileName === undefined ? "batchId" : "suggestedFileName",
              },
            }),
          );
        }
        return Promise.resolve(ok({ status: "saved", fileName }));
      },
    },
  };

  (window as unknown as { desktopAPI?: unknown }).desktopAPI = api;
}
