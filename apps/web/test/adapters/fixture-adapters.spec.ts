import { afterEach, describe, expect, it, vi } from "vitest";

import {
  authSessionSchema,
  evalBatchSummarySchema,
  qaAskResponseSchema,
  qaRecordSchema,
  reportBundleResponseSchema,
  reportItemsResponseSchema,
} from "@handout/contracts";
import {
  exportPrintToPdfResultSchema,
  sourceLocateResultSchema,
  syncSwitchSnapshotSchema,
} from "@handout/contracts/ipc";

import { createAdapterCallRecorder } from "../../src/adapters/fixtures/adapter-call";
import { createFixtureCloudAdapter } from "../../src/adapters/fixtures/fixture-cloud-adapter";
import { createFixtureDesktopAdapter } from "../../src/adapters/fixtures/fixture-desktop-adapter";
import { FIXTURE_IDS } from "../../src/adapters/fixtures/fixture-data";
import { createCloudAdapter, createDesktopAdapter } from "../../src/adapters/factory";
import type { AppError } from "@handout/contracts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function catchAppError(promise: Promise<unknown>): Promise<AppError> {
  const settled = await promise.then(
    () => {
      throw new Error("expected AppError rejection, but promise resolved");
    },
    (error: unknown) => error as AppError,
  );
  return settled;
}

describe("fixture DesktopAdapter（mock desktopAPI 语义）", () => {
  it("课程 / 讲义 / 版本读写与错误码（VALIDATION_ERROR / CONFLICT / *_NOT_FOUND）", async () => {
    const recorder = createAdapterCallRecorder();
    const desktop = createFixtureDesktopAdapter({ recorder });

    expect((await desktop.getAppInfo()).name).toBe("课程讲义问答与评估系统");
    const courses = await desktop.course.list();
    expect(courses.courses.length).toBeGreaterThan(0);

    expect((await desktop.course.create({ name: "  数据库原理（合成样例）  " })).course.name).toBe(
      "数据库原理（合成样例）",
    );
    await expect(catchAppError(desktop.course.create({ name: "   " }))).resolves.toMatchObject({
      code: "VALIDATION_ERROR",
      detail: { field: "name" },
    });
    await expect(
      catchAppError(desktop.course.create({ name: "数据结构（合成样例）" })),
    ).resolves.toMatchObject({ code: "CONFLICT" });

    const handouts = await desktop.handout.list({ courseId: FIXTURE_IDS.courseDs });
    expect(handouts.handouts.every((handout) => handout.courseId === FIXTURE_IDS.courseDs)).toBe(
      true,
    );
    await expect(
      catchAppError(desktop.handout.list({ courseId: "00000000-0000-4000-8000-000000000000" })),
    ).resolves.toMatchObject({ code: "COURSE_NOT_FOUND" });

    const version = await desktop.handout.getVersion({ handoutVersionId: FIXTURE_IDS.versionPdf });
    expect(version).toMatchObject({
      handoutVersionId: FIXTURE_IDS.versionPdf,
      versionStatus: "succeeded",
      localSourceAvailable: true,
    });
    await expect(
      catchAppError(desktop.handout.getVersion({ handoutVersionId: "unknown-version" })),
    ).resolves.toMatchObject({ code: "HANDOUT_VERSION_NOT_FOUND" });

    expect(recorder.last("course.create")?.input).toEqual({ name: "数据结构（合成样例）" });
  });

  it("同步开关默认关闭，可经 sync.setEnabled 切换（纯内存）", async () => {
    const desktop = createFixtureDesktopAdapter();
    const initial = await desktop.sync.getState();
    expect(syncSwitchSnapshotSchema.parse(initial)).toEqual({
      switch: "off",
      availability: "available",
    });
    expect(await desktop.sync.setEnabled({ enabled: true })).toEqual({
      switch: "on",
      availability: "available",
    });
    expect(await desktop.sync.getState()).toEqual({ switch: "on", availability: "available" });
    expect(
      await desktop.sync.getVersionStatus({ handoutVersionId: FIXTURE_IDS.versionPptx }),
    ).toEqual({
      handoutVersionId: FIXTURE_IDS.versionPptx,
      syncState: "synced",
      indexStatus: "ready",
    });
    expect(await desktop.sync.setEnabled({ enabled: false })).toEqual({
      switch: "off",
      availability: "available",
    });
  });

  it("source.locate 四状态（located / located_degraded / source_missing / locate_failed）不回退为错误", async () => {
    const desktop = createFixtureDesktopAdapter();
    const locate = async (handoutVersionId: string, charStart: number, charEnd: number) =>
      sourceLocateResultSchema.parse(
        await desktop.source.locate({ handoutVersionId, page: 1, charStart, charEnd }),
      );

    expect((await locate(FIXTURE_IDS.versionPdf, 0, 5)).status).toBe("located");
    const degraded = await locate(FIXTURE_IDS.versionDocx, 0, 5);
    expect(degraded.status).toBe("located_degraded");
    expect(degraded.notice).toBeTruthy();
    expect((await locate(FIXTURE_IDS.versionSourceMissing, 0, 5)).status).toBe("source_missing");
    expect((await locate(FIXTURE_IDS.versionPdf, 5, 5)).status).toBe("locate_failed");
  });

  it("结构校正：成功返回新结构版本，过期版本 / 非法回退返回 AppError", async () => {
    const desktop = createFixtureDesktopAdapter();
    const result = await desktop.structure.changeLevel({
      handoutVersionId: FIXTURE_IDS.versionPdf,
      expectedStructureVersion: 1,
      nodeId: "node-paragraph-0002",
      action: "reparent",
      newParentId: "node-paragraph-0001",
    });
    expect(result.structureVersion).toBe(2);
    expect(result.tree.structureVersion).toBe(2);
    expect(result.correction.correctionType).toBe("change_level");

    const corrections = await desktop.structure.listCorrections({
      handoutVersionId: FIXTURE_IDS.versionPdf,
    });
    expect(corrections.records).toHaveLength(1);

    await expect(
      catchAppError(
        desktop.structure.changeLevel({
          handoutVersionId: FIXTURE_IDS.versionPdf,
          expectedStructureVersion: 1,
          nodeId: "node-paragraph-0002",
          action: "promote",
        }),
      ),
    ).resolves.toMatchObject({ code: "STALE_STRUCTURE_VERSION" });

    await expect(
      catchAppError(
        desktop.structure.revert({
          handoutVersionId: FIXTURE_IDS.versionPdf,
          expectedStructureVersion: 2,
          targetStructureVersion: 2,
        }),
      ),
    ).resolves.toMatchObject({
      code: "CORRECTION_REJECTED",
      detail: { reasonCode: "REVERT_TARGET_INVALID" },
    });

    await expect(
      catchAppError(desktop.structure.getTree({ handoutVersionId: FIXTURE_IDS.versionFailed })),
    ).resolves.toMatchObject({ code: "VERSION_NOT_PARSED" });

    // parse.start 写入 parsing 状态；parse.cancel 返回 cancelled 并落 cancelled 状态
    const parseStarted = await desktop.parse.start({
      handoutVersionId: FIXTURE_IDS.versionPending,
    });
    expect(parseStarted.status).toBe("running");
    expect(
      (await desktop.handout.getVersion({ handoutVersionId: FIXTURE_IDS.versionPending }))
        .versionStatus,
    ).toBe("parsing");
    expect(await desktop.parse.cancel({ handoutVersionId: FIXTURE_IDS.versionPending })).toEqual({
      status: "cancelled",
    });
    expect(
      (await desktop.handout.getVersion({ handoutVersionId: FIXTURE_IDS.versionPending }))
        .versionStatus,
    ).toBe("cancelled");
  });

  it("previewSource 对 DOCX 返回 opened_degraded，原件缺失返回 SOURCE_FILE_NOT_FOUND", async () => {
    const desktop = createFixtureDesktopAdapter();
    const degraded = await desktop.structure.previewSource({
      handoutVersionId: FIXTURE_IDS.versionDocx,
      nodeId: "node-paragraph-0001",
    });
    expect(degraded).toMatchObject({ status: "opened_degraded", degraded: true });
    expect(degraded.notice).toBeTruthy();
    await expect(
      catchAppError(
        desktop.structure.previewSource({
          handoutVersionId: FIXTURE_IDS.versionSourceMissing,
          nodeId: "node-paragraph-0001",
        }),
      ),
    ).resolves.toMatchObject({ code: "SOURCE_FILE_NOT_FOUND" });
  });

  it("export.printToPdf 只返回展示名（取 basename），并拒绝未声明字段", async () => {
    const desktop = createFixtureDesktopAdapter();
    const result = await desktop.export.printToPdf({
      batchId: FIXTURE_IDS.batchCompleted,
      suggestedFileName: "C:\\tmp\\报告-合成样例.pdf",
    });
    expect(exportPrintToPdfResultSchema.parse(result)).toEqual({
      status: "saved",
      fileName: "报告-合成样例.pdf",
    });
    await expect(
      catchAppError(
        desktop.export.printToPdf({
          batchId: FIXTURE_IDS.batchCompleted,
          // @ts-expect-error 测试安全约束：渲染端传入 URL 应被拒绝
          url: "http://localhost:3000/reports/batch",
        }),
      ),
    ).resolves.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});

describe("fixture CloudAdapter（同源 BFF 语义）", () => {
  it("认证会话状态切换（authenticated → anonymous）", async () => {
    const cloud = createFixtureCloudAdapter();
    const session = await cloud.auth.getSession();
    expect(authSessionSchema.parse(session).status).toBe("authenticated");
    const loggedIn = await cloud.auth.login({
      email: "teacher@example.edu",
      password: "synthetic",
    });
    expect(loggedIn).toMatchObject({
      status: "authenticated",
      user: { email: "teacher@example.edu" },
    });
    expect((await cloud.auth.logout()).status).toBe("anonymous");
    expect((await cloud.auth.getSession()).status).toBe("anonymous");
  });

  it("问答：answered 与三类非 answered（HTTP 200 + outcome）均通过契约", async () => {
    const cloud = createFixtureCloudAdapter();
    const answered = await cloud.qa.ask({
      handoutVersionId: FIXTURE_IDS.versionPdf,
      question: "  什么是栈？  ",
    });
    expect(qaAskResponseSchema.parse(answered).outcome).toBe("answered");
    expect(answered.citations.length).toBeGreaterThan(0);
    expect(answered.citations[0]?.locator).toBeDefined();

    const noRetrievalCloud = createFixtureCloudAdapter({ qaOutcome: "no_retrieval" });
    const notCovered = await noRetrievalCloud.qa.ask({
      handoutVersionId: FIXTURE_IDS.versionPdf,
      question: "图的最小生成树如何证明？",
    });
    expect(notCovered).toMatchObject({
      outcome: "no_retrieval",
      answer: null,
      citations: [],
      message: "讲义未覆盖",
    });

    await expect(
      catchAppError(cloud.qa.ask({ handoutVersionId: FIXTURE_IDS.versionPdf, question: "   " })),
    ).resolves.toMatchObject({ code: "VALIDATION_ERROR", detail: { field: "question" } });
  });

  it("问答记录列表为安全投影并支持 limit / offset", async () => {
    const cloud = createFixtureCloudAdapter();
    const records = await cloud.qa.listRecords({ handoutVersionId: FIXTURE_IDS.versionPdf });
    expect(records.length).toBe(2);
    for (const record of records) {
      expect(qaRecordSchema.parse(record).handoutVersionId).toBe(FIXTURE_IDS.versionPdf);
      expect("workspaceId" in record).toBe(false);
      expect("configSnapshotId" in record).toBe(false);
    }
    const page = await cloud.qa.listRecords({
      handoutVersionId: FIXTURE_IDS.versionPdf,
      limit: 1,
      offset: 1,
    });
    expect(page).toHaveLength(1);
    expect(page[0]?.qaRecordId).toBe(records[1]?.qaRecordId);
  });

  it("评测批次、报告、知识库状态与错误（REPORT_NOT_FOUND）", async () => {
    const cloud = createFixtureCloudAdapter();
    const batches = await cloud.evaluation.listBatches();
    expect(batches.every((batch) => evalBatchSummarySchema.safeParse(batch).success)).toBe(true);
    expect(new Set(batches.map((batch) => batch.batchId)).size).toBe(batches.length);
    const created = await cloud.evaluation.createBatch({
      evalDatasetVersionId: FIXTURE_IDS.datasetVersion,
      configSnapshotId: FIXTURE_IDS.configSnapshot,
    });
    expect(created.status).toBe("queued");
    const createdBundle = await cloud.report.getBundle(created.batchId);
    expect(createdBundle.report).toBeNull();
    expect(createdBundle.batch.batchId).toBe(created.batchId);
    expect((await cloud.evaluation.getOptions()).datasetVersions.length).toBeGreaterThan(0);

    const bundle = reportBundleResponseSchema.parse(
      await cloud.report.getBundle(FIXTURE_IDS.batchCompleted),
    );
    expect(bundle.report?.metrics).toHaveLength(8);
    const runningBundle = await cloud.report.getBundle(FIXTURE_IDS.batchRunning);
    expect(runningBundle.report).toBeNull();
    await expect(catchAppError(cloud.report.getBundle("unknown-batch"))).resolves.toMatchObject({
      code: "REPORT_NOT_FOUND",
    });

    const dimensions = await cloud.report.getDimensions(FIXTURE_IDS.batchCompleted, "chapter");
    expect(dimensions.dimension).toBe("chapter");
    expect((await cloud.report.getErrorTypes(FIXTURE_IDS.batchCompleted)).length).toBe(5);

    const filtered = reportItemsResponseSchema.parse(
      await cloud.report.getItems(FIXTURE_IDS.batchCompleted, {
        errorType: "answer_omits_evidence",
      }),
    );
    expect(filtered.items).toHaveLength(1);
    expect(filtered.items[0]?.errorTypes).toContain("answer_omits_evidence");
    const paged = await cloud.report.getItems(FIXTURE_IDS.batchCompleted, { limit: 1, offset: 0 });
    expect(paged).toMatchObject({ total: 2 });
    expect(paged.items).toHaveLength(1);

    expect((await cloud.knowledgeBase.getStatus(FIXTURE_IDS.versionPptx)).indexStatus).toBe(
      "ready",
    );
  });

  it("fixture 适配器不发起任何 fetch 网络请求，且记录调用入参", async () => {
    const fetchSpy = vi.fn<(...args: unknown[]) => unknown>(() => {
      throw new Error("fixture adapter must not call fetch");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const recorder = createAdapterCallRecorder();
    const desktop = createFixtureDesktopAdapter({ recorder });
    const cloud = createFixtureCloudAdapter({ recorder });

    await desktop.course.list();
    await desktop.structure.getTree({ handoutVersionId: FIXTURE_IDS.versionPdf });
    await desktop.source.locate({
      handoutVersionId: FIXTURE_IDS.versionPdf,
      page: 1,
      charStart: 0,
      charEnd: 3,
    });
    await cloud.auth.getSession();
    await cloud.qa.ask({ handoutVersionId: FIXTURE_IDS.versionPdf, question: "什么是栈？" });
    await cloud.report.getBundle(FIXTURE_IDS.batchCompleted);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(recorder.count("source.locate")).toBe(1);
    expect(recorder.last("source.locate")?.input).toEqual({
      handoutVersionId: FIXTURE_IDS.versionPdf,
      page: 1,
      charStart: 0,
      charEnd: 3,
    });
  });
});

describe("适配器工厂：fixture 双条件硬门禁（fixtureFlag === '1' 且 NODE_ENV !== 'production'）", () => {
  it("开发 / 测试环境且标志为 '1' 时返回 fixture 实现", async () => {
    const desktop = createDesktopAdapter({ fixtureFlag: "1", nodeEnv: "test" });
    expect((await desktop.course.list()).courses.length).toBeGreaterThan(0);

    const cloud = createCloudAdapter({ fixtureFlag: "1", nodeEnv: "development" });
    expect((await cloud.auth.getSession()).status).toBe("authenticated");
  });

  it("生产环境即使误设标志也不返回夹具数据（桌面 → IPC_UNAVAILABLE；云端 → NOT_IMPLEMENTED）", async () => {
    const desktop = createDesktopAdapter({ fixtureFlag: "1", nodeEnv: "production" });
    await expect(catchAppError(desktop.course.list())).resolves.toMatchObject({
      code: "IPC_UNAVAILABLE",
      retryable: true,
    });
    await expect(catchAppError(desktop.getAppInfo())).resolves.toMatchObject({
      code: "IPC_UNAVAILABLE",
    });

    const cloud = createCloudAdapter({ fixtureFlag: "1", nodeEnv: "production" });
    await expect(catchAppError(cloud.auth.getSession())).resolves.toMatchObject({
      code: "NOT_IMPLEMENTED",
    });
    await expect(
      catchAppError(
        cloud.qa.ask({ handoutVersionId: FIXTURE_IDS.versionPdf, question: "什么是栈？" }),
      ),
    ).resolves.toMatchObject({ code: "NOT_IMPLEMENTED" });

    const onFallback = vi.fn<(reason: string) => void>();
    const unsubscribe = cloud.evaluation.subscribeBatchProgress(() => undefined, { onFallback });
    expect(onFallback).toHaveBeenCalledWith("unsupported");
    expect(typeof unsubscribe).toBe("function");
  });

  it("标志未设置或非 '1' 时走真实适配器（不返回夹具数据）", async () => {
    for (const fixtureFlag of ["", "0", "true", undefined]) {
      const desktop = createDesktopAdapter({ fixtureFlag, nodeEnv: "test" });
      await expect(catchAppError(desktop.course.list())).resolves.toMatchObject({
        code: "IPC_UNAVAILABLE",
      });
      const cloud = createCloudAdapter({ fixtureFlag, nodeEnv: "test" });
      await expect(catchAppError(cloud.evaluation.listBatches())).resolves.toMatchObject({
        code: "NOT_IMPLEMENTED",
      });
    }
  });

  it("默认参数读取 process.env（模拟生产构建误设 NEXT_PUBLIC_HANDOUT_FIXTURE_MODE=1）", async () => {
    vi.stubEnv("NEXT_PUBLIC_HANDOUT_FIXTURE_MODE", "1");
    vi.stubEnv("NODE_ENV", "production");
    const prodDesktop = createDesktopAdapter();
    await expect(catchAppError(prodDesktop.course.list())).resolves.toMatchObject({
      code: "IPC_UNAVAILABLE",
    });

    vi.stubEnv("NODE_ENV", "development");
    const devDesktop = createDesktopAdapter();
    expect((await devDesktop.course.list()).courses.length).toBeGreaterThan(0);
  });
});
