import { describe, expect, it } from "vitest";

import {
  composeRanking,
  computeProximity,
  type ChunkStructure,
  type RrfCandidate,
} from "../src/index";

function fused(chunkId: string, rrfScore: number): RrfCandidate {
  return { chunkId, rrfScore, ranks: { vector: 1 } };
}

function chunk(
  chunkId: string,
  chapterId: string | null,
  sectionId: string | null,
  subsectionId: string | null,
): ChunkStructure {
  return { chunkId, chapterId, sectionId, subsectionId };
}

describe("computeProximity", () => {
  const anchor = { chapterId: "ch1", sectionId: "s1", subsectionId: "ss1" };

  it("returns the four proximity tiers based on stable node ids", () => {
    expect(computeProximity(anchor, { ...anchor })).toBe(1.0);
    expect(computeProximity(anchor, { chapterId: "ch1", sectionId: "s1", subsectionId: "ss2" })).toBe(
      0.7,
    );
    expect(computeProximity(anchor, { chapterId: "ch1", sectionId: "s2", subsectionId: "ss9" })).toBe(
      0.4,
    );
    expect(computeProximity(anchor, { chapterId: "ch2", sectionId: "s2", subsectionId: "ss9" })).toBe(
      0.1,
    );
  });

  it("degrades when structural node ids are missing", () => {
    // 任一方 subsectionId 缺失 → 不能判同小节，降到同节 0.7。
    expect(
      computeProximity(anchor, { chapterId: "ch1", sectionId: "s1", subsectionId: null }),
    ).toBe(0.7);
    expect(
      computeProximity(
        { chapterId: "ch1", sectionId: "s1", subsectionId: null },
        { chapterId: "ch1", sectionId: "s1", subsectionId: "ss1" },
      ),
    ).toBe(0.7);
    // 任一方 sectionId 缺失 → 不能判同节，降到同章 0.4。
    expect(
      computeProximity(anchor, { chapterId: "ch1", sectionId: null, subsectionId: null }),
    ).toBe(0.4);
    // chapterId 任一方缺失 → 0.1。
    expect(
      computeProximity(
        { chapterId: null, sectionId: "s1", subsectionId: "ss1" },
        { chapterId: null, sectionId: "s2", subsectionId: "ss2" },
      ),
    ).toBe(0.1);
    // 双方均无结构节点 id → 0.1。
    expect(computeProximity({}, {})).toBe(0.1);
    expect(computeProximity(undefined, anchor)).toBe(0.1);
  });

  it("returns 1.0 for equal non-empty subsectionId even if sectionId is absent", () => {
    expect(
      computeProximity(
        { chapterId: "ch1", sectionId: null, subsectionId: "ss1" },
        { chapterId: "ch1", sectionId: null, subsectionId: "ss1" },
      ),
    ).toBe(1.0);
  });
});

describe("composeRanking", () => {
  const fusedCandidates = [
    fused("c1", 0.5),
    fused("c2", 0.4),
    fused("c3", 0.3),
    fused("c4", 0.2),
  ];
  const chunks = [
    chunk("c1", "ch1", "s1", "ss1"),
    chunk("c2", "ch1", "s1", "ss1"),
    chunk("c3", "ch1", "s1", "ss2"),
    chunk("c4", "ch2", "s9", "ss9"),
  ];

  it("computes min-max simNorm on the truncated fusionTopN slice and composite score", () => {
    const ranked = composeRanking({
      fused: fusedCandidates,
      chunks,
      alpha: 0.7,
      beta: 0.3,
      fusionTopN: 4,
    });

    expect(ranked.map((entry) => entry.chunkId)).toEqual(["c1", "c2", "c3", "c4"]);
    expect(ranked[0]?.simNorm).toBeCloseTo(1, 12);
    expect(ranked[0]?.proximity).toBe(1.0);
    expect(ranked[0]?.compositeScore).toBeCloseTo(1.0, 12);

    expect(ranked[1]?.simNorm).toBeCloseTo(2 / 3, 12);
    expect(ranked[1]?.proximity).toBe(1.0);
    expect(ranked[1]?.compositeScore).toBeCloseTo(0.7 * (2 / 3) + 0.3, 12);

    expect(ranked[2]?.simNorm).toBeCloseTo(1 / 3, 12);
    expect(ranked[2]?.proximity).toBe(0.7);
    expect(ranked[2]?.compositeScore).toBeCloseTo(0.7 / 3 + 0.3 * 0.7, 12);

    expect(ranked[3]?.simNorm).toBeCloseTo(0, 12);
    expect(ranked[3]?.proximity).toBe(0.1);
    expect(ranked[3]?.compositeScore).toBeCloseTo(0.03, 12);
  });

  it("min-max normalizes only the truncated fusionTopN slice", () => {
    const ranked = composeRanking({
      fused: fusedCandidates,
      chunks,
      alpha: 0.7,
      beta: 0.3,
      fusionTopN: 2,
    });
    expect(ranked).toHaveLength(2);
    // 切片内只有 0.5 与 0.4：归一化后分别为 1 与 0（不受被截断的 0.2 影响）。
    expect(ranked[0]?.simNorm).toBeCloseTo(1, 12);
    expect(ranked[1]?.simNorm).toBeCloseTo(0, 12);
  });

  it("sets simNorm to 1 when all scores in the slice are equal", () => {
    const ranked = composeRanking({
      fused: [fused("c1", 0.5), fused("c2", 0.5)],
      chunks,
      alpha: 0.7,
      beta: 0.3,
      fusionTopN: 4,
    });
    expect(ranked.map((entry) => entry.simNorm)).toEqual([1, 1]);
    // 同分同邻近性时按 chunkId 字典序。
    expect(ranked.map((entry) => entry.chunkId)).toEqual(["c1", "c2"]);
  });

  it("takes the first fused entry as anchor for proximity and treats missing chunk metadata as 0.1", () => {
    const ranked = composeRanking({
      fused: [fused("anchor", 0.5), fused("unknown", 0.4)],
      chunks: [chunk("anchor", "ch1", "s1", "ss1")],
      alpha: 0.7,
      beta: 0.3,
      fusionTopN: 4,
    });
    expect(ranked[1]?.proximity).toBe(0.1);
  });

  it("changes cross-chapter ranking when proximity weight changes", () => {
    const rankedBetaHigh = composeRanking({
      fused: fusedCandidates,
      chunks,
      alpha: 0.5,
      beta: 0.5,
      fusionTopN: 4,
    });
    expect(rankedBetaHigh.map((entry) => entry.chunkId)).toEqual(["c1", "c2", "c3", "c4"]);

    const rankedSimOnly = composeRanking({
      fused: fusedCandidates,
      chunks,
      alpha: 1,
      beta: 0,
      fusionTopN: 4,
    });
    expect(rankedSimOnly[3]?.compositeScore).toBeCloseTo(0, 12);
    expect(rankedBetaHigh[3]?.compositeScore).toBeGreaterThan(0);
  });

  it("is deterministic across 100 runs", () => {
    const first = composeRanking({
      fused: fusedCandidates,
      chunks,
      alpha: 0.7,
      beta: 0.3,
      fusionTopN: 4,
    });
    for (let run = 0; run < 100; run += 1) {
      expect(
        composeRanking({ fused: fusedCandidates, chunks, alpha: 0.7, beta: 0.3, fusionTopN: 4 }),
      ).toEqual(first);
    }
  });

  it("returns an empty list for empty fused input", () => {
    expect(
      composeRanking({ fused: [], chunks: [], alpha: 0.7, beta: 0.3, fusionTopN: 4 }),
    ).toEqual([]);
  });
});
