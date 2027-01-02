/**
 * 页眉页脚候选 `headerFooterRuleVersion = v1` 与删除预览（纯确定性，不做任何静默删除）。
 *
 * `v1` 确定性规则（跨页重复文本 + 页边位置阈值，阈值见 `HEADER_FOOTER_RULE_V1`）：
 * - 段落出现页 = 该段 `pageStart`（无页码段落不参与候选）；
 * - 页边位置 = 某页上按阅读顺序首段或末段（`edgeParagraphWindow = 1`）；
 * - 规范化文本（段落 `text`，已规范化）相同且在不同页上均存在页边出现、出现页数 ≥ `minDistinctPages`（2）
 *   时成为候选分组；分组的 `paragraphIds` 只包含页边出现，普通正文中同文段落不会被纳入候选集合；
 * - 分组按首次出现（DFS 阅读顺序）排序；`groupKey = hf-v1-repeated-<sha256(text) 前 12 hex>`；
 * - `normalizedTextPreview` / `textPreview` 截断到 ≤80 字符（同时 ≤80 UTF-16 code unit，满足契约 `max(80)`）。
 *
 * 说明：`ExtractedBlock` 契约当前无 DOCX 页眉 / 页脚来源 / PPTX 母版占位符标记字段，故 v1 仅产出
 * `repeated_across_pages` 分组；待解析层与契约补齐来源标记后再启用另两种 reason（需升版并复核）。
 */

import { SCHEMA_VERSION } from "@handout/contracts";

import { HEADER_FOOTER_RULE_V1, HEADER_FOOTER_RULE_VERSION } from "../config/structure.ts";
import { sha256Hex } from "./content-hash.ts";
import { truncatePreview } from "./preview-text.ts";
import type {
  DeletePreviewResult,
  HeaderFooterCandidateGroup,
  ListHeaderFooterCandidatesResult,
  NormalizedParagraph,
  NormalizedParagraphSequence,
} from "./types.ts";

export type HeaderFooterCandidatesResult = ListHeaderFooterCandidatesResult;

export interface ResolvedHeaderFooterCandidates {
  ruleVersion: string;
  /** 候选段落节点 ID（按阅读顺序）。 */
  paragraphIds: string[];
  /** 段落节点 ID → 所属分组 groupKey。 */
  groupByParagraphId: Map<string, string>;
  groups: HeaderFooterCandidateGroup[];
}

function computeEdgeParagraphIds(sequence: NormalizedParagraphSequence): Set<string> {
  const paragraphsByPage = new Map<number, string[]>();
  for (const paragraph of sequence.paragraphs) {
    if (paragraph.pageStart === null) {
      continue;
    }
    const page = paragraph.pageStart;
    const list = paragraphsByPage.get(page);
    if (list === undefined) {
      paragraphsByPage.set(page, [paragraph.nodeId]);
    } else {
      list.push(paragraph.nodeId);
    }
  }
  const window = HEADER_FOOTER_RULE_V1.edgeParagraphWindow;
  const edge = new Set<string>();
  for (const paragraphIds of paragraphsByPage.values()) {
    for (let offset = 0; offset < Math.min(window, paragraphIds.length); offset += 1) {
      const first = paragraphIds[offset];
      const last = paragraphIds[paragraphIds.length - 1 - offset];
      if (first !== undefined) {
        edge.add(first);
      }
      if (last !== undefined) {
        edge.add(last);
      }
    }
  }
  return edge;
}

/** 解析当前页眉页脚候选分组（P0 删除校验 / 批量删除与 P1 自动候选共用）。 */
export function resolveHeaderFooterCandidates(
  sequence: NormalizedParagraphSequence,
): ResolvedHeaderFooterCandidates {
  const edgeIds = computeEdgeParagraphIds(sequence);
  const groupsByText = new Map<string, { paragraph: NormalizedParagraph; page: number }[]>();
  for (const paragraph of sequence.paragraphs) {
    if (!edgeIds.has(paragraph.nodeId) || paragraph.pageStart === null) {
      continue;
    }
    const page = paragraph.pageStart;
    const existing = groupsByText.get(paragraph.text);
    if (existing === undefined) {
      groupsByText.set(paragraph.text, [{ paragraph, page }]);
    } else {
      existing.push({ paragraph, page });
    }
  }

  const groups: HeaderFooterCandidateGroup[] = [];
  const groupByParagraphId = new Map<string, string>();
  for (const [text, occurrences] of groupsByText) {
    const distinctPages = [...new Set(occurrences.map((item) => item.page))].toSorted(
      (left, right) => left - right,
    );
    if (distinctPages.length < HEADER_FOOTER_RULE_V1.minDistinctPages) {
      continue;
    }
    const groupKey = `hf-${HEADER_FOOTER_RULE_VERSION}-repeated-${sha256Hex(text).slice(0, 12)}`;
    const groupParagraphIds = occurrences.map((item) => item.paragraph.nodeId);
    groups.push({
      groupKey,
      normalizedTextPreview: truncatePreview(text, HEADER_FOOTER_RULE_V1.previewMaxCodePoints),
      paragraphIds: groupParagraphIds,
      pages: distinctPages,
      reason: "repeated_across_pages",
      ruleVersion: HEADER_FOOTER_RULE_VERSION,
    });
    for (const nodeId of groupParagraphIds) {
      groupByParagraphId.set(nodeId, groupKey);
    }
  }
  const paragraphIds = sequence.paragraphs
    .filter((paragraph) => groupByParagraphId.has(paragraph.nodeId))
    .map((paragraph) => paragraph.nodeId);
  return {
    ruleVersion: HEADER_FOOTER_RULE_VERSION,
    paragraphIds,
    groupByParagraphId,
    groups,
  };
}

/** 候选分组列表（P1 `structure:getHeaderFooterCandidates` 与 P0 删除校验共用）。 */
export function listHeaderFooterCandidates(input: {
  sequence: NormalizedParagraphSequence;
}): HeaderFooterCandidatesResult {
  const resolved = resolveHeaderFooterCandidates(input.sequence);
  return {
    schemaVersion: SCHEMA_VERSION,
    ruleVersion: resolved.ruleVersion,
    groups: resolved.groups,
  };
}

export interface PreviewDeleteInput {
  sequence: NormalizedParagraphSequence;
  mode: "selected" | "repeated_text";
  nodeIds?: readonly string[];
}

/**
 * 删除预览（无副作用、只读）：返回命中段落摘要与预计影响条数；无命中返回空 `hits` 与 0（非错误）。
 * 入参层已由 IPC schema 拦截 `selected` 缺 / 空 `nodeIds` 与 `repeated_text` 显式空数组。
 */
export function previewDeleteStructure(input: PreviewDeleteInput): DeletePreviewResult {
  const resolved = resolveHeaderFooterCandidates(input.sequence);
  const candidateSet = new Set(resolved.paragraphIds);
  const requested = input.nodeIds === undefined ? null : new Set(input.nodeIds);
  const hits: DeletePreviewResult["hits"] = [];
  for (const paragraph of input.sequence.paragraphs) {
    const selected =
      requested === null
        ? input.mode === "repeated_text" && candidateSet.has(paragraph.nodeId)
        : requested.has(paragraph.nodeId);
    if (!selected) {
      continue;
    }
    hits.push({
      paragraphId: paragraph.nodeId,
      page: paragraph.pageStart ?? 1,
      textPreview: truncatePreview(paragraph.text, HEADER_FOOTER_RULE_V1.previewMaxCodePoints),
      isHeaderFooterCandidate: candidateSet.has(paragraph.nodeId),
      groupKey: resolved.groupByParagraphId.get(paragraph.nodeId) ?? null,
    });
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    handoutVersionId: input.sequence.handoutVersionId,
    ruleVersion: resolved.ruleVersion,
    hits,
    estimatedAffectedCount: hits.length,
  };
}
