import { Inject, Injectable } from "@nestjs/common";

import {
  NOT_COVERED_MESSAGE,
  qaAskRequestSchema,
  qaAskResponseSchema,
  qaConfigSnapshotSchema,
  qaModelOutputSchema,
  type QaAskResponse,
  type QaCitation,
  type QaConfig,
  type RetrievalConfig,
  type ValidationCitationCheck,
  type ValidationSchemaCheck,
} from "@handout/contracts";
import {
  buildDefaultConfigSnapshot,
  compareIndexVersions,
  decideAfterValidation,
  mergeQaConfigDefaults,
  mergeRetrievalConfigDefaults,
  validateModelOutput,
  type ValidationResult,
} from "@handout/deterministic";

import { ApiError } from "../../access/api-error";
import type { RequestContext } from "../../access/request-context";
import type {
  QaOutcomeQaRecordInput,
  QaOutcomeTraceInput,
  QaOutcomeValidationInput,
} from "../../database/qa-persistence.service";
import { CHAT_PROVIDER } from "../../model/model.module";
import { ModelCallError } from "../../model/model-error";
import type { ChatProvider, ModelChatMessage } from "../../model/provider.types";
import {
  renderQaPrompt,
  renderRegenerateFeedbackMessage,
  resolvePromptBundle,
} from "../../model/prompts/registry";
import { executeModelCall, type ModelRetryPolicy } from "../../model/retry";
import {
  createModelAttemptCounters,
  totalModelAttempts,
  type ModelAttemptCounters,
} from "../model-attempts";
import { RetrievalService } from "../retrieval/retrieval.service";
import {
  CONFIG_SNAPSHOT_PORT,
  HANDOUT_STATUS_PORT,
  QA_PERSISTENCE,
  type ConfigSnapshotPort,
  type ConfigSnapshotRecord,
  type HandoutStatusPort,
  type QaPersistencePort,
} from "./qa.ports";

export const QA_TRACE_SCHEMA_VERSION = "add-rag-qa/1";

export interface RunQaInput {
  ctx: RequestContext;
  request: unknown;
  /** `mode` 仅内部服务参数，不出现在 HTTP 请求体（C1-4）；在线与评测回放共用同一编排。 */
  mode: "online" | "replay";
  /** 评测批次关联（预留模块 4；在线为 null）。 */
  batchId?: string | null;
}

interface EffectiveQaConfig {
  configSnapshotId: string;
  retrieval: RetrievalConfig;
  qa: QaConfig;
}

function elapsedMs(startedAt: number): number {
  return Math.max(0, Date.now() - startedAt);
}

function formatZodIssueDetails(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): string {
  return issues
    .slice(0, 5)
    .map((issue) => {
      const path = issue.path.map(String).join(".");
      return path.length > 0 ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
}

function parseAskRequest(rawRequest: unknown) {
  const parsed = qaAskRequestSchema.safeParse(rawRequest);
  if (!parsed.success) {
    const details = formatZodIssueDetails(parsed.error.issues);
    throw new ApiError(
      "VALIDATION_ERROR",
      details.length > 0 ? `请求参数不合法：${details}` : undefined,
    );
  }
  return parsed.data;
}

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (error instanceof ModelCallError) {
    return new ApiError(error.code);
  }
  return new ApiError("INTERNAL_ERROR");
}

function buildEffectiveConfigTrace(
  retrieval: RetrievalConfig,
  qa: QaConfig,
): { retrieval: Record<string, unknown>; qa: Record<string, unknown> } {
  return {
    retrieval: {
      topK: retrieval.topK,
      vectorCandidateLimit: retrieval.vectorCandidateLimit,
      ftsCandidateLimit: retrieval.ftsCandidateLimit,
      fusionTopN: retrieval.fusionTopN,
      rrfK: retrieval.rrfK,
      compositeAlpha: retrieval.compositeAlpha,
      compositeBeta: retrieval.compositeBeta,
      minVectorSimilarity: retrieval.minVectorSimilarity,
      rerankEnabled: retrieval.rerankEnabled,
      rerankTopN: retrieval.rerankTopN,
      rerankModelVersion: retrieval.rerankModelVersion ?? null,
      queryRewriteEnabled: retrieval.queryRewriteEnabled,
      embeddingModelVersion: retrieval.embeddingModelVersion,
      tokenizerVersion: retrieval.tokenizerVersion,
      embeddingTimeoutMs: retrieval.embeddingTimeoutMs,
      rerankTimeoutMs: retrieval.rerankTimeoutMs,
      queryRewriteTimeoutMs: retrieval.queryRewriteTimeoutMs,
    },
    qa: {
      promptVersion: qa.promptVersion,
      generationModelVersion: qa.generationModelVersion,
      generationTimeoutMs: qa.generationTimeoutMs,
      maxTransportRetries: qa.maxTransportRetries,
      transportRetryBackoffMs: qa.transportRetryBackoffMs,
      queryRewriteModelVersion: qa.queryRewriteModelVersion ?? null,
      queryRewritePromptVersion: qa.queryRewritePromptVersion ?? null,
    },
  };
}

function buildCitationChecks(
  attempt: 1 | 2,
  validation: ValidationResult,
  keptIndexes: ReadonlySet<number>,
): ValidationCitationCheck[] {
  if (!validation.schemaOk || validation.notCovered !== false) {
    return [];
  }
  return validation.items.map((item) => ({
    attempt,
    index: item.index,
    citationId: item.citationId,
    claimText: item.claimText,
    citationIdInRetrieval: item.checks.citationIdInRetrieval,
    quotedTextLocated: item.checks.quotedTextLocated,
    citedPage: item.citedPage,
    pageMatches: item.checks.pageMatches,
    failureReasons: item.failureReasonCodes,
    kept: keptIndexes.has(item.index),
  }));
}

function buildAttemptTrace(
  attempt: 1 | 2,
  stage: "generation" | "regenerate",
  validation: ValidationResult,
): Record<string, unknown> {
  return {
    attempt,
    stage,
    schemaOk: validation.schemaOk,
    notCovered: validation.notCovered,
    schemaIssues: validation.schemaIssues,
    failureReasons: validation.failureReasonCodes,
    citations: validation.items.map((item) => ({
      index: item.index,
      citationId: item.citationId,
      passed: item.passed,
      failureReasons: item.failureReasonCodes,
      expectedPage: item.expectedPage,
    })),
  };
}

/**
 * 问答编排（T7）：`runQa` 在线接口与评测回放共用。
 * 准入（请求 / 配置快照 / 同步与索引预检）→ 检索（T6）→ 生成 V1 → 确定性校验 →
 * 带反馈重生成一次 → 按 V2 删项 / 整答降级 → 同事务落库 → 响应。
 * 模型异常 / 预检失败：不写 qa_record / validation_record，仅另起短事务写脱敏失败 biz_trace。
 */
@Injectable()
export class QaService {
  constructor(
    private readonly retrievalService: RetrievalService,
    @Inject(CONFIG_SNAPSHOT_PORT) private readonly configSnapshots: ConfigSnapshotPort,
    @Inject(HANDOUT_STATUS_PORT) private readonly handoutStatus: HandoutStatusPort,
    @Inject(QA_PERSISTENCE) private readonly persistence: QaPersistencePort,
    @Inject(CHAT_PROVIDER) private readonly chatProvider: ChatProvider,
  ) {}

  async runQa(input: RunQaInput): Promise<QaAskResponse> {
    const { ctx, mode } = input;
    const startedAt = Date.now();
    const counters = createModelAttemptCounters();
    let stage = "validate_request";
    let configSnapshotId: string | null = null;
    let handoutVersionId: string | null = null;
    let promptVersionForTrace: string | null = null;

    try {
      const request = parseAskRequest(input.request);
      handoutVersionId = request.handoutVersionId;
      const targetHandoutVersionId = request.handoutVersionId;
      const question = request.question;

      stage = "config_snapshot";
      const effective = await this.loadEffectiveConfig(ctx, request.configSnapshotId);
      configSnapshotId = effective.configSnapshotId;
      const { retrieval, qa } = effective;
      promptVersionForTrace = qa.promptVersion;

      const promptBundle = resolvePromptBundle(qa.promptVersion);
      if (promptBundle === null) {
        throw new ApiError("VALIDATION_ERROR", "配置快照中的提示词版本未注册");
      }
      const policy: ModelRetryPolicy = {
        maxTransportRetries: qa.maxTransportRetries,
        transportRetryBackoffMs: qa.transportRetryBackoffMs,
      };
      const effectiveConfigTrace = buildEffectiveConfigTrace(retrieval, qa);
      const promptTrace = {
        qa: { version: promptBundle.qa.version, contentHash: promptBundle.qa.contentHash },
        regenerate: {
          version: promptBundle.regenerate.version,
          contentHash: promptBundle.regenerate.contentHash,
        },
      };
      const modelVersionsTrace = {
        generation: qa.generationModelVersion,
        embedding: retrieval.embeddingModelVersion,
        rerank: retrieval.rerankModelVersion ?? null,
        queryRewrite: qa.queryRewriteModelVersion ?? null,
      };

      // 前置状态校验（AC-04 / AC-05）：明确错误码，不静默跳过、不返回「讲义未覆盖」。
      stage = "handout_precheck";
      const status = await this.handoutStatus.getHandoutIndexStatus(ctx, handoutVersionId);
      if (status === null) {
        throw new ApiError("FORBIDDEN");
      }
      if (!status.synced) {
        throw new ApiError("HANDOUT_NOT_SYNCED");
      }
      stage = "index_precheck";
      if (status.pendingIndexCount > 0) {
        throw new ApiError("INDEX_NOT_READY");
      }
      const versionComparison = compareIndexVersions(
        {
          embeddingModelVersion: retrieval.embeddingModelVersion,
          tokenizerVersion: retrieval.tokenizerVersion,
        },
        {
          embeddingModelVersion: status.embeddingModelVersion,
          tokenizerVersion: status.tokenizerVersion,
        },
      );
      if (!versionComparison.ok) {
        throw new ApiError("INDEX_NOT_READY");
      }

      stage = "retrieval";
      const retrievalRun = await this.retrievalService.runRetrieval({
        ctx,
        handoutVersionId,
        question,
        retrieval,
        qa,
        counters,
      });

      // R1 无召回：不调用答案生成模型，仍写 qa_record + validation_record。
      if (!retrievalRun.found) {
        const response = qaAskResponseSchema.parse({
          requestId: ctx.requestId,
          outcome: "no_retrieval",
          configSnapshotId,
          answer: null,
          citations: [],
          regeneratedCount: 0,
          droppedSummary: { count: 0, items: [] },
          message: NOT_COVERED_MESSAGE,
        });
        const payload: Record<string, unknown> = {
          schemaVersion: QA_TRACE_SCHEMA_VERSION,
          mode,
          promptVersion: qa.promptVersion,
          prompt: promptTrace,
          modelVersions: modelVersionsTrace,
          tokenizerVersion: retrieval.tokenizerVersion,
          effectiveConfig: effectiveConfigTrace,
          scope: { handoutVersionId },
          retrieval: retrievalRun.trace,
          generation: {
            generationCallCount: 0,
            regeneratedCount: 0,
            modelAttemptCount: totalModelAttempts(counters),
            attempts: [],
          },
          outcome: "no_retrieval",
          droppedItems: [],
          errorCode: null,
        };
        await this.persistence.saveOutcome(ctx, {
          qaRecord: {
            handoutVersionId,
            configSnapshotId,
            question,
            source: mode,
            batchId: input.batchId ?? null,
            retrievalResult: retrievalRun.retrievalResult,
            outcome: "no_retrieval",
            answer: null,
            citations: [],
            regeneratedCount: 0,
            generationCallCount: 0,
          },
          validationRecord: {
            outcome: "no_retrieval",
            regeneratedCount: 0,
            generationCallCount: 0,
            schemaChecks: [],
            citationChecks: [],
            droppedItems: [],
          },
          trace: {
            handoutVersionId,
            configSnapshotId,
            errorCode: null,
            durationMs: elapsedMs(startedAt),
            payload,
          },
        });
        return response;
      }

      // 生成 V1
      stage = "generation";
      const topChunks = retrievalRun.topKChunks;
      const allowedChunkIds = topChunks.map((chunk) => chunk.chunkId);
      const validationChunks = topChunks.map((chunk) => ({
        chunkId: chunk.chunkId,
        text: chunk.text,
        pageSpans: chunk.pageSpans,
      }));
      const baseMessages = renderQaPrompt({
        question,
        chunks: topChunks.map((chunk) => ({
          chunkId: chunk.chunkId,
          text: chunk.text,
          headingPath: chunk.headingPath,
          pageStart: chunk.pageStart,
          pageEnd: chunk.pageEnd,
        })),
      });
      const v1Raw = await this.callChat({
        stage: "generation",
        messages: baseMessages,
        promptVersion: qa.promptVersion,
        modelVersion: qa.generationModelVersion,
        timeoutMs: qa.generationTimeoutMs,
        policy,
        counters,
      });
      const v1 = validateModelOutput({
        rawOutput: v1Raw,
        allowedChunkIds,
        chunks: validationChunks,
      });

      let decision = decideAfterValidation({ v1, v2: null, regenerated: false });
      let v2: ValidationResult | null = null;
      if (decision.needsRegeneration) {
        // 带失败反馈重生成一次（片段集合 / 提示约束 / 配置快照不变）。
        stage = "regenerate";
        const feedbackMessage = renderRegenerateFeedbackMessage(v1);
        const regenerateMessages: ModelChatMessage[] = [...baseMessages, feedbackMessage];
        const v2Raw = await this.callChat({
          stage: "regenerate",
          messages: regenerateMessages,
          promptVersion: qa.promptVersion,
          modelVersion: qa.generationModelVersion,
          timeoutMs: qa.generationTimeoutMs,
          policy,
          counters,
        });
        v2 = validateModelOutput({
          rawOutput: v2Raw,
          allowedChunkIds,
          chunks: validationChunks,
        });
        decision = decideAfterValidation({ v1, v2, regenerated: true });
      }

      const outcome = decision.outcome;
      if (outcome === null) {
        throw new ApiError("INTERNAL_ERROR");
      }

      stage = "build_response";
      const chunkById = new Map(topChunks.map((chunk) => [chunk.chunkId, chunk]));
      const winningValidation = decision.regeneratedCount === 0 ? v1 : (v2 as ValidationResult);
      let answer: string | null = null;
      let citations: QaCitation[] = [];
      if (outcome === "answered") {
        // V2 逐条删项时仅保留通过项对应的结论（不保留被删断言）。
        answer =
          decision.droppedItems.length > 0
            ? decision.keptItems.map((item) => item.claimText).join("\n")
            : (winningValidation.answer ?? "").trim();
        citations = decision.keptItems.map((item) => {
          const chunk = chunkById.get(item.citationId);
          if (chunk === undefined) {
            throw new ApiError("INTERNAL_ERROR");
          }
          return {
            claimText: item.claimText,
            citationId: item.citationId,
            chunkId: item.citationId,
            quotedText: item.quotedText,
            citedPage: item.citedPage,
            rationale: item.rationale,
            handoutVersionId: targetHandoutVersionId,
            headingPath: chunk.headingPath,
            pageRange: { start: chunk.pageStart, end: chunk.pageEnd },
            charRange: { start: chunk.charStart, end: chunk.charEnd },
          };
        });
      }

      const droppedItems = decision.droppedItems.map((item) => ({
        citationId: item.citationId,
        reason: item.reason,
      }));
      const response = qaAskResponseSchema.parse({
        requestId: ctx.requestId,
        outcome,
        configSnapshotId,
        answer: outcome === "answered" ? answer : null,
        citations: outcome === "answered" ? citations : [],
        regeneratedCount: decision.regeneratedCount,
        droppedSummary: { count: droppedItems.length, items: droppedItems },
        ...(outcome === "answered" ? {} : { message: NOT_COVERED_MESSAGE }),
      });

      const winningAttempt: 1 | 2 = decision.regeneratedCount === 0 ? 1 : 2;
      const keptIndexes = new Set(decision.keptItems.map((item) => item.index));
      const schemaChecks: ValidationSchemaCheck[] = [
        { attempt: 1, schemaOk: v1.schemaOk, issues: v1.schemaIssues },
      ];
      if (v2 !== null) {
        schemaChecks.push({ attempt: 2, schemaOk: v2.schemaOk, issues: v2.schemaIssues });
      }
      const citationChecks: ValidationCitationCheck[] = [
        ...buildCitationChecks(1, v1, winningAttempt === 1 ? keptIndexes : new Set<number>()),
        ...(v2 === null
          ? []
          : buildCitationChecks(2, v2, winningAttempt === 2 ? keptIndexes : new Set<number>())),
      ];
      const validationRecord: QaOutcomeValidationInput = {
        outcome,
        regeneratedCount: decision.regeneratedCount,
        generationCallCount: decision.generationCallCount,
        schemaChecks,
        citationChecks,
        droppedItems,
      };

      const attemptsTrace = [buildAttemptTrace(1, "generation", v1)];
      if (v2 !== null) {
        attemptsTrace.push(buildAttemptTrace(2, "regenerate", v2));
      }
      const payload: Record<string, unknown> = {
        schemaVersion: QA_TRACE_SCHEMA_VERSION,
        mode,
        promptVersion: qa.promptVersion,
        prompt: promptTrace,
        modelVersions: modelVersionsTrace,
        tokenizerVersion: retrieval.tokenizerVersion,
        effectiveConfig: effectiveConfigTrace,
        scope: { handoutVersionId },
        retrieval: retrievalRun.trace,
        generation: {
          generationCallCount: decision.generationCallCount,
          regeneratedCount: decision.regeneratedCount,
          modelAttemptCount: totalModelAttempts(counters),
          attempts: attemptsTrace,
        },
        outcome,
        droppedItems,
        errorCode: null,
      };

      const qaRecord: QaOutcomeQaRecordInput = {
        handoutVersionId,
        configSnapshotId,
        question,
        source: mode,
        batchId: input.batchId ?? null,
        retrievalResult: retrievalRun.retrievalResult,
        outcome,
        answer: response.answer,
        citations: response.citations,
        regeneratedCount: decision.regeneratedCount,
        generationCallCount: decision.generationCallCount,
      };
      const trace: QaOutcomeTraceInput = {
        handoutVersionId,
        configSnapshotId,
        errorCode: null,
        durationMs: elapsedMs(startedAt),
        payload,
      };

      stage = "persist";
      await this.persistence.saveOutcome(ctx, { qaRecord, validationRecord, trace });
      return response;
    } catch (error) {
      const durationMs = elapsedMs(startedAt);
      const apiError = toApiError(error);
      try {
        await this.persistence.saveFailureTrace(ctx, {
          handoutVersionId,
          configSnapshotId,
          errorCode: apiError.code,
          durationMs,
          payload: {
            schemaVersion: QA_TRACE_SCHEMA_VERSION,
            mode,
            stage,
            errorCode: apiError.code,
            promptVersion: promptVersionForTrace,
            modelAttemptCount: totalModelAttempts(counters),
            modelAttempts: { ...counters },
            outcomeWritten: false,
          },
        });
      } catch {
        // 失败 trace 写入失败不掩盖原始错误（不写半成品 qa_record / validation_record）。
      }
      throw apiError;
    }
  }

  private async loadEffectiveConfig(
    ctx: RequestContext,
    explicitConfigSnapshotId: string | undefined,
  ): Promise<EffectiveQaConfig> {
    let record: ConfigSnapshotRecord | null;
    if (explicitConfigSnapshotId !== undefined) {
      record = await this.configSnapshots.findById(ctx, explicitConfigSnapshotId);
      if (record === null) {
        // 不存在 / 不属于当前 workspace 统一 FORBIDDEN（不暴露存在性，AC-02 / C2-4）。
        throw new ApiError("FORBIDDEN");
      }
    } else {
      record = await this.configSnapshots.findEffective(ctx);
      if (record === null) {
        const fallback = buildDefaultConfigSnapshot();
        record = {
          id: fallback.id,
          workspaceId: ctx.workspaceId,
          retrieval: fallback.retrieval,
          qa: fallback.qa,
        };
      }
    }
    if (record.workspaceId !== ctx.workspaceId) {
      throw new ApiError("FORBIDDEN");
    }
    const parsed = qaConfigSnapshotSchema.safeParse({
      retrieval: mergeRetrievalConfigDefaults(record.retrieval),
      qa: mergeQaConfigDefaults(record.qa),
    });
    if (!parsed.success) {
      const details = formatZodIssueDetails(parsed.error.issues);
      throw new ApiError(
        "VALIDATION_ERROR",
        details.length > 0 ? `配置快照不合法：${details}` : undefined,
      );
    }
    return {
      configSnapshotId: record.id,
      retrieval: parsed.data.retrieval,
      qa: parsed.data.qa,
    };
  }

  private async callChat(args: {
    stage: "generation" | "regenerate";
    messages: readonly ModelChatMessage[];
    promptVersion: string;
    modelVersion: string;
    timeoutMs: number;
    policy: ModelRetryPolicy;
    counters: ModelAttemptCounters;
  }): Promise<unknown> {
    const result = await executeModelCall({
      stage: args.stage,
      policy: args.policy,
      execute: () =>
        this.chatProvider.generateStructured({
          modelVersion: args.modelVersion,
          promptVersion: args.promptVersion,
          stage: args.stage,
          messages: args.messages,
          schema: qaModelOutputSchema,
          timeoutMs: args.timeoutMs,
        }),
      onAttempt: () => {
        args.counters.generation += 1;
      },
    });
    return result.value;
  }
}
