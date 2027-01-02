import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { SCHEMA_VERSION, documentFormatSchema, parseMetadataSchema } from "@handout/contracts";
import type { DocumentFormat, HandoutRecord, WorkspaceIndex } from "@handout/contracts";
import type {
  DiscardCandidateResult,
  ImportInput,
  ImportResult,
  ListVersionsInput,
  ListVersionsResult,
  PickFileResult,
} from "@handout/contracts/ipc";
import {
  HEADER_FOOTER_RULE_VERSION,
  PAGINATION_RULE_VERSION,
  STRUCTURE_RULE_VERSION,
  TEXT_NORMALIZATION_VERSION,
} from "@handout/deterministic";

import type { DesktopConfig } from "../config.ts";
import { AppErrorException, createAppError, raiseAppError } from "../errors.ts";
import { NOOP_LOGGER } from "../observability/structured-logger.ts";
import type { StructuredLogger } from "../observability/structured-logger.ts";
import { copyFileWithSha256, sha256FileHex } from "../workspace/atomic-write.ts";
import { sourceFileName } from "../workspace/path-guard.ts";
import {
  detectFileSignature,
  formatFromFileName,
  signatureMatchesFormat,
} from "../workspace/file-signature.ts";
import type { WorkspaceStore } from "../workspace/workspace-store.ts";

export type PickFileDialog = () => Promise<string | null>;

export interface ImportServiceOptions {
  store: WorkspaceStore;
  config: DesktopConfig;
  pickFileDialog: PickFileDialog;
  logger?: StructuredLogger;
  now?: () => string;
}

const STAGED_SOURCE_NAMES: ReadonlyMap<string, DocumentFormat> = new Map(
  documentFormatSchema.options.map((format) => [sourceFileName(format), format]),
);

async function readHeadBytes(filePath: string, length = 1024): Promise<Uint8Array> {
  const handle = await fs.promises.open(filePath, "r");
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

export class ImportService {
  private readonly store: WorkspaceStore;
  private readonly config: DesktopConfig;
  private readonly pickFileDialog: PickFileDialog;
  private readonly logger: StructuredLogger;
  private readonly now: () => string;

  constructor(options: ImportServiceOptions) {
    this.store = options.store;
    this.config = options.config;
    this.pickFileDialog = options.pickFileDialog;
    this.logger = options.logger ?? NOOP_LOGGER;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private assertSizeAllowed(sizeBytes: number): void {
    if (sizeBytes === 0) {
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "文件内容为空",
        guidance: "请选择非空的讲义文件",
        detail: { errorType: "EMPTY_FILE" },
      });
    }
    if (sizeBytes > this.config.maxImportBytes) {
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "文件大小超过导入上限",
        guidance: `单个文件不得超过 ${String(Math.floor(this.config.maxImportBytes / (1024 * 1024)))} MiB`,
        detail: { errorType: "FILE_TOO_LARGE" },
      });
    }
  }

  async pickFile(): Promise<PickFileResult> {
    let selected: string | null;
    try {
      selected = await this.pickFileDialog();
    } catch {
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "无法打开文件选择对话框",
        guidance: "请重试选择本地讲义文件",
      });
    }
    if (selected === null || selected.trim().length === 0) {
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "未选择文件",
        guidance: "请选择 PDF、PPTX 或 DOCX 讲义文件",
      });
    }
    return this.pickFileFromPath(selected);
  }

  /** 从指定本地路径生成导入候选（对话框选择与测试共用）。 */
  async pickFileFromPath(filePath: string): Promise<PickFileResult> {
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "无法读取所选文件",
        guidance: "请确认文件存在且可读",
      });
    }
    if (!stat.isFile()) {
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "所选路径不是文件",
        guidance: "请选择 PDF、PPTX 或 DOCX 讲义文件",
      });
    }
    const format = formatFromFileName(filePath);
    if (format === null) {
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "不支持的文件格式",
        guidance: "仅支持 PDF、PPTX、DOCX 讲义文件",
        detail: { errorType: "UNSUPPORTED_FORMAT" },
      });
    }
    this.assertSizeAllowed(stat.size);
    let head: Uint8Array;
    try {
      head = await readHeadBytes(filePath);
    } catch {
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "无法读取所选文件",
        guidance: "请确认文件存在且可读",
      });
    }
    const signature = detectFileSignature(head);
    if (!signatureMatchesFormat(signature, format)) {
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "文件内容与扩展名不符",
        guidance: "请确认文件未损坏且格式与扩展名一致",
        detail: { errorType: "UNSUPPORTED_FORMAT" },
      });
    }

    const candidateId = `cand-${randomUUID()}`;
    try {
      await fs.promises.mkdir(this.store.paths.stagingTmpDir(candidateId), { recursive: true });
      const { sizeBytes, sha256 } = await copyFileWithSha256(
        filePath,
        this.store.paths.stagingSourcePath(candidateId, format),
      );
      this.assertSizeAllowed(sizeBytes);
      const duplicateOfVersionIds = await this.store.findVersionIdsBySha256(sha256);
      this.logger.info("import.candidate_created", { status: "staged" });
      return {
        candidateId,
        fileName: path.basename(filePath),
        format,
        sizeBytes,
        sha256,
        duplicateOfVersionIds,
      };
    } catch (error) {
      await this.store.removeStaging(candidateId).catch(() => undefined);
      if (error instanceof AppErrorException) {
        throw error;
      }
      throw new AppErrorException(
        createAppError({
          code: "IMPORT_REJECTED",
          message: "无法复制所选文件到本地工作区",
          guidance: "请检查文件是否可读以及磁盘空间",
        }),
      );
    }
  }

  async importCandidate(input: ImportInput): Promise<ImportResult> {
    return this.store.runExclusive(() => this.importUnlocked(input));
  }

  private async importUnlocked(input: ImportInput): Promise<ImportResult> {
    const stagingDir = this.store.paths.stagingDir(input.candidateId);
    let entries: string[];
    try {
      entries = await fs.promises.readdir(stagingDir);
    } catch {
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "候选文件不存在或已失效",
        guidance: "请重新选择讲义文件",
      });
    }
    const matched = entries.find((name) => STAGED_SOURCE_NAMES.has(name));
    const matchedFormat = matched === undefined ? null : (STAGED_SOURCE_NAMES.get(matched) ?? null);
    if (matched === undefined || matchedFormat === null) {
      await this.store.removeStaging(input.candidateId).catch(() => undefined);
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "候选文件不存在或已失效",
        guidance: "请重新选择讲义文件",
      });
    }
    const format: DocumentFormat = matchedFormat;
    const stagedPath = path.join(stagingDir, matched);

    const indexBefore = await this.store.loadIndex();
    let resolved: ReturnType<ImportService["resolveRegistration"]>;
    try {
      resolved = this.resolveRegistration(indexBefore, input);
    } catch (error) {
      await this.store.removeStaging(input.candidateId).catch(() => undefined);
      throw error;
    }
    const indexAfter = resolved.index;
    let sha256: string;
    try {
      sha256 = await sha256FileHex(stagedPath);
    } catch {
      await this.store.removeStaging(input.candidateId).catch(() => undefined);
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "无法读取候选文件",
        guidance: "请重新选择讲义文件",
      });
    }

    const indexChanged = JSON.stringify(indexBefore) !== JSON.stringify(indexAfter);
    let indexSaved = false;
    let versionCreated = false;
    const handoutVersionId = `hv-${randomUUID()}`;
    try {
      if (indexChanged) {
        await this.store.saveIndex(indexAfter);
        indexSaved = true;
      }
      await fs.promises.mkdir(this.store.paths.tmpDir(handoutVersionId), { recursive: true });
      versionCreated = true;
      await this.store.moveFileIntoVersion(
        stagedPath,
        this.store.paths.sourceFile(handoutVersionId, format),
      );
      await this.store.writeRegistration(handoutVersionId, {
        courseTitle: resolved.courseTitle,
        handoutTitle: resolved.handoutTitle,
      });
      const now = this.now();
      const meta = parseMetadataSchema.parse({
        schemaVersion: SCHEMA_VERSION,
        handoutVersionId,
        courseId: resolved.courseId,
        handoutId: resolved.handoutId,
        title: input.title,
        sourceSha256: sha256,
        format,
        versionStatus: "pending",
        totalPages: null,
        pageIndexKind: null,
        parserName: null,
        parserVersion: null,
        structureRuleVersion: STRUCTURE_RULE_VERSION,
        textNormalizationVersion: TEXT_NORMALIZATION_VERSION,
        headerFooterRuleVersion: HEADER_FOOTER_RULE_VERSION,
        paginationRuleVersion: PAGINATION_RULE_VERSION,
        structureVersion: null,
        contentHash: null,
        createdAt: now,
        updatedAt: now,
        lastParseAttempt: null,
      });
      await this.store.writeMeta(meta);
      await this.store.removeStaging(input.candidateId).catch(() => {
        this.logger.warn("import.staging_cleanup_failed", {
          handoutVersionId,
          status: "warn",
        });
      });
      this.logger.info("import.version_created", {
        handoutVersionId,
        status: "pending",
      });
      return {
        schemaVersion: SCHEMA_VERSION,
        handoutVersionId,
        courseId: resolved.courseId,
        handoutId: resolved.handoutId,
        title: input.title,
        metadata: meta,
      };
    } catch (error) {
      if (versionCreated) {
        await this.store.removeVersionDir(handoutVersionId).catch(() => undefined);
      }
      if (indexSaved) {
        await this.store.saveIndex(indexBefore).catch(() => undefined);
      }
      await this.store.removeStaging(input.candidateId).catch(() => undefined);
      if (error instanceof AppErrorException) {
        throw error;
      }
      raiseAppError({
        code: "IMPORT_REJECTED",
        message: "导入失败",
        guidance: "请重试或重新选择讲义文件",
      });
    }
  }

  private resolveRegistration(
    index: WorkspaceIndex,
    input: ImportInput,
  ): {
    index: WorkspaceIndex;
    courseId: string;
    handoutId: string;
    courseTitle: string;
    handoutTitle: string;
  } {
    const now = this.now();
    const courses = [...index.courses];
    const handouts = [...index.handouts];

    let course;
    if (input.courseId !== undefined) {
      course = courses.find((item) => item.courseId === input.courseId);
      if (course === undefined) {
        raiseAppError({ code: "COURSE_NOT_FOUND", guidance: "请确认课程是否存在" });
      }
    } else {
      const courseTitle = input.courseTitle ?? input.title;
      course = courses.find((item) => item.title === courseTitle);
      if (course === undefined) {
        course = { courseId: `course-${randomUUID()}`, title: courseTitle, createdAt: now };
        courses.push(course);
      }
    }

    let handout: HandoutRecord | undefined;
    if (input.handoutId !== undefined) {
      handout = handouts.find((item) => item.handoutId === input.handoutId);
      if (handout === undefined || handout.courseId !== course.courseId) {
        raiseAppError({ code: "HANDOUT_NOT_FOUND", guidance: "请确认讲义是否属于所选课程" });
      }
    } else {
      const handoutTitle = input.handoutTitle ?? input.title;
      handout = handouts.find(
        (item) => item.courseId === course.courseId && item.title === handoutTitle,
      );
      if (handout === undefined) {
        handout = {
          handoutId: `handout-${randomUUID()}`,
          courseId: course.courseId,
          title: handoutTitle,
          createdAt: now,
        };
        handouts.push(handout);
      }
    }

    return {
      index: {
        schemaVersion: SCHEMA_VERSION,
        courses,
        handouts,
      },
      courseId: course.courseId,
      handoutId: handout.handoutId,
      courseTitle: course.title,
      handoutTitle: handout.title,
    };
  }

  async discardCandidate(input: { candidateId: string }): Promise<DiscardCandidateResult> {
    const discarded = await this.store.runExclusive(() =>
      this.store.removeStaging(input.candidateId),
    );
    return { discarded };
  }

  async listVersions(input?: ListVersionsInput): Promise<ListVersionsResult> {
    const versions = await this.store.listVersionSummaries({
      ...(input?.courseId !== undefined ? { courseId: input.courseId } : {}),
      ...(input?.handoutId !== undefined ? { handoutId: input.handoutId } : {}),
    });
    return { schemaVersion: SCHEMA_VERSION, versions };
  }
}
