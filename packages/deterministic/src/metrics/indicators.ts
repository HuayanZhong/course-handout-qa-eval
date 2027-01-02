/**
 * 9 项评测指标点估计与样本量（模块 4，REQ-M4-001 F-13 / AC-14 / AC-15 / AC-28）。
 *
 * 9 项指标（8 项核心 + `partially_supported_rate`）：
 * `citation_precision`、`citation_recall`、`citation_f1`、`support_rate`、`unsupported_citation_rate`、
 * `partially_supported_rate`、`retrieval_hit_rate`、`mrr`、`answer_faithfulness`。
 *
 * - 输入 `items` 为**成功评测题项**（失败题项不进任何分母）；先按 `(itemOrder, itemId)` 规范化排序；
 * - 池化（微平均）/ 题项均值口径与 F-13 表一致；分母为 0 时点估计为 `null`（不返回 0 / NaN）；
 * - 同时输出逐指标「贡献题项簇」`clusters`（供 `bootstrapCi` 按题项簇重采样重池化）。
 *
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

import {
  EVALUATION_METRIC_IDS,
  type EvaluationMetricId,
  type SupportLevel,
} from "@handout/contracts";

import { compareCodePoints } from "../text/code-point.ts";
import { aggregateFaithfulness } from "./faithfulness.ts";

export type { EvaluationMetricId };

/** 9 项指标标识（与契约 `EVALUATION_METRIC_IDS` 同源、顺序一致）。 */
export const METRIC_IDS = EVALUATION_METRIC_IDS;

export interface MetricCitationPairInput {
  citationPairIndex: number;
  goldHit: boolean;
  coveredAnchorIndices: readonly number[];
  resolvedSupportLevel: SupportLevel;
}

export interface MetricAssertionInput {
  assertionIndex: number;
  grounded: boolean;
}

export interface MetricItemInput {
  itemId: string;
  itemOrder: number;
  citationPairs: readonly MetricCitationPairInput[];
  /** `G_i`：金标证据锚点总数。 */
  goldAnchorCount: number;
  /** `GChunk_i`：金标片段集合。 */
  goldChunkIds: readonly string[];
  /** 重放问答记录 top-K 检索结果片段 ID（按名次升序，已截断到 topK）。 */
  topKChunkIds: readonly string[];
  /** `Q_i`：`answered` 题项去重断言集合；非 `answered` 题项为空。 */
  assertions: readonly MetricAssertionInput[];
}

export interface MetricPointEstimate {
  value: number | null;
  sampleSizeItems: number;
  sampleSizeUnits: number;
}

export interface PooledMetricCluster {
  kind: "pooled";
  itemId: string;
  itemOrder: number;
  numerator: number;
  denominator: number;
}

export interface MeanMetricCluster {
  kind: "mean";
  itemId: string;
  itemOrder: number;
  value: number;
}

export interface F1MetricCluster {
  kind: "f1";
  itemId: string;
  itemOrder: number;
  precisionNumerator: number;
  precisionDenominator: number;
  recallNumerator: number;
  recallDenominator: number;
}

export type MetricCluster = PooledMetricCluster | MeanMetricCluster | F1MetricCluster;

export interface MetricComputation {
  metricId: EvaluationMetricId;
  point: MetricPointEstimate;
  /** 贡献该指标的题项簇（按 `(itemOrder, itemId)` 排序）。 */
  clusters: MetricCluster[];
}

export type MetricComputations = Record<EvaluationMetricId, MetricComputation>;
export type ComputedMetrics = Record<EvaluationMetricId, MetricPointEstimate>;

/** 题项规范化排序比较器：`(itemOrder, itemId)` 升序（码点序）。 */
export function compareMetricItems(
  left: { readonly itemOrder: number; readonly itemId: string },
  right: { readonly itemOrder: number; readonly itemId: string },
): number {
  if (left.itemOrder !== right.itemOrder) {
    return left.itemOrder - right.itemOrder;
  }
  return compareCodePoints(left.itemId, right.itemId);
}

interface ItemBreakdown {
  item: MetricItemInput;
  pairCount: number;
  goldHitCount: number;
  coveredAnchorCount: number;
  supportCounts: Record<SupportLevel, number>;
  assertionCount: number;
  groundedAssertionCount: number;
  reciprocalRank: number;
}

function summarizeItem(item: MetricItemInput): ItemBreakdown {
  const pairCount = item.citationPairs.length;
  let goldHitCount = 0;
  const supportCounts: Record<SupportLevel, number> = {
    fully_supported: 0,
    partially_supported: 0,
    not_supported: 0,
  };
  const coveredAnchorSet = new Set<number>();
  for (const pair of item.citationPairs) {
    if (pair.goldHit) {
      goldHitCount += 1;
    }
    supportCounts[pair.resolvedSupportLevel] += 1;
    for (const anchorIndex of pair.coveredAnchorIndices) {
      if (anchorIndex >= 0 && anchorIndex < item.goldAnchorCount) {
        coveredAnchorSet.add(anchorIndex);
      }
    }
  }

  const { assertionCount, groundedCount: groundedAssertionCount } = aggregateFaithfulness(
    item.assertions,
  );

  const goldChunkSet = new Set(item.goldChunkIds);
  let rank: number | null = null;
  for (let index = 0; index < item.topKChunkIds.length; index += 1) {
    const chunkId = item.topKChunkIds[index];
    if (chunkId !== undefined && goldChunkSet.has(chunkId)) {
      rank = index + 1;
      break;
    }
  }

  return {
    item,
    pairCount,
    goldHitCount,
    coveredAnchorCount: coveredAnchorSet.size,
    supportCounts,
    assertionCount,
    groundedAssertionCount,
    reciprocalRank: rank === null ? 0 : 1 / rank,
  };
}

/** 池化值：`numerator / denominator`；分母 0 返回 `null`。 */
export function pooledValue(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}

/** 题项均值：`sum / count`；count 为 0 返回 `null`。 */
export function meanValue(sum: number, count: number): number | null {
  return count === 0 ? null : sum / count;
}

/** 由 P / R 计算 F1：两者和为 0 → 0（不产生 NaN）。 */
export function f1FromRatios(precision: number, recall: number): number {
  if (precision + recall === 0) {
    return 0;
  }
  return (2 * precision * recall) / (precision + recall);
}

/** 引用 F1：任一比例分母 0 → `null`；两者均非空且和为 0 → 0。 */
export function f1FromCounts(
  precisionNumerator: number,
  precisionDenominator: number,
  recallNumerator: number,
  recallDenominator: number,
): number | null {
  const precision = pooledValue(precisionNumerator, precisionDenominator);
  const recall = pooledValue(recallNumerator, recallDenominator);
  if (precision === null || recall === null) {
    return null;
  }
  return f1FromRatios(precision, recall);
}

function pooledResult(clusters: readonly PooledMetricCluster[]): MetricPointEstimate {
  let numerator = 0;
  let denominator = 0;
  for (const cluster of clusters) {
    numerator += cluster.numerator;
    denominator += cluster.denominator;
  }
  return {
    value: pooledValue(numerator, denominator),
    sampleSizeItems: clusters.length,
    sampleSizeUnits: denominator,
  };
}

function meanResult(clusters: readonly MeanMetricCluster[]): MetricPointEstimate {
  let sum = 0;
  for (const cluster of clusters) {
    sum += cluster.value;
  }
  return {
    value: meanValue(sum, clusters.length),
    sampleSizeItems: clusters.length,
    sampleSizeUnits: clusters.length,
  };
}

function f1Result(clusters: readonly F1MetricCluster[]): MetricPointEstimate {
  let precisionNumerator = 0;
  let precisionDenominator = 0;
  let recallNumerator = 0;
  let recallDenominator = 0;
  for (const cluster of clusters) {
    precisionNumerator += cluster.precisionNumerator;
    precisionDenominator += cluster.precisionDenominator;
    recallNumerator += cluster.recallNumerator;
    recallDenominator += cluster.recallDenominator;
  }
  return {
    value: f1FromCounts(
      precisionNumerator,
      precisionDenominator,
      recallNumerator,
      recallDenominator,
    ),
    sampleSizeItems: clusters.length,
    sampleSizeUnits: precisionDenominator + recallDenominator,
  };
}

function supportRateClusters(
  breakdowns: readonly ItemBreakdown[],
  level: SupportLevel,
): PooledMetricCluster[] {
  const clusters: PooledMetricCluster[] = [];
  for (const breakdown of breakdowns) {
    if (breakdown.pairCount === 0) {
      continue;
    }
    clusters.push({
      kind: "pooled",
      itemId: breakdown.item.itemId,
      itemOrder: breakdown.item.itemOrder,
      numerator: breakdown.supportCounts[level],
      denominator: breakdown.pairCount,
    });
  }
  return clusters;
}

/**
 * 计算 9 项指标点估计、样本量与逐指标贡献题项簇（AC-14 / AC-15）。
 */
export function computeMetricComputations(items: readonly MetricItemInput[]): MetricComputations {
  const sortedItems = items.toSorted(compareMetricItems);
  const breakdowns = sortedItems.map(summarizeItem);

  const precisionClusters: PooledMetricCluster[] = [];
  const recallClusters: PooledMetricCluster[] = [];
  const f1Clusters: F1MetricCluster[] = [];
  const hitClusters: MeanMetricCluster[] = [];
  const mrrClusters: MeanMetricCluster[] = [];
  const faithfulnessClusters: PooledMetricCluster[] = [];

  for (const breakdown of breakdowns) {
    const { item } = breakdown;
    if (breakdown.pairCount > 0) {
      precisionClusters.push({
        kind: "pooled",
        itemId: item.itemId,
        itemOrder: item.itemOrder,
        numerator: breakdown.goldHitCount,
        denominator: breakdown.pairCount,
      });
    }
    if (item.goldAnchorCount > 0) {
      recallClusters.push({
        kind: "pooled",
        itemId: item.itemId,
        itemOrder: item.itemOrder,
        numerator: breakdown.coveredAnchorCount,
        denominator: item.goldAnchorCount,
      });
      hitClusters.push({
        kind: "mean",
        itemId: item.itemId,
        itemOrder: item.itemOrder,
        value: breakdown.reciprocalRank > 0 ? 1 : 0,
      });
      mrrClusters.push({
        kind: "mean",
        itemId: item.itemId,
        itemOrder: item.itemOrder,
        value: breakdown.reciprocalRank,
      });
    }
    if (breakdown.pairCount > 0 || item.goldAnchorCount > 0) {
      f1Clusters.push({
        kind: "f1",
        itemId: item.itemId,
        itemOrder: item.itemOrder,
        precisionNumerator: breakdown.goldHitCount,
        precisionDenominator: breakdown.pairCount,
        recallNumerator: breakdown.coveredAnchorCount,
        recallDenominator: item.goldAnchorCount,
      });
    }
    if (breakdown.assertionCount > 0) {
      faithfulnessClusters.push({
        kind: "pooled",
        itemId: item.itemId,
        itemOrder: item.itemOrder,
        numerator: breakdown.groundedAssertionCount,
        denominator: breakdown.assertionCount,
      });
    }
  }

  const supportClusters = supportRateClusters(breakdowns, "fully_supported");
  const unsupportedClusters = supportRateClusters(breakdowns, "not_supported");
  const partiallySupportedClusters = supportRateClusters(breakdowns, "partially_supported");

  const computations: MetricComputation[] = [
    {
      metricId: "citation_precision",
      point: pooledResult(precisionClusters),
      clusters: precisionClusters,
    },
    {
      metricId: "citation_recall",
      point: pooledResult(recallClusters),
      clusters: recallClusters,
    },
    { metricId: "citation_f1", point: f1Result(f1Clusters), clusters: f1Clusters },
    { metricId: "support_rate", point: pooledResult(supportClusters), clusters: supportClusters },
    {
      metricId: "unsupported_citation_rate",
      point: pooledResult(unsupportedClusters),
      clusters: unsupportedClusters,
    },
    {
      metricId: "partially_supported_rate",
      point: pooledResult(partiallySupportedClusters),
      clusters: partiallySupportedClusters,
    },
    {
      metricId: "retrieval_hit_rate",
      point: meanResult(hitClusters),
      clusters: hitClusters,
    },
    { metricId: "mrr", point: meanResult(mrrClusters), clusters: mrrClusters },
    {
      metricId: "answer_faithfulness",
      point: pooledResult(faithfulnessClusters),
      clusters: faithfulnessClusters,
    },
  ];

  const result = {} as MetricComputations;
  for (const computation of computations) {
    result[computation.metricId] = computation;
  }
  return result;
}

/** 计算 9 项指标点估计与样本量（便捷入口）。 */
export function computeMetrics(items: readonly MetricItemInput[]): ComputedMetrics {
  const computations = computeMetricComputations(items);
  const result = {} as ComputedMetrics;
  for (const metricId of METRIC_IDS) {
    result[metricId] = computations[metricId].point;
  }
  return result;
}
