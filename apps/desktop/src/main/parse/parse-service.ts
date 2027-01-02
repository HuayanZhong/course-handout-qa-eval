import { randomUUID } from "node:crypto";

import {
  SCHEMA_VERSION,
  extractedDocumentSchema,
  parseMetadataSchema,
  structureChangeEventSchema,
} from "@handout/contracts";
import type { AppError, ParseErrorType, ParseMetadata } from "@handout/contracts";
import type {
  ParseCancelResult,
  ParseProgressEvent,
  ParseStartResult,
} from "@handout/contracts/ipc";
import { parseProgressEventSchema } from "@handout/contracts/ipc";
import { buildStructureTree } from "@handout/deterministic";

import type { DesktopConfig } from "../config.ts";
import { AppErrorException, createAppError, raiseAppError } from "../errors.ts";
import { NOOP_LOGGER } from "../observability/structured-logger.ts";
import type { StructuredLogger } from "../observability/structured-logger.ts";
import type { WorkspaceStore } from "../workspace/workspace-store.ts";
import type { ParseExecutionOutcome, ParseExecutor } from "./worker-host.ts";

export type ParseProgressEmitter = (event: ParseProgressEvent) => void;

export interface ParseServiceOptions {
  store: WorkspaceStore;
  config: DesktopConfig;
  executor: ParseExecutor;
  logger?: StructuredLogger;
  now?: () => string;
  emitProgress?: ParseProgressEmitter;
}

interface ActiveJob {
  handoutVersionId: string;
  parseJobId: string;
  startedAt: string;
  startedAtMs: number;
  baseMeta: ParseMetadata;
  controller: AbortController;
  cancelled: boolean;
  progressClosed: boolean;
  outcome: "succeeded" | "failed" | "cancelled" | null;
  lastProgress: { processed: number; total: number };
  lastEmitMs: number;
  done: Promise<void>;
}

function guidanceFor(errorType: ParseErrorType): string {
  switch (errorType) {
    case "ENCRYPTED_FILE":
      return "请移除文件密码保护后重新导入";
    case "SCANNED_PDF_NO_TEXT":
      return "扫描版 PDF 暂不支持 OCR，请导入可复制文本的 PDF";
    case "CORRUPTED_FILE":
      return "文件可能已损坏或格式异常，请检查后重新导入";
    case "NO_EXTRACTABLE_TEXT":
      return "未从讲义中提取到可识别的正文文本";
    case "PARSE_TIMEOUT":
      return "解析超时，可重试解析";
    case "PARSE_INTERNAL_ERROR":
      return "解析过程异常，可重试解析";
    default:
      return "请检查讲义文件后重试";
  }
}

function normalizeProgress(progress: { processed: number; total: number }): {
  processed: number;
  total: number;
} {
  const total = Number.isFinite(progress.total) ? Math.max(0, Math.floor(progress.total)) : 0;
  const rawProcessed = Number.isFinite(progress.processed)
    ? Math.max(0, Math.floor(progress.processed))
    : 0;
  return { processed: Math.min(rawProcessed, total), total };
}

export class ParseService {
  private readonly store: WorkspaceStore;
  private readonly config: DesktopConfig;
  private readonly executor: ParseExecutor;
  private readonly logger: StructuredLogger;
  private readonly now: () => string;
  private emitProgress: ParseProgressEmitter;
  private readonly activeJobs = new Map<string, ActiveJob>();

  constructor(options: ParseServiceOptions) {
    this.store = options.store;
    this.config = options.config;
    this.executor = options.executor;
    this.logger = options.logger ?? NOOP_LOGGER;
    this.now = options.now ?? (() => new Date().toISOString());
    this.emitProgress = options.emitProgress ?? (() => undefined);
  }

  setProgressEmitter(emitter: ParseProgressEmitter): void {
    this.emitProgress = emitter;
  }

  private emit(event: ParseProgressEvent): void {
    try {
      this.emitProgress(event);
    } catch {
      // 进度订阅方异常不得影响解析。
    }
  }

  private buildEvent(input: {
    handoutVersionId: string;
    parseJobId: string;
    stage: ParseProgressEvent["stage"];
    processed: number;
    total: number;
    status: ParseProgressEvent["status"];
    error: AppError | null;
  }): ParseProgressEvent {
    const { processed, total } = normalizeProgress(input);
    return parseProgressEventSchema.parse({
      schemaVersion: SCHEMA_VERSION,
      handoutVersionId: input.handoutVersionId,
      parseJobId: input.parseJobId,
      stage: input.stage,
      processed,
      total,
      percent: total === 0 ? null : Math.round((processed / total) * 1000) / 10,
      status: input.status,
      error: input.error,
    });
  }

  async startParse(input: { handoutVersionId: string }): Promise<ParseStartResult> {
    const handoutVersionId = input.handoutVersionId;
    const activeJob = await this.store.runExclusive(async () => {
      const meta = await this.store.readMeta(handoutVersionId);
      if (meta.versionStatus === "succeeded") {
        raiseAppError({
          code: "VERSION_ALREADY_PARSED",
          guidance: "请新建讲义版本后重新解析",
        });
      }
      if (meta.versionStatus === "parsing" || this.activeJobs.has(handoutVersionId)) {
        raiseAppError({ code: "PARSE_IN_PROGRESS", guidance: "请等待当前解析完成或取消后再试" });
      }
      const parseJobId = `pj-${randomUUID()}`;
      const startedAt = this.now();
      const startedAtMs = Date.now();
      const parsingMeta = parseMetadataSchema.parse({
        ...meta,
        versionStatus: "parsing",
        totalPages: null,
        pageIndexKind: null,
        parserName: null,
        parserVersion: null,
        structureVersion: null,
        contentHash: null,
        updatedAt: startedAt,
        lastParseAttempt: {
          parseJobId,
          startedAt,
          durationMs: null,
          status: "running",
          error: null,
          partial: null,
        },
      });
      await this.store.prepareParseStart(handoutVersionId);
      await this.store.writeMeta(parsingMeta);
      const job: ActiveJob = {
        handoutVersionId,
        parseJobId,
        startedAt,
        startedAtMs,
        baseMeta: meta,
        controller: new AbortController(),
        cancelled: false,
        progressClosed: false,
        outcome: null,
        lastProgress: { processed: 0, total: 0 },
        lastEmitMs: 0,
        done: Promise.resolve(),
      };
      this.activeJobs.set(handoutVersionId, job);
      return job;
    });

    this.emit(
      this.buildEvent({
        handoutVersionId,
        parseJobId: activeJob.parseJobId,
        stage: "queued",
        processed: 0,
        total: 0,
        status: "running",
        error: null,
      }),
    );
    this.logger.info("parse.started", {
      handoutVersionId,
      parseJobId: activeJob.parseJobId,
      status: "running",
    });

    activeJob.done = this.executeJob(activeJob).finally(() => {
      if (this.activeJobs.get(handoutVersionId) === activeJob) {
        this.activeJobs.delete(handoutVersionId);
      }
    });

    return {
      schemaVersion: SCHEMA_VERSION,
      handoutVersionId,
      parseJobId: activeJob.parseJobId,
      status: "running",
    };
  }

  async cancelParse(input: { handoutVersionId: string }): Promise<ParseCancelResult> {
    const job = this.activeJobs.get(input.handoutVersionId);
    if (job === undefined) {
      return { status: "not_running" };
    }
    job.cancelled = true;
    job.controller.abort();
    await job.done;
    return { status: job.outcome === "cancelled" ? "cancelled" : "not_running" };
  }

  /** 等待指定版本当前解析任务结束（测试 / 生命周期收尾用）。 */
  async waitForParseCompletion(handoutVersionId: string): Promise<void> {
    const job = this.activeJobs.get(handoutVersionId);
    if (job !== undefined) {
      await job.done;
    }
  }

  private handleWorkerProgress(
    job: ActiveJob,
    progress: { processed: number; total: number },
  ): void {
    if (job.cancelled || job.progressClosed || this.activeJobs.get(job.handoutVersionId) !== job) {
      return;
    }
    const normalized = normalizeProgress(progress);
    job.lastProgress = normalized;
    const nowMs = Date.now();
    const due =
      job.lastEmitMs === 0 ||
      nowMs - job.lastEmitMs >= this.config.progressThrottleMs ||
      normalized.processed >= normalized.total;
    if (!due) {
      return;
    }
    job.lastEmitMs = nowMs;
    this.emit(
      this.buildEvent({
        handoutVersionId: job.handoutVersionId,
        parseJobId: job.parseJobId,
        stage: "extracting",
        processed: normalized.processed,
        total: normalized.total,
        status: "running",
        error: null,
      }),
    );
  }

  private async executeJob(job: ActiveJob): Promise<void> {
    const { handoutVersionId } = job;
    try {
      const request = {
        handoutVersionId,
        parseJobId: job.parseJobId,
        filePath: this.store.paths.sourceFile(handoutVersionId, job.baseMeta.format),
        format: job.baseMeta.format,
        tmpDir: this.store.paths.tmpDir(handoutVersionId),
      };

      const timeoutMs = this.config.parseTimeoutMs;
      let timedOut = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          job.controller.abort();
          resolve("timeout");
        }, timeoutMs);
      });

      const executionPromise: Promise<ParseExecutionOutcome> = this.executor
        .run(request, {
          signal: job.controller.signal,
          onProgress: (progress) => this.handleWorkerProgress(job, progress),
        })
        .catch((): ParseExecutionOutcome => ({ ok: false, kind: "crash" }));

      const raced = await Promise.race([executionPromise, timeoutPromise]);
      if (timer !== undefined) {
        clearTimeout(timer);
      }

      if (job.cancelled) {
        await this.finalizeCancelled(job);
        return;
      }
      // 超时也通过 abort 终止 worker；executor 可能同步返回 cancelled，必须先于 cancelled 分支判定。
      if (timedOut || raced === "timeout") {
        await this.finalizeFailed(job, "PARSE_TIMEOUT", true);
        return;
      }
      if (!raced.ok) {
        if (raced.kind === "cancelled") {
          await this.finalizeCancelled(job);
          return;
        }
        if (raced.kind === "error") {
          await this.finalizeFailed(job, raced.errorType, raced.errorType === "PARSE_TIMEOUT");
          return;
        }
        await this.finalizeFailed(job, "PARSE_INTERNAL_ERROR", true);
        return;
      }

      await this.finalizeSuccess(job, raced.output);
    } catch (error) {
      if (job.cancelled) {
        await this.finalizeCancelled(job);
        return;
      }
      if (error instanceof AppErrorException) {
        await this.finalizeFailed(job, "PARSE_INTERNAL_ERROR", false);
        return;
      }
      this.logger.error("parse.job_failed", {
        handoutVersionId: job.handoutVersionId,
        parseJobId: job.parseJobId,
        errorCode: "PARSE_FAILED",
      });
      await this.finalizeFailed(job, "PARSE_INTERNAL_ERROR", false);
    }
  }

  private async finalizeSuccess(
    job: ActiveJob,
    output: Extract<ParseExecutionOutcome, { ok: true }>["output"],
  ): Promise<void> {
    if (job.outcome !== null) {
      return;
    }
    const documentParsed = extractedDocumentSchema.safeParse(output.document);
    if (!documentParsed.success) {
      await this.finalizeFailed(job, "PARSE_INTERNAL_ERROR", false);
      return;
    }
    if (job.cancelled) {
      await this.finalizeCancelled(job);
      return;
    }
    job.progressClosed = true;
    const document = documentParsed.data;
    this.emit(
      this.buildEvent({
        handoutVersionId: job.handoutVersionId,
        parseJobId: job.parseJobId,
        stage: "structuring",
        processed: document.totalPages,
        total: document.totalPages,
        status: "running",
        error: null,
      }),
    );
    if (document.blocks.length === 0) {
      await this.finalizeFailed(job, "NO_EXTRACTABLE_TEXT", false);
      return;
    }

    let built: ReturnType<typeof buildStructureTree>;
    try {
      built = buildStructureTree({
        handoutVersionId: job.handoutVersionId,
        totalPages: document.totalPages,
        pageIndexKind: document.pageIndexKind,
        blocks: document.blocks,
        structureVersion: 1,
      });
    } catch {
      await this.finalizeFailed(job, "PARSE_INTERNAL_ERROR", false);
      return;
    }
    if (built.tree.nodes.length === 0) {
      await this.finalizeFailed(job, "NO_EXTRACTABLE_TEXT", false);
      return;
    }

    const pagesWithoutText = [...new Set(output.pagesWithoutText)]
      .filter((page) => Number.isInteger(page) && page >= 1 && page <= document.totalPages)
      .toSorted((left, right) => left - right);
    const partial = pagesWithoutText.length > 0 ? { pagesWithoutText } : null;
    const completedAt = this.now();
    const durationMs = Math.max(0, Date.now() - job.startedAtMs);
    let succeededMeta: ParseMetadata;
    try {
      succeededMeta = parseMetadataSchema.parse({
        ...job.baseMeta,
        versionStatus: "succeeded",
        totalPages: document.totalPages,
        pageIndexKind: document.pageIndexKind,
        parserName: document.parserName,
        parserVersion: document.parserVersion,
        structureVersion: 1,
        contentHash: built.contentHash,
        updatedAt: completedAt,
        lastParseAttempt: {
          parseJobId: job.parseJobId,
          startedAt: job.startedAt,
          durationMs,
          status: "succeeded",
          error: null,
          partial,
        },
      });
    } catch {
      await this.finalizeFailed(job, "PARSE_INTERNAL_ERROR", false);
      return;
    }
    const changeEvent = structureChangeEventSchema.parse({
      schemaVersion: SCHEMA_VERSION,
      handoutVersionId: job.handoutVersionId,
      reason: "parse",
      structureVersion: 1,
      previousStructureVersion: 0,
      contentHash: built.contentHash,
      occurredAt: completedAt,
    });

    this.emit(
      this.buildEvent({
        handoutVersionId: job.handoutVersionId,
        parseJobId: job.parseJobId,
        stage: "persisting",
        processed: document.totalPages,
        total: document.totalPages,
        status: "running",
        error: null,
      }),
    );

    try {
      await this.store.runExclusive(async () => {
        await this.store.commitInitialStructure({
          meta: succeededMeta,
          tree: built.tree,
          sequence: built.sequence,
          snapshot: built.snapshot,
          changeEvent,
        });
      });
    } catch {
      const current = await this.store.readMeta(job.handoutVersionId).catch(() => null);
      if (current === null || current.versionStatus !== "succeeded") {
        await this.finalizeFailed(job, "PARSE_INTERNAL_ERROR", false);
        return;
      }
      // 提交点（meta.json）已写入：修复事件投影后按成功处理。
      await this.store
        .runExclusive(() => this.store.repairSucceededVersion(job.handoutVersionId))
        .catch(() => undefined);
    }

    this.emit(
      this.buildEvent({
        handoutVersionId: job.handoutVersionId,
        parseJobId: job.parseJobId,
        stage: "done",
        processed: document.totalPages,
        total: document.totalPages,
        status: "succeeded",
        error: null,
      }),
    );
    job.outcome = "succeeded";
    this.logger.info("parse.succeeded", {
      handoutVersionId: job.handoutVersionId,
      parseJobId: job.parseJobId,
      stage: "done",
      status: "succeeded",
      durationMs,
    });
  }

  private buildTerminalMeta(
    job: ActiveJob,
    status: "failed" | "cancelled",
    durationMs: number,
    error: AppError | null,
  ): ParseMetadata {
    return parseMetadataSchema.parse({
      ...job.baseMeta,
      versionStatus: status,
      totalPages: null,
      pageIndexKind: null,
      parserName: null,
      parserVersion: null,
      structureVersion: null,
      contentHash: null,
      updatedAt: this.now(),
      lastParseAttempt: {
        parseJobId: job.parseJobId,
        startedAt: job.startedAt,
        durationMs,
        status,
        error,
        partial: null,
      },
    });
  }

  private async finalizeFailed(
    job: ActiveJob,
    errorType: ParseErrorType,
    retryable: boolean,
  ): Promise<void> {
    const durationMs = Math.max(0, Date.now() - job.startedAtMs);
    const error = createAppError({
      code: "PARSE_FAILED",
      message: errorType === "PARSE_TIMEOUT" ? "讲义解析超时" : "讲义解析失败",
      guidance: guidanceFor(errorType),
      retryable,
      detail: { errorType },
    });
    if (job.outcome !== null) {
      return;
    }
    job.progressClosed = true;
    job.outcome = "failed";
    const failedMeta = this.buildTerminalMeta(job, "failed", durationMs, error);
    try {
      await this.store.runExclusive(async () => {
        await this.store.cleanupFailedParse(job.handoutVersionId).catch(() => {
          this.logger.warn("parse.cleanup_failed", {
            handoutVersionId: job.handoutVersionId,
            parseJobId: job.parseJobId,
            errorCode: "PARSE_FAILED",
          });
        });
        await this.store.writeErrorDiagnostic(job.handoutVersionId, error).catch(() => undefined);
        await this.store.writeMeta(failedMeta);
      });
    } catch {
      this.logger.error("parse.finalize_failed", {
        handoutVersionId: job.handoutVersionId,
        parseJobId: job.parseJobId,
        errorCode: "PARSE_FAILED",
      });
    }
    this.emit(
      this.buildEvent({
        handoutVersionId: job.handoutVersionId,
        parseJobId: job.parseJobId,
        stage: "failed",
        processed: job.lastProgress.processed,
        total: job.lastProgress.total,
        status: "failed",
        error,
      }),
    );
    this.logger.error("parse.failed", {
      handoutVersionId: job.handoutVersionId,
      parseJobId: job.parseJobId,
      status: "failed",
      durationMs,
      errorCode: "PARSE_FAILED",
      errorType,
    });
  }

  private async finalizeCancelled(job: ActiveJob): Promise<void> {
    if (job.outcome !== null) {
      return;
    }
    job.progressClosed = true;
    job.outcome = "cancelled";
    const durationMs = Math.max(0, Date.now() - job.startedAtMs);
    const cancelledMeta = this.buildTerminalMeta(job, "cancelled", durationMs, null);
    try {
      await this.store.runExclusive(async () => {
        await this.store.cleanupFailedParse(job.handoutVersionId).catch(() => {
          this.logger.warn("parse.cleanup_failed", {
            handoutVersionId: job.handoutVersionId,
            parseJobId: job.parseJobId,
            errorCode: "PARSE_FAILED",
          });
        });
        await this.store.writeMeta(cancelledMeta);
      });
    } catch {
      this.logger.error("parse.finalize_cancelled_failed", {
        handoutVersionId: job.handoutVersionId,
        parseJobId: job.parseJobId,
        errorCode: "PARSE_FAILED",
      });
    }
    this.emit(
      this.buildEvent({
        handoutVersionId: job.handoutVersionId,
        parseJobId: job.parseJobId,
        stage: "cancelled",
        processed: job.lastProgress.processed,
        total: job.lastProgress.total,
        status: "cancelled",
        error: null,
      }),
    );
    this.logger.info("parse.cancelled", {
      handoutVersionId: job.handoutVersionId,
      parseJobId: job.parseJobId,
      status: "cancelled",
      durationMs,
    });
  }
}
