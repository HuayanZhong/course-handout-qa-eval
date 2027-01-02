import fs from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import { importAndParse } from "./helpers.ts";
import type { TestRuntime } from "./helpers.ts";
import { createTestRuntime } from "./helpers.ts";
import {
  buildCmapPdf,
  buildCorruptedPdf,
  buildCorruptedZip,
  buildDocx,
  buildEncryptedOle,
  buildPdf,
  buildPptx,
} from "./fixtures/documents.ts";

let harness: TestRuntime | null = null;

afterEach(async () => {
  if (harness !== null) {
    await harness.cleanup();
    harness = null;
  }
});

describe("parse pipeline: pdf / docx / pptx", () => {
  it("parses a PDF with headings, cross-page paragraph and mixed empty page", async () => {
    harness = await createTestRuntime();
    const pdf = buildPdf([
      [
        { size: 18, text: "Chapter 1 Basics" },
        { size: 12, text: "First paragraph sentence." },
        { size: 12, text: "Second paragraph sentence." },
      ],
      [{ size: 12, text: "Cross page paragraph starts on page one" }],
      [{ size: 12, text: "and continues on page two." }],
      [],
    ]);
    const file = harness.writeSource("lecture.pdf", pdf);
    const { handoutVersionId } = await importAndParse(harness, file, "数据结构第一章");
    const { runtime } = harness;
    const meta = await runtime.store.readMeta(handoutVersionId);
    expect(meta.versionStatus).toBe("succeeded");
    expect(meta.totalPages).toBe(4);
    expect(meta.pageIndexKind).toBe("pdf_physical");
    expect(meta.parserName).toBe("pdfjs-dist");
    expect(meta.structureVersion).toBe(1);
    expect(meta.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(meta.lastParseAttempt?.status).toBe("succeeded");
    expect(meta.lastParseAttempt?.partial).toEqual({ pagesWithoutText: [4] });

    const tree = await runtime.store.readTree(handoutVersionId);
    expect(tree.totalPages).toBe(4);
    const chapters = tree.nodes.filter((node) => node.nodeType === "chapter");
    expect(chapters).toHaveLength(1);
    expect(chapters[0]?.title).toBe("Chapter 1 Basics");
    const paragraphs = tree.nodes.filter((node) => node.nodeType === "paragraph");
    expect(paragraphs.map((node) => node.text)).toEqual([
      "First paragraph sentence.",
      "Second paragraph sentence.",
      "Cross page paragraph starts on page one and continues on page two.",
    ]);
    const crossPage = paragraphs[2];
    expect(crossPage?.pageStart).toBe(2);
    expect(crossPage?.pageEnd).toBe(3);
    expect(crossPage?.parentId).toBe(chapters[0]?.nodeId);

    const sequence = await runtime.store.readSequence(handoutVersionId);
    expect(sequence.normalizedBodyText).not.toContain("Chapter 1 Basics");
    expect(sequence.normalizedBodyText).toBe(paragraphs.map((node) => node.text).join("\n"));
    const crossParagraph = sequence.paragraphs[2];
    expect(crossParagraph?.pageSegments?.length).toBeGreaterThanOrEqual(2);
    expect(crossParagraph?.pageSegments?.[0]?.page).toBe(2);
    expect(crossParagraph?.pageSegments?.at(-1)?.page).toBe(3);

    // 解析结束：tmp 目录已清理
    const tmpFiles = await fs.promises.readdir(runtime.store.paths.tmpDir(handoutVersionId));
    expect(tmpFiles).toEqual([]);
  });

  it("parses a DOCX with heading levels, emoji and cross-logical-page paragraph", async () => {
    harness = await createTestRuntime();
    const longText = `长段落开始${"数据结构与算法".repeat(90)}结束。`;
    const docx = buildDocx([
      { kind: "heading", level: 1, text: "第一章 数据结构" },
      { kind: "paragraph", text: "数组是一种线性表结构 😀。" },
      { kind: "heading", level: 2, text: "1.1 线性结构" },
      { kind: "paragraph", text: longText },
    ]);
    const file = harness.writeSource("lecture.docx", docx);
    const { handoutVersionId } = await importAndParse(harness, file, "数据结构 DOCX");
    const { runtime } = harness;
    const meta = await runtime.store.readMeta(handoutVersionId);
    expect(meta.versionStatus).toBe("succeeded");
    expect(meta.pageIndexKind).toBe("docx_logical_page");
    expect(meta.parserName).toBe("mammoth");
    expect(meta.totalPages).toBeGreaterThanOrEqual(2);

    const tree = await runtime.store.readTree(handoutVersionId);
    const heading1 = tree.nodes.find((node) => node.nodeType === "chapter");
    const heading2 = tree.nodes.find((node) => node.nodeType === "section");
    expect(heading1?.title).toBe("第一章 数据结构");
    expect(heading2?.title).toBe("1.1 线性结构");
    expect(heading2?.parentId).toBe(heading1?.nodeId);

    const emojiParagraph = tree.nodes.find((node) => node.text?.includes("😀"));
    expect(emojiParagraph).toBeDefined();
    expect(Array.from(emojiParagraph?.text ?? "").length).toBe(
      (emojiParagraph?.charEnd ?? 0) - (emojiParagraph?.charStart ?? 0),
    );
    const longParagraph = tree.nodes.find((node) => node.text === longText);
    expect(longParagraph?.pageEnd).toBeGreaterThan(longParagraph?.pageStart ?? 0);
    const sequence = await runtime.store.readSequence(handoutVersionId);
    const longSequence = sequence.paragraphs.find((paragraph) => paragraph.text === longText);
    expect(longSequence?.pageSegments?.length).toBeGreaterThanOrEqual(2);
  });

  it("parses a PPTX with slide titles and body paragraphs", async () => {
    harness = await createTestRuntime();
    const pptx = buildPptx([
      { title: "第一章 绪论", paragraphs: ["幻灯片第一页正文。"] },
      { title: "第二节 算法", paragraphs: ["幻灯片第二页正文。", "第二段补充说明。"] },
    ]);
    const file = harness.writeSource("lecture.pptx", pptx);
    const { handoutVersionId } = await importAndParse(harness, file, "算法 PPTX");
    const { runtime } = harness;
    const meta = await runtime.store.readMeta(handoutVersionId);
    expect(meta.versionStatus).toBe("succeeded");
    expect(meta.pageIndexKind).toBe("pptx_slide");
    expect(meta.parserName).toBe("officeparser");
    expect(meta.totalPages).toBe(2);

    const tree = await runtime.store.readTree(handoutVersionId);
    const titles = tree.nodes.filter((node) => node.nodeType !== "paragraph");
    expect(titles.map((node) => node.title)).toEqual(["第一章 绪论", "第二节 算法"]);
    const paragraphs = tree.nodes.filter((node) => node.nodeType === "paragraph");
    expect(paragraphs.map((node) => node.pageStart)).toEqual([1, 2, 2]);
    expect(paragraphs.map((node) => node.text)).toEqual([
      "幻灯片第一页正文。",
      "幻灯片第二页正文。",
      "第二段补充说明。",
    ]);
  });

  it("parses a Chinese PDF that relies on predefined CMap resources", async () => {
    harness = await createTestRuntime();
    const pdf = buildCmapPdf(["中文预定义CMap测试段落。"]);
    const file = harness.writeSource("cmap-cjk.pdf", pdf);
    const { handoutVersionId } = await importAndParse(harness, file, "CMap 中文 PDF");
    const meta = await harness.runtime.store.readMeta(handoutVersionId);
    expect(meta.versionStatus).toBe("succeeded");
    const tree = await harness.runtime.store.readTree(handoutVersionId);
    const paragraphs = tree.nodes.filter((node) => node.nodeType === "paragraph");
    expect(paragraphs.map((node) => node.text)).toEqual(["中文预定义CMap测试段落。"]);
  });

  it("orders PPTX slides by presentation sldIdLst and numbers pages 1..N even after reorder/delete", async () => {
    harness = await createTestRuntime();
    const reordered = buildPptx(
      [
        { fileNumber: 1, title: "物理文件一", paragraphs: ["原第一页正文。"] },
        { fileNumber: 2, title: "物理文件二", paragraphs: ["原第二页正文。"] },
        { fileNumber: 3, title: "物理文件三", paragraphs: ["原第三页正文。"] },
      ],
      { order: [3, 1, 2] },
    );
    const file = harness.writeSource("reordered.pptx", reordered);
    const { handoutVersionId } = await importAndParse(harness, file, "PPTX 重排");
    const tree = await harness.runtime.store.readTree(handoutVersionId);
    expect(tree.totalPages).toBe(3);
    expect(tree.nodes.map((node) => node.title ?? node.text)).toEqual([
      "物理文件三",
      "原第三页正文。",
      "物理文件一",
      "原第一页正文。",
      "物理文件二",
      "原第二页正文。",
    ]);
    const paragraphs = tree.nodes.filter((node) => node.nodeType === "paragraph");
    expect(paragraphs.map((node) => node.pageStart)).toEqual([1, 2, 3]);

    const deleted = buildPptx(
      [
        { fileNumber: 1, title: "保留一", paragraphs: ["保留页一正文。"] },
        { fileNumber: 3, title: "保留三", paragraphs: ["保留页三正文。"] },
      ],
      { order: [3, 1] },
    );
    const deletedFile = harness.writeSource("deleted-slide.pptx", deleted);
    const deletedVersion = (await importAndParse(harness, deletedFile, "PPTX 删页"))
      .handoutVersionId;
    const deletedTree = await harness.runtime.store.readTree(deletedVersion);
    expect(deletedTree.totalPages).toBe(2);
    const deletedParagraphs = deletedTree.nodes.filter((node) => node.nodeType === "paragraph");
    expect(deletedParagraphs.map((node) => node.pageStart)).toEqual([1, 2]);
    expect(deletedParagraphs.map((node) => node.text)).toEqual([
      "保留页三正文。",
      "保留页一正文。",
    ]);
  });

  it("preserves PPTX line breaks and tabs inside paragraphs", async () => {
    harness = await createTestRuntime();
    const pptx = buildPptx([
      {
        title: "富文本",
        paragraphs: [],
        rawParagraphs: [
          "<a:p><a:r><a:t>Alpha</a:t></a:r><a:br/><a:r><a:t>Beta</a:t></a:r><a:tab/><a:r><a:t>Gamma</a:t></a:r></a:p>",
          "<a:p><a:r><a:t>第一行</a:t></a:r><a:br/><a:r><a:t>第二行</a:t></a:r></a:p>",
        ],
      },
    ]);
    const file = harness.writeSource("rich.pptx", pptx);
    const { handoutVersionId } = await importAndParse(harness, file, "PPTX 富文本");
    const tree = await harness.runtime.store.readTree(handoutVersionId);
    expect(
      tree.nodes.filter((node) => node.nodeType === "paragraph").map((node) => node.text),
    ).toEqual(["Alpha Beta Gamma", "第一行第二行"]);
  });

  it("extracts PPTX table text from graphicFrame containers", async () => {
    harness = await createTestRuntime();
    const pptx = buildPptx([
      {
        title: "表格页",
        paragraphs: ["表格前的说明。"],
        tables: [
          ["表头A", "表头B"],
          ["单元一", "单元二"],
        ],
      },
    ]);
    const file = harness.writeSource("table.pptx", pptx);
    const { handoutVersionId } = await importAndParse(harness, file, "表格 PPTX");
    const tree = await harness.runtime.store.readTree(handoutVersionId);
    const texts = tree.nodes
      .filter((node) => node.nodeType === "paragraph")
      .map((node) => node.text);
    expect(texts).toEqual(["表格前的说明。", "表头A", "表头B", "单元一", "单元二"]);
  });

  it("keeps a no-heading DOCX as root-level paragraphs without fabricating headings", async () => {
    harness = await createTestRuntime();
    const docx = buildDocx([
      { kind: "paragraph", text: "第一段没有标题的正文。" },
      { kind: "paragraph", text: "第二段同样直接挂在根下。" },
    ]);
    const file = harness.writeSource("notitle.docx", docx);
    const { handoutVersionId } = await importAndParse(harness, file, "无标题讲义");
    const tree = await harness.runtime.store.readTree(handoutVersionId);
    expect(tree.nodes.every((node) => node.nodeType === "paragraph")).toBe(true);
    expect(tree.nodes.every((node) => node.parentId === tree.rootId)).toBe(true);
    expect(tree.nodes).toHaveLength(2);
  });

  it("produces identical deterministic structure for two independent imports of the same file", async () => {
    harness = await createTestRuntime();
    const docx = buildDocx([
      { kind: "heading", level: 1, text: "第一章 总论" },
      { kind: "paragraph", text: "正文内容 😀。" },
    ]);
    const file = harness.writeSource("same.docx", docx);
    const first = await importAndParse(harness, file, "讲义 A");
    const second = await importAndParse(harness, file, "讲义 B");
    expect(first.handoutVersionId).not.toBe(second.handoutVersionId);
    const treeA = await harness.runtime.store.readTree(first.handoutVersionId);
    const treeB = await harness.runtime.store.readTree(second.handoutVersionId);
    const normalizeRootParent = (tree: typeof treeA) =>
      tree.nodes.map((node) => ({
        ...node,
        parentId: node.parentId === tree.rootId ? "$root" : node.parentId,
      }));
    expect(normalizeRootParent(treeA)).toEqual(normalizeRootParent(treeB));
    expect(treeA.totalPages).toBe(treeB.totalPages);
    expect(treeA.pageIndexKind).toBe(treeB.pageIndexKind);
    const seqA = await harness.runtime.store.readSequence(first.handoutVersionId);
    const seqB = await harness.runtime.store.readSequence(second.handoutVersionId);
    expect(seqA.paragraphs).toEqual(seqB.paragraphs);
    expect(seqA.normalizedBodyText).toBe(seqB.normalizedBodyText);
    const metaA = await harness.runtime.store.readMeta(first.handoutVersionId);
    const metaB = await harness.runtime.store.readMeta(second.handoutVersionId);
    expect(metaA.contentHash).toBe(metaB.contentHash);
  });

  it("classifies scanned PDF, encrypted PDF, corrupted PDF, encrypted DOCX/PPTX and corrupted DOCX/PPTX", async () => {
    harness = await createTestRuntime();
    const cases: { name: string; content: Buffer; errorType: string }[] = [
      { name: "scanned.pdf", content: buildPdf([[], []]), errorType: "SCANNED_PDF_NO_TEXT" },
      {
        name: "enc.pdf",
        content: buildPdf([[{ size: 12, text: "secret" }]], { encrypted: true }),
        errorType: "ENCRYPTED_FILE",
      },
      { name: "broken.pdf", content: buildCorruptedPdf(), errorType: "CORRUPTED_FILE" },
      { name: "enc.docx", content: buildEncryptedOle(), errorType: "ENCRYPTED_FILE" },
      { name: "broken.docx", content: buildCorruptedZip("docx"), errorType: "CORRUPTED_FILE" },
      { name: "enc.pptx", content: buildEncryptedOle(), errorType: "ENCRYPTED_FILE" },
      { name: "broken.pptx", content: buildCorruptedZip("pptx"), errorType: "CORRUPTED_FILE" },
    ];
    for (const testCase of cases) {
      const file = harness.writeSource(testCase.name, testCase.content);
      const { handoutVersionId } = await importAndParse(harness, file, testCase.name);
      const meta = await harness.runtime.store.readMeta(handoutVersionId);
      expect(meta.versionStatus).toBe("failed");
      expect(meta.structureVersion).toBeNull();
      expect(meta.contentHash).toBeNull();
      expect(meta.lastParseAttempt?.error?.code).toBe("PARSE_FAILED");
      expect(meta.lastParseAttempt?.error?.detail?.errorType).toBe(testCase.errorType);
      // 失败路径无结构 / 段落 / 快照残留
      expect(fs.existsSync(harness.runtime.store.paths.treeFile(handoutVersionId))).toBe(false);
      expect(fs.existsSync(harness.runtime.store.paths.paragraphsFile(handoutVersionId))).toBe(
        false,
      );
      const snapshotsDir = harness.runtime.store.paths.snapshotsDir(handoutVersionId);
      expect(fs.existsSync(snapshotsDir) ? fs.readdirSync(snapshotsDir) : []).toEqual([]);
    }
  });

  it("rejects empty DOCX text as NO_EXTRACTABLE_TEXT", async () => {
    harness = await createTestRuntime();
    const docx = buildDocx([]);
    const file = harness.writeSource("empty.docx", docx);
    const { handoutVersionId } = await importAndParse(harness, file, "空讲义");
    const meta = await harness.runtime.store.readMeta(handoutVersionId);
    expect(meta.versionStatus).toBe("failed");
    expect(meta.lastParseAttempt?.error?.detail?.errorType).toBe("NO_EXTRACTABLE_TEXT");
  });
});
