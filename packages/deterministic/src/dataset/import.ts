/**
 * 评测集题项 CSV / JSON 导入解析与行校验（FOMA-36 v3.1 / F-04 / AC-05、AC-06；纯确定性、零 I/O）。
 *
 * - CSV：UTF-8（可带 BOM，解析器剥离）、RFC 4180 引号转义、首行表头必须与模板 `DATASET_CSV_COLUMNS`
 *   完全一致（顺序固定，未知 / 缺失列拒绝）、完全空行忽略、`row` 为 1 起始物理起始行号（表头 = 1）；
 *   `goldEvidence` 单元格为 JSON 数组字符串（空单元格视为缺失 → 非 `not_covered_by_handout` 由契约
 *   schema 报 `MISSING_GOLD_EVIDENCE`）；
 * - JSON：题项对象数组（`evalItemInputSchema`，`itemOrder` 可省略）；`row` 为 1 起始数组元素序号；
 * - 逐行使用契约 `evalItemInputSchema`（`.strict()` 拒绝未知字段含 `chunkId` / 自报身份等）校验；
 * - `itemId` 版本内唯一（同文件重复 → `DUPLICATE_ITEM_ID`）；
 * - `itemOrder`：全部省略时按文件 / 数组顺序生成 `1..N`；显式提供须为正整数、≤ N 且不重复；
 *   部分提供时，未提供的行按文件顺序补齐剩余序号（最终仍为 `1..N` 排列；比「跳过已占值」更严格，
 *   契约与单测均接受）；
 * - 任一非法行 / 问题 → 整次拒绝（返回 `issues[]`，不含值 / 正文），不返回任何题项；
 * - 单文件规模默认上限 2000 题 / 5 MB（可经 `limits` 覆盖），超限拒绝。
 */

import {
  DATASET_CSV_COLUMNS,
  evalItemInputSchema,
  type DatasetImportFormat,
  type EvalItem,
  type EvalItemInput,
} from "@handout/contracts";

import { orderItemsForHash } from "./hash.ts";
import {
  itemIdContext,
  mapValidationIssues,
  parseJsonArrayCell,
  parseJsonArrayContent,
  prepareCsvImport,
  sortErrorIssues,
  type DatasetImportIssue,
  type DatasetImportLimits,
} from "./issue-mapping.ts";

export type DatasetItemsImportResult =
  | { ok: true; items: EvalItem[] }
  | { ok: false; issues: DatasetImportIssue[] };

interface ParsedRow {
  row: number;
  item: EvalItemInput;
}

/** 解析评测集 CSV 导入内容。 */
export function parseDatasetCsvImport(
  content: string,
  limits: DatasetImportLimits = {},
): DatasetItemsImportResult {
  const table = prepareCsvImport(content, limits, DATASET_CSV_COLUMNS);
  if (!table.ok) return table;
  const records = table.rows;

  const columnIndex = new Map<string, number>(
    DATASET_CSV_COLUMNS.map((column, index) => [column, index]),
  );
  const cell = (cells: readonly string[], column: string): string =>
    cells[columnIndex.get(column) ?? -1] ?? "";

  const issues: DatasetImportIssue[] = [];
  const rows: ParsedRow[] = [];
  for (const record of records) {
    const row = record.line;
    if (record.cells.length !== DATASET_CSV_COLUMNS.length) {
      issues.push({ row, path: "csv.columns", reasonCode: "CSV_COLUMN_COUNT_MISMATCH" });
      continue;
    }
    const itemId = cell(record.cells, "itemId");
    const itemIdForIssue = itemIdContext(itemId);
    const goldEvidenceCell = parseJsonArrayCell(
      cell(record.cells, "goldEvidence"),
      row,
      "goldEvidence",
      issues,
      itemIdForIssue,
    );
    if (!goldEvidenceCell.ok) {
      continue;
    }
    const goldEvidence = goldEvidenceCell.value;
    const candidate = {
      itemId,
      handoutVersionId: cell(record.cells, "handoutVersionId"),
      question: cell(record.cells, "question"),
      questionType: cell(record.cells, "questionType"),
      referenceAnswer: cell(record.cells, "referenceAnswer"),
      goldEvidence,
    };
    const result = evalItemInputSchema.safeParse(candidate);
    if (!result.success) {
      issues.push(...mapValidationIssues(result.error.issues, { row, itemId: itemIdForIssue }));
      continue;
    }
    rows.push({ row, item: result.data });
  }
  return finalizeRows(rows, issues);
}

/** 解析评测集 JSON 导入内容（题项对象数组）。 */
export function parseDatasetJsonImport(
  content: string,
  limits: DatasetImportLimits = {},
): DatasetItemsImportResult {
  const parsed = parseJsonArrayContent(content, limits);
  if (!parsed.ok) return parsed;

  const issues: DatasetImportIssue[] = [];
  const rows: ParsedRow[] = [];
  parsed.elements.forEach((element, index) => {
    const row = index + 1;
    if (element === null || typeof element !== "object" || Array.isArray(element)) {
      issues.push({ row, path: "json.element", reasonCode: "INVALID_FIELD" });
      return;
    }
    const itemId = itemIdContext((element as { itemId?: unknown }).itemId);
    const result = evalItemInputSchema.safeParse(element);
    if (!result.success) {
      issues.push(...mapValidationIssues(result.error.issues, { row, itemId }));
      return;
    }
    rows.push({ row, item: result.data });
  });
  return finalizeRows(rows, issues);
}

/** 按格式分派解析评测集导入内容。 */
export function parseDatasetImport(
  content: string,
  format: DatasetImportFormat,
  limits: DatasetImportLimits = {},
): DatasetItemsImportResult {
  return format === "csv"
    ? parseDatasetCsvImport(content, limits)
    : parseDatasetJsonImport(content, limits);
}

function finalizeRows(
  rows: readonly ParsedRow[],
  initialIssues: DatasetImportIssue[],
): DatasetItemsImportResult {
  const issues = [...initialIssues];
  if (issues.length > 0) {
    return { ok: false, issues: sortErrorIssues(issues) };
  }

  // 1) 文件内 itemId 唯一。
  const seenItemIds = new Set<string>();
  for (const entry of rows) {
    if (seenItemIds.has(entry.item.itemId)) {
      issues.push({
        row: entry.row,
        itemId: entry.item.itemId,
        path: "itemId",
        reasonCode: "DUPLICATE_ITEM_ID",
      });
    } else {
      seenItemIds.add(entry.item.itemId);
    }
  }

  // 2) itemOrder 生成 / 校验（最终必须恰为 1..N）。
  const total = rows.length;
  const explicit = rows.filter((entry) => entry.item.itemOrder !== undefined);
  const finalOrders = new Map<number, number>();
  if (explicit.length === 0) {
    rows.forEach((entry, index) => finalOrders.set(entry.row, index + 1));
  } else {
    const used = new Set<number>();
    for (const entry of explicit) {
      const order = entry.item.itemOrder ?? 0;
      if (order < 1 || order > total) {
        issues.push({
          row: entry.row,
          itemId: entry.item.itemId,
          path: "itemOrder",
          reasonCode: "ITEM_ORDER_OUT_OF_RANGE",
        });
        continue;
      }
      if (used.has(order)) {
        issues.push({
          row: entry.row,
          itemId: entry.item.itemId,
          path: "itemOrder",
          reasonCode: "DUPLICATE_ITEM_ORDER",
        });
        continue;
      }
      used.add(order);
      finalOrders.set(entry.row, order);
    }
    if (issues.length === 0) {
      const remaining: number[] = [];
      for (let order = 1; order <= total; order += 1) {
        if (!used.has(order)) remaining.push(order);
      }
      let cursor = 0;
      for (const entry of rows) {
        if (entry.item.itemOrder === undefined) {
          finalOrders.set(entry.row, remaining[cursor] ?? 0);
          cursor += 1;
        }
      }
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues: sortErrorIssues(issues) };
  }

  // 3) 填充 itemOrder（其余字段已由 `evalItemInputSchema` 校验；itemOrder 已生成 / 校验为 1..N 正整数）。
  const items: EvalItem[] = rows.map((entry) => ({
    ...entry.item,
    itemOrder: finalOrders.get(entry.row) ?? 0,
  }));
  return { ok: true, items: orderItemsForHash(items) };
}
