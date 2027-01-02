/**
 * 金标锚点 → 批次片段 / 引用覆盖的确定性映射（模块 4，REQ-M4-001 F-07 / F-08 / AC-09）。
 *
 * - 金标锚点以 `handoutVersionId` + 页码 + 规范化正文码点区间 `[charStart, charEnd)` + `quote` 锚定，
 *   不含 / 不依赖 `chunkId`；
 * - 金标片段集合 `GChunk_i`：与锚点码点区间有非空交集的同讲义批次片段，按阅读顺序（`orderIndex`）去重；
 * - `mapGoldAnchorsToChunks` 返回 `{ anchors, anchorCount, unmappedAnchorIndices }`，映射项形状与契约
 *   `evaluationGoldAnchorMappingSchema` 一致（`{ anchorIndex, chunkIds, chunkCharRanges }`）；无未映射锚点时
 *   可直接经 `toEvaluationGoldMapping` 转为契约 `evaluationGoldMappingSchema` 对象；
 * - 引用覆盖：复用既有 `locateQuotedText` 在 `citationId` 对应片段内定位 `quotedText`，把 UTF-16 偏移
 *   换算为片段内码点偏移，再换算为规范化全文码点区间 `[chunk.charStart + cpStart, chunk.charStart + cpEnd)`，
 *   与金标锚点区间有非空交集即该引用对覆盖该锚点（gold-hit）；定位失败不命中。
 *
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

import type { EvaluationGoldAnchorMapping, EvaluationGoldMapping } from "@handout/contracts";

import { locateQuotedText } from "../citation/locate.ts";
import { codePointLength, compareCodePoints } from "../text/code-point.ts";

export interface GoldEvidenceAnchor {
  handoutVersionId: string;
  /** 锚点起始页（1 起始，供展示 / 校验；映射本身只用码点区间）。 */
  page: number;
  /** 规范化正文全文 Unicode 码点偏移（左闭右开）。 */
  charStart: number;
  charEnd: number;
  /** 与 `normalizedBodyText[charStart, charEnd)` 逐字一致的原文引文（创建批次时校验）。 */
  quote: string;
}

export interface MappableChunk {
  chunkId: string;
  handoutVersionId: string;
  orderIndex: number;
  /** 片段在规范化正文中的码点起止（左闭右开）。 */
  charStart: number;
  charEnd: number;
  text: string;
}

/** 锚点片段映射（与契约 `evaluationGoldAnchorMappingSchema` 同形）。 */
export type GoldAnchorMapping = EvaluationGoldAnchorMapping;

export interface MapGoldAnchorsInput {
  anchors: readonly GoldEvidenceAnchor[];
  chunks: readonly MappableChunk[];
}

export interface MapGoldAnchorsResult {
  /** 与输入 `anchors` 等长、按 `anchorIndex` 顺序排列的映射；未映射锚点 `chunkIds` 为空。 */
  anchors: GoldAnchorMapping[];
  anchorCount: number;
  /** 映射到 0 个片段的锚点序号（创建批次拒绝 `GOLD_EVIDENCE_UNMAPPED`）。 */
  unmappedAnchorIndices: number[];
}

function compareChunksByReadingOrder(left: MappableChunk, right: MappableChunk): number {
  if (left.orderIndex !== right.orderIndex) {
    return left.orderIndex - right.orderIndex;
  }
  return compareCodePoints(left.chunkId, right.chunkId);
}

/**
 * 把金标锚点映射到批次片段集合 `GChunk_i`（按讲义版本与码点区间求交）。
 */
export function mapGoldAnchorsToChunks(input: MapGoldAnchorsInput): MapGoldAnchorsResult {
  const chunksByHandout = new Map<string, MappableChunk[]>();
  for (const chunk of input.chunks) {
    const list = chunksByHandout.get(chunk.handoutVersionId);
    if (list === undefined) {
      chunksByHandout.set(chunk.handoutVersionId, [chunk]);
    } else {
      list.push(chunk);
    }
  }
  for (const list of chunksByHandout.values()) {
    list.sort(compareChunksByReadingOrder);
  }

  const anchors: GoldAnchorMapping[] = [];
  const unmappedAnchorIndices: number[] = [];
  input.anchors.forEach((anchor, anchorIndex) => {
    const candidates = chunksByHandout.get(anchor.handoutVersionId) ?? [];
    const seenChunkIds = new Set<string>();
    const chunkIds: string[] = [];
    const chunkCharRanges: EvaluationGoldAnchorMapping["chunkCharRanges"] = [];
    for (const chunk of candidates) {
      if (seenChunkIds.has(chunk.chunkId)) {
        continue;
      }
      const intersectStart = Math.max(chunk.charStart, anchor.charStart);
      const intersectEnd = Math.min(chunk.charEnd, anchor.charEnd);
      if (intersectStart < intersectEnd) {
        seenChunkIds.add(chunk.chunkId);
        chunkIds.push(chunk.chunkId);
        chunkCharRanges.push({
          chunkId: chunk.chunkId,
          charStart: intersectStart - chunk.charStart,
          charEnd: intersectEnd - chunk.charStart,
        });
      }
    }
    anchors.push({ anchorIndex, chunkIds, chunkCharRanges });
    if (chunkIds.length === 0) {
      unmappedAnchorIndices.push(anchorIndex);
    }
  });

  return { anchors, anchorCount: input.anchors.length, unmappedAnchorIndices };
}

/**
 * 把无未映射锚点的映射结果转为契约 `EvaluationGoldMapping`（用于 `evaluation_item_result.goldMapping`）。
 * 存在未映射锚点时抛 `RangeError`（创建批次应已拒绝 `GOLD_EVIDENCE_UNMAPPED`）。
 */
export function toEvaluationGoldMapping(result: MapGoldAnchorsResult): EvaluationGoldMapping {
  if (result.unmappedAnchorIndices.length > 0) {
    throw new RangeError(
      `toEvaluationGoldMapping: unmapped anchors [${result.unmappedAnchorIndices.join(", ")}]`,
    );
  }
  return { anchors: result.anchors, anchorCount: result.anchorCount };
}

export interface CitationForGoldCoverage {
  citationId: string;
  quotedText: string;
}

export interface ResolveCitationGoldCoverageInput {
  /** 保留的结论—引用对（顺序即 `citationPairIndex` 0..N-1）。 */
  citations: readonly CitationForGoldCoverage[];
  chunksById: ReadonlyMap<string, MappableChunk>;
  anchors: readonly GoldEvidenceAnchor[];
}

export interface CitationPairGoldCoverage {
  citationPairIndex: number;
  citationId: string;
  located: boolean;
  /** 引用原文在规范化全文中的码点区间（定位失败为 `null`）。 */
  quotedRange: { charStart: number; charEnd: number } | null;
  goldHit: boolean;
  coveredAnchorIndices: number[];
}

export interface ResolveCitationGoldCoverageResult {
  pairResults: CitationPairGoldCoverage[];
}

/**
 * 确定性判定每条保留引用对是否覆盖金标锚点（gold-hit）。
 */
export function resolveCitationGoldCoverage(
  input: ResolveCitationGoldCoverageInput,
): ResolveCitationGoldCoverageResult {
  const anchorsByHandout = new Map<string, { anchor: GoldEvidenceAnchor; anchorIndex: number }[]>();
  input.anchors.forEach((anchor, anchorIndex) => {
    const list = anchorsByHandout.get(anchor.handoutVersionId);
    if (list === undefined) {
      anchorsByHandout.set(anchor.handoutVersionId, [{ anchor, anchorIndex }]);
    } else {
      list.push({ anchor, anchorIndex });
    }
  });

  const pairResults: CitationPairGoldCoverage[] = input.citations.map(
    (citation, citationPairIndex) => {
      const miss = (): CitationPairGoldCoverage => ({
        citationPairIndex,
        citationId: citation.citationId,
        located: false,
        quotedRange: null,
        goldHit: false,
        coveredAnchorIndices: [],
      });
      const chunk = input.chunksById.get(citation.citationId);
      if (chunk === undefined) {
        return miss();
      }
      const located = locateQuotedText({ chunkText: chunk.text, quotedText: citation.quotedText });
      if (!located.found) {
        return miss();
      }
      // locateQuotedText 返回 UTF-16 偏移；换算为片段内码点偏移，再换算为全文码点区间。
      const cpStart = codePointLength(chunk.text.slice(0, located.charStart));
      const cpEnd = codePointLength(chunk.text.slice(0, located.charEnd));
      const fullStart = chunk.charStart + cpStart;
      const fullEnd = chunk.charStart + cpEnd;
      const coveredAnchorIndices: number[] = [];
      for (const { anchor, anchorIndex } of anchorsByHandout.get(chunk.handoutVersionId) ?? []) {
        if (Math.max(fullStart, anchor.charStart) < Math.min(fullEnd, anchor.charEnd)) {
          coveredAnchorIndices.push(anchorIndex);
        }
      }
      coveredAnchorIndices.sort((left, right) => left - right);
      return {
        citationPairIndex,
        citationId: citation.citationId,
        located: true,
        quotedRange: { charStart: fullStart, charEnd: fullEnd },
        goldHit: coveredAnchorIndices.length > 0,
        coveredAnchorIndices,
      };
    },
  );
  return { pairResults };
}
