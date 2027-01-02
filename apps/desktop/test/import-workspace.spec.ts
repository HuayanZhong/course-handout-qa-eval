import fs from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { writeFileAtomic } from "../src/main/workspace/atomic-write.ts";
import { createTestRuntime } from "./helpers.ts";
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

describe("import & workspace", () => {
  it("validates extension, emptiness, size limit and magic signature without leaving staging files", async () => {
    harness = await createTestRuntime({ configOverrides: { maxImportBytes: 1024 } });
    const { runtime } = harness;
    const stagingRoot = runtime.store.paths.stagingRoot();

    const unsupported = harness.writeSource("notes.txt", "hello");
    let error = await expectAppError(async () => {
      harness?.setPickPath(unsupported);
      await runtime.importService.pickFile();
    });
    expect(error.code).toBe("IMPORT_REJECTED");
    expect(error.detail?.errorType).toBe("UNSUPPORTED_FORMAT");

    const empty = harness.writeSource("empty.pdf", "");
    error = await expectAppError(async () => {
      harness?.setPickPath(empty);
      await runtime.importService.pickFile();
    });
    expect(error.detail?.errorType).toBe("EMPTY_FILE");

    const large = harness.writeSource("large.pdf", Buffer.alloc(2048, 0x25));
    error = await expectAppError(async () => {
      harness?.setPickPath(large);
      await runtime.importService.pickFile();
    });
    expect(error.detail?.errorType).toBe("FILE_TOO_LARGE");

    const mismatched = harness.writeSource(
      "fake.pdf",
      buildDocx([{ kind: "paragraph", text: "hi" }]),
    );
    error = await expectAppError(async () => {
      harness?.setPickPath(mismatched);
      await runtime.importService.pickFile();
    });
    expect(error.detail?.errorType).toBe("UNSUPPORTED_FORMAT");

    harness.setPickPath(null);
    error = await expectAppError(() => runtime.importService.pickFile());
    expect(error.code).toBe("IMPORT_REJECTED");

    expect(await fs.promises.readdir(stagingRoot)).toEqual([]);
  });

  it("stages a candidate with sha-256, detects duplicates and discards candidates", async () => {
    harness = await createTestRuntime();
    const { runtime } = harness;
    const pdf = buildPdf([[{ size: 12, text: "Duplicate check content." }]]);
    const file = harness.writeSource("dup.pdf", pdf);
    harness.setPickPath(file);
    const firstPick = await runtime.importService.pickFile();
    expect(firstPick.fileName).toBe("dup.pdf");
    expect(firstPick.format).toBe("pdf");
    expect(firstPick.sizeBytes).toBe(pdf.length);
    expect(firstPick.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(firstPick.duplicateOfVersionIds).toEqual([]);

    const discarded = await runtime.importService.discardCandidate({
      candidateId: firstPick.candidateId,
    });
    expect(discarded).toEqual({ discarded: true });
    expect(fs.existsSync(runtime.store.paths.stagingDir(firstPick.candidateId))).toBe(false);
    await expect(
      runtime.importService.discardCandidate({ candidateId: firstPick.candidateId }),
    ).resolves.toEqual({ discarded: false });

    const importCandidate = await runtime.importService.pickFile();
    const imported = await runtime.importService.importCandidate({
      candidateId: importCandidate.candidateId,
      title: "讲义 A",
    });
    expect(fs.existsSync(runtime.store.paths.stagingDir(importCandidate.candidateId))).toBe(false);

    const secondPick = await runtime.importService.pickFile();
    expect(secondPick.duplicateOfVersionIds).toEqual([imported.handoutVersionId]);
    // 重复导入仍生成新版本，旧版本不变
    const secondImport = await runtime.importService.importCandidate({
      candidateId: secondPick.candidateId,
      title: "讲义 A",
    });
    expect(secondImport.handoutVersionId).not.toBe(imported.handoutVersionId);
    expect(secondImport.courseId).toBe(imported.courseId);
    expect(secondImport.handoutId).toBe(imported.handoutId);
    const versions = await runtime.importService.listVersions();
    expect(versions.versions.map((version) => version.handoutVersionId)).toEqual([
      imported.handoutVersionId,
      secondImport.handoutVersionId,
    ]);
  });

  it("resolves course/handout registration rules and rejects invalid ids", async () => {
    harness = await createTestRuntime();
    const { runtime } = harness;
    const pdf = buildPdf([[{ size: 12, text: "Registration rules." }]]);
    const file = harness.writeSource("rules.pdf", pdf);
    const pick = async () => {
      harness?.setPickPath(file);
      return runtime.importService.pickFile();
    };

    const first = await runtime.importService.importCandidate({
      candidateId: (await pick()).candidateId,
      title: "数据结构",
      courseTitle: "数据结构课程",
      handoutTitle: "第一章讲义",
    });
    expect(first.title).toBe("数据结构");
    expect(first.metadata.versionStatus).toBe("pending");
    const index = await runtime.store.loadIndex();
    expect(index.courses.map((course) => course.title)).toEqual(["数据结构课程"]);
    expect(index.handouts.map((handout) => handout.title)).toEqual(["第一章讲义"]);

    // 同课程标题与讲义标题复用登记
    const second = await runtime.importService.importCandidate({
      candidateId: (await pick()).candidateId,
      title: "数据结构第二讲",
      courseTitle: "数据结构课程",
      handoutTitle: "第一章讲义",
    });
    expect(second.courseId).toBe(first.courseId);
    expect(second.handoutId).toBe(first.handoutId);

    // 显式课程 + 新讲义标题
    const third = await runtime.importService.importCandidate({
      candidateId: (await pick()).candidateId,
      title: "第二章",
      courseId: first.courseId,
      handoutTitle: "第二章讲义",
    });
    expect(third.courseId).toBe(first.courseId);
    expect(third.handoutId).not.toBe(first.handoutId);

    const otherCourse = await runtime.importService.importCandidate({
      candidateId: (await pick()).candidateId,
      title: "计算机网络第一章",
      courseTitle: "计算机网络课程",
      handoutTitle: "第一章讲义",
    });
    expect(otherCourse.courseId).not.toBe(first.courseId);

    const errorCourse = await expectAppError(async () => {
      await runtime.importService.importCandidate({
        candidateId: (await pick()).candidateId,
        title: "无效课程",
        courseId: "course-missing",
      });
    });
    expect(errorCourse.code).toBe("COURSE_NOT_FOUND");
    // 失败后 staging 已清理
    expect(await fs.promises.readdir(runtime.store.paths.stagingRoot())).toEqual([]);

    const errorHandout = await expectAppError(async () => {
      await runtime.importService.importCandidate({
        candidateId: (await pick()).candidateId,
        title: "错误讲义归属",
        courseId: otherCourse.courseId,
        handoutId: first.handoutId,
      });
    });
    expect(errorHandout.code).toBe("HANDOUT_NOT_FOUND");

    const filtered = await runtime.importService.listVersions({ handoutId: first.handoutId });
    expect(filtered.versions.map((version) => version.handoutVersionId)).toEqual([
      first.handoutVersionId,
      second.handoutVersionId,
    ]);
    expect(filtered.versions.every((version) => version.localSourceAvailable)).toBe(true);

    // workspace-index 丢失 / 损坏后从版本登记副本重建，课程 / 讲义标题不丢失
    fs.rmSync(runtime.store.paths.indexFile());
    const rebuilt = await runtime.store.loadIndex();
    expect(rebuilt.courses.find((course) => course.courseId === first.courseId)?.title).toBe(
      "数据结构课程",
    );
    expect(rebuilt.courses.find((course) => course.courseId === otherCourse.courseId)?.title).toBe(
      "计算机网络课程",
    );
    expect(rebuilt.handouts.find((handout) => handout.handoutId === first.handoutId)?.title).toBe(
      "第一章讲义",
    );
    expect(rebuilt.handouts.find((handout) => handout.handoutId === third.handoutId)?.title).toBe(
      "第二章讲义",
    );
  });

  it("blocks path traversal candidate ids and workspace path escapes", async () => {
    harness = await createTestRuntime();
    const { runtime } = harness;
    const traversal = await expectAppError(() =>
      runtime.importService.discardCandidate({ candidateId: "../outside" }),
    );
    expect(traversal.code).toBe("WORKSPACE_ACCESS_DENIED");
    const syncTraversal = await expectAppError(async () => runtime.store.paths.stagingDir(".."));
    expect(syncTraversal.code).toBe("WORKSPACE_ACCESS_DENIED");
    expect(() => runtime.store.paths.metaFile("../escape")).toThrow(/路径访问被拒绝/);
    const error = await expectAppError(async () => runtime.store.readMeta("../../etc/passwd"));
    expect(error.code).toBe("WORKSPACE_ACCESS_DENIED");
  });

  it("creates local identity + index and reconciles interrupted parsing on restart", async () => {
    harness = await createTestRuntime();
    const { runtime } = harness;
    const docx = buildDocx([
      { kind: "heading", level: 1, text: "第一章" },
      { kind: "paragraph", text: "解析中会中断的正文。" },
    ]);
    const file = harness.writeSource("crash.docx", docx);
    harness.setPickPath(file);
    const pick = await runtime.importService.pickFile();
    const imported = await runtime.importService.importCandidate({
      candidateId: pick.candidateId,
      title: "中断恢复",
    });
    const versionId = imported.handoutVersionId;

    // 模拟解析中强杀：meta 停在 parsing，且残留未提交产物
    await runtime.store.writeMeta({
      ...imported.metadata,
      versionStatus: "parsing",
      updatedAt: "2027-01-02T01:00:00.000Z",
      lastParseAttempt: {
        parseJobId: "pj-crash",
        startedAt: "2027-01-02T00:59:00.000Z",
        durationMs: null,
        status: "running",
        error: null,
        partial: null,
      },
    });
    const dir = runtime.store.paths.handoutDir(versionId);
    fs.mkdirSync(path.join(dir, "snapshots"), { recursive: true });
    fs.writeFileSync(path.join(dir, "snapshots", "v1.json"), '{"stale":true}');
    fs.writeFileSync(runtime.store.paths.treeFile(versionId), '{"stale":true}');
    fs.mkdirSync(runtime.store.paths.tmpDir(versionId), { recursive: true });
    fs.writeFileSync(path.join(runtime.store.paths.tmpDir(versionId), "left.tmp"), "x");
    // 模拟 staging 孤儿
    const orphanStaging = runtime.store.paths.stagingDir("cand-orphan");
    fs.mkdirSync(orphanStaging, { recursive: true });
    fs.writeFileSync(path.join(orphanStaging, "source.pdf"), "orphan");
    // 损坏 workspace-index
    fs.writeFileSync(runtime.store.paths.indexFile(), "{not json");

    // 使用同一 workspaceRoot 重新初始化新 store
    const { createDesktopRuntime } = await import("../src/main/runtime.ts");
    const runtime2 = createDesktopRuntime({
      workspaceRoot: runtime.config.workspaceRoot,
      pickFileDialog: async () => null,
      saveJsonDialog: async () => null,
      openPath: async () => "",
    });
    await runtime2.ensureReady();
    const recovered = await runtime2.store.readMeta(versionId);
    expect(recovered.versionStatus).toBe("failed");
    expect(recovered.lastParseAttempt?.status).toBe("failed");
    expect(recovered.lastParseAttempt?.durationMs).toBeNull();
    expect(recovered.lastParseAttempt?.startedAt).toBe("2027-01-02T00:59:00.000Z");
    expect(recovered.lastParseAttempt?.error?.code).toBe("PARSE_FAILED");
    expect(recovered.lastParseAttempt?.error?.detail?.errorType).toBe("PARSE_INTERNAL_ERROR");
    expect(recovered.lastParseAttempt?.error?.retryable).toBe(true);
    expect(fs.existsSync(runtime2.store.paths.treeFile(versionId))).toBe(false);
    expect(fs.existsSync(path.join(dir, "snapshots", "v1.json"))).toBe(false);
    expect(await fs.promises.readdir(runtime2.store.paths.tmpDir(versionId))).toEqual([]);
    expect(fs.existsSync(orphanStaging)).toBe(false);
    const index = await runtime2.store.loadIndex();
    expect(index.courses).toHaveLength(1);
    expect(index.handouts).toHaveLength(1);
    // 启动恢复后可重试解析成功
    await runtime2.parseService.startParse({ handoutVersionId: versionId });
    await runtime2.parseService.waitForParseCompletion(versionId);
    const retried = await runtime2.store.readMeta(versionId);
    expect(retried.versionStatus).toBe("succeeded");
  });

  it("leaves no temp files when atomic write fails before rename", async () => {
    harness = await createTestRuntime();
    const target = path.join(harness.root, "atomic.json");
    await writeFileAtomic(target, '{"ok":true}\n');
    const before = await fs.promises.readFile(target, "utf8");
    const error = await expectAppError(() =>
      writeFileAtomic(target, '{"ok":false}\n', {
        hooks: {
          beforeRename: () => {
            throw new Error("injected failure");
          },
        },
      }),
    );
    expect(error.code).toBe("WORKSPACE_ACCESS_DENIED");
    expect(await fs.promises.readFile(target, "utf8")).toBe(before);
    const files = await fs.promises.readdir(harness.root);
    expect(files.filter((name) => name.includes(".tmp-"))).toEqual([]);
  });
});
