import { describe, expect, it } from "vitest";

import { DATASET_CSV_HEADER, evalItemSchema, type EvalItemInput } from "@handout/contracts";

import { hasSelfReportedIdentityIssue } from "../../src/dataset/issue-mapping";
import {
  parseDatasetCsvImport,
  parseDatasetImport,
  parseDatasetJsonImport,
} from "../../src/dataset/import";

const HV = "11111111-1111-4111-8111-111111111111";
const GOLD = {
  handoutVersionId: HV,
  contentHash: "a".repeat(64),
  page: 1,
  charStart: 0,
  charEnd: 6,
  quote: "进程是资源",
};
const GOLD_JSON = JSON.stringify([GOLD]);

function makeOrderedItem(itemId: string, itemOrder: number) {
  return {
    itemId,
    itemOrder,
    handoutVersionId: HV,
    question: "未覆盖",
    questionType: "not_covered_by_handout",
    referenceAnswer: "未覆盖",
    goldEvidence: [],
  };
}

function csvCell(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function csvRow(cells: readonly string[]): string {
  return cells
    .map((cell) =>
      cell.includes(",") || cell.includes('"') || cell.includes("\n") ? csvCell(cell) : cell,
    )
    .join(",");
}

describe("dataset CSV / JSON import parsing (AC-05 / AC-06)", () => {
  it("parses a valid CSV with BOM, quoted fields and assigns itemOrder 1..N by physical row order", () => {
    const csv = [
      `﻿${DATASET_CSV_HEADER}`,
      csvRow(["q1", HV, "进程是什么？", "concept_definition", "资源分配基本单位", GOLD_JSON]),
      csvRow(["q2", HV, "讲义未覆盖的问题", "not_covered_by_handout", "讲义未覆盖", "[]"]),
    ].join("\r\n");
    const result = parseDatasetCsvImport(csv);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items.map((item) => `${item.itemId}:${String(item.itemOrder)}`)).toEqual([
      "q1:1",
      "q2:2",
    ]);
    expect(result.items[0]?.goldEvidence).toEqual([GOLD]);
    expect(result.items[1]?.goldEvidence).toEqual([]);
    // 输出满足契约 `evalItemSchema`。
    for (const item of result.items) {
      expect(() => evalItemSchema.parse(item)).not.toThrow();
    }
  });

  it("parses a valid JSON array and honours explicit itemOrder (sorted output) while generating missing ones", () => {
    const json = JSON.stringify([
      {
        itemId: "q1",
        itemOrder: 2,
        handoutVersionId: HV,
        question: "进程是什么？",
        questionType: "concept_definition",
        referenceAnswer: "资源分配基本单位",
        goldEvidence: [GOLD],
      },
      {
        itemId: "q2",
        handoutVersionId: HV,
        question: "未覆盖的问题",
        questionType: "not_covered_by_handout",
        referenceAnswer: "讲义未覆盖",
        goldEvidence: [],
      },
    ]);
    const result = parseDatasetImport(json, "json");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items.map((item) => `${item.itemId}:${String(item.itemOrder)}`)).toEqual([
      "q2:1",
      "q1:2",
    ]);
  });

  it("rejects CSV rows with missing fields, invalid questionType, missing gold evidence and duplicate itemId (atomic)", () => {
    const csv = [
      DATASET_CSV_HEADER,
      csvRow(["q1", HV, "问题", "factual_query", "答案", ""]),
      csvRow(["q2", HV, "问题", "unknown_type", "答案", ""]),
      csvRow(["q2", HV, "问题2", "not_covered_by_handout", "未覆盖", "[]"]),
      csvRow(["q3", HV, "  ", "not_covered_by_handout", "未覆盖", "[]"]),
    ].join("\n");
    const result = parseDatasetCsvImport(csv);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      { row: 2, itemId: "q1", path: "goldEvidence", reasonCode: "MISSING_GOLD_EVIDENCE" },
      { row: 3, itemId: "q2", path: "questionType", reasonCode: "INVALID_FIELD" },
      { row: 5, itemId: "q3", path: "question", reasonCode: "INVALID_FIELD" },
    ]);
  });

  it("rejects duplicate itemId in JSON and reports the later row", () => {
    const base: EvalItemInput = {
      itemId: "q1",
      handoutVersionId: HV,
      question: "未覆盖的问题",
      questionType: "not_covered_by_handout",
      referenceAnswer: "讲义未覆盖",
      goldEvidence: [],
    };
    const result = parseDatasetJsonImport(JSON.stringify([base, { ...base }]));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual([
      { row: 2, itemId: "q1", path: "itemId", reasonCode: "DUPLICATE_ITEM_ID" },
    ]);
  });

  it("rejects unknown fields (chunkId), gold evidence version mismatch and duplicate gold evidence", () => {
    const result = parseDatasetJsonImport(
      JSON.stringify([
        {
          itemId: "q1",
          handoutVersionId: HV,
          question: "问题",
          questionType: "concept_definition",
          referenceAnswer: "答案",
          goldEvidence: [GOLD],
          chunkId: "chk_0000000000000000",
        },
        {
          itemId: "q2",
          handoutVersionId: HV,
          question: "问题",
          questionType: "concept_definition",
          referenceAnswer: "答案",
          goldEvidence: [{ ...GOLD, handoutVersionId: "22222222-2222-4222-8222-222222222222" }],
        },
        {
          itemId: "q3",
          handoutVersionId: HV,
          question: "问题",
          questionType: "concept_definition",
          referenceAnswer: "答案",
          goldEvidence: [GOLD, { ...GOLD }],
        },
      ]),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(
      result.issues.map(
        (issue) =>
          `${String(issue.row)}:${issue.itemId ?? ""}:${issue.path ?? ""}:${issue.reasonCode}`,
      ),
    ).toEqual([
      "1:q1:chunkId:UNKNOWN_FIELD",
      "2:q2:goldEvidence[0].handoutVersionId:GOLD_EVIDENCE_VERSION_MISMATCH",
      "3:q3:goldEvidence[1]:DUPLICATE_GOLD_EVIDENCE",
    ]);
  });

  it("rejects invalid / duplicate / out-of-range itemOrder", () => {
    const duplicate = parseDatasetJsonImport(
      JSON.stringify([makeOrderedItem("q1", 1), makeOrderedItem("q2", 1)]),
    );
    expect(duplicate.ok).toBe(false);
    if (duplicate.ok) return;
    expect(duplicate.issues).toEqual([
      { row: 2, itemId: "q2", path: "itemOrder", reasonCode: "DUPLICATE_ITEM_ORDER" },
    ]);

    const outOfRange = parseDatasetJsonImport(
      JSON.stringify([makeOrderedItem("q1", 5), makeOrderedItem("q2", 2)]),
    );
    expect(outOfRange.ok).toBe(false);
    if (outOfRange.ok) return;
    expect(outOfRange.issues).toEqual([
      { row: 1, itemId: "q1", path: "itemOrder", reasonCode: "ITEM_ORDER_OUT_OF_RANGE" },
    ]);

    const zero = parseDatasetJsonImport(JSON.stringify([makeOrderedItem("q1", 0)]));
    expect(zero.ok).toBe(false);
    if (zero.ok) return;
    expect(zero.issues[0]).toMatchObject({
      row: 1,
      itemId: "q1",
      path: "itemOrder",
      reasonCode: "INVALID_FIELD",
    });
  });

  it("rejects unknown / missing CSV columns, wrong column counts, malformed CSV and invalid goldEvidence JSON", () => {
    const mismatchHeader = parseDatasetCsvImport("itemId,question\nq1,x");
    expect(mismatchHeader).toEqual({
      ok: false,
      issues: [{ row: 1, path: "csv.header", reasonCode: "CSV_HEADER_MISMATCH" }],
    });
    const extraColumn = parseDatasetCsvImport(`${DATASET_CSV_HEADER},chunkId\n`);
    expect(extraColumn).toEqual({
      ok: false,
      issues: [{ row: 1, path: "csv.header", reasonCode: "CSV_HEADER_MISMATCH" }],
    });
    const badCount = parseDatasetCsvImport(`${DATASET_CSV_HEADER}\nq1,${HV}\n`);
    expect(badCount).toEqual({
      ok: false,
      issues: [{ row: 2, path: "csv.columns", reasonCode: "CSV_COLUMN_COUNT_MISMATCH" }],
    });
    const badJsonCell = parseDatasetCsvImport(
      `${DATASET_CSV_HEADER}\n${csvRow(["q1", HV, "问题", "factual_query", "答案", "[bad"])}`,
    );
    expect(badJsonCell).toEqual({
      ok: false,
      issues: [{ row: 2, itemId: "q1", path: "goldEvidence", reasonCode: "INVALID_JSON" }],
    });
    const unterminated = parseDatasetCsvImport(`${DATASET_CSV_HEADER}\nq1,"unterminated`);
    expect(unterminated.ok).toBe(false);
    if (unterminated.ok) return;
    expect(unterminated.issues[0]?.reasonCode).toBe("CSV_UNTERMINATED_QUOTE");
  });

  it("rejects invalid JSON, non-array JSON and self-reported identity fields", () => {
    expect(parseDatasetJsonImport("{bad")).toEqual({
      ok: false,
      issues: [{ path: "json", reasonCode: "INVALID_JSON" }],
    });
    expect(parseDatasetJsonImport("{}")).toEqual({
      ok: false,
      issues: [{ path: "json", reasonCode: "JSON_NOT_ARRAY" }],
    });
    expect(parseDatasetJsonImport("[1]")).toEqual({
      ok: false,
      issues: [{ row: 1, path: "json.element", reasonCode: "INVALID_FIELD" }],
    });
    const self = parseDatasetJsonImport(
      JSON.stringify([
        {
          itemId: "q1",
          handoutVersionId: HV,
          question: "未覆盖",
          questionType: "not_covered_by_handout",
          referenceAnswer: "未覆盖",
          goldEvidence: [],
          annotatorId: "u1",
        },
      ]),
    );
    expect(self.ok).toBe(false);
    if (self.ok) return;
    expect(self.issues).toEqual([
      { row: 1, itemId: "q1", path: "annotatorId", reasonCode: "SELF_REPORTED_IDENTITY" },
    ]);
    expect(hasSelfReportedIdentityIssue(self.issues)).toBe(true);
  });

  it("rejects null / non-array JSON cells (never silently skips a row) and empty imports", () => {
    const nullCell = parseDatasetCsvImport(
      `${DATASET_CSV_HEADER}\n${csvRow(["q1", HV, "问题", "not_covered_by_handout", "未覆盖", "null"])}`,
    );
    expect(nullCell.ok).toBe(false);
    if (nullCell.ok) return;
    expect(nullCell.issues).toEqual([
      { row: 2, itemId: "q1", path: "goldEvidence", reasonCode: "INVALID_FIELD" },
    ]);
    expect(parseDatasetJsonImport("[]")).toEqual({
      ok: false,
      issues: [{ path: "file", reasonCode: "EMPTY_IMPORT" }],
    });
    expect(parseDatasetCsvImport(DATASET_CSV_HEADER)).toEqual({
      ok: false,
      issues: [{ path: "file", reasonCode: "EMPTY_IMPORT" }],
    });
  });

  it("accepts a JSON template with a leading BOM and enforces size and item count limits", () => {
    const bomJson = `\uFEFF${JSON.stringify([
      {
        itemId: "q1",
        handoutVersionId: HV,
        question: "未覆盖",
        questionType: "not_covered_by_handout",
        referenceAnswer: "未覆盖",
        goldEvidence: [],
      },
    ])}`;
    const bomResult = parseDatasetJsonImport(bomJson);
    expect(bomResult.ok).toBe(true);
    const tooBig = parseDatasetJsonImport(
      JSON.stringify([
        {
          itemId: "q1",
          handoutVersionId: HV,
          question: "未覆盖",
          questionType: "not_covered_by_handout",
          referenceAnswer: "未覆盖",
          goldEvidence: [],
        },
      ]),
      { maxBytes: 1 },
    );
    expect(tooBig).toEqual({
      ok: false,
      issues: [{ path: "file", reasonCode: "IMPORT_FILE_TOO_LARGE" }],
    });
    const tooMany = parseDatasetJsonImport(
      JSON.stringify([
        {
          itemId: "q1",
          handoutVersionId: HV,
          question: "未覆盖",
          questionType: "not_covered_by_handout",
          referenceAnswer: "未覆盖",
          goldEvidence: [],
        },
        {
          itemId: "q2",
          handoutVersionId: HV,
          question: "未覆盖",
          questionType: "not_covered_by_handout",
          referenceAnswer: "未覆盖",
          goldEvidence: [],
        },
      ]),
      { maxItems: 1 },
    );
    expect(tooMany).toEqual({
      ok: false,
      issues: [{ path: "file", reasonCode: "IMPORT_TOO_MANY_ITEMS" }],
    });
  });
});
