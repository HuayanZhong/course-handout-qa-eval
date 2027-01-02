/* oxlint-disable vitest/expect-expect -- 断言经 expectInvalid / expectValid 辅助函数执行（校验失败即抛错） */
import { describe, expect, it } from "vitest";

import { CHUNK_BOUNDARY_UNATTACHED, chunkIdSchema, chunkSchema } from "../../src/index";
import { cpLen, expectInvalid, expectValid, makeChunk } from "./fixtures";

describe("chunkSchema", () => {
  it("accepts a well-formed available-page chunk", () => {
    const parsed = chunkSchema.parse(makeChunk());
    expect(parsed.text).toBe("数据结构研究数据的组织方式。");
    expect(parsed.charCount).toBe(14);
    expect(parsed.pageStatus).toBe("available");
  });

  it("accepts an unavailable-page chunk with null page fields", () => {
    const chunk = makeChunk({
      pageStatus: "unavailable",
      pageStart: null,
      pageEnd: null,
      pageSpans: null,
      pageUnavailableReason: "PAGE_INFO_UNAVAILABLE",
    });
    expect(chunkSchema.parse(chunk).pageStatus).toBe("unavailable");
  });

  it("accepts unattached boundary chunks and multi-span page mappings", () => {
    const text = "甲乙丙丁戊己";
    const chunk = makeChunk({
      text,
      chapterBoundaryKind: "unattached",
      chapterBoundaryNodeId: CHUNK_BOUNDARY_UNATTACHED,
      startPath: [{ nodeId: "p-1", nodeType: "paragraph", title: null }],
      endPath: [{ nodeId: "p-1", nodeType: "paragraph", title: null }],
      coveredNodeIds: ["p-1"],
      pageStart: 2,
      pageEnd: 3,
      pageSpans: [
        { page: 2, charStart: 0, charEnd: 2 },
        { page: 2, charStart: 2, charEnd: 4 },
        { page: 3, charStart: 4, charEnd: 6 },
      ],
    });
    expect(chunkSchema.parse(chunk).pageSpans).toHaveLength(3);
  });

  it("counts charCount with visible-v1 (whitespace excluded, code points counted)", () => {
    // "a\u3000b\nc"：5 个码点，3 个可见字符
    const chunk = makeChunk({
      text: "a\u3000b\nc",
      charCount: 3,
      pageSpans: [{ page: 1, charStart: 0, charEnd: 5 }],
    });
    expect(chunkSchema.parse(chunk).charCount).toBe(3);

    expectInvalid(
      chunkSchema,
      makeChunk({
        text: "a\u3000b\nc",
        charCount: 5,
        pageSpans: [{ page: 1, charStart: 0, charEnd: 5 }],
      }),
      ["charCount"],
    );

    // emoji 为代理对但只占 1 个码点 / 1 个可见字符
    const emoji = "😀好";
    expect(cpLen(emoji)).toBe(2);
    expect(
      chunkSchema.parse(
        makeChunk({
          text: emoji,
          charCount: 2,
          pageSpans: [{ page: 1, charStart: 0, charEnd: 2 }],
        }),
      ).charCount,
    ).toBe(2);
    expectInvalid(
      chunkSchema,
      makeChunk({ text: emoji, charCount: 3, pageSpans: [{ page: 1, charStart: 0, charEnd: 2 }] }),
      ["charCount"],
    );
  });

  it("rejects all-whitespace chunk text", () => {
    expectInvalid(
      chunkSchema,
      makeChunk({
        text: "\u3000 \n",
        charCount: 1,
        pageSpans: [{ page: 1, charStart: 0, charEnd: 3 }],
      }),
      ["charCount"],
    );
  });

  it("enforces startNodeId/startParagraphId and endNodeId/endParagraphId equality", () => {
    expectInvalid(chunkSchema, makeChunk({ startNodeId: "p-other" }), ["startNodeId"]);
    expectInvalid(chunkSchema, makeChunk({ endNodeId: "p-other" }), ["endNodeId"]);
  });

  it("enforces chapterBoundaryKind ⇔ chapterBoundaryNodeId", () => {
    expectInvalid(chunkSchema, makeChunk({ chapterBoundaryKind: "unattached" }), [
      "chapterBoundaryNodeId",
    ]);
    expectInvalid(
      chunkSchema,
      makeChunk({ chapterBoundaryKind: "node", chapterBoundaryNodeId: CHUNK_BOUNDARY_UNATTACHED }),
      ["chapterBoundaryNodeId"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({ chapterBoundaryKind: "node", chapterBoundaryNodeId: "" }),
    );
    expectInvalid(chunkSchema, makeChunk({ chapterBoundaryKind: "chapter" }));
  });

  it("enforces code point range, text length and charCount ≥ 1", () => {
    expectInvalid(chunkSchema, makeChunk({ charStart: 5, charEnd: 5, charCount: 0 }), ["charEnd"]);
    expectInvalid(chunkSchema, makeChunk({ charStart: 5, charEnd: 4 }), ["charEnd"]);
    expectInvalid(chunkSchema, makeChunk({ charEnd: 15 }), ["charEnd"]); // 14 码点文本
    expectInvalid(chunkSchema, makeChunk({ charCount: 0 }), ["charCount"]);
    expectInvalid(chunkSchema, makeChunk({ charStart: -1 }));
  });

  it("enforces pageStatus available ⇔ page fields present", () => {
    expectInvalid(chunkSchema, makeChunk({ pageStart: null }), ["pageStatus"]);
    expectInvalid(chunkSchema, makeChunk({ pageEnd: null }), ["pageStatus"]);
    expectInvalid(chunkSchema, makeChunk({ pageSpans: null }), ["pageStatus"]);
    expectInvalid(chunkSchema, makeChunk({ pageUnavailableReason: "PAGE_INFO_UNAVAILABLE" }), [
      "pageStatus",
    ]);
    expectInvalid(
      chunkSchema,
      makeChunk({
        pageStatus: "unavailable",
        pageStart: null,
        pageEnd: null,
        pageSpans: null,
        pageUnavailableReason: null,
      }),
      ["pageUnavailableReason"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({
        pageStatus: "unavailable",
        pageSpans: null,
        pageUnavailableReason: "PAGE_INFO_UNAVAILABLE",
      }),
      ["pageStatus"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({
        pageStatus: "unavailable",
        pageStart: null,
        pageEnd: null,
        pageSpans: null,
        pageUnavailableReason: "OTHER_REASON",
      }),
    );
  });

  it("enforces pageSpans coverage, contiguity, page ordering and pageStart/pageEnd", () => {
    const text = "甲乙丙丁戊己";
    const base = { text, pageStart: 2, pageEnd: 3 };
    expectInvalid(chunkSchema, makeChunk({ ...base, pageSpans: [] }), ["pageSpans"]);
    expectInvalid(
      chunkSchema,
      makeChunk({ ...base, pageSpans: [{ page: 2, charStart: 1, charEnd: 6 }] }),
      ["pageSpans", 0, "charStart"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({
        ...base,
        pageSpans: [
          { page: 2, charStart: 0, charEnd: 2 },
          { page: 3, charStart: 3, charEnd: 6 },
        ],
      }),
      ["pageSpans", 1, "charStart"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({
        ...base,
        pageSpans: [
          { page: 2, charStart: 0, charEnd: 4 },
          { page: 3, charStart: 4, charEnd: 5 },
        ],
      }),
      ["pageSpans", 1, "charEnd"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({
        pageStart: 2,
        pageEnd: 3,
        pageSpans: [
          { page: 3, charStart: 0, charEnd: 2 },
          { page: 2, charStart: 2, charEnd: 6 },
        ],
      }),
      ["pageSpans", 1, "page"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({
        ...base,
        pageSpans: [{ page: 3, charStart: 0, charEnd: 6 }],
      }),
      ["pageStart"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({
        ...base,
        pageSpans: [{ page: 2, charStart: 0, charEnd: 6 }],
      }),
      ["pageEnd"],
    );
    expectInvalid(chunkSchema, makeChunk({ pageStart: 3, pageEnd: 2 }), ["pageEnd"]);
  });

  it("enforces shortChunkReason enum and boolean flags", () => {
    expectInvalid(chunkSchema, makeChunk({ shortChunkReason: "TOO_SHORT" }));
    expectInvalid(chunkSchema, makeChunk({ oversizedSplit: "false" }));
    expectInvalid(chunkSchema, makeChunk({ pageStatus: "unknown" }));
  });

  it("enforces startPath / endPath / coveredNodeIds semantics", () => {
    const paragraphEntry = { nodeId: "p-1", nodeType: "paragraph", title: null };
    const nodePath = [{ nodeId: "ch-1", nodeType: "chapter", title: "第一章" }, paragraphEntry];

    expectInvalid(chunkSchema, makeChunk({ startPath: [] }), ["startPath"]);
    expectInvalid(chunkSchema, makeChunk({ endPath: [] }), ["endPath"]);
    expectInvalid(chunkSchema, makeChunk({ coveredNodeIds: [] }), ["coveredNodeIds"]);

    expectInvalid(
      chunkSchema,
      makeChunk({
        startPath: [
          { nodeId: "ch-1", nodeType: "chapter", title: "第一章" },
          { nodeId: "p-other", nodeType: "paragraph", title: null },
        ],
      }),
      ["startPath"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({
        endPath: [
          { nodeId: "ch-1", nodeType: "chapter", title: "第一章" },
          { nodeId: "p-other", nodeType: "paragraph", title: null },
        ],
      }),
      ["endPath"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({
        startPath: [{ nodeId: "ch-other", nodeType: "chapter", title: "第一章" }, paragraphEntry],
      }),
      ["startPath", 0, "nodeId"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({
        endPath: [{ nodeId: "ch-other", nodeType: "chapter", title: "第一章" }, paragraphEntry],
      }),
      ["endPath", 0, "nodeId"],
    );
    expectInvalid(chunkSchema, makeChunk({ coveredNodeIds: ["p-1"] }), ["coveredNodeIds"]);
    expectInvalid(chunkSchema, makeChunk({ coveredNodeIds: ["ch-1"] }), ["coveredNodeIds"]);
    expectInvalid(
      chunkSchema,
      makeChunk({ coveredNodeIds: ["ch-1", "p-1", CHUNK_BOUNDARY_UNATTACHED] }),
      ["coveredNodeIds"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({
        startPath: [{ nodeId: "p-1", nodeType: "chapter", title: "第一章" }, paragraphEntry],
      }),
      ["startPath"],
    );
    expectInvalid(chunkSchema, makeChunk({ startPath: [paragraphEntry, paragraphEntry] }), [
      "startPath",
    ]);
    expectInvalid(chunkSchema, makeChunk({ startPath: [paragraphEntry, paragraphEntry] }), [
      "startPath",
      0,
      "nodeType",
    ]);
    // 路径条目语义：标题节点 title 非空；段落节点 title 为 null
    expectInvalid(
      chunkSchema,
      makeChunk({
        startPath: [{ nodeId: "ch-1", nodeType: "chapter", title: null }, paragraphEntry],
      }),
      ["startPath", 0, "title"],
    );
    expectInvalid(
      chunkSchema,
      makeChunk({
        startPath: [nodePath[0]!, { nodeId: "p-1", nodeType: "paragraph", title: "段落标题" }],
      }),
      ["startPath", 1, "title"],
    );
    // node 边界组的边界节点不能是段落节点
    expectInvalid(
      chunkSchema,
      makeChunk({
        chapterBoundaryKind: "node",
        chapterBoundaryNodeId: "p-1",
        startPath: [paragraphEntry],
        endPath: [paragraphEntry],
        coveredNodeIds: ["p-1"],
      }),
      ["startPath", 0, "nodeType"],
    );
    // coveredNodeIds 去重且须包含路径上的全部节点（含中间祖先）
    expectInvalid(chunkSchema, makeChunk({ coveredNodeIds: ["ch-1", "p-1", "p-1"] }), [
      "coveredNodeIds",
    ]);
    expectInvalid(
      chunkSchema,
      makeChunk({
        startPath: [
          nodePath[0]!,
          { nodeId: "sec-1", nodeType: "section", title: "第一节" },
          paragraphEntry,
        ],
        endPath: nodePath,
        coveredNodeIds: ["ch-1", "p-1"],
      }),
      ["coveredNodeIds"],
    );
    expectValid(
      chunkSchema,
      makeChunk({ startPath: nodePath, endPath: nodePath, coveredNodeIds: ["ch-1", "p-1"] }),
    );
  });

  it("rejects unknown fields (.strict())", () => {
    expectInvalid(chunkSchema, { ...makeChunk(), extra: true });
  });
});

describe("chunkIdSchema", () => {
  it("accepts base ids and collision suffixes", () => {
    for (const id of [
      "chk_0123456789abcdef",
      "chk_fedcba9876543210",
      "chk_fedcba9876543210_2",
      "chk_fedcba9876543210_12",
    ]) {
      expect(chunkIdSchema.parse(id)).toBe(id);
    }
  });

  it("rejects malformed ids", () => {
    for (const id of [
      "chk_0123456789abcde", // 15 hex
      "chk_0123456789abcdef0", // 17 hex
      "chk_0123456789ABCDEF", // uppercase
      "CHK_0123456789abcdef",
      "chunk_0123456789abcdef",
      "0123456789abcdef",
      "chk_0123456789abcdef_",
      "chk_0123456789abcdef_x",
      "",
    ]) {
      expect(chunkIdSchema.safeParse(id).success).toBe(false);
    }
  });

  it("is applied to prevChunkId / nextChunkId", () => {
    expectInvalid(chunkSchema, makeChunk({ prevChunkId: "not-a-chunk-id" }));
    expectInvalid(chunkSchema, makeChunk({ nextChunkId: "not-a-chunk-id" }));
  });
});
