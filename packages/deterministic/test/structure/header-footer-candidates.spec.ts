import { describe, expect, it } from "vitest";

import {
  deletePreviewResultSchema,
  listHeaderFooterCandidatesResultSchema,
} from "@handout/contracts/ipc";

import { applyCorrection } from "../../src/structure/apply-correction.ts";
import { buildStructureTree } from "../../src/structure/build-structure-tree.ts";
import { canonicalJson } from "../../src/structure/canonicalize.ts";
import {
  listHeaderFooterCandidates,
  previewDeleteStructure,
  resolveHeaderFooterCandidates,
} from "../../src/structure/header-footer-candidates.ts";
import { assertStructureInvariants } from "../../src/structure/recompute-ranges.ts";
import { singlePageBlock } from "./helpers.ts";

const CORRECTED_BY = { kind: "local" as const, id: "local-user-1" };
const CORRECTED_AT = "2027-01-01T00:00:00Z";

function repeatedHeaderFooterBlocks() {
  return [
    singlePageBlock({ order: 0, kind: "paragraph", text: "数据结构课程讲义", page: 1 }),
    singlePageBlock({
      order: 1,
      kind: "heading",
      text: "第一章 绪论",
      page: 1,
      headingLevelHint: 1,
    }),
    singlePageBlock({ order: 2, kind: "paragraph", text: "第一章正文内容", page: 1 }),
    singlePageBlock({ order: 3, kind: "paragraph", text: "第 1 页", page: 1 }),
    singlePageBlock({ order: 4, kind: "paragraph", text: "数据结构课程讲义", page: 2 }),
    singlePageBlock({
      order: 5,
      kind: "heading",
      text: "第二章 进阶",
      page: 2,
      headingLevelHint: 1,
    }),
    singlePageBlock({ order: 6, kind: "paragraph", text: "第二章正文内容", page: 2 }),
    singlePageBlock({ order: 7, kind: "paragraph", text: "第 2 页", page: 2 }),
  ];
}

function expectRejected(
  result: ReturnType<typeof applyCorrection>,
  code: string,
  reasonCode: string,
): void {
  if (result.ok) {
    throw new Error(`expected rejection ${code}/${reasonCode}, got ok`);
  }
  expect(result.code).toBe(code);
  expect(result.reasonCode).toBe(reasonCode);
}

function buildRepeated() {
  return buildStructureTree({
    handoutVersionId: "hv-footer",
    totalPages: 2,
    pageIndexKind: "pdf_physical",
    blocks: repeatedHeaderFooterBlocks(),
  });
}

function buildNoCandidates() {
  return buildStructureTree({
    handoutVersionId: "hv-clean",
    totalPages: 2,
    pageIndexKind: "pdf_physical",
    blocks: [
      singlePageBlock({ order: 0, kind: "paragraph", text: "第一页正文", page: 1 }),
      singlePageBlock({ order: 1, kind: "paragraph", text: "第二页正文", page: 2 }),
    ],
  });
}

function buildBodyRepeatedInMiddle() {
  return buildStructureTree({
    handoutVersionId: "hv-middle",
    totalPages: 2,
    pageIndexKind: "pdf_physical",
    blocks: [
      singlePageBlock({ order: 0, kind: "paragraph", text: "页首甲", page: 1 }),
      singlePageBlock({ order: 1, kind: "paragraph", text: "重复正文", page: 1 }),
      singlePageBlock({ order: 2, kind: "paragraph", text: "页尾甲", page: 1 }),
      singlePageBlock({ order: 3, kind: "paragraph", text: "页首乙", page: 2 }),
      singlePageBlock({ order: 4, kind: "paragraph", text: "重复正文", page: 2 }),
      singlePageBlock({ order: 5, kind: "paragraph", text: "页尾乙", page: 2 }),
    ],
  });
}

describe("header-footer-candidates (headerFooterRuleVersion v1)", () => {
  it("detects repeated edge paragraphs across pages and returns schema-valid groups", () => {
    const built = buildRepeated();
    const result = listHeaderFooterCandidates({ sequence: built.sequence });
    expect(result.schemaVersion).toBe(1);
    expect(result.ruleVersion).toBe("v1");
    expect(result.groups).toHaveLength(1);
    const group = result.groups[0];
    expect(group).toBeDefined();
    expect(group).toMatchObject({
      normalizedTextPreview: "数据结构课程讲义",
      paragraphIds: ["node-paragraph-0001", "node-paragraph-0004"],
      pages: [1, 2],
      reason: "repeated_across_pages",
      ruleVersion: "v1",
    });
    expect(group?.groupKey).toMatch(/^hf-v1-repeated-[0-9a-f]{12}$/);
    expect(() => listHeaderFooterCandidatesResultSchema.parse(result)).not.toThrow();
  });

  it("returns candidate paragraphIds in reading order across interleaved groups", () => {
    const built = buildStructureTree({
      handoutVersionId: "hv-interleaved",
      totalPages: 2,
      pageIndexKind: "pdf_physical",
      blocks: [
        singlePageBlock({ order: 0, kind: "paragraph", text: "页首", page: 1 }),
        singlePageBlock({ order: 1, kind: "paragraph", text: "页尾", page: 1 }),
        singlePageBlock({ order: 2, kind: "paragraph", text: "页首", page: 2 }),
        singlePageBlock({ order: 3, kind: "paragraph", text: "页尾", page: 2 }),
      ],
    });
    const resolved = resolveHeaderFooterCandidates(built.sequence);
    expect(resolved.groups).toHaveLength(2);
    expect(resolved.paragraphIds).toEqual([
      "node-paragraph-0001",
      "node-paragraph-0002",
      "node-paragraph-0003",
      "node-paragraph-0004",
    ]);
  });

  it("does not treat repeated body text in the middle of pages as candidates", () => {
    const built = buildBodyRepeatedInMiddle();
    const result = listHeaderFooterCandidates({ sequence: built.sequence });
    expect(result.groups).toEqual([]);
  });

  it("previews repeated_text candidates without side effects and with empty no-hit semantics", () => {
    const built = buildRepeated();
    const preview = previewDeleteStructure({
      sequence: built.sequence,
      mode: "repeated_text",
    });
    expect(() => deletePreviewResultSchema.parse(preview)).not.toThrow();
    expect(preview.ruleVersion).toBe("v1");
    expect(preview.estimatedAffectedCount).toBe(2);
    expect(preview.hits.map((hit) => hit.paragraphId)).toEqual([
      "node-paragraph-0001",
      "node-paragraph-0004",
    ]);
    expect(preview.hits.every((hit) => hit.isHeaderFooterCandidate)).toBe(true);
    expect(preview.hits[0]?.groupKey).toMatch(/^hf-v1-repeated-[0-9a-f]{12}$/);

    const selectedNonCandidate = previewDeleteStructure({
      sequence: built.sequence,
      mode: "selected",
      nodeIds: ["node-paragraph-0002"],
    });
    expect(selectedNonCandidate.hits).toEqual([
      {
        paragraphId: "node-paragraph-0002",
        page: 1,
        textPreview: "第一章正文内容",
        isHeaderFooterCandidate: false,
        groupKey: null,
      },
    ]);
    expect(selectedNonCandidate.estimatedAffectedCount).toBe(1);

    const emptySelection = previewDeleteStructure({
      sequence: built.sequence,
      mode: "selected",
      nodeIds: [],
    });
    expect(emptySelection.hits).toEqual([]);
    expect(emptySelection.estimatedAffectedCount).toBe(0);

    const clean = buildNoCandidates();
    const noHits = previewDeleteStructure({ sequence: clean.sequence, mode: "repeated_text" });
    expect(noHits.hits).toEqual([]);
    expect(noHits.estimatedAffectedCount).toBe(0);
  });

  it("deletes repeated_text candidates and reflows ranges / pageSegments deterministically", () => {
    const built = buildRepeated();
    const beforeSnapshot = canonicalJson(built.snapshot);
    const result = applyCorrection({
      tree: built.tree,
      snapshot: built.snapshot,
      correction: { type: "delete_header_footer", mode: "repeated_text" },
      correctedBy: CORRECTED_BY,
      correctedAt: CORRECTED_AT,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(canonicalJson(built.snapshot)).toBe(beforeSnapshot);
    expect(result.tree.structureVersion).toBe(2);
    expect(result.sequence.normalizedBodyText).toBe(
      "第一章正文内容\n第 1 页\n第二章正文内容\n第 2 页",
    );
    expect(result.sequence.paragraphs.map((paragraph) => paragraph.nodeId)).toEqual([
      "node-paragraph-0002",
      "node-paragraph-0003",
      "node-paragraph-0005",
      "node-paragraph-0006",
    ]);
    expect(
      result.sequence.paragraphs.map((paragraph) => [paragraph.charStart, paragraph.charEnd]),
    ).toEqual([
      [0, 7],
      [8, 13],
      [14, 21],
      [22, 27],
    ]);
    expect(
      result.sequence.paragraphs.map((paragraph) =>
        paragraph.pageSegments?.map((segment) => segment.page),
      ),
    ).toEqual([[1], [1], [2], [2]]);
    expect(result.correction).toMatchObject({
      correctionType: "delete_header_footer",
      correctionId: "c-hv-footer-v2",
      beforeStructureVersion: 1,
      afterStructureVersion: 2,
      params: {
        mode: "repeated_text",
        nodeIds: ["node-paragraph-0001", "node-paragraph-0004"],
        ruleVersion: "v1",
      },
      affectedNodeIds: ["node-paragraph-0001", "node-paragraph-0004"],
      predecessorNodeIds: [],
    });
    expect(result.tree.nodes.some((node) => node.text === "数据结构课程讲义")).toBe(false);
    expect(() =>
      assertStructureInvariants(result.tree, result.sequence, result.snapshot),
    ).not.toThrow();
  });

  it("supports selected-mode deletion of a candidate paragraph", () => {
    const built = buildRepeated();
    const result = applyCorrection({
      tree: built.tree,
      snapshot: built.snapshot,
      correction: {
        type: "delete_header_footer",
        mode: "selected",
        nodeIds: ["node-paragraph-0004", "node-paragraph-0001"],
      },
      correctedBy: CORRECTED_BY,
      correctedAt: CORRECTED_AT,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    // params.nodeIds are recorded in pre-deletion DFS order, not input order.
    expect(result.correction.params).toEqual({
      mode: "selected",
      nodeIds: ["node-paragraph-0001", "node-paragraph-0004"],
      ruleVersion: "v1",
    });
    expect(result.correction.affectedNodeIds).toEqual([
      "node-paragraph-0001",
      "node-paragraph-0004",
    ]);
    assertStructureInvariants(result.tree, result.sequence, result.snapshot);
  });

  it("rejects invalid deletions without mutating the input snapshot", () => {
    const built = buildRepeated();
    const before = canonicalJson(built.snapshot);
    const cases: {
      correction: Parameters<typeof applyCorrection>[0]["correction"];
      code: string;
      reasonCode: string;
    }[] = [
      {
        correction: { type: "delete_header_footer", mode: "selected" },
        code: "CORRECTION_REJECTED",
        reasonCode: "SELECTION_REQUIRED",
      },
      {
        correction: {
          type: "delete_header_footer",
          mode: "selected",
          nodeIds: ["node-paragraph-0002"],
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "DELETE_ONLY_HEADER_FOOTER_ALLOWED",
      },
      {
        correction: {
          type: "delete_header_footer",
          mode: "selected",
          nodeIds: ["node-chapter-0001"],
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "DELETE_ONLY_HEADER_FOOTER_ALLOWED",
      },
      {
        correction: {
          type: "delete_header_footer",
          mode: "selected",
          nodeIds: ["node-paragraph-9999"],
        },
        code: "NODE_NOT_FOUND",
        reasonCode: "NODE_NOT_FOUND",
      },
      {
        correction: {
          type: "delete_header_footer",
          mode: "repeated_text",
          nodeIds: ["node-paragraph-0002"],
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "DELETE_ONLY_HEADER_FOOTER_ALLOWED",
      },
      {
        correction: { type: "delete_header_footer", mode: "repeated_text", nodeIds: [] },
        code: "CORRECTION_REJECTED",
        reasonCode: "SELECTION_REQUIRED",
      },
    ];
    for (const testCase of cases) {
      const result = applyCorrection({
        tree: built.tree,
        snapshot: built.snapshot,
        correction: testCase.correction,
        correctedBy: CORRECTED_BY,
        correctedAt: CORRECTED_AT,
      });
      expectRejected(result, testCase.code, testCase.reasonCode);
    }
    expect(canonicalJson(built.snapshot)).toBe(before);
  });

  it("rejects repeated_text when no candidates exist", () => {
    const built = buildNoCandidates();
    const result = applyCorrection({
      tree: built.tree,
      snapshot: built.snapshot,
      correction: { type: "delete_header_footer", mode: "repeated_text" },
      correctedBy: CORRECTED_BY,
      correctedAt: CORRECTED_AT,
    });
    expect(result.ok).toBe(false);
    expectRejected(result, "CORRECTION_REJECTED", "NO_DELETE_CANDIDATES");
  });
});
