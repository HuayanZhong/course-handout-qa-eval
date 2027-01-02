import { describe, expect, it } from "vitest";

import { partitionUnits, type UnitGroupRange } from "../../src/split/balance.ts";

function sums(weights: number[], groups: UnitGroupRange[]): number[] {
  return groups.map((group) =>
    weights.slice(group.start, group.end).reduce((total, weight) => total + weight, 0),
  );
}

function cutsOf(groups: UnitGroupRange[]): number[] {
  return groups.slice(0, -1).map((group) => group.end);
}

type PartitionCandidate = { sums: number[]; cuts: number[] };

function compareCandidates(left: PartitionCandidate, right: PartitionCandidate): number {
  const leftMin = Math.min(...left.sums);
  const rightMin = Math.min(...right.sums);
  if (leftMin !== rightMin) {
    return rightMin - leftMin;
  }
  if (left.sums.length !== right.sums.length) {
    return left.sums.length - right.sums.length;
  }
  const leftMax = Math.max(...left.sums);
  const rightMax = Math.max(...right.sums);
  if (leftMax !== rightMax) {
    return leftMax - rightMax;
  }
  const length = Math.min(left.cuts.length, right.cuts.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (left.cuts[index] ?? 0) - (right.cuts[index] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
}

/** 穷举全部合法划分，按（max-min → 最少片段 → min-max → 切分点字典序更早）取最优。 */
function bruteForce(weights: number[], maxChars: number): PartitionCandidate {
  const n = weights.length;
  let answer: PartitionCandidate | null = null;
  const totalMasks = 1 << (n - 1);
  for (let mask = 0; mask < totalMasks; mask += 1) {
    const cuts: number[] = [];
    const groupSums: number[] = [];
    let current = 0;
    let valid = true;
    for (let index = 0; index < n; index += 1) {
      current += weights[index] ?? 0;
      if (current > maxChars) {
        valid = false;
        break;
      }
      const isLast = index === n - 1;
      const hasCut = !isLast && ((mask >> index) & 1) === 1;
      if (isLast || hasCut) {
        groupSums.push(current);
        current = 0;
        if (hasCut) {
          cuts.push(index + 1);
        }
      }
    }
    if (!valid) {
      continue;
    }
    const candidate = { sums: groupSums, cuts };
    if (answer === null || compareCandidates(candidate, answer) < 0) {
      answer = candidate;
    }
  }
  if (answer === null) {
    throw new Error("no valid partition");
  }
  return answer;
}

describe("split-v1 章内均衡合并", () => {
  it("AC-04 需求夹具：900 / 1000 / 1300 / 1500 / 2500 / 2×500 / 350+350", () => {
    expect(sums(Array(18).fill(50), partitionUnits(Array(18).fill(50), 800))).toEqual([450, 450]);
    expect(sums(Array(10).fill(100), partitionUnits(Array(10).fill(100), 800))).toEqual([500, 500]);
    expect(sums(Array(26).fill(50), partitionUnits(Array(26).fill(50), 800))).toEqual([650, 650]);
    expect(sums(Array(30).fill(50), partitionUnits(Array(30).fill(50), 800))).toEqual([750, 750]);
    const fifty = sums(Array(50).fill(50), partitionUnits(Array(50).fill(50), 800));
    expect(fifty).toHaveLength(4);
    expect(Math.min(...fifty)).toBeGreaterThanOrEqual(600);
    expect(Math.max(...fifty)).toBeLessThanOrEqual(800);
    expect(sums([500, 500], partitionUnits([500, 500], 800))).toEqual([500, 500]);
    expect(sums([350, 350], partitionUnits([350, 350], 800))).toEqual([700]);
  });

  it("平局夹具：801 / 821 / 1300 按切分点字典序更早", () => {
    // 267 × 3 = 801：cut at 1 或 2 均为 (267, 534)；取更早切分点。
    const first = partitionUnits([267, 267, 267], 800);
    expect(sums([267, 267, 267], first)).toEqual([267, 534]);
    expect(cutsOf(first)).toEqual([1]);

    // 400 + 21 + 400 = 821：cut at 1 或 2 均为 (400, 421)；取更早切分点。
    const second = partitionUnits([400, 21, 400], 800);
    expect(sums([400, 21, 400], second)).toEqual([400, 421]);
    expect(cutsOf(second)).toEqual([1]);

    // 500 + 300 + 300 + 200 = 1300：cut at 1 → (500, 800)，cut at 2 → (800, 500)；平局取更早切分点。
    const third = partitionUnits([500, 300, 300, 200], 800);
    expect(sums([500, 300, 300, 200], third)).toEqual([500, 800]);
    expect(cutsOf(third)).toEqual([1]);
  });

  it("总字数 ≤ maxChars 时单片段；≤ maxChars 时不受 minChars 影响", () => {
    expect(partitionUnits([500], 800)).toEqual([{ start: 0, end: 1 }]);
    expect(partitionUnits([500, 300], 800)).toEqual([{ start: 0, end: 2 }]);
  });

  it("与穷举最优一致（判定性伪随机权重，覆盖全可行 k）", () => {
    let seed = 20270102;
    const nextRandom = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed;
    };
    for (let round = 0; round < 120; round += 1) {
      const maxChars = 40 + (nextRandom() % 60); // 40..99
      const count = 2 + (nextRandom() % 8); // 2..9
      const weights = Array.from({ length: count }, () => 1 + (nextRandom() % maxChars));
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      if (total <= maxChars) {
        continue;
      }
      const expected = bruteForce(weights, maxChars);
      const actual = partitionUnits(weights, maxChars);
      expect({ weights, maxChars, sums: sums(weights, actual), cuts: cutsOf(actual) }).toEqual({
        weights,
        maxChars,
        sums: expected.sums,
        cuts: expected.cuts,
      });
    }
  });

  it("单句即超预算的权重（允许 ≤ maxChars 单元）与全等分夹具", () => {
    expect(sums([800, 800], partitionUnits([800, 800], 800))).toEqual([800, 800]);
    expect(sums([800, 1, 800], partitionUnits([800, 1, 800], 800))).toEqual([800, 1, 800]);
  });
});
