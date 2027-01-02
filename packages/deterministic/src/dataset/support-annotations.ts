/**
 * 引用对级支持度标注 / 裁决的确定性辅助与导入校验（FOMA-36 v3.1 §2.4 / F-38～F-40 / AC-39～AC-42）。
 *
 * - `content_digest` preimage（golden vector 钉死）：
 *   - annotation：`sha256Hex(canonicalJson({ v: "support-annotation-digest-v1", supportLevel, note: note ?? null }))`
 *   - adjudication：`sha256Hex(canonicalJson({ v: "support-adjudication-digest-v1", supportLevel, reason,
 *     disputed: disputed ?? null, adjudicatedRecordIds: 排序后 ?? [] }))`
 * - `citationPairFingerprint`：M4 定义并计算；本模块**原样存档、不重算改写**，仅校验 `^[0-9a-f]{64}$`。
 * - 硬规则（服务层谓词，不进 RLS）：裁决按指纹作用域 `(batchId, itemId, citationPairIndex,
 *   citationPairFingerprint)` 要求 `adjudicatorId` ≠ 任一 `annotatorId`，且裁决写入时该作用域已有
 *   ≥ 2 名不同 `annotatorId` 的标注记录；否则 `ANNOTATION_RULE_VIOLATION`。
 * - 导入（CSV 统一表头 / JSON 对象数组）：行 schema / 格式 / 规模错误整次拒绝并返回 `issues[]`；
 *   身份字段（`annotatorId` / `adjudicatorId`）出现 → `SELF_REPORTED_IDENTITY`（服务层映射
 *   `VALIDATION_ERROR`）；`citationId` / `claimText` / `quotedText` 仅接收为上下文，不落库、不进日志。
 *
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

import {
  CITATION_PAIR_FINGERPRINT_PATTERN,
  SUPPORT_ANNOTATION_CSV_COLUMNS,
  supportAdjudicationImportItemSchema,
  supportAnnotationImportItemSchema,
  type DatasetImportFormat,
  type SupportAdjudicationImportItem,
  type SupportAnnotationImportItem,
  type SupportLevel,
} from "@handout/contracts";

import { sha256Hex } from "../citation/sha256.ts";
import { canonicalJson } from "../structure/canonicalize.ts";
import { compareCodePoints } from "../text/code-point.ts";
import {
  isSelfReportedIdentityField,
  itemIdContext,
  mapValidationIssues,
  parseJsonArrayContent,
  prepareCsvImport,
  sortErrorIssues,
  type DatasetImportIssue,
  type DatasetImportLimits,
} from "./issue-mapping.ts";

/** 支持度标注 `content_digest` 规则版本。 */
export const SUPPORT_ANNOTATION_DIGEST_VERSION = "support-annotation-digest-v1" as const;

/** 支持度裁决 `content_digest` 规则版本。 */
export const SUPPORT_ADJUDICATION_DIGEST_VERSION = "support-adjudication-digest-v1" as const;

/** 校验 `citationPairFingerprint` 是否符合 `^[0-9a-f]{64}$`（不做重算 / 改写）。 */
export function isValidCitationPairFingerprint(value: unknown): value is string {
  return typeof value === "string" && CITATION_PAIR_FINGERPRINT_PATTERN.test(value);
}

export interface SupportAnnotationDigestInput {
  supportLevel: SupportLevel;
  note?: string | null;
}

/** 支持度标注 `content_digest`（annotation）。 */
export function computeSupportAnnotationContentDigest(input: SupportAnnotationDigestInput): string {
  return sha256Hex(
    canonicalJson({
      v: SUPPORT_ANNOTATION_DIGEST_VERSION,
      supportLevel: input.supportLevel,
      note: input.note ?? null,
    }),
  );
}

export interface SupportAdjudicationDigestInput {
  supportLevel: SupportLevel;
  reason: string;
  disputed?: boolean | null;
  adjudicatedRecordIds?: readonly string[] | null;
}

/** 支持度裁决 `content_digest`（adjudication；`adjudicatedRecordIds` 排序后参与摘要）。 */
export function computeSupportAdjudicationContentDigest(
  input: SupportAdjudicationDigestInput,
): string {
  const adjudicatedRecordIds =
    input.adjudicatedRecordIds === null || input.adjudicatedRecordIds === undefined
      ? []
      : [...input.adjudicatedRecordIds].toSorted(compareCodePoints);
  return sha256Hex(
    canonicalJson({
      v: SUPPORT_ADJUDICATION_DIGEST_VERSION,
      supportLevel: input.supportLevel,
      reason: input.reason,
      disputed: input.disputed ?? null,
      adjudicatedRecordIds,
    }),
  );
}

/** 引用对作用域键（支持度标注 / 裁决的硬规则作用域）。 */
export interface SupportAnnotationScope {
  batchId: string;
  itemId: string;
  citationPairIndex: number;
  citationPairFingerprint: string;
}

/** 一条标注记录（用于硬规则校验的最小字段）。 */
export interface SupportAnnotationForRule extends SupportAnnotationScope {
  annotatorId: string;
}

/** 判定两个记录是否属于同一引用对作用域（含指纹）。 */
export function isSameSupportAnnotationScope(
  a: SupportAnnotationScope,
  b: SupportAnnotationScope,
): boolean {
  return (
    a.batchId === b.batchId &&
    a.itemId === b.itemId &&
    a.citationPairIndex === b.citationPairIndex &&
    a.citationPairFingerprint === b.citationPairFingerprint
  );
}

/** 该作用域下不同 `annotatorId` 集合（码点序排序）。 */
export function distinctAnnotatorIds(
  scope: SupportAnnotationScope,
  annotations: readonly SupportAnnotationForRule[],
): string[] {
  const ids = new Set<string>();
  for (const annotation of annotations) {
    if (isSameSupportAnnotationScope(scope, annotation)) {
      ids.add(annotation.annotatorId);
    }
  }
  return [...ids].toSorted(compareCodePoints);
}

export type SupportAdjudicationRuleViolationReason =
  | "ADJUDICATOR_IS_ANNOTATOR"
  | "INSUFFICIENT_ANNOTATORS";

export type SupportAdjudicationRuleResult =
  | { ok: true; annotatorIds: string[] }
  | { ok: false; reasonCode: SupportAdjudicationRuleViolationReason; annotatorIds: string[] };

/**
 * 支持度裁决硬规则谓词（按指纹作用域）：
 * 1. `adjudicatorId` ≠ 该作用域任一 `annotatorId`（否则 `ADJUDICATOR_IS_ANNOTATOR`）；
 * 2. 裁决写入时该作用域已有 ≥ 2 名不同 `annotatorId` 的标注记录（否则 `INSUFFICIENT_ANNOTATORS`）。
 */
export function checkSupportAdjudicationRules(input: {
  scope: SupportAnnotationScope;
  adjudicatorId: string;
  existingAnnotations: readonly SupportAnnotationForRule[];
}): SupportAdjudicationRuleResult {
  const annotatorIds = distinctAnnotatorIds(input.scope, input.existingAnnotations);
  if (annotatorIds.includes(input.adjudicatorId)) {
    return { ok: false, reasonCode: "ADJUDICATOR_IS_ANNOTATOR", annotatorIds };
  }
  if (annotatorIds.length < 2) {
    return { ok: false, reasonCode: "INSUFFICIENT_ANNOTATORS", annotatorIds };
  }
  return { ok: true, annotatorIds };
}

/** 导入行（`recordType` 判别；`annotation` 须带非空 `note`、`adjudication` 须带非空 `reason`）。 */
export type SupportAnnotationImportRow =
  | SupportAnnotationImportItem
  | SupportAdjudicationImportItem;

export type SupportAnnotationsImportResult =
  | { ok: true; rows: SupportAnnotationImportRow[] }
  | { ok: false; issues: DatasetImportIssue[] };

function parseIndexCell(cell: string): number | string {
  return /^(0|[1-9][0-9]*)$/.test(cell) ? Number(cell) : cell;
}

function parseSupportCsv(
  content: string,
  limits: DatasetImportLimits,
): SupportAnnotationsImportResult {
  const table = prepareCsvImport(content, limits, SUPPORT_ANNOTATION_CSV_COLUMNS);
  if (!table.ok) return table;
  const rows = table.rows;

  const columnIndex = new Map<string, number>(
    SUPPORT_ANNOTATION_CSV_COLUMNS.map((column, index) => [column, index]),
  );
  const cell = (cells: readonly string[], column: string): string =>
    cells[columnIndex.get(column) ?? -1] ?? "";

  const issues: DatasetImportIssue[] = [];
  const rowsOut: SupportAnnotationImportRow[] = [];

  for (const record of rows) {
    const row = record.line;
    if (record.cells.length !== SUPPORT_ANNOTATION_CSV_COLUMNS.length) {
      issues.push({ row, path: "csv.columns", reasonCode: "CSV_COLUMN_COUNT_MISMATCH" });
      continue;
    }
    const recordType = cell(record.cells, "recordType");
    const itemId = cell(record.cells, "itemId");
    const itemIdForIssue = itemIdContext(itemId);
    const issue = (path: string, reasonCode: string): DatasetImportIssue => ({
      row,
      ...(itemIdForIssue === undefined ? {} : { itemId: itemIdForIssue }),
      path,
      reasonCode,
    });
    const supportLevel = cell(record.cells, "supportLevel");
    const isAdjudication = recordType === "adjudication";
    if (recordType !== "annotation" && !isAdjudication) {
      issues.push(issue("recordType", "INVALID_FIELD"));
      continue;
    }
    const note = cell(record.cells, "note");
    const reason = cell(record.cells, "reason");
    if (isAdjudication && note !== "") {
      issues.push(issue("note", "FIELD_MUST_BE_EMPTY"));
      continue;
    }
    if (!isAdjudication && reason !== "") {
      issues.push(issue("reason", "FIELD_MUST_BE_EMPTY"));
      continue;
    }
    const base = {
      batchId: cell(record.cells, "batchId"),
      itemId,
      citationPairIndex: parseIndexCell(cell(record.cells, "citationPairIndex")),
      citationId: cell(record.cells, "citationId"),
      claimText: cell(record.cells, "claimText"),
      quotedText: cell(record.cells, "quotedText"),
      citationPairFingerprint: cell(record.cells, "citationPairFingerprint"),
      supportLevel,
    };
    const result = isAdjudication
      ? supportAdjudicationImportItemSchema.safeParse({
          recordType: "adjudication",
          ...base,
          reason,
        })
      : supportAnnotationImportItemSchema.safeParse({
          recordType: "annotation",
          ...base,
          note,
        });
    if (!result.success) {
      issues.push(...mapValidationIssues(result.error.issues, { row, itemId: itemIdForIssue }));
      continue;
    }
    rowsOut.push(result.data);
  }

  if (issues.length > 0) {
    return { ok: false, issues: sortErrorIssues(issues) };
  }
  return { ok: true, rows: rowsOut };
}

function parseSupportJson(
  content: string,
  limits: DatasetImportLimits,
): SupportAnnotationsImportResult {
  const parsed = parseJsonArrayContent(content, limits);
  if (!parsed.ok) return parsed;

  const issues: DatasetImportIssue[] = [];
  const rowsOut: SupportAnnotationImportRow[] = [];
  parsed.elements.forEach((element, index) => {
    const row = index + 1;
    if (element === null || typeof element !== "object" || Array.isArray(element)) {
      issues.push({ row, path: "json.element", reasonCode: "INVALID_FIELD" });
      return;
    }
    const itemIdForIssue = itemIdContext((element as { itemId?: unknown }).itemId);
    const record = element as Record<string, unknown>;
    const recordType = record.recordType;
    if (recordType !== "annotation" && recordType !== "adjudication") {
      for (const key of Object.keys(record)) {
        if (isSelfReportedIdentityField(key)) {
          issues.push({
            row,
            ...(itemIdForIssue === undefined ? {} : { itemId: itemIdForIssue }),
            path: key,
            reasonCode: "SELF_REPORTED_IDENTITY",
          });
        }
      }
      issues.push({
        row,
        ...(itemIdForIssue === undefined ? {} : { itemId: itemIdForIssue }),
        path: "recordType",
        reasonCode: "INVALID_FIELD",
      });
      return;
    }
    const result =
      recordType === "adjudication"
        ? supportAdjudicationImportItemSchema.safeParse(element)
        : supportAnnotationImportItemSchema.safeParse(element);
    if (!result.success) {
      issues.push(...mapValidationIssues(result.error.issues, { row, itemId: itemIdForIssue }));
      return;
    }
    rowsOut.push(result.data);
  });
  if (issues.length > 0) {
    return { ok: false, issues: sortErrorIssues(issues) };
  }
  return { ok: true, rows: rowsOut };
}

/** 解析支持度标注 / 裁决导入（CSV 统一表头 / JSON 对象数组）；任一非法行整次拒绝。 */
export function parseSupportAnnotationsImport(
  content: string,
  format: DatasetImportFormat,
  limits: DatasetImportLimits = {},
): SupportAnnotationsImportResult {
  return format === "csv" ? parseSupportCsv(content, limits) : parseSupportJson(content, limits);
}
