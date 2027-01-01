import { describe, expect, it } from "vitest";

import { rrfFuse, type ChannelCandidate } from "../src/index";

function candidate(chunkId: string, rank: number, score = 0): ChannelCandidate {
  return { chunkId, rank, score };
}

describe("rrfFuse", () => {
  it("fuses two channels by hand-calculated RRF scores (rrfK=60)", () => {
    const fused = rrfFuse({
      vector: [candidate("c2", 1), candidate("c1", 2)],
      fts: [candidate("c2", 1), candidate("c3", 2)],
      rrfK: 60,
    });

    expect(fused.map((entry) => entry.chunkId)).toEqual(["c2", "c1", "c3"]);
    // c2: 1/61 + 1/61；c1: 1/62；c3: 1/62，c1 与 c3 同分同最佳名次 2 → chunkId 字典序。
    expect(fused[0]?.rrfScore).toBeCloseTo(2 / 61, 12);
    expect(fused[0]?.ranks).toEqual({ vector: 1, fts: 1 });
    expect(fused[1]?.rrfScore).toBeCloseTo(1 / 62, 12);
    expect(fused[1]?.ranks).toEqual({ vector: 2 });
    expect(fused[2]?.rrfScore).toBeCloseTo(1 / 62, 12);
    expect(fused[2]?.ranks).toEqual({ fts: 2 });
  });

  it("breaks rrfScore ties by best rank first, then chunkId", () => {
    // rrfK=2: c1(rank 2+2)=0.5，c2(rank 1+4)=1/3+1/6=0.5；c2 最佳名次 1 优先于 c1 的 2。
    const fused = rrfFuse({
      vector: [candidate("c2", 1), candidate("c1", 2)],
      fts: [candidate("c1", 2), candidate("c2", 4)],
      rrfK: 2,
    });
    expect(fused[0]?.rrfScore).toBeCloseTo(0.5, 12);
    expect(fused[1]?.rrfScore).toBeCloseTo(0.5, 12);
    expect(fused.map((entry) => entry.chunkId)).toEqual(["c2", "c1"]);
  });

  it("breaks full ties (same score, same best rank) by chunkId ascending", () => {
    const fused = rrfFuse({
      vector: [candidate("b", 1)],
      fts: [candidate("a", 1)],
      rrfK: 60,
    });
    expect(fused.map((entry) => entry.chunkId)).toEqual(["a", "b"]);
  });

  it("is deterministic across repeated runs and independent of input order within a channel", () => {
    const vector = [candidate("c1", 3), candidate("c2", 1), candidate("c3", 2)];
    const fts = [candidate("c4", 2), candidate("c2", 4), candidate("c1", 1)];
    const first = rrfFuse({ vector, fts, rrfK: 60 });
    for (let run = 0; run < 100; run += 1) {
      expect(rrfFuse({ vector, fts, rrfK: 60 })).toEqual(first);
      expect(
        rrfFuse({ vector: [...vector].reverse(), fts: [...fts].reverse(), rrfK: 60 }),
      ).toEqual(first);
    }
  });

  it("keeps the best rank when a chunk is duplicated within one channel", () => {
    const fused = rrfFuse({
      vector: [candidate("c1", 5), candidate("c1", 2)],
      fts: [],
      rrfK: 60,
    });
    expect(fused).toHaveLength(1);
    expect(fused[0]?.ranks).toEqual({ vector: 2 });
    expect(fused[0]?.rrfScore).toBeCloseTo(1 / 62, 12);
  });

  it("truncates to fusionTopN after sorting by rrfScore", () => {
    const fused = rrfFuse({
      vector: [candidate("c1", 1), candidate("c2", 2), candidate("c3", 3)],
      fts: [candidate("c3", 1)],
      rrfK: 60,
      fusionTopN: 2,
    });
    // c3: 1/63+1/61 ≈ 0.03225；c1: 1/61 ≈ 0.01639；c2: 1/62 ≈ 0.01613。
    expect(fused.map((entry) => entry.chunkId)).toEqual(["c3", "c1"]);
  });

  it("rejects invalid ranks and rrfK", () => {
    expect(() => rrfFuse({ vector: [candidate("c1", 0)], fts: [], rrfK: 60 })).toThrow(RangeError);
    expect(() => rrfFuse({ vector: [], fts: [], rrfK: 0 })).toThrow(RangeError);
  });
});
