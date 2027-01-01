import { describe, expect, it } from "vitest";

import { buildStructureTree } from "../../src/structure/build-structure-tree.ts";
import { computeContentHash, sha256Hex } from "../../src/structure/content-hash.ts";
import { makeBlock, singlePageBlock } from "./helpers.ts";

describe("sha256Hex", () => {
  it("matches standard SHA-256 vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(sha256Hex("The quick brown fox jumps over the lazy dog")).toBe(
      "d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592",
    );
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
  });

  it("encodes multi-byte UTF-8 (Chinese / emoji / astral) correctly", () => {
    expect(sha256Hex("中文😀")).toBe(
      "e973a1c1b41c5c9f4fbac31fcc311536dfffd003bfb914580455170a599953fa",
    );
    expect(sha256Hex("你好，世界！🌍")).toBe(
      "0f713c5ebbd0f8c92558a2166b21d75065bf68c3b4919ae3e702d7ad851ea0c3",
    );
  });
});

function baseBlocks() {
  return [
    singlePageBlock({
      order: 0,
      kind: "heading",
      text: "第一章 绪论",
      page: 1,
      headingLevelHint: 1,
    }),
    singlePageBlock({ order: 1, kind: "paragraph", text: "A😀B段落", page: 1 }),
    singlePageBlock({ order: 2, kind: "heading", text: "1.1 小节", page: 1, headingLevelHint: 2 }),
    makeBlock({
      order: 3,
      kind: "paragraph",
      text: "跨页段落前半\n后半",
      pageRuns: [
        { page: 1, start: 0, end: 7 },
        { page: 2, start: 7, end: 9 },
      ],
    }),
  ];
}

function build(handoutVersionId = "hv-1", structureVersion = 1, blocks = baseBlocks()) {
  return buildStructureTree({
    handoutVersionId,
    totalPages: 2,
    pageIndexKind: "pdf_physical",
    blocks,
    structureVersion,
  });
}

describe("computeContentHash (A4)", () => {
  it("produces a lowercase 64-hex hash", () => {
    const result = build();
    expect(result.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(result.contentHash).toBe(computeContentHash(result.tree, result.sequence));
  });

  it("ignores handoutVersionId / structureVersion / timestamps", () => {
    const first = build("hv-A", 1);
    const second = build("hv-B", 7);
    expect(second.contentHash).toBe(first.contentHash);
    expect(second.tree.structureVersion).toBe(7);
  });

  it("changes when an emoji or its adjacent character changes (code point stability)", () => {
    const original = build();
    const changedBlocks = baseBlocks();
    const emojiChanged = buildStructureTree({
      handoutVersionId: "hv-1",
      totalPages: 2,
      pageIndexKind: "pdf_physical",
      blocks: changedBlocks.map((block) =>
        block.order === 1 ? { ...block, text: "A😁B段落" } : block,
      ),
    });
    expect(emojiChanged.contentHash).not.toBe(original.contentHash);

    const adjacentChanged = buildStructureTree({
      handoutVersionId: "hv-1",
      totalPages: 2,
      pageIndexKind: "pdf_physical",
      blocks: changedBlocks.map((block) =>
        block.order === 1 ? { ...block, text: "A😀C段落" } : block,
      ),
    });
    expect(adjacentChanged.contentHash).not.toBe(original.contentHash);
  });

  it("changes when only the pageSegments boundary changes (text unchanged)", () => {
    const original = build();
    const changed = buildStructureTree({
      handoutVersionId: "hv-1",
      totalPages: 2,
      pageIndexKind: "pdf_physical",
      blocks: baseBlocks().map((block) =>
        block.order === 3
          ? {
              ...block,
              pageRuns: [
                { page: 1, start: 0, end: 8 },
                { page: 2, start: 8, end: 9 },
              ],
            }
          : block,
      ),
    });
    expect(changed.sequence.normalizedBodyText).toBe(original.sequence.normalizedBodyText);
    expect(changed.sequence.paragraphs[1]?.pageSegments).not.toEqual(
      original.sequence.paragraphs[1]?.pageSegments,
    );
    expect(changed.contentHash).not.toBe(original.contentHash);
  });

  it("changes when a heading title changes (text body unchanged)", () => {
    const original = build();
    const changed = buildStructureTree({
      handoutVersionId: "hv-1",
      totalPages: 2,
      pageIndexKind: "pdf_physical",
      blocks: baseBlocks().map((block) =>
        block.order === 0 ? { ...block, text: "第一章 引言" } : block,
      ),
    });
    expect(changed.sequence.normalizedBodyText).toBe(original.sequence.normalizedBodyText);
    expect(changed.contentHash).not.toBe(original.contentHash);
  });

  it("changes when paragraph order or pathNodeIds changes", () => {
    const original = build();
    const orderedBlocks = [
      singlePageBlock({ order: 0, kind: "heading", text: "第一章", page: 1, headingLevelHint: 1 }),
      singlePageBlock({ order: 1, kind: "paragraph", text: "第一段", page: 1 }),
      singlePageBlock({ order: 2, kind: "paragraph", text: "第二段", page: 1 }),
    ];
    const swappedBlocks = [
      singlePageBlock({ order: 0, kind: "heading", text: "第一章", page: 1, headingLevelHint: 1 }),
      singlePageBlock({ order: 1, kind: "paragraph", text: "第二段", page: 1 }),
      singlePageBlock({ order: 2, kind: "paragraph", text: "第一段", page: 1 }),
    ];
    const builtOrdered = buildStructureTree({
      handoutVersionId: "hv-1",
      totalPages: 1,
      pageIndexKind: "pdf_physical",
      blocks: orderedBlocks,
    });
    const builtSwapped = buildStructureTree({
      handoutVersionId: "hv-1",
      totalPages: 1,
      pageIndexKind: "pdf_physical",
      blocks: swappedBlocks,
    });
    expect(builtSwapped.contentHash).not.toBe(builtOrdered.contentHash);

    const modifiedSequence = {
      ...original.sequence,
      paragraphs: original.sequence.paragraphs.map((paragraph, index) =>
        index === 0 ? { ...paragraph, pathNodeIds: [paragraph.nodeId] } : paragraph,
      ),
    };
    expect(computeContentHash(original.tree, modifiedSequence)).not.toBe(original.contentHash);
  });
});
