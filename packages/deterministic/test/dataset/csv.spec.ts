import { describe, expect, it } from "vitest";

import { CSV_BOM, parseCsv, stripCsvBom } from "../../src/dataset/csv";

describe("parseCsv (RFC 4180 subset + BOM + physical line numbers)", () => {
  it("parses LF and CRLF tables with physical line numbers starting at 1", () => {
    const lf = parseCsv("a,b\n1,2\n3,4");
    expect(lf).toEqual({
      ok: true,
      records: [
        { line: 1, cells: ["a", "b"] },
        { line: 2, cells: ["1", "2"] },
        { line: 3, cells: ["3", "4"] },
      ],
    });
    const crlf = parseCsv("a,b\r\n1,2\r\n\r\n3,4\r\n");
    expect(crlf).toEqual({
      ok: true,
      records: [
        { line: 1, cells: ["a", "b"] },
        { line: 2, cells: ["1", "2"] },
        { line: 4, cells: ["3", "4"] },
      ],
    });
  });

  it("strips a single leading BOM and keeps header on line 1", () => {
    expect(stripCsvBom(`${CSV_BOM}a,b`)).toBe("a,b");
    expect(stripCsvBom(`${CSV_BOM}${CSV_BOM}a`)).toBe(`${CSV_BOM}a`);
    const parsed = parseCsv(`${CSV_BOM}itemId,question\nq1,问题`);
    expect(parsed).toEqual({
      ok: true,
      records: [
        { line: 1, cells: ["itemId", "question"] },
        { line: 2, cells: ["q1", "问题"] },
      ],
    });
  });

  it("supports quoted fields with commas, doubled quotes and embedded newlines (start line = record line)", () => {
    const content =
      'itemId,question,goldEvidence\nq1,"含逗号, 引号""与换行\n第二行","[{""quote"":""a""}]"\nq2,普通,"[]"';
    const parsed = parseCsv(content);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.records.map((record) => record.line)).toEqual([1, 2, 4]);
    expect(parsed.records[1]?.cells).toEqual([
      "q1",
      '含逗号, 引号"与换行\n第二行',
      '[{"quote":"a"}]',
    ]);
    expect(parsed.records[2]?.cells).toEqual(["q2", "普通", "[]"]);
  });

  it("normalizes CRLF inside quoted fields to LF and advances physical lines", () => {
    const parsed = parseCsv('q,"第一行\r\n第二行"\r\nnext,x');
    expect(parsed).toEqual({
      ok: true,
      records: [
        { line: 1, cells: ["q", "第一行\n第二行"] },
        { line: 3, cells: ["next", "x"] },
      ],
    });
  });

  it("ignores only completely empty lines (whitespace-only lines are records)", () => {
    const parsed = parseCsv("h1,h2\n\n  \nx,y\n");
    expect(parsed).toEqual({
      ok: true,
      records: [
        { line: 1, cells: ["h1", "h2"] },
        { line: 3, cells: ["  "] },
        { line: 4, cells: ["x", "y"] },
      ],
    });
  });

  it("keeps trailing empty cells for records ending with a comma", () => {
    const parsed = parseCsv("a,b,c\n1,,");
    expect(parsed).toEqual({
      ok: true,
      records: [
        { line: 1, cells: ["a", "b", "c"] },
        { line: 2, cells: ["1", "", ""] },
      ],
    });
  });

  it("rejects unterminated quotes with the record start line", () => {
    const parsed = parseCsv('a,b\n1,"unterminated\nstill inside');
    expect(parsed).toEqual({
      ok: false,
      issues: [{ line: 2, path: "csv", reasonCode: "CSV_UNTERMINATED_QUOTE" }],
    });
  });

  it("rejects malformed quotes (quote in unquoted field / trailing text after closing quote)", () => {
    const unquoted = parseCsv('a,b\nab"c,d');
    expect(unquoted).toEqual({
      ok: false,
      issues: [{ line: 2, path: "csv", reasonCode: "CSV_MALFORMED_QUOTE" }],
    });
    const trailing = parseCsv('a,b\n"x"y,z');
    expect(trailing.ok).toBe(false);
    if (trailing.ok) return;
    expect(trailing.issues[0]?.reasonCode).toBe("CSV_MALFORMED_QUOTE");
    expect(trailing.issues[0]?.line).toBe(2);
  });

  it("handles a single-column file and a file with only a header", () => {
    expect(parseCsv("itemId\nq1\nq2")).toEqual({
      ok: true,
      records: [
        { line: 1, cells: ["itemId"] },
        { line: 2, cells: ["q1"] },
        { line: 3, cells: ["q2"] },
      ],
    });
    expect(parseCsv("itemId")).toEqual({ ok: true, records: [{ line: 1, cells: ["itemId"] }] });
    expect(parseCsv("")).toEqual({ ok: true, records: [] });
  });
});
