import type { RowData } from "./rls-transaction";

/** DB 行映射辅助：错误信息只含列名，不含字段值（防敏感内容进入日志 / 错误响应）。 */

function unexpectedColumnType(key: string): Error {
  return new Error(`Unexpected database column type for "${key}"`);
}

export function readString(row: RowData, key: string): string {
  const value = row[key];
  if (typeof value !== "string") {
    throw unexpectedColumnType(key);
  }
  return value;
}

export function readNullableString(row: RowData, key: string): string | null {
  const value = row[key];
  return value === null || value === undefined ? null : readString(row, key);
}

export function readNumber(row: RowData, key: string): number {
  const value = row[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw unexpectedColumnType(key);
  }
  return value;
}

export function readNullableNumber(row: RowData, key: string): number | null {
  const value = row[key];
  return value === null || value === undefined ? null : readNumber(row, key);
}

export function readJson(row: RowData, key: string): unknown {
  const value = row[key];
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      throw new Error(`Unexpected JSON column for "${key}"`);
    }
  }
  return value;
}

export function readTimestamp(row: RowData, key: string): string {
  const value = row[key];
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "string") {
    return value;
  }
  throw unexpectedColumnType(key);
}

/** `insert ... returning *` 必须返回一行；否则抛不含数据内容的错误。 */
export function requireInsertedRow(rows: readonly RowData[], table: string): RowData {
  const row = rows[0];
  if (!row) {
    throw new Error(`${table} insert returned no row`);
  }
  return row;
}

/** 查询结果首行映射；无行返回 null。 */
export function mapFirstRow<T>(rows: readonly RowData[], map: (row: RowData) => T): T | null {
  const row = rows[0];
  return row ? map(row) : null;
}
