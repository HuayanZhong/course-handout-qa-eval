import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  SCHEMA_VERSION,
  correctionRecordSchema,
  handoutVersionSummarySchema,
  localIdentitySchema,
  normalizedParagraphSequenceSchema,
  parseMetadataSchema,
  structureChangeEventSchema,
  structureTreeSchema,
  workspaceIndexSchema,
} from "@handout/contracts";
import type {
  AppError,
  CorrectionRecord,
  HandoutVersionSummary,
  LocalIdentity,
  NormalizedParagraphSequence,
  ParseMetadata,
  StructureChangeEvent,
  StructureTree,
  WorkspaceIndex,
} from "@handout/contracts";
import { computeContentHash, restoreStructureFromSnapshot } from "@handout/deterministic";
import type { StructureSnapshot } from "@handout/deterministic";

import { createAppError, raiseAppError } from "../errors.ts";
import { NOOP_LOGGER } from "../observability/structured-logger.ts";
import type { StructuredLogger } from "../observability/structured-logger.ts";
import {
  appendNdjsonLine,
  emptyDirectory,
  errorCodeOf,
  pathExists,
  removeDirectoryRecursive,
  renameWithRetry,
  writeFileAtomic,
  writeJsonAtomic,
} from "./atomic-write.ts";
import { WorkspacePaths, assertSafeWorkspaceId, isSafeWorkspaceId } from "./path-guard.ts";
import { parseStructureSnapshot } from "../structure/snapshot-guard.ts";

export interface WorkspaceHooks {
  /** 测试用故障注入点（提交步骤名）；正常运行时为 undefined。 */
  onStep?: (step: string) => void | Promise<void>;
}

export interface WorkspaceStoreOptions {
  root: string;
  now?: () => string;
  logger?: StructuredLogger;
  hooks?: WorkspaceHooks;
}

export interface WorkspaceRegistration {
  courseTitle: string;
  handoutTitle: string;
}

export interface CommitInitialStructureInput {
  meta: ParseMetadata;
  tree: StructureTree;
  sequence: NormalizedParagraphSequence;
  snapshot: StructureSnapshot;
  changeEvent: StructureChangeEvent;
}

export interface CommitCorrectionInput {
  meta: ParseMetadata;
  beforeSnapshot: StructureSnapshot;
  tree: StructureTree;
  sequence: NormalizedParagraphSequence;
  snapshot: StructureSnapshot;
  correction: CorrectionRecord;
  changeEvent: StructureChangeEvent;
}

export class WorkspaceStore {
  readonly paths: WorkspacePaths;
  private readonly now: () => string;
  private readonly logger: StructuredLogger;
  private readonly hooks: WorkspaceHooks | undefined;
  private identity: LocalIdentity | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private initialized = false;

  constructor(options: WorkspaceStoreOptions) {
    this.paths = new WorkspacePaths(options.root);
    this.now = options.now ?? (() => new Date().toISOString());
    this.logger = options.logger ?? NOOP_LOGGER;
    this.hooks = options.hooks;
  }

  /** 串行化工作区写操作（不可重入）。 */
  runExclusive<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.queue.then(operation, operation);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async callHook(step: string): Promise<void> {
    if (this.hooks?.onStep !== undefined) {
      await this.hooks.onStep(step);
    }
  }

  private async safeUnlink(filePath: string): Promise<void> {
    try {
      await fs.promises.unlink(filePath);
    } catch (error) {
      if (errorCodeOf(error) !== "ENOENT") {
        this.logger.warn("workspace.unlink.failed", { status: "warn" });
      }
    }
  }

  async init(): Promise<void> {
    if (this.initialized) {
      return;
    }
    await fs.promises.mkdir(this.paths.root, { recursive: true });
    await fs.promises.mkdir(this.paths.handoutsRoot(), { recursive: true });
    await fs.promises.mkdir(this.paths.stagingRoot(), { recursive: true });

    this.identity = await this.loadOrCreateIdentity();
    await this.cleanupStagingRoot();
    const metas = await this.reconcileVersions();
    await this.reconcileIndex(metas);
    this.initialized = true;
  }

  private async cleanupStagingRoot(): Promise<void> {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(this.paths.stagingRoot(), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!isSafeWorkspaceId(entry.name)) {
        continue;
      }
      try {
        await removeDirectoryRecursive(path.join(this.paths.stagingRoot(), entry.name));
      } catch {
        // 启动清理 best-effort：单个被占用候选目录不得阻断工作区初始化。
        this.logger.warn("workspace.staging_cleanup_failed", { status: "warn" });
      }
    }
  }

  private async loadOrCreateIdentity(): Promise<LocalIdentity> {
    const file = this.paths.identityFile();
    if (await pathExists(file)) {
      try {
        const parsed = localIdentitySchema.safeParse(
          JSON.parse(await fs.promises.readFile(file, "utf8")),
        );
        if (parsed.success) {
          return parsed.data;
        }
      } catch {
        // 损坏 / 缺失时重新生成（历史校正记录保留原 localUserId）。
      }
    }
    const identity = localIdentitySchema.parse({
      schemaVersion: SCHEMA_VERSION,
      localUserId: randomUUID(),
      createdAt: this.now(),
    });
    await writeJsonAtomic(file, identity);
    return identity;
  }

  async getIdentity(): Promise<LocalIdentity> {
    if (this.identity === null) {
      this.identity = await this.loadOrCreateIdentity();
    }
    return this.identity;
  }

  // -------------------------------------------------------------------------
  // 元数据读写
  // -------------------------------------------------------------------------

  async readMeta(handoutVersionId: string): Promise<ParseMetadata> {
    const file = this.paths.metaFile(handoutVersionId);
    let text: string;
    try {
      text = await fs.promises.readFile(file, "utf8");
    } catch (error) {
      const code = errorCodeOf(error);
      if (code === "ENOENT") {
        raiseAppError({ code: "HANDOUT_VERSION_NOT_FOUND", guidance: "请确认讲义版本是否存在" });
      }
      raiseAppError({
        code: "WORKSPACE_ACCESS_DENIED",
        message: "无法读取工作区元数据",
        guidance: "请检查本地工作区权限",
      });
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      raiseAppError({ code: "INTERNAL_ERROR", message: "工作区元数据损坏" });
    }
    const parsed = parseMetadataSchema.safeParse(raw);
    if (!parsed.success) {
      raiseAppError({ code: "INTERNAL_ERROR", message: "工作区元数据损坏" });
    }
    return parsed.data;
  }

  async writeMeta(meta: ParseMetadata): Promise<void> {
    const validated = parseMetadataSchema.safeParse(meta);
    if (!validated.success) {
      raiseAppError({ code: "INTERNAL_ERROR", message: "工作区元数据校验失败" });
    }
    await writeJsonAtomic(this.paths.metaFile(meta.handoutVersionId), validated.data);
  }

  async listVersionSummaries(filter?: {
    courseId?: string;
    handoutId?: string;
  }): Promise<HandoutVersionSummary[]> {
    const summaries: HandoutVersionSummary[] = [];
    for (const meta of await this.readAllMetas()) {
      if (filter?.courseId !== undefined && meta.courseId !== filter.courseId) {
        continue;
      }
      if (filter?.handoutId !== undefined && meta.handoutId !== filter.handoutId) {
        continue;
      }
      const sourceAvailable = await pathExists(
        this.paths.sourceFile(meta.handoutVersionId, meta.format),
      );
      const parsed = handoutVersionSummarySchema.safeParse({
        schemaVersion: SCHEMA_VERSION,
        handoutVersionId: meta.handoutVersionId,
        courseId: meta.courseId,
        handoutId: meta.handoutId,
        title: meta.title,
        format: meta.format,
        versionStatus: meta.versionStatus,
        structureVersion: meta.structureVersion,
        totalPages: meta.totalPages,
        pageIndexKind: meta.pageIndexKind,
        localSourceAvailable: sourceAvailable,
        createdAt: meta.createdAt,
        updatedAt: meta.updatedAt,
      });
      if (parsed.success) {
        summaries.push(parsed.data);
      }
    }
    return summaries.toSorted((left, right) => {
      const byCreated = left.createdAt.localeCompare(right.createdAt);
      return byCreated !== 0
        ? byCreated
        : left.handoutVersionId.localeCompare(right.handoutVersionId);
    });
  }

  async findVersionIdsBySha256(sha256: string): Promise<string[]> {
    const metas = await this.readAllMetas();
    return metas
      .filter((meta) => meta.sourceSha256 === sha256)
      .toSorted((left, right) => {
        const byCreated = left.createdAt.localeCompare(right.createdAt);
        return byCreated !== 0
          ? byCreated
          : left.handoutVersionId.localeCompare(right.handoutVersionId);
      })
      .map((meta) => meta.handoutVersionId);
  }

  private async readAllMetas(): Promise<ParseMetadata[]> {
    const handoutsRoot = this.paths.handoutsRoot();
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(handoutsRoot, { withFileTypes: true });
    } catch {
      return [];
    }
    const metas: ParseMetadata[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !isSafeWorkspaceId(entry.name)) {
        continue;
      }
      try {
        metas.push(await this.readMeta(entry.name));
      } catch {
        // 损坏 / 缺失 meta 的目录不进入列表。
      }
    }
    return metas;
  }

  // -------------------------------------------------------------------------
  // 登记索引
  // -------------------------------------------------------------------------

  private async readRegistration(handoutVersionId: string): Promise<WorkspaceRegistration | null> {
    const file = this.paths.registrationFile(handoutVersionId);
    if (!(await pathExists(file))) {
      return null;
    }
    try {
      const raw: unknown = JSON.parse(await fs.promises.readFile(file, "utf8"));
      if (typeof raw !== "object" || raw === null) {
        return null;
      }
      const record = raw as { courseTitle?: unknown; handoutTitle?: unknown };
      if (
        typeof record.courseTitle !== "string" ||
        record.courseTitle.length === 0 ||
        typeof record.handoutTitle !== "string" ||
        record.handoutTitle.length === 0
      ) {
        return null;
      }
      return { courseTitle: record.courseTitle, handoutTitle: record.handoutTitle };
    } catch {
      return null;
    }
  }

  private async readRegistrations(
    metas: readonly ParseMetadata[],
  ): Promise<Map<string, WorkspaceRegistration>> {
    const registrations = new Map<string, WorkspaceRegistration>();
    for (const meta of metas) {
      const registration = await this.readRegistration(meta.handoutVersionId);
      if (registration !== null) {
        registrations.set(meta.handoutVersionId, registration);
      }
    }
    return registrations;
  }

  async writeRegistration(
    handoutVersionId: string,
    registration: WorkspaceRegistration,
  ): Promise<void> {
    if (
      registration.courseTitle.length === 0 ||
      registration.handoutTitle.length === 0 ||
      handoutVersionId.length === 0
    ) {
      raiseAppError({ code: "INTERNAL_ERROR", message: "工作区登记信息校验失败" });
    }
    await writeJsonAtomic(this.paths.registrationFile(handoutVersionId), {
      schemaVersion: SCHEMA_VERSION,
      courseTitle: registration.courseTitle,
      handoutTitle: registration.handoutTitle,
    });
  }

  private buildIndexFromMetas(
    base: WorkspaceIndex | null,
    metas: readonly ParseMetadata[],
    registrations: ReadonlyMap<string, WorkspaceRegistration> = new Map(),
  ): WorkspaceIndex {
    const courses = new Map<string, WorkspaceIndex["courses"][number]>();
    const handouts = new Map<string, WorkspaceIndex["handouts"][number]>();
    if (base !== null) {
      for (const course of base.courses) {
        courses.set(course.courseId, course);
      }
      for (const handout of base.handouts) {
        handouts.set(handout.handoutId, handout);
      }
    }
    const orderedMetas = [...metas].toSorted((left, right) => {
      const byCreated = left.createdAt.localeCompare(right.createdAt);
      return byCreated !== 0
        ? byCreated
        : left.handoutVersionId.localeCompare(right.handoutVersionId);
    });
    for (const meta of orderedMetas) {
      const registration = registrations.get(meta.handoutVersionId);
      if (!courses.has(meta.courseId)) {
        courses.set(meta.courseId, {
          courseId: meta.courseId,
          title: registration?.courseTitle ?? meta.title,
          createdAt: meta.createdAt,
        });
      }
      const existing = handouts.get(meta.handoutId);
      if (existing === undefined || existing.courseId !== meta.courseId) {
        handouts.set(meta.handoutId, {
          handoutId: meta.handoutId,
          courseId: meta.courseId,
          title: existing?.title ?? registration?.handoutTitle ?? meta.title,
          createdAt: existing?.createdAt ?? meta.createdAt,
        });
      }
    }
    return workspaceIndexSchema.parse({
      schemaVersion: SCHEMA_VERSION,
      courses: [...courses.values()],
      handouts: [...handouts.values()],
    });
  }

  private async readIndexFile(): Promise<WorkspaceIndex | null> {
    const file = this.paths.indexFile();
    if (!(await pathExists(file))) {
      return null;
    }
    try {
      const parsed = workspaceIndexSchema.safeParse(
        JSON.parse(await fs.promises.readFile(file, "utf8")),
      );
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  async loadIndex(): Promise<WorkspaceIndex> {
    const existing = await this.readIndexFile();
    if (existing !== null) {
      return existing;
    }
    const metas = await this.readAllMetas();
    return this.buildIndexFromMetas(null, metas, await this.readRegistrations(metas));
  }

  async saveIndex(index: WorkspaceIndex): Promise<WorkspaceIndex> {
    const validated = workspaceIndexSchema.safeParse(index);
    if (!validated.success) {
      raiseAppError({ code: "INTERNAL_ERROR", message: "工作区索引校验失败" });
    }
    await writeJsonAtomic(this.paths.indexFile(), validated.data);
    return validated.data;
  }

  private async reconcileIndex(metas: readonly ParseMetadata[]): Promise<void> {
    const existing = await this.readIndexFile();
    const rebuilt = this.buildIndexFromMetas(existing, metas, await this.readRegistrations(metas));
    if (existing === null || JSON.stringify(existing) !== JSON.stringify(rebuilt)) {
      await writeJsonAtomic(this.paths.indexFile(), rebuilt);
    }
  }

  // -------------------------------------------------------------------------
  // 启动对账与恢复
  // -------------------------------------------------------------------------

  private async reconcileVersions(): Promise<ParseMetadata[]> {
    const handoutsRoot = this.paths.handoutsRoot();
    const entries = await fs.promises.readdir(handoutsRoot, { withFileTypes: true });
    const metas: ParseMetadata[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || !isSafeWorkspaceId(entry.name)) {
        continue;
      }
      const versionId = entry.name;
      try {
        const metaFile = this.paths.metaFile(versionId);
        if (!(await pathExists(metaFile))) {
          try {
            await removeDirectoryRecursive(path.join(handoutsRoot, versionId));
            this.logger.warn("workspace.version_orphan_removed", { handoutVersionId: versionId });
          } catch {
            this.logger.warn("workspace.version_orphan_cleanup_failed", {
              handoutVersionId: versionId,
            });
          }
          continue;
        }
        let meta: ParseMetadata;
        try {
          meta = await this.readMeta(versionId);
        } catch {
          this.logger.warn("workspace.meta_invalid", { handoutVersionId: versionId });
          continue;
        }
        const reconciled = await this.reconcileVersion(meta);
        metas.push(reconciled);
      } catch {
        // 单个版本对账失败不得阻断整个工作区启动。
        this.logger.warn("workspace.version_reconcile_failed", { handoutVersionId: versionId });
      }
    }
    return metas;
  }

  private async cleanupStructureArtifacts(
    handoutVersionId: string,
    options: { removeErrorJson: boolean },
  ): Promise<void> {
    await this.safeUnlink(this.paths.treeFile(handoutVersionId));
    await this.safeUnlink(this.paths.paragraphsFile(handoutVersionId));
    if (options.removeErrorJson) {
      await this.safeUnlink(this.paths.errorFile(handoutVersionId));
    }
    await this.safeUnlink(this.paths.correctionsNdjsonFile(handoutVersionId));
    await this.safeUnlink(this.paths.structureChangeFile(handoutVersionId));
    await this.safeUnlink(this.paths.structureChangesNdjsonFile(handoutVersionId));
    await removeDirectoryRecursive(this.paths.snapshotsDir(handoutVersionId));
    await removeDirectoryRecursive(this.paths.correctionsDir(handoutVersionId));
    await emptyDirectory(this.paths.tmpDir(handoutVersionId));
  }

  private async recoverInterruptedParse(meta: ParseMetadata): Promise<ParseMetadata> {
    const error = createAppError({
      code: "PARSE_FAILED",
      message: "解析进程意外中断",
      guidance: "请重新解析",
      retryable: true,
      detail: { errorType: "PARSE_INTERNAL_ERROR" },
    });
    const startedAt = meta.lastParseAttempt?.startedAt ?? meta.createdAt;
    const parseJobId = meta.lastParseAttempt?.parseJobId ?? `pj-recovered-${meta.handoutVersionId}`;
    const failedMeta = parseMetadataSchema.parse({
      ...meta,
      versionStatus: "failed",
      totalPages: null,
      pageIndexKind: null,
      parserName: null,
      parserVersion: null,
      structureVersion: null,
      contentHash: null,
      updatedAt: this.now(),
      lastParseAttempt: {
        parseJobId,
        startedAt,
        durationMs: null,
        status: "failed",
        error,
        partial: null,
      },
    });
    await this.cleanupStructureArtifacts(meta.handoutVersionId, { removeErrorJson: true });
    await writeJsonAtomic(this.paths.errorFile(meta.handoutVersionId), error);
    await this.writeMeta(failedMeta);
    this.logger.warn("workspace.parse_recovered_interrupted", {
      handoutVersionId: meta.handoutVersionId,
      parseJobId,
      errorCode: "PARSE_FAILED",
    });
    return failedMeta;
  }

  private async reconcileVersion(meta: ParseMetadata): Promise<ParseMetadata> {
    const versionId = meta.handoutVersionId;
    await emptyDirectory(this.paths.tmpDir(versionId));
    if (meta.versionStatus === "parsing" || meta.lastParseAttempt?.status === "running") {
      return this.recoverInterruptedParse(meta);
    }
    if (meta.versionStatus !== "succeeded") {
      await this.cleanupStructureArtifacts(versionId, {
        removeErrorJson: meta.versionStatus !== "failed",
      });
      if (meta.versionStatus === "failed" && meta.lastParseAttempt?.error !== null) {
        await writeJsonAtomic(this.paths.errorFile(versionId), meta.lastParseAttempt?.error);
      }
      return meta;
    }
    await this.reconcileSucceeded(meta);
    return meta;
  }

  private async tryReadSnapshot(
    handoutVersionId: string,
    version: number,
  ): Promise<StructureSnapshot | null> {
    const file = this.paths.snapshotFile(handoutVersionId, version);
    if (!(await pathExists(file))) {
      return null;
    }
    try {
      return parseStructureSnapshot(JSON.parse(await fs.promises.readFile(file, "utf8")));
    } catch {
      return null;
    }
  }

  async readSnapshot(handoutVersionId: string, version: number): Promise<StructureSnapshot> {
    const snapshot = await this.tryReadSnapshot(handoutVersionId, version);
    if (snapshot === null) {
      raiseAppError({ code: "INTERNAL_ERROR", message: "工作区结构快照缺失或损坏" });
    }
    return snapshot;
  }

  private async readCorrectionRecord(
    handoutVersionId: string,
    version: number,
  ): Promise<CorrectionRecord | null> {
    const file = this.paths.correctionFile(handoutVersionId, version);
    if (!(await pathExists(file))) {
      return null;
    }
    try {
      const parsed = correctionRecordSchema.safeParse(
        JSON.parse(await fs.promises.readFile(file, "utf8")),
      );
      return parsed.success && parsed.data.afterStructureVersion === version ? parsed.data : null;
    } catch {
      return null;
    }
  }

  private async reconcileSucceeded(meta: ParseMetadata): Promise<void> {
    const versionId = meta.handoutVersionId;
    const current = meta.structureVersion;
    if (current === null) {
      return;
    }
    // 1) 清理未提交尾（版本号 > meta.structureVersion 的快照 / 校正记录）
    for (const [directory, pattern] of [
      [this.paths.snapshotsDir(versionId), /^v(\d+)\.json$/],
      [this.paths.correctionsDir(versionId), /^v(\d+)\.json$/],
    ] as const) {
      let names: string[] = [];
      try {
        names = await fs.promises.readdir(directory);
      } catch {
        names = [];
      }
      for (const name of names) {
        const match = pattern.exec(name);
        const fileVersion = match?.[1] === undefined ? Number.NaN : Number(match[1]);
        if (Number.isInteger(fileVersion) && fileVersion > current) {
          await this.safeUnlink(path.join(directory, name));
        }
      }
    }
    await this.safeUnlink(this.paths.errorFile(versionId));

    // 2) 校验当前树 / 段落序列；缺失或损坏时从当前快照恢复
    let treeValid = false;
    let sequenceValid = false;
    try {
      const treeFile = this.paths.treeFile(versionId);
      if (await pathExists(treeFile)) {
        const parsed = structureTreeSchema.safeParse(
          JSON.parse(await fs.promises.readFile(treeFile, "utf8")),
        );
        treeValid = parsed.success && parsed.data.structureVersion === current;
      }
    } catch {
      treeValid = false;
    }
    try {
      const sequenceFile = this.paths.paragraphsFile(versionId);
      if (await pathExists(sequenceFile)) {
        const parsed = normalizedParagraphSequenceSchema.safeParse(
          JSON.parse(await fs.promises.readFile(sequenceFile, "utf8")),
        );
        sequenceValid = parsed.success && parsed.data.structureVersion === current;
      }
    } catch {
      sequenceValid = false;
    }
    if (!treeValid || !sequenceValid) {
      const snapshot = await this.tryReadSnapshot(versionId, current);
      try {
        if (snapshot === null) {
          throw new Error("snapshot missing");
        }
        const restored = restoreStructureFromSnapshot(snapshot, { structureVersion: current });
        await writeJsonAtomic(this.paths.treeFile(versionId), restored.tree);
        await writeJsonAtomic(this.paths.paragraphsFile(versionId), restored.sequence);
      } catch {
        this.logger.warn("workspace.payload_unrecoverable", { handoutVersionId: versionId });
      }
    }

    // 3) 重建 corrections.ndjson（权威来源 corrections/v<k>.json）
    const corrections: CorrectionRecord[] = [];
    for (let version = 2; version <= current; version += 1) {
      const record = await this.readCorrectionRecord(versionId, version);
      if (record !== null) {
        corrections.push(record);
      }
    }
    await this.rebuildProjection(
      this.paths.correctionsNdjsonFile(versionId),
      corrections.map((record) => JSON.stringify(record)),
    );

    // 4) 重建 structure-changes.ndjson / structure-change.json
    const events: StructureChangeEvent[] = [];
    const existingEvents = await this.readExistingChangeEvents(versionId);
    const existingByVersion = new Map(
      existingEvents.map((event) => [event.structureVersion, event]),
    );

    const initialExisting = existingByVersion.get(1);
    if (initialExisting !== undefined) {
      events.push(initialExisting);
    } else {
      const snapshotV1 = await this.tryReadSnapshot(versionId, 1);
      if (snapshotV1 !== null) {
        try {
          const restored = restoreStructureFromSnapshot(snapshotV1, { structureVersion: 1 });
          const attempt = meta.lastParseAttempt;
          const occurredAtMs =
            attempt !== null && attempt.durationMs !== null
              ? Date.parse(attempt.startedAt) + attempt.durationMs
              : Number.NaN;
          events.push(
            structureChangeEventSchema.parse({
              schemaVersion: SCHEMA_VERSION,
              handoutVersionId: versionId,
              reason: "parse",
              structureVersion: 1,
              previousStructureVersion: 0,
              contentHash: computeContentHash(restored.tree, restored.sequence),
              occurredAt: Number.isFinite(occurredAtMs)
                ? new Date(occurredAtMs).toISOString()
                : meta.createdAt,
            }),
          );
        } catch {
          // 无法重建则跳过
        }
      }
    }
    const correctionByVersion = new Map(
      corrections.map((record) => [record.afterStructureVersion, record]),
    );
    for (let version = 2; version <= current; version += 1) {
      const existing = existingByVersion.get(version);
      if (existing !== undefined) {
        events.push(existing);
        continue;
      }
      const record = correctionByVersion.get(version);
      const snapshot = await this.tryReadSnapshot(versionId, version);
      if (record === undefined || snapshot === null) {
        continue;
      }
      try {
        const restored = restoreStructureFromSnapshot(snapshot, { structureVersion: version });
        const contentHash =
          version === current && meta.contentHash !== null
            ? meta.contentHash
            : computeContentHash(restored.tree, restored.sequence);
        events.push(
          structureChangeEventSchema.parse({
            schemaVersion: SCHEMA_VERSION,
            handoutVersionId: versionId,
            reason: record.correctionType === "revert_to_version" ? "revert" : "correction",
            structureVersion: version,
            previousStructureVersion: version - 1,
            contentHash,
            occurredAt: record.correctedAt,
          }),
        );
      } catch {
        // 跳过无法重建的事件
      }
    }
    events.sort((left, right) => left.structureVersion - right.structureVersion);
    await this.rebuildProjection(
      this.paths.structureChangesNdjsonFile(versionId),
      events.map((event) => JSON.stringify(event)),
    );
    const latest = events[events.length - 1];
    if (latest !== undefined) {
      const changeFile = this.paths.structureChangeFile(versionId);
      let same = false;
      if (await pathExists(changeFile)) {
        try {
          same =
            JSON.stringify(JSON.parse(await fs.promises.readFile(changeFile, "utf8"))) ===
            JSON.stringify(latest);
        } catch {
          same = false;
        }
      }
      if (!same) {
        await writeJsonAtomic(changeFile, latest);
      }
    }
  }

  private async readExistingChangeEvents(
    handoutVersionId: string,
  ): Promise<StructureChangeEvent[]> {
    const file = this.paths.structureChangesNdjsonFile(handoutVersionId);
    if (!(await pathExists(file))) {
      return [];
    }
    const events: StructureChangeEvent[] = [];
    try {
      const content = await fs.promises.readFile(file, "utf8");
      for (const line of content.split("\n")) {
        if (line.trim().length === 0) {
          continue;
        }
        try {
          const parsed = structureChangeEventSchema.safeParse(JSON.parse(line));
          if (parsed.success) {
            events.push(parsed.data);
          }
        } catch {
          // 跳过损坏行
        }
      }
    } catch {
      return [];
    }
    return events;
  }

  private async rebuildProjection(filePath: string, lines: readonly string[]): Promise<void> {
    const desired = lines.length === 0 ? "" : `${lines.join("\n")}\n`;
    let current = "";
    if (await pathExists(filePath)) {
      try {
        current = await fs.promises.readFile(filePath, "utf8");
      } catch {
        current = "";
      }
    }
    if (current === desired) {
      return;
    }
    if (desired.length === 0) {
      await this.safeUnlink(filePath);
      return;
    }
    await writeFileAtomic(filePath, desired);
  }

  async repairSucceededVersion(handoutVersionId: string): Promise<void> {
    const meta = await this.readMeta(handoutVersionId);
    if (meta.versionStatus === "succeeded") {
      await this.reconcileSucceeded(meta);
    }
  }

  // -------------------------------------------------------------------------
  // 导入 / 候选
  // -------------------------------------------------------------------------

  async removeStaging(candidateId: string): Promise<boolean> {
    const dir = this.paths.stagingDir(candidateId);
    const existed = await pathExists(dir);
    if (existed) {
      await removeDirectoryRecursive(dir);
    }
    return existed;
  }

  async moveFileIntoVersion(sourcePath: string, destinationPath: string): Promise<void> {
    await fs.promises.mkdir(path.dirname(destinationPath), { recursive: true });
    try {
      await renameWithRetry(sourcePath, destinationPath);
    } catch (error) {
      if (errorCodeOf(error) !== "EXDEV") {
        raiseAppError({
          code: "IMPORT_REJECTED",
          message: "无法将讲义保存到本地工作区",
          guidance: "请检查磁盘空间与文件占用后重试",
        });
      }
      await fs.promises.copyFile(sourcePath, destinationPath);
      await fs.promises.unlink(sourcePath);
    }
  }

  async removeVersionDir(handoutVersionId: string): Promise<void> {
    await removeDirectoryRecursive(this.paths.handoutDir(handoutVersionId));
  }

  // -------------------------------------------------------------------------
  // 解析产物提交 / 清理
  // -------------------------------------------------------------------------

  async prepareParseStart(handoutVersionId: string): Promise<void> {
    assertSafeWorkspaceId(handoutVersionId, "handoutVersionId");
    await this.cleanupStructureArtifacts(handoutVersionId, { removeErrorJson: true });
    await fs.promises.mkdir(this.paths.tmpDir(handoutVersionId), { recursive: true });
  }

  async cleanupFailedParse(handoutVersionId: string): Promise<void> {
    await this.cleanupStructureArtifacts(handoutVersionId, { removeErrorJson: true });
  }

  async writeErrorDiagnostic(handoutVersionId: string, error: AppError): Promise<void> {
    await writeJsonAtomic(this.paths.errorFile(handoutVersionId), error);
  }

  async commitInitialStructure(input: CommitInitialStructureInput): Promise<void> {
    const meta = parseMetadataSchema.parse(input.meta);
    const tree = structureTreeSchema.parse(input.tree);
    const sequence = normalizedParagraphSequenceSchema.parse(input.sequence);
    const changeEvent = structureChangeEventSchema.parse(input.changeEvent);
    const versionId = meta.handoutVersionId;
    const snapshot = parseStructureSnapshot(input.snapshot);

    await this.callHook("initial:beforeTree");
    await writeJsonAtomic(this.paths.treeFile(versionId), tree);
    await this.callHook("initial:beforeSequence");
    await writeJsonAtomic(this.paths.paragraphsFile(versionId), sequence);
    await this.callHook("initial:beforeSnapshot");
    await writeJsonAtomic(this.paths.snapshotFile(versionId, 1), snapshot);
    await this.callHook("initial:beforeMeta");
    await this.writeMeta(meta);
    await this.callHook("initial:afterMeta");
    await this.writeChangeEvent(versionId, changeEvent);
    await this.safeUnlink(this.paths.errorFile(versionId));
    await emptyDirectory(this.paths.tmpDir(versionId));
  }

  async writeChangeEvent(handoutVersionId: string, event: StructureChangeEvent): Promise<void> {
    const validated = structureChangeEventSchema.parse(event);
    await writeJsonAtomic(this.paths.structureChangeFile(handoutVersionId), validated);
    await appendNdjsonLine(this.paths.structureChangesNdjsonFile(handoutVersionId), validated);
  }

  async commitCorrection(input: CommitCorrectionInput): Promise<void> {
    const meta = parseMetadataSchema.parse(input.meta);
    const tree = structureTreeSchema.parse(input.tree);
    const sequence = normalizedParagraphSequenceSchema.parse(input.sequence);
    const correction = correctionRecordSchema.parse(input.correction);
    const changeEvent = structureChangeEventSchema.parse(input.changeEvent);
    const snapshot = parseStructureSnapshot(input.snapshot);
    const beforeSnapshot = parseStructureSnapshot(input.beforeSnapshot);
    const versionId = meta.handoutVersionId;
    const afterVersion = correction.afterStructureVersion;
    const beforeVersion = correction.beforeStructureVersion;

    try {
      await this.callHook("correction:beforeRecord");
      await writeJsonAtomic(this.paths.correctionFile(versionId, afterVersion), correction);
      await this.callHook("correction:beforeSnapshot");
      await writeJsonAtomic(this.paths.snapshotFile(versionId, afterVersion), snapshot);
      await this.callHook("correction:beforeTree");
      await writeJsonAtomic(this.paths.treeFile(versionId), tree);
      await this.callHook("correction:beforeSequence");
      await writeJsonAtomic(this.paths.paragraphsFile(versionId), sequence);
      await this.callHook("correction:beforeMeta");
      await this.writeMeta(meta);
    } catch (error) {
      // 提交点前失败：回滚到操作前原子状态。
      try {
        await this.safeUnlink(this.paths.correctionFile(versionId, afterVersion));
        await this.safeUnlink(this.paths.snapshotFile(versionId, afterVersion));
        const restored = restoreStructureFromSnapshot(beforeSnapshot, {
          structureVersion: beforeVersion,
        });
        await writeJsonAtomic(this.paths.treeFile(versionId), restored.tree);
        await writeJsonAtomic(this.paths.paragraphsFile(versionId), restored.sequence);
      } catch {
        this.logger.error("workspace.correction_rollback_failed", {
          handoutVersionId: versionId,
          errorCode: "INTERNAL_ERROR",
        });
      }
      throw error;
    }

    await this.callHook("correction:afterMeta");
    try {
      await appendNdjsonLine(this.paths.correctionsNdjsonFile(versionId), correction);
      await this.writeChangeEvent(versionId, changeEvent);
    } catch {
      // 提交点已写入 meta；投影追加失败由启动恢复重建，不回滚已提交操作。
      this.logger.error("workspace.correction_projection_failed", {
        handoutVersionId: versionId,
        errorCode: "WORKSPACE_ACCESS_DENIED",
      });
    }
  }

  // -------------------------------------------------------------------------
  // 只读产物
  // -------------------------------------------------------------------------

  private async readJsonArtifact(filePath: string, message: string): Promise<unknown> {
    let text: string;
    try {
      text = await fs.promises.readFile(filePath, "utf8");
    } catch {
      raiseAppError({ code: "INTERNAL_ERROR", message });
    }
    try {
      return JSON.parse(text);
    } catch {
      raiseAppError({ code: "INTERNAL_ERROR", message });
    }
  }

  async readTree(handoutVersionId: string): Promise<StructureTree> {
    const raw = await this.readJsonArtifact(
      this.paths.treeFile(handoutVersionId),
      "工作区结构树缺失或损坏",
    );
    const parsed = structureTreeSchema.safeParse(raw);
    if (!parsed.success) {
      raiseAppError({ code: "INTERNAL_ERROR", message: "工作区结构树缺失或损坏" });
    }
    return parsed.data;
  }

  async readSequence(handoutVersionId: string): Promise<NormalizedParagraphSequence> {
    const raw = await this.readJsonArtifact(
      this.paths.paragraphsFile(handoutVersionId),
      "工作区段落序列缺失或损坏",
    );
    const parsed = normalizedParagraphSequenceSchema.safeParse(raw);
    if (!parsed.success) {
      raiseAppError({ code: "INTERNAL_ERROR", message: "工作区段落序列缺失或损坏" });
    }
    return parsed.data;
  }

  async readCommittedCorrections(handoutVersionId: string): Promise<CorrectionRecord[]> {
    const meta = await this.readMeta(handoutVersionId);
    const current = meta.structureVersion;
    if (current === null || current < 2) {
      return [];
    }
    const records: CorrectionRecord[] = [];
    for (let version = 2; version <= current; version += 1) {
      const record = await this.readCorrectionRecord(handoutVersionId, version);
      if (record !== null) {
        records.push(record);
      }
    }
    return records.toSorted(
      (left, right) => left.afterStructureVersion - right.afterStructureVersion,
    );
  }
}
