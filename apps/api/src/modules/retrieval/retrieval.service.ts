import { Inject, Injectable } from "@nestjs/common";

import type { QaConfig, RetrievalConfig } from "@handout/contracts";
import {
  buildTsquery,
  compareChunkId,
  composeRanking,
  rrfFuse,
  selectTopK,
  type ChunkStructure,
  type RankedCandidate,
  type RrfCandidate,
} from "@handout/deterministic";

import { ApiError } from "../../access/api-error";
import type { RequestContext } from "../../access/request-context";
import {
  EMBEDDING_PROVIDER,
  QUERY_REWRITE_PROVIDER,
  RERANK_PROVIDER,
} from "../../model/model.module";
import type {
  EmbeddingProvider,
  QueryRewriteProvider,
  RerankProvider,
} from "../../model/provider.types";
import { executeModelCall, type ModelRetryPolicy } from "../../model/retry";
import type { ModelAttemptCounters } from "../model-attempts";
import {
  RETRIEVAL_DATA_SOURCE,
  type RetrievalChunkRecord,
  type RetrievalDataSourcePort,
  type RetrievalRpcHit,
} from "./retrieval.ports";

export type RetrievalChannel = "vector" | "fts";

export interface RetrievalResultItem {
  chunkId: string;
  rank: number;
  score: number;
  channels: RetrievalChannel[];
  rrfScore?: number;
  compositeScore?: number;
}

export interface RetrievalTraceCandidate {
  chunkId: string;
  rank: number;
  score: number;
}

export interface RetrievalRoundTrace {
  round: 1 | 2;
  query: string;
  vector: {
    called: boolean;
    candidateCount: number;
    candidates: RetrievalTraceCandidate[];
  };
  fts: {
    called: boolean;
    tsquery: string;
    candidateCount: number;
    candidates: RetrievalTraceCandidate[];
  };
  fused: { chunkId: string; rrfScore: number; ranks: { vector?: number; fts?: number } }[];
  composed: {
    chunkId: string;
    rrfScore: number;
    compositeScore: number;
    simNorm: number;
    proximity: number;
  }[];
  rerank: {
    used: boolean;
    modelVersion: string | null;
    inputCount: number;
    before: { chunkId: string; compositeScore: number }[];
    after: { chunkId: string; score: number }[];
  };
  topK: { count: number; chunkIds: string[] };
}

export interface RetrievalTrace {
  originalQuestion: string;
  queryRewrite: {
    enabled: boolean;
    used: boolean;
    modelVersion: string | null;
    promptVersion: string | null;
    rewrittenQuestion: string | null;
  };
  rounds: RetrievalRoundTrace[];
  candidateCounts: {
    vector: number;
    fts: number;
    fused: number;
    composed: number;
  };
  finalTopK: { count: number; chunkIds: string[] };
  rerankUsed: boolean;
  queryRewriteUsed: boolean;
  modelAttempts: {
    embedding: number;
    rerank: number;
    queryRewrite: number;
  };
}

export interface RetrievalRunInput {
  ctx: RequestContext;
  handoutVersionId: string;
  question: string;
  retrieval: RetrievalConfig;
  qa: QaConfig;
  counters: ModelAttemptCounters;
}

export interface RetrievalRunResult {
  found: boolean;
  topKChunks: RetrievalChunkRecord[];
  retrievalResult: RetrievalResultItem[];
  trace: RetrievalTrace;
  rerankUsed: boolean;
  queryRewriteUsed: boolean;
  modelAttempts: { embedding: number; rerank: number; queryRewrite: number };
}

interface RoundExecution {
  trace: RetrievalRoundTrace;
  found: boolean;
  topKChunks: RetrievalChunkRecord[];
  retrievalResult: RetrievalResultItem[];
  filteredFused: RrfCandidate[];
  composed: RankedCandidate[];
}

const EMPTY_RERANK_TRACE: RetrievalRoundTrace["rerank"] = {
  used: false,
  modelVersion: null,
  inputCount: 0,
  before: [],
  after: [],
};

function retryPolicyFor(qa: QaConfig): ModelRetryPolicy {
  return {
    maxTransportRetries: qa.maxTransportRetries,
    transportRetryBackoffMs: qa.transportRetryBackoffMs,
  };
}

function normalizeChannelHits(
  hits: readonly RetrievalRpcHit[],
  limit: number,
  scorePredicate: (score: number) => boolean,
): RetrievalRpcHit[] {
  const bestByChunk = new Map<string, RetrievalRpcHit>();
  for (const hit of hits) {
    if (typeof hit.chunkId !== "string" || hit.chunkId.length === 0) {
      continue;
    }
    if (!Number.isInteger(hit.rank) || hit.rank < 1) {
      continue;
    }
    if (!Number.isFinite(hit.score) || !scorePredicate(hit.score)) {
      continue;
    }
    const existing = bestByChunk.get(hit.chunkId);
    if (
      existing === undefined ||
      hit.rank < existing.rank ||
      (hit.rank === existing.rank && hit.score > existing.score)
    ) {
      bestByChunk.set(hit.chunkId, { chunkId: hit.chunkId, rank: hit.rank, score: hit.score });
    }
  }
  return [...bestByChunk.values()]
    .toSorted((left, right) => {
      if (left.rank !== right.rank) {
        return left.rank - right.rank;
      }
      return compareChunkId(left.chunkId, right.chunkId);
    })
    .slice(0, Math.max(0, limit));
}

function toTraceCandidates(hits: readonly RetrievalRpcHit[]): RetrievalTraceCandidate[] {
  return hits.map((hit) => ({ chunkId: hit.chunkId, rank: hit.rank, score: hit.score }));
}

function toStructure(chunk: RetrievalChunkRecord): ChunkStructure {
  return {
    chunkId: chunk.chunkId,
    chapterId: chunk.chapterId,
    sectionId: chunk.sectionId,
    subsectionId: chunk.subsectionId,
  };
}

/**
 * 检索编排（T6）：embedding → 双路候选召回（并行）→ RRF 融合 → 综合排序 → 可选重排 → top K；
 * 可选查询改写仅在首轮无召回时执行至多 1 次。确定性算法全部来自 `@handout/deterministic`。
 * 模型异常以 `ModelCallError` 抛出，由 `QaService` 映射为 `ERR-RESP` 并只写失败 trace。
 */
@Injectable()
export class RetrievalService {
  constructor(
    @Inject(RETRIEVAL_DATA_SOURCE) private readonly dataSource: RetrievalDataSourcePort,
    @Inject(EMBEDDING_PROVIDER) private readonly embedding: EmbeddingProvider,
    @Inject(RERANK_PROVIDER) private readonly rerank: RerankProvider,
    @Inject(QUERY_REWRITE_PROVIDER) private readonly queryRewrite: QueryRewriteProvider,
  ) {}

  async runRetrieval(input: RetrievalRunInput): Promise<RetrievalRunResult> {
    const { ctx, handoutVersionId, retrieval, qa, counters } = input;
    const policy = retryPolicyFor(qa);

    const firstRound = await this.runRound(1, input.question, {
      ctx,
      handoutVersionId,
      retrieval,
      policy,
      counters,
    });

    const rounds: RetrievalRoundTrace[] = [firstRound.trace];
    let chosen = firstRound;
    let queryRewriteUsed = false;
    let rewrittenQuestion: string | null = null;

    if (!firstRound.found && retrieval.queryRewriteEnabled) {
      const rewriteModelVersion = qa.queryRewriteModelVersion ?? "";
      const rewritePromptVersion = qa.queryRewritePromptVersion ?? "";
      if (rewriteModelVersion.length === 0 || rewritePromptVersion.length === 0) {
        throw new ApiError("VALIDATION_ERROR", "配置快照缺少查询改写模型或提示词版本");
      }
      const rewriteResult = await executeModelCall({
        stage: "query_rewrite",
        policy,
        execute: () =>
          this.queryRewrite.rewrite(input.question, {
            modelVersion: rewriteModelVersion,
            promptVersion: rewritePromptVersion,
            timeoutMs: retrieval.queryRewriteTimeoutMs,
          }),
        onAttempt: () => {
          counters.queryRewrite += 1;
        },
      });
      const rewritten = rewriteResult.value.trim();
      rewrittenQuestion = rewritten.length > 0 ? rewritten : input.question;
      queryRewriteUsed = true;
      const secondRound = await this.runRound(2, rewrittenQuestion, {
        ctx,
        handoutVersionId,
        retrieval,
        policy,
        counters,
      });
      rounds.push(secondRound.trace);
      chosen = secondRound;
    }

    const trace: RetrievalTrace = {
      originalQuestion: input.question,
      queryRewrite: {
        enabled: retrieval.queryRewriteEnabled,
        used: queryRewriteUsed,
        modelVersion: queryRewriteUsed ? (qa.queryRewriteModelVersion ?? null) : null,
        promptVersion: queryRewriteUsed ? (qa.queryRewritePromptVersion ?? null) : null,
        rewrittenQuestion,
      },
      rounds,
      candidateCounts: {
        vector: chosen.trace.vector.candidateCount,
        fts: chosen.trace.fts.candidateCount,
        fused: chosen.filteredFused.length,
        composed: chosen.composed.length,
      },
      finalTopK: chosen.trace.topK,
      rerankUsed: chosen.trace.rerank.used,
      queryRewriteUsed,
      modelAttempts: {
        embedding: counters.embedding,
        rerank: counters.rerank,
        queryRewrite: counters.queryRewrite,
      },
    };

    return {
      found: chosen.found,
      topKChunks: chosen.topKChunks,
      retrievalResult: chosen.retrievalResult,
      trace,
      rerankUsed: chosen.trace.rerank.used,
      queryRewriteUsed,
      modelAttempts: { ...trace.modelAttempts },
    };
  }

  private async runRound(
    round: 1 | 2,
    query: string,
    params: {
      ctx: RequestContext;
      handoutVersionId: string;
      retrieval: RetrievalConfig;
      policy: ModelRetryPolicy;
      counters: ModelAttemptCounters;
    },
  ): Promise<RoundExecution> {
    const { ctx, handoutVersionId, retrieval, policy, counters } = params;

    const vectorResult = await executeModelCall({
      stage: "embedding",
      policy,
      execute: () =>
        this.embedding.embedQuery(query, {
          modelVersion: retrieval.embeddingModelVersion,
          timeoutMs: retrieval.embeddingTimeoutMs,
        }),
      onAttempt: () => {
        counters.embedding += 1;
      },
    });
    const queryEmbedding = vectorResult.value;

    const tsquery = buildTsquery(query);
    const ftsCalled = tsquery.length > 0;

    const [rawVectorHits, rawFtsHits] = await Promise.all([
      this.dataSource.matchChunksVector(ctx, {
        handoutVersionId,
        queryEmbedding,
        matchCount: retrieval.vectorCandidateLimit,
        minSimilarity: retrieval.minVectorSimilarity,
      }),
      ftsCalled
        ? this.dataSource.matchChunksFts(ctx, {
            handoutVersionId,
            queryTsquery: tsquery,
            matchCount: retrieval.ftsCandidateLimit,
          })
        : Promise.resolve<RetrievalRpcHit[]>([]),
    ]);

    // 向量通道仅保留 cosine 相似度 ≥ minVectorSimilarity；全文通道仅保留 ts_rank > 0。
    const vectorHits = normalizeChannelHits(
      rawVectorHits,
      retrieval.vectorCandidateLimit,
      (score) => score >= retrieval.minVectorSimilarity,
    );
    const ftsHits = normalizeChannelHits(
      rawFtsHits,
      retrieval.ftsCandidateLimit,
      (score) => score > 0,
    );

    const emptyTrace = (): RetrievalRoundTrace => ({
      round,
      query,
      vector: {
        called: true,
        candidateCount: vectorHits.length,
        candidates: toTraceCandidates(vectorHits),
      },
      fts: {
        called: ftsCalled,
        tsquery,
        candidateCount: ftsHits.length,
        candidates: toTraceCandidates(ftsHits),
      },
      fused: [],
      composed: [],
      rerank: { ...EMPTY_RERANK_TRACE, modelVersion: retrieval.rerankModelVersion ?? null },
      topK: { count: 0, chunkIds: [] },
    });

    const fused = rrfFuse({
      vector: vectorHits,
      fts: ftsHits,
      rrfK: retrieval.rrfK,
      fusionTopN: retrieval.fusionTopN,
    });
    if (fused.length === 0) {
      return {
        trace: emptyTrace(),
        found: false,
        topKChunks: [],
        retrievalResult: [],
        filteredFused: [],
        composed: [],
      };
    }

    const chunkRecords = await this.dataSource.findChunks(ctx, {
      handoutVersionId,
      chunkIds: fused.map((candidate) => candidate.chunkId),
    });
    const chunkById = new Map<string, RetrievalChunkRecord>();
    for (const record of chunkRecords) {
      if (!chunkById.has(record.chunkId)) {
        chunkById.set(record.chunkId, record);
      }
    }
    // 防御性过滤：仅保留属于请求讲义版本且可读取到元数据 / ready 的候选。
    const filteredFused = fused.filter((candidate) => chunkById.has(candidate.chunkId));
    if (filteredFused.length === 0) {
      return {
        trace: emptyTrace(),
        found: false,
        topKChunks: [],
        retrievalResult: [],
        filteredFused: [],
        composed: [],
      };
    }

    const composed = composeRanking({
      fused: filteredFused,
      chunks: [...chunkById.values()].map(toStructure),
      alpha: retrieval.compositeAlpha,
      beta: retrieval.compositeBeta,
      fusionTopN: retrieval.fusionTopN,
    });
    if (composed.length === 0) {
      return {
        trace: emptyTrace(),
        found: false,
        topKChunks: [],
        retrievalResult: [],
        filteredFused,
        composed,
      };
    }
    const composedById = new Map<string, RankedCandidate>();
    for (const candidate of composed) {
      composedById.set(candidate.chunkId, candidate);
    }

    let rerankTrace: RetrievalRoundTrace["rerank"] = {
      ...EMPTY_RERANK_TRACE,
      modelVersion: retrieval.rerankModelVersion ?? null,
    };
    let finalRanking: { chunkId: string; score: number }[];

    if (retrieval.rerankEnabled) {
      const rerankModelVersion = retrieval.rerankModelVersion ?? "";
      if (rerankModelVersion.length === 0) {
        throw new ApiError("VALIDATION_ERROR", "配置快照缺少重排模型版本");
      }
      const rerankInput = composed.slice(0, retrieval.rerankTopN);
      const documents = rerankInput.map((candidate) => ({
        chunkId: candidate.chunkId,
        text: chunkById.get(candidate.chunkId)?.text ?? "",
      }));
      const rerankResult = await executeModelCall({
        stage: "rerank",
        policy,
        execute: () =>
          this.rerank.rerank(query, documents, {
            modelVersion: rerankModelVersion,
            topN: retrieval.rerankTopN,
            timeoutMs: retrieval.rerankTimeoutMs,
          }),
        onAttempt: () => {
          counters.rerank += 1;
        },
      });
      const ordered: { chunkId: string; score: number }[] = [];
      const seen = new Set<string>();
      for (const item of rerankResult.value) {
        if (
          composedById.has(item.chunkId) &&
          !seen.has(item.chunkId) &&
          Number.isFinite(item.score)
        ) {
          seen.add(item.chunkId);
          ordered.push({ chunkId: item.chunkId, score: item.score });
        }
      }
      rerankTrace = {
        used: true,
        modelVersion: rerankModelVersion,
        inputCount: documents.length,
        before: rerankInput.map((candidate) => ({
          chunkId: candidate.chunkId,
          compositeScore: candidate.compositeScore,
        })),
        after: ordered.map((item) => ({ chunkId: item.chunkId, score: item.score })),
      };
      finalRanking =
        ordered.length > 0
          ? ordered
          : rerankInput.map((candidate) => ({
              chunkId: candidate.chunkId,
              score: candidate.compositeScore,
            }));
    } else {
      finalRanking = composed.map((candidate) => ({
        chunkId: candidate.chunkId,
        score: candidate.compositeScore,
      }));
    }

    const selection = selectTopK(finalRanking, retrieval.topK);
    const topEntries: {
      chunkId: string;
      score: number;
      record: RetrievalChunkRecord;
      composed: RankedCandidate;
    }[] = [];
    for (const entry of selection.chunks) {
      const record = chunkById.get(entry.chunkId);
      const composedEntry = composedById.get(entry.chunkId);
      if (record !== undefined && composedEntry !== undefined) {
        topEntries.push({
          chunkId: entry.chunkId,
          score: entry.score,
          record,
          composed: composedEntry,
        });
      }
    }

    const retrievalResult: RetrievalResultItem[] = topEntries.map((entry, index) => {
      const channels: RetrievalChannel[] = [];
      if (entry.composed.ranks.vector !== undefined) {
        channels.push("vector");
      }
      if (entry.composed.ranks.fts !== undefined) {
        channels.push("fts");
      }
      return {
        chunkId: entry.chunkId,
        rank: index + 1,
        score: entry.score,
        channels,
        rrfScore: entry.composed.rrfScore,
        compositeScore: entry.composed.compositeScore,
      };
    });

    const trace: RetrievalRoundTrace = {
      round,
      query,
      vector: {
        called: true,
        candidateCount: vectorHits.length,
        candidates: toTraceCandidates(vectorHits),
      },
      fts: {
        called: ftsCalled,
        tsquery,
        candidateCount: ftsHits.length,
        candidates: toTraceCandidates(ftsHits),
      },
      fused: filteredFused.map((candidate) => ({
        chunkId: candidate.chunkId,
        rrfScore: candidate.rrfScore,
        ranks: { ...candidate.ranks },
      })),
      composed: composed.map((candidate) => ({
        chunkId: candidate.chunkId,
        rrfScore: candidate.rrfScore,
        compositeScore: candidate.compositeScore,
        simNorm: candidate.simNorm,
        proximity: candidate.proximity,
      })),
      rerank: rerankTrace,
      topK: { count: topEntries.length, chunkIds: topEntries.map((entry) => entry.chunkId) },
    };

    return {
      trace,
      found: topEntries.length > 0,
      topKChunks: topEntries.map((entry) => entry.record),
      retrievalResult,
      filteredFused,
      composed,
    };
  }
}
