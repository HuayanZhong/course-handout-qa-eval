import type { ExtractedBlock, HeadingSourceHint } from "@handout/contracts";

import { codePoints } from "@handout/deterministic";

/**
 * DOCX 逻辑页规则 `paginationRuleVersion = v1`（确定性、字符级）：
 * 从第 1 页起按阅读顺序累计码点，每页容量 `DOCX_LOGICAL_PAGE_CAP` 个码点；
 * 某块跨页时在字符级切分 `pageRuns`（不拆分代理对）。不表述为 Word 物理页。
 */
export const DOCX_LOGICAL_PAGE_CAP = 500;

export interface DocxRawBlock {
  kind: "heading" | "paragraph";
  text: string;
  headingLevelHint: number | null;
  sourceHint: HeadingSourceHint;
}

export interface DocxPaginationResult {
  blocks: ExtractedBlock[];
  totalPages: number;
}

export function paginateDocxBlocks(rawBlocks: readonly DocxRawBlock[]): DocxPaginationResult {
  const blocks: ExtractedBlock[] = [];
  let page = 1;
  let usedOnPage = 0;

  for (const raw of rawBlocks) {
    const chars = codePoints(raw.text);
    if (chars.length === 0) {
      continue;
    }
    const pageRuns: ExtractedBlock["pageRuns"] = [];
    let cursor = 0;
    while (cursor < chars.length) {
      if (usedOnPage >= DOCX_LOGICAL_PAGE_CAP) {
        page += 1;
        usedOnPage = 0;
      }
      const available = DOCX_LOGICAL_PAGE_CAP - usedOnPage;
      const take = Math.min(available, chars.length - cursor);
      const end = cursor + take;
      const previous = pageRuns[pageRuns.length - 1];
      if (previous !== undefined && previous.page === page && previous.end === cursor) {
        previous.end = end;
      } else {
        pageRuns.push({ page, start: cursor, end });
      }
      cursor = end;
      usedOnPage += take;
    }
    blocks.push({
      order: blocks.length,
      kind: raw.kind,
      text: raw.text,
      pageRuns,
      ...(raw.kind === "heading" && raw.headingLevelHint !== null
        ? { headingLevelHint: raw.headingLevelHint }
        : {}),
      sourceHint: raw.sourceHint,
    });
  }

  return { blocks, totalPages: page };
}
