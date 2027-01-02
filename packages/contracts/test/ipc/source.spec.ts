import { describe, expect, it } from "vitest";

import {
  SOURCE_IPC_CHANNELS,
  SOURCE_LOCATE_STATUSES,
  ipcResultSchema,
  sourceLocateInputSchema,
  sourceLocateResultSchema,
} from "../../src/ipc/index";

const locateResultSchema = ipcResultSchema(sourceLocateResultSchema);

describe("source:locate input", () => {
  it("uses namespaced channel and accepts code point coordinates with astral characters", () => {
    expect(SOURCE_IPC_CHANNELS.locate).toBe("source:locate");
    const parsed = sourceLocateInputSchema.parse({
      handoutVersionId: "hv-1",
      page: 2,
      charStart: 10,
      charEnd: 16,
      quotedText: "𠀀😀 混排",
    });
    expect(parsed).toEqual({
      handoutVersionId: "hv-1",
      page: 2,
      charStart: 10,
      charEnd: 16,
      quotedText: "𠀀😀 混排",
    });
  });

  it("accepts page-only or quotedText-only inputs", () => {
    expect(sourceLocateInputSchema.safeParse({ handoutVersionId: "hv-1", page: 1 }).success).toBe(
      true,
    );
    expect(
      sourceLocateInputSchema.safeParse({ handoutVersionId: "hv-1", page: 1, quotedText: "片段" })
        .success,
    ).toBe(true);
  });

  it("rejects incomplete / reversed range and undeclared fields (url / html)", () => {
    expect(
      sourceLocateInputSchema.safeParse({
        handoutVersionId: "hv-1",
        page: 1,
        charStart: 2,
      }).success,
    ).toBe(false);
    expect(
      sourceLocateInputSchema.safeParse({
        handoutVersionId: "hv-1",
        page: 1,
        charStart: 5,
        charEnd: 5,
      }).success,
    ).toBe(false);
    expect(
      sourceLocateInputSchema.safeParse({
        handoutVersionId: "hv-1",
        page: 1,
        url: "file:///etc/passwd",
      }).success,
    ).toBe(false);
    expect(sourceLocateInputSchema.safeParse({ handoutVersionId: "hv-1", page: 0 }).success).toBe(
      false,
    );
  });
});

describe("source:locate result (four states)", () => {
  const base = {
    schemaVersion: 1,
    handoutVersionId: "hv-1",
    pageIndexKind: "pdf_physical",
    page: 3,
  };

  it("lists exactly four statuses", () => {
    expect(SOURCE_LOCATE_STATUSES).toEqual([
      "located",
      "located_degraded",
      "source_missing",
      "locate_failed",
    ]);
  });

  it("expresses source_missing / locate_failed as ok:true degraded results (not errors)", () => {
    for (const status of ["source_missing", "locate_failed"] as const) {
      const envelope = { ok: true as const, data: { ...base, status } };
      expect(locateResultSchema.parse(envelope)).toEqual(envelope);
    }
  });

  it("requires notice for located_degraded (DOCX logical page degradation)", () => {
    expect(
      sourceLocateResultSchema.safeParse({ ...base, status: "located_degraded" }).success,
    ).toBe(false);
    expect(
      sourceLocateResultSchema.parse({
        ...base,
        status: "located_degraded",
        pageIndexKind: "docx_logical_page",
        notice: "DOCX 为逻辑页（非 Word 物理页码），按逻辑页展示",
      }).notice,
    ).toContain("逻辑页");
    expect(sourceLocateResultSchema.safeParse({ ...base, status: "located" }).success).toBe(true);
  });

  it("rejects located for docx_logical_page (must be located_degraded + notice)", () => {
    expect(
      sourceLocateResultSchema.safeParse({
        ...base,
        status: "located",
        pageIndexKind: "docx_logical_page",
      }).success,
    ).toBe(false);
    expect(
      sourceLocateResultSchema.safeParse({
        ...base,
        status: "located_degraded",
        pageIndexKind: "docx_logical_page",
        notice: "DOCX 为逻辑页（非 Word 物理页码）",
      }).success,
    ).toBe(true);
  });

  it("carries pageIndexKind so DOCX is never reported as physical Word page", () => {
    expect(
      sourceLocateResultSchema.safeParse({
        ...base,
        status: "located",
        pageIndexKind: "docx_physical_page",
      }).success,
    ).toBe(false);
  });
});
