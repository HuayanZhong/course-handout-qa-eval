import { describe, expect, it } from "vitest";

import {
  METRIC_IDS,
  computeMetricComputations,
  computeMetrics,
  type MetricItemInput,
} from "../../src/index.ts";

function ac14Fixture(): MetricItemInput[] {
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
    {
      itemId: "item-4",
      itemOrder: 4,
      citationPairs: [],
      goldAnchorCount: 0,
      goldChunkIds: [],
      topKChunkIds: [],
      assertions: [],
    },
  ];
}

describe("computeMetrics / computeMetricComputations（AC-14 手算样例）", () => {
  const metrics = computeMetrics(ac14Fixture());

  it("9 项指标手算精确值（2/3、1/2、4/7、1/3、1/3、1/3、2/3、1/2、2/3）", () => {
    expect(METRIC_IDS).toEqual([
      "citation_precision",
      "citation_recall",
      "citation_f1",
      "support_rate",
      "unsupported_citation_rate",
      "partially_supported_rate",
      "retrieval_hit_rate",
      "mrr",
      "answer_faithfulness",
    ]);
    expect(metrics.citation_precision.value).toBeCloseTo(2 / 3, 12);
    expect(metrics.citation_recall.value).toBeCloseTo(1 / 2, 12);
    expect(metrics.citation_f1.value).toBeCloseTo(4 / 7, 12);
    expect(metrics.support_rate.value).toBeCloseTo(1 / 3, 12);
    expect(metrics.unsupported_citation_rate.value).toBeCloseTo(1 / 3, 12);
    expect(metrics.partially_supported_rate.value).toBeCloseTo(1 / 3, 12);
    expect(metrics.retrieval_hit_rate.value).toBeCloseTo(2 / 3, 12);
    expect(metrics.mrr.value).toBeCloseTo(1 / 2, 12);
    expect(metrics.answer_faithfulness.value).toBeCloseTo(2 / 3, 12);
  });

  it("样本量（题项簇 n 与统计单元 units）口径与 F-13 一致", () => {
    expect(metrics.citation_precision).toEqual({
      value: metrics.citation_precision.value,
      sampleSizeItems: 2,
      sampleSizeUnits: 3,
    });
    expect(metrics.citation_recall).toEqual({
      value: metrics.citation_recall.value,
      sampleSizeItems: 3,
      sampleSizeUnits: 4,
    });
    expect(metrics.citation_f1).toEqual({
      value: metrics.citation_f1.value,
      sampleSizeItems: 3,
      sampleSizeUnits: 7,
    });
    expect(metrics.support_rate.sampleSizeItems).toBe(2);
    expect(metrics.support_rate.sampleSizeUnits).toBe(3);
    expect(metrics.unsupported_citation_rate.sampleSizeItems).toBe(2);
    expect(metrics.unsupported_citation_rate.sampleSizeUnits).toBe(3);
    expect(metrics.partially_supported_rate.sampleSizeItems).toBe(2);
    expect(metrics.partially_supported_rate.sampleSizeUnits).toBe(3);
    expect(metrics.retrieval_hit_rate).toEqual({
      value: metrics.retrieval_hit_rate.value,
      sampleSizeItems: 3,
      sampleSizeUnits: 3,
    });
    expect(metrics.mrr).toEqual({
      value: metrics.mrr.value,
      sampleSizeItems: 3,
      sampleSizeUnits: 3,
    });
    expect(metrics.answer_faithfulness).toEqual({
      value: metrics.answer_faithfulness.value,
      sampleSizeItems: 2,
      sampleSizeUnits: 3,
    });
  });

  it("三率之和 = 1（分母非 0）", () => {
    const sum =
      (metrics.support_rate.value ?? 0) +
      (metrics.unsupported_citation_rate.value ?? 0) +
      (metrics.partially_supported_rate.value ?? 0);
    expect(sum).toBeCloseTo(1, 12);
  });

  it("不依赖输入数组顺序（按 itemOrder/itemId 规范化）", () => {
    const reversed = computeMetrics(ac14Fixture().toReversed());
    expect(reversed).toEqual(metrics);
  });

  it("贡献题项簇按 (itemOrder, itemId) 排序且与样本量一致", () => {
    const computations = computeMetricComputations(ac14Fixture());
    expect(computations.citation_precision.clusters.map((c) => c.itemId)).toEqual([
      "item-1",
      "item-2",
    ]);
    expect(computations.citation_recall.clusters.map((c) => c.itemId)).toEqual([
      "item-1",
      "item-2",
      "item-3",
    ]);
    expect(computations.citation_f1.clusters.map((c) => c.itemId)).toEqual([
      "item-1",
      "item-2",
      "item-3",
    ]);
    expect(computations.answer_faithfulness.clusters.map((c) => c.itemId)).toEqual([
      "item-1",
      "item-2",
    ]);
  });
});

describe("指标边界口径（AC-15）", () => {
  it("空集 / 只含未覆盖拒答题 → 全部 null、样本量 0", () => {
    const empty = computeMetrics([]);
    for (const metricId of METRIC_IDS) {
      expect(empty[metricId]).toEqual({ value: null, sampleSizeItems: 0, sampleSizeUnits: 0 });
    }

    const onlyRefusal = computeMetrics([
      {
        itemId: "item-u",
        itemOrder: 1,
        citationPairs: [],
        goldAnchorCount: 0,
        goldChunkIds: [],
        topKChunkIds: [],
        assertions: [],
      },
    ]);
    for (const metricId of METRIC_IDS) {
      expect(onlyRefusal[metricId].value).toBeNull();
    }
  });

  it("非 answered 题项（非未覆盖）：金标锚点仍进召回 / Hit / MRR 分母并得 0 分", () => {
    const metrics = computeMetrics([
      {
        itemId: "item-fail",
        itemOrder: 1,
        citationPairs: [],
        goldAnchorCount: 2,
        goldChunkIds: ["g1", "g2"],
        topKChunkIds: [],
        assertions: [],
      },
    ]);
    expect(metrics.citation_precision.value).toBeNull();
    expect(metrics.citation_recall.value).toBe(0);
    expect(metrics.citation_recall.sampleSizeItems).toBe(1);
    expect(metrics.citation_recall.sampleSizeUnits).toBe(2);
    expect(metrics.citation_f1.value).toBeNull(); // P 无定义 → F1 null
    expect(metrics.support_rate.value).toBeNull();
    expect(metrics.retrieval_hit_rate.value).toBe(0);
    expect(metrics.mrr.value).toBe(0);
    expect(metrics.answer_faithfulness.value).toBeNull();
  });

  it("P + R = 0（非 null）→ F1 = 0；部分支持不入支持率 / 无依据引用率", () => {
    const metrics = computeMetrics([
      {
        itemId: "item-zero",
        itemOrder: 1,
        citationPairs: [
          {
            citationPairIndex: 0,
            goldHit: false,
            coveredAnchorIndices: [],
            resolvedSupportLevel: "partially_supported",
          },
        ],
        goldAnchorCount: 1,
        goldChunkIds: ["g1"],
        topKChunkIds: ["g1"],
        assertions: [],
      },
    ]);
    expect(metrics.citation_precision.value).toBe(0); // 无金标证据题项的引用计分母且不计命中
    expect(metrics.citation_recall.value).toBe(0);
    expect(metrics.citation_f1.value).toBe(0);
    expect(metrics.support_rate.value).toBe(0);
    expect(metrics.unsupported_citation_rate.value).toBe(0);
    expect(metrics.partially_supported_rate.value).toBe(1);
    expect(metrics.retrieval_hit_rate.value).toBe(1);
    expect(metrics.mrr.value).toBe(1);
    expect(metrics.answer_faithfulness.value).toBeNull();
  });

  it("结果不含 NaN / Infinity（所有值要么为有限数要么为 null）", () => {
    const computations = computeMetricComputations(ac14Fixture());
    for (const computation of Object.values(computations)) {
      const value = computation.point.value;
      expect(value === null || Number.isFinite(value)).toBe(true);
      for (const cluster of computation.clusters) {
        const numbers =
          cluster.kind === "pooled"
            ? [cluster.numerator, cluster.denominator]
            : cluster.kind === "mean"
              ? [cluster.value]
              : [
                  cluster.precisionNumerator,
                  cluster.precisionDenominator,
                  cluster.recallNumerator,
                  cluster.recallDenominator,
                ];
        for (const number of numbers) {
          expect(Number.isFinite(number)).toBe(true);
        }
      }
    }
  });
});
