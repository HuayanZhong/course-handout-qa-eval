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

  it("source.locate 校验入参并返回四状态（非法入参 → VALIDATION_ERROR，不伪造降级）", async () => {
    const desktop = createFixtureDesktopAdapter();
    const locate = async (input: Parameters<typeof desktop.source.locate>[0]) =>
      sourceLocateResultSchema.parse(await desktop.source.locate(input));

    expect(
      (
        await locate({
          handoutVersionId: FIXTURE_IDS.versionPdf,
          page: 1,
          charStart: 0,
          charEnd: 5,
        })
      ).status,
    ).toBe("located");
    const degraded = await locate({
      handoutVersionId: FIXTURE_IDS.versionDocx,
      page: 1,
      charStart: 0,
      charEnd: 5,
    });
    expect(degraded.status).toBe("located_degraded");
    expect(degraded.notice).toBeTruthy();
    expect(
      (
        await locate({
          handoutVersionId: FIXTURE_IDS.versionSourceMissing,
          page: 1,
          charStart: 0,
          charEnd: 5,
        })
      ).status,
    ).toBe("source_missing");
    // locate_failed：契约合法入参下的预期降级（quotedText 未匹配 / 码点区间越界）。
    expect(
      (
        await locate({
          handoutVersionId: FIXTURE_IDS.versionPdf,
          page: 1,
          quotedText: "未在合成讲义正文中的引用（夹具）",
        })
      ).status,
    ).toBe("locate_failed");
    expect(
      (
        await locate({
          handoutVersionId: FIXTURE_IDS.versionPdf,
          page: 1,
          charStart: 0,
          charEnd: 9999,
        })
      ).status,
    ).toBe("locate_failed");

    // 非法入参归一为 VALIDATION_ERROR + detail.field（不抛裸 ZodError，也不当作 locate_failed）。
    await expect(
      catchAppError(
        desktop.source.locate({
          handoutVersionId: FIXTURE_IDS.versionPdf,
          page: 1,
          charStart: 5,
          charEnd: 5,
        }),
      ),
    ).resolves.toMatchObject({ code: "VALIDATION_ERROR", detail: { field: "charEnd" } });
    await expect(
      catchAppError(
        desktop.source.locate({
          handoutVersionId: FIXTURE_IDS.versionPdf,
          page: 1,
          charStart: 0,
        }),
      ),
    ).resolves.toMatchObject({ code: "VALIDATION_ERROR", detail: { field: "charStart" } });
    // 非 succeeded 版本保留 pageIndexKind=null 语义：拒绝定位，不回落 pdf_physical。
    await expect(
      catchAppError(
        desktop.source.locate({ handoutVersionId: FIXTURE_IDS.versionPending, page: 1 }),
      ),
    ).resolves.toMatchObject({ code: "VERSION_NOT_PARSED" });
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

    // 入参校验统一归一为 VALIDATION_ERROR（不抛裸 ZodError）
    await expect(
      catchAppError(
        desktop.structure.changeLevel({
          handoutVersionId: FIXTURE_IDS.versionPdf,
          expectedStructureVersion: 2,
          nodeId: "node-paragraph-0002",
          action: "reparent",
        }),
      ),
    ).resolves.toMatchObject({ code: "VALIDATION_ERROR", detail: { field: "newParentId" } });
    await expect(
      catchAppError(
        desktop.structure.previewDelete({
          handoutVersionId: FIXTURE_IDS.versionPdf,
          mode: "repeated_text",
          nodeIds: [],
        }),
      ),
    ).resolves.toMatchObject({ code: "VALIDATION_ERROR", detail: { field: "nodeIds" } });
    await expect(
      catchAppError(
        desktop.structure.deleteHeaderFooter({
          handoutVersionId: FIXTURE_IDS.versionPdf,
          expectedStructureVersion: 2,
          mode: "selected",
        }),
      ),
    ).resolves.toMatchObject({ code: "VALIDATION_ERROR", detail: { field: "nodeIds" } });
    await expect(
      catchAppError(
        desktop.structure.mergeNodes({
          handoutVersionId: FIXTURE_IDS.versionPdf,
          expectedStructureVersion: 2,
          nodeIds: ["only-one-node"],
        }),
      ),
    ).resolves.toMatchObject({ code: "VALIDATION_ERROR" });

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

  it("previewSource 对 DOCX 返回 opened_degraded，原件缺失 / 未解析版本返回 AppError", async () => {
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
    await expect(
      catchAppError(
        desktop.structure.previewSource({
          handoutVersionId: FIXTURE_IDS.versionPending,
          nodeId: "node-paragraph-0001",
        }),
      ),
    ).resolves.toMatchObject({ code: "VERSION_NOT_PARSED" });
  });

  it("handout.import 按目标课程解析 / 创建讲义归属（不回落默认课程）", async () => {
    const desktop = createFixtureDesktopAdapter();
    const createdCourse = await desktop.course.create({ name: "数据库原理（合成样例）" });
    const courseId = createdCourse.course.courseId;
    const imported = await desktop.handout.import({
      candidateId: "candidate-fixture-0001",
      title: "第 1 章 关系模型（合成样例）",
      courseId,
      handoutTitle: "第 1 章 关系模型（合成样例）",
    });
    expect(imported.courseId).toBe(courseId);
    expect(imported.metadata.title).toBe("第 1 章 关系模型（合成样例）");
    expect(imported.metadata.versionStatus).toBe("pending");
    const handouts = await desktop.handout.list({ courseId });
    expect(handouts.handouts).toContainEqual({
      handoutId: imported.handoutId,
      courseId,
      title: "第 1 章 关系模型（合成样例）",
    });
    const versions = await desktop.handout.listVersions({ courseId });
    expect(
      versions.versions.some((version) => version.handoutVersionId === imported.handoutVersionId),
    ).toBe(true);

    // 同课程 + 同 handoutTitle 复用既有讲义；新版本仍归属同一讲义。
    const second = await desktop.handout.import({
      candidateId: "candidate-fixture-0001",
      title: "第 2 章 关系代数（合成样例）",
      courseId,
      handoutTitle: "第 1 章 关系模型（合成样例）",
    });
    expect(second.courseId).toBe(courseId);
    expect(second.handoutId).toBe(imported.handoutId);

    // 未传 courseId / handoutId：按 courseTitle ?? title 创建默认课程与讲义。
    const auto = await desktop.handout.import({
      candidateId: "candidate-fixture-0001",
      title: "操作系统（合成样例）",
    });
    expect(auto.courseId).not.toBe(courseId);
    expect(
      (await desktop.course.list()).courses.some((course) => course.courseId === auto.courseId),
    ).toBe(true);
    expect((await desktop.handout.list({ courseId: auto.courseId })).handouts).toHaveLength(1);

    // 显式 handoutId 且未传 courseId：沿用讲义所属课程（不新建孤立课程）。
    const byHandoutOnly = await desktop.handout.import({
      candidateId: "candidate-fixture-0001",
      title: "补充版本（合成样例）",
      handoutId: imported.handoutId,
    });
    expect(byHandoutOnly.courseId).toBe(courseId);
    expect(byHandoutOnly.handoutId).toBe(imported.handoutId);

    // 显式 handoutId 归属其他课程时拒绝（且不留下孤立课程）。
    const coursesBeforeRejected = (await desktop.course.list()).courses.length;
    await expect(
      catchAppError(
        desktop.handout.import({
          candidateId: "candidate-fixture-0001",
          title: "跨课程讲义（合成样例）",
          courseId,
          handoutId: FIXTURE_IDS.handoutDs,
        }),
      ),
    ).resolves.toMatchObject({ code: "HANDOUT_NOT_FOUND" });
    expect((await desktop.course.list()).courses).toHaveLength(coursesBeforeRejected);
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

    // 展示名净化：以分隔符结尾回退默认名（不产生 ".pdf"）、去控制字符与末尾点 / 空格。
    await expect(
      desktop.export.printToPdf({
        batchId: FIXTURE_IDS.batchCompleted,
        suggestedFileName: "dir/sub/",
      }),
    ).resolves.toEqual({
      status: "saved",
      fileName: `${FIXTURE_IDS.batchCompleted}.pdf`,
    });
    await expect(
      desktop.export.printToPdf({
        batchId: FIXTURE_IDS.batchCompleted,
        suggestedFileName: "报\u0000告.pdf",
      }),
    ).resolves.toEqual({ status: "saved", fileName: "报告.pdf" });
    await expect(
      desktop.export.printToPdf({
        batchId: FIXTURE_IDS.batchCompleted,
        suggestedFileName: "报告. ",
      }),
    ).resolves.toEqual({ status: "saved", fileName: "报告.pdf" });
    // 回退结果仍不符合展示名规则（盘符前缀）→ 归一为 AppError，不抛裸 ZodError。
    await expect(
      catchAppError(desktop.export.printToPdf({ batchId: "a:report" })),
    ).resolves.toMatchObject({ code: "VALIDATION_ERROR", detail: { field: "batchId" } });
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
    // courseId 过滤：夹具批次归属默认合成课程；其他课程无批次。
    expect(await cloud.evaluation.listBatches(FIXTURE_IDS.courseDs)).toHaveLength(batches.length);
    expect(await cloud.evaluation.listBatches(FIXTURE_IDS.courseCn)).toEqual([]);
    const created = await cloud.evaluation.createBatch({
      evalDatasetVersionId: FIXTURE_IDS.datasetVersion,
      configSnapshotId: FIXTURE_IDS.configSnapshot,
    });
    expect(created.status).toBe("queued");
    await expect(catchAppError(cloud.report.getBundle(created.batchId))).resolves.toMatchObject({
      code: "REPORT_NOT_READY",
      guidance: expect.stringContaining("queued"),
    });
    expect((await cloud.evaluation.getOptions()).datasetVersions.length).toBeGreaterThan(0);

    const bundle = reportBundleResponseSchema.parse(
      await cloud.report.getBundle(FIXTURE_IDS.batchCompleted),
    );
    expect(bundle.report.metrics).toHaveLength(8);
    expect(bundle.batch.status).toBe("completed");
    await expect(
      catchAppError(cloud.report.getBundle(FIXTURE_IDS.batchRunning)),
    ).resolves.toMatchObject({ code: "REPORT_NOT_READY" });
    await expect(
      catchAppError(cloud.report.getDimensions(FIXTURE_IDS.batchRunning, "chapter")),
    ).resolves.toMatchObject({ code: "REPORT_NOT_READY" });
    await expect(catchAppError(cloud.report.getBundle("unknown-batch"))).resolves.toMatchObject({
      code: "REPORT_NOT_FOUND",
    });

    const dimensions = await cloud.report.getDimensions(FIXTURE_IDS.batchCompleted, "chapter");
    expect(dimensions.dimension).toBe("chapter");
    expect(dimensions.rowsAdditive).toBe(false);
    expect(dimensions.aggregationNotice).toBeTruthy();
    const batchDimension = await cloud.report.getDimensions(
      FIXTURE_IDS.batchCompleted,
      "eval_batch",
    );
    expect(batchDimension.rows[0]?.dimensionKey).toBe(FIXTURE_IDS.batchCompleted);
    expect(batchDimension.rowsAdditive).toBe(true);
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

    // 维度过滤（dimension + dimensionKey）：题型 / 章节 / 讲义 / 课程；不匹配返回空。
    expect(
      (
        await cloud.report.getItems(FIXTURE_IDS.batchCompleted, {
          dimension: "question_type",
          dimensionKey: "concept_definition",
        })
      ).total,
    ).toBe(2);
    expect(
      await cloud.report.getItems(FIXTURE_IDS.batchCompleted, {
        dimension: "question_type",
        dimensionKey: "factual_query",
      }),
    ).toEqual({ items: [], total: 0, limit: 20, offset: 0 });
    expect(
      (
        await cloud.report.getItems(FIXTURE_IDS.batchCompleted, {
          dimension: "chapter",
          dimensionKey: "ch-001",
        })
      ).total,
    ).toBe(2);
    expect(
      (
        await cloud.report.getItems(FIXTURE_IDS.batchCompleted, {
          dimension: "chapter",
          dimensionKey: "ch-999",
        })
      ).total,
    ).toBe(0);
    expect(
      (
        await cloud.report.getItems(FIXTURE_IDS.batchCompleted, {
          dimension: "handout",
          dimensionKey: FIXTURE_IDS.handoutDs,
        })
      ).total,
    ).toBe(2);

    expect((await cloud.knowledgeBase.getStatus(FIXTURE_IDS.versionPptx)).indexStatus).toBe(
      "ready",
    );
  });

  it("subscribeBatchProgress 在 fixture 模式通知调用方降级轮询（不伪造服务端事件）", () => {
    const cloud = createFixtureCloudAdapter();
    const onFallback = vi.fn<(reason: string) => void>();
    const unsubscribe = cloud.evaluation.subscribeBatchProgress(() => undefined, { onFallback });
    expect(onFallback).toHaveBeenCalledWith("unsupported");
    expect(typeof unsubscribe).toBe("function");
    unsubscribe();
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
