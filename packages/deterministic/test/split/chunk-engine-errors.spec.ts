import type { AppError } from "@handout/contracts";
import { describe, expect, it } from "vitest";

import { chunkHandout } from "../../src/index.ts";
import { buildChunkFixture, cnSentences, paragraphNode } from "../fixtures/chunk/builder.ts";
import { cloneJson, unwrapError } from "../fixtures/chunk/checks.ts";

function baseFixture() {
  return buildChunkFixture([
    {
      kind: "heading",
      id: "ch1",
      type: "chapter",
      title: "第一章",
      page: 1,
      children: [
        paragraphNode("p1", cnSentences(4, 50, "甲"), { page: 1 }),
        paragraphNode("p2", cnSentences(4, 50, "乙"), { page: 2 }),
      ],
    },
  ]);
}

type MutableInput = Record<string, any>;

function cloneInput(fixture = baseFixture()): MutableInput {
  return cloneJson(fixture.input) as MutableInput;
}

function expectError(input: unknown, options?: unknown): AppError {
  return unwrapError(chunkHandout(input, options));
}

function reasonOf(error: AppError): string | undefined {
  return error.detail?.reasonCode;
}

describe("AC-12 输入契约错误（AppError + reasonCode）", () => {
  it("顶层输入非法 / 缺必要字段 → MISSING_FIELD", () => {
    expect(reasonOf(expectError(null))).toBe("MISSING_FIELD");
    expect(reasonOf(expectError({}))).toBe("MISSING_FIELD");

    const noTree = cloneInput();
    delete noTree.structureTree;
    expect(reasonOf(expectError(noTree))).toBe("MISSING_FIELD");

    const noSeq = cloneInput();
    delete noSeq.paragraphSequence;
    expect(reasonOf(expectError(noSeq))).toBe("MISSING_FIELD");

    const noVersion = cloneInput();
    delete noVersion.handoutVersionId;
    expect(reasonOf(expectError(noVersion))).toBe("MISSING_FIELD");

    const noHash = cloneInput();
    delete noHash.structureContentHash;
    expect(reasonOf(expectError(noHash))).toBe("MISSING_FIELD");

    const badHash = cloneInput();
    badHash.structureContentHash = "not-a-sha256";
    expect(reasonOf(expectError(badHash))).toBe("MISSING_FIELD");

    const noRootId = cloneInput();
    delete noRootId.structureTree.rootId;
    const rootIdError = expectError(noRootId);
    expect(rootIdError.code).toBe("CHUNK_INPUT_INVALID");
    expect(reasonOf(rootIdError)).toBe("MISSING_FIELD");

    const noNodeId = cloneInput();
    delete noNodeId.structureTree.nodes[1].nodeId;
    expect(reasonOf(expectError(noNodeId))).toBe("MISSING_FIELD");

    const noParagraphText = cloneInput();
    delete noParagraphText.paragraphSequence.paragraphs[0].text;
    expect(reasonOf(expectError(noParagraphText))).toBe("MISSING_FIELD");
  });

  it("错误码映射顺序：schemaVersion → overlapChars → ChunkingParams", () => {
    const wrongSchema = cloneInput();
    wrongSchema.structureTree.schemaVersion = 2;
    const schemaError = expectError(wrongSchema, { overlapChars: 1, minChars: 10, maxChars: 5 });
    expect(schemaError.code).toBe("CHUNK_INPUT_INVALID");
    expect(reasonOf(schemaError)).toBe("SCHEMA_VERSION_UNSUPPORTED");

    const wrongSeqSchema = cloneInput();
    wrongSeqSchema.paragraphSequence.schemaVersion = 2;
    expect(reasonOf(expectError(wrongSeqSchema))).toBe("SCHEMA_VERSION_UNSUPPORTED");

    const missingTreeSchema = cloneInput();
    delete missingTreeSchema.structureTree.schemaVersion;
    expect(reasonOf(expectError(missingTreeSchema))).toBe("MISSING_FIELD");

    const input = baseFixture().input;
    const overlapError = expectError(input, {
      overlapChars: 1,
      minChars: 10,
      maxChars: 5,
    });
    expect(overlapError.code).toBe("CHUNK_OVERLAP_UNSUPPORTED");
    expect(reasonOf(overlapError)).toBe("OVERLAP_NOT_ZERO");

    const overlapViaInput = expectError({ ...input, options: { overlapChars: 1 } });
    expect(overlapViaInput.code).toBe("CHUNK_OVERLAP_UNSUPPORTED");
    expect(reasonOf(overlapViaInput)).toBe("OVERLAP_NOT_ZERO");

    const minGtMax = expectError(input, { overlapChars: 0, minChars: 10, maxChars: 5 });
    expect(minGtMax.code).toBe("CHUNK_CONFIG_INVALID");
    expect(reasonOf(minGtMax)).toBe("MIN_GREATER_THAN_MAX");

    const minInvalid = expectError(input, { minChars: 0, maxChars: 800 });
    expect(minInvalid.code).toBe("CHUNK_CONFIG_INVALID");
    expect(reasonOf(minInvalid)).toBe("MIN_CHARS_INVALID");

    const minFloat = expectError(input, { minChars: 1.5, maxChars: 800 });
    expect(reasonOf(minFloat)).toBe("MIN_CHARS_INVALID");

    const maxInvalid = expectError(input, { minChars: 1, maxChars: 0 });
    expect(maxInvalid.code).toBe("CHUNK_CONFIG_INVALID");
    expect(reasonOf(maxInvalid)).toBe("MAX_CHARS_INVALID");

    const maxWrongType = expectError(input, { minChars: 1, maxChars: "300" });
    expect(reasonOf(maxWrongType)).toBe("MAX_CHARS_INVALID");

    const nullOptions = expectError(input, null);
    expect(nullOptions.code).toBe("CHUNK_CONFIG_INVALID");
    expect(reasonOf(nullOptions)).toBe("MIN_CHARS_INVALID");
  });

  it("版本 / 根标识不一致 → HANDOUT_VERSION_MISMATCH / STRUCTURE_VERSION_MISMATCH / ROOT_MISMATCH", () => {
    const rootMismatch = cloneInput();
    rootMismatch.structureTree.rootId = "other-root";
    expect(reasonOf(expectError(rootMismatch))).toBe("ROOT_MISMATCH");

    const treeVersion = cloneInput();
    treeVersion.structureTree.handoutVersionId = "other-handout";
    expect(reasonOf(expectError(treeVersion))).toBe("HANDOUT_VERSION_MISMATCH");

    const seqVersion = cloneInput();
    seqVersion.paragraphSequence.handoutVersionId = "other-handout";
    expect(reasonOf(expectError(seqVersion))).toBe("HANDOUT_VERSION_MISMATCH");

    const structureVersion = cloneInput();
    structureVersion.paragraphSequence.structureVersion = 99;
    expect(reasonOf(expectError(structureVersion))).toBe("STRUCTURE_VERSION_MISMATCH");
  });

  it("结构树错误：重复 nodeId / 不存在节点 / 环 / 孤儿 / 类型或父子非法", () => {
    const duplicate = cloneInput();
    duplicate.structureTree.nodes.push(
      JSON.parse(JSON.stringify(duplicate.structureTree.nodes[1])),
    );
    expect(reasonOf(expectError(duplicate))).toBe("DUPLICATE_NODE_ID");

    const unknownChild = cloneInput();
    unknownChild.structureTree.nodes[0].childIds.push("ghost");
    expect(reasonOf(expectError(unknownChild))).toBe("NODE_NOT_FOUND");

    const cycle = cloneInput();
    cycle.structureTree.nodes[1].childIds = ["p1"];
    expect(reasonOf(expectError(cycle))).toBe("TREE_CYCLE");

    const orphan = cloneInput();
    orphan.structureTree.nodes[1].parentId = "ghost-parent";
    expect(reasonOf(expectError(orphan))).toBe("ORPHAN_NODE");

    const wrongLevel = cloneInput();
    wrongLevel.structureTree.nodes[0].level = 2;
    expect(reasonOf(expectError(wrongLevel))).toBe("INVALID_NODE_TYPE");

    const wrongNodeType = cloneInput();
    wrongNodeType.structureTree.nodes[0].nodeType = "weird";
    expect(reasonOf(expectError(wrongNodeType))).toBe("INVALID_NODE_TYPE");

    const paragraphWithTitle = cloneInput();
    paragraphWithTitle.structureTree.nodes[1].title = "非法标题";
    expect(reasonOf(expectError(paragraphWithTitle))).toBe("INVALID_NODE_TYPE");

    const headingWithText = cloneInput();
    headingWithText.structureTree.nodes[0].text = "非法正文";
    expect(reasonOf(expectError(headingWithText))).toBe("INVALID_NODE_TYPE");

    const brokenParentLink = cloneInput();
    brokenParentLink.structureTree.nodes[1].parentId = "p2";
    expect(reasonOf(expectError(brokenParentLink))).toBe("INVALID_PARENT_CHILD");

    const paragraphAsParent = cloneInput();
    paragraphAsParent.structureTree.nodes[1].childIds = ["p2"];
    expect(reasonOf(expectError(paragraphAsParent))).toBe("INVALID_PARENT_CHILD");

    const outOfOrderNodes = cloneInput();
    const nodes = outOfOrderNodes.structureTree.nodes;
    [nodes[1], nodes[2]] = [nodes[2], nodes[1]];
    expect(reasonOf(expectError(outOfOrderNodes))).toBe("INVALID_PARENT_CHILD");
  });

  it("段落序列错误：节点不一致 / 顺序 / 不在树中 / 正文 / 区间 / 页码 / 路径", () => {
    const idMismatch = cloneInput();
    idMismatch.paragraphSequence.paragraphs[0].paragraphId = "other";
    expect(reasonOf(expectError(idMismatch))).toBe("PARAGRAPH_NODE_MISMATCH");

    const nodeTextMismatch = cloneInput();
    nodeTextMismatch.structureTree.nodes[1].text = cnSentences(4, 50, "丙");
    expect(reasonOf(expectError(nodeTextMismatch))).toBe("PARAGRAPH_NODE_MISMATCH");

    const badOrder = cloneInput();
    badOrder.paragraphSequence.paragraphs[1].order = 5;
    expect(reasonOf(expectError(badOrder))).toBe("PARAGRAPH_ORDER_INVALID");

    const notParagraph = cloneInput();
    notParagraph.paragraphSequence.paragraphs[0].nodeId = "ch1";
    notParagraph.paragraphSequence.paragraphs[0].paragraphId = "ch1";
    expect(reasonOf(expectError(notParagraph))).toBe("PARAGRAPH_NOT_IN_TREE");

    const duplicateReference = cloneInput();
    duplicateReference.paragraphSequence.paragraphs[1].nodeId = "p1";
    duplicateReference.paragraphSequence.paragraphs[1].paragraphId = "p1";
    expect(reasonOf(expectError(duplicateReference))).toBe("PARAGRAPH_NOT_IN_TREE");

    const unknownParagraphNode = cloneInput();
    unknownParagraphNode.paragraphSequence.paragraphs[0].nodeId = "ghost";
    unknownParagraphNode.paragraphSequence.paragraphs[0].paragraphId = "ghost";
    expect(reasonOf(expectError(unknownParagraphNode))).toBe("NODE_NOT_FOUND");

    const badRange = cloneInput();
    badRange.paragraphSequence.paragraphs[0].charStart = 1;
    expect(reasonOf(expectError(badRange))).toBe("BODY_RANGE_MISMATCH");

    const extraBodyChar = cloneInput();
    extraBodyChar.paragraphSequence.normalizedBodyText += "尾";
    expect(reasonOf(expectError(extraBodyChar))).toBe("BODY_RANGE_MISMATCH");

    const badBodyChar = cloneInput();
    badBodyChar.paragraphSequence.normalizedBodyText = `丙${badBodyChar.paragraphSequence.normalizedBodyText.slice(1)}`;
    expect(reasonOf(expectError(badBodyChar))).toBe("BODY_TEXT_MISMATCH");

    const badSeparator = cloneInput();
    const body = badSeparator.paragraphSequence.normalizedBodyText as string;
    badSeparator.paragraphSequence.normalizedBodyText = `${body.slice(0, 200)} ${body.slice(201)}`;
    expect(reasonOf(expectError(badSeparator))).toBe("BODY_TEXT_MISMATCH");

    const badPath = cloneInput();
    badPath.paragraphSequence.paragraphs[0].pathNodeIds = ["p1"];
    expect(reasonOf(expectError(badPath))).toBe("PATH_NODE_IDS_INVALID");

    const badPathMiddle = cloneInput();
    badPathMiddle.paragraphSequence.paragraphs[0].pathNodeIds = ["ch1", "other", "p1"];
    expect(reasonOf(expectError(badPathMiddle))).toBe("PATH_NODE_IDS_INVALID");
  });

  it("树节点字符区间 / 页码映射错误", () => {
    const badParagraphLength = cloneInput();
    badParagraphLength.structureTree.nodes[1].charEnd = 150;
    expect(reasonOf(expectError(badParagraphLength))).toBe("CHAR_RANGE_INVALID");

    const badHeadingSpan = cloneInput();
    badHeadingSpan.structureTree.nodes[0].charStart = 1;
    expect(reasonOf(expectError(badHeadingSpan))).toBe("CHAR_RANGE_INVALID");

    const emptyHeadingWithRange = cloneInput();
    emptyHeadingWithRange.structureTree.nodes.push({
      nodeId: "ch-empty",
      nodeType: "chapter",
      level: 1,
      title: "空章",
      text: null,
      parentId: emptyHeadingWithRange.structureTree.rootId,
      childIds: [],
      pageStart: 1,
      pageEnd: 1,
      charStart: 0,
      charEnd: 1,
    });
    expect(reasonOf(expectError(emptyHeadingWithRange))).toBe("CHAR_RANGE_INVALID");

    const nullParagraphRange = cloneInput();
    nullParagraphRange.structureTree.nodes[1].charStart = null;
    nullParagraphRange.structureTree.nodes[1].charEnd = null;
    expect(reasonOf(expectError(nullParagraphRange))).toBe("CHAR_RANGE_INVALID");

    const badPageAnchor = cloneInput();
    badPageAnchor.structureTree.nodes[1].pageEnd = 99;
    expect(reasonOf(expectError(badPageAnchor))).toBe("PAGE_MAPPING_INVALID");

    const pageKindMismatch = cloneInput();
    pageKindMismatch.paragraphSequence.pageIndexKind = "pptx_slide";
    expect(reasonOf(expectError(pageKindMismatch))).toBe("PAGE_MAPPING_INVALID");

    const totalPagesMismatch = cloneInput();
    totalPagesMismatch.paragraphSequence.totalPages = 9;
    expect(reasonOf(expectError(totalPagesMismatch))).toBe("PAGE_MAPPING_INVALID");
  });

  it("段落分页区间错误与无页码分支合法性", () => {
    const badSegStart = cloneInput();
    badSegStart.paragraphSequence.paragraphs[0].pageSegments[0].charStart = 1;
    expect(reasonOf(expectError(badSegStart))).toBe("PAGE_SEGMENTS_INVALID");

    const emptySegments = cloneInput();
    emptySegments.paragraphSequence.paragraphs[0].pageSegments = [];
    expect(reasonOf(expectError(emptySegments))).toBe("PAGE_SEGMENTS_INVALID");

    const nullSegmentsWithPage = cloneInput();
    nullSegmentsWithPage.paragraphSequence.paragraphs[0].pageSegments = null;
    expect(reasonOf(expectError(nullSegmentsWithPage))).toBe("PAGE_SEGMENTS_INVALID");

    const pageStartMismatch = cloneInput();
    pageStartMismatch.paragraphSequence.paragraphs[1].pageStart = 1;
    expect(reasonOf(expectError(pageStartMismatch))).toBe("PAGE_SEGMENTS_INVALID");

    const pageBackwards = cloneInput();
    pageBackwards.paragraphSequence.paragraphs[1].pageSegments = [
      { page: 1, charStart: 201, charEnd: 401 },
    ];
    pageBackwards.paragraphSequence.paragraphs[1].pageStart = 1;
    pageBackwards.paragraphSequence.paragraphs[1].pageEnd = 1;
    // 与树节点无关（树不存 pageSegments），段落内页码单调但页面回退不违反单段规则；
    // 构造同一段落两段页号回退：
    pageBackwards.paragraphSequence.paragraphs[1].pageSegments = [
      { page: 2, charStart: 201, charEnd: 301 },
      { page: 1, charStart: 301, charEnd: 401 },
    ];
    pageBackwards.paragraphSequence.paragraphs[1].pageStart = 2;
    pageBackwards.paragraphSequence.paragraphs[1].pageEnd = 1;
    expect(reasonOf(expectError(pageBackwards))).toBe("PAGE_SEGMENTS_INVALID");
  });

  it("跨段落分页回退返回结构化 PAGE_SEGMENTS_INVALID（不抛裸异常）", () => {
    const fixture = buildChunkFixture([
      {
        kind: "heading",
        id: "ch1",
        type: "chapter",
        title: "第一章",
        children: [
          paragraphNode("p1", cnSentences(4, 50, "甲"), { page: 2 }),
          paragraphNode("p2", cnSentences(4, 50, "乙"), { page: 1 }),
        ],
      },
    ]);
    const error = expectError(fixture.input);
    expect(error.code).toBe("CHUNK_INPUT_INVALID");
    expect(reasonOf(error)).toBe("PAGE_SEGMENTS_INVALID");
  });

  it("保留边界常量 __unattached__ 不得作为节点 ID", () => {
    const input = cloneInput();
    input.structureTree.nodes[0].nodeId = "__unattached__";
    const error = expectError(input);
    expect(error.code).toBe("CHUNK_INPUT_INVALID");
    expect(reasonOf(error)).toBe("PATH_NODE_IDS_INVALID");
  });

  it("超深畸形 childIds 链返回结构化错误（迭代 DFS，不栈溢出）", () => {
    const depth = 6000;
    const nodes = Array.from({ length: depth }, (_, index) => ({
      nodeId: `n${String(index)}`,
      nodeType: "chapter",
      level: 1,
      title: "章",
      text: null,
      parentId: index === 0 ? "hv-deep" : `n${String(index - 1)}`,
      childIds: index + 1 < depth ? [`n${String(index + 1)}`] : [],
      pageStart: 1,
      pageEnd: 1,
      charStart: null,
      charEnd: null,
    }));
    const input = {
      handoutVersionId: "hv-deep",
      structureTree: {
        schemaVersion: 1,
        handoutVersionId: "hv-deep",
        structureVersion: 1,
        rootId: "hv-deep",
        totalPages: 1,
        pageIndexKind: "pdf_physical",
        nodes,
      },
      paragraphSequence: {
        schemaVersion: 1,
        handoutVersionId: "hv-deep",
        structureVersion: 1,
        totalPages: 1,
        pageIndexKind: "pdf_physical",
        normalizedBodyText: "",
        paragraphs: [],
      },
      structureContentHash: "a".repeat(64),
    };
    const error = expectError(input);
    expect(error.code).toBe("CHUNK_INPUT_INVALID");
    expect(reasonOf(error)).toBe("INVALID_PARENT_CHILD");
  });

  it("错误信息不回显讲义正文 / 标题（脱敏断言）", () => {
    const marker = "秘密标记课程讲义正文。";
    const fixture = buildChunkFixture([
      {
        kind: "heading",
        id: "ch1",
        type: "chapter",
        title: "保密章节标题",
        children: [paragraphNode("p1", `${marker}${cnSentences(3, 50, "密")}`)],
      },
    ]);
    const input = cloneJson(fixture.input) as MutableInput;
    input.paragraphSequence.paragraphs[0].pathNodeIds = ["p1"];
    const error = expectError(input);
    const serialized = JSON.stringify(error);
    expect(serialized).not.toContain(marker);
    expect(serialized).not.toContain("保密章节标题");
    expect(serialized).not.toContain("密");
    expect(error.message.length).toBeGreaterThan(0);
    expect(error.guidance ?? "").not.toBe("");
  });

  it("参数错误与输入错误不产出任何片段（无结果态由调用方保证不落盘）", () => {
    const input = baseFixture().input;
    const outcome = chunkHandout(input, { minChars: 10, maxChars: 5 });
    expect(outcome.ok).toBe(false);
    expect(outcome.ok ? null : outcome.error.code).toBe("CHUNK_CONFIG_INVALID");
    expect("result" in outcome).toBe(false);
  });
});
