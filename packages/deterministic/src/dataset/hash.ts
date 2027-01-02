/**
 * 评测集版本 `contentHash` 与标注 / 裁决摘要（纯确定性、零 I/O）。
 *
 * preimage 契约见 `@handout/contracts` `dataset/hash.ts`（`datasetContentHashPreimageSchema`）与
 * FOMA-36 计划 v3.1 §2.1 / v2.1 A5：
 * - `contentHash = sha256Hex(canonicalJson({ schemaVersion, items, annotationDigest, adjudicationDigest }))`；
 * - `items` 按 `itemOrder` 升序（缺省按原数组顺序，确定性稳定排序）；**item 对象不写 `itemOrder`**，
 *   顺序仅由数组次序表达；
 * - `normalizeItemForHash(item)` 把可选字段统一为显式 `null`（`page ?? null`、`pageUnavailableReason ?? null`、
 *   `headingPath ?? null`、`keyPoint ?? null`；`note ?? null`），不省略、不使用 `undefined`；
 * - `annotationDigest = sha256Hex(canonicalJson(annotationGroups))`：按 `itemId` 码点序分组的
 *   `{ itemId, annotations: [{ annotatorId, labels, note }] }`（组内按 `annotatorId` 码点序排序，`note` 显式 `null`；
 *   `labels.goldEvidence` 同样规范化可选字段显式 `null`）；
 * - `adjudicationDigest = sha256Hex(canonicalJson(adjudicationGroups))`：按 `itemId` 码点序分组的
 *   `{ itemId, adjudication: { adjudicatorId, finalLabels, disputedFields, disputeNote } | null }`
 *   （不含记录 id / 时间 / 版本）；
 * - 排除元数据：`datasetVersion`、`publishedAt`、导入文件信息、记录随机 id / 时间。
 *
 * 纯函数、不读时钟 / 随机 / 环境变量 / locale；相同输入逐字节一致。
 */

import {
  type AnnotationLabels,
  type DatasetHashAdjudication,
  type DatasetHashAdjudicationGroup,
  type DatasetHashAnnotationGroup,
  type DatasetHashGoldEvidence,
  type DatasetHashItem,
  type DatasetSchemaVersion,
  type EvalItem,
  type EvalItemInput,
  type GoldEvidence,
} from "@handout/contracts";

import { sha256Hex } from "../citation/sha256.ts";
import { canonicalJson } from "../structure/canonicalize.ts";
import { compareCodePoints } from "../text/code-point.ts";

/** 标注分组输入（`note` 可省略，哈希时统一为 `note ?? null`）。 */
export interface DatasetHashAnnotationInput {
  annotatorId: string;
  labels: AnnotationLabels;
  note?: string | null;
}

/** 标注分组（按 `itemId` 分组，组内按 `annotatorId` 排序）。 */
export interface DatasetHashAnnotationGroupInput {
  itemId: string;
  annotations: readonly DatasetHashAnnotationInput[];
}

/** 评测集版本 `contentHash` 输入。 */
export interface DatasetContentForHashInput {
  schemaVersion: DatasetSchemaVersion;
  items: readonly (EvalItemInput | EvalItem)[];
  annotationGroups: readonly DatasetHashAnnotationGroupInput[];
  adjudicationGroups: readonly DatasetHashAdjudicationGroup[];
}

function ordinalOf(evidence: GoldEvidence): number | null {
  const ordinal = (evidence as { ordinal?: unknown }).ordinal;
  return typeof ordinal === "number" && Number.isInteger(ordinal) ? ordinal : null;
}

/** 金标证据排序：全部带 `ordinal` 时按 `ordinal` 升序；否则保持原数组顺序（稳定排序）。 */
function orderedGoldEvidence(evidence: readonly GoldEvidence[]): readonly GoldEvidence[] {
  const ordinals = evidence.map(ordinalOf);
  if (evidence.length <= 1 || ordinals.some((ordinal) => ordinal === null)) {
    return evidence;
  }
  return evidence
    .map((item, index) => ({ item, order: ordinals[index] ?? 0 }))
    .toSorted((a, b) => a.order - b.order)
    .map((entry) => entry.item);
}

/** 规范化单条金标证据：固定键集合 + 可选字段显式 `null`（丢弃 `ordinal` 等元数据）。 */
export function normalizeGoldEvidenceForHash(evidence: GoldEvidence): DatasetHashGoldEvidence {
  return {
    handoutVersionId: evidence.handoutVersionId,
    contentHash: evidence.contentHash,
    page: evidence.page ?? null,
    pageUnavailableReason: evidence.pageUnavailableReason ?? null,
    charStart: evidence.charStart,
    charEnd: evidence.charEnd,
    quote: evidence.quote,
    headingPath:
      evidence.headingPath === null || evidence.headingPath === undefined
        ? null
        : [...evidence.headingPath],
    keyPoint: evidence.keyPoint ?? null,
  };
}

/** 规范化标签对象（`labels` / `finalLabels`）：`goldEvidence` 条目可选字段显式 `null`。 */
export function normalizeLabelsForHash(labels: AnnotationLabels): AnnotationLabels {
  return {
    referenceAnswer: labels.referenceAnswer,
    goldEvidence: orderedGoldEvidence(labels.goldEvidence).map(normalizeGoldEvidenceForHash),
    questionType: labels.questionType,
  };
}

/**
 * 规范化题项用于哈希：可选字段显式 `null`，固定键集合，不含 `itemOrder`；
 * `goldEvidence` 按 `ordinal`（如有）升序。
 */
export function normalizeItemForHash(item: EvalItemInput | EvalItem): DatasetHashItem {
  return {
    itemId: item.itemId,
    handoutVersionId: item.handoutVersionId,
    question: item.question,
    questionType: item.questionType,
    referenceAnswer: item.referenceAnswer,
    goldEvidence: orderedGoldEvidence(item.goldEvidence).map(normalizeGoldEvidenceForHash),
  };
}

/**
 * 按 `itemOrder` 升序排列题项（缺省用原数组下标 +1 作为回退顺序）；排序稳定。
 * 返回与输入同长度的新数组（不修改原数组）。
 */
export function orderItemsForHash<T extends { itemOrder?: number | null }>(
  items: readonly T[],
): T[] {
  return items
    .map((item, index) => ({ item, order: item.itemOrder ?? index + 1 }))
    .toSorted((a, b) => a.order - b.order)
    .map((entry) => entry.item);
}

/**
 * 规范化标注分组：组按 `itemId` 码点序排序，组内 annotation 按 `annotatorId` 排序，
 * `note` 显式 `null`，`labels` 规范化。
 */
export function normalizeAnnotationGroupsForDigest(
  groups: readonly DatasetHashAnnotationGroupInput[],
): DatasetHashAnnotationGroup[] {
  return groups
    .map((group) => ({
      itemId: group.itemId,
      annotations: group.annotations
        .map((annotation) => ({
          annotatorId: annotation.annotatorId,
          labels: normalizeLabelsForHash(annotation.labels),
          note: annotation.note ?? null,
        }))
        .toSorted((a, b) => compareCodePoints(a.annotatorId, b.annotatorId)),
    }))
    .toSorted((a, b) => compareCodePoints(a.itemId, b.itemId));
}

/** 计算评测集标注摘要 `annotationDigest`（分组按 `itemId`、组内按 `annotatorId` 码点序排序）。 */
export function computeAnnotationDigest(
  groups: readonly DatasetHashAnnotationGroupInput[],
): string {
  return sha256Hex(canonicalJson(normalizeAnnotationGroupsForDigest(groups)));
}

/** 规范化最终裁决：`finalLabels` 规范化；不含 `adjudicatedAt` / id。 */
export function normalizeAdjudicationForDigest(
  adjudication: DatasetHashAdjudication,
): DatasetHashAdjudication {
  return {
    adjudicatorId: adjudication.adjudicatorId,
    finalLabels: normalizeLabelsForHash(adjudication.finalLabels),
    disputedFields: [...adjudication.disputedFields],
    disputeNote: adjudication.disputeNote,
  };
}

/**
 * 规范化裁决分组：组按 `itemId` 码点序排序；无裁决的题项 `adjudication: null`。
 */
export function normalizeAdjudicationGroupsForDigest(
  groups: readonly DatasetHashAdjudicationGroup[],
): DatasetHashAdjudicationGroup[] {
  return groups
    .map((group) => ({
      itemId: group.itemId,
      adjudication:
        group.adjudication === null ? null : normalizeAdjudicationForDigest(group.adjudication),
    }))
    .toSorted((a, b) => compareCodePoints(a.itemId, b.itemId));
}

/** 计算评测集裁决摘要 `adjudicationDigest`（分组按 `itemId` 码点序排序）。 */
export function computeAdjudicationDigest(groups: readonly DatasetHashAdjudicationGroup[]): string {
  return sha256Hex(canonicalJson(normalizeAdjudicationGroupsForDigest(groups)));
}

/**
 * 计算评测集版本 `contentHash`（64 位小写 hex）。
 * 相同内容重复计算逐字节一致；任一最终标签 / 金标证据 / 标注内容 / 题项顺序变化 → 不同。
 */
export function computeDatasetContentHash(input: DatasetContentForHashInput): string {
  const preimage = {
    schemaVersion: input.schemaVersion,
    items: orderItemsForHash(input.items).map(normalizeItemForHash),
    annotationDigest: computeAnnotationDigest(input.annotationGroups),
    adjudicationDigest: computeAdjudicationDigest(input.adjudicationGroups),
  };
  return sha256Hex(canonicalJson(preimage));
}
