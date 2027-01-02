import { describe, expect, it } from "vitest";

import {
  ALL_IPC_CHANNEL_NAMES,
  CHUNK_IPC_CHANNELS,
  HANDOUT_IPC_CHANNELS,
  IPC_CHANNELS,
} from "../../src/ipc/index";
import {
  changeLevelInputSchema,
  collectInvalidFieldPaths,
  correctionResultSchema,
  deletePreviewResultSchema,
  exportJsonResultSchema,
  importInputSchema,
  importResultSchema,
  ipcResultSchema,
  listCorrectionsResultSchema,
  parseProgressEventSchema,
  previewDeleteInputSchema,
  previewSourceResultSchema,
  structureExportBundleSchema,
} from "../../src/ipc/index";
import {
  CREATED_AT,
  HANDOUT_VERSION_ID,
  makeCorrectionRecord,
  makeSequence,
  makeSucceededMetadata,
  makeTree,
} from "./fixtures";

describe("IPC channel registry", () => {
  it("exposes namespaced channel names and keeps app:info compatible", () => {
    expect(IPC_CHANNELS.appInfo).toBe("app:info");
    expect(HANDOUT_IPC_CHANNELS.pickFile).toBe("handout:pickFile");
    expect(HANDOUT_IPC_CHANNELS.parseProgress).toBe("parse:progress");
    expect(HANDOUT_IPC_CHANNELS.getTree).toBe("structure:getTree");
    expect(new Set(ALL_IPC_CHANNEL_NAMES).size).toBe(ALL_IPC_CHANNEL_NAMES.length);
    expect(ALL_IPC_CHANNEL_NAMES).toContain("app:info");
    expect(CHUNK_IPC_CHANNELS.start).toBe("chunk:start");
    expect(ALL_IPC_CHANNEL_NAMES).toContain("chunk:progress");
    expect(ALL_IPC_CHANNEL_NAMES).toHaveLength(
      1 + Object.keys(HANDOUT_IPC_CHANNELS).length + Object.keys(CHUNK_IPC_CHANNELS).length,
    );
  });
});

describe("IPC input schemas", () => {
  it("rejects undeclared fields such as actorId and arbitrary paths (.strict())", () => {
    const parsed = importInputSchema.safeParse({
      candidateId: "cand-1",
      title: "讲义",
      courseId: "course-1",
      actorId: "user-1",
    });
    expect(parsed.success).toBe(false);
    expect(
      importInputSchema.safeParse({
        candidateId: "cand-1",
        title: "讲义",
        filePath: "C:/secret/handout.pdf",
      }).success,
    ).toBe(false);
    expect(
      changeLevelInputSchema.safeParse({
        handoutVersionId: HANDOUT_VERSION_ID,
        expectedStructureVersion: 1,
        nodeId: "node-paragraph-0001",
        action: "promote",
        actorId: "user-1",
      }).success,
    ).toBe(false);
  });

  it("requires newParentId only for reparent", () => {
    expect(
      changeLevelInputSchema.safeParse({
        handoutVersionId: HANDOUT_VERSION_ID,
        expectedStructureVersion: 1,
        nodeId: "node-paragraph-0001",
        action: "reparent",
      }).success,
    ).toBe(false);
    expect(
      changeLevelInputSchema.safeParse({
        handoutVersionId: HANDOUT_VERSION_ID,
        expectedStructureVersion: 1,
        nodeId: "node-paragraph-0001",
        action: "reparent",
        newParentId: "node-chapter-0001",
        insertIndex: 0,
      }).success,
    ).toBe(true);
    expect(
      changeLevelInputSchema.safeParse({
        handoutVersionId: HANDOUT_VERSION_ID,
        expectedStructureVersion: 1,
        nodeId: "node-paragraph-0001",
        action: "promote",
        newParentId: "ignored",
      }).success,
    ).toBe(true);
  });

  it("enforces delete selection semantics (v2.1 patch 4)", () => {
    const base = { handoutVersionId: HANDOUT_VERSION_ID, mode: "selected" as const };
    expect(previewDeleteInputSchema.safeParse(base).success).toBe(false);
    expect(previewDeleteInputSchema.safeParse({ ...base, nodeIds: [] }).success).toBe(false);
    expect(previewDeleteInputSchema.safeParse({ ...base, nodeIds: ["n1"] }).success).toBe(true);
    expect(
      previewDeleteInputSchema.safeParse({
        handoutVersionId: HANDOUT_VERSION_ID,
        mode: "repeated_text",
      }).success,
    ).toBe(true);
    expect(
      previewDeleteInputSchema.safeParse({
        handoutVersionId: HANDOUT_VERSION_ID,
        mode: "repeated_text",
        nodeIds: [],
      }).success,
    ).toBe(false);
    expect(previewDeleteInputSchema.safeParse({ ...base, nodeIds: ["n1", "n1"] }).success).toBe(
      false,
    );
  });

  it("reports invalid field paths without echoing values", () => {
    const result = importInputSchema.safeParse({ candidateId: "secret-token-value", title: "" });
    expect(result.success).toBe(false);
    const paths = result.success ? [] : collectInvalidFieldPaths(result.error);
    expect(paths).toContain("title");
    expect(paths.join(",")).not.toContain("secret-token-value");
  });
});

describe("IPC output schemas and IpcResult envelope", () => {
  it("wraps data and errors in the unified IpcResult envelope", () => {
    const schema = ipcResultSchema(importResultSchema);
    const data = {
      schemaVersion: 1,
      handoutVersionId: HANDOUT_VERSION_ID,
      courseId: "course-1",
      handoutId: "handout-1",
      title: "讲义",
      metadata: makeSucceededMetadata(),
    };
    expect(schema.safeParse({ ok: true, data }).success).toBe(true);
    expect(
      schema.safeParse({
        ok: false,
        error: {
          code: "IMPORT_REJECTED",
          detail: { errorType: "UNSUPPORTED_FORMAT" },
          message: "不支持的文件格式",
          guidance: "请选择 PDF / PPTX / DOCX 文件",
          retryable: false,
        },
      }).success,
    ).toBe(true);
    expect(schema.safeParse({ ok: true, data: { ...data, schemaVersion: 2 } }).success).toBe(false);
  });

  it("accepts a correction result with tree / sequence / record", () => {
    const result = {
      schemaVersion: 1,
      handoutVersionId: HANDOUT_VERSION_ID,
      structureVersion: 2,
      tree: makeTree({ structureVersion: 2 }),
      sequence: makeSequence({ structureVersion: 2 }),
      correction: makeCorrectionRecord(),
    };
    expect(correctionResultSchema.safeParse(result).success).toBe(true);
  });

  it("validates delete preview, candidate lists and correction list ordering", () => {
    expect(
      deletePreviewResultSchema.safeParse({
        schemaVersion: 1,
        handoutVersionId: HANDOUT_VERSION_ID,
        ruleVersion: "v1",
        hits: [
          {
            paragraphId: "node-paragraph-0002",
            page: 2,
            textPreview: "页眉",
            isHeaderFooterCandidate: true,
            groupKey: "hf-repeated-0001",
          },
        ],
        estimatedAffectedCount: 1,
      }).success,
    ).toBe(true);
    expect(
      deletePreviewResultSchema.safeParse({
        schemaVersion: 1,
        handoutVersionId: HANDOUT_VERSION_ID,
        ruleVersion: "v1",
        hits: [],
        estimatedAffectedCount: 0,
      }).success,
    ).toBe(true);
    expect(
      listCorrectionsResultSchema.safeParse({
        schemaVersion: 1,
        handoutVersionId: HANDOUT_VERSION_ID,
        records: [
          makeCorrectionRecord({
            beforeStructureVersion: 2,
            afterStructureVersion: 3,
            correctionId: `c-${HANDOUT_VERSION_ID}-v3`,
          }),
          makeCorrectionRecord(),
        ],
      }).success,
    ).toBe(false);
  });

  it("validates export bundle consistency and export result statuses", () => {
    const bundle = {
      schemaVersion: 1,
      exportKind: "structure_export",
      exportedAt: CREATED_AT,
      tree: makeTree(),
      sequence: makeSequence(),
      metadata: makeSucceededMetadata(),
    };
    expect(structureExportBundleSchema.safeParse(bundle).success).toBe(true);
    expect(
      structureExportBundleSchema.safeParse({
        ...bundle,
        sequence: makeSequence({ structureVersion: 2 }),
      }).success,
    ).toBe(false);
    expect(
      structureExportBundleSchema.safeParse({
        ...bundle,
        metadata: makeSucceededMetadata({
          versionStatus: "failed",
          totalPages: null,
          pageIndexKind: null,
          parserName: null,
          parserVersion: null,
          structureVersion: null,
          contentHash: null,
        }),
      }).success,
    ).toBe(false);
    expect(
      exportJsonResultSchema.safeParse({ status: "exported", fileName: "a.json" }).success,
    ).toBe(true);
    expect(exportJsonResultSchema.safeParse({ status: "cancelled" }).success).toBe(true);
  });

  it("validates preview source rules (DOCX must be degraded with notice)", () => {
    const base = {
      schemaVersion: 1,
      handoutVersionId: HANDOUT_VERSION_ID,
      nodeId: "node-paragraph-0001",
      pageIndexKind: "pdf_physical",
      pageStart: 1,
      pageEnd: 2,
      status: "opened",
      degraded: false,
      notice: null,
    };
    expect(previewSourceResultSchema.safeParse(base).success).toBe(true);
    expect(
      previewSourceResultSchema.safeParse({ ...base, status: "opened_degraded", degraded: true })
        .success,
    ).toBe(false);
    expect(
      previewSourceResultSchema.safeParse({
        ...base,
        pageIndexKind: "docx_logical_page",
        status: "opened_degraded",
        degraded: true,
        notice: "DOCX 为逻辑页（非 Word 物理页码）",
      }).success,
    ).toBe(true);
    expect(
      previewSourceResultSchema.safeParse({
        ...base,
        pageIndexKind: "docx_logical_page",
      }).success,
    ).toBe(false);
  });

  it("validates parse progress events", () => {
    const base = {
      schemaVersion: 1,
      handoutVersionId: HANDOUT_VERSION_ID,
      parseJobId: "job-1",
      stage: "extracting",
      processed: 1,
      total: 2,
      percent: 50,
      status: "running",
      error: null,
    };
    expect(parseProgressEventSchema.safeParse(base).success).toBe(true);
    expect(
      parseProgressEventSchema.safeParse({ ...base, total: 0, processed: 0, percent: 0 }).success,
    ).toBe(false);
    expect(parseProgressEventSchema.safeParse({ ...base, processed: 3 }).success).toBe(false);
  });
});
