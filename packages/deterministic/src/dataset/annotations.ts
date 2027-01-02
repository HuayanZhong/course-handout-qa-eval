/**
 * 评测集级标注与裁决记录：硬规则谓词 + CSV / JSON 导入校验
 * （`annotation_adjudication_record` 单表，FOMA-36 v3.1 / F-06A、F-07A / AC-08、AC-09；纯确定性、零 I/O）。
 *
 * 服务层硬规则（不进 RLS；纯确定性谓词供 S-T5.1 编排层调用）：
 * 1. 同一题项须有 ≥ 2 条来自不同 `annotatorId` 的 annotation 记录（同一用户重复提交只覆盖 / 更新本人最新，
 *    不增加独立标注人数）；
 * 2. 裁决记录 `adjudicatorId` 不得等于该题项任一标注人，反之标注人也不得是既有裁决人（不得自标自裁）；
 * 3. 裁决记录 append-only，最新一条（`adjudicatedAt desc, recordId desc`）为最终标签；
 * 4. 发布前逐题校验：≥ 2 独立标注 + 1 条合规裁决（否则不得发布）。
 *
 * 导入（不含身份列 / 身份字段；出现 `annotatorId` / `adjudicatorId` → `SELF_REPORTED_IDENTITY`，
 * 服务层映射 `VALIDATION_ERROR`）：逐行使用契约 `annotationSubmissionSchema` /
 * `adjudicationSubmissionSchema`；任一非法行整次拒绝并返回 `issues[]`（不含正文）。
 */

import {
  ADJUDICATION_CSV_COLUMNS,
  ANNOTATION_CSV_COLUMNS,
  adjudicationSubmissionSchema,
  annotationSubmissionSchema,
  type AdjudicationRecord,
  type AdjudicationSubmission,
  type AnnotationRecord,
  type AnnotationSubmission,
  type DatasetImportFormat,
} from "@handout/contracts";

import { compareCodePoints } from "../text/code-point.ts";
import {
  itemIdContext,
  mapValidationIssues,
  parseJsonArrayCell,
  parseJsonArrayContent,
  prepareCsvImport,
  sortErrorIssues,
  type ContractValidationIssueLike,
  type DatasetImportIssue,
  type DatasetImportLimits,
} from "./issue-mapping.ts";

/** 评测集级标注 / 裁决记录（硬规则输入）。 */
export type DatasetAnnotationAdjudicationRecord = AnnotationRecord | AdjudicationRecord;

export type DatasetAnnotationRuleViolationReason =
  | "ADJUDICATOR_IS_ANNOTATOR"
  | "ANNOTATOR_IS_ADJUDICATOR"
  | "INSUFFICIENT_ANNOTATORS"
  | "NO_ADJUDICATION";

export interface DatasetAnnotationRuleIssue {
  itemId: string;
  reasonCode: DatasetAnnotationRuleViolationReason;
  fieldPaths: string[];
}

function isAnnotationRecord(
  record: DatasetAnnotationAdjudicationRecord,
): record is AnnotationRecord {
  return record.recordType === "annotation";
}

function isAdjudicationRecord(
  record: DatasetAnnotationAdjudicationRecord,
): record is AdjudicationRecord {
  return record.recordType === "adjudication";
}

function distinctItemIds(
  itemId: string,
  records: readonly DatasetAnnotationAdjudicationRecord[],
  pick: (record: DatasetAnnotationAdjudicationRecord) => string | null,
): string[] {
  const ids = new Set<string>();
  for (const record of records) {
    if (record.itemId !== itemId) continue;
    const id = pick(record);
    if (id !== null) ids.add(id);
  }
  return [...ids].toSorted(compareCodePoints);
}

function itemContainsIdentity(
  itemId: string,
  records: readonly DatasetAnnotationAdjudicationRecord[],
  pick: (record: DatasetAnnotationAdjudicationRecord) => string | null,
  identity: string,
): boolean {
  return records.some((record) => record.itemId === itemId && pick(record) === identity);
}

/** 该题项不同 `annotatorId` 集合（码点序排序）。 */
export function distinctItemAnnotatorIds(
  itemId: string,
  records: readonly DatasetAnnotationAdjudicationRecord[],
): string[] {
  return distinctItemIds(itemId, records, (record) =>
    isAnnotationRecord(record) ? record.annotatorId : null,
  );
}

/** 该题项全部 `adjudicatorId` 集合（码点序排序）。 */
export function distinctItemAdjudicatorIds(
  itemId: string,
  records: readonly DatasetAnnotationAdjudicationRecord[],
): string[] {
  return distinctItemIds(itemId, records, (record) =>
    isAdjudicationRecord(record) ? record.adjudicatorId : null,
  );
}

const ISO_TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/;
const FRACTION_DIGITS = 9;

/**
 * 把 ISO 8601 时间戳规范化为 `(UTC 秒, 定宽 9 位小数秒)`，用于确定性时间点比较：
 * 不同小数位数（如 `.1Z` / `.1000001Z`）与时区偏移（`+08:00`）均按真实时间点比较，
 * 避免 `Date.parse` 截断到毫秒后回退到字符串字典序导致的反向排序。
 */
function timestampKey(value: string): { second: number; fraction: string } | null {
  const match = ISO_TIMESTAMP_PATTERN.exec(value);
  if (match === null) return null;
  const [, year, month, day, hour, minute, second, fraction = "", zone = "Z"] = match;
  const utcMs = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
  if (Number.isNaN(utcMs)) return null;
  let offsetSeconds = 0;
  if (zone !== "Z") {
    const sign = zone.startsWith("-") ? -1 : 1;
    offsetSeconds = sign * (Number(zone.slice(1, 3)) * 3600 + Number(zone.slice(4, 6)) * 60);
  }
  return {
    second: Math.floor(utcMs / 1000) - offsetSeconds,
    fraction: fraction.padEnd(FRACTION_DIGITS, "0").slice(0, FRACTION_DIGITS),
  };
}

function compareAdjudicatedAt(a: string, b: string): number {
  const keyA = timestampKey(a);
  const keyB = timestampKey(b);
  if (keyA !== null && keyB !== null) {
    if (keyA.second !== keyB.second) return keyA.second < keyB.second ? -1 : 1;
    if (keyA.fraction !== keyB.fraction) return keyA.fraction < keyB.fraction ? -1 : 1;
    return 0;
  }
  if (a !== b) return a < b ? -1 : 1;
  return 0;
}

function isLaterAdjudication(candidate: AdjudicationRecord, current: AdjudicationRecord): boolean {
  const timeOrder = compareAdjudicatedAt(candidate.adjudicatedAt, current.adjudicatedAt);
  if (timeOrder !== 0) {
    return timeOrder > 0;
  }
  return compareCodePoints(candidate.recordId, current.recordId) > 0;
}

/**
 * 选取某题项的最终裁决记录：`adjudicatedAt desc, recordId desc`
 * （append-only 保留历史，最新有效裁决为最终标签）。无裁决记录返回 null。
 */
export function selectLatestAdjudication(
  itemId: string,
  records: readonly DatasetAnnotationAdjudicationRecord[],
): AdjudicationRecord | null {
  let latest: AdjudicationRecord | null = null;
  for (const record of records) {
    if (!isAdjudicationRecord(record) || record.itemId !== itemId) continue;
    if (latest === null || isLaterAdjudication(record, latest)) {
      latest = record;
    }
  }
  return latest;
}

/**
 * 提交裁决前的硬规则检查：`adjudicatorId` 不得等于该题项任一标注人。
 */
export function checkDatasetAdjudicationSubmission(input: {
  itemId: string;
  adjudicatorId: string;
  records: readonly DatasetAnnotationAdjudicationRecord[];
}): { ok: true } | { ok: false; reasonCode: "ADJUDICATOR_IS_ANNOTATOR"; fieldPaths: string[] } {
  const conflict = itemContainsIdentity(
    input.itemId,
    input.records,
    (record) => (isAnnotationRecord(record) ? record.annotatorId : null),
    input.adjudicatorId,
  );
  if (conflict) {
    return {
      ok: false,
      reasonCode: "ADJUDICATOR_IS_ANNOTATOR",
      fieldPaths: ["adjudicatorId"],
    };
  }
  return { ok: true };
}

/**
 * 提交标注前的硬规则检查：`annotatorId` 不得是既有裁决记录的裁决人（防止先裁决后以同一身份补标注绕过）。
 */
export function checkDatasetAnnotationSubmission(input: {
  itemId: string;
  annotatorId: string;
  records: readonly DatasetAnnotationAdjudicationRecord[];
}): { ok: true } | { ok: false; reasonCode: "ANNOTATOR_IS_ADJUDICATOR"; fieldPaths: string[] } {
  const conflict = itemContainsIdentity(
    input.itemId,
    input.records,
    (record) => (isAdjudicationRecord(record) ? record.adjudicatorId : null),
    input.annotatorId,
  );
  if (conflict) {
    return {
      ok: false,
      reasonCode: "ANNOTATOR_IS_ADJUDICATOR",
      fieldPaths: ["annotatorId"],
    };
  }
  return { ok: true };
}

export interface DatasetItemReadiness {
  itemId: string;
  ok: boolean;
  annotatorIds: string[];
  adjudication: AdjudicationRecord | null;
  issues: DatasetAnnotationRuleIssue[];
}

/**
 * 发布前逐题完整性校验（标注 / 裁决部分）：
 * - 不同 `annotatorId` 的 annotation 记录 ≥ 2；
 * - 存在至少 1 条裁决记录；
 * - 最终裁决的 `adjudicatorId` 不属于该题项任一标注人。
 */
export function checkDatasetItemReadiness(
  itemId: string,
  records: readonly DatasetAnnotationAdjudicationRecord[],
): DatasetItemReadiness {
  const annotatorIds = distinctItemAnnotatorIds(itemId, records);
  const annotationSet = new Set(annotatorIds);
  const adjudication = selectLatestAdjudication(itemId, records);
  const issues: DatasetAnnotationRuleIssue[] = [];

  if (annotatorIds.length < 2) {
    issues.push({
      itemId,
      reasonCode: "INSUFFICIENT_ANNOTATORS",
      fieldPaths: ["annotationAdjudicationRecord.annotatorId"],
    });
  }
  if (adjudication === null) {
    issues.push({
      itemId,
      reasonCode: "NO_ADJUDICATION",
      fieldPaths: ["annotationAdjudicationRecord.recordType"],
    });
  }
  // 逐条检查该题项全部裁决记录（append-only 历史记录也不得出现自标自裁）。
  const selfAdjudicated = records.some(
    (record) =>
      isAdjudicationRecord(record) &&
      record.itemId === itemId &&
      annotationSet.has(record.adjudicatorId),
  );
  if (selfAdjudicated) {
    issues.push({
      itemId,
      reasonCode: "ADJUDICATOR_IS_ANNOTATOR",
      fieldPaths: ["annotationAdjudicationRecord.adjudicatorId"],
    });
  }
  return { itemId, ok: issues.length === 0, annotatorIds, adjudication, issues };
}

export type AnnotationImportResult =
  | { ok: true; submissions: AnnotationSubmission[] }
  | { ok: false; issues: DatasetImportIssue[] };

export type AdjudicationImportResult =
  | { ok: true; submissions: AdjudicationSubmission[] }
  | { ok: false; issues: DatasetImportIssue[] };

interface SubmissionSchemaLike<T> {
  safeParse(
    input: unknown,
  ):
    | { success: true; data: T }
    | { success: false; error: { issues: readonly ContractValidationIssueLike[] } };
}

function parseJsonSubmissions<T>(
  content: string,
  limits: DatasetImportLimits,
  schema: SubmissionSchemaLike<T>,
): { ok: true; submissions: T[] } | { ok: false; issues: DatasetImportIssue[] } {
  const parsed = parseJsonArrayContent(content, limits);
  if (!parsed.ok) return parsed;
  const issues: DatasetImportIssue[] = [];
  const submissions: T[] = [];
  parsed.elements.forEach((element, index) => {
    const row = index + 1;
    if (element === null || typeof element !== "object" || Array.isArray(element)) {
      issues.push({ row, path: "json.element", reasonCode: "INVALID_FIELD" });
      return;
    }
    const itemId = itemIdContext((element as { itemId?: unknown }).itemId);
    const result = schema.safeParse(element);
    if (!result.success) {
      issues.push(...mapValidationIssues(result.error.issues, { row, itemId }));
      return;
    }
    submissions.push(result.data);
  });
  return issues.length > 0
    ? { ok: false, issues: sortErrorIssues(issues) }
    : { ok: true, submissions };
}

/** 解析评测集级标注导入（CSV 表头 `ANNOTATION_CSV_COLUMNS` / JSON 对象数组）；任一非法行整次拒绝。 */
export function parseAnnotationImport(
  content: string,
  format: DatasetImportFormat,
  limits: DatasetImportLimits = {},
): AnnotationImportResult {
  if (format === "json") {
    return parseJsonSubmissions(content, limits, annotationSubmissionSchema);
  }
  const table = prepareCsvImport(content, limits, ANNOTATION_CSV_COLUMNS);
  if (!table.ok) return table;

  const issues: DatasetImportIssue[] = [];
  const submissions: AnnotationSubmission[] = [];
  for (const record of table.rows) {
    const row = record.line;
    const rowItemId = itemIdContext(record.cells[0]);
    if (record.cells.length !== ANNOTATION_CSV_COLUMNS.length) {
      issues.push({
        row,
        ...(rowItemId === undefined ? {} : { itemId: rowItemId }),
        path: "csv.columns",
        reasonCode: "CSV_COLUMN_COUNT_MISMATCH",
      });
      continue;
    }
    const [itemId = "", referenceAnswer = "", goldEvidenceCell = "", questionType = "", note = ""] =
      record.cells;
    const goldEvidenceCellResult = parseJsonArrayCell(
      goldEvidenceCell,
      row,
      "goldEvidence",
      issues,
      rowItemId,
    );
    if (!goldEvidenceCellResult.ok) continue;
    const candidate = {
      itemId,
      labels: { referenceAnswer, goldEvidence: goldEvidenceCellResult.value, questionType },
      ...(note === "" ? {} : { note }),
    };
    const result = annotationSubmissionSchema.safeParse(candidate);
    if (!result.success) {
      issues.push(...mapValidationIssues(result.error.issues, { row, itemId: rowItemId }));
      continue;
    }
    submissions.push(result.data);
  }
  return issues.length > 0
    ? { ok: false, issues: sortErrorIssues(issues) }
    : { ok: true, submissions };
}

/** 解析评测集级裁决导入（CSV 表头 `ADJUDICATION_CSV_COLUMNS` / JSON 对象数组）；任一非法行整次拒绝。 */
export function parseAdjudicationImport(
  content: string,
  format: DatasetImportFormat,
  limits: DatasetImportLimits = {},
): AdjudicationImportResult {
  if (format === "json") {
    return parseJsonSubmissions(content, limits, adjudicationSubmissionSchema);
  }
  const table = prepareCsvImport(content, limits, ADJUDICATION_CSV_COLUMNS);
  if (!table.ok) return table;

  const issues: DatasetImportIssue[] = [];
  const submissions: AdjudicationSubmission[] = [];
  for (const record of table.rows) {
    const row = record.line;
    const rowItemId = itemIdContext(record.cells[0]);
    if (record.cells.length !== ADJUDICATION_CSV_COLUMNS.length) {
      issues.push({
        row,
        ...(rowItemId === undefined ? {} : { itemId: rowItemId }),
        path: "csv.columns",
        reasonCode: "CSV_COLUMN_COUNT_MISMATCH",
      });
      continue;
    }
    const [
      itemId = "",
      finalReferenceAnswer = "",
      finalGoldEvidenceCell = "",
      finalQuestionType = "",
      disputedFieldsCell = "",
      disputeNote = "",
    ] = record.cells;
    const goldEvidenceCellResult = parseJsonArrayCell(
      finalGoldEvidenceCell,
      row,
      "finalLabels.goldEvidence",
      issues,
      rowItemId,
    );
    const disputedFieldsResult = parseJsonArrayCell(
      disputedFieldsCell,
      row,
      "disputedFields",
      issues,
      rowItemId,
    );
    if (!goldEvidenceCellResult.ok || !disputedFieldsResult.ok) continue;
    const candidate = {
      itemId,
      finalLabels: {
        referenceAnswer: finalReferenceAnswer,
        goldEvidence: goldEvidenceCellResult.value,
        questionType: finalQuestionType,
      },
      disputedFields: disputedFieldsResult.value,
      disputeNote,
    };
    const result = adjudicationSubmissionSchema.safeParse(candidate);
    if (!result.success) {
      issues.push(...mapValidationIssues(result.error.issues, { row, itemId: rowItemId }));
      continue;
    }
    submissions.push(result.data);
  }
  return issues.length > 0
    ? { ok: false, issues: sortErrorIssues(issues) }
    : { ok: true, submissions };
}
