import {
  authSessionSchema,
  authUserSchema,
  authWorkspaceSchema,
  correctionRecordSchema,
  dimensionRowSchema,
  errorTypeStatSchema,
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
  qaAskResponseSchema,
  qaCitationSchema,
  qaDroppedSummarySchema,
  qaRecordSchema,
  REPORT_ITEMS_DEFAULT_LIMIT,
  reportBundleResponseSchema,
  reportDimensionsResponseSchema,
  reportItemsResponseSchema,
  reportMetricSchema,
  reportSummarySchema,
  structureTreeSchema,
  type AuthSession,
  type AuthSessionStatus,
  type CorrectionRecord,
  type DimensionRow,
  type ErrorType,
  type ErrorTypeStat,
  type EvalBatchProgress,
  type EvalBatchSummary,
  type EvalItemResult,
  type EvalOptions,
  type EvalValidationRecord,
  type HandoutVersionSummary,
  type KbCloudStatus,
  type NormalizedParagraphSequence,
  type Outcome,
  type ParseMetadata,
  type QaAskResponse,
  type QaCitation,
  type QaDroppedSummary,
  type QaRecord,
  type ReportBundleResponse,
  type ReportDimensionsResponse,
  type ReportItemsResponse,
  type ReportMetric,
  type ReportSummary,
  type StructureNode,
  type StructureTree,
} from "@handout/contracts";
import { makeAppError, parseAdapterInput } from "../app-error";
import {
  appInfoSchema,
  correctionResultSchema,
  exportPrintToPdfInputSchema,
  exportPrintToPdfResultSchema,
  previewSourceResultSchema,
  sourceLocateResultSchema,
  type AppInfo,
  type ChangeLevelInput,
  type CorrectionResult,
  type CourseSummary,
  type DeleteHeaderFooterInput,
  type ExportPrintToPdfInput,
  type ExportPrintToPdfResult,
  type HandoutSummary,
  type ImportResult,
  type MergeNodesInput,
  type PickFileResult,
  type PreviewSourceResult,
  type RevertInput,
  type SourceLocateInput,
  type SourceLocateResult,
  versionSyncStatusSchema,
  type VersionSyncStatus,
} from "@handout/contracts/ipc";

/**
 * 渲染端合成夹具数据（仅 `apps/web/src/adapters/fixtures/` 与测试使用；计划 v2 §3.6 / v2.1）。
 *
 * - 全部为合成 / 脱敏小样本与合成 UUID，不含真实讲义正文、密钥、token 或个人凭据；
 * - 所有数据在创建时经 `@handout/contracts` / `@handout/contracts/ipc` 的 Zod schema 校验；
 * - 覆盖 emoji / 辅助平面字符 / 跨页段落 / DOCX 逻辑页降级 / `0`、`1`、`null` 边界；
 * - 遵循 v2.1：`citations` / `droppedSummary`、`claimId` 必填、无 `chunkId`、`evalValidationRecords`、
 *   `goldChunks` / `retrievedChunks`、`handoutVersionId` 使用合法 UUID、`ratio = count / sampleSize`。
 */

export const FIXTURE_IDS = {
  courseDs: "11111111-1111-4111-8111-111111111101",
  courseCn: "11111111-1111-4111-8111-111111111102",
  handoutDs: "22222222-2222-4222-8222-222222222201",
  handoutCn: "22222222-2222-4222-8222-222222222202",
  versionPdf: "33333333-3333-4333-8333-333333333301",
  versionPptx: "33333333-3333-4333-8333-333333333302",
  versionDocx: "33333333-3333-4333-8333-333333333303",
  versionSourceMissing: "33333333-3333-4333-8333-333333333304",
  versionFailed: "33333333-3333-4333-8333-333333333305",
  versionPending: "33333333-3333-4333-8333-333333333306",
  configSnapshot: "44444444-4444-4444-8444-444444444401",
  datasetVersion: "44444444-4444-4444-8444-444444444402",
  requestId: "55555555-5555-4555-8555-555555555502",
  qaRecord: "55555555-5555-4555-8555-555555555501",
  qaRecordNotCovered: "55555555-5555-4555-8555-555555555503",
  batchCompleted: "66666666-6666-4666-8666-666666666601",
  batchRunning: "66666666-6666-4666-8666-666666666602",
  batchFailed: "66666666-6666-4666-8666-666666666603",
  batchQueued: "66666666-6666-4666-8666-666666666604",
  batchCreated: "66666666-6666-4666-8666-666666666699",
  workspace: "77777777-7777-4777-8777-777777777701",
  user: "77777777-7777-4777-8777-777777777702",
} as const;

export const FIXTURE_TIMESTAMPS = {
  createdAt: "2027-01-01T09:00:00.000Z",
  updatedAt: "2027-01-01T09:05:00.000Z",
} as const;

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_C = "c".repeat(64);

/** 仅夹具生成用的 Unicode 码点长度（不是确定性算法实现；契约算法唯一来源 `@handout/deterministic`）。 */
function fixtureCodePointLength(value: string): number {
  return Array.from(value).length;
}

// ---------------------------------------------------------------------------
// 合成讲义正文（emoji / 辅助平面字符 / 跨页段落）
// ---------------------------------------------------------------------------

export const FIXTURE_PARAGRAPH_SOURCE = {
  p1: "定义：栈是后进先出的线性表😀。",
  p2Page1: "说明：数组实现中栈顶指针指向下一个空位",
  p2Page2: "𠀀，跨页时需保持页内顺序。",
  p3: "结论：栈与队列都是受限的线性结构。",
} as const;

const P1_TEXT = FIXTURE_PARAGRAPH_SOURCE.p1;
const P2_TEXT = `${FIXTURE_PARAGRAPH_SOURCE.p2Page1}${FIXTURE_PARAGRAPH_SOURCE.p2Page2}`;
const P3_TEXT = FIXTURE_PARAGRAPH_SOURCE.p3;
const BODY_TEXT = [P1_TEXT, P2_TEXT, P3_TEXT].join("\n");

const P1_START = 0;
const P1_END = fixtureCodePointLength(P1_TEXT);
const P2_START = P1_END + 1;
const P2_SPLIT = P2_START + fixtureCodePointLength(FIXTURE_PARAGRAPH_SOURCE.p2Page1);
const P2_END = P2_START + fixtureCodePointLength(P2_TEXT);
const P3_START = P2_END + 1;
const P3_END = P3_START + fixtureCodePointLength(P3_TEXT);
const P1_QUOTED_START = P1_START + fixtureCodePointLength("定义：");
const P2_QUOTED_START = P2_START + fixtureCodePointLength("说明：");

const NODE_IDS = {
  chapter: "node-chapter-0001",
  section: "node-section-0001",
  p1: "node-paragraph-0001",
  p2: "node-paragraph-0002",
  p3: "node-paragraph-0003",
} as const;

// ---------------------------------------------------------------------------
// 工作区（课程 / 讲义 / 讲义版本）
// ---------------------------------------------------------------------------

export function createFixtureCourses(): CourseSummary[] {
  return [
    {
      courseId: FIXTURE_IDS.courseDs,
      name: "数据结构（合成样例）",
      createdAt: FIXTURE_TIMESTAMPS.createdAt,
    },
    {
      courseId: FIXTURE_IDS.courseCn,
      name: "计算机网络（合成样例）",
      createdAt: FIXTURE_TIMESTAMPS.createdAt,
    },
  ];
}

export function createFixtureHandouts(): HandoutSummary[] {
  return [
    {
      handoutId: FIXTURE_IDS.handoutDs,
      courseId: FIXTURE_IDS.courseDs,
      title: "第 1 章 线性表（合成样例）",
    },
    {
      handoutId: FIXTURE_IDS.handoutCn,
      courseId: FIXTURE_IDS.courseCn,
      title: "第 1 章 网络体系结构（合成样例）",
    },
  ];
}

export function createFixtureVersions(): HandoutVersionSummary[] {
  const base = {
    schemaVersion: 1 as const,
    createdAt: FIXTURE_TIMESTAMPS.createdAt,
    updatedAt: FIXTURE_TIMESTAMPS.updatedAt,
  };
  return [
    handoutVersionSummarySchema.parse({
      ...base,
      handoutVersionId: FIXTURE_IDS.versionPdf,
      courseId: FIXTURE_IDS.courseDs,
      handoutId: FIXTURE_IDS.handoutDs,
      title: "第 1 章 线性表（合成样例 · PDF）",
      format: "pdf",
      versionStatus: "succeeded",
      structureVersion: 1,
      totalPages: 2,
      pageIndexKind: "pdf_physical",
      localSourceAvailable: true,
    }),
    handoutVersionSummarySchema.parse({
      ...base,
      handoutVersionId: FIXTURE_IDS.versionPptx,
      courseId: FIXTURE_IDS.courseCn,
      handoutId: FIXTURE_IDS.handoutCn,
      title: "第 1 章 网络体系结构（合成样例 · PPTX）",
      format: "pptx",
      versionStatus: "succeeded",
      structureVersion: 1,
      totalPages: 12,
      pageIndexKind: "pptx_slide",
      localSourceAvailable: true,
    }),
    handoutVersionSummarySchema.parse({
      ...base,
      handoutVersionId: FIXTURE_IDS.versionDocx,
      courseId: FIXTURE_IDS.courseCn,
      handoutId: FIXTURE_IDS.handoutCn,
      title: "第 2 章 传输层（合成样例 · DOCX）",
      format: "docx",
      versionStatus: "succeeded",
      structureVersion: 1,
      totalPages: 9,
      // DOCX 仅有逻辑页，不得表述为 Word 物理页。
      pageIndexKind: "docx_logical_page",
      localSourceAvailable: true,
    }),
    handoutVersionSummarySchema.parse({
      ...base,
      handoutVersionId: FIXTURE_IDS.versionSourceMissing,
      courseId: FIXTURE_IDS.courseCn,
      handoutId: FIXTURE_IDS.handoutCn,
      title: "第 3 章 应用层（合成样例 · 本地原件缺失）",
      format: "docx",
      versionStatus: "succeeded",
      structureVersion: 1,
      totalPages: 6,
      pageIndexKind: "docx_logical_page",
      localSourceAvailable: false,
    }),
    handoutVersionSummarySchema.parse({
      ...base,
      handoutVersionId: FIXTURE_IDS.versionFailed,
      courseId: FIXTURE_IDS.courseDs,
      handoutId: FIXTURE_IDS.handoutDs,
      title: "第 2 章 树与二叉树（合成样例 · 解析失败）",
      format: "pdf",
      versionStatus: "failed",
      structureVersion: null,
      totalPages: null,
      pageIndexKind: null,
      localSourceAvailable: true,
    }),
    handoutVersionSummarySchema.parse({
      ...base,
      handoutVersionId: FIXTURE_IDS.versionPending,
      courseId: FIXTURE_IDS.courseDs,
      handoutId: FIXTURE_IDS.handoutDs,
      title: "第 3 章 图（合成样例 · 待解析）",
      format: "pdf",
      versionStatus: "pending",
      structureVersion: null,
      totalPages: null,
      pageIndexKind: null,
      localSourceAvailable: true,
    }),
  ];
}

// ---------------------------------------------------------------------------
// 结构树 / 段落序列 / 解析元数据
// ---------------------------------------------------------------------------

export interface FixtureStructureBundle {
  tree: StructureTree;
  sequence: NormalizedParagraphSequence;
  metadata: ParseMetadata;
}

/** 为任一 `versionStatus = "succeeded"` 的版本构造结构树 / 段落序列 / 解析元数据（全 schema 校验）。 */
export function createFixtureStructureBundle(
  version: HandoutVersionSummary,
  structureVersion = version.structureVersion ?? 1,
): FixtureStructureBundle {
  if (
    version.versionStatus !== "succeeded" ||
    version.totalPages === null ||
    version.pageIndexKind === null
  ) {
    throw new Error("fixture structure bundle requires a succeeded version");
  }
  if (version.totalPages < 2) {
    throw new Error("fixture structure bundle requires totalPages >= 2");
  }
  const pageIndexKind = version.pageIndexKind;
  const range = { chapterStart: P1_START, chapterEnd: P3_END };
  const chapter: StructureNode = {
    nodeId: NODE_IDS.chapter,
    nodeType: "chapter",
    level: 1,
    title: "第 1 章 线性表（合成样例）",
    text: null,
    parentId: version.handoutVersionId,
    childIds: [NODE_IDS.section],
    pageStart: 1,
    pageEnd: 2,
    charStart: range.chapterStart,
    charEnd: range.chapterEnd,
  };
  const section: StructureNode = {
    nodeId: NODE_IDS.section,
    nodeType: "section",
    level: 2,
    title: "1.1 栈的存储结构（合成样例）",
    text: null,
    parentId: NODE_IDS.chapter,
    childIds: [NODE_IDS.p1, NODE_IDS.p2, NODE_IDS.p3],
    pageStart: 1,
    pageEnd: 2,
    charStart: range.chapterStart,
    charEnd: range.chapterEnd,
  };
  const paragraphNodes: StructureNode[] = [
    {
      nodeId: NODE_IDS.p1,
      nodeType: "paragraph",
      level: 4,
      title: null,
      text: P1_TEXT,
      parentId: NODE_IDS.section,
      childIds: [],
      pageStart: 1,
      pageEnd: 1,
      charStart: P1_START,
      charEnd: P1_END,
    },
    {
      nodeId: NODE_IDS.p2,
      nodeType: "paragraph",
      level: 4,
      title: null,
      text: P2_TEXT,
      parentId: NODE_IDS.section,
      childIds: [],
      pageStart: 1,
      pageEnd: 2,
      charStart: P2_START,
      charEnd: P2_END,
    },
    {
      nodeId: NODE_IDS.p3,
      nodeType: "paragraph",
      level: 4,
      title: null,
      text: P3_TEXT,
      parentId: NODE_IDS.section,
      childIds: [],
      pageStart: 2,
      pageEnd: 2,
      charStart: P3_START,
      charEnd: P3_END,
    },
  ];

  const tree = structureTreeSchema.parse({
    schemaVersion: 1,
    handoutVersionId: version.handoutVersionId,
    structureVersion,
    rootId: version.handoutVersionId,
    totalPages: version.totalPages,
    pageIndexKind,
    nodes: [chapter, section, ...paragraphNodes],
  });

  const paragraphPath = [NODE_IDS.chapter, NODE_IDS.section];
  const sequence = normalizedParagraphSequenceSchema.parse({
    schemaVersion: 1,
    handoutVersionId: version.handoutVersionId,
    structureVersion,
    totalPages: version.totalPages,
    pageIndexKind,
    normalizedBodyText: BODY_TEXT,
    paragraphs: [
      {
        paragraphId: NODE_IDS.p1,
        nodeId: NODE_IDS.p1,
        order: 0,
        text: P1_TEXT,
        pageStart: 1,
        pageEnd: 1,
        pageSegments: [{ page: 1, charStart: P1_START, charEnd: P1_END }],
        charStart: P1_START,
        charEnd: P1_END,
        pathNodeIds: [...paragraphPath, NODE_IDS.p1],
      },
      {
        paragraphId: NODE_IDS.p2,
        nodeId: NODE_IDS.p2,
        order: 1,
        text: P2_TEXT,
        pageStart: 1,
        pageEnd: 2,
        pageSegments: [
          { page: 1, charStart: P2_START, charEnd: P2_SPLIT },
          { page: 2, charStart: P2_SPLIT, charEnd: P2_END },
        ],
        charStart: P2_START,
        charEnd: P2_END,
        pathNodeIds: [...paragraphPath, NODE_IDS.p2],
      },
      {
        paragraphId: NODE_IDS.p3,
        nodeId: NODE_IDS.p3,
        order: 2,
        text: P3_TEXT,
        pageStart: 2,
        pageEnd: 2,
        pageSegments: [{ page: 2, charStart: P3_START, charEnd: P3_END }],
        charStart: P3_START,
        charEnd: P3_END,
        pathNodeIds: [...paragraphPath, NODE_IDS.p3],
      },
    ],
  });

  const parserNameByFormat = {
    pdf: "pdfjs-dist",
    pptx: "officeparser",
    docx: "mammoth",
  } as const;

  const metadata = parseMetadataSchema.parse({
    schemaVersion: 1,
    handoutVersionId: version.handoutVersionId,
    courseId: version.courseId,
    handoutId: version.handoutId,
    title: version.title,
    sourceSha256: HASH_A,
    format: version.format,
    versionStatus: "succeeded",
    totalPages: version.totalPages,
    pageIndexKind,
    parserName: parserNameByFormat[version.format],
    parserVersion: "5.0.0",
    structureRuleVersion: "v1",
    textNormalizationVersion: "v1",
    headerFooterRuleVersion: "v1",
    paginationRuleVersion: "v1",
    structureVersion,
    contentHash: structureVersion === 1 ? HASH_B : HASH_C,
    createdAt: FIXTURE_TIMESTAMPS.createdAt,
    updatedAt: FIXTURE_TIMESTAMPS.updatedAt,
    lastParseAttempt: {
      parseJobId: `job-${version.handoutVersionId}-v${String(structureVersion)}`,
      startedAt: FIXTURE_TIMESTAMPS.createdAt,
      durationMs: 120,
      status: "succeeded",
      error: null,
      partial: null,
    },
  });

  return { tree, sequence, metadata };
}

export function createFixturePendingMetadata(version: HandoutVersionSummary): ParseMetadata {
  return parseMetadataSchema.parse({
    schemaVersion: 1,
    handoutVersionId: version.handoutVersionId,
    courseId: version.courseId,
    handoutId: version.handoutId,
    title: version.title,
    sourceSha256: HASH_A,
    format: version.format,
    versionStatus: "pending",
    totalPages: null,
    pageIndexKind: null,
    parserName: null,
    parserVersion: null,
    structureRuleVersion: "v1",
    textNormalizationVersion: "v1",
    headerFooterRuleVersion: "v1",
    paginationRuleVersion: "v1",
    structureVersion: null,
    contentHash: null,
    createdAt: FIXTURE_TIMESTAMPS.createdAt,
    updatedAt: FIXTURE_TIMESTAMPS.updatedAt,
    lastParseAttempt: null,
  });
}

export function createFixtureFailedMetadata(version: HandoutVersionSummary): ParseMetadata {
  return parseMetadataSchema.parse({
    schemaVersion: 1,
    handoutVersionId: version.handoutVersionId,
    courseId: version.courseId,
    handoutId: version.handoutId,
    title: version.title,
    sourceSha256: HASH_A,
    format: version.format,
    versionStatus: "failed",
    totalPages: null,
    pageIndexKind: null,
    parserName: null,
    parserVersion: null,
    structureRuleVersion: "v1",
    textNormalizationVersion: "v1",
    headerFooterRuleVersion: "v1",
    paginationRuleVersion: "v1",
    structureVersion: null,
    contentHash: null,
    createdAt: FIXTURE_TIMESTAMPS.createdAt,
    updatedAt: FIXTURE_TIMESTAMPS.updatedAt,
    lastParseAttempt: {
      parseJobId: `job-${version.handoutVersionId}-failed`,
      startedAt: FIXTURE_TIMESTAMPS.createdAt,
      durationMs: null,
      status: "failed",
      error: makeAppError("PARSE_FAILED", "文件已加密，无法提取文本", {
        guidance: "请移除密码保护后重新导入",
        detail: { errorType: "ENCRYPTED_FILE" },
      }),
      partial: null,
    },
  });
}

function createFixtureCancelledMetadata(version: HandoutVersionSummary): ParseMetadata {
  return parseMetadataSchema.parse({
    ...createFixturePendingMetadata(version),
    versionStatus: "cancelled",
    lastParseAttempt: {
      parseJobId: `job-${version.handoutVersionId}-cancelled`,
      startedAt: FIXTURE_TIMESTAMPS.createdAt,
      durationMs: null,
      status: "cancelled",
      error: null,
      partial: null,
    },
  });
}

export function createFixtureMetadata(version: HandoutVersionSummary): ParseMetadata {
  switch (version.versionStatus) {
    case "succeeded":
      return createFixtureStructureBundle(version, version.structureVersion ?? 1).metadata;
    case "failed":
      return createFixtureFailedMetadata(version);
    case "pending":
      return createFixturePendingMetadata(version);
    case "cancelled":
      return createFixtureCancelledMetadata(version);
    case "parsing":
      return parseMetadataSchema.parse({
        ...createFixturePendingMetadata(version),
        versionStatus: "parsing",
        lastParseAttempt: {
          parseJobId: `job-${version.handoutVersionId}-running`,
          startedAt: FIXTURE_TIMESTAMPS.createdAt,
          durationMs: null,
          status: "running",
          error: null,
          partial: null,
        },
      });
  }
}

export function getFixtureVersion(handoutVersionId: string): HandoutVersionSummary {
  const version = createFixtureVersions().find(
    (candidate) => candidate.handoutVersionId === handoutVersionId,
  );
  if (version === undefined) {
    throw new Error(`unknown fixture version: ${handoutVersionId}`);
  }
  return version;
}

export const createFixtureSucceededVersion = (): HandoutVersionSummary =>
  getFixtureVersion(FIXTURE_IDS.versionPdf);

export const createFixtureDocxVersion = (): HandoutVersionSummary =>
  getFixtureVersion(FIXTURE_IDS.versionDocx);

export const createFixtureSourceMissingVersion = (): HandoutVersionSummary =>
  getFixtureVersion(FIXTURE_IDS.versionSourceMissing);

// ---------------------------------------------------------------------------
// 人工校正结果 / 预览
// ---------------------------------------------------------------------------

export type FixtureCorrectionSpec =
  | { correctionType: "change_level"; params: ChangeLevelInput }
  | { correctionType: "delete_header_footer"; params: DeleteHeaderFooterInput; nodeIds: string[] }
  | { correctionType: "merge_nodes"; params: MergeNodesInput }
  | { correctionType: "revert_to_version"; params: RevertInput };

/** 构造一个合法的校正结果（树 / 序列 / 校正记录同版本号，全部通过契约 schema）。 */
export function createFixtureCorrectionResult(
  version: HandoutVersionSummary,
  spec: FixtureCorrectionSpec,
  beforeStructureVersion: number,
): CorrectionResult {
  const afterStructureVersion = beforeStructureVersion + 1;
  const bundle = createFixtureStructureBundle(version, afterStructureVersion);
  const baseRecord = {
    schemaVersion: 1 as const,
    handoutVersionId: version.handoutVersionId,
    correctedBy: { kind: "local" as const, id: "local-fixture-user" },
    correctedAt: FIXTURE_TIMESTAMPS.updatedAt,
    beforeStructureVersion,
    afterStructureVersion,
  };

  let record: CorrectionRecord;
  switch (spec.correctionType) {
    case "change_level": {
      const params =
        spec.params.action === "reparent"
          ? {
              nodeId: spec.params.nodeId,
              action: spec.params.action,
              newParentId: spec.params.newParentId,
              ...(spec.params.insertIndex !== undefined
                ? { insertIndex: spec.params.insertIndex }
                : {}),
              previousParentId: NODE_IDS.chapter,
            }
          : {
              nodeId: spec.params.nodeId,
              action: spec.params.action,
              previousParentId: NODE_IDS.chapter,
            };
      record = correctionRecordSchema.parse({
        ...baseRecord,
        correctionId: `c-${version.handoutVersionId}-v${String(afterStructureVersion)}`,
        correctionType: "change_level",
        params,
        affectedNodeIds: [spec.params.nodeId],
        predecessorNodeIds: [],
      });
      break;
    }
    case "merge_nodes":
      record = correctionRecordSchema.parse({
        ...baseRecord,
        correctionId: `c-${version.handoutVersionId}-v${String(afterStructureVersion)}`,
        correctionType: "merge_nodes",
        params: { nodeIds: spec.params.nodeIds },
        predecessorNodeIds: [...spec.params.nodeIds],
        affectedNodeIds: [`node-merged-v${String(afterStructureVersion)}-0001`],
      });
      break;
    case "delete_header_footer":
      record = correctionRecordSchema.parse({
        ...baseRecord,
        correctionId: `c-${version.handoutVersionId}-v${String(afterStructureVersion)}`,
        correctionType: "delete_header_footer",
        params: { mode: spec.params.mode, nodeIds: spec.nodeIds, ruleVersion: "v1" },
        predecessorNodeIds: [],
        affectedNodeIds: [...spec.nodeIds],
      });
      break;
    case "revert_to_version":
      record = correctionRecordSchema.parse({
        ...baseRecord,
        correctionId: `c-${version.handoutVersionId}-v${String(afterStructureVersion)}`,
        correctionType: "revert_to_version",
        params: { targetStructureVersion: spec.params.targetStructureVersion },
        predecessorNodeIds: [],
        affectedNodeIds: [],
      });
      break;
  }

  return correctionResultSchema.parse({
    schemaVersion: 1,
    handoutVersionId: version.handoutVersionId,
    structureVersion: afterStructureVersion,
    tree: bundle.tree,
    sequence: bundle.sequence,
    correction: record,
  });
}

// ---------------------------------------------------------------------------
// 问答 / 报告 / 评测（v2.1 单一 schema：citations / droppedSummary）
// ---------------------------------------------------------------------------

/** 结论—引用对夹具：含 emoji（😀）与辅助平面字符（𠀀）的 `locator` 码点范围。 */
export function createFixtureQaCitations(handoutVersionId: string): QaCitation[] {
  const p1Text = "栈是后进先出的线性表😀";
  const p2Quoted = "数组实现中栈顶指针指向下一个空位𠀀";
  return [
    qaCitationSchema.parse({
      claimId: "claim-001",
      claimText: "栈是后进先出的线性表",
      citationId: "chunk-0001",
      quotedText: p1Text,
      citedPage: 1,
      rationale: "片段直接给出栈的后进先出定义（含 emoji 辅助字符）",
      handoutVersionId,
      headingPath: ["第 1 章 线性表（合成样例）", "1.1 栈的存储结构（合成样例）"],
      pageRange: { start: 1, end: 1 },
      chunkCharRange: { start: 0, end: 11 },
      locator: {
        page: 1,
        charStart: P1_QUOTED_START,
        charEnd: P1_QUOTED_START + fixtureCodePointLength(p1Text),
      },
    }),
    qaCitationSchema.parse({
      claimId: "claim-002",
      claimText: "数组实现中栈顶指针指向下一个空位",
      citationId: "chunk-0002",
      quotedText: p2Quoted,
      citedPage: 1,
      rationale: "跨页段落片段说明顺序存储的栈顶指针位置",
      handoutVersionId,
      headingPath: ["第 1 章 线性表（合成样例）", "1.1 栈的存储结构（合成样例）"],
      pageRange: { start: 1, end: 2 },
      chunkCharRange: { start: 0, end: 21 },
      locator: {
        page: 1,
        charStart: P2_QUOTED_START,
        charEnd: P2_QUOTED_START + fixtureCodePointLength(p2Quoted),
      },
    }),
  ];
}

export function createFixtureDroppedSummary(withItems = false): QaDroppedSummary {
  if (!withItems) {
    return qaDroppedSummarySchema.parse({ count: 0, items: [] });
  }
  return qaDroppedSummarySchema.parse({
    count: 1,
    items: [
      {
        citationId: "chunk-0003",
        reason: "quoted_text_not_found",
        quotedText: "合成样例：被移除的引用原文",
        citedPage: 2,
      },
    ],
  });
}

export function createFixtureQaAskResponse(options: {
  handoutVersionId: string;
  outcome?: Outcome;
  qaRecordId?: string;
  requestId?: string;
}): QaAskResponse {
  const {
    handoutVersionId,
    outcome = "answered",
    qaRecordId = FIXTURE_IDS.qaRecord,
    requestId = FIXTURE_IDS.requestId,
  } = options;
  const base = {
    requestId,
    qaRecordId,
    createdAt: FIXTURE_TIMESTAMPS.createdAt,
    configSnapshotId: FIXTURE_IDS.configSnapshot,
    outcome,
  };

  if (outcome === "answered") {
    return qaAskResponseSchema.parse({
      ...base,
      answer: "栈是后进先出的线性表，数组实现中栈顶指针指向下一个空位。",
      citations: createFixtureQaCitations(handoutVersionId),
      // 含 V2 删除项（droppedSummary.count > 0）时契约要求 regeneratedCount = 1。
      regeneratedCount: 1,
      droppedSummary: createFixtureDroppedSummary(true),
    });
  }

  if (outcome === "citation_check_failed") {
    return qaAskResponseSchema.parse({
      ...base,
      answer: null,
      citations: [],
      regeneratedCount: 1,
      droppedSummary: createFixtureDroppedSummary(true),
      message: "讲义未覆盖",
    });
  }

  return qaAskResponseSchema.parse({
    ...base,
    answer: null,
    citations: [],
    regeneratedCount: 0,
    droppedSummary: createFixtureDroppedSummary(false),
    message: "讲义未覆盖",
  });
}

/** `QaRecord` 安全投影（不含 workspaceId / userId / configSnapshotId / retrievalResult / source / batchId）。 */
export function createFixtureQaRecord(options: {
  handoutVersionId: string;
  outcome?: Outcome;
  qaRecordId?: string;
  question?: string;
}): QaRecord {
  const response = createFixtureQaAskResponse({
    handoutVersionId: options.handoutVersionId,
    outcome: options.outcome,
    qaRecordId: options.qaRecordId,
  });
  return qaRecordSchema.parse({
    qaRecordId: response.qaRecordId,
    createdAt: response.createdAt,
    handoutVersionId: options.handoutVersionId,
    question: options.question ?? "什么是栈？",
    outcome: response.outcome,
    answer: response.answer,
    citations: response.citations,
    regeneratedCount: response.regeneratedCount,
  });
}

export function createFixtureAuthSession(
  status: AuthSessionStatus = "authenticated",
  options: { email?: string } = {},
): AuthSession {
  if (status === "authenticated") {
    return authSessionSchema.parse({
      status: "authenticated",
      user: authUserSchema.parse({
        id: FIXTURE_IDS.user,
        displayName: "合成样例用户",
        email: options.email ?? "fixture@example.edu",
      }),
      workspace: authWorkspaceSchema.parse({
        id: FIXTURE_IDS.workspace,
        name: "合成样例课程组",
      }),
    });
  }
  if (status === "unavailable") {
    return authSessionSchema.parse({
      status: "unavailable",
      reason: "NOT_CONFIGURED",
      user: null,
      workspace: null,
    });
  }
  return authSessionSchema.parse({ status: "anonymous", user: null, workspace: null });
}

export function createFixtureEvalBatchSummary(
  status: EvalBatchSummary["status"] = "completed",
  overrides: Partial<EvalBatchSummary> = {},
): EvalBatchSummary {
  const base = {
    evalDatasetVersionId: FIXTURE_IDS.datasetVersion,
    configSnapshotId: FIXTURE_IDS.configSnapshot,
    createdAt: FIXTURE_TIMESTAMPS.createdAt,
  };
  if (status === "completed") {
    return evalBatchSummarySchema.parse({
      ...base,
      batchId: FIXTURE_IDS.batchCompleted,
      status: "completed",
      processed: 10,
      total: 10,
      finishedAt: FIXTURE_TIMESTAMPS.updatedAt,
      error: null,
      ...overrides,
    });
  }
  if (status === "failed") {
    return evalBatchSummarySchema.parse({
      ...base,
      batchId: FIXTURE_IDS.batchFailed,
      status: "failed",
      processed: 4,
      total: 10,
      finishedAt: FIXTURE_TIMESTAMPS.updatedAt,
      error: makeAppError("MODEL_UNAVAILABLE", "模型服务暂不可用", {
        guidance: "请稍后重试或切换配置快照",
        retryable: true,
        requestId: FIXTURE_IDS.requestId,
      }),
      ...overrides,
    });
  }
  return evalBatchSummarySchema.parse({
    ...base,
    batchId: status === "queued" ? FIXTURE_IDS.batchQueued : FIXTURE_IDS.batchRunning,
    status,
    processed: status === "queued" ? 0 : 4,
    total: 10,
    finishedAt: null,
    error: null,
    ...overrides,
  });
}

export function createFixtureBatches(): EvalBatchSummary[] {
  return [
    createFixtureEvalBatchSummary("completed"),
    createFixtureEvalBatchSummary("running"),
    createFixtureEvalBatchSummary("failed"),
    createFixtureEvalBatchSummary("queued"),
  ];
}

export function createFixtureEvalBatchProgress(
  overrides: Partial<EvalBatchProgress> = {},
): EvalBatchProgress {
  return evalBatchProgressSchema.parse({
    batchId: FIXTURE_IDS.batchRunning,
    status: "running",
    processed: 4,
    total: 10,
    updatedAt: FIXTURE_TIMESTAMPS.updatedAt,
    ...overrides,
  });
}

export function createFixtureEvalOptions(): EvalOptions {
  return evalOptionsSchema.parse({
    datasetVersions: [
      { id: FIXTURE_IDS.datasetVersion, label: "合成评测集 v1（150 题样例）" },
      { id: "44444444-4444-4444-8444-444444444403", label: "合成评测集 v2（草稿）" },
    ],
    configSnapshots: [
      {
        id: FIXTURE_IDS.configSnapshot,
        label: "结构感知切分 + 混合检索（基线）",
        isBaseline: true,
      },
      {
        id: "44444444-4444-4444-8444-444444444404",
        label: "固定长度切分 800 字（基线）",
      },
    ],
  });
}

// ---------------------------------------------------------------------------
// 报告（0–1 比例 / 0、1、null 边界 / 无样本 []  vs 有样本含 0）
// ---------------------------------------------------------------------------

const ALL_ERROR_TYPES: readonly ErrorType[] = [
  "evidence_not_retrieved",
  "retrieved_not_cited",
  "wrong_page_citation",
  "cited_chunk_does_not_support",
  "answer_omits_evidence",
] as const;

const FIXTURE_REPORT_ID = "88888888-8888-4888-8888-888888888801";

const FIXTURE_REPORT_METADATA = {
  reportId: FIXTURE_REPORT_ID,
  batchId: FIXTURE_IDS.batchCompleted,
  evalDatasetVersionId: FIXTURE_IDS.datasetVersion,
  configSnapshotId: FIXTURE_IDS.configSnapshot,
  reportSchemaVersion: "report-v1",
  metricDefinitionVersion: "metric-v1",
  statsMethodVersion: "stats-v1",
  confidenceLevel: 0.95,
  minSampleSize: 10,
  generatedAt: FIXTURE_TIMESTAMPS.updatedAt,
  generatedBy: "system",
} as const;

const FIXTURE_OUTCOME_DISTRIBUTION_10: ReportSummary["outcomeDistribution"] = [
  { outcome: "answered", count: 7, ratio: 0.7 },
  { outcome: "no_retrieval", count: 2, ratio: 0.2 },
  { outcome: "citation_check_failed", count: 1, ratio: 0.1 },
  { outcome: "model_judged_not_covered", count: 0, ratio: 0 },
];

const FIXTURE_NOT_COVERED_REFUSAL: ReportSummary["notCoveredRefusal"] = {
  total: 3,
  correctRefusalCount: 2,
  incorrectAnswerCount: 1,
  refusalRate: 2 / 3,
};

function zeroOutcomeDistribution(): ReportSummary["outcomeDistribution"] {
  return FIXTURE_OUTCOME_DISTRIBUTION_10.map((entry) => ({
    outcome: entry.outcome,
    count: 0,
    ratio: null,
  }));
}

/** 有样本但各类均为 0：5 类齐全、`count: 0`、`ratio = count / sampleSize = 0`。 */
export function createFixtureErrorTypesWithZeros(): ErrorTypeStat[] {
  return ALL_ERROR_TYPES.map((errorType) =>
    errorTypeStatSchema.parse({ errorType, count: 0, ratio: 0, judgmentSource: null }),
  );
}

/** 有样本（sampleSize=10）且部分命中：`ratio = count / sampleSize`（5 类齐全）。 */
export function createFixtureErrorTypesMixed(): ErrorTypeStat[] {
  return [
    errorTypeStatSchema.parse({
      errorType: "evidence_not_retrieved",
      count: 2,
      ratio: 0.2,
      judgmentSource: null,
    }),
    errorTypeStatSchema.parse({
      errorType: "retrieved_not_cited",
      count: 0,
      ratio: 0,
      judgmentSource: null,
    }),
    errorTypeStatSchema.parse({
      errorType: "wrong_page_citation",
      count: 3,
      ratio: 0.3,
      judgmentSource: null,
    }),
    errorTypeStatSchema.parse({
      errorType: "cited_chunk_does_not_support",
      count: 1,
      ratio: 0.1,
      judgmentSource: "model_prejudgment",
    }),
    errorTypeStatSchema.parse({
      errorType: "answer_omits_evidence",
      count: 0,
      ratio: 0,
      judgmentSource: null,
    }),
  ];
}

export function createFixtureReportMetrics(): ReportMetric[] {
  return [
    reportMetricSchema.parse({
      key: "citation_precision",
      mean: 0.8,
      sampleSize: 10,
      confidenceInterval: { lower: 0.55, upper: 0.93, confidenceLevel: 0.95 },
      insufficientSample: false,
      judgmentSource: null,
    }),
    reportMetricSchema.parse({
      key: "citation_recall",
      mean: 0.6,
      sampleSize: 10,
      confidenceInterval: { lower: 0.35, upper: 0.8, confidenceLevel: 0.95 },
      insufficientSample: false,
      judgmentSource: null,
    }),
    reportMetricSchema.parse({
      key: "citation_f1",
      mean: 0.68,
      sampleSize: 10,
      confidenceInterval: { lower: 0.45, upper: 0.85 },
      insufficientSample: false,
      judgmentSource: null,
    }),
    reportMetricSchema.parse({
      key: "support_rate",
      mean: 1,
      sampleSize: 10,
      confidenceInterval: { lower: 0.72, upper: 1, confidenceLevel: 0.95 },
      insufficientSample: false,
      judgmentSource: "model_prejudgment",
    }),
    reportMetricSchema.parse({
      key: "unsupported_citation_rate",
      mean: 0,
      sampleSize: 10,
      confidenceInterval: null,
      insufficientSample: false,
      judgmentSource: "model_prejudgment",
    }),
    reportMetricSchema.parse({
      key: "retrieval_hit_rate",
      mean: null,
      sampleSize: null,
      confidenceInterval: null,
      insufficientSample: false,
      judgmentSource: null,
    }),
    reportMetricSchema.parse({
      key: "mrr",
      mean: 0.75,
      sampleSize: 10,
      confidenceInterval: { lower: 0.5, upper: 0.9, confidenceLevel: 0.95 },
      insufficientSample: false,
      judgmentSource: null,
    }),
    reportMetricSchema.parse({
      key: "answer_faithfulness",
      mean: 0.9,
      sampleSize: 10,
      confidenceInterval: { lower: 0.7, upper: 0.98, confidenceLevel: 0.95 },
      insufficientSample: false,
      judgmentSource: "model_prejudgment",
    }),
  ];
}

function zeroReportMetrics(): ReportMetric[] {
  return createFixtureReportMetrics().map((metric) =>
    reportMetricSchema.parse({
      key: metric.key,
      mean: null,
      sampleSize: 0,
      confidenceInterval: null,
      insufficientSample: false,
      judgmentSource: null,
    }),
  );
}

export function createFixtureReportSummary(options: { hasSample?: boolean } = {}): ReportSummary {
  const { hasSample = true } = options;
  if (!hasSample) {
    return reportSummarySchema.parse({
      ...FIXTURE_REPORT_METADATA,
      sampleSize: 0,
      metrics: zeroReportMetrics(),
      // 样本量 0 → 5 类错误类型与 4 项 outcome 仍齐全：count 0、ratio null（不臆造 0）。
      errorTypes: ALL_ERROR_TYPES.map((errorType) => ({
        errorType,
        count: 0,
        ratio: null,
        judgmentSource: null,
      })),
      outcomeDistribution: zeroOutcomeDistribution(),
      notCoveredRefusal: {
        total: 0,
        correctRefusalCount: 0,
        incorrectAnswerCount: 0,
        refusalRate: null,
      },
    });
  }
  return reportSummarySchema.parse({
    ...FIXTURE_REPORT_METADATA,
    sampleSize: 10,
    metrics: createFixtureReportMetrics(),
    errorTypes: createFixtureErrorTypesMixed(),
    outcomeDistribution: FIXTURE_OUTCOME_DISTRIBUTION_10,
    notCoveredRefusal: FIXTURE_NOT_COVERED_REFUSAL,
  });
}

/** 夹具题项 / 报告默认归属的章节 key（与 `FIXTURE_DIMENSION_BASE.chapter` 一致，供维度过滤复用）。 */
export const FIXTURE_CHAPTER_KEY = "ch-001";

const FIXTURE_DIMENSION_BASE: Record<
  ReportDimensionsResponse["dimension"],
  { dimensionKey: string; label: string }
> = {
  course: { dimensionKey: FIXTURE_IDS.courseDs, label: "数据结构（合成样例）" },
  handout: { dimensionKey: FIXTURE_IDS.handoutDs, label: "第 1 章 线性表（合成样例）" },
  chapter: { dimensionKey: FIXTURE_CHAPTER_KEY, label: "1.1 栈的存储结构（合成样例）" },
  question_type: { dimensionKey: "concept_definition", label: "概念定义" },
  eval_batch: { dimensionKey: FIXTURE_IDS.batchCompleted, label: "已完成批次（合成样例）" },
};

export function createFixtureDimensionRows(
  dimension: ReportDimensionsResponse["dimension"],
): DimensionRow[] {
  const base = FIXTURE_DIMENSION_BASE[dimension];
  return [
    dimensionRowSchema.parse({
      ...base,
      sampleSize: 10,
      metrics: createFixtureReportMetrics(),
      errorTypes: createFixtureErrorTypesMixed(),
      outcomeDistribution: FIXTURE_OUTCOME_DISTRIBUTION_10,
      notCoveredRefusal: FIXTURE_NOT_COVERED_REFUSAL,
      ...(dimension === "chapter" ? { flags: ["cross_chapter"] } : {}),
    }),
  ];
}

export function createFixtureEvalValidationRecords(): EvalValidationRecord[] {
  return [
    evalValidationRecordSchema.parse({
      validationRecordId: "vr-0001",
      claimId: "claim-001",
      citationId: "chunk-0001",
      supportLevel: "fully_supported",
      errorTypes: [],
      rationale: "引用原文与结论一致",
      evidenceChunkIds: ["chunk-0001"],
    }),
    evalValidationRecordSchema.parse({
      validationRecordId: "vr-0002",
      claimId: "claim-002",
      citationId: "chunk-0002",
      supportLevel: "partially_supported",
      errorTypes: ["answer_omits_evidence"],
      rationale: "引用片段仅部分支持结论",
      evidenceChunkIds: ["chunk-0002"],
    }),
    evalValidationRecordSchema.parse({
      validationRecordId: "vr-0003",
      claimId: null,
      citationId: null,
      supportLevel: null,
      errorTypes: [],
    }),
  ];
}

export function createFixtureEvalItemResult(
  options: {
    outcome?: Outcome;
    withOptionalTrace?: boolean;
    handoutVersionId?: string;
    itemId?: string;
  } = {},
): EvalItemResult {
  const {
    outcome = "answered",
    withOptionalTrace = true,
    handoutVersionId = FIXTURE_IDS.versionPdf,
    itemId = "item-0001",
  } = options;

  const base = {
    itemId,
    questionText: "什么是栈？它为什么是后进先出的？",
    questionType: "concept_definition" as const,
    outcome,
  };

  if (outcome !== "answered") {
    return evalItemResultSchema.parse({
      ...base,
      answer: null,
      citations: [],
      supportLevel: null,
      errorTypes: [],
      evalValidationRecords: [],
      ...(withOptionalTrace
        ? {
            qaRecordId: FIXTURE_IDS.qaRecord,
            goldChunks: [],
            retrievedChunks: [],
          }
        : {}),
    });
  }

  return evalItemResultSchema.parse({
    ...base,
    answer: "栈是后进先出的线性表。",
    citations: createFixtureQaCitations(handoutVersionId),
    supportLevel: "partially_supported",
    errorTypes: ["answer_omits_evidence"],
    evalValidationRecords: createFixtureEvalValidationRecords(),
    ...(withOptionalTrace
      ? {
          qaRecordId: FIXTURE_IDS.qaRecord,
          goldChunks: [
            evalGoldChunkSchema.parse({
              chunkId: "chunk-gold-0001",
              handoutVersionId,
              citedPage: 1,
            }),
          ],
          retrievedChunks: [
            evalRetrievedChunkSchema.parse({
              chunkId: "chunk-0001",
              rank: 1,
              score: 0.91,
              channels: ["vector", "fts"],
              rrfScore: 0.031,
              compositeScore: 0.88,
              handoutVersionId,
              rerankScore: 0.95,
            }),
          ],
        }
      : {}),
  });
}

export function createFixtureReportBundle(
  batchId: string = FIXTURE_IDS.batchCompleted,
): ReportBundleResponse {
  return reportBundleResponseSchema.parse({
    report: { ...createFixtureReportSummary({ hasSample: true }), batchId },
    batch: createFixtureEvalBatchSummary("completed", { batchId }),
  });
}

export function createFixtureReportDimensions(
  dimension: ReportDimensionsResponse["dimension"] = "chapter",
): ReportDimensionsResponse {
  return reportDimensionsResponseSchema.parse({
    dimension,
    rows: createFixtureDimensionRows(dimension),
    rowsAdditive: dimension !== "chapter",
    ...(dimension === "chapter"
      ? { aggregationNotice: "跨章题项在多章重复计入，各行不可直接相加" }
      : {}),
  });
}

export function createFixtureReportItemsResponse(
  options: {
    outcome?: Outcome;
    total?: number;
    withOptionalTrace?: boolean;
  } = {},
): ReportItemsResponse {
  const items = [
    createFixtureEvalItemResult({
      outcome: options.outcome ?? "answered",
      withOptionalTrace: options.withOptionalTrace ?? true,
    }),
  ];
  return reportItemsResponseSchema.parse({
    items,
    total: options.total ?? items.length,
    limit: REPORT_ITEMS_DEFAULT_LIMIT,
    offset: 0,
  });
}

export function createFixtureKbCloudStatus(
  handoutVersionId: string = FIXTURE_IDS.versionPptx,
  syncState: KbCloudStatus["syncState"] = "synced",
  indexStatus: KbCloudStatus["indexStatus"] = "ready",
): KbCloudStatus {
  return kbCloudStatusSchema.parse({
    handoutVersionId,
    syncState,
    indexStatus,
    updatedAt: FIXTURE_TIMESTAMPS.updatedAt,
  });
}

// ---------------------------------------------------------------------------
// 桌面 IPC 夹具（同步 / 定位 / 导出 / 导入）
// ---------------------------------------------------------------------------

export const FIXTURE_VERSION_SYNC_INDEX: Readonly<
  Record<string, Pick<VersionSyncStatus, "syncState" | "indexStatus">>
> = {
  [FIXTURE_IDS.versionPdf]: { syncState: "not_synced", indexStatus: "not_indexed" },
  [FIXTURE_IDS.versionPptx]: { syncState: "synced", indexStatus: "ready" },
  [FIXTURE_IDS.versionDocx]: { syncState: "pending", indexStatus: "pendingIndex" },
  [FIXTURE_IDS.versionSourceMissing]: { syncState: "failed", indexStatus: "failed" },
  [FIXTURE_IDS.versionFailed]: { syncState: "unknown", indexStatus: "unknown" },
  [FIXTURE_IDS.versionPending]: { syncState: "not_synced", indexStatus: "not_indexed" },
};

export function createFixtureVersionSyncStatus(
  handoutVersionId: string,
  syncState: VersionSyncStatus["syncState"],
  indexStatus: VersionSyncStatus["indexStatus"],
): VersionSyncStatus {
  return versionSyncStatusSchema.parse({ handoutVersionId, syncState, indexStatus });
}

export function createFixtureSourceLocateResult(
  input: SourceLocateInput,
  version: HandoutVersionSummary,
): SourceLocateResult {
  if (version.pageIndexKind === null) {
    throw new Error("fixture locate requires a parsed version (pageIndexKind)");
  }
  const pageIndexKind = version.pageIndexKind;
  const base = {
    schemaVersion: 1 as const,
    handoutVersionId: version.handoutVersionId,
    pageIndexKind,
    page: input.page,
  };
  if (!version.localSourceAvailable) {
    return sourceLocateResultSchema.parse({
      ...base,
      status: "source_missing",
      notice: "本地无原件，未在本地原件中定位（降级展示）",
    });
  }
  // 合法触发 locate_failed：引用原文未在合成正文中匹配，或码点区间越界（非法入参由入参 schema 拒绝）。
  const bodyCodePointLength = fixtureCodePointLength(BODY_TEXT);
  const quotedTextNotMatched =
    input.quotedText !== undefined && !BODY_TEXT.includes(input.quotedText);
  const rangeOutOfBounds =
    input.charEnd !== undefined &&
    (input.charEnd > bodyCodePointLength ||
      (input.charStart !== undefined && input.charStart >= bodyCodePointLength));
  if (quotedTextNotMatched || rangeOutOfBounds) {
    return sourceLocateResultSchema.parse({
      ...base,
      status: "locate_failed",
      notice: "引用内容未在本地原件中定位（降级展示）",
    });
  }
  if (pageIndexKind === "docx_logical_page") {
    return sourceLocateResultSchema.parse({
      ...base,
      status: "located_degraded",
      notice: "DOCX 仅有逻辑页（非 Word 物理页码），未在本地原件中定位（降级展示）",
    });
  }
  return sourceLocateResultSchema.parse({ ...base, status: "located" });
}

export function createFixturePickFileResult(): PickFileResult {
  return {
    candidateId: "candidate-fixture-0001",
    fileName: "合成样例-第1章.pdf",
    format: "pdf",
    sizeBytes: 20480,
    sha256: HASH_C,
    duplicateOfVersionIds: [],
  };
}

export function createFixtureImportResult(version: {
  handoutVersionId: string;
  courseId: string;
  handoutId: string;
  title: string;
}): ImportResult {
  return {
    schemaVersion: 1,
    handoutVersionId: version.handoutVersionId,
    courseId: version.courseId,
    handoutId: version.handoutId,
    title: version.title,
    metadata: createFixturePendingMetadata({
      schemaVersion: 1,
      handoutVersionId: version.handoutVersionId,
      courseId: version.courseId,
      handoutId: version.handoutId,
      title: version.title,
      format: "pdf",
      versionStatus: "pending",
      structureVersion: null,
      totalPages: null,
      pageIndexKind: null,
      localSourceAvailable: true,
      createdAt: FIXTURE_TIMESTAMPS.createdAt,
      updatedAt: FIXTURE_TIMESTAMPS.updatedAt,
    }),
  };
}

function stripControlChars(value: string): string {
  return Array.from(value)
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code >= 0x20 && code !== 0x7f;
    })
    .join("");
}

function sanitizePdfDisplayName(rawName: string, fallbackBase: string): string {
  const baseName = rawName.split(/[\\/]/).pop() ?? "";
  const cleaned = stripControlChars(baseName).replace(/[. ]+$/g, "");
  const fallback = stripControlChars(fallbackBase).replace(/[. ]+$/g, "");
  const candidate = cleaned.length > 0 && cleaned !== "." && cleaned !== ".." ? cleaned : fallback;
  if (candidate.length === 0 || candidate === "." || candidate === "..") {
    throw makeAppError("VALIDATION_ERROR", "导出文件名不合法", {
      detail: { field: "suggestedFileName" },
    });
  }
  return candidate.toLowerCase().endsWith(".pdf") ? candidate : `${candidate}.pdf`;
}

export function createFixtureExportPrintToPdfResult(
  input: ExportPrintToPdfInput,
): ExportPrintToPdfResult {
  const parsed = parseAdapterInput(
    exportPrintToPdfInputSchema,
    input,
    "PDF 导出参数不合法",
    "batchId",
  );
  const fallbackBase = `${parsed.batchId}.pdf`;
  const rawName = parsed.suggestedFileName ?? fallbackBase;
  const fileName = sanitizePdfDisplayName(rawName, fallbackBase);
  const result = exportPrintToPdfResultSchema.safeParse({ status: "saved", fileName });
  if (!result.success) {
    throw makeAppError("VALIDATION_ERROR", "导出文件名不合法", {
      detail: { field: parsed.suggestedFileName === undefined ? "batchId" : "suggestedFileName" },
    });
  }
  return result.data;
}

export function createFixturePreviewSourceResult(
  version: HandoutVersionSummary,
  nodeId: string,
): PreviewSourceResult {
  if (version.pageIndexKind === null) {
    throw new Error("fixture previewSource requires a parsed version (pageIndexKind)");
  }
  const pageIndexKind = version.pageIndexKind;
  if (pageIndexKind === "docx_logical_page") {
    return previewSourceResultSchema.parse({
      schemaVersion: 1,
      handoutVersionId: version.handoutVersionId,
      nodeId,
      status: "opened_degraded",
      pageIndexKind,
      pageStart: 1,
      pageEnd: 2,
      degraded: true,
      notice: "DOCX 为逻辑页（非 Word 物理页码），按逻辑页展示并高亮对应段落",
    });
  }
  return previewSourceResultSchema.parse({
    schemaVersion: 1,
    handoutVersionId: version.handoutVersionId,
    nodeId,
    status: "opened",
    pageIndexKind,
    pageStart: 1,
    pageEnd: 1,
    degraded: false,
    notice: null,
  });
}

export function createFixtureAppInfo(): AppInfo {
  return appInfoSchema.parse({ name: "课程讲义问答与评估系统", version: "0.0.0-fixture" });
}
