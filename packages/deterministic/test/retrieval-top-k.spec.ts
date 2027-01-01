import { describe, expect, it } from "vitest";

import { selectTopK } from "../src/index";

describe("selectTopK", () => {
  const ranked = Array.from({ length: 10 }, (_, index) => ({
    chunkId: `c${String(index + 1).padStart(2, "0")}`,
    score: 1 - index * 0.1,
  }));

  it("selects exactly topK entries when candidates are sufficient (5 / 8 boundaries)", () => {
    expect(selectTopK(ranked, 5).topKChunkIds).toEqual(["c01", "c02", "c03", "c04", "c05"]);
    const top8 = selectTopK(ranked, 8);
    expect(top8.chunks).toHaveLength(8);
    expect(top8.topKChunkIds).toEqual([
      "c01",
      "c02",
      "c03",
      "c04",
      "c05",
      "c06",
      "c07",
      "c08",
    ]);
  });

  it("returns the actual available candidates when fewer than topK", () => {
    const selection = selectTopK(ranked.slice(0, 3), 8);
    expect(selection.chunks).toHaveLength(3);
    expect(selection.topKChunkIds).toEqual(["c01", "c02", "c03"]);
  });

  it("rejects non-positive or non-integer topK", () => {
    expect(() => selectTopK(ranked, 0)).toThrow(RangeError);
    expect(() => selectTopK(ranked, 2.5)).toThrow(RangeError);
  });
});
