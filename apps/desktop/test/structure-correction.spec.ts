import fs from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createTestRuntime, importAndParse } from "./helpers.ts";
import type { TestRuntime } from "./helpers.ts";
import { buildDocx, buildPdf } from "./fixtures/documents.ts";
import { expectAppError } from "./test-utils.ts";

let harness: TestRuntime | null = null;

afterEach(async () => {
  if (harness !== null) {
    await harness.cleanup();
    harness = null;
  }
});

function mainStructurePdf(): Buffer {
  return buildPdf([
    [
      { size: 18, text: "Chapter One" },
      { size: 15, text: "Section A" },
      { size: 12, text: "Alpha paragraph." },
      { size: 12, text: "Beta paragraph." },
      { size: 15, text: "Section B" },
      { size: 12, text: "Gamma paragraph." },
    ],
    [
      { size: 18, text: "Chapter Two" },
      { size: 12, text: "Delta paragraph." },
    ],
  ]);
}

function headerFooterPdf(): Buffer {
  return buildPdf([
    [
      { size: 12, text: "Repeated header." },
      { size: 12, text: "Page one body." },
    ],
    [
      { size: 12, text: "Repeated header." },
      { size: 12, text: "Page two body." },
    ],
    [
      { size: 12, text: "Repeated header." },
      { size: 12, text: "Page three body." },
    ],
  ]);
}

async function setupParsed(testHarness: TestRuntime, pdf: Buffer): Promise<string> {
  const file = testHarness.writeSource("structure.pdf", pdf);
  const { handoutVersionId } = await importAndParse(testHarness, file, "结构校正测试");
  return handoutVersionId;
}

function findNode(
  tree: Awaited<ReturnType<TestRuntime["runtime"]["store"]["readTree"]>>,
  title: string,
) {
  const node = tree.nodes.find((item) => item.title === title || item.text === title);
  if (node === undefined) {
    throw new Error(`node not found: ${title}`);
  }
  return node;
}

describe("structure reads and manual corrections", () => {
  it("gates structure reads by version state and returns metadata/tree/paragraphs", async () => {
    harness = await createTestRuntime();
    const { runtime } = harness;
    const file = harness.writeSource("read.pdf", mainStructurePdf());
    harness.setPickPath(file);
    const picked = await runtime.importService.pickFile();
    const imported = await runtime.importService.importCandidate({
      candidateId: picked.candidateId,
      title: "读取测试",
    });
    const pendingMeta = await runtime.structureService.getMetadata({
      handoutVersionId: imported.handoutVersionId,
    });
    expect(pendingMeta.versionStatus).toBe("pending");
    const notParsed = await expectAppError(() =>
      runtime.structureService.getTree({ handoutVersionId: imported.handoutVersionId }),
    );
    expect(notParsed.code).toBe("VERSION_NOT_PARSED");
    const notParsedParagraphs = await expectAppError(() =>
      runtime.structureService.getParagraphs({ handoutVersionId: imported.handoutVersionId }),
    );
    expect(notParsedParagraphs.code).toBe("VERSION_NOT_PARSED");

    await runtime.parseService.startParse({ handoutVersionId: imported.handoutVersionId });
    await runtime.parseService.waitForParseCompletion(imported.handoutVersionId);
    const meta = await runtime.structureService.getMetadata({
      handoutVersionId: imported.handoutVersionId,
    });
    expect(meta.versionStatus).toBe("succeeded");
    const tree = await runtime.structureService.getTree({
      handoutVersionId: imported.handoutVersionId,
    });
    expect(tree.nodes.length).toBeGreaterThan(0);
    const sequence = await runtime.structureService.getParagraphs({
      handoutVersionId: imported.handoutVersionId,
    });
    expect(sequence.normalizedBodyText).toBe(sequence.paragraphs.map((p) => p.text).join("\n"));
  });

  it("promotes, demotes and reparents nodes with records, version increments and change events", async () => {
    harness = await createTestRuntime();
    const { runtime } = harness;
    const versionId = await setupParsed(harness, mainStructurePdf());
    const initialHash = (await runtime.store.readMeta(versionId)).contentHash;
    const tree1 = await runtime.structureService.getTree({ handoutVersionId: versionId });
    const sectionA = findNode(tree1, "Section A");
    const sectionB = findNode(tree1, "Section B");
    const chapterOne = findNode(tree1, "Chapter One");
    const chapterTwo = findNode(tree1, "Chapter Two");
    const delta = findNode(tree1, "Delta paragraph.");
    expect(sectionA.parentId).toBe(chapterOne.nodeId);
    expect(sectionB.parentId).toBe(chapterOne.nodeId);

    // promote：Section B → 祖父（虚拟根），插在原父节点之后
    const promotedB = await runtime.correctionService.changeLevel({
      handoutVersionId: versionId,
      expectedStructureVersion: 1,
      nodeId: sectionB.nodeId,
      action: "promote",
    });
    expect(promotedB.structureVersion).toBe(2);
    expect(promotedB.correction.correctionType).toBe("change_level");
    expect(promotedB.correction.correctedBy.kind).toBe("local");
    expect(promotedB.correction.params).toMatchObject({
      nodeId: sectionB.nodeId,
      action: "promote",
      previousParentId: chapterOne.nodeId,
    });
    expect(promotedB.correction.affectedNodeIds).toContain(sectionB.nodeId);
    expect(promotedB.correction.affectedNodeIds).toContain(
      findNode(tree1, "Gamma paragraph.").nodeId,
    );
    expect(findNode(promotedB.tree, "Section B").parentId).toBe(promotedB.tree.rootId);

    // 旧版本号提交 → STALE_STRUCTURE_VERSION
    const stale = await expectAppError(() =>
      runtime.correctionService.changeLevel({
        handoutVersionId: versionId,
        expectedStructureVersion: 1,
        nodeId: chapterTwo.nodeId,
        action: "promote",
      }),
    );
    expect(stale.code).toBe("STALE_STRUCTURE_VERSION");

    // promote Section A → 根级，紧随 Chapter One
    const promotedA = await runtime.correctionService.changeLevel({
      handoutVersionId: versionId,
      expectedStructureVersion: 2,
      nodeId: sectionA.nodeId,
      action: "promote",
    });
    expect(promotedA.structureVersion).toBe(3);
    expect(findNode(promotedA.tree, "Section A").parentId).toBe(promotedA.tree.rootId);

    // demote Section A → 挂到前一个同级标题 Chapter One 下
    const demotedA = await runtime.correctionService.changeLevel({
      handoutVersionId: versionId,
      expectedStructureVersion: 3,
      nodeId: sectionA.nodeId,
      action: "demote",
    });
    expect(demotedA.structureVersion).toBe(4);
    expect(findNode(demotedA.tree, "Section A").parentId).toBe(chapterOne.nodeId);

    // reparent：Delta → Chapter One 的第 0 个位置
    const reparented = await runtime.correctionService.changeLevel({
      handoutVersionId: versionId,
      expectedStructureVersion: 4,
      nodeId: delta.nodeId,
      action: "reparent",
      newParentId: chapterOne.nodeId,
      insertIndex: 0,
    });
    expect(reparented.structureVersion).toBe(5);
    const movedDelta = findNode(reparented.tree, "Delta paragraph.");
    expect(movedDelta.parentId).toBe(chapterOne.nodeId);
    expect(reparented.correction.params).toMatchObject({
      nodeId: delta.nodeId,
      action: "reparent",
      newParentId: chapterOne.nodeId,
      insertIndex: 0,
      previousParentId: chapterTwo.nodeId,
    });
    expect(findNode(reparented.tree, "Chapter One").childIds[0]).toBe(delta.nodeId);
    expect(reparented.sequence.paragraphs[0]?.nodeId).toBe(delta.nodeId);

    // 非法操作
    const rootPromote = await expectAppError(() =>
      runtime.correctionService.changeLevel({
        handoutVersionId: versionId,
        expectedStructureVersion: 5,
        nodeId: sectionB.nodeId,
        action: "promote",
      }),
    );
    expect(rootPromote.code).toBe("CORRECTION_REJECTED");
    expect(rootPromote.detail?.reasonCode).toBe("ROOT_CANNOT_PROMOTE");

    const selfDescendant = await expectAppError(() =>
      runtime.correctionService.changeLevel({
        handoutVersionId: versionId,
        expectedStructureVersion: 5,
        nodeId: chapterOne.nodeId,
        action: "reparent",
        newParentId: findNode(reparented.tree, "Alpha paragraph.").nodeId,
      }),
    );
    expect(selfDescendant.detail?.reasonCode).toBe("TARGET_IS_SELF_OR_DESCENDANT");

    const paragraphParent = await expectAppError(() =>
      runtime.correctionService.changeLevel({
        handoutVersionId: versionId,
        expectedStructureVersion: 5,
        nodeId: chapterTwo.nodeId,
        action: "reparent",
        newParentId: findNode(reparented.tree, "Alpha paragraph.").nodeId,
      }),
    );
    expect(paragraphParent.detail?.reasonCode).toBe("ILLEGAL_PARENT_CHILD");

    const descendantTarget = await expectAppError(() =>
      runtime.correctionService.changeLevel({
        handoutVersionId: versionId,
        expectedStructureVersion: 5,
        nodeId: sectionA.nodeId,
        action: "reparent",
        newParentId: findNode(reparented.tree, "Beta paragraph.").nodeId,
      }),
    );
    expect(descendantTarget.detail?.reasonCode).toBe("TARGET_IS_SELF_OR_DESCENDANT");

    const outOfRange = await expectAppError(() =>
      runtime.correctionService.changeLevel({
        handoutVersionId: versionId,
        expectedStructureVersion: 5,
        nodeId: delta.nodeId,
        action: "reparent",
        newParentId: chapterTwo.nodeId,
        insertIndex: 99,
      }),
    );
    expect(outOfRange.detail?.reasonCode).toBe("INSERT_INDEX_OUT_OF_RANGE");

    const missingNode = await expectAppError(() =>
      runtime.correctionService.changeLevel({
        handoutVersionId: versionId,
        expectedStructureVersion: 5,
        nodeId: "node-missing",
        action: "promote",
      }),
    );
    expect(missingNode.code).toBe("NODE_NOT_FOUND");

    // 校正记录、版本与变更事件落盘
    const meta = await runtime.store.readMeta(versionId);
    expect(meta.structureVersion).toBe(5);
    expect(meta.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(meta.contentHash).not.toBe(initialHash);
    const records = await runtime.correctionService.listCorrections({
      handoutVersionId: versionId,
    });
    expect(records.records.map((record) => record.afterStructureVersion)).toEqual([2, 3, 4, 5]);
    const structureChange = JSON.parse(
      await fs.promises.readFile(runtime.store.paths.structureChangeFile(versionId), "utf8"),
    ) as { reason: string; structureVersion: number; contentHash: string };
    expect(structureChange.reason).toBe("correction");
    expect(structureChange.structureVersion).toBe(5);
    expect(structureChange.contentHash).toBe(meta.contentHash);
    const events = (
      await fs.promises.readFile(runtime.store.paths.structureChangesNdjsonFile(versionId), "utf8")
    )
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { reason: string; structureVersion: number });
    expect(events.map((event) => event.reason)).toEqual([
      "parse",
      "correction",
      "correction",
      "correction",
      "correction",
    ]);
    expect(events.map((event) => event.structureVersion)).toEqual([1, 2, 3, 4, 5]);
  });

  it("merges adjacent same-parent siblings and rejects illegal merges", async () => {
    harness = await createTestRuntime();
    const { runtime } = harness;
    const versionId = await setupParsed(harness, mainStructurePdf());
    const tree = await runtime.structureService.getTree({ handoutVersionId: versionId });
    const alpha = findNode(tree, "Alpha paragraph.");
    const beta = findNode(tree, "Beta paragraph.");
    const gamma = findNode(tree, "Gamma paragraph.");
    const delta = findNode(tree, "Delta paragraph.");
    const chapterOne = findNode(tree, "Chapter One");
    const sectionB = findNode(tree, "Section B");

    const merged = await runtime.correctionService.mergeNodes({
      handoutVersionId: versionId,
      expectedStructureVersion: 1,
      nodeIds: [alpha.nodeId, beta.nodeId],
    });
    expect(merged.structureVersion).toBe(2);
    expect(merged.correction.correctionType).toBe("merge_nodes");
    expect(merged.correction.predecessorNodeIds).toEqual([alpha.nodeId, beta.nodeId]);
    expect(merged.correction.affectedNodeIds).toEqual(["node-merged-v2-0001"]);
    const mergedNode = merged.tree.nodes.find((node) => node.nodeId === "node-merged-v2-0001");
    expect(mergedNode?.text).toBe("Alpha paragraph. Beta paragraph.");
    expect(mergedNode?.parentId).toBe(findNode(merged.tree, "Section A").nodeId);

    const crossParent = await expectAppError(() =>
      runtime.correctionService.mergeNodes({
        handoutVersionId: versionId,
        expectedStructureVersion: 2,
        nodeIds: ["node-merged-v2-0001", gamma.nodeId],
      }),
    );
    expect(crossParent.detail?.reasonCode).toBe("MERGE_CROSS_PARENT_FORBIDDEN");

    // delta → Chapter One 第 0 位；gamma → Chapter One 第 2 位
    await runtime.correctionService.changeLevel({
      handoutVersionId: versionId,
      expectedStructureVersion: 2,
      nodeId: delta.nodeId,
      action: "reparent",
      newParentId: chapterOne.nodeId,
      insertIndex: 0,
    });
    await runtime.correctionService.changeLevel({
      handoutVersionId: versionId,
      expectedStructureVersion: 3,
      nodeId: gamma.nodeId,
      action: "reparent",
      newParentId: chapterOne.nodeId,
      insertIndex: 2,
    });

    const typeMismatch = await expectAppError(() =>
      runtime.correctionService.mergeNodes({
        handoutVersionId: versionId,
        expectedStructureVersion: 4,
        nodeIds: [delta.nodeId, sectionB.nodeId],
      }),
    );
    expect(typeMismatch.detail?.reasonCode).toBe("MERGE_TYPE_MISMATCH");

    const notAdjacent = await expectAppError(() =>
      runtime.correctionService.mergeNodes({
        handoutVersionId: versionId,
        expectedStructureVersion: 4,
        nodeIds: [delta.nodeId, gamma.nodeId],
      }),
    );
    expect(notAdjacent.detail?.reasonCode).toBe("MERGE_NOT_ADJACENT_SIBLINGS");
  });

  it("previews and deletes repeated header/footer candidates only", async () => {
    harness = await createTestRuntime();
    const { runtime } = harness;
    const versionId = await setupParsed(harness, headerFooterPdf());

    const candidates = await runtime.structureService.getHeaderFooterCandidates({
      handoutVersionId: versionId,
    });
    expect(candidates.groups).toHaveLength(1);
    const group = candidates.groups[0];
    expect(group?.reason).toBe("repeated_across_pages");
    expect(group?.pages).toEqual([1, 2, 3]);
    expect(group?.paragraphIds).toHaveLength(3);

    const previewAll = await runtime.structureService.previewDelete({
      handoutVersionId: versionId,
      mode: "repeated_text",
    });
    expect(previewAll.hits).toHaveLength(3);
    expect(previewAll.estimatedAffectedCount).toBe(3);
    expect(previewAll.hits.every((hit) => hit.isHeaderFooterCandidate)).toBe(true);
    expect(previewAll.hits.every((hit) => hit.textPreview.length <= 80)).toBe(true);

    const tree = await runtime.structureService.getTree({ handoutVersionId: versionId });
    const body = findNode(tree, "Page one body.");
    const rejected = await expectAppError(() =>
      runtime.correctionService.deleteHeaderFooter({
        handoutVersionId: versionId,
        expectedStructureVersion: 1,
        mode: "selected",
        nodeIds: [body.nodeId],
      }),
    );
    expect(rejected.code).toBe("CORRECTION_REJECTED");
    expect(rejected.detail?.reasonCode).toBe("DELETE_ONLY_HEADER_FOOTER_ALLOWED");

    const oneHeader = group?.paragraphIds[0] ?? "missing";
    const deleted = await runtime.correctionService.deleteHeaderFooter({
      handoutVersionId: versionId,
      expectedStructureVersion: 1,
      mode: "selected",
      nodeIds: [oneHeader],
    });
    expect(deleted.structureVersion).toBe(2);
    expect(deleted.correction.correctionType).toBe("delete_header_footer");
    expect(deleted.correction.params).toMatchObject({
      mode: "selected",
      nodeIds: [oneHeader],
      ruleVersion: "v1",
    });
    expect(deleted.sequence.normalizedBodyText.split("Repeated header.").length - 1).toBe(2);
    expect(deleted.tree.nodes.some((node) => node.nodeId === oneHeader)).toBe(false);

    // 全部批量删除
    const remainingHeaders = (
      await runtime.structureService.getHeaderFooterCandidates({
        handoutVersionId: versionId,
      })
    ).groups.flatMap((item) => item.paragraphIds);
    expect(remainingHeaders).toHaveLength(2);
    const batchDeleted = await runtime.correctionService.deleteHeaderFooter({
      handoutVersionId: versionId,
      expectedStructureVersion: 2,
      mode: "repeated_text",
    });
    expect(batchDeleted.structureVersion).toBe(3);
    expect(batchDeleted.sequence.normalizedBodyText).not.toContain("Repeated header.");
    expect(batchDeleted.sequence.paragraphs.map((paragraph) => paragraph.text)).toEqual([
      "Page one body.",
      "Page two body.",
      "Page three body.",
    ]);

    const noCandidates = await expectAppError(() =>
      runtime.correctionService.deleteHeaderFooter({
        handoutVersionId: versionId,
        expectedStructureVersion: 3,
        mode: "repeated_text",
      }),
    );
    expect(noCandidates.detail?.reasonCode).toBe("NO_DELETE_CANDIDATES");
  });

  it("reverts to a historical snapshot as an appended record without deleting history", async () => {
    harness = await createTestRuntime();
    const { runtime } = harness;
    const versionId = await setupParsed(harness, mainStructurePdf());
    const tree1 = await runtime.structureService.getTree({ handoutVersionId: versionId });
    const sectionB = findNode(tree1, "Section B");

    await runtime.correctionService.changeLevel({
      handoutVersionId: versionId,
      expectedStructureVersion: 1,
      nodeId: sectionB.nodeId,
      action: "promote",
    });
    await runtime.correctionService.changeLevel({
      handoutVersionId: versionId,
      expectedStructureVersion: 2,
      nodeId: findNode(tree1, "Delta paragraph.").nodeId,
      action: "reparent",
      newParentId: findNode(tree1, "Chapter One").nodeId,
      insertIndex: 0,
    });

    const invalidTarget = await expectAppError(() =>
      runtime.correctionService.revert({
        handoutVersionId: versionId,
        expectedStructureVersion: 3,
        targetStructureVersion: 3,
      }),
    );
    expect(invalidTarget.detail?.reasonCode).toBe("REVERT_TARGET_INVALID");

    const reverted = await runtime.correctionService.revert({
      handoutVersionId: versionId,
      expectedStructureVersion: 3,
      targetStructureVersion: 1,
    });
    expect(reverted.structureVersion).toBe(4);
    expect(reverted.correction.correctionType).toBe("revert_to_version");
    expect(reverted.correction.params).toEqual({ targetStructureVersion: 1 });
    expect(reverted.correction.beforeStructureVersion).toBe(3);
    expect(reverted.correction.afterStructureVersion).toBe(4);
    const normalize = (tree: typeof reverted.tree) =>
      tree.nodes.map((node) => ({
        ...node,
        parentId: node.parentId === tree.rootId ? "$root" : node.parentId,
      }));
    expect(normalize(reverted.tree)).toEqual(normalize(tree1));
    expect(reverted.sequence.normalizedBodyText).toBe(
      (await runtime.store.readSequence(versionId)).normalizedBodyText,
    );

    const records = await runtime.correctionService.listCorrections({
      handoutVersionId: versionId,
    });
    expect(records.records.map((record) => record.correctionType)).toEqual([
      "change_level",
      "change_level",
      "revert_to_version",
    ]);
    const change = JSON.parse(
      await fs.promises.readFile(runtime.store.paths.structureChangeFile(versionId), "utf8"),
    ) as { reason: string; structureVersion: number };
    expect(change.reason).toBe("revert");
    expect(change.structureVersion).toBe(4);
  });

  it("exports validated JSON bundles and previews source with DOCX degradation", async () => {
    harness = await createTestRuntime();
    const { runtime } = harness;
    const versionId = await setupParsed(harness, mainStructurePdf());
    const tree = await runtime.structureService.getTree({ handoutVersionId: versionId });
    const target = path.join(harness.root, "exported.json");
    harness.saveTarget = target;
    const exported = await runtime.exportService.exportJson({ handoutVersionId: versionId });
    expect(exported).toEqual({ status: "exported", fileName: "exported.json" });
    const bundle = JSON.parse(await fs.promises.readFile(target, "utf8")) as {
      exportKind: string;
      tree: unknown;
      sequence: unknown;
      metadata: { structureVersion: number };
    };
    expect(bundle.exportKind).toBe("structure_export");
    expect(bundle.tree).toEqual(tree);
    expect(bundle.metadata.structureVersion).toBe(1);

    harness.saveTarget = null;
    await expect(
      runtime.exportService.exportJson({ handoutVersionId: versionId }),
    ).resolves.toEqual({
      status: "cancelled",
    });

    const nodeId = tree.nodes[0]?.nodeId ?? "missing";
    const previewed = await runtime.previewService.previewSource({
      handoutVersionId: versionId,
      nodeId,
    });
    expect(previewed.status).toBe("opened");
    expect(previewed.degraded).toBe(false);
    expect(previewed.pageIndexKind).toBe("pdf_physical");
    expect(harness.openPathCalls).toHaveLength(1);

    const missingNode = await expectAppError(() =>
      runtime.previewService.previewSource({
        handoutVersionId: versionId,
        nodeId: "node-missing",
      }),
    );
    expect(missingNode.code).toBe("NODE_NOT_FOUND");

    // 删除原件 → SOURCE_FILE_NOT_FOUND
    fs.rmSync(runtime.store.paths.sourceFile(versionId, "pdf"));
    const missingSource = await expectAppError(() =>
      runtime.previewService.previewSource({ handoutVersionId: versionId, nodeId }),
    );
    expect(missingSource.code).toBe("SOURCE_FILE_NOT_FOUND");

    // DOCX 逻辑页降级
    const docxFile = harness.writeSource(
      "degrade.docx",
      buildDocx([{ kind: "paragraph", text: "DOCX 段落。" }]),
    );
    const docxVersion = (await importAndParse(harness, docxFile, "DOCX 降级")).handoutVersionId;
    const docxTree = await runtime.structureService.getTree({ handoutVersionId: docxVersion });
    const docxPreview = await runtime.previewService.previewSource({
      handoutVersionId: docxVersion,
      nodeId: docxTree.nodes[0]?.nodeId ?? "missing",
    });
    expect(docxPreview.status).toBe("opened_degraded");
    expect(docxPreview.degraded).toBe(true);
    expect(docxPreview.notice).not.toBeNull();
  });
});
