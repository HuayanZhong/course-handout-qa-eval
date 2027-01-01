import type {
  CorrectionRecord,
  ExtractedDocument,
  NormalizedParagraph,
  NormalizedParagraphSequence,
  ParseMetadata,
  StructureNode,
  StructureTree,
  WorkspaceIndex,
} from "../../src/index";

export const HANDOUT_VERSION_ID = "hv-foma30-0001";
export const ROOT_ID = HANDOUT_VERSION_ID;
export const CREATED_AT = "2027-01-01T18:00:00.000Z";
export const HASH_A = "a".repeat(64);
export const HASH_B = "b".repeat(64);

export function makeParagraphNode(overrides: Partial<StructureNode> = {}): StructureNode {
  return {
    nodeId: "node-paragraph-0001",
    nodeType: "paragraph",
    level: 4,
    title: null,
    text: "第一段😀",
    parentId: "node-section-0001",
    childIds: [],
    pageStart: 1,
    pageEnd: 2,
    charStart: 0,
    charEnd: 4,
    ...overrides,
  };
}

export function makeNodes(): StructureNode[] {
  return [
    {
      nodeId: "node-chapter-0001",
      nodeType: "chapter",
      level: 1,
      title: "第一章",
      text: null,
      parentId: ROOT_ID,
      childIds: ["node-section-0001"],
      pageStart: 1,
      pageEnd: 2,
      charStart: 0,
      charEnd: 4,
    },
    {
      nodeId: "node-section-0001",
      nodeType: "section",
      level: 2,
      title: "第一节",
      text: null,
      parentId: "node-chapter-0001",
      childIds: ["node-paragraph-0001"],
      pageStart: 1,
      pageEnd: 1,
      charStart: 0,
      charEnd: 4,
    },
    makeParagraphNode(),
    {
      nodeId: "node-paragraph-0002",
      nodeType: "paragraph",
      level: 4,
      title: null,
      text: "Second ✓",
      parentId: ROOT_ID,
      childIds: [],
      pageStart: 2,
      pageEnd: 2,
      charStart: 5,
      charEnd: 13,
    },
  ];
}

export function makeTree(overrides: Partial<StructureTree> = {}): StructureTree {
  return {
    schemaVersion: 1,
    handoutVersionId: HANDOUT_VERSION_ID,
    structureVersion: 1,
    rootId: ROOT_ID,
    totalPages: 2,
    pageIndexKind: "pdf_physical",
    nodes: makeNodes(),
    ...overrides,
  };
}

export function makeParagraph(overrides: Partial<NormalizedParagraph> = {}): NormalizedParagraph {
  return {
    paragraphId: "node-paragraph-0001",
    nodeId: "node-paragraph-0001",
    order: 0,
    text: "第一段😀",
    pageStart: 1,
    pageEnd: 2,
    pageSegments: [
      { page: 1, charStart: 0, charEnd: 2 },
      { page: 2, charStart: 2, charEnd: 4 },
    ],
    charStart: 0,
    charEnd: 4,
    pathNodeIds: ["node-chapter-0001", "node-section-0001", "node-paragraph-0001"],
    ...overrides,
  };
}

export function makeSequence(
  overrides: Partial<NormalizedParagraphSequence> = {},
): NormalizedParagraphSequence {
  return {
    schemaVersion: 1,
    handoutVersionId: HANDOUT_VERSION_ID,
    structureVersion: 1,
    totalPages: 2,
    pageIndexKind: "pdf_physical",
    normalizedBodyText: "第一段😀\nSecond ✓",
    paragraphs: [
      makeParagraph(),
      {
        paragraphId: "node-paragraph-0002",
        nodeId: "node-paragraph-0002",
        order: 1,
        text: "Second ✓",
        pageStart: 2,
        pageEnd: 2,
        pageSegments: [{ page: 2, charStart: 5, charEnd: 13 }],
        charStart: 5,
        charEnd: 13,
        pathNodeIds: ["node-paragraph-0002"],
      },
    ],
    ...overrides,
  };
}

export function makeSucceededMetadata(overrides: Partial<ParseMetadata> = {}): ParseMetadata {
  return {
    schemaVersion: 1,
    handoutVersionId: HANDOUT_VERSION_ID,
    courseId: "course-1",
    handoutId: "handout-1",
    title: "数据结构讲义",
    sourceSha256: HASH_A,
    format: "pdf",
    versionStatus: "succeeded",
    totalPages: 2,
    pageIndexKind: "pdf_physical",
    parserName: "pdfjs-dist",
    parserVersion: "5.0.0",
    structureRuleVersion: "v1",
    textNormalizationVersion: "v1",
    headerFooterRuleVersion: "v1",
    paginationRuleVersion: "v1",
    structureVersion: 1,
    contentHash: HASH_B,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    lastParseAttempt: {
      parseJobId: "job-1",
      startedAt: CREATED_AT,
      durationMs: 120,
      status: "succeeded",
      error: null,
      partial: null,
    },
    ...overrides,
  };
}

export const FAILED_ATTEMPT = {
  parseJobId: "job-2",
  startedAt: CREATED_AT,
  durationMs: null,
  status: "failed" as const,
  error: {
    code: "PARSE_FAILED" as const,
    detail: { errorType: "CORRUPTED_FILE" as const },
    message: "文件损坏",
    guidance: "请重新导出后导入",
    retryable: false,
  },
  partial: null,
};

export function makeCorrectionRecord(overrides: Partial<CorrectionRecord> = {}): CorrectionRecord {
  return {
    schemaVersion: 1,
    correctionId: `c-${HANDOUT_VERSION_ID}-v2`,
    handoutVersionId: HANDOUT_VERSION_ID,
    correctionType: "delete_header_footer",
    correctedBy: { kind: "local", id: "local-user-1" },
    correctedAt: CREATED_AT,
    params: {
      mode: "selected",
      nodeIds: ["node-paragraph-0002"],
      ruleVersion: "v1",
    },
    affectedNodeIds: ["node-paragraph-0002"],
    predecessorNodeIds: [],
    beforeStructureVersion: 1,
    afterStructureVersion: 2,
    ...overrides,
  };
}

export function makeWorkspaceIndex(overrides: Partial<WorkspaceIndex> = {}): WorkspaceIndex {
  return {
    schemaVersion: 1,
    courses: [{ courseId: "course-1", title: "数据结构", createdAt: CREATED_AT }],
    handouts: [
      {
        handoutId: "handout-1",
        courseId: "course-1",
        title: "第一章 绪论",
        createdAt: CREATED_AT,
      },
    ],
    ...overrides,
  };
}

export function makeExtractedDocument(
  overrides: Partial<ExtractedDocument> = {},
): ExtractedDocument {
  return {
    format: "pdf",
    totalPages: 2,
    pageIndexKind: "pdf_physical",
    parserName: "pdfjs-dist",
    parserVersion: "5.0.0",
    blocks: [
      {
        order: 0,
        kind: "heading",
        text: "第一章",
        pageRuns: [{ page: 1, start: 0, end: 3 }],
        headingLevelHint: 1,
        sourceHint: "font_size",
      },
      {
        order: 1,
        kind: "paragraph",
        text: "跨页段落😀",
        pageRuns: [
          { page: 1, start: 0, end: 4 },
          { page: 2, start: 4, end: 5 },
        ],
        headingLevelHint: null,
        sourceHint: "none",
      },
    ],
    ...overrides,
  };
}
