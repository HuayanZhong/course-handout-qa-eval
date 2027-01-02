/**
 * 金标证据原文位置锚点完整性校验（FOMA-36 v3.1 §2.1 / F-05 / AC-07，纯确定性、零 I/O）。
 *
 * 仅做**锚点数据完整性**：`handoutVersionId` 一致且已同步、`contentHash = normalizedBodyDigest =
 * sha256(utf8(normalizedBodyText))`、码点区间 `[charStart, charEnd)` 合法且切片与 `quote` 逐字一致、
 * `page` 在范围内并与段落页码映射一致（`page=null` 时须带 `pageUnavailableReason=GOLD_EVIDENCE_PAGE_UNAVAILABLE_REASON`）、
 * 可选 `headingPath` 可在结构树根到节点标题路径定位。
 *
 * **不含**金标 → 片段的映射辅助（唯一实现归 M4 `@handout/deterministic/src/metrics/gold-mapping.ts`）；
 * 不改写金标证据、不自动绑定片段编号。
 */

import {
  GOLD_EVIDENCE_PAGE_UNAVAILABLE_REASON,
  type NormalizedParagraph,
  type StructureTree,
} from "@handout/contracts";

import { codePointLength, sliceByCodePoint } from "../text/code-point.ts";
import { computeNormalizedBodyDigest } from "../split/stale.ts";

export const GOLD_EVIDENCE_ANCHOR_REASON_CODES = [
  "HANDOUT_VERSION_NOT_FOUND",
  "HANDOUT_NOT_SYNCED",
  "CONTENT_HASH_MISMATCH",
  "CHAR_RANGE_INVALID",
  "QUOTE_MISMATCH",
  "PAGE_UNAVAILABLE_REASON_INVALID",
  "PAGE_OUT_OF_RANGE",
  "PAGE_MISMATCH",
  "HEADING_PATH_NOT_FOUND",
] as const;

export type GoldEvidenceAnchorReasonCode = (typeof GOLD_EVIDENCE_ANCHOR_REASON_CODES)[number];

/** 金标证据锚点（校验输入最小形状）。 */
export interface GoldEvidenceAnchorInput {
  handoutVersionId: string;
  contentHash: string;
  page?: number | null;
  pageUnavailableReason?: string | null;
  charStart: number;
  charEnd: number;
  quote: string;
  headingPath?: readonly string[] | null;
  keyPoint?: string | null;
}

/** 讲义版本锚点校验数据源（`HandoutReadPort` 返回快照的确定性最小子集）。 */
export interface GoldEvidenceAnchorSource {
  handoutVersionId: string;
  synced: boolean;
  normalizedBodyText: string;
  /** `sha256(utf8(normalizedBodyText))`（金标证据 `contentHash` 的统一取值）。 */
  normalizedBodyDigest: string;
  totalPages: number;
  paragraphs: readonly NormalizedParagraph[];
  structureTree: StructureTree | null;
}

/** 条目级锚点校验错误项（`itemId` + 1 起始金标序号 + 字段路径 + 原因码；不含正文）。 */
export interface GoldEvidenceAnchorIssue {
  itemId: string;
  ordinal: number;
  path: string;
  reasonCode: GoldEvidenceAnchorReasonCode;
}

/**
 * 结构树中是否存在与 `headingPath` 逐项一致（按节点 `title`）的根到节点路径。
 * 顶层节点 `parentId === tree.rootId`；段落节点 `title === null` 不参与匹配。
 */
export function canLocateHeadingPath(
  tree: StructureTree | null,
  headingPath: readonly string[],
): boolean {
  if (tree === null || headingPath.length === 0) {
    return false;
  }
  const childrenByParent = new Map<string, typeof tree.nodes>();
  for (const node of tree.nodes) {
    const siblings = childrenByParent.get(node.parentId);
    if (siblings === undefined) {
      childrenByParent.set(node.parentId, [node]);
    } else {
      siblings.push(node);
    }
  }
  const search = (parentId: string, depth: number): boolean => {
    const children = childrenByParent.get(parentId) ?? [];
    for (const child of children) {
      if (child.title !== headingPath[depth]) {
        continue;
      }
      if (depth === headingPath.length - 1) {
        return true;
      }
      if (search(child.nodeId, depth + 1)) {
        return true;
      }
    }
    return false;
  };
  return search(tree.rootId, 0);
}

/**
 * 计算 `[charStart, charEnd)` 码点区间覆盖的页码集合（按段落 `pageSegments` 与区间非空交集；
 * 无 `pageSegments` 的段落不贡献页码）。返回升序去重页码。
 */
export function coveringPagesForRange(
  paragraphs: readonly NormalizedParagraph[],
  charStart: number,
  charEnd: number,
): number[] {
  const pages = new Set<number>();
  for (const paragraph of paragraphs) {
    if (paragraph.pageSegments === null) {
      continue;
    }
    for (const segment of paragraph.pageSegments) {
      if (segment.charStart < charEnd && segment.charEnd > charStart) {
        pages.add(segment.page);
      }
    }
  }
  return [...pages].toSorted((a, b) => a - b);
}

/** 校验单条金标证据锚点；返回按字段顺序排列的全部错误项（无错误返回空数组）。 */
export function validateGoldEvidenceAnchor(input: {
  itemId: string;
  ordinal: number;
  evidence: GoldEvidenceAnchorInput;
  source: GoldEvidenceAnchorSource | null;
  /** 预计算的 `source.normalizedBodyText` 摘要（批量校验同一讲义时复用，避免逐条重复哈希）。 */
  expectedNormalizedDigest?: string;
  /** 预计算的 `normalizedBodyText` 码点长度（同上）。 */
  bodyLength?: number;
}): GoldEvidenceAnchorIssue[] {
  const { evidence, source, itemId, ordinal } = input;
  const basePath = `goldEvidence[${ordinal - 1}]`;
  const issues: GoldEvidenceAnchorIssue[] = [];
  const push = (field: string, reasonCode: GoldEvidenceAnchorReasonCode): void => {
    issues.push({ itemId, ordinal, path: `${basePath}.${field}`, reasonCode });
  };

  if (source === null || source.handoutVersionId !== evidence.handoutVersionId) {
    push("handoutVersionId", "HANDOUT_VERSION_NOT_FOUND");
    return issues;
  }
  if (!source.synced) {
    push("handoutVersionId", "HANDOUT_NOT_SYNCED");
  }

  const expectedDigest =
    input.expectedNormalizedDigest ?? computeNormalizedBodyDigest(source.normalizedBodyText);
  if (
    evidence.contentHash !== source.normalizedBodyDigest ||
    source.normalizedBodyDigest !== expectedDigest
  ) {
    push("contentHash", "CONTENT_HASH_MISMATCH");
  }

  const bodyLength = input.bodyLength ?? codePointLength(source.normalizedBodyText);
  const rangeValid =
    Number.isInteger(evidence.charStart) &&
    Number.isInteger(evidence.charEnd) &&
    evidence.charStart >= 0 &&
    evidence.charStart < evidence.charEnd &&
    evidence.charEnd <= bodyLength;
  if (!rangeValid) {
    push("charStart", "CHAR_RANGE_INVALID");
  } else {
    const slice = sliceByCodePoint(source.normalizedBodyText, evidence.charStart, evidence.charEnd);
    if (slice !== evidence.quote) {
      push("quote", "QUOTE_MISMATCH");
    }
  }

  const page = evidence.page ?? null;
  if (page === null) {
    if (evidence.pageUnavailableReason !== GOLD_EVIDENCE_PAGE_UNAVAILABLE_REASON) {
      push("pageUnavailableReason", "PAGE_UNAVAILABLE_REASON_INVALID");
    }
  } else if (
    evidence.pageUnavailableReason !== null &&
    evidence.pageUnavailableReason !== undefined
  ) {
    push("pageUnavailableReason", "PAGE_UNAVAILABLE_REASON_INVALID");
  } else if (!Number.isInteger(page) || page < 1 || page > source.totalPages) {
    push("page", "PAGE_OUT_OF_RANGE");
  } else if (rangeValid) {
    const coveringPages = coveringPagesForRange(
      source.paragraphs,
      evidence.charStart,
      evidence.charEnd,
    );
    if (coveringPages.length === 0 || !coveringPages.includes(page)) {
      push("page", "PAGE_MISMATCH");
    }
  }

  if (evidence.headingPath !== undefined && evidence.headingPath !== null) {
    if (!canLocateHeadingPath(source.structureTree, evidence.headingPath)) {
      push("headingPath", "HEADING_PATH_NOT_FOUND");
    }
  }

  return issues;
}

/** 校验题项全部金标证据锚点（1 起始序号）。 */
export function validateItemGoldEvidenceAnchors(input: {
  itemId: string;
  handoutVersionId: string;
  goldEvidence: readonly GoldEvidenceAnchorInput[];
  source: GoldEvidenceAnchorSource | null;
}): GoldEvidenceAnchorIssue[] {
  const expectedNormalizedDigest =
    input.source === null
      ? undefined
      : computeNormalizedBodyDigest(input.source.normalizedBodyText);
  const bodyLength =
    input.source === null ? undefined : codePointLength(input.source.normalizedBodyText);
  const issues: GoldEvidenceAnchorIssue[] = [];
  input.goldEvidence.forEach((evidence, index) => {
    const ordinal = index + 1;
    if (evidence.handoutVersionId !== input.handoutVersionId) {
      issues.push({
        itemId: input.itemId,
        ordinal,
        path: `goldEvidence[${index}].handoutVersionId`,
        reasonCode: "HANDOUT_VERSION_NOT_FOUND",
      });
      return;
    }
    issues.push(
      ...validateGoldEvidenceAnchor({
        itemId: input.itemId,
        ordinal,
        evidence,
        source: input.source,
        expectedNormalizedDigest,
        bodyLength,
      }),
    );
  });
  return issues;
}
