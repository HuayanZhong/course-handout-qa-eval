/**
 * 章内均衡合并 `split-v1`（模块 2，D-02 / D-04 / AC-04）。
 *
 * 对同一章 / 边界组内全部句段单元（权重 `w_i = 可见字符数`，`1 ≤ w_i ≤ maxChars`）按阅读顺序
 * 划分为若干连续组，每组权重和 `≤ maxChars`，优化目标（字典序）：
 * 1. 最大化最小片段字数 `min_j sum_j`；
 * 2. 最小化片段数 `k`；
 * 3. 最小化最大片段字数 `max_j sum_j`；
 * 4. 切分点向量（按组末单元下标）字典序更小者优先（优先较早切分点）。
 *
 * 训练实现说明：在**全部可行 k** 上取全局最优（先用二分 + O(n) 最小分组 DP 求最大最小片段字数，
 * 再求最小片段数、最小最大片段字数，最后用反向可行性 DP + 贪心取字典序最小切分点），不作贪心假设。
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

/** 单元分组结果（单元下标区间，左闭右开）。 */
export interface UnitGroupRange {
  start: number;
  end: number;
}

function buildPrefix(weights: readonly number[]): number[] {
  const prefix = Array.from({ length: weights.length + 1 }, () => 0);
  for (let index = 0; index < weights.length; index += 1) {
    prefix[index + 1] = (prefix[index] ?? 0) + (weights[index] ?? 0);
  }
  return prefix;
}

/**
 * 计算在每组权重和 ∈ `[lower, upper]` 约束下的最小分组数（无法分组时返回 `count > n` 的哨兵值）。
 * 权重为正整数，使用前缀和 + 单调队列 O(n)；复用调用方已建的 `prefix`。
 */
function minGroupCount(prefix: readonly number[], lower: number, upper: number): number {
  const n = prefix.length - 1;
  if (n === 0) {
    return 0;
  }
  const unreachable = n + 1;
  const dp = Array.from({ length: n + 1 }, () => unreachable);
  dp[0] = 0;
  const deque = Array.from({ length: n + 1 }, () => 0);
  let head = 0;
  let tail = 0;
  let leftPointer = 0;
  let addedPointer = -1;
  for (let j = 1; j <= n; j += 1) {
    const total = prefix[j] ?? 0;
    // 加入新的 i：prefix[i] <= prefix[j] - lower
    while (addedPointer + 1 < j && (prefix[addedPointer + 1] ?? 0) <= total - lower) {
      addedPointer += 1;
      const value = dp[addedPointer] ?? unreachable;
      if (value < unreachable) {
        while (tail > head && (dp[deque[tail - 1] ?? 0] ?? unreachable) >= value) {
          tail -= 1;
        }
        deque[tail] = addedPointer;
        tail += 1;
      }
    }
    // 移除 prefix[i] < prefix[j] - upper 的过期 i
    while (leftPointer <= addedPointer && (prefix[leftPointer] ?? 0) < total - upper) {
      leftPointer += 1;
    }
    while (head < tail && (deque[head] ?? 0) < leftPointer) {
      head += 1;
    }
    if (head < tail) {
      dp[j] = (dp[deque[head] ?? 0] ?? unreachable) + 1;
    }
  }
  return dp[n] ?? unreachable;
}

/**
 * 在全部可行划分中求最优分组（见文件头优化目标）。
 * 前置条件：`weights.length > 0`，每个权重为 `1..maxChars` 的整数。
 */
export function partitionUnits(weights: readonly number[], maxChars: number): UnitGroupRange[] {
  const n = weights.length;
  if (n === 0) {
    return [];
  }
  let total = 0;
  for (const weight of weights) {
    if (!Number.isInteger(weight) || weight < 1 || weight > maxChars) {
      throw new RangeError(
        `partitionUnits: weight ${String(weight)} out of 1..${String(maxChars)}`,
      );
    }
    total += weight;
  }
  if (total <= maxChars) {
    return [{ start: 0, end: n }];
  }
  const prefix = buildPrefix(weights);
  // 1) 最大化最小片段字数：可行性关于 lower 单调。
  let lowMin = 1;
  let highMin = maxChars;
  while (lowMin < highMin) {
    const mid = Math.ceil((lowMin + highMin) / 2);
    if (minGroupCount(prefix, mid, maxChars) <= n) {
      lowMin = mid;
    } else {
      highMin = mid - 1;
    }
  }
  const minGroupSum = lowMin;

  // 2) 最小化片段数（在 [minGroupSum, maxChars] 下取最小分组数）。
  const groupCount = minGroupCount(prefix, minGroupSum, maxChars);

  // 3) 最小化最大片段字数（在恰为 groupCount 组、每组 ∈ [minGroupSum, M] 下找最小 M）。
  let lowMax = minGroupSum;
  let highMax = maxChars;
  while (lowMax < highMax) {
    const mid = Math.floor((lowMax + highMax) / 2);
    if (minGroupCount(prefix, minGroupSum, mid) === groupCount) {
      highMax = mid;
    } else {
      lowMax = mid + 1;
    }
  }
  const maxGroupSum = lowMax;

  // 4) 字典序最小切分点：反向可行性层 back[r][j] = 后缀 [j, n) 可划分为恰好 r 组，
  //    每组权重和 ∈ [minGroupSum, maxGroupSum]。
  const layers: Uint8Array[] = [];
  const base = new Uint8Array(n + 1);
  base[n] = 1;
  layers.push(base);
  for (let groups = 1; groups <= groupCount; groups += 1) {
    const previous = layers[groups - 1];
    if (previous === undefined) {
      throw new Error("partitionUnits: missing previous layer");
    }
    const prefixCounts = new Int32Array(n + 2);
    for (let index = 0; index <= n; index += 1) {
      prefixCounts[index + 1] = (prefixCounts[index] ?? 0) + (previous[index] ?? 0);
    }
    const current = new Uint8Array(n + 1);
    let firstGe = n + 1;
    let firstGt = n + 1;
    for (let j = n - 1; j >= 0; j -= 1) {
      const start = prefix[j] ?? 0;
      const lowTarget = start + minGroupSum;
      const highTarget = start + maxGroupSum;
      while (firstGe > 0 && (prefix[firstGe - 1] ?? 0) >= lowTarget) {
        firstGe -= 1;
      }
      while (firstGt > 0 && (prefix[firstGt - 1] ?? 0) > highTarget) {
        firstGt -= 1;
      }
      if (firstGe < firstGt) {
        const count = (prefixCounts[firstGt] ?? 0) - (prefixCounts[firstGe] ?? 0);
        if (count > 0) {
          current[j] = 1;
        }
      }
    }
    layers.push(current);
  }
  const fullLayer = layers[groupCount];
  if (fullLayer === undefined || fullLayer[0] !== 1) {
    throw new Error("partitionUnits: backward feasibility check failed");
  }

  const groups: UnitGroupRange[] = [];
  let position = 0;
  for (let groupIndex = 1; groupIndex <= groupCount; groupIndex += 1) {
    const remainingGroups = groupCount - groupIndex;
    if (remainingGroups === 0) {
      groups.push({ start: position, end: n });
      break;
    }
    const layer = layers[remainingGroups];
    if (layer === undefined) {
      throw new Error("partitionUnits: missing reconstruction layer");
    }
    let next = position + 1;
    while (next <= n && (prefix[next] ?? 0) - (prefix[position] ?? 0) < minGroupSum) {
      next += 1;
    }
    while (next <= n) {
      const sum = (prefix[next] ?? 0) - (prefix[position] ?? 0);
      if (sum > maxGroupSum) {
        break;
      }
      if (layer[next] === 1) {
        break;
      }
      next += 1;
    }
    const sum = (prefix[next] ?? 0) - (prefix[position] ?? 0);
    if (next > n || sum > maxGroupSum || layer[next] !== 1) {
      throw new Error("partitionUnits: lexicographic reconstruction failed");
    }
    groups.push({ start: position, end: next });
    position = next;
  }
  return groups;
}
