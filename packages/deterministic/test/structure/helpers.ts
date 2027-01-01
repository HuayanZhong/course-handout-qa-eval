import type { ExtractedBlock } from "@handout/contracts";

import type { PageRun } from "../../src/structure/types.ts";

export function cpLen(text: string): number {
  return Array.from(text).length;
}

export interface BlockInput {
  order: number;
  kind: "heading" | "paragraph";
  text: string;
  pageRuns: readonly PageRun[];
  headingLevelHint?: number | null;
  sourceHint?: ExtractedBlock["sourceHint"];
}

export function makeBlock(input: BlockInput): ExtractedBlock {
  return {
    order: input.order,
    kind: input.kind,
    text: input.text,
    pageRuns: input.pageRuns.map((run) => ({ ...run })),
    headingLevelHint: input.headingLevelHint ?? null,
    sourceHint: input.sourceHint ?? "none",
  };
}

export function singlePageBlock(input: {
  order: number;
  kind: "heading" | "paragraph";
  text: string;
  page: number;
  headingLevelHint?: number | null;
}): ExtractedBlock {
  return makeBlock({
    order: input.order,
    kind: input.kind,
    text: input.text,
    pageRuns: [{ page: input.page, start: 0, end: cpLen(input.text) }],
    ...(input.headingLevelHint === undefined ? {} : { headingLevelHint: input.headingLevelHint }),
  });
}
