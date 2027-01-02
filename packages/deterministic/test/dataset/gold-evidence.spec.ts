import { describe, expect, it } from "vitest";

import type { NormalizedParagraph, StructureTree } from "@handout/contracts";

import {
  canLocateHeadingPath,
  coveringPagesForRange,
  validateGoldEvidenceAnchor,
  validateItemGoldEvidenceAnchors,
  type GoldEvidenceAnchorSource,
} from "../../src/dataset/gold-evidence";
import { sha256Hex } from "../../src/citation/sha256";

const BODY = "第一章 绪论\n进程是资源分配的基本单位。\n第二章 调度\n调度算法包括先来先服务。";

function codePointOffsetOf(needle: string): number {
  const index = BODY.indexOf(needle);
  if (index === -1) throw new Error("needle not found");
  return Array.from(BODY.slice(0, index)).length;
}

const DIGEST = sha256Hex(BODY);

const PARAGRAPHS: NormalizedParagraph[] = [
  {
    paragraphId: "n1",
    nodeId: "n1",
    order: 0,
    text: "第一章 绪论",
    pageStart: 1,
    pageEnd: 1,
    pageSegments: [{ page: 1, charStart: 0, charEnd: 6 }],
    charStart: 0,
    charEnd: 6,
    pathNodeIds: ["n1"],
  },
  {
    paragraphId: "n2",
    nodeId: "n2",
    order: 1,
    text: "进程是资源分配的基本单位。",
    pageStart: 1,
    pageEnd: 1,
    pageSegments: [{ page: 1, charStart: 7, charEnd: 20 }],
    charStart: 7,
    charEnd: 20,
    pathNodeIds: ["n2"],
  },
  {
    paragraphId: "n3",
    nodeId: "n3",
    order: 2,
    text: "第二章 调度",
    pageStart: 2,
    pageEnd: 2,
    pageSegments: [{ page: 2, charStart: 21, charEnd: 27 }],
    charStart: 21,
    charEnd: 27,
    pathNodeIds: ["n3"],
  },
  {
    paragraphId: "n4",
    nodeId: "n4",
    order: 3,
    text: "调度算法包括先来先服务。",
    pageStart: 2,
    pageEnd: 3,
    pageSegments: [
      { page: 2, charStart: 28, charEnd: 34 },
      { page: 3, charStart: 34, charEnd: 41 },
    ],
    charStart: 28,
    charEnd: 41,
    pathNodeIds: ["n4"],
  },
];

const TREE: StructureTree = {
  schemaVersion: 1,
  handoutVersionId: "hv-1",
  structureVersion: 1,
  rootId: "hv-1",
  totalPages: 3,
  pageIndexKind: "pdf_physical",
  nodes: [
    {
      nodeId: "c1",
      nodeType: "chapter",
      level: 1,
      title: "第一章 绪论",
      text: null,
      parentId: "hv-1",
      childIds: ["s1"],
      pageStart: 1,
      pageEnd: 1,
      charStart: 7,
      charEnd: 20,
    },
    {
      nodeId: "s1",
      nodeType: "section",
      level: 2,
      title: "1.1 基本概念",
      text: null,
      parentId: "c1",
      childIds: ["n2"],
      pageStart: 1,
      pageEnd: 1,
      charStart: 7,
      charEnd: 20,
    },
    {
      nodeId: "n2",
      nodeType: "paragraph",
      level: 4,
      title: null,
      text: "进程是资源分配的基本单位。",
      parentId: "s1",
      childIds: [],
      pageStart: 1,
      pageEnd: 1,
      charStart: 7,
      charEnd: 20,
    },
    {
      nodeId: "c2",
      nodeType: "chapter",
      level: 1,
      title: "第二章 调度",
      text: null,
      parentId: "hv-1",
      childIds: ["n4"],
      pageStart: 2,
      pageEnd: 3,
      charStart: 28,
      charEnd: 41,
    },
    {
      nodeId: "n4",
      nodeType: "paragraph",
      level: 4,
      title: null,
      text: "调度算法包括先来先服务。",
      parentId: "c2",
      childIds: [],
      pageStart: 2,
      pageEnd: 3,
      charStart: 28,
      charEnd: 41,
    },
  ],
};

const SOURCE: GoldEvidenceAnchorSource = {
  handoutVersionId: "hv-1",
  synced: true,
  normalizedBodyText: BODY,
  normalizedBodyDigest: DIGEST,
  totalPages: 3,
  paragraphs: PARAGRAPHS,
  structureTree: TREE,
};

const QUOTE = "进程是资源分配的基本单位。";
const CHAR_START = codePointOffsetOf(QUOTE);
const CHAR_END = CHAR_START + Array.from(QUOTE).length;

function baseEvidence(overrides: Record<string, unknown> = {}) {
  return {
    handoutVersionId: "hv-1",
    contentHash: DIGEST,
    page: 1,
    charStart: CHAR_START,
    charEnd: CHAR_END,
    quote: QUOTE,
    ...overrides,
  };
}

describe("gold evidence anchor integrity validation (AC-07, anchor only)", () => {
  it("accepts a valid anchor (no chunkId involved) and a valid heading path", () => {
    const issues = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence({ headingPath: ["第一章 绪论", "1.1 基本概念"] }),
      source: SOURCE,
    });
    expect(issues).toEqual([]);
  });

  it("rejects missing handout version / unsynced handout / content hash mismatch", () => {
    const notFound = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence({ handoutVersionId: "hv-other" }),
      source: SOURCE,
    });
    expect(notFound).toEqual([
      {
        itemId: "q1",
        ordinal: 1,
        path: "goldEvidence[0].handoutVersionId",
        reasonCode: "HANDOUT_VERSION_NOT_FOUND",
      },
    ]);

    const unsynced = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence(),
      source: { ...SOURCE, synced: false },
    });
    expect(unsynced.map((issue) => issue.reasonCode)).toEqual(["HANDOUT_NOT_SYNCED"]);

    const badHash = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence({ contentHash: "0".repeat(64) }),
      source: SOURCE,
    });
    expect(badHash.map((issue) => issue.reasonCode)).toEqual(["CONTENT_HASH_MISMATCH"]);

    const inconsistentSource = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence(),
      source: { ...SOURCE, normalizedBodyDigest: "f".repeat(64) },
    });
    expect(inconsistentSource.map((issue) => issue.reasonCode)).toEqual(["CONTENT_HASH_MISMATCH"]);
  });

  it("rejects invalid char ranges, quote mismatch and page issues", () => {
    const invalidRange = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 2,
      evidence: baseEvidence({ charStart: CHAR_END, charEnd: CHAR_START }),
      source: SOURCE,
    });
    expect(invalidRange.map((issue) => issue.reasonCode)).toEqual(["CHAR_RANGE_INVALID"]);

    const overrun = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence({ charEnd: 9999 }),
      source: SOURCE,
    });
    expect(overrun.map((issue) => issue.reasonCode)).toEqual(["CHAR_RANGE_INVALID"]);

    const quoteMismatch = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence({ quote: "进程是资源分配的基本单位" }),
      source: SOURCE,
    });
    expect(quoteMismatch.map((issue) => issue.reasonCode)).toEqual(["QUOTE_MISMATCH"]);

    const pageMissingReason = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence({ page: null }),
      source: SOURCE,
    });
    expect(pageMissingReason.map((issue) => issue.reasonCode)).toEqual([
      "PAGE_UNAVAILABLE_REASON_INVALID",
    ]);
    const pageWithReason = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence({ pageUnavailableReason: "PAGE_INFO_UNAVAILABLE" }),
      source: SOURCE,
    });
    expect(pageWithReason.map((issue) => issue.reasonCode)).toEqual([
      "PAGE_UNAVAILABLE_REASON_INVALID",
    ]);

    const pageUnavailable = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence({ page: null, pageUnavailableReason: "PAGE_INFO_UNAVAILABLE" }),
      source: SOURCE,
    });
    expect(pageUnavailable).toEqual([]);

    const pageOutOfRange = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence({ page: 99 }),
      source: SOURCE,
    });
    expect(pageOutOfRange.map((issue) => issue.reasonCode)).toEqual(["PAGE_OUT_OF_RANGE"]);

    const pageMismatch = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence({ page: 2 }),
      source: SOURCE,
    });
    expect(pageMismatch.map((issue) => issue.reasonCode)).toEqual(["PAGE_MISMATCH"]);

    // 跨页锚点（"包括先来" 跨第 2 / 3 页）：覆盖页 {2, 3} 均通过。
    const crossStart = codePointOffsetOf("包括先来");
    const crossPageOk = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence({
        charStart: crossStart,
        charEnd: crossStart + 4,
        quote: "包括先来",
        page: 3,
      }),
      source: SOURCE,
    });
    expect(crossPageOk).toEqual([]);
  });

  it("rejects heading paths that cannot be located in the structure tree", () => {
    const missing = validateGoldEvidenceAnchor({
      itemId: "q1",
      ordinal: 1,
      evidence: baseEvidence({ headingPath: ["第一章 绪论", "不存在的节"] }),
      source: SOURCE,
    });
    expect(missing).toEqual([
      {
        itemId: "q1",
        ordinal: 1,
        path: "goldEvidence[0].headingPath",
        reasonCode: "HEADING_PATH_NOT_FOUND",
      },
    ]);
    expect(canLocateHeadingPath(TREE, [])).toBe(false);
    expect(canLocateHeadingPath(null, ["第一章 绪论"])).toBe(false);
    expect(canLocateHeadingPath(TREE, ["第二章 调度"])).toBe(true);
  });

  it("validates item-level anchors with ordinal numbering and item handoutVersionId consistency", () => {
    const issues = validateItemGoldEvidenceAnchors({
      itemId: "q1",
      handoutVersionId: "hv-1",
      goldEvidence: [
        baseEvidence(),
        baseEvidence({ handoutVersionId: "hv-other" }),
        baseEvidence({ contentHash: "0".repeat(64) }),
      ],
      source: SOURCE,
    });
    expect(
      issues.map((issue) => `${String(issue.ordinal)}:${issue.path}:${issue.reasonCode}`),
    ).toEqual([
      "2:goldEvidence[1].handoutVersionId:HANDOUT_VERSION_NOT_FOUND",
      "3:goldEvidence[2].contentHash:CONTENT_HASH_MISMATCH",
    ]);
  });

  it("computes covering pages from paragraph pageSegments", () => {
    expect(coveringPagesForRange(PARAGRAPHS, CHAR_START, CHAR_END)).toEqual([1]);
    const from = codePointOffsetOf("包括先来");
    expect(coveringPagesForRange(PARAGRAPHS, from, from + 4)).toEqual([2, 3]);
  });
});
