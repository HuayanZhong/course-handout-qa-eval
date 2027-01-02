import { describe, expect, it } from "vitest";

import { CSV_UTF8_BOM, escapeCsvCell, toCsv } from "../../src/lib/csv-export";
import { sanitizeFileName, triggerBrowserDownload, withExtension } from "../../src/lib/download";
import { parseIntegerParam, readQueryParams } from "../../src/lib/query-params";

describe("CSV 导出工具", () => {
  it("escapeCsvCell：空值 / 数值 / 逗号 / 引号 / 换行 / 公式注入", () => {
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(undefined)).toBe("");
    expect(escapeCsvCell(0)).toBe("0");
    expect(escapeCsvCell(0.5)).toBe("0.5");
    expect(escapeCsvCell(Number.NaN)).toBe("");
    expect(escapeCsvCell(true)).toBe("true");
    expect(escapeCsvCell("plain")).toBe("plain");
    expect(escapeCsvCell("a,b")).toBe('"a,b"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
    // 防公式注入：字符串以 = + - @ / 制表 / 回车开头时前置单引号
    expect(escapeCsvCell("=1+1")).toBe("'=1+1");
    expect(escapeCsvCell("+cmd")).toBe("'+cmd");
    expect(escapeCsvCell("-2+3")).toBe("'-2+3");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvCell("=1,2")).toBe('"\'=1,2"');
  });

  it("toCsv：UTF-8 BOM + CRLF + 表头 + 自定义 format", () => {
    const csv = toCsv(
      [
        { key: "metric", header: "指标" },
        { key: "mean", header: "均值", format: (row) => row.mean },
      ],
      [
        { metric: "引用精确率", mean: 0.8 },
        { metric: "支持率", mean: null },
      ],
    );
    expect(csv.startsWith(CSV_UTF8_BOM)).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe("指标,均值");
    expect(lines[1]).toBe("引用精确率,0.8");
    expect(lines[2]).toBe("支持率,");
    expect(lines[3]).toBe("");
  });
});

describe("下载与文件名工具", () => {
  it("sanitizeFileName：取 basename、清理非法字符与末尾点 / 空格、空值回退", () => {
    expect(sanitizeFileName("report: 2027?.csv", "fallback")).toBe("report_ 2027_.csv");
    expect(sanitizeFileName("C:\\Users\\a\\报告.pdf", "fallback")).toBe("报告.pdf");
    expect(sanitizeFileName("../../etc/passwd", "fallback")).toBe("passwd");
    expect(sanitizeFileName("name. . ", "fallback")).toBe("name");
    expect(sanitizeFileName("", "fallback")).toBe("fallback");
    expect(sanitizeFileName("..", "fallback")).toBe("fallback");
    expect(sanitizeFileName(undefined, "fallback")).toBe("fallback");
  });

  it("withExtension 去重扩展名（大小写不敏感）", () => {
    expect(withExtension("report", ".csv")).toBe("report.csv");
    expect(withExtension("report.csv", ".csv")).toBe("report.csv");
    expect(withExtension("report.CSV", ".csv")).toBe("report.CSV");
    expect(withExtension("chart", "png")).toBe("chart.png");
  });

  it("无 DOM 环境下 triggerBrowserDownload 安全返回 false", () => {
    expect(triggerBrowserDownload("data:", "a.csv")).toBe(false);
  });
});

describe("query-params 解析", () => {
  it("parseIntegerParam 仅接受严格整数字面量", () => {
    expect(parseIntegerParam(null)).toBeUndefined();
    expect(parseIntegerParam(undefined)).toBeUndefined();
    expect(parseIntegerParam("")).toBeUndefined();
    expect(parseIntegerParam("0")).toBe(0);
    expect(parseIntegerParam("100")).toBe(100);
    expect(parseIntegerParam("-1")).toBe(-1);
    expect(parseIntegerParam("1.5")).toBe("1.5");
    expect(parseIntegerParam("abc")).toBe("abc");
    expect(parseIntegerParam("10abc")).toBe("10abc");
  });

  it("readQueryParams 只读取白名单键的非空值", () => {
    const params = new URLSearchParams("a=1&b=&c=3&untracked=9");
    expect(readQueryParams(params, ["a", "b", "c", "missing"])).toEqual({ a: "1", c: "3" });
  });
});
