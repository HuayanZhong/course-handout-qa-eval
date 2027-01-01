import type { RowData } from "./rls-transaction";

/** DB 行映射辅助：错误信息只含列名，不含字段值（防敏感内容进入日志 / 错误响应）。 */

export function readString(row: RowData, key: string): string {
  const value = row[key];
  if (typeof value !== "string") {
    throw new Error(`Unexpected database column type for "${key}"`);
  }
  return value;
}

export function readNullableString(row: RowData, key: string): string | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    throw new Error(`Unexpected database column type for "${key}"`);
  }
  return value;
}

export function readNumber(row: RowData, key: string): number {
  const value = row[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Unexpected database column type for "${key}"`);
  }
  return value;
}

export function readNullableNumber(row: RowData, key: string): number | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Unexpected database column type for "${key}"`);
  }
  return value;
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
  throw new Error(`Unexpected database column type for "${key}"`);
}
