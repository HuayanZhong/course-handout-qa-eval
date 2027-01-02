import { describe, expect, it } from "vitest";

import { buildStructureTree } from "../../src/structure/build-structure-tree.ts";
import { assertStructureInvariants } from "../../src/structure/recompute-ranges.ts";
import { canonicalJson } from "../../src/structure/canonicalize.ts";
import { sliceByCodePoint } from "../../src/text/code-point.ts";
import type { ExtractedBlock } from "@handout/contracts";

import { makeBlock, singlePageBlock } from "./helpers.ts";

function richBlocks(): ExtractedBlock[] {
  return [
    singlePageBlock({
      order: 0,
      kind: "heading",
      text: "第一章 绪论",
      page: 1,
      headingLevelHint: 1,
    }),
    makeBlock({
      order: 1,
      kind: "paragraph",
      text: "跨页段落前半\n后半",
      pageRuns: [
        { page: 1, start: 0, end: 7 },
        { page: 2, start: 7, end: 9 },
      ],
    }),
    singlePageBlock({
      order: 2,
      kind: "heading",
      text: "1.1 基本概念",
      page: 2,
      headingLevelHint: 2,
    }),
    singlePageBlock({ order: 3, kind: "paragraph", text: "概念段落 A😀B", page: 2 }),
    singlePageBlock({
      order: 4,
      kind: "heading",
      text: "1.1.1 细节",
      page: 2,
      headingLevelHint: 3,
    }),
    singlePageBlock({ order: 5, kind: "paragraph", text: "细节段落", page: 2 }),
    singlePageBlock({
      order: 6,
      kind: "heading",
      text: "1.1.1.1 四级标题",
      page: 2,
      headingLevelHint: 4,
    }),
    singlePageBlock({ order: 7, kind: "paragraph", text: "四级标题下段落", page: 2 }),
    singlePageBlock({
      order: 8,
      kind: "heading",
      text: "第二章 进阶",
      page: 3,
      headingLevelHint: 1,
    }),
    singlePageBlock({ order: 9, kind: "paragraph", text: "第二章正文", page: 3 }),
  ];
}

function buildRich(handoutVersionId = "hv-1") {
  return buildStructureTree({
    handoutVersionId,
    totalPages: 3,
    pageIndexKind: "pdf_physical",
    blocks: richBlocks(),
  });
}

describe("buildStructureTree (AC-09 ~ AC-14 pure functions)", () => {
  it("builds a legal hierarchy with stable IDs, levels and parents", () => {
    const result = buildRich();
    const nodes = result.tree.nodes;
    expect(nodes.map((node) => node.nodeId)).toEqual([
      "node-chapter-0001",
      "node-paragraph-0001",
      "node-section-0001",
      "node-paragraph-0002",
      "node-subsection-0001",
      "node-paragraph-0003",
      "node-subsection-0002",
      "node-paragraph-0004",
      "node-chapter-0002",
      "node-paragraph-0005",
    ]);
    expect(nodes.map((node) => node.nodeType)).toEqual([
      "chapter",
      "paragraph",
      "section",
      "paragraph",
      "subsection",
      "paragraph",
      "subsection",
      "paragraph",
      "chapter",
      "paragraph",
    ]);
    const byId = new Map(nodes.map((node) => [node.nodeId, node]));
    expect(byId.get("node-chapter-0001")?.parentId).toBe("hv-1");
    expect(byId.get("node-chapter-0001")?.childIds).toEqual([
      "node-paragraph-0001",
      "node-section-0001",
    ]);
    expect(byId.get("node-section-0001")?.childIds).toEqual([
      "node-paragraph-0002",
      "node-subsection-0001",
      "node-subsection-0002",
    ]);
    expect(byId.get("node-subsection-0001")?.childIds).toEqual(["node-paragraph-0003"]);
    expect(byId.get("node-subsection-0002")?.childIds).toEqual(["node-paragraph-0004"]);
    expect(byId.get("node-chapter-0002")?.childIds).toEqual(["node-paragraph-0005"]);
    expect(result.tree.rootId).toBe("hv-1");
    expect(result.tree.structureVersion).toBe(1);
    expect(() =>
      assertStructureInvariants(result.tree, result.sequence, result.snapshot),
    ).not.toThrow();
  });

  it("derives paragraph-only normalizedBodyText and exact code point ranges (A1/A2)", () => {
    const result = buildRich();
    const sequence = result.sequence;
    expect(sequence.normalizedBodyText).toBe(
      "跨页段落前半后半\n概念段落 A😀B\n细节段落\n四级标题下段落\n第二章正文",
    );
    expect(sequence.normalizedBodyText).not.toContain("第一章 绪论");
    expect(sequence.normalizedBodyText).not.toContain("1.1 基本概念");
    expect(sequence.paragraphs.map((paragraph) => paragraph.text)).toEqual([
      "跨页段落前半后半",
      "概念段落 A😀B",
      "细节段落",
      "四级标题下段落",
      "第二章正文",
    ]);
    expect(
      sequence.paragraphs.map((paragraph) => [paragraph.charStart, paragraph.charEnd]),
    ).toEqual([
      [0, 8],
      [9, 17],
      [18, 22],
      [23, 30],
      [31, 36],
    ]);
    for (const paragraph of sequence.paragraphs) {
      expect(
        sliceByCodePoint(sequence.normalizedBodyText, paragraph.charStart, paragraph.charEnd),
      ).toBe(paragraph.text);
      expect(paragraph.charEnd - paragraph.charStart).toBe(Array.from(paragraph.text).length);
      expect(paragraph.paragraphId).toBe(paragraph.nodeId);
    }
    // Emoji occupies 1 code point: "概念段落 A😀B" is 8 code points, not 9 UTF-16 units.
    expect(sequence.paragraphs[1]?.text.length).toBe(9);
    expect((sequence.paragraphs[1]?.charEnd ?? 0) - (sequence.paragraphs[1]?.charStart ?? 0)).toBe(
      8,
    );
  });

  it("computes heading spans as nullable descendant paragraph spans and page ranges as anchors union", () => {
    const result = buildRich();
    const byId = new Map(result.tree.nodes.map((node) => [node.nodeId, node]));
    expect(byId.get("node-chapter-0001")).toMatchObject({
      charStart: 0,
      charEnd: 30,
      pageStart: 1,
      pageEnd: 2,
    });
    expect(byId.get("node-section-0001")).toMatchObject({
      charStart: 9,
      charEnd: 30,
      pageStart: 2,
      pageEnd: 2,
    });
    expect(byId.get("node-subsection-0001")).toMatchObject({ charStart: 18, charEnd: 22 });
    expect(byId.get("node-subsection-0002")).toMatchObject({ charStart: 23, charEnd: 30 });
    expect(byId.get("node-chapter-0002")).toMatchObject({
      charStart: 31,
      charEnd: 36,
      pageStart: 3,
      pageEnd: 3,
    });
  });

  it("emits pageSegments from block pageRuns across page boundaries (A3)", () => {
    const result = buildRich();
    const first = result.sequence.paragraphs[0];
    expect(first).toBeDefined();
    expect(first?.pageStart).toBe(1);
    expect(first?.pageEnd).toBe(2);
    expect(first?.pageSegments).toEqual([
      { page: 1, charStart: 0, charEnd: 6 },
      { page: 2, charStart: 6, charEnd: 8 },
    ]);
    const firstNode = result.tree.nodes.find((node) => node.nodeId === "node-paragraph-0001");
    expect(firstNode).toMatchObject({ pageStart: 1, pageEnd: 2 });
  });

  it("computes pathNodeIds with top-level paragraphs as [nodeId]", () => {
    const result = buildRich();
    expect(result.sequence.paragraphs.map((paragraph) => paragraph.pathNodeIds)).toEqual([
      ["node-chapter-0001", "node-paragraph-0001"],
      ["node-chapter-0001", "node-section-0001", "node-paragraph-0002"],
      ["node-chapter-0001", "node-section-0001", "node-subsection-0001", "node-paragraph-0003"],
      ["node-chapter-0001", "node-section-0001", "node-subsection-0002", "node-paragraph-0004"],
      ["node-chapter-0002", "node-paragraph-0005"],
    ]);
  });

  it("is deterministic across double runs and ignores handoutVersionId for content hash (AC-14)", () => {
    const first = buildRich("hv-A");
    const second = buildRich("hv-B");
    expect(second.tree.nodes).toEqual(
      first.tree.nodes.map((node) =>
        node.parentId === "hv-A" ? { ...node, parentId: "hv-B" } : node,
      ),
    );
    expect(second.sequence).toEqual({ ...first.sequence, handoutVersionId: "hv-B" });
    expect(second.snapshot.nodes).toEqual(
      first.snapshot.nodes.map((node) =>
        node.parentId === "hv-A" ? { ...node, parentId: "hv-B" } : node,
      ),
    );
    expect(second.contentHash).toBe(first.contentHash);
    expect(canonicalJson(buildRich("hv-A"))).toBe(canonicalJson(first));
  });

  it("supports no-heading handouts: all paragraphs attach to root without forged headings (AC-07)", () => {
    const result = buildStructureTree({
      handoutVersionId: "hv-no-heading",
      totalPages: 2,
      pageIndexKind: "pptx_slide",
      blocks: [
        singlePageBlock({ order: 0, kind: "paragraph", text: "第一段正文", page: 1 }),
        singlePageBlock({ order: 1, kind: "paragraph", text: "第二段正文", page: 2 }),
      ],
    });
    expect(result.tree.nodes.map((node) => node.nodeType)).toEqual(["paragraph", "paragraph"]);
    expect(result.tree.nodes.every((node) => node.parentId === "hv-no-heading")).toBe(true);
    expect(result.sequence.paragraphs.map((paragraph) => paragraph.pathNodeIds)).toEqual([
      ["node-paragraph-0001"],
      ["node-paragraph-0002"],
    ]);
    expect(result.snapshot.rootChildIds).toEqual(["node-paragraph-0001", "node-paragraph-0002"]);
    assertStructureInvariants(result.tree, result.sequence, result.snapshot);
  });

  it("drops empty-after-normalization blocks and does not move the heading stack", () => {
    const result = buildStructureTree({
      handoutVersionId: "hv-empty-blocks",
      totalPages: 1,
      pageIndexKind: "docx_logical_page",
      blocks: [
        singlePageBlock({
          order: 0,
          kind: "heading",
          text: "   \n ",
          page: 1,
          headingLevelHint: 1,
        }),
        singlePageBlock({ order: 1, kind: "paragraph", text: "独立段落", page: 1 }),
        singlePageBlock({
          order: 2,
          kind: "heading",
          text: "第一章",
          page: 1,
          headingLevelHint: 1,
        }),
        singlePageBlock({ order: 3, kind: "paragraph", text: "   ", page: 1 }),
        singlePageBlock({ order: 4, kind: "paragraph", text: "章内段落", page: 1 }),
      ],
    });
    expect(result.sequence.paragraphs.map((paragraph) => paragraph.text)).toEqual([
      "独立段落",
      "章内段落",
    ]);
    expect(result.sequence.paragraphs[0]?.pathNodeIds).toEqual(["node-paragraph-0001"]);
    expect(result.sequence.paragraphs[1]?.pathNodeIds).toEqual([
      "node-chapter-0001",
      "node-paragraph-0002",
    ]);
    assertStructureInvariants(result.tree, result.sequence, result.snapshot);
  });

  it("maps headingLevelHint: null -> chapter, 6 -> subsection, and keeps skipped levels legal", () => {
    const result = buildStructureTree({
      handoutVersionId: "hv-levels",
      totalPages: 1,
      pageIndexKind: "pdf_physical",
      blocks: [
        singlePageBlock({ order: 0, kind: "heading", text: "默认标题", page: 1 }),
        singlePageBlock({
          order: 1,
          kind: "heading",
          text: "六级标题",
          page: 1,
          headingLevelHint: 6,
        }),
        singlePageBlock({ order: 2, kind: "paragraph", text: "正文", page: 1 }),
      ],
    });
    const byId = new Map(result.tree.nodes.map((node) => [node.nodeId, node]));
    expect(byId.get("node-chapter-0001")).toMatchObject({
      level: 1,
      title: "默认标题",
      parentId: "hv-levels",
    });
    expect(byId.get("node-subsection-0001")).toMatchObject({
      level: 3,
      title: "六级标题",
      parentId: "node-chapter-0001",
    });
    expect(byId.get("node-subsection-0001")?.charStart).toBe(0);
    expect(byId.get("node-subsection-0001")?.charEnd).toBe(2);
    assertStructureInvariants(result.tree, result.sequence, result.snapshot);
  });

  it("keeps headings with no descendant paragraphs at null char ranges", () => {
    const result = buildStructureTree({
      handoutVersionId: "hv-no-body",
      totalPages: 1,
      pageIndexKind: "pdf_physical",
      blocks: [
        singlePageBlock({ order: 0, kind: "heading", text: "空章", page: 1, headingLevelHint: 1 }),
        singlePageBlock({ order: 1, kind: "heading", text: "空节", page: 1, headingLevelHint: 2 }),
      ],
    });
    expect(
      result.tree.nodes.every((node) => node.charStart === null && node.charEnd === null),
    ).toBe(true);
    expect(result.tree.nodes.map((node) => node.pageStart)).toEqual([1, 1]);
    expect(result.sequence.paragraphs).toEqual([]);
    expect(result.sequence.normalizedBodyText).toBe("");
    assertStructureInvariants(result.tree, result.sequence, result.snapshot);
  });

  it("anchors nodes on the page of the first retained character after trimming", () => {
    const result = buildStructureTree({
      handoutVersionId: "hv-anchor",
      totalPages: 2,
      pageIndexKind: "pdf_physical",
      blocks: [
        makeBlock({
          order: 0,
          kind: "paragraph",
          text: "\nHello",
          pageRuns: [
            { page: 1, start: 0, end: 1 },
            { page: 2, start: 1, end: 6 },
          ],
        }),
      ],
    });
    expect(result.sequence.paragraphs[0]).toMatchObject({
      text: "Hello",
      pageStart: 2,
      pageEnd: 2,
      pageSegments: [{ page: 2, charStart: 0, charEnd: 5 }],
    });
    expect(result.tree.nodes[0]).toMatchObject({ pageStart: 2, pageEnd: 2 });
    assertStructureInvariants(result.tree, result.sequence, result.snapshot);
  });

  it("produces a legal empty tree and empty sequence when no extractable blocks remain", () => {
    const result = buildStructureTree({
      handoutVersionId: "hv-empty",
      totalPages: 1,
      pageIndexKind: "pdf_physical",
      blocks: [singlePageBlock({ order: 0, kind: "paragraph", text: " \n ", page: 1 })],
    });
    expect(result.tree.nodes).toEqual([]);
    expect(result.sequence.paragraphs).toEqual([]);
    expect(result.sequence.normalizedBodyText).toBe("");
    expect(result.contentHash).toMatch(/^[0-9a-f]{64}$/);
    assertStructureInvariants(result.tree, result.sequence, result.snapshot);
  });

  it("orders siblings by their block order in the source document (AC-13)", () => {
    const result = buildStructureTree({
      handoutVersionId: "hv-order",
      totalPages: 1,
      pageIndexKind: "pdf_physical",
      blocks: [
        singlePageBlock({ order: 5, kind: "paragraph", text: "第二", page: 1 }),
        singlePageBlock({ order: 1, kind: "paragraph", text: "第一", page: 1 }),
        singlePageBlock({ order: 3, kind: "paragraph", text: "第三", page: 1 }),
      ],
    });
    expect(result.sequence.paragraphs.map((paragraph) => paragraph.text)).toEqual([
      "第一",
      "第三",
      "第二",
    ]);
    expect(result.snapshot.rootChildIds).toEqual([
      "node-paragraph-0001",
      "node-paragraph-0002",
      "node-paragraph-0003",
    ]);
  });
});
