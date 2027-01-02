import { describe, expect, it } from "vitest";

import {
  CSV_BOM,
  CSV_LINE_ENDING,
  escapeCsvCell,
  guardCsvFormula,
  serializeCsvRow,
  serializeCsvTable,
} from "../../src/index";

describe("CSV formula injection guard (M3 / M4)", () => {
  it("prefixes a single quote for = + - @ Tab CR leading cells", () => {
    for (const value of ["=SUM(A1)", "+1+1", "-1+2", "@SUM(A1)", "\tcmd", "\rcell"]) {
      expect(guardCsvFormula(value)).toBe(`'${value}`);
    }
  });

  it("leaves ordinary text, numbers and already-quoted text unchanged", () => {
    for (const value of ["引用精确率", "0.75", "hello", "", "'=1+1", "a=b"]) {
      expect(guardCsvFormula(value)).toBe(value);
    }
  });

  it("guards negative numeric cells too (F-15 covers leading minus)", () => {
    expect(escapeCsvCell(-0.5)).toBe("'-0.5");
    expect(escapeCsvCell(0.75)).toBe("0.75");
  });
});

describe("CSV cell escaping (RFC 4180)", () => {
  it("leaves plain cells unquoted", () => {
    expect(escapeCsvCell("引用精确率")).toBe("引用精确率");
    expect(escapeCsvCell("O(n log n)")).toBe("O(n log n)");
    expect(escapeCsvCell("a b")).toBe("a b");
  });

  it("quotes cells containing comma, quote, CR or LF and doubles inner quotes", () => {
    expect(escapeCsvCell("a,b")).toBe('"a,b"');
    expect(escapeCsvCell('he said "hi"')).toBe('"he said ""hi"""');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(escapeCsvCell("line1\r\nline2")).toBe('"line1\r\nline2"');
    expect(escapeCsvCell("a,b\nc")).toBe('"a,b\nc"');
  });

  it("applies injection guard before quoting", () => {
    expect(escapeCsvCell('="a,b"')).toBe(`"'=""a,b"""`);
    expect(escapeCsvCell("=1+1")).toBe("'=1+1");
    expect(escapeCsvCell("\tcmd,arg")).toBe(`"'\tcmd,arg"`);
    expect(escapeCsvCell('=HYPERLINK("x","y")')).toBe(`"'=HYPERLINK(""x"",""y"")"`);
  });

  it("serializes null / undefined as empty cells and preserves booleans", () => {
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(undefined)).toBe("");
    expect(escapeCsvCell(true)).toBe("true");
    expect(escapeCsvCell(false)).toBe("false");
    expect(escapeCsvCell(0)).toBe("0");
  });

  it("serializes rows with comma separators and no line ending", () => {
    expect(serializeCsvRow(["引用精确率", 0.75, null, "a,b"])).toBe('引用精确率,0.75,,"a,b"');
    expect(serializeCsvRow([])).toBe("");
  });
});

describe("CSV table bytes (UTF-8 BOM + CRLF, deterministic)", () => {
  it("exports BOM constant as U+FEFF", () => {
    expect(CSV_BOM).toBe("\uFEFF");
    expect(CSV_BOM.length).toBe(1);
    expect(CSV_LINE_ENDING).toBe("\r\n");
  });

  it("serializes BOM + header + rows with CRLF and trailing CRLF", () => {
    const csv = serializeCsvTable([
      ["指标", "均值", "说明"],
      ["引用精确率", 0.75, "已脱敏"],
      ["MRR", null, "含,逗号"],
    ]);
    expect(csv).toBe(`${CSV_BOM}指标,均值,说明\r\n引用精确率,0.75,已脱敏\r\nMRR,,"含,逗号"\r\n`);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("returns only BOM for an empty table", () => {
    expect(serializeCsvTable([])).toBe(CSV_BOM);
  });

  it("emits the exact deduplicated / redacted CSV byte layout", () => {
    const rows = [
      ["batchId", "errorType", "count", "ratio"],
      ["batch-1", "cited_chunk_does_not_support", 3, 0.2],
      ["batch-1", "answer_omits_evidence", 1, 0.0667],
    ];
    expect(serializeCsvTable(rows)).toBe(
      "\uFEFFbatchId,errorType,count,ratio\r\nbatch-1,cited_chunk_does_not_support,3,0.2\r\nbatch-1,answer_omits_evidence,1,0.0667\r\n",
    );
  });
});
