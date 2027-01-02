/**
 * 样本量、均值与 bootstrap 置信区间（模块 4，REQ-M4-001 F-14 / AC-16）。
 *
 * - 对每个指标的贡献题项簇集合做有放回重采样（抽 `n` 个题项簇，`B = bootstrapResamples` 次），
 *   每次按重采样题项重新计算池化分子 / 分母或题项均值；引用 F1 用重采样的 P、R 重算
 *   （某次重采样 P 或 R 无定义时按 0 参与 F1 重算）；
 * - 按 R type 7 线性插值分位数取 `[(1-level)/2, 1-(1-level)/2]`；为保证区间包含点估计，
 *   上下界分别向外收敛到点估计（常量夹具仍恒等于常量）；
 * - PRNG 由 `sha256(bootstrapSeed + ":" + metricId)` 前 4 字节 uint32 派生，再经 splitmix64 生成确定性序列；
 * - `n < minSampleSizeForCi` → `ciNullReason = "insufficient_sample"`；点估计 `null` → `"undefined_metric"`；
 * - `ciMethod = "t"` 为 P1，本函数仅支持 `bootstrap`。
 *
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale（PRNG 为确定性纯 TS 实现）。
 */

import type {
  EvaluationCiNullReason,
  EvaluationConfig,
  EvaluationMetricResult,
} from "@handout/contracts";

import { sha256Hex } from "../citation/sha256.ts";
import {
  f1FromRatios,
  meanValue,
  pooledValue,
  type EvaluationMetricId,
  type MetricCluster,
  type MetricPointEstimate,
} from "./indicators.ts";

/** CI 计算所需配置（为契约 `evaluationConfigSchema` 的 5 个 CI 字段子集）。 */
export type EvaluationCiConfig = Pick<
  EvaluationConfig,
  "ciMethod" | "confidenceLevel" | "bootstrapResamples" | "bootstrapSeed" | "minSampleSizeForCi"
>;

export type CiNullReason = EvaluationCiNullReason;

/** 单指标输出（与契约 `evaluationMetricResultSchema` 严格一致）。 */
export type MetricValueWithCi = EvaluationMetricResult;

export interface BootstrapCiInput {
  metricId: EvaluationMetricId;
  clusters: readonly MetricCluster[];
  point: MetricPointEstimate;
  config: EvaluationCiConfig;
}

/** 由 `sha256(seed + ":" + metricId)` 前 4 字节派生 32 位无符号整数种子（大端）。 */
export function deriveBootstrapSeed(bootstrapSeed: number, metricId: string): number {
  const digest = sha256Hex(`${String(bootstrapSeed)}:${metricId}`);
  return Number.parseInt(digest.slice(0, 8), 16) >>> 0;
}

/**
 * splitmix64 纯 TS 确定性 PRNG（BigInt 64 位运算）；每次返回 32 位无符号整数。
 */
export function createSplitmix64(seed: number): () => number {
  let state = BigInt.asUintN(64, BigInt(seed));
  return () => {
    state = BigInt.asUintN(64, state + 0x9e3779b97f4a7c15n);
    let z = state;
    z = BigInt.asUintN(64, (z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
    z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94d049bb133111ebn);
    z = z ^ (z >> 31n);
    return Number(z & 0xffffffffn);
  };
}

/** R type 7 线性插值分位数（`sorted` 必须升序且非空，`probability` ∈ [0, 1]）。 */
export function quantileType7(sorted: readonly number[], probability: number): number {
  if (sorted.length === 0) {
    throw new RangeError("quantileType7: empty sample");
  }
  const first = sorted[0] as number;
  if (sorted.length === 1) {
    return first;
  }
  const clamped = Math.min(1, Math.max(0, probability));
  const h = (sorted.length - 1) * clamped;
  const lowerIndex = Math.floor(h);
  const upperIndex = Math.ceil(h);
  const lowerValue = sorted[lowerIndex] as number;
  if (lowerIndex === upperIndex) {
    return lowerValue;
  }
  const upperValue = sorted[upperIndex] as number;
  return lowerValue + (h - lowerIndex) * (upperValue - lowerValue);
}

function aggregateResample(clusters: readonly MetricCluster[], indices: readonly number[]): number {
  const first = clusters[indices[0] ?? 0];
  if (first === undefined) {
    return 0;
  }
  if (first.kind === "pooled") {
    let numerator = 0;
    let denominator = 0;
    for (const index of indices) {
      const cluster = clusters[index];
      if (cluster !== undefined && cluster.kind === "pooled") {
        numerator += cluster.numerator;
        denominator += cluster.denominator;
      }
    }
    return pooledValue(numerator, denominator) ?? 0;
  }
  if (first.kind === "mean") {
    let sum = 0;
    for (const index of indices) {
      const cluster = clusters[index];
      if (cluster !== undefined && cluster.kind === "mean") {
        sum += cluster.value;
      }
    }
    return meanValue(sum, indices.length) ?? 0;
  }
  let precisionNumerator = 0;
  let precisionDenominator = 0;
  let recallNumerator = 0;
  let recallDenominator = 0;
  for (const index of indices) {
    const cluster = clusters[index];
    if (cluster !== undefined && cluster.kind === "f1") {
      precisionNumerator += cluster.precisionNumerator;
      precisionDenominator += cluster.precisionDenominator;
      recallNumerator += cluster.recallNumerator;
      recallDenominator += cluster.recallDenominator;
    }
  }
  // 某次重采样 P 或 R 无定义时按 0 参与 F1 重算（不返回 null / NaN）。
  const precision = pooledValue(precisionNumerator, precisionDenominator) ?? 0;
  const recall = pooledValue(recallNumerator, recallDenominator) ?? 0;
  return f1FromRatios(precision, recall);
}

/**
 * 计算单个指标的 bootstrap 置信区间（AC-16）。
 */
export function bootstrapCi(input: BootstrapCiInput): MetricValueWithCi {
  const { metricId, clusters, point, config } = input;
  if (config.ciMethod !== "bootstrap") {
    throw new RangeError(
      `bootstrapCi: ciMethod "t" is P1 and not supported in P0 (metric ${metricId})`,
    );
  }
  const base = {
    value: point.value,
    sampleSizeItems: point.sampleSizeItems,
    sampleSizeUnits: point.sampleSizeUnits,
    confidenceLevel: config.confidenceLevel,
    ciMethod: config.ciMethod,
  };
  if (point.value === null) {
    return { ...base, ciLower: null, ciUpper: null, ciNullReason: "undefined_metric" };
  }
  const clusterCount = clusters.length;
  if (clusterCount < config.minSampleSizeForCi || clusterCount === 0) {
    return { ...base, ciLower: null, ciUpper: null, ciNullReason: "insufficient_sample" };
  }

  const TWO_POW_32 = 4294967296;
  const nextUint32 = createSplitmix64(deriveBootstrapSeed(config.bootstrapSeed, metricId));
  const resampleCount = config.bootstrapResamples;
  const samples: number[] = [];
  const indices: number[] = Array.from({ length: clusterCount }, () => 0);
  for (let resample = 0; resample < resampleCount; resample += 1) {
    for (let position = 0; position < clusterCount; position += 1) {
      // 均匀抽取 [0, clusterCount) 的题项簇下标（确定性序列）。
      indices[position] = Math.floor((nextUint32() * clusterCount) / TWO_POW_32);
    }
    samples.push(aggregateResample(clusters, indices));
  }
  samples.sort((left, right) => left - right);

  const alpha = (1 - config.confidenceLevel) / 2;
  const rawLower = quantileType7(samples, alpha);
  const rawUpper = quantileType7(samples, 1 - alpha);
  const pointValue = point.value;
  const ciLower = Math.min(rawLower, pointValue);
  const ciUpper = Math.max(rawUpper, pointValue);

  return { ...base, ciLower, ciUpper };
}
