/**
 * 评测集 / 标注 / 支持度标注导入的条目级问题映射与共享导入辅助（契约 `DatasetIssue`，strict，
 * 仅定位与分类，不含正文）。
 *
 * 纯确定性、零 I/O；把契约 Zod schema 的校验问题映射为稳定的 `reasonCode` / `path` / `row` / `ordinal` / `itemId`。
 */

import { ITEM_ID_PATTERN, type DatasetIssue } from "@handout/contracts";

import { utf8Encode } from "../citation/sha256.ts";
import { compareCodePoints } from "../text/code-point.ts";
import { parseCsv, stripCsvBom, type CsvRecord } from "./csv.ts";

/** 与契约 `DatasetIssue` 同形（`row? / itemId? / ordinal? / path? / reasonCode`，`.strict()`）。 */
export type DatasetImportIssue = DatasetIssue;

/** 导入规模默认上限（可经 options 覆盖）：单文件 2000 题 / 5 MB。 */
export const DATASET_IMPORT_MAX_ITEMS = 2000;
export const DATASET_IMPORT_MAX_BYTES = 5 * 1024 * 1024;

/** Zod 校验问题的最小结构（不直接依赖 zod 类型，保持 deterministic 依赖面最小）。 */
export interface ContractValidationIssueLike {
  code: string;
  path: readonly PropertyKey[];
  message: string;
  keys?: readonly string[];
  input?: unknown;
}

export interface DatasetImportLimits {
  maxItems?: number;
  maxBytes?: number;
}

/** 解析条目级问题的上下文。 */
export interface IssueContext {
  /** 1 起始行号（CSV 物理起始行 / JSON 数组元素序号）。 */
  row?: number;
  itemId?: string;
  /** 字段路径前缀（如 `items[0]`）。 */
  pathPrefix?: string;
}

/** 自报身份字段：只认 JWT 身份，出现即 `SELF_REPORTED_IDENTITY`（服务层映射 `VALIDATION_ERROR`）。 */
export const SELF_REPORTED_IDENTITY_FIELDS = ["annotatorId", "adjudicatorId"] as const;

export function isSelfReportedIdentityField(field: string): boolean {
  return field === "annotatorId" || field === "adjudicatorId";
}

/** 仅当值形如合法 `itemId` 时作为问题上下文回填（避免把任意单元格内容当 `itemId` 回显）。 */
export function itemIdContext(value: unknown): string | undefined {
  return typeof value === "string" && ITEM_ID_PATTERN.test(value) ? value : undefined;
}

export function formatIssuePath(segments: readonly PropertyKey[]): string {
  let out = "";
  for (const segment of segments) {
    if (typeof segment === "number") {
      out += `[${String(segment)}]`;
    } else if (typeof segment === "string") {
      out += out.length === 0 ? segment : `.${segment}`;
    }
  }
  return out;
}

/** 从 Zod 路径中提取 1 起始金标证据序号（`goldEvidence[<index>]`）。 */
export function extractGoldEvidenceOrdinal(segments: readonly PropertyKey[]): number | undefined {
  for (let index = 0; index < segments.length - 1; index += 1) {
    if (segments[index] === "goldEvidence" && typeof segments[index + 1] === "number") {
      return (segments[index + 1] as number) + 1;
    }
  }
  return undefined;
}

function joinPath(prefix: string | undefined, path: string): string | undefined {
  if (prefix === undefined || prefix.length === 0) {
    return path.length === 0 ? undefined : path;
  }
  if (path.length === 0) {
    return prefix;
  }
  return path.startsWith("[") ? `${prefix}${path}` : `${prefix}.${path}`;
}

const CUSTOM_MESSAGE_REASON_CODES: readonly (readonly [string, string])[] = [
  ["至少 1 条金标证据", "MISSING_GOLD_EVIDENCE"],
  ["金标证据 handoutVersionId 必须等于", "GOLD_EVIDENCE_VERSION_MISMATCH"],
  ["金标证据不得重复", "DUPLICATE_GOLD_EVIDENCE"],
  ["charEnd must be > charStart", "CHAR_RANGE_INVALID"],
  ["pageUnavailableReason", "PAGE_UNAVAILABLE_REASON_INVALID"],
  ["disputedFields 不得重复", "DUPLICATE_DISPUTED_FIELD"],
];

function reasonCodeForCustomMessage(message: string): string {
  for (const [fragment, reasonCode] of CUSTOM_MESSAGE_REASON_CODES) {
    if (message.includes(fragment)) {
      return reasonCode;
    }
  }
  return "INVALID_FIELD";
}

function reasonCodeForIssue(issue: ContractValidationIssueLike): string {
  switch (issue.code) {
    case "invalid_type":
      return issue.message.includes("received undefined") ? "MISSING_FIELD" : "INVALID_FIELD";
    case "custom":
      return reasonCodeForCustomMessage(issue.message);
    default:
      return "INVALID_FIELD";
  }
}

function buildIssue(
  reasonCode: string,
  context: IssueContext,
  path: string | undefined,
  ordinal?: number,
): DatasetImportIssue {
  const issue: DatasetImportIssue = { reasonCode };
  if (context.row !== undefined) issue.row = context.row;
  if (context.itemId !== undefined && context.itemId.length > 0) issue.itemId = context.itemId;
  if (ordinal !== undefined) issue.ordinal = ordinal;
  if (path !== undefined) issue.path = path;
  return issue;
}

/** 把契约 Zod 校验问题映射为条目级 `DatasetIssue[]`（只含定位与分类，不含值 / 正文）。 */
export function mapValidationIssues(
  issues: readonly ContractValidationIssueLike[],
  context: IssueContext = {},
): DatasetImportIssue[] {
  const mapped: DatasetImportIssue[] = [];
  for (const issue of issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys ?? []) {
        const path = joinPath(context.pathPrefix, formatIssuePath([...issue.path, key]));
        mapped.push(
          buildIssue(
            isSelfReportedIdentityField(key) ? "SELF_REPORTED_IDENTITY" : "UNKNOWN_FIELD",
            context,
            path,
          ),
        );
      }
      continue;
    }
    const path = joinPath(context.pathPrefix, formatIssuePath(issue.path));
    mapped.push(
      buildIssue(reasonCodeForIssue(issue), context, path, extractGoldEvidenceOrdinal(issue.path)),
    );
  }
  return mapped;
}

/** 统一排序：`row` 升序 → `path` 码点序 → `reasonCode` 码点序（确定性）。 */
export function sortErrorIssues(issues: readonly DatasetImportIssue[]): DatasetImportIssue[] {
  return issues.toSorted((a, b) => {
    const rowDiff = (a.row ?? 0) - (b.row ?? 0);
    if (rowDiff !== 0) return rowDiff;
    const pathA = a.path ?? "";
    const pathB = b.path ?? "";
    if (pathA !== pathB) return compareCodePoints(pathA, pathB);
    return compareCodePoints(a.reasonCode, b.reasonCode);
  });
}

/** 结果中是否包含自报身份字段问题（服务层据此返回 `VALIDATION_ERROR` 而非 `IMPORT_REJECTED`）。 */
export function hasSelfReportedIdentityIssue(issues: readonly DatasetImportIssue[]): boolean {
  return issues.some((issue) => issue.reasonCode === "SELF_REPORTED_IDENTITY");
}

/** 导入文件字节数超过上限 → `IMPORT_FILE_TOO_LARGE`（UTF-8 字节数）。 */
export function checkImportByteLimit(
  content: string,
  limits: DatasetImportLimits,
): DatasetImportIssue | null {
  const maxBytes = limits.maxBytes ?? DATASET_IMPORT_MAX_BYTES;
  // UTF-8 字节数 ≥ UTF-16 code unit 数：长度已超限时无需编码即可拒绝。
  if (content.length > maxBytes || utf8Encode(content).length > maxBytes) {
    return { path: "file", reasonCode: "IMPORT_FILE_TOO_LARGE" };
  }
  return null;
}

/** 导入条目数超过上限 → `IMPORT_TOO_MANY_ITEMS`。 */
export function checkImportCountLimit(
  count: number,
  limits: DatasetImportLimits,
): DatasetImportIssue | null {
  const maxItems = limits.maxItems ?? DATASET_IMPORT_MAX_ITEMS;
  if (count > maxItems) {
    return { path: "file", reasonCode: "IMPORT_TOO_MANY_ITEMS" };
  }
  return null;
}

/** CSV 表头出现自报身份列 → `SELF_REPORTED_IDENTITY` 问题清单（否则空数组）。 */
export function identityHeaderIssues(headerCells: readonly string[]): DatasetImportIssue[] {
  return headerCells
    .filter((cell) => isSelfReportedIdentityField(cell))
    .map((column) => ({
      row: 1,
      path: `csv.header.${column}`,
      reasonCode: "SELF_REPORTED_IDENTITY",
    }));
}

/** 解析 JSON 数组导入内容（字节 / 语法 / 数组 / 条目数校验）。 */
export function parseJsonArrayContent(
  content: string,
  limits: DatasetImportLimits,
): { ok: true; elements: unknown[] } | { ok: false; issues: DatasetImportIssue[] } {
  const tooLarge = checkImportByteLimit(content, limits);
  if (tooLarge !== null) return { ok: false, issues: [tooLarge] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCsvBom(content));
  } catch {
    return { ok: false, issues: [{ path: "json", reasonCode: "INVALID_JSON" }] };
  }
  if (!Array.isArray(parsed)) {
    return { ok: false, issues: [{ path: "json", reasonCode: "JSON_NOT_ARRAY" }] };
  }
  if (parsed.length === 0) {
    return { ok: false, issues: [{ path: "file", reasonCode: "EMPTY_IMPORT" }] };
  }
  const tooMany = checkImportCountLimit(parsed.length, limits);
  if (tooMany !== null) return { ok: false, issues: [tooMany] };
  return { ok: true, elements: parsed };
}

export type JsonCellParseResult = { ok: true; value: unknown } | { ok: false };

/**
 * 解析 CSV 单元格内的 JSON 值（空单元格视为 `[]`；非法 JSON → `INVALID_JSON`）。
 * `ok: true` 时 `value` 为任意 JSON 值（由契约 schema 负责拒绝非数组 / `null` 等），
 * 与解析失败（`ok: false`）严格区分，避免 `JSON.parse("null")` 被误当失败跳过。
 */
export function parseJsonArrayCell(
  cell: string,
  row: number,
  path: string,
  issues: DatasetImportIssue[],
  itemId?: string,
): JsonCellParseResult {
  if (cell === "") {
    return { ok: true, value: [] };
  }
  try {
    return { ok: true, value: JSON.parse(cell) };
  } catch {
    issues.push({
      row,
      ...(itemId === undefined ? {} : { itemId }),
      path,
      reasonCode: "INVALID_JSON",
    });
    return { ok: false };
  }
}

export type CsvImportTableResult =
  | { ok: true; rows: CsvRecord[] }
  | { ok: false; issues: DatasetImportIssue[] };

/**
 * CSV 导入公共前置：字节上限 → RFC 4180 解析（语法错 → `CSV_*`）→ 表头存在 / 自报身份列 / 列完全一致
 * → 条目数上限。返回表头之后的全部数据记录（`CsvRecord.line` 为 1 起始物理起始行号）。
 */
export function prepareCsvImport(
  content: string,
  limits: DatasetImportLimits,
  expectedColumns: readonly string[],
): CsvImportTableResult {
  const tooLarge = checkImportByteLimit(content, limits);
  if (tooLarge !== null) return { ok: false, issues: [tooLarge] };
  const parsed = parseCsv(content);
  if (!parsed.ok) {
    return {
      ok: false,
      issues: sortErrorIssues(
        parsed.issues.map((issue) => ({
          row: issue.line,
          path: "csv",
          reasonCode: issue.reasonCode,
        })),
      ),
    };
  }
  const [header, ...rows] = parsed.records;
  if (header === undefined) {
    return {
      ok: false,
      issues: [{ row: 1, path: "csv.header", reasonCode: "CSV_HEADER_MISMATCH" }],
    };
  }
  const identityIssues = identityHeaderIssues(header.cells);
  if (identityIssues.length > 0) {
    return { ok: false, issues: identityIssues };
  }
  const headerMatches =
    header.cells.length === expectedColumns.length &&
    header.cells.every((cell, index) => cell === expectedColumns[index]);
  if (!headerMatches) {
    return {
      ok: false,
      issues: [{ row: 1, path: "csv.header", reasonCode: "CSV_HEADER_MISMATCH" }],
    };
  }
  if (rows.length === 0) {
    return { ok: false, issues: [{ path: "file", reasonCode: "EMPTY_IMPORT" }] };
  }
  const tooMany = checkImportCountLimit(rows.length, limits);
  if (tooMany !== null) return { ok: false, issues: [tooMany] };
  return { ok: true, rows };
}
