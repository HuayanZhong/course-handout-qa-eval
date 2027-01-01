import { healthResponseSchema } from "@handout/contracts";

export type OutcomeCounts = Record<string, number>;

export function summarizeOutcomes(): unknown {
  return healthResponseSchema;
}
