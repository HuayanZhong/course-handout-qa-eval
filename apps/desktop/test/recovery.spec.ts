import fs from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import { normalizedParagraphSequenceSchema, structureTreeSchema } from "@handout/contracts";

import { createDesktopRuntime } from "../src/main/runtime.ts";
import type { DesktopRuntime } from "../src/main/runtime.ts";
import { createStructuredLogger } from "../src/main/observability/structured-logger.ts";
import type { WorkspaceHooks } from "../src/main/workspace/workspace-store.ts";
import { createTestRuntime, importAndParse } from "./helpers.ts";
import type { TestRuntime } from "./helpers.ts";
import { buildPdf } from "./fixtures/documents.ts";
import { expectAppError } from "./test-utils.ts";

let harness: TestRuntime | null = null;

afterEach(async () => {
  if (harness !== null) {
    await harness.cleanup();
    harness = null;
  }
});

function structurePdf(): Buffer {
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

async function restartRuntime(
  workspaceRoot: string,
  hooks?: WorkspaceHooks,
): Promise<DesktopRuntime> {
  const runtime = createDesktopRuntime({
    workspaceRoot,
    logger: createStructuredLogger({ sink: () => undefined }),
    pickFileDialog: async () => null,
    saveJsonDialog: async () => null,
    openPath: async () => "",
    ...(hooks !== undefined ? { hooks } : {}),
  });
  await runtime.ensureReady();
  return runtime;
}

describe("crash recovery & atomic correction commits", () => {
  const preCommitSteps = [
    "correction:beforeRecord",
    "correction:beforeSnapshot",
    "correction:beforeTree",
    "correction:beforeSequence",
    "correction:beforeMeta",
  ];

  for (const step of [...preCommitSteps, "correction:afterMeta"]) {
    it(`recovers to a consistent atomic state when interrupted at ${step}`, async () => {
      harness = await createTestRuntime({
        hooks: {
          onStep: (current) => {
            if (current === step) {
              throw new Error(`injected crash at ${current}`);
            }
          },
        },
      });
      const file = harness.writeSource("crash-correction.pdf", structurePdf());
      const { handoutVersionId } = await importAndParse(harness, file, "崩溃恢复");
      const { runtime } = harness;
      const tree1 = await runtime.store.readTree(handoutVersionId);
      const sectionB = tree1.nodes.find((node) => node.title === "Section B");
      expect(sectionB).toBeDefined();
      const crashError = await expectAppError(() =>
        runtime.correctionService.changeLevel({
          handoutVersionId,
          expectedStructureVersion: 1,
          nodeId: sectionB?.nodeId ?? "missing",
          action: "reparent",
          newParentId: tree1.rootId,
        }),
      );
      expect(crashError.code).toBe("WORKSPACE_ACCESS_DENIED");

      const restarted = await restartRuntime(runtime.config.workspaceRoot);
      const meta = await restarted.store.readMeta(handoutVersionId);
      const expectedVersion = step === "correction:afterMeta" ? 2 : 1;
      expect(meta.structureVersion).toBe(expectedVersion);
      const tree = await restarted.store.readTree(handoutVersionId);
      const sequence = await restarted.store.readSequence(handoutVersionId);
      const snapshot = await restarted.store.readSnapshot(handoutVersionId, expectedVersion);
      expect(() => structureTreeSchema.parse(tree)).not.toThrow();
      expect(() => normalizedParagraphSequenceSchema.parse(sequence)).not.toThrow();
      expect(sequence.structureVersion).toBe(expectedVersion);
      expect(tree.nodes.map((node) => node.nodeId)).toEqual(
        snapshot.nodes.map((node) => node.nodeId),
      );
      const chapterOneId = tree.nodes.find((node) => node.title === "Chapter One")?.nodeId;
      const sectionBNode = tree.nodes.find((node) => node.title === "Section B");
      expect(sectionBNode?.parentId).toBe(expectedVersion === 2 ? tree.rootId : chapterOneId);
      expect(meta.contentHash).toMatch(/^[0-9a-f]{64}$/);

      // 未提交尾已清理：版本号 > meta.structureVersion 的快照/校正不存在
      const correctionsDir = restarted.store.paths.correctionsDir(handoutVersionId);
      const snapshotsDir = restarted.store.paths.snapshotsDir(handoutVersionId);
      const correctionFiles = fs.existsSync(correctionsDir) ? fs.readdirSync(correctionsDir) : [];
      const snapshotFiles = fs.existsSync(snapshotsDir) ? fs.readdirSync(snapshotsDir) : [];
      expect(correctionFiles).toEqual(expectedVersion === 2 ? ["v2.json"] : []);
      expect(snapshotFiles).toEqual(expectedVersion === 2 ? ["v1.json", "v2.json"] : ["v1.json"]);

      // 校正记录与投影一致
      const records = await restarted.correctionService.listCorrections({
        handoutVersionId,
      });
      expect(records.records.map((record) => record.afterStructureVersion)).toEqual(
        expectedVersion === 2 ? [2] : [],
      );
      const ndjsonFile = restarted.store.paths.correctionsNdjsonFile(handoutVersionId);
      const ndjsonCount = fs.existsSync(ndjsonFile)
        ? fs.readFileSync(ndjsonFile, "utf8").trim().split("\n").length
        : 0;
      expect(ndjsonCount).toBe(expectedVersion === 2 ? 1 : 0);

      // 变更事件完整覆盖 1..meta.structureVersion
      const events = fs
        .readFileSync(restarted.store.paths.structureChangesNdjsonFile(handoutVersionId), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as { structureVersion: number; contentHash: string });
      expect(events.map((event) => event.structureVersion)).toEqual(
        expectedVersion === 2 ? [1, 2] : [1],
      );
      expect(events.at(-1)?.contentHash).toBe(meta.contentHash);
      const latest = JSON.parse(
        fs.readFileSync(restarted.store.paths.structureChangeFile(handoutVersionId), "utf8"),
      ) as { structureVersion: number; contentHash: string };
      expect(latest).toEqual(events.at(-1));
    });
  }

  it("rolls back an interrupted initial parse before meta commit and permits retry", async () => {
    harness = await createTestRuntime({
      hooks: {
        onStep: (step) => {
          if (step === "initial:beforeMeta") {
            throw new Error("crash before initial meta");
          }
        },
      },
    });
    const file = harness.writeSource("crash-initial.pdf", structurePdf());
    const { handoutVersionId } = await importAndParse(harness, file, "初始解析崩溃");
    const meta = await harness.runtime.store.readMeta(handoutVersionId);
    expect(meta.versionStatus).toBe("failed");
    expect(meta.lastParseAttempt?.error?.detail?.errorType).toBe("PARSE_INTERNAL_ERROR");
    expect(fs.existsSync(harness.runtime.store.paths.treeFile(handoutVersionId))).toBe(false);
    expect(fs.existsSync(harness.runtime.store.paths.paragraphsFile(handoutVersionId))).toBe(false);
  });

  it("treats a crash after initial meta commit as success and repairs event projections", async () => {
    harness = await createTestRuntime({
      hooks: {
        onStep: (step) => {
          if (step === "initial:afterMeta") {
            throw new Error("crash after initial meta");
          }
        },
      },
    });
    const file = harness.writeSource("crash-after-meta.pdf", structurePdf());
    const { handoutVersionId } = await importAndParse(harness, file, "初始提交点后崩溃");
    const meta = await harness.runtime.store.readMeta(handoutVersionId);
    expect(meta.versionStatus).toBe("succeeded");
    expect(meta.structureVersion).toBe(1);
    const events = fs.readFileSync(
      harness.runtime.store.paths.structureChangesNdjsonFile(handoutVersionId),
      "utf8",
    );
    expect(events).toContain('"structureVersion":1');
    expect(fs.existsSync(harness.runtime.store.paths.structureChangeFile(handoutVersionId))).toBe(
      true,
    );
  });

  it("rebuilds corrupt tree, corrections.ndjson and event projections on restart", async () => {
    harness = await createTestRuntime();
    const file = harness.writeSource("rebuild.pdf", structurePdf());
    const { handoutVersionId } = await importAndParse(harness, file, "投影重建");
    const { runtime } = harness;
    const tree1 = await runtime.store.readTree(handoutVersionId);
    const sectionB = tree1.nodes.find((node) => node.title === "Section B");
    const corrected = await runtime.correctionService.changeLevel({
      handoutVersionId,
      expectedStructureVersion: 1,
      nodeId: sectionB?.nodeId ?? "missing",
      action: "reparent",
      newParentId: tree1.rootId,
    });
    // 破坏当前树、删除投影文件
    fs.writeFileSync(runtime.store.paths.treeFile(handoutVersionId), "{broken json");
    fs.rmSync(runtime.store.paths.correctionsNdjsonFile(handoutVersionId));
    fs.rmSync(runtime.store.paths.structureChangesNdjsonFile(handoutVersionId));
    fs.rmSync(runtime.store.paths.structureChangeFile(handoutVersionId));

    const restarted = await restartRuntime(runtime.config.workspaceRoot);
    const tree = await restarted.store.readTree(handoutVersionId);
    expect(tree).toEqual(corrected.tree);
    const records = fs.readFileSync(
      restarted.store.paths.correctionsNdjsonFile(handoutVersionId),
      "utf8",
    );
    expect(records.trim().split("\n")).toHaveLength(1);
    const events = fs
      .readFileSync(restarted.store.paths.structureChangesNdjsonFile(handoutVersionId), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { structureVersion: number; reason: string });
    expect(events.map((event) => [event.structureVersion, event.reason])).toEqual([
      [1, "parse"],
      [2, "correction"],
    ]);
    const latest = JSON.parse(
      fs.readFileSync(restarted.store.paths.structureChangeFile(handoutVersionId), "utf8"),
    ) as { structureVersion: number };
    expect(latest.structureVersion).toBe(2);
  });

  it("returns STALE_STRUCTURE_VERSION instead of applying corrections concurrently", async () => {
    harness = await createTestRuntime();
    const file = harness.writeSource("stale.pdf", structurePdf());
    const { handoutVersionId } = await importAndParse(harness, file, "并发校正");
    const tree = await harness.runtime.store.readTree(handoutVersionId);
    const sectionB = tree.nodes.find((node) => node.title === "Section B");
    const [first, second] = await Promise.allSettled([
      harness.runtime.correctionService.changeLevel({
        handoutVersionId,
        expectedStructureVersion: 1,
        nodeId: sectionB?.nodeId ?? "missing",
        action: "reparent",
        newParentId: tree.rootId,
      }),
      harness.runtime.correctionService.changeLevel({
        handoutVersionId,
        expectedStructureVersion: 1,
        nodeId: tree.nodes.find((node) => node.title === "Section A")?.nodeId ?? "missing",
        action: "reparent",
        newParentId: tree.rootId,
      }),
    ]);
    const fulfilled = [first, second].filter((result) => result.status === "fulfilled");
    const rejected = [first, second].filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const reason = (rejected[0] as PromiseRejectedResult).reason as { appError?: { code: string } };
    expect(reason.appError?.code).toBe("STALE_STRUCTURE_VERSION");
    const meta = await harness.runtime.store.readMeta(handoutVersionId);
    expect(meta.structureVersion).toBe(2);
    const error = await expectAppError(() =>
      harness!.runtime.correctionService.changeLevel({
        handoutVersionId,
        expectedStructureVersion: 1,
        nodeId: "node-missing",
        action: "promote",
      }),
    );
    expect(error.code).toBe("STALE_STRUCTURE_VERSION");
  });
});
