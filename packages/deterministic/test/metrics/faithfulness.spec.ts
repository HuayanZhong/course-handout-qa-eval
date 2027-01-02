import { describe, expect, it } from "vitest";

import {
  FAITHFULNESS_ASSERTION_VERSION,
  aggregateFaithfulness,
  buildFaithfulnessAssertions,
  normalizeAssertionText,
} from "../../src/index.ts";

describe("buildFaithfulnessAssertions（AC-13 断言去重）", () => {
  it("claimText 按 \\s+ 折叠 + trim 规范化去重，保留首次顺序并合并多条引用", () => {
    expect(FAITHFULNESS_ASSERTION_VERSION).toBe("faithfulness-assertion-v1");
    expect(normalizeAssertionText("  甲\t乙\n丙  ")).toBe("甲 乙 丙");

    const assertions = buildFaithfulnessAssertions([
      { claimText: "春 秋 时期 分裂", citationId: "c1" },
      { claimText: "春秋时期  分裂", citationId: "c2" },
      { claimText: "  春秋时期 分裂 ", citationId: "c1" },
      { claimText: "春秋时期 分裂", citationId: "c4" },
    ]);
    expect(assertions).toEqual([
      {
        assertionIndex: 0,
        assertionText: "春 秋 时期 分裂",
        citationIds: ["c1"],
      },
      {
        assertionIndex: 1,
        assertionText: "春秋时期 分裂",
        citationIds: ["c2", "c1", "c4"],
      },
      // 注意：空白折叠只把连续空白折叠为单个空格、不删除空格，故以上两条规范化后不同。
    ]);
  });

  it("3 条引用对、其中 2 条规范化后相同 → 2 个断言；引用编号去重合并", () => {
    const assertions = buildFaithfulnessAssertions([
      { claimText: "二叉树是每个节点   最多有两个子树的树", citationId: "chk_a" },
      { claimText: " 二叉树是每个节点\t最多有两个子树的树 ", citationId: "chk_b" },
      { claimText: "满二叉树是一种特殊二叉树", citationId: "chk_a" },
    ]);
    expect(assertions).toHaveLength(2);
    expect(assertions[0]).toEqual({
      assertionIndex: 0,
      assertionText: "二叉树是每个节点 最多有两个子树的树",
      citationIds: ["chk_a", "chk_b"],
    });
    expect(assertions[1]?.assertionIndex).toBe(1);
  });

  it("aggregateFaithfulness 聚合 grounded 占比；空断言返回 null", () => {
    expect(aggregateFaithfulness([{ grounded: true }, { grounded: false }])).toEqual({
      assertionCount: 2,
      groundedCount: 1,
      groundedRate: 0.5,
    });
    expect(aggregateFaithfulness([])).toEqual({
      assertionCount: 0,
      groundedCount: 0,
      groundedRate: null,
    });
    expect(aggregateFaithfulness([{ grounded: true }])).toEqual({
      assertionCount: 1,
      groundedCount: 1,
      groundedRate: 1,
    });
  });
});
