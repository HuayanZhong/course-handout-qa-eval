import { describe, expect, it } from "vitest";

import {
  extractedBlockSchema,
  extractedDocumentSchema,
  appErrorSchema,
  localIdentitySchema,
  workspaceIndexSchema,
} from "../../src/index";
import { CREATED_AT, makeExtractedDocument, makeWorkspaceIndex } from "./fixtures";

describe("workspaceIndexSchema (v2.1 option A)", () => {
  it("accepts courses / handouts registry only", () => {
    expect(workspaceIndexSchema.safeParse(makeWorkspaceIndex()).success).toBe(true);
  });

  it("rejects version summaries embedded (only meta.json is the source of truth)", () => {
    expect(workspaceIndexSchema.safeParse({ ...makeWorkspaceIndex(), versions: [] }).success).toBe(
      false,
    );
  });

  it("rejects duplicate ids and handouts referencing unknown courses", () => {
    expect(
      workspaceIndexSchema.safeParse({
        ...makeWorkspaceIndex(),
        handouts: [
          {
            handoutId: "handout-1",
            courseId: "course-missing",
            title: "讲义",
            createdAt: CREATED_AT,
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      workspaceIndexSchema.safeParse({
        ...makeWorkspaceIndex(),
        courses: [
          { courseId: "course-1", title: "A", createdAt: CREATED_AT },
          { courseId: "course-1", title: "B", createdAt: CREATED_AT },
        ],
      }).success,
    ).toBe(false);
  });

  it("validates localIdentity and rejects unknown fields", () => {
    expect(
      localIdentitySchema.safeParse({
        schemaVersion: 1,
        localUserId: "local-1",
        createdAt: CREATED_AT,
      }).success,
    ).toBe(true);
    expect(
      localIdentitySchema.safeParse({
        schemaVersion: 1,
        localUserId: "local-1",
        createdAt: CREATED_AT,
        secret: "x",
      }).success,
    ).toBe(false);
  });
});

describe("extractedDocumentSchema (A3 pageRuns)", () => {
  it("accepts a cross-page paragraph block with contiguous pageRuns", () => {
    expect(extractedDocumentSchema.safeParse(makeExtractedDocument()).success).toBe(true);
  });

  it("rejects non-contiguous, non-monotonic, mis-anchored pageRuns", () => {
    const base = makeExtractedDocument();
    const block = base.blocks[1]!;
    expect(
      extractedBlockSchema.safeParse({
        ...block,
        pageRuns: [
          { page: 1, start: 0, end: 3 },
          { page: 2, start: 4, end: 5 },
        ],
      }).success,
    ).toBe(false);
    expect(
      extractedBlockSchema.safeParse({
        ...block,
        pageRuns: [
          { page: 2, start: 0, end: 4 },
          { page: 1, start: 4, end: 5 },
        ],
      }).success,
    ).toBe(false);
    expect(
      extractedBlockSchema.safeParse({
        ...block,
        pageRuns: [{ page: 1, start: 1, end: 5 }],
      }).success,
    ).toBe(false);
    expect(
      extractedBlockSchema.safeParse({
        ...block,
        pageRuns: [{ page: 1, start: 0, end: 4 }],
      }).success,
    ).toBe(false);
  });

  it("rejects format / pageIndexKind mismatch, bad order and pages beyond totalPages", () => {
    expect(
      extractedDocumentSchema.safeParse(
        makeExtractedDocument({ pageIndexKind: "docx_logical_page" }),
      ).success,
    ).toBe(false);

    const base = makeExtractedDocument();
    expect(
      extractedDocumentSchema.safeParse({
        ...base,
        blocks: [base.blocks[0]!, { ...base.blocks[1]!, order: 2 }],
      }).success,
    ).toBe(false);
    expect(extractedDocumentSchema.safeParse({ ...base, totalPages: 1 }).success).toBe(false);
  });
});

describe("appErrorSchema（原 HandoutError）", () => {
  it("accepts the unified error envelope and strict detail", () => {
    const error = {
      code: "CORRECTION_REJECTED",
      detail: { reasonCode: "DEMOTE_NO_PREVIOUS_HEADING_SIBLING" },
      message: "无法降低层级",
      guidance: "请先选择前一个同级标题节点",
      retryable: false,
    };
    expect(appErrorSchema.safeParse(error).success).toBe(true);
    expect(
      appErrorSchema.safeParse({
        ...error,
        detail: { errorType: "FILE_TOO_LARGE" },
      }).success,
    ).toBe(true);
    expect(
      appErrorSchema.safeParse({
        ...error,
        detail: { reasonCode: "DEMOTE_NO_PREVIOUS_HEADING_SIBLING", extra: true },
      }).success,
    ).toBe(false);
    // 模块 2 T1 将 CHUNK_* 并入 ERROR_CODES 后合法；未知错误码仍拒绝
    expect(
      appErrorSchema.safeParse({
        ...error,
        code: "CHUNK_INPUT_INVALID",
        detail: { reasonCode: "TREE_CYCLE" },
      }).success,
    ).toBe(true);
    expect(
      appErrorSchema.safeParse({
        ...error,
        code: "UNKNOWN_ERROR_CODE",
      }).success,
    ).toBe(false);
  });
});
