import { OUTCOMES, type Outcome } from "@handout/contracts";

export type OutcomeCounts = Record<Outcome, number>;

/** 按契约 outcome 四值汇总计数（纯函数，不读时钟 / 随机源，输出键顺序稳定）。 */
export function summarizeOutcomes(outcomes: readonly Outcome[]): OutcomeCounts {
  const counts = Object.fromEntries(OUTCOMES.map((outcome) => [outcome, 0])) as OutcomeCounts;
  for (const outcome of outcomes) {
    counts[outcome] += 1;
  }
  return counts;
}
