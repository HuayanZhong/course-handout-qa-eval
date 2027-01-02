/// <reference types="node" />
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  EVALUATION_DEFAULTS,
  bootstrapCi,
  computeMetricComputations,
  createSplitmix64,
  deriveBootstrapSeed,
  quantileType7,
  type EvaluationCiConfig,
  type MetricCluster,
  type MetricItemInput,
} from "../../src/index.ts";

const DEFAULT_CI_CONFIG: EvaluationCiConfig = {
  ciMethod: EVALUATION_DEFAULTS.ciMethod,
  confidenceLevel: EVALUATION_DEFAULTS.confidenceLevel,
  bootstrapResamples: EVALUATION_DEFAULTS.bootstrapResamples,
  bootstrapSeed: EVALUATION_DEFAULTS.bootstrapSeed,
  minSampleSizeForCi: EVALUATION_DEFAULTS.minSampleSizeForCi,
};

function ac14Items(): MetricItemInput[] {
  return [
    {
      itemId: "item-1",
      itemOrder: 1,
      citationPairs: [
        {
          citationPairIndex: 0,
          goldHit: true,
          coveredAnchorIndices: [0],
          resolvedSupportLevel: "fully_supported",
        },
        {
          citationPairIndex: 1,
          goldHit: false,
          coveredAnchorIndices: [],
          resolvedSupportLevel: "not_supported",
        },
      ],
      goldAnchorCount: 2,
      goldChunkIds: ["gchunk-1", "gchunk-2"],
      topKChunkIds: ["other-0", "gchunk-1", "other-1"],
      assertions: [
        { assertionIndex: 0, grounded: true },
        { assertionIndex: 1, grounded: false },
      ],
    },
    {
      itemId: "item-2",
      itemOrder: 2,
      citationPairs: [
        {
          citationPairIndex: 0,
          goldHit: true,
          coveredAnchorIndices: [0],
          resolvedSupportLevel: "partially_supported",
        },
      ],
      goldAnchorCount: 1,
      goldChunkIds: ["gchunk-3"],
      topKChunkIds: ["gchunk-3", "other-2"],
      assertions: [{ assertionIndex: 0, grounded: true }],
    },
    {
      itemId: "item-3",
      itemOrder: 3,
      citationPairs: [],
      goldAnchorCount: 1,
      goldChunkIds: ["gchunk-4"],
      topKChunkIds: [],
      assertions: [],
    },
  ];
}

describe("bootstrap 工具（AC-16）", () => {
  it("deriveBootstrapSeed = sha256(seed + ':' + metricId) 前 4 字节 uint32", () => {
    const digest = createHash("sha256").update("42:citation_precision", "utf8").digest("hex");
    const expected = Number.parseInt(digest.slice(0, 8), 16) >>> 0;
    expect(deriveBootstrapSeed(42, "citation_precision")).toBe(expected);
    expect(deriveBootstrapSeed(42, "citation_precision")).toBe(expected);
    expect(deriveBootstrapSeed(7, "citation_precision")).not.toBe(expected);
    expect(deriveBootstrapSeed(42, "mrr")).not.toBe(expected);
  });

  it("splitmix64 确定性纯 TS 序列（同 seed 一致、不同 seed 不同）", () => {
    const first = createSplitmix64(12345);
    const second = createSplitmix64(12345);
    const other = createSplitmix64(54321);
    const a = Array.from({ length: 8 }, () => first());
    const b = Array.from({ length: 8 }, () => second());
    const c = Array.from({ length: 8 }, () => other());
    expect(b).toEqual(a);
    expect(c).not.toEqual(a);
    for (const value of a) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(4294967296);
    }
  });

  it("R type 7 线性插值分位数", () => {
    const sorted = [1, 2, 3, 4];
    expect(quantileType7(sorted, 0)).toBe(1);
    expect(quantileType7(sorted, 1)).toBe(4);
    expect(quantileType7(sorted, 0.25)).toBeCloseTo(1.75, 12);
    expect(quantileType7(sorted, 0.5)).toBeCloseTo(2.5, 12);
    expect(quantileType7(sorted, 0.1)).toBeCloseTo(1.3, 12);
    expect(quantileType7([9, 9, 9], 0.025)).toBe(9);
    expect(() => quantileType7([], 0.5)).toThrow(RangeError);
  });
});

describe("bootstrapCi（AC-16）", () => {
  it("固定夹具重复计算逐项一致；ciLower ≤ value ≤ ciUpper；confidenceLevel / ciMethod 正确", () => {
    const computations = computeMetricComputations(ac14Items());
    const firstRun: Record<string, unknown> = {};
    const secondRun: Record<string, unknown> = {};
    for (const [metricId, computation] of Object.entries(computations)) {
      const ci = bootstrapCi({
        metricId: metricId as keyof typeof computations,
        clusters: computation.clusters,
        point: computation.point,
        config: DEFAULT_CI_CONFIG,
      });
      firstRun[metricId] = ci;
      expect(ci.ciMethod).toBe("bootstrap");
      expect(ci.confidenceLevel).toBe(0.95);
      expect(ci.value).toBe(computation.point.value);
      expect(ci.sampleSizeItems).toBe(computation.point.sampleSizeItems);
      expect(ci.sampleSizeUnits).toBe(computation.point.sampleSizeUnits);
      expect(ci.ciNullReason).toBeUndefined();
      expect(ci.ciLower).not.toBeNull();
      expect(ci.ciUpper).not.toBeNull();
      if (ci.value === null || ci.ciLower === null || ci.ciUpper === null) {
        throw new Error(`missing CI bounds for ${metricId}`);
      }
      expect(ci.ciLower).toBeLessThanOrEqual(ci.value);
      expect(ci.value).toBeLessThanOrEqual(ci.ciUpper);
      expect(ci.ciLower).toBeGreaterThanOrEqual(0);
      expect(ci.ciUpper).toBeLessThanOrEqual(1);

      const repeat = bootstrapCi({
        metricId: metricId as keyof typeof computations,
        clusters: computation.clusters,
        point: computation.point,
        config: DEFAULT_CI_CONFIG,
      });
      secondRun[metricId] = repeat;
    }
    expect(JSON.stringify(secondRun)).toBe(JSON.stringify(firstRun));
  });

  it("常量夹具 → CI 上下界恒等于该常量（pooled / mean / f1）", () => {
    const pooled: MetricCluster[] = [
      { kind: "pooled", itemId: "i1", itemOrder: 1, numerator: 1, denominator: 2 },
      { kind: "pooled", itemId: "i2", itemOrder: 2, numerator: 2, denominator: 4 },
    ];
    const pooledCi = bootstrapCi({
      metricId: "support_rate",
      clusters: pooled,
      point: { value: 0.5, sampleSizeItems: 2, sampleSizeUnits: 6 },
      config: DEFAULT_CI_CONFIG,
    });
    expect(pooledCi.ciLower).toBe(0.5);
    expect(pooledCi.ciUpper).toBe(0.5);

    const mean: MetricCluster[] = [
      { kind: "mean", itemId: "i1", itemOrder: 1, value: 1 },
      { kind: "mean", itemId: "i2", itemOrder: 2, value: 1 },
      { kind: "mean", itemId: "i3", itemOrder: 3, value: 1 },
    ];
    const meanCi = bootstrapCi({
      metricId: "retrieval_hit_rate",
      clusters: mean,
      point: { value: 1, sampleSizeItems: 3, sampleSizeUnits: 3 },
      config: DEFAULT_CI_CONFIG,
    });
    expect(meanCi.ciLower).toBe(1);
    expect(meanCi.ciUpper).toBe(1);

    const f1: MetricCluster[] = [
      {
        kind: "f1",
        itemId: "i1",
        itemOrder: 1,
        precisionNumerator: 1,
        precisionDenominator: 2,
        recallNumerator: 1,
        recallDenominator: 2,
      },
      {
        kind: "f1",
        itemId: "i2",
        itemOrder: 2,
        precisionNumerator: 2,
        precisionDenominator: 4,
        recallNumerator: 2,
        recallDenominator: 4,
      },
    ];
    const f1Ci = bootstrapCi({
      metricId: "citation_f1",
      clusters: f1,
      point: { value: 0.5, sampleSizeItems: 2, sampleSizeUnits: 8 },
      config: DEFAULT_CI_CONFIG,
    });
    expect(f1Ci.ciLower).toBe(0.5);
    expect(f1Ci.ciUpper).toBe(0.5);
  });

  it("n < minSampleSizeForCi → CI null 且 ciNullReason=insufficient_sample（仍输出点估计与 n）", () => {
    const ci = bootstrapCi({
      metricId: "citation_precision",
      clusters: [{ kind: "pooled", itemId: "i1", itemOrder: 1, numerator: 1, denominator: 2 }],
      point: { value: 0.5, sampleSizeItems: 1, sampleSizeUnits: 2 },
      config: DEFAULT_CI_CONFIG,
    });
    expect(ci).toEqual({
      value: 0.5,
      sampleSizeItems: 1,
      sampleSizeUnits: 2,
      confidenceLevel: 0.95,
      ciMethod: "bootstrap",
      ciLower: null,
      ciUpper: null,
      ciNullReason: "insufficient_sample",
    });
  });

  it("点估计为 null → CI null 且 ciNullReason=undefined_metric", () => {
    const ci = bootstrapCi({
      metricId: "citation_precision",
      clusters: [],
      point: { value: null, sampleSizeItems: 0, sampleSizeUnits: 0 },
      config: DEFAULT_CI_CONFIG,
    });
    expect(ci).toEqual({
      value: null,
      sampleSizeItems: 0,
      sampleSizeUnits: 0,
      confidenceLevel: 0.95,
      ciMethod: "bootstrap",
      ciLower: null,
      ciUpper: null,
      ciNullReason: "undefined_metric",
    });
  });

  it("F1 重采样：某次 P 或 R 无定义按 0 参与重算（不产生 NaN）", () => {
    const items: MetricItemInput[] = [
      {
        itemId: "i-pair",
        itemOrder: 1,
        citationPairs: [
          {
            citationPairIndex: 0,
            goldHit: true,
            coveredAnchorIndices: [0],
            resolvedSupportLevel: "fully_supported",
          },
        ],
        goldAnchorCount: 1,
        goldChunkIds: ["g1"],
        topKChunkIds: ["g1"],
        assertions: [],
      },
      {
        itemId: "i-anchor-only",
        itemOrder: 2,
        citationPairs: [],
        goldAnchorCount: 1,
        goldChunkIds: ["g2"],
        topKChunkIds: ["g2"],
        assertions: [],
      },
    ];
    const computations = computeMetricComputations(items);
    const f1 = computations.citation_f1;
    expect(f1.point.value).toBeCloseTo(2 / 3, 12);
    const ci = bootstrapCi({
      metricId: "citation_f1",
      clusters: f1.clusters,
      point: f1.point,
      config: { ...DEFAULT_CI_CONFIG, bootstrapResamples: 200 },
    });
    expect(ci.ciLower).not.toBeNull();
    expect(ci.ciUpper).not.toBeNull();
    if (ci.value === null || ci.ciLower === null || ci.ciUpper === null) {
      throw new Error("expected F1 CI bounds");
    }
    expect(Number.isFinite(ci.ciLower)).toBe(true);
    expect(Number.isFinite(ci.ciUpper)).toBe(true);
    expect(ci.ciLower).toBeGreaterThanOrEqual(0);
    expect(ci.ciUpper).toBeLessThanOrEqual(1);
    expect(ci.ciLower).toBeLessThanOrEqual(ci.value);
    expect(ci.value).toBeLessThanOrEqual(ci.ciUpper);
  });

  it("不同 bootstrapSeed 各自确定（结果随 seed 变化）", () => {
    const values = [1, 0.93, 0.87, 0.71, 0.66, 0.52, 0.41, 0.33, 0.27, 0.19, 0.08, 0];
    const clusters: MetricCluster[] = values.map((value, index) => ({
      kind: "mean" as const,
      itemId: `i${String(index + 1)}`,
      itemOrder: index + 1,
      value,
    }));
    const pointValue = values.reduce((sum, value) => sum + value, 0) / values.length;
    const point = {
      value: pointValue,
      sampleSizeItems: values.length,
      sampleSizeUnits: values.length,
    };
    const seedA = bootstrapCi({
      metricId: "mrr",
      clusters,
      point,
      config: { ...DEFAULT_CI_CONFIG, bootstrapSeed: 1 },
    });
    const seedARepeat = bootstrapCi({
      metricId: "mrr",
      clusters,
      point,
      config: { ...DEFAULT_CI_CONFIG, bootstrapSeed: 1 },
    });
    const seedB = bootstrapCi({
      metricId: "mrr",
      clusters,
      point,
      config: { ...DEFAULT_CI_CONFIG, bootstrapSeed: 999 },
    });
    expect(seedARepeat).toEqual(seedA);
    expect(JSON.stringify(seedB)).not.toBe(JSON.stringify(seedA));
  });

  it("ciMethod='t' 在 P0 确定性层被拒绝", () => {
    expect(() =>
      bootstrapCi({
        metricId: "mrr",
        clusters: [],
        point: { value: null, sampleSizeItems: 0, sampleSizeUnits: 0 },
        config: { ...DEFAULT_CI_CONFIG, ciMethod: "t" },
      }),
    ).toThrow(RangeError);
  });
});
