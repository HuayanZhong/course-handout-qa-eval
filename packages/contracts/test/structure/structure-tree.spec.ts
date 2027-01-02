import { describe, expect, it } from "vitest";

import { structureTreeSchema } from "../../src/index";
import { HANDOUT_VERSION_ID, ROOT_ID, makeNodes, makeTree } from "./fixtures";

describe("structureTreeSchema", () => {
  it("accepts a valid depth-first preorder tree with code point spans", () => {
    const parsed = structureTreeSchema.parse(makeTree());
    expect(parsed.nodes.map((node) => node.nodeId)).toEqual([
      "node-chapter-0001",
      "node-section-0001",
      "node-paragraph-0001",
      "node-paragraph-0002",
    ]);
    expect(parsed.rootId).toBe(HANDOUT_VERSION_ID);
  });

  it("accepts an empty tree (module 2 / AC-11 fixture contract)", () => {
    expect(structureTreeSchema.safeParse(makeTree({ nodes: [] })).success).toBe(true);
  });

  it("requires rootId === handoutVersionId and rejects nodeId collisions", () => {
    expect(structureTreeSchema.safeParse(makeTree({ rootId: "other" })).success).toBe(false);
    const nodes = makeNodes();
    nodes[0] = { ...nodes[0]!, nodeId: ROOT_ID };
    expect(structureTreeSchema.safeParse(makeTree({ nodes })).success).toBe(false);
  });

  it("rejects duplicate nodeIds, orphans and unknown children", () => {
    const duplicate = makeNodes();
    duplicate[3] = { ...duplicate[3]!, nodeId: "node-paragraph-0001" };
    expect(structureTreeSchema.safeParse(makeTree({ nodes: duplicate })).success).toBe(false);

    const orphan = makeNodes();
    orphan[1] = { ...orphan[1]!, parentId: "node-missing" };
    expect(structureTreeSchema.safeParse(makeTree({ nodes: orphan })).success).toBe(false);

    const unknownChild = makeNodes();
    unknownChild[0] = { ...unknownChild[0]!, childIds: ["node-missing"] };
    expect(structureTreeSchema.safeParse(makeTree({ nodes: unknownChild })).success).toBe(false);
  });

  it("rejects paragraph parents and illegal parent levels", () => {
    const paragraphParent = makeNodes();
    paragraphParent[2] = {
      ...paragraphParent[2]!,
      childIds: ["node-paragraph-0002"],
    };
    paragraphParent[3] = { ...paragraphParent[3]!, parentId: "node-paragraph-0001" };
    expect(structureTreeSchema.safeParse(makeTree({ nodes: paragraphParent })).success).toBe(false);

    const illegalLevel = makeNodes();
    illegalLevel[0] = {
      ...illegalLevel[0]!,
      nodeType: "section",
      level: 2,
    };
    expect(structureTreeSchema.safeParse(makeTree({ nodes: illegalLevel })).success).toBe(false);
  });

  it("rejects nodes that are not in depth-first preorder and cycles", () => {
    const nodes = makeNodes();
    const reordered = [nodes[0]!, nodes[2]!, nodes[1]!, nodes[3]!];
    expect(structureTreeSchema.safeParse(makeTree({ nodes: reordered })).success).toBe(false);

    const cycle = makeNodes();
    cycle[1] = { ...cycle[1]!, childIds: ["node-paragraph-0001", "node-chapter-0001"] };
    cycle[0] = { ...cycle[0]!, childIds: ["node-section-0001"] };
    expect(structureTreeSchema.safeParse(makeTree({ nodes: cycle })).success).toBe(false);
  });

  it("requires heading spans to equal descendant paragraph spans", () => {
    const nodes = makeNodes();
    nodes[0] = { ...nodes[0]!, charEnd: 5 };
    expect(structureTreeSchema.safeParse(makeTree({ nodes })).success).toBe(false);

    // 有区间但无后代段落 → 拒绝
    const noDescendant = makeNodes();
    noDescendant[1] = { ...noDescendant[1]!, childIds: [], charStart: 0, charEnd: 4 };
    expect(structureTreeSchema.safeParse(makeTree({ nodes: noDescendant })).success).toBe(false);

    // 无后代段落且区间为 null → 允许
    const emptyHeading = {
      nodeId: "node-chapter-0002",
      nodeType: "chapter" as const,
      level: 1 as const,
      title: "空章",
      text: null,
      parentId: ROOT_ID,
      childIds: [],
      pageStart: 1,
      pageEnd: 1,
      charStart: null,
      charEnd: null,
    };
    const paragraph = makeNodes()[3]!;
    expect(
      structureTreeSchema.safeParse(makeTree({ nodes: [emptyHeading, paragraph] })).success,
    ).toBe(true);
  });

  it("rejects pageEnd exceeding totalPages", () => {
    expect(structureTreeSchema.safeParse(makeTree({ totalPages: 1 })).success).toBe(false);
  });
});
