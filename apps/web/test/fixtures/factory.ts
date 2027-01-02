import {
  authLoginRequestSchema,
  authSessionSchema,
  dimensionRowSchema,
  errorTypeStatSchema,
  evalBatchCreateRequestSchema,
  evalBatchCreateResponseSchema,
  evalBatchListResponseSchema,
  evalBatchProgressSchema,
  evalBatchSummarySchema,
  evalGoldChunkSchema,
  evalItemResultSchema,
  evalOptionsSchema,
  evalRetrievedChunkSchema,
  evalValidationRecordSchema,
  handoutVersionSummarySchema,
  kbCloudStatusSchema,
  normalizedParagraphSequenceSchema,
  parseMetadataSchema,
  qaAskRequestSchema,
  qaAskResponseSchema,
  qaCitationSchema,
  qaDroppedSummarySchema,
  qaRecordSchema,
  qaRecordsQuerySchema,
  qaRecordsResponseSchema,
  reportBundleResponseSchema,
  reportDimensionsQuerySchema,
  reportDimensionsResponseSchema,
  reportErrorTypesResponseSchema,
  reportFiltersSchema,
  reportItemsQuerySchema,
  reportItemsResponseSchema,
  reportMetricSchema,
  reportSummarySchema,
  structureTreeSchema,
  type HandoutVersionSummary,
} from "@handout/contracts";
import {
  courseCreateInputSchema,
  courseCreateResultSchema,
  courseListResultSchema,
  courseSummarySchema,
  correctionResultSchema,
  deletePreviewResultSchema,
  discardCandidateInputSchema,
  discardCandidateResultSchema,
  exportJsonResultSchema,
  exportPrintToPdfInputSchema,
  exportPrintToPdfResultSchema,
  handoutGetVersionInputSchema,
  handoutGetVersionResultSchema,
  handoutListInputSchema,
  handoutListResultSchema,
  handoutSummarySchema,
  importInputSchema,
  importResultSchema,
  listCorrectionsResultSchema,
  listHeaderFooterCandidatesResultSchema,
  listVersionsInputSchema,
  listVersionsResultSchema,
  parseCancelInputSchema,
  parseCancelResultSchema,
  parseProgressEventSchema,
  parseStartInputSchema,
  parseStartResultSchema,
  pickFileResultSchema,
  previewSourceInputSchema,
  previewSourceResultSchema,
  sourceLocateInputSchema,
  sourceLocateResultSchema,
  syncSetEnabledInputSchema,
  syncSwitchSnapshotSchema,
  versionSyncStatusSchema,
} from "@handout/contracts/ipc";

import {
  FIXTURE_IDS,
  createFixtureAuthSession,
  createFixtureBatches,
  createFixtureCorrectionResult,
  createFixtureCourses,
  createFixtureDroppedSummary,
  createFixtureErrorTypesMixed,
  createFixtureErrorTypesWithZeros,
  createFixtureEvalBatchProgress,
  createFixtureEvalItemResult,
  createFixtureEvalOptions,
  createFixtureEvalValidationRecords,
  createFixtureExportPrintToPdfResult,
  createFixtureHandouts,
  createFixtureImportResult,
  createFixtureMetadata,
  createFixturePickFileResult,
  createFixturePreviewSourceResult,
  createFixtureQaAskResponse,
  createFixtureQaCitations,
  createFixtureQaRecord,
  createFixtureReportBundle,
  createFixtureReportDimensions,
  createFixtureReportItemsResponse,
  createFixtureReportMetrics,
  createFixtureReportSummary,
  createFixtureSourceLocateResult,
  createFixtureStructureBundle,
  createFixtureVersions,
  createFixtureVersionSyncStatus,
} from "../../src/adapters/fixtures/fixture-data";
import {
  fixtureAnonymousAuthSession,
  fixtureAuthSession,
  fixtureEvalBatchProgress as fixtureBffBatchProgress,
  fixtureEvalBatches,
  fixtureEvalItemResult as fixtureBffEvalItemResult,
  fixtureEvalOptions as fixtureBffEvalOptions,
  fixtureKbCloudStatus,
  fixtureQaAskResponse as fixtureBffQaAskResponse,
  fixtureQaRecords,
  fixtureReportBundle as fixtureBffReportBundle,
  fixtureReportDimensions as fixtureBffReportDimensions,
  fixtureReportItems as fixtureBffReportItems,
  fixtureReportSummary as fixtureBffReportSummary,
  fixtureUnavailableAuthSession,
} from "../../src/server/fixtures/responses";

/**
 * 测试用夹具工厂（T2）：复用 `src/adapters/fixtures/fixture-data.ts` 的合成数据与 BFF fixture 响应，
 * 并汇总「契约 schema ↔ 夹具值」矩阵供 `fixtures.spec.ts` 逐一校验（全 schema 校验）。
 *
 * 仅使用结构化 `safeParse` 接口，避免在 `apps/web` 引入 `zod` 直接依赖。
 */
export interface FixtureSchemaCase {
  name: string;
  schema: { safeParse: (value: unknown) => { success: boolean } };
  value: unknown;
}

const allVersions: readonly HandoutVersionSummary[] = createFixtureVersions();
const findVersion = (handoutVersionId: string): HandoutVersionSummary =>
  allVersions.find((version) => version.handoutVersionId === handoutVersionId)!;
const pdfVersion: HandoutVersionSummary = findVersion(FIXTURE_IDS.versionPdf);
const docxVersion: HandoutVersionSummary = findVersion(FIXTURE_IDS.versionDocx);
const sourceMissingVersion: HandoutVersionSummary = findVersion(FIXTURE_IDS.versionSourceMissing);
const failedVersion = allVersions.find((version) => version.versionStatus === "failed")!;
const pendingVersion = allVersions.find((version) => version.versionStatus === "pending")!;

const bundle = createFixtureStructureBundle(pdfVersion);
const docxBundle = createFixtureStructureBundle(docxVersion);

const changeLevelCorrection = createFixtureCorrectionResult(
  pdfVersion,
  {
    correctionType: "change_level",
    params: {
      handoutVersionId: pdfVersion.handoutVersionId,
      expectedStructureVersion: 1,
      nodeId: "node-paragraph-0002",
      action: "reparent",
      newParentId: "node-paragraph-0001",
    },
  },
  1,
);

export function fixtureSchemaCases(): FixtureSchemaCase[] {
  const citations = createFixtureQaCitations(FIXTURE_IDS.versionPdf);
  return [
    // ---- 工作区 IPC ----
    { name: "CourseSummary", schema: courseSummarySchema, value: createFixtureCourses()[0] },
    {
      name: "CourseListResult",
      schema: courseListResultSchema,
      value: { courses: createFixtureCourses() },
    },
    {
      name: "CourseCreateInput",
      schema: courseCreateInputSchema,
      value: { name: "数据库原理（合成样例）" },
    },
    {
      name: "CourseCreateResult",
      schema: courseCreateResultSchema,
      value: { course: createFixtureCourses()[0] },
    },
    { name: "HandoutSummary", schema: handoutSummarySchema, value: createFixtureHandouts()[0] },
    {
      name: "HandoutListInput",
      schema: handoutListInputSchema,
      value: { courseId: FIXTURE_IDS.courseDs },
    },
    {
      name: "HandoutListResult",
      schema: handoutListResultSchema,
      value: { handouts: createFixtureHandouts() },
    },
    {
      name: "HandoutGetVersionInput",
      schema: handoutGetVersionInputSchema,
      value: { handoutVersionId: FIXTURE_IDS.versionPdf },
    },
    { name: "HandoutGetVersionResult", schema: handoutGetVersionResultSchema, value: pdfVersion },
    {
      name: "HandoutVersionSummary (all statuses)",
      schema: handoutVersionSummarySchema,
      value: failedVersion,
    },
    // ---- 导入 / 解析 IPC ----
    { name: "PickFileResult", schema: pickFileResultSchema, value: createFixturePickFileResult() },
    {
      name: "ImportInput",
      schema: importInputSchema,
      value: {
        candidateId: "candidate-fixture-0001",
        title: "合成样例新讲义",
        courseId: FIXTURE_IDS.courseDs,
        handoutId: FIXTURE_IDS.handoutDs,
      },
    },
    {
      name: "ImportResult",
      schema: importResultSchema,
      value: createFixtureImportResult({
        handoutVersionId: "33333333-3333-4333-8333-333333333399",
        courseId: FIXTURE_IDS.courseDs,
        handoutId: FIXTURE_IDS.handoutDs,
        title: "合成样例新讲义",
      }),
    },
    {
      name: "DiscardCandidateInput",
      schema: discardCandidateInputSchema,
      value: { candidateId: "candidate-fixture-0001" },
    },
    {
      name: "DiscardCandidateResult",
      schema: discardCandidateResultSchema,
      value: { discarded: true },
    },
    {
      name: "ListVersionsInput",
      schema: listVersionsInputSchema,
      value: { courseId: FIXTURE_IDS.courseDs },
    },
    {
      name: "ListVersionsResult",
      schema: listVersionsResultSchema,
      value: { schemaVersion: 1, versions: allVersions },
    },
    {
      name: "ParseStartInput",
      schema: parseStartInputSchema,
      value: { handoutVersionId: pendingVersion.handoutVersionId },
    },
    {
      name: "ParseStartResult",
      schema: parseStartResultSchema,
      value: {
        schemaVersion: 1,
        handoutVersionId: pendingVersion.handoutVersionId,
        parseJobId: "job-fixture-0001",
        status: "running",
      },
    },
    {
      name: "ParseCancelInput",
      schema: parseCancelInputSchema,
      value: { handoutVersionId: pendingVersion.handoutVersionId },
    },
    { name: "ParseCancelResult", schema: parseCancelResultSchema, value: { status: "cancelled" } },
    {
      name: "ParseProgressEvent",
      schema: parseProgressEventSchema,
      value: {
        schemaVersion: 1,
        handoutVersionId: pdfVersion.handoutVersionId,
        parseJobId: "job-fixture-0001",
        stage: "extracting",
        processed: 1,
        total: 2,
        percent: 50,
        status: "running",
        error: null,
      },
    },
    // ---- 结构 / 段落 / 元数据 ----
    { name: "StructureTree (pdf)", schema: structureTreeSchema, value: bundle.tree },
    { name: "StructureTree (docx)", schema: structureTreeSchema, value: docxBundle.tree },
    {
      name: "NormalizedParagraphSequence",
      schema: normalizedParagraphSequenceSchema,
      value: bundle.sequence,
    },
    { name: "ParseMetadata (succeeded)", schema: parseMetadataSchema, value: bundle.metadata },
    {
      name: "ParseMetadata (failed)",
      schema: parseMetadataSchema,
      value: createFixtureMetadata(failedVersion),
    },
    {
      name: "ParseMetadata (pending)",
      schema: parseMetadataSchema,
      value: createFixtureMetadata(pendingVersion),
    },
    { name: "CorrectionResult", schema: correctionResultSchema, value: changeLevelCorrection },
    {
      name: "PreviewSourceResult (opened_degraded)",
      schema: previewSourceResultSchema,
      value: createFixturePreviewSourceResult(docxVersion, "node-paragraph-0001"),
    },
    {
      name: "PreviewSourceInput",
      schema: previewSourceInputSchema,
      value: { handoutVersionId: FIXTURE_IDS.versionPdf, nodeId: "node-paragraph-0001" },
    },
    {
      name: "DeletePreviewResult",
      schema: deletePreviewResultSchema,
      value: {
        schemaVersion: 1,
        handoutVersionId: FIXTURE_IDS.versionPdf,
        ruleVersion: "v1",
        hits: [
          {
            paragraphId: "node-paragraph-0003",
            page: 2,
            textPreview: "合成样例页脚文本（重复出现）",
            isHeaderFooterCandidate: true,
            groupKey: "group-footer-0001",
          },
        ],
        estimatedAffectedCount: 1,
      },
    },
    {
      name: "ListCorrectionsResult",
      schema: listCorrectionsResultSchema,
      value: {
        schemaVersion: 1,
        handoutVersionId: FIXTURE_IDS.versionPdf,
        records: [changeLevelCorrection.correction],
      },
    },
    {
      name: "ListHeaderFooterCandidatesResult",
      schema: listHeaderFooterCandidatesResultSchema,
      value: {
        schemaVersion: 1,
        ruleVersion: "v1",
        groups: [
          {
            groupKey: "group-footer-0001",
            normalizedTextPreview: "第 1 页 · 合成样例页脚",
            paragraphIds: ["node-paragraph-0003"],
            pages: [1, 2],
            reason: "repeated_across_pages",
            ruleVersion: "v1",
          },
        ],
      },
    },
    {
      name: "ExportJsonResult",
      schema: exportJsonResultSchema,
      value: { status: "exported", fileName: "handout-structure-export.json" },
    },
    // ---- 同步 / 定位 / 导出 IPC ----
    {
      name: "SyncSwitchSnapshot (off/available)",
      schema: syncSwitchSnapshotSchema,
      value: { switch: "off", availability: "available" },
    },
    {
      name: "SyncSwitchSnapshot (unknown/not_connected)",
      schema: syncSwitchSnapshotSchema,
      value: { switch: "unknown", availability: "not_connected" },
    },
    { name: "SyncSetEnabledInput", schema: syncSetEnabledInputSchema, value: { enabled: true } },
    {
      name: "VersionSyncStatus",
      schema: versionSyncStatusSchema,
      value: createFixtureVersionSyncStatus(FIXTURE_IDS.versionPptx, "synced", "ready"),
    },
    {
      name: "SourceLocateInput",
      schema: sourceLocateInputSchema,
      value: { handoutVersionId: FIXTURE_IDS.versionPdf, page: 1, charStart: 0, charEnd: 5 },
    },
    {
      name: "SourceLocateResult (located)",
      schema: sourceLocateResultSchema,
      value: createFixtureSourceLocateResult(
        { handoutVersionId: FIXTURE_IDS.versionPdf, page: 1, charStart: 0, charEnd: 5 },
        pdfVersion,
      ),
    },
    {
      name: "SourceLocateResult (located_degraded)",
      schema: sourceLocateResultSchema,
      value: createFixtureSourceLocateResult(
        { handoutVersionId: FIXTURE_IDS.versionDocx, page: 2, charStart: 0, charEnd: 5 },
        docxVersion,
      ),
    },
    {
      name: "SourceLocateResult (source_missing)",
      schema: sourceLocateResultSchema,
      value: createFixtureSourceLocateResult(
        { handoutVersionId: FIXTURE_IDS.versionSourceMissing, page: 1, charStart: 0, charEnd: 5 },
        sourceMissingVersion,
      ),
    },
    {
      name: "SourceLocateResult (locate_failed)",
      schema: sourceLocateResultSchema,
      value: createFixtureSourceLocateResult(
        {
          handoutVersionId: FIXTURE_IDS.versionPdf,
          page: 1,
          quotedText: "未在合成讲义正文中的引用（夹具）",
        },
        pdfVersion,
      ),
    },
    {
      name: "ExportPrintToPdfInput",
      schema: exportPrintToPdfInputSchema,
      value: {
        batchId: FIXTURE_IDS.batchCompleted,
        filters: { dimension: "chapter", dimensionKey: "ch-001" },
        suggestedFileName: "报告-合成样例.pdf",
      },
    },
    {
      name: "ExportPrintToPdfResult",
      schema: exportPrintToPdfResultSchema,
      value: createFixtureExportPrintToPdfResult({
        batchId: FIXTURE_IDS.batchCompleted,
        suggestedFileName: "报告-合成样例.pdf",
      }),
    },
    // ---- BFF 认证 / 问答 ----
    {
      name: "AuthSession (authenticated)",
      schema: authSessionSchema,
      value: createFixtureAuthSession("authenticated"),
    },
    {
      name: "AuthSession (anonymous)",
      schema: authSessionSchema,
      value: createFixtureAuthSession("anonymous"),
    },
    {
      name: "AuthSession (unavailable)",
      schema: authSessionSchema,
      value: createFixtureAuthSession("unavailable"),
    },
    {
      name: "AuthLoginRequest",
      schema: authLoginRequestSchema,
      value: { email: "fixture@example.edu", password: "synthetic-password" },
    },
    {
      name: "QaAskRequest",
      schema: qaAskRequestSchema,
      value: { handoutVersionId: FIXTURE_IDS.versionPdf, question: "什么是栈？" },
    },
    { name: "QaCitation (emoji)", schema: qaCitationSchema, value: citations[0] },
    { name: "QaCitation (astral/cross-page)", schema: qaCitationSchema, value: citations[1] },
    {
      name: "QaDroppedSummary (empty)",
      schema: qaDroppedSummarySchema,
      value: createFixtureDroppedSummary(false),
    },
    {
      name: "QaDroppedSummary (item)",
      schema: qaDroppedSummarySchema,
      value: createFixtureDroppedSummary(true),
    },
    {
      name: "QaAskResponse (answered)",
      schema: qaAskResponseSchema,
      value: createFixtureQaAskResponse({
        handoutVersionId: FIXTURE_IDS.versionPdf,
        outcome: "answered",
      }),
    },
    {
      name: "QaAskResponse (no_retrieval)",
      schema: qaAskResponseSchema,
      value: createFixtureQaAskResponse({
        handoutVersionId: FIXTURE_IDS.versionPdf,
        outcome: "no_retrieval",
      }),
    },
    {
      name: "QaAskResponse (citation_check_failed)",
      schema: qaAskResponseSchema,
      value: createFixtureQaAskResponse({
        handoutVersionId: FIXTURE_IDS.versionPdf,
        outcome: "citation_check_failed",
      }),
    },
    {
      name: "QaAskResponse (model_judged_not_covered)",
      schema: qaAskResponseSchema,
      value: createFixtureQaAskResponse({
        handoutVersionId: FIXTURE_IDS.versionPdf,
        outcome: "model_judged_not_covered",
      }),
    },
    {
      name: "QaRecord",
      schema: qaRecordSchema,
      value: createFixtureQaRecord({ handoutVersionId: FIXTURE_IDS.versionPdf }),
    },
    {
      name: "QaRecordsQuery",
      schema: qaRecordsQuerySchema,
      value: { handoutVersionId: FIXTURE_IDS.versionPdf, limit: 20, offset: 0 },
    },
    {
      name: "QaRecordsResponse",
      schema: qaRecordsResponseSchema,
      value: { records: [createFixtureQaRecord({ handoutVersionId: FIXTURE_IDS.versionPdf })] },
    },
    // ---- 评测 ----
    {
      name: "EvalBatchSummary (completed)",
      schema: evalBatchSummarySchema,
      value: createFixtureBatches()[0],
    },
    {
      name: "EvalBatchSummary (running)",
      schema: evalBatchSummarySchema,
      value: createFixtureBatches()[1],
    },
    {
      name: "EvalBatchSummary (failed)",
      schema: evalBatchSummarySchema,
      value: createFixtureBatches()[2],
    },
    {
      name: "EvalBatchProgress",
      schema: evalBatchProgressSchema,
      value: createFixtureEvalBatchProgress(),
    },
    {
      name: "EvalBatchCreateRequest",
      schema: evalBatchCreateRequestSchema,
      value: {
        evalDatasetVersionId: FIXTURE_IDS.datasetVersion,
        configSnapshotId: FIXTURE_IDS.configSnapshot,
        handoutVersionIds: [FIXTURE_IDS.versionPdf],
      },
    },
    {
      name: "EvalBatchCreateResponse",
      schema: evalBatchCreateResponseSchema,
      value: { batch: createFixtureBatches()[1] },
    },
    {
      name: "EvalBatchListResponse",
      schema: evalBatchListResponseSchema,
      value: { batches: createFixtureBatches() },
    },
    { name: "EvalOptions", schema: evalOptionsSchema, value: createFixtureEvalOptions() },
    // ---- 报告（0 / 1 / null；有样本含 0 vs 无样本 []） ----
    { name: "ReportMetric", schema: reportMetricSchema, value: createFixtureReportMetrics()[0] },
    {
      name: "ErrorTypeStat",
      schema: errorTypeStatSchema,
      value: createFixtureErrorTypesMixed()[2],
    },
    {
      name: "ReportSummary (with sample)",
      schema: reportSummarySchema,
      value: createFixtureReportSummary({ hasSample: true }),
    },
    {
      name: "ReportSummary (no sample)",
      schema: reportSummarySchema,
      value: createFixtureReportSummary({ hasSample: false }),
    },
    {
      name: "DimensionRow",
      schema: dimensionRowSchema,
      value: createFixtureReportDimensions("chapter").rows[0],
    },
    {
      name: "EvalValidationRecord",
      schema: evalValidationRecordSchema,
      value: createFixtureEvalValidationRecords()[0],
    },
    {
      name: "EvalGoldChunk",
      schema: evalGoldChunkSchema,
      value: { chunkId: "chunk-gold-0001", handoutVersionId: FIXTURE_IDS.versionPdf, citedPage: 1 },
    },
    {
      name: "EvalRetrievedChunk",
      schema: evalRetrievedChunkSchema,
      value: {
        chunkId: "chunk-0001",
        rank: 1,
        score: 0.91,
        channels: ["vector", "fts"],
        handoutVersionId: FIXTURE_IDS.versionPdf,
        rerankScore: 0.95,
      },
    },
    {
      name: "EvalItemResult (answered + optional trace)",
      schema: evalItemResultSchema,
      value: createFixtureEvalItemResult({ outcome: "answered", withOptionalTrace: true }),
    },
    {
      name: "EvalItemResult (answered, no optional trace)",
      schema: evalItemResultSchema,
      value: createFixtureEvalItemResult({ outcome: "answered", withOptionalTrace: false }),
    },
    {
      name: "EvalItemResult (no_retrieval)",
      schema: evalItemResultSchema,
      value: createFixtureEvalItemResult({ outcome: "no_retrieval" }),
    },
    {
      name: "ReportBundleResponse (completed)",
      schema: reportBundleResponseSchema,
      value: createFixtureReportBundle(FIXTURE_IDS.batchCompleted),
    },
    {
      name: "ReportBundleResponse (running → report null)",
      schema: reportBundleResponseSchema,
      value: createFixtureReportBundle(FIXTURE_IDS.batchRunning),
    },
    {
      name: "ReportDimensionsResponse",
      schema: reportDimensionsResponseSchema,
      value: createFixtureReportDimensions("chapter"),
    },
    {
      name: "ReportErrorTypesResponse",
      schema: reportErrorTypesResponseSchema,
      value: { errorTypes: createFixtureReportSummary().errorTypes },
    },
    {
      name: "ReportItemsResponse",
      schema: reportItemsResponseSchema,
      value: createFixtureReportItemsResponse(),
    },
    {
      name: "ReportFilters",
      schema: reportFiltersSchema,
      value: { dimension: "chapter", dimensionKey: "ch-001" },
    },
    {
      name: "ReportDimensionsQuery",
      schema: reportDimensionsQuerySchema,
      value: { dimension: "chapter" },
    },
    {
      name: "ReportItemsQuery",
      schema: reportItemsQuerySchema,
      value: { dimension: "chapter", dimensionKey: "ch-001", limit: 20, offset: 0 },
    },
    // ---- BFF fixture 响应 ----
    {
      name: "BFF AuthSession (authenticated)",
      schema: authSessionSchema,
      value: fixtureAuthSession(),
    },
    {
      name: "BFF AuthSession (anonymous)",
      schema: authSessionSchema,
      value: fixtureAnonymousAuthSession(),
    },
    {
      name: "BFF AuthSession (unavailable)",
      schema: authSessionSchema,
      value: fixtureUnavailableAuthSession(),
    },
    {
      name: "BFF EvalBatch (all statuses)",
      schema: evalBatchSummarySchema,
      value: fixtureEvalBatches()[0],
    },
    {
      name: "BFF EvalBatchProgress",
      schema: evalBatchProgressSchema,
      value: fixtureBffBatchProgress(),
    },
    { name: "BFF EvalOptions", schema: evalOptionsSchema, value: fixtureBffEvalOptions() },
    {
      name: "BFF QaAskResponse (answered)",
      schema: qaAskResponseSchema,
      value: fixtureBffQaAskResponse("answered"),
    },
    {
      name: "BFF QaAskResponse (no_retrieval)",
      schema: qaAskResponseSchema,
      value: fixtureBffQaAskResponse("no_retrieval"),
    },
    {
      name: "BFF QaAskResponse (citation_check_failed)",
      schema: qaAskResponseSchema,
      value: fixtureBffQaAskResponse("citation_check_failed"),
    },
    {
      name: "BFF QaAskResponse (model_judged_not_covered)",
      schema: qaAskResponseSchema,
      value: fixtureBffQaAskResponse("model_judged_not_covered"),
    },
    { name: "BFF QaRecord", schema: qaRecordSchema, value: fixtureQaRecords()[0] },
    {
      name: "BFF ReportSummary (with sample)",
      schema: reportSummarySchema,
      value: fixtureBffReportSummary(true),
    },
    {
      name: "BFF ReportSummary (no sample)",
      schema: reportSummarySchema,
      value: fixtureBffReportSummary(false),
    },
    {
      name: "BFF ReportBundleResponse",
      schema: reportBundleResponseSchema,
      value: fixtureBffReportBundle(),
    },
    {
      name: "BFF ReportDimensionsResponse",
      schema: reportDimensionsResponseSchema,
      value: fixtureBffReportDimensions(),
    },
    {
      name: "BFF ReportItemsResponse",
      schema: reportItemsResponseSchema,
      value: fixtureBffReportItems(),
    },
    { name: "BFF KbCloudStatus", schema: kbCloudStatusSchema, value: fixtureKbCloudStatus() },
    {
      name: "BFF EvalItemResult",
      schema: evalItemResultSchema,
      value: fixtureBffEvalItemResult("answered"),
    },
    // ---- 其它 ----
    {
      name: "ErrorTypeStat (with zeros)",
      schema: errorTypeStatSchema,
      value: createFixtureErrorTypesWithZeros()[0],
    },
  ];
}
