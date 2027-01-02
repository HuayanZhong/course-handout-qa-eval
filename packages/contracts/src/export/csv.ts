/**
 * CSV 序列化公共纯函数（M3：服务端导出 `@handout/deterministic/src/report/csv.ts` 与 `apps/web` 本地导出
 * 共用同一单元格转义 / UTF-8 BOM / 公式注入防护口径，避免两套实现漂移）。
 *
 * 约束：
 * - 环境无关：不依赖 Node 内置模块 / `Buffer` / locale，可被渲染进程、BFF、deterministic 与 api 引用；
 * - 纯函数、确定性：同输入逐字节同输出；行分隔统一 `CSV_LINE_ENDING`（CRLF，RFC 4180），不依赖平台换行；
 * - 表头 / 行内容 / 列集合由各消费方组装，本模块只负责单元格口径与整表字节布局。
 */

/** UTF-8 BOM（便于表格软件正确识别中文）。 */
export const CSV_BOM = "\uFEFF";

/** RFC 4180 行分隔符（确定性 CRLF）。 */
export const CSV_LINE_ENDING = "\r\n";

/** 可写入 CSV 单元格的值：`null` / `undefined` 序列化为空单元格。 */
export type CsvCellValue = string | number | boolean | null | undefined;

/**
 * CSV 公式注入触发字符码点（OWASP / F-15 / AC-19 口径）：
 * `=`、`+`、`-`、`@`、制表符（Tab）或回车（CR）。
 */
const FORMULA_TRIGGER_CODES: ReadonlySet<number> = new Set([0x3d, 0x2b, 0x2d, 0x40, 0x09, 0x0d]);

const CSV_NEEDS_QUOTE = /[",\r\n]/;

/**
 * 公式注入防护：以触发字符开头的文本前置单引号 `'`（文本化，避免表格软件当公式执行）；其余原样返回。
 * 注意：负数文本（如 `-0.1`）同样会以 `-` 开头而被前置 `'`（F-15 明确要求覆盖 `-` 前导）。
 */
export function guardCsvFormula(text: string): string {
  return FORMULA_TRIGGER_CODES.has(text.charCodeAt(0)) ? `'${text}` : text;
}

const csvCellText = (value: CsvCellValue): string => {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value);
};

/**
 * 单元格序列化：先做公式注入防护，再按 RFC 4180 对含 `"` / `,` / CR / LF 的单元格加双引号，
 * 内部 `"` 双写为 `""`。
 */
export function escapeCsvCell(value: CsvCellValue): string {
  const guarded = guardCsvFormula(csvCellText(value));
  if (CSV_NEEDS_QUOTE.test(guarded)) {
    return `"${guarded.replaceAll('"', '""')}"`;
  }
  return guarded;
}

/** 单行序列化（逗号分隔，不含行结束符）。 */
export function serializeCsvRow(cells: readonly CsvCellValue[]): string {
  return cells.map(escapeCsvCell).join(",");
}

/**
 * 整表序列化：UTF-8 BOM + 每行 `serializeCsvRow` 以 CRLF 连接 + 末尾 CRLF。
 * 空表（无任何行）仅返回 BOM。
 */
export function serializeCsvTable(rows: readonly (readonly CsvCellValue[])[]): string {
  if (rows.length === 0) {
    return CSV_BOM;
  }
  return `${CSV_BOM}${rows.map(serializeCsvRow).join(CSV_LINE_ENDING)}${CSV_LINE_ENDING}`;
}
