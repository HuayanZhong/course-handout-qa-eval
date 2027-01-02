import { describe, expect, it } from "vitest";

import { chunkHandout, computeChunkingStats, filterChunksByBoundaryNode } from "../../src/index.ts";
import {
  buildChunkFixture,
  chapterWithParagraphs,
  cnSentences,
  paragraphNode,
} from "../fixtures/chunk/builder.ts";
import { unwrapOk } from "../fixtures/chunk/checks.ts";

function d1Result() {
  const fixture = buildChunkFixture([
    paragraphNode("p-pre", cnSentences(4, 50, "前")),
    chapterWithParagraphs("ch1", "第一章", [cnSentences(8, 50, "章")]),
    paragraphNode("p-post", cnSentences(4, 50, "后")),
  ]);
  return { fixture, result: unwrapOk(chunkHandout(fixture.input)) };
}

describe("chunk-stats 统计与只读筛选（F-14 / AC-16 数据侧）", () => {
  it("按边界节点筛选：缺省全部；__unattached__ 含全部 unattached run", () => {
    const { result } = d1Result();
    expect(filterChunksByBoundaryNode(result.chunks)).toHaveLength(3);
    const chapterChunks = filterChunksByBoundaryNode(result.chunks, "ch1");
    expect(chapterChunks).toHaveLength(1);
    expect(chapterChunks[0]?.chapterBoundaryNodeId).toBe("ch1");
    const unattached = filterChunksByBoundaryNode(result.chunks, "__unattached__");
    expect(unattached).toHaveLength(2);
    expect(unattached.map((chunk) => chunk.orderIndex)).toEqual([1, 3]);
    expect(filterChunksByBoundaryNode(result.chunks, "missing")).toEqual([]);
    // 不修改原数组
    expect(result.chunks).toHaveLength(3);
  });

  it("computeChunkingStats 与引擎输出一致，且统计只读片段字段", () => {
    const { result } = d1Result();
    const recomputed = computeChunkingStats({
      chunks: result.chunks,
      params: result.binding.params,
      emptyChapterCount: result.stats.emptyChapterCount,
    });
    expect(recomputed).toEqual(result.stats);
  });

  it("低于下限原因分类与空章数统计（SHORT_CHAPTER / UNSPLITTABLE_SENTENCE / OVERSIZED_SENTENCE_SPLIT）", () => {
    const fixture = buildChunkFixture([
      chapterWithParagraphs("ch-short", "短章", [cnSentences(8, 50, "短")]), // 400 字短章
      {
        kind: "heading",
        id: "ch-long",
        type: "chapter",
        title: "超长句章",
        children: [
          paragraphNode("p-long", `${"甲".repeat(199)}，`.repeat(10)), // 2000 字超长句
        ],
      },
      { kind: "heading", id: "ch-empty", type: "chapter", title: "空章", children: [] },
    ]);
    const stats = unwrapOk(chunkHandout(fixture.input)).stats;
    expect(stats.emptyChapterCount).toBe(1);
    expect(stats.belowMinByReason.SHORT_CHAPTER).toBe(1);
    expect(stats.belowMinByReason.OVERSIZED_SENTENCE_SPLIT).toBe(1);
    expect(stats.belowMinCount).toBe(2);
    expect(stats.oversizedSplitChunkCount).toBe(3);
    expect(stats.aboveMaxCount).toBe(0);
  });
});
