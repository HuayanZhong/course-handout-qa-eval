import { describe, expect, it } from "vitest";

import {
  EXPORT_IPC_CHANNELS,
  exportPrintToPdfInputSchema,
  exportPrintToPdfResultSchema,
} from "../../src/ipc/index";

describe("export:printToPdf input (safety constraints)", () => {
  it("uses namespaced channel and accepts only batchId / filters / suggestedFileName", () => {
    expect(EXPORT_IPC_CHANNELS.printToPdf).toBe("export:printToPdf");
    const input = {
      batchId: "batch-1",
      filters: { dimension: "chapter", dimensionKey: "ch1", errorType: "wrong_page_citation" },
      suggestedFileName: "报告-第1章.pdf",
    };
    expect(exportPrintToPdfInputSchema.parse(input)).toEqual(input);
    expect(exportPrintToPdfInputSchema.parse({ batchId: "batch-1" })).toEqual({
      batchId: "batch-1",
    });
  });

  it("rejects renderer-supplied url / html / path fields", () => {
    for (const forbidden of [
      { url: "http://localhost:3000/reports/batch-1" },
      { html: "<html></html>" },
      { targetUrl: "https://evil.test" },
      { reportUrl: "javascript:alert(1)" },
    ]) {
      expect(
        exportPrintToPdfInputSchema.safeParse({ batchId: "batch-1", ...forbidden }).success,
      ).toBe(false);
    }
    expect(exportPrintToPdfInputSchema.safeParse({}).success).toBe(false);
    expect(exportPrintToPdfInputSchema.safeParse({ batchId: "" }).success).toBe(false);
  });

  it("reuses reportFiltersSchema: paired dimension/dimensionKey, five dimensions incl. eval_batch, strict", () => {
    expect(
      exportPrintToPdfInputSchema.safeParse({
        batchId: "batch-1",
        filters: { dimension: "chapter" },
      }).success,
    ).toBe(false);
    expect(
      exportPrintToPdfInputSchema.safeParse({
        batchId: "batch-1",
        filters: { dimensionKey: "ch1" },
      }).success,
    ).toBe(false);
    expect(
      exportPrintToPdfInputSchema.safeParse({
        batchId: "batch-1",
        filters: { dimension: "eval_batch", dimensionKey: "batch-1", failureOnly: true },
      }).success,
    ).toBe(true);
    expect(
      exportPrintToPdfInputSchema.safeParse({
        batchId: "batch-1",
        filters: { dimension: "batch", dimensionKey: "batch-1" },
      }).success,
    ).toBe(false);
    expect(
      exportPrintToPdfInputSchema.safeParse({
        batchId: "batch-1",
        filters: { errorType: "unknown_error_type" },
      }).success,
    ).toBe(false);
    expect(
      exportPrintToPdfInputSchema.safeParse({
        batchId: "batch-1",
        filters: { dimension: "chapter", dimensionKey: "ch1", extra: "x" },
      }).success,
    ).toBe(false);
  });
});

describe("export:printToPdf result", () => {
  it("accepts saved with display-only fileName and cancelled", () => {
    expect(
      exportPrintToPdfResultSchema.parse({ status: "saved", fileName: "报告-batch-1.pdf" }),
    ).toEqual({ status: "saved", fileName: "报告-batch-1.pdf" });
    expect(exportPrintToPdfResultSchema.parse({ status: "cancelled" })).toEqual({
      status: "cancelled",
    });
    expect(exportPrintToPdfResultSchema.safeParse({ status: "saved" }).success).toBe(false);
  });

  it("rejects fileName containing full path separators", () => {
    for (const fileName of [
      "C:\\Users\\teacher\\report.pdf",
      "/Users/teacher/report.pdf",
      "../report.pdf",
      "a/b.pdf",
      "C:report.pdf",
      "..",
      "...",
      "report.pdf ",
    ]) {
      expect(exportPrintToPdfResultSchema.safeParse({ status: "saved", fileName }).success).toBe(
        false,
      );
    }
    expect(exportPrintToPdfResultSchema.safeParse({ status: "saved", fileName: "." }).success).toBe(
      false,
    );
  });
});
