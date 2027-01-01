import { z } from "zod";

/** 问答降级出口四值（术语遵循 docs/architecture/glossary.md）。 */
export const OUTCOMES = [
  "answered",
  "no_retrieval",
  "citation_check_failed",
  "model_judged_not_covered",
] as const;

export const outcomeSchema = z.enum(OUTCOMES);

export type Outcome = z.infer<typeof outcomeSchema>;
