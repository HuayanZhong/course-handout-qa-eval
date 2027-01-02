/**
 * CSV 导出（FOMA-33 计划 v2 §3.2 / AC-33；客户端本地生成，零网络请求）。
 *
 * - UTF-8 + BOM（便于 Excel 正确识别中文）；
 * - RFC 4180 转义（逗号 / 双引号 / 换行加引号，双引号翻倍）；
 * - 字符串单元格若以 `= + - @` 或制表 / 回车开头，前置单引号防公式注入（数值类型不处理）。
 */
import { downloadBlob, sanitizeFileName, withExtension } from "./download";

export type CsvCellValue = string | number | boolean | null | undefined;

export interface CsvColumn<Row> {
  key: string;
  header: string;
  /** 自定义取值 / 格式化；缺省读取 `row[key]`。 */
  format?: (row: Row) => CsvCellValue;
}

export const CSV_UTF8_BOM = "﻿";

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function escapeCsvCell(value: CsvCellValue): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  let text = typeof value === "boolean" ? (value ? "true" : "false") : value;
  if (typeof value === "string" && FORMULA_PREFIX.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** 生成 CSV 文本（含 BOM，CRLF 行尾，末尾换行）。 */
export function toCsv<Row>(columns: readonly CsvColumn<Row>[], rows: readonly Row[]): string {
  const lines: string[] = [];
  lines.push(columns.map((column) => escapeCsvCell(column.header)).join(","));
  for (const row of rows) {
    const record = row as Record<string, unknown>;
    lines.push(
      columns
        .map((column) => {
          const value = column.format ? column.format(row) : (record[column.key] as CsvCellValue);
          return escapeCsvCell(value);
        })
        .join(","),
    );
  }
  return `${CSV_UTF8_BOM}${lines.join("\r\n")}\r\n`;
}

export interface CsvExportOptions<Row> {
  fileName: string;
  columns: readonly CsvColumn<Row>[];
  rows: readonly Row[];
}

/** 生成 CSV 文本并触发浏览器下载；返回实际保存的展示文件名（带 `.csv` 后缀）。 */
export function exportCsv<Row>(options: CsvExportOptions<Row>): {
  fileName: string;
  content: string;
} {
  const content = toCsv(options.columns, options.rows);
  const fileName = withExtension(sanitizeFileName(options.fileName, "export"), ".csv");
  downloadBlob(new Blob([content], { type: "text/csv;charset=utf-8" }), fileName);
  return { fileName, content };
}
