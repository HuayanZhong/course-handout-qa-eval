import { describe, expect, it } from "vitest";

import { applyCorrection } from "../../src/structure/apply-correction.ts";
import {
  buildStructureTree,
  type BuildStructureResult,
} from "../../src/structure/build-structure-tree.ts";
import { canonicalJson } from "../../src/structure/canonicalize.ts";
import { assertStructureInvariants } from "../../src/structure/recompute-ranges.ts";
import type { ExtractedBlock } from "@handout/contracts";
import type { CorrectionCommand } from "../../src/structure/apply-correction.ts";

import { singlePageBlock } from "./helpers.ts";

const CORRECTED_BY = { kind: "local" as const, id: "local-user-1" };
const CORRECTED_AT = "2027-01-01T00:00:00Z";

function correctionBlocks(): ExtractedBlock[] {
  return [
    singlePageBlock({
      order: 0,
      kind: "heading",
      text: "第一章 绪论",
      page: 1,
      headingLevelHint: 1,
    }),
    singlePageBlock({ order: 1, kind: "paragraph", text: "第一章正文A", page: 1 }),
    singlePageBlock({
      order: 2,
      kind: "heading",
      text: "1.1 小节甲",
      page: 1,
      headingLevelHint: 2,
    }),
    singlePageBlock({ order: 3, kind: "paragraph", text: "小节甲正文B", page: 1 }),
    singlePageBlock({
      order: 4,
      kind: "heading",
      text: "1.1.1 子节",
      page: 1,
      headingLevelHint: 3,
    }),
    singlePageBlock({ order: 5, kind: "paragraph", text: "子节正文C", page: 1 }),
    singlePageBlock({
      order: 6,
      kind: "heading",
      text: "1.2 小节乙",
      page: 2,
      headingLevelHint: 2,
    }),
    singlePageBlock({ order: 7, kind: "paragraph", text: "小节乙正文D", page: 2 }),
    singlePageBlock({
      order: 8,
      kind: "heading",
      text: "第二章 进阶",
      page: 2,
      headingLevelHint: 1,
    }),
    singlePageBlock({ order: 9, kind: "paragraph", text: "第二章正文E", page: 2 }),
  ];
}

function buildBase(handoutVersionId = "hv-corr") {
  return buildStructureTree({
    handoutVersionId,
    totalPages: 2,
    pageIndexKind: "pdf_physical",
    blocks: correctionBlocks(),
  });
}

function mergeBlocks(): ExtractedBlock[] {
  return [
    singlePageBlock({ order: 0, kind: "heading", text: "第一章", page: 1, headingLevelHint: 1 }),
    singlePageBlock({ order: 1, kind: "paragraph", text: "第一段 alpha", page: 1 }),
    singlePageBlock({ order: 2, kind: "paragraph", text: "第二段 beta", page: 1 }),
    singlePageBlock({ order: 3, kind: "paragraph", text: "第三段 gamma", page: 2 }),
    singlePageBlock({ order: 4, kind: "heading", text: "第二章", page: 2, headingLevelHint: 1 }),
    singlePageBlock({ order: 5, kind: "paragraph", text: "第二章正文", page: 2 }),
  ];
}

function buildMerge() {
  return buildStructureTree({
    handoutVersionId: "hv-merge",
    totalPages: 2,
    pageIndexKind: "pdf_physical",
    blocks: mergeBlocks(),
  });
}

function apply(built: BuildStructureResult, correction: CorrectionCommand) {
  return applyCorrection({
    tree: built.tree,
    snapshot: built.snapshot,
    correction,
    correctedBy: CORRECTED_BY,
    correctedAt: CORRECTED_AT,
  });
}

function expectRejected(result: ReturnType<typeof apply>, code: string, reasonCode: string): void {
  if (result.ok) {
    throw new Error(`expected rejection ${code}/${reasonCode}, got ok`);
  }
  expect(result.code).toBe(code);
  expect(result.reasonCode).toBe(reasonCode);
}

function expectOk(result: ReturnType<typeof apply>) {
  if (!result.ok) {
    throw new Error(
      `expected ok but rejected: ${result.code}/${result.reasonCode}: ${result.message}`,
    );
  }
  assertStructureInvariants(result.tree, result.sequence, result.snapshot);
  return result;
}

function paragraphRanges(built: BuildStructureResult): [number, number][] {
  return built.sequence.paragraphs.map((paragraph) => [paragraph.charStart, paragraph.charEnd]);
}

describe("applyCorrection: change_level", () => {
  it("promotes a section under the virtual root right after its original parent", () => {
    const built = buildBase();
    const beforeTree = canonicalJson(built.tree);
    const result = expectOk(
      apply(built, { type: "change_level", nodeId: "node-section-0002", action: "promote" }),
    );
    expect(canonicalJson(built.tree)).toBe(beforeTree);
    expect(result.tree.structureVersion).toBe(2);
    expect(result.snapshot.rootChildIds).toEqual([
      "node-chapter-0001",
      "node-section-0002",
      "node-chapter-0002",
    ]);
    const byId = new Map(result.tree.nodes.map((node) => [node.nodeId, node]));
    expect(byId.get("node-section-0002")?.parentId).toBe("hv-corr");
    expect(byId.get("node-chapter-0001")?.childIds).toEqual([
      "node-paragraph-0001",
      "node-section-0001",
    ]);
    expect(byId.get("node-chapter-0001")).toMatchObject({
      pageStart: 1,
      pageEnd: 1,
      charStart: 0,
      charEnd: 19,
    });
    expect(
      result.sequence.paragraphs.find((paragraph) => paragraph.nodeId === "node-paragraph-0004")
        ?.pathNodeIds,
    ).toEqual(["node-section-0002", "node-paragraph-0004"]);
    expect(result.correction).toMatchObject({
      correctionType: "change_level",
      correctionId: "c-hv-corr-v2",
      params: {
        nodeId: "node-section-0002",
        action: "promote",
        previousParentId: "node-chapter-0001",
      },
      affectedNodeIds: ["node-section-0002", "node-paragraph-0004"],
      predecessorNodeIds: [],
      beforeStructureVersion: 1,
      afterStructureVersion: 2,
    });
    expect(result.contentHash).not.toBe(built.contentHash);
  });

  it("ignores insertIndex on promote / demote", () => {
    const built = buildBase();
    const withIndex = expectOk(
      apply(built, {
        type: "change_level",
        nodeId: "node-section-0002",
        action: "promote",
        insertIndex: 999,
      }),
    );
    const withoutIndex = expectOk(
      apply(built, { type: "change_level", nodeId: "node-section-0002", action: "promote" }),
    );
    expect(canonicalJson(withIndex.tree)).toBe(canonicalJson(withoutIndex.tree));
    expect(withIndex.correction.params).toEqual(withoutIndex.correction.params);
  });

  it("rejects promoting top-level nodes with ROOT_CANNOT_PROMOTE", () => {
    const built = buildBase();
    const nodeIds = ["node-chapter-0001", "node-chapter-0002"];
    expect(nodeIds).toHaveLength(2);
    for (const nodeId of nodeIds) {
      const result = apply(built, { type: "change_level", nodeId, action: "promote" });
      expectRejected(result, "CORRECTION_REJECTED", "ROOT_CANNOT_PROMOTE");
    }
  });

  it("reparents with insertIndex in the legal range and reflows paragraphs / ranges", () => {
    const built = buildBase();
    const result = expectOk(
      apply(built, {
        type: "change_level",
        nodeId: "node-paragraph-0001",
        action: "reparent",
        newParentId: "node-section-0002",
        insertIndex: 1,
      }),
    );
    expect(result.sequence.normalizedBodyText).toBe(
      "小节甲正文B\n子节正文C\n小节乙正文D\n第一章正文A\n第二章正文E",
    );
    expect(paragraphRanges(result)).toEqual([
      [0, 6],
      [7, 12],
      [13, 19],
      [20, 26],
      [27, 33],
    ]);
    expect(result.sequence.paragraphs[3]?.nodeId).toBe("node-paragraph-0001");
    expect(result.sequence.paragraphs[3]?.pathNodeIds).toEqual([
      "node-chapter-0001",
      "node-section-0002",
      "node-paragraph-0001",
    ]);
    expect(result.correction).toMatchObject({
      params: {
        nodeId: "node-paragraph-0001",
        action: "reparent",
        newParentId: "node-section-0002",
        previousParentId: "node-chapter-0001",
        insertIndex: 1,
      },
      affectedNodeIds: ["node-paragraph-0001"],
    });
  });

  it("reparents to the virtual root and produces pathNodeIds=[nodeId] for root-level paragraphs", () => {
    const built = buildBase();
    const result = expectOk(
      apply(built, {
        type: "change_level",
        nodeId: "node-paragraph-0001",
        action: "reparent",
        newParentId: "hv-corr",
        insertIndex: 0,
      }),
    );
    expect(result.snapshot.rootChildIds).toEqual([
      "node-paragraph-0001",
      "node-chapter-0001",
      "node-chapter-0002",
    ]);
    expect(result.sequence.paragraphs[0]?.pathNodeIds).toEqual(["node-paragraph-0001"]);
    const ch1 = result.tree.nodes.find((node) => node.nodeId === "node-chapter-0001");
    expect(ch1).toMatchObject({ charStart: 7, charEnd: 26, pageStart: 1, pageEnd: 2 });
  });

  it("rejects reparent with missing / invalid targets and out-of-range insertIndex", () => {
    const built = buildBase();
    const cases: {
      correction: CorrectionCommand;
      code: string;
      reasonCode: string;
    }[] = [
      {
        correction: {
          type: "change_level",
          nodeId: "node-section-0001",
          action: "reparent",
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "ILLEGAL_PARENT_CHILD",
      },
      {
        correction: {
          type: "change_level",
          nodeId: "node-chapter-0001",
          action: "reparent",
          newParentId: "node-chapter-0001",
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "TARGET_IS_SELF_OR_DESCENDANT",
      },
      {
        correction: {
          type: "change_level",
          nodeId: "node-section-0001",
          action: "reparent",
          newParentId: "node-subsection-0001",
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "TARGET_IS_SELF_OR_DESCENDANT",
      },
      {
        correction: {
          type: "change_level",
          nodeId: "node-paragraph-0001",
          action: "reparent",
          newParentId: "node-paragraph-0002",
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "ILLEGAL_PARENT_CHILD",
      },
      {
        correction: {
          type: "change_level",
          nodeId: "node-chapter-0002",
          action: "reparent",
          newParentId: "node-section-0001",
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "ILLEGAL_PARENT_CHILD",
      },
      {
        correction: {
          type: "change_level",
          nodeId: "node-paragraph-0001",
          action: "reparent",
          newParentId: "node-section-0002",
          insertIndex: 2,
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "INSERT_INDEX_OUT_OF_RANGE",
      },
      {
        correction: {
          type: "change_level",
          nodeId: "node-paragraph-0001",
          action: "reparent",
          newParentId: "node-section-0002",
          insertIndex: -1,
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "INSERT_INDEX_OUT_OF_RANGE",
      },
      {
        correction: {
          type: "change_level",
          nodeId: "node-paragraph-0001",
          action: "reparent",
          newParentId: "node-section-9999",
        },
        code: "NODE_NOT_FOUND",
        reasonCode: "NODE_NOT_FOUND",
      },
      {
        correction: {
          type: "change_level",
          nodeId: "node-paragraph-9999",
          action: "reparent",
          newParentId: "hv-corr",
        },
        code: "NODE_NOT_FOUND",
        reasonCode: "NODE_NOT_FOUND",
      },
    ];
    const before = canonicalJson(built.snapshot);
    for (const testCase of cases) {
      const result = apply(built, testCase.correction);
      expectRejected(result, testCase.code, testCase.reasonCode);
    }
    expect(canonicalJson(built.snapshot)).toBe(before);
  });

  it("supports demote after reparent created a previous heading sibling with a lower level", () => {
    const built = buildBase();
    const reparented = expectOk(
      apply(built, {
        type: "change_level",
        nodeId: "node-subsection-0001",
        action: "reparent",
        newParentId: "node-chapter-0001",
        insertIndex: 2,
      }),
    );
    expect(reparented.correction.params).toEqual({
      nodeId: "node-subsection-0001",
      action: "reparent",
      newParentId: "node-chapter-0001",
      previousParentId: "node-section-0001",
      insertIndex: 2,
    });
    const demoted = expectOk(
      apply(reparented, {
        type: "change_level",
        nodeId: "node-subsection-0001",
        action: "demote",
      }),
    );
    expect(demoted.correction).toMatchObject({
      correctionType: "change_level",
      correctionId: "c-hv-corr-v3",
      params: {
        nodeId: "node-subsection-0001",
        action: "demote",
        previousParentId: "node-chapter-0001",
      },
      affectedNodeIds: ["node-subsection-0001", "node-paragraph-0003"],
      predecessorNodeIds: [],
      beforeStructureVersion: 2,
      afterStructureVersion: 3,
    });
    expect(canonicalJson(demoted.tree.nodes)).toBe(canonicalJson(built.tree.nodes));
    expect(demoted.tree.structureVersion).toBe(3);
    expect(demoted.sequence.paragraphs.map((paragraph) => paragraph.pathNodeIds)).toEqual(
      built.sequence.paragraphs.map((paragraph) => paragraph.pathNodeIds),
    );
    expect(demoted.contentHash).toBe(built.contentHash);
  });

  it("rejects demote without a previous heading sibling or with an illegal level", () => {
    const built = buildBase();
    const firstSibling = apply(built, {
      type: "change_level",
      nodeId: "node-section-0001",
      action: "demote",
    });
    expect(firstSibling.ok).toBe(false);
    expectRejected(firstSibling, "CORRECTION_REJECTED", "DEMOTE_NO_PREVIOUS_HEADING_SIBLING");
    const rootFirst = apply(built, {
      type: "change_level",
      nodeId: "node-chapter-0001",
      action: "demote",
    });
    expectRejected(rootFirst, "CORRECTION_REJECTED", "DEMOTE_NO_PREVIOUS_HEADING_SIBLING");
    const sameLevel = apply(built, {
      type: "change_level",
      nodeId: "node-chapter-0002",
      action: "demote",
    });
    expectRejected(sameLevel, "CORRECTION_REJECTED", "ILLEGAL_PARENT_CHILD");
  });
});

describe("applyCorrection: merge_nodes", () => {
  it("merges adjacent same-parent paragraphs with normalizeText(parts.join('\\n')) and full recompute", () => {
    const built = buildMerge();
    const result = expectOk(
      apply(built, {
        type: "merge_nodes",
        nodeIds: ["node-paragraph-0001", "node-paragraph-0002"],
      }),
    );
    expect(result.tree.structureVersion).toBe(2);
    expect(result.correction).toMatchObject({
      correctionType: "merge_nodes",
      correctionId: "c-hv-merge-v2",
      params: { nodeIds: ["node-paragraph-0001", "node-paragraph-0002"] },
      affectedNodeIds: ["node-merged-v2-0001"],
      predecessorNodeIds: ["node-paragraph-0001", "node-paragraph-0002"],
    });
    const merged = result.tree.nodes.find((node) => node.nodeId === "node-merged-v2-0001");
    expect(merged).toMatchObject({
      nodeType: "paragraph",
      level: 4,
      title: null,
      text: "第一段 alpha 第二段 beta",
      parentId: "node-chapter-0001",
      childIds: [],
      charStart: 0,
      charEnd: 18,
      pageStart: 1,
      pageEnd: 1,
    });
    expect(result.sequence.normalizedBodyText).toBe(
      "第一段 alpha 第二段 beta\n第三段 gamma\n第二章正文",
    );
    expect(result.sequence.paragraphs.map((paragraph) => paragraph.nodeId)).toEqual([
      "node-merged-v2-0001",
      "node-paragraph-0003",
      "node-paragraph-0004",
    ]);
    expect(paragraphRanges(result)).toEqual([
      [0, 18],
      [19, 28],
      [29, 34],
    ]);
    expect(result.sequence.paragraphs[0]?.pageSegments).toEqual([
      { page: 1, charStart: 0, charEnd: 18 },
    ]);
    expect(result.tree.nodes.some((node) => node.nodeId === "node-paragraph-0001")).toBe(false);
    expect(result.tree.nodes.some((node) => node.nodeId === "node-paragraph-0002")).toBe(false);
  });

  it("carries page ownership across pages when merging cross-page paragraphs (A3)", () => {
    const built = buildStructureTree({
      handoutVersionId: "hv-cross-merge",
      totalPages: 2,
      pageIndexKind: "pdf_physical",
      blocks: [
        singlePageBlock({
          order: 0,
          kind: "heading",
          text: "第一章",
          page: 1,
          headingLevelHint: 1,
        }),
        singlePageBlock({ order: 1, kind: "paragraph", text: "第一段 alpha", page: 1 }),
        singlePageBlock({ order: 2, kind: "paragraph", text: "第二段 beta", page: 2 }),
      ],
    });
    const result = expectOk(
      apply(built, {
        type: "merge_nodes",
        nodeIds: ["node-paragraph-0001", "node-paragraph-0002"],
      }),
    );
    const merged = result.sequence.paragraphs[0];
    expect(merged?.text).toBe("第一段 alpha 第二段 beta");
    expect(merged?.pageSegments).toEqual([
      { page: 1, charStart: 0, charEnd: 10 },
      { page: 2, charStart: 10, charEnd: 18 },
    ]);
    expect(merged?.pageStart).toBe(1);
    expect(merged?.pageEnd).toBe(2);
    const node = result.tree.nodes.find((item) => item.nodeId === "node-merged-v2-0001");
    expect(node).toMatchObject({ pageStart: 1, pageEnd: 2 });
  });

  it("merges adjacent same-parent headings and concatenates their children in order", () => {
    const built = buildBase();
    const result = expectOk(
      apply(built, {
        type: "merge_nodes",
        nodeIds: ["node-chapter-0001", "node-chapter-0002"],
      }),
    );
    const merged = result.tree.nodes.find((node) => node.nodeId === "node-merged-v2-0001");
    expect(merged).toMatchObject({
      nodeType: "chapter",
      level: 1,
      title: "第一章 绪论第二章 进阶",
      text: null,
      parentId: "hv-corr",
      childIds: [
        "node-paragraph-0001",
        "node-section-0001",
        "node-section-0002",
        "node-paragraph-0005",
      ],
      charStart: 0,
      charEnd: 33,
      pageStart: 1,
      pageEnd: 2,
    });
    const byId = new Map(result.tree.nodes.map((node) => [node.nodeId, node]));
    expect(byId.get("node-section-0001")?.parentId).toBe("node-merged-v2-0001");
    expect(byId.get("node-paragraph-0005")?.parentId).toBe("node-merged-v2-0001");
    expect(result.sequence.paragraphs.map((paragraph) => paragraph.pathNodeIds[0])).toEqual([
      "node-merged-v2-0001",
      "node-merged-v2-0001",
      "node-merged-v2-0001",
      "node-merged-v2-0001",
      "node-merged-v2-0001",
    ]);
    expect(result.correction.affectedNodeIds).toEqual(["node-merged-v2-0001"]);
    expect(result.correction.predecessorNodeIds).toEqual([
      "node-chapter-0001",
      "node-chapter-0002",
    ]);
  });

  it("rejects merging paragraphs whose page order would become non-monotonic", () => {
    const built = buildStructureTree({
      handoutVersionId: "hv-desc",
      totalPages: 2,
      pageIndexKind: "pdf_physical",
      blocks: [
        singlePageBlock({
          order: 0,
          kind: "heading",
          text: "第一章",
          page: 1,
          headingLevelHint: 1,
        }),
        singlePageBlock({ order: 1, kind: "paragraph", text: "第一页段", page: 1 }),
        singlePageBlock({ order: 2, kind: "paragraph", text: "第二页段", page: 2 }),
      ],
    });
    const reordered = expectOk(
      apply(built, {
        type: "change_level",
        nodeId: "node-paragraph-0002",
        action: "reparent",
        newParentId: "node-chapter-0001",
        insertIndex: 0,
      }),
    );
    const result = apply(reordered, {
      type: "merge_nodes",
      nodeIds: ["node-paragraph-0002", "node-paragraph-0001"],
    });
    expect(result.ok).toBe(false);
    expectRejected(result, "CORRECTION_REJECTED", "ILLEGAL_PARENT_CHILD");
  });

  it("rejects invalid merges with the pinned reason codes", () => {
    const merged = buildMerge();
    const base = buildBase();
    const typeMismatch = buildStructureTree({
      handoutVersionId: "hv-mixed",
      totalPages: 1,
      pageIndexKind: "pdf_physical",
      blocks: [
        singlePageBlock({ order: 0, kind: "paragraph", text: "根段落", page: 1 }),
        singlePageBlock({
          order: 1,
          kind: "heading",
          text: "章标题",
          page: 1,
          headingLevelHint: 1,
        }),
        singlePageBlock({ order: 2, kind: "paragraph", text: "正文", page: 1 }),
      ],
    });
    const cases: {
      built: BuildStructureResult;
      correction: CorrectionCommand;
      code: string;
      reasonCode: string;
    }[] = [
      {
        built: merged,
        correction: { type: "merge_nodes", nodeIds: ["node-paragraph-0001"] },
        code: "CORRECTION_REJECTED",
        reasonCode: "MERGE_REQUIRES_AT_LEAST_TWO_SIBLINGS",
      },
      {
        built: merged,
        correction: {
          type: "merge_nodes",
          nodeIds: ["node-paragraph-0001", "node-paragraph-0001"],
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "MERGE_NOT_ADJACENT_SIBLINGS",
      },
      {
        built: merged,
        correction: {
          type: "merge_nodes",
          nodeIds: ["node-paragraph-0002", "node-paragraph-0001"],
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "MERGE_NOT_ADJACENT_SIBLINGS",
      },
      {
        built: merged,
        correction: {
          type: "merge_nodes",
          nodeIds: ["node-paragraph-0001", "node-paragraph-0003"],
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "MERGE_NOT_ADJACENT_SIBLINGS",
      },
      {
        built: base,
        correction: {
          type: "merge_nodes",
          nodeIds: ["node-paragraph-0001", "node-paragraph-0005"],
        },
        code: "CORRECTION_REJECTED",
        reasonCode: "MERGE_CROSS_PARENT_FORBIDDEN",
      },
      {
        built: typeMismatch,
        correction: { type: "merge_nodes", nodeIds: ["node-paragraph-0001", "node-chapter-0001"] },
        code: "CORRECTION_REJECTED",
        reasonCode: "MERGE_TYPE_MISMATCH",
      },
      {
        built: merged,
        correction: {
          type: "merge_nodes",
          nodeIds: ["node-paragraph-0001", "node-paragraph-9999"],
        },
        code: "NODE_NOT_FOUND",
        reasonCode: "NODE_NOT_FOUND",
      },
    ];
    for (const testCase of cases) {
      const before = canonicalJson(testCase.built.snapshot);
      const result = apply(testCase.built, testCase.correction);
      expectRejected(result, testCase.code, testCase.reasonCode);
      expect(canonicalJson(testCase.built.snapshot)).toBe(before);
    }
  });
});

describe("applyCorrection: merge anchor page spans", () => {
  it("preserves the page span of merged headings without descendant paragraphs", () => {
    const built = buildStructureTree({
      handoutVersionId: "hv-empty-headings",
      totalPages: 2,
      pageIndexKind: "pdf_physical",
      blocks: [
        singlePageBlock({
          order: 0,
          kind: "heading",
          text: "第一章",
          page: 1,
          headingLevelHint: 1,
        }),
        singlePageBlock({
          order: 1,
          kind: "heading",
          text: "空节甲",
          page: 1,
          headingLevelHint: 2,
        }),
        singlePageBlock({
          order: 2,
          kind: "heading",
          text: "空节乙",
          page: 2,
          headingLevelHint: 2,
        }),
      ],
    });
    const merged = expectOk(
      apply(built, {
        type: "merge_nodes",
        nodeIds: ["node-section-0001", "node-section-0002"],
      }),
    );
    const mergedNode = merged.tree.nodes.find((node) => node.nodeId === "node-merged-v2-0001");
    expect(mergedNode).toMatchObject({
      nodeType: "section",
      title: "空节甲空节乙",
      charStart: null,
      charEnd: null,
      pageStart: 1,
      pageEnd: 2,
    });
    const chapter = merged.tree.nodes.find((node) => node.nodeId === "node-chapter-0001");
    expect(chapter).toMatchObject({ pageStart: 1, pageEnd: 2 });
    expect(merged.snapshot.nodePageAnchors["node-merged-v2-0001"]).toBe(1);
    expect(merged.snapshot.nodePageAnchorEnds?.["node-merged-v2-0001"]).toBe(2);
  });
});

describe("applyCorrection: revert_to_version", () => {
  it("rebuilds the target snapshot as a new version with a revert_to_version record", () => {
    const built = buildMerge();
    const merged = expectOk(
      apply(built, {
        type: "merge_nodes",
        nodeIds: ["node-paragraph-0001", "node-paragraph-0002"],
      }),
    );
    const reverted = expectOk(
      apply(merged, {
        type: "revert_to_version",
        targetStructureVersion: 1,
        targetSnapshot: built.snapshot,
      }),
    );
    expect(reverted.tree.structureVersion).toBe(3);
    expect(reverted.sequence.structureVersion).toBe(3);
    expect(reverted.snapshot.structureVersion).toBe(3);
    expect(canonicalJson(reverted.tree.nodes)).toBe(canonicalJson(built.tree.nodes));
    expect(reverted.sequence.paragraphs).toEqual(built.sequence.paragraphs);
    expect(reverted.sequence.normalizedBodyText).toBe(built.sequence.normalizedBodyText);
    expect(canonicalJson(reverted.snapshot.nodes)).toBe(canonicalJson(built.snapshot.nodes));
    expect(reverted.contentHash).toBe(built.contentHash);
    expect(reverted.correction).toMatchObject({
      correctionType: "revert_to_version",
      correctionId: "c-hv-merge-v3",
      params: { targetStructureVersion: 1 },
      predecessorNodeIds: [],
      affectedNodeIds: [
        "node-chapter-0001",
        "node-paragraph-0001",
        "node-paragraph-0002",
        "node-merged-v2-0001",
      ],
      beforeStructureVersion: 2,
      afterStructureVersion: 3,
    });
  });

  it("rejects invalid revert targets", () => {
    const built = buildMerge();
    const merged = expectOk(
      apply(built, {
        type: "merge_nodes",
        nodeIds: ["node-paragraph-0001", "node-paragraph-0002"],
      }),
    );
    const cases: { correction: CorrectionCommand }[] = [
      {
        correction: {
          type: "revert_to_version",
          targetStructureVersion: 0,
          targetSnapshot: built.snapshot,
        },
      },
      {
        correction: {
          type: "revert_to_version",
          targetStructureVersion: 2,
          targetSnapshot: merged.snapshot,
        },
      },
      { correction: { type: "revert_to_version", targetStructureVersion: 1 } },
      {
        correction: {
          type: "revert_to_version",
          targetStructureVersion: 2,
          targetSnapshot: built.snapshot,
        },
      },
    ];
    expect(cases).toHaveLength(4);
    for (const testCase of cases) {
      const result = apply(merged, testCase.correction);
      expectRejected(result, "CORRECTION_REJECTED", "REVERT_TARGET_INVALID");
    }
  });
});
