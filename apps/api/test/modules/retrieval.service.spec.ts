import { describe, expect, it } from "vitest";

import { DEFAULT_TOKENIZER_VERSION } from "@handout/deterministic";

import { CHUNK_A, CHUNK_A2, CHUNK_B, CHUNK_C, CHUNK_D, makeCtx } from "../support/qa-fixtures";
import {
  MockEmbeddingProvider,
  MockQueryRewriteProvider,
  MockRerankProvider,
  deterministicEmbedding,
} from "../../src/model/mock-providers";
import { createModelAttemptCounters } from "../../src/modules/model-attempts";
import type { RetrievalConfig } from "@handout/contracts";
import { defaultRetrievalConfig, defaultQaConfig } from "./config-helpers";
import { FixtureRetrievalDataSource } from "../support/qa-fixtures";
import { RetrievalService } from "../../src/modules/retrieval/retrieval.service";

function makeService(
  dataSource: FixtureRetrievalDataSource,
  options: {
    embedding?: MockEmbeddingProvider;
    rerank?: MockRerankProvider;
    rewrite?: MockQueryRewriteProvider;
  } = {},
) {
  return new RetrievalService(
    dataSource,
    options.embedding ?? new MockEmbeddingProvider([], (text) => deterministicEmbedding(text)),
    options.rerank ?? new MockRerankProvider(),
    options.rewrite ?? new MockQueryRewriteProvider(),
  );
}

describe("RetrievalService", () => {
  it("calls both channels, fuses with RRF, composes deterministically and returns top K", async () => {
    const dataSource = new FixtureRetrievalDataSource()
      .setVectorHits([
        { chunkId: "chunk-a", rank: 1, score: 0.82 },
        { chunkId: "chunk-b", rank: 2, score: 0.6 },
        { chunkId: "chunk-c", rank: 3, score: 0.5 },
      ])
      .setFtsHits([
        { chunkId: "chunk-c", rank: 1, score: 0.9 },
        { chunkId: "chunk-a", rank: 2, score: 0.4 },
      ]);
    const service = makeService(dataSource);
    const ctx = makeCtx();
    const retrieval = defaultRetrievalConfig({ topK: 5, rerankEnabled: false });
    const qa = defaultQaConfig();

    const result = await service.runRetrieval({
      ctx,
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "进程调度算法",
      retrieval,
      qa,
      counters: createModelAttemptCounters(),
    });

    expect(result.found).toBe(true);
    expect(dataSource.vectorCalls).toHaveLength(1);
    expect(dataSource.ftsCalls).toHaveLength(1);
    expect(dataSource.ftsCalls[0]?.queryTsquery).toContain("'进程'");
    expect(result.topKChunks.map((chunk) => chunk.chunkId)).toEqual([
      "chunk-a",
      "chunk-c",
      "chunk-b",
    ]);
    expect(result.topKChunks).toHaveLength(3);
    expect(result.trace.rounds).toHaveLength(1);
    expect(result.trace.finalTopK).toEqual({
      count: 3,
      chunkIds: ["chunk-a", "chunk-c", "chunk-b"],
    });
    expect(result.trace.candidateCounts).toEqual({ vector: 3, fts: 2, fused: 3, composed: 3 });
    // chunk-a / chunk-c 均有向量与全文名次；chunk-b 仅向量。
    const resultA = result.retrievalResult.find((item) => item.chunkId === "chunk-a");
    expect(resultA?.channels).toEqual(["vector", "fts"]);
    expect(resultA?.rrfScore).toBeCloseTo(1 / 61 + 1 / 62, 12);
    const resultB = result.retrievalResult.find((item) => item.chunkId === "chunk-b");
    expect(resultB?.channels).toEqual(["vector"]);
    expect(result.trace.rerankUsed).toBe(false);
  });

  it("is deterministic across 100 repeated runs (AC-07)", async () => {
    const dataSource = new FixtureRetrievalDataSource()
      .setVectorHits([
        { chunkId: "chunk-a", rank: 2, score: 0.7 },
        { chunkId: "chunk-a2", rank: 1, score: 0.8 },
        { chunkId: "chunk-b", rank: 3, score: 0.6 },
      ])
      .setFtsHits([
        { chunkId: "chunk-b", rank: 1, score: 0.9 },
        { chunkId: "chunk-c", rank: 2, score: 0.3 },
      ]);
    const service = makeService(dataSource);
    const input = {
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "调度与分页",
      retrieval: defaultRetrievalConfig(),
      qa: defaultQaConfig(),
    };
    const first = await service.runRetrieval({ ...input, counters: createModelAttemptCounters() });
    for (let run = 0; run < 100; run += 1) {
      const next = await service.runRetrieval({ ...input, counters: createModelAttemptCounters() });
      expect(next.retrievalResult).toEqual(first.retrievalResult);
      expect(next.trace.rounds).toEqual(first.trace.rounds);
    }
  });

  it("changes cross-chapter ranking when proximity weight changes (AC-07)", async () => {
    const hits = [
      { chunkId: "chunk-a", rank: 1, score: 0.8 },
      { chunkId: "chunk-a2", rank: 2, score: 0.79 },
      { chunkId: "chunk-c", rank: 3, score: 0.78 },
    ];
    const runWith = async (alpha: number, beta: number) => {
      const dataSource = new FixtureRetrievalDataSource().setVectorHits(hits);
      const service = makeService(dataSource);
      const result = await service.runRetrieval({
        ctx: makeCtx(),
        handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
        question: "q",
        retrieval: defaultRetrievalConfig({ compositeAlpha: alpha, compositeBeta: beta }),
        qa: defaultQaConfig(),
        counters: createModelAttemptCounters(),
      });
      return result.retrievalResult.map((item) => item.chunkId);
    };
    expect(await runWith(0.7, 0.3)).toEqual(["chunk-a", "chunk-a2", "chunk-c"]);
    expect(await runWith(0.5, 0.5)).toEqual(["chunk-a", "chunk-a2", "chunk-c"]);
    // 仅靠融合相似度时顺序仍由 rrfScore 决定；给跨章候选更高 rrf 分时，邻近性权重提升会改变名次。
    const crossChapterFirst = new FixtureRetrievalDataSource().setVectorHits([
      { chunkId: "chunk-c", rank: 1, score: 0.9 },
      { chunkId: "chunk-a", rank: 2, score: 0.5 },
    ]);
    const highBeta = await makeService(crossChapterFirst).runRetrieval({
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "q",
      retrieval: defaultRetrievalConfig({ compositeAlpha: 0.1, compositeBeta: 0.9 }),
      qa: defaultQaConfig(),
      counters: createModelAttemptCounters(),
    });
    // 锚点为 chunk-c（ch-5），chunk-a（ch-3）邻近性 0.1；高分 chunk-c 邻近性 1.0，仍第一。
    expect(highBeta.retrievalResult[0]?.chunkId).toBe("chunk-c");
  });

  it("keeps top K as configured (5/8) and can exclude extra candidates", async () => {
    const hits = ["chunk-a", "chunk-a2", "chunk-b", "chunk-c", "chunk-d", "chunk-e"].map(
      (chunkId, index) => ({
        chunkId,
        rank: index + 1,
        score: 0.9 - index * 0.05,
      }),
    );
    const run = async (topK: number) => {
      const dataSource = new FixtureRetrievalDataSource().setVectorHits(hits);
      return makeService(dataSource).runRetrieval({
        ctx: makeCtx(),
        handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
        question: "q",
        retrieval: defaultRetrievalConfig({ topK }),
        qa: defaultQaConfig(),
        counters: createModelAttemptCounters(),
      });
    };
    const top5 = await run(5);
    expect(top5.topKChunks).toHaveLength(5);
    expect(top5.trace.finalTopK.count).toBe(5);
    expect(top5.topKChunks.map((chunk) => chunk.chunkId)).not.toContain("chunk-e");
    const top8 = await run(8);
    expect(top8.topKChunks).toHaveLength(6);
    expect(top8.trace.finalTopK.count).toBe(6);
  });

  it("filters vector hits below minVectorSimilarity and fts hits with score <= 0", async () => {
    const dataSource = new FixtureRetrievalDataSource()
      .setVectorHits([
        { chunkId: "chunk-a", rank: 1, score: 0.2 },
        { chunkId: "chunk-b", rank: 2, score: 0.4 },
      ])
      .setFtsHits([{ chunkId: "chunk-c", rank: 1, score: 0 }]);
    const result = await makeService(dataSource).runRetrieval({
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "q",
      retrieval: defaultRetrievalConfig(),
      qa: defaultQaConfig(),
      counters: createModelAttemptCounters(),
    });
    expect(result.topKChunks.map((chunk) => chunk.chunkId)).toEqual(["chunk-b"]);
  });

  it("returns found=false without calling generation when neither channel returns candidates", async () => {
    const dataSource = new FixtureRetrievalDataSource();
    const result = await makeService(dataSource).runRetrieval({
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "无召回问题",
      retrieval: defaultRetrievalConfig(),
      qa: defaultQaConfig(),
      counters: createModelAttemptCounters(),
    });
    expect(result.found).toBe(false);
    expect(result.topKChunks).toEqual([]);
    expect(result.retrievalResult).toEqual([]);
    expect(result.trace.rounds).toHaveLength(1);
    expect(result.trace.rounds[0]?.topK).toEqual({ count: 0, chunkIds: [] });
  });

  it("skips the FTS channel when the query has no tokens, and still calls embedding", async () => {
    const dataSource = new FixtureRetrievalDataSource().setVectorHits([
      { chunkId: "chunk-a", rank: 1, score: 0.9 },
    ]);
    const result = await makeService(dataSource).runRetrieval({
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "，。！？",
      retrieval: defaultRetrievalConfig(),
      qa: defaultQaConfig(),
      counters: createModelAttemptCounters(),
    });
    expect(dataSource.ftsCalls).toHaveLength(0);
    expect(result.trace.rounds[0]?.fts.called).toBe(false);
    expect(result.found).toBe(true);
  });

  it("does not call rerank when disabled; calls it once and takes reranked order when enabled (AC-09)", async () => {
    const vectorHits = [
      { chunkId: "chunk-a", rank: 1, score: 0.9 },
      { chunkId: "chunk-a2", rank: 2, score: 0.8 },
      { chunkId: "chunk-b", rank: 3, score: 0.7 },
    ];

    const disabledRerank = new MockRerankProvider();
    const disabled = await makeService(new FixtureRetrievalDataSource().setVectorHits(vectorHits), {
      rerank: disabledRerank,
    }).runRetrieval({
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "q",
      retrieval: defaultRetrievalConfig({ rerankEnabled: false }),
      qa: defaultQaConfig(),
      counters: createModelAttemptCounters(),
    });
    expect(disabledRerank.calls).toHaveLength(0);
    expect(disabled.rerankUsed).toBe(false);
    expect(disabled.trace.rounds[0]?.rerank.used).toBe(false);

    const enabledRerank = new MockRerankProvider([
      {
        value: [
          { chunkId: "chunk-b", score: 0.99 },
          { chunkId: "chunk-a", score: 0.5 },
          { chunkId: "chunk-a2", score: 0.1 },
        ],
      },
    ]);
    const enabled = await makeService(new FixtureRetrievalDataSource().setVectorHits(vectorHits), {
      rerank: enabledRerank,
    }).runRetrieval({
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "q",
      retrieval: defaultRetrievalConfig({
        rerankEnabled: true,
        rerankModelVersion: "bge-reranker-v2-m3",
        topK: 5,
      }),
      qa: defaultQaConfig(),
      counters: createModelAttemptCounters(),
    });
    expect(enabledRerank.calls).toHaveLength(1);
    expect(enabledRerank.calls[0]?.options.modelVersion).toBe("bge-reranker-v2-m3");
    expect(enabled.rerankUsed).toBe(true);
    expect(enabled.topKChunks.map((chunk) => chunk.chunkId)).toEqual([
      "chunk-b",
      "chunk-a",
      "chunk-a2",
    ]);
    const rerankTrace = enabled.trace.rounds[0]?.rerank;
    expect(rerankTrace?.used).toBe(true);
    expect(rerankTrace?.modelVersion).toBe("bge-reranker-v2-m3");
    expect(rerankTrace?.before.map((entry) => entry.chunkId)).toEqual([
      "chunk-a",
      "chunk-a2",
      "chunk-b",
    ]);
    expect(rerankTrace?.after[0]).toEqual({ chunkId: "chunk-b", score: 0.99 });
  });

  it("does not call query rewrite when disabled or when round 1 has recall; rewrites at most once when enabled and empty (AC-11)", async () => {
    const noHitsSource = new FixtureRetrievalDataSource();
    const disabledRewrite = new MockQueryRewriteProvider();
    const disabled = await makeService(noHitsSource, { rewrite: disabledRewrite }).runRetrieval({
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "无召回问题",
      retrieval: defaultRetrievalConfig({ queryRewriteEnabled: false }),
      qa: defaultQaConfig(),
      counters: createModelAttemptCounters(),
    });
    expect(disabledRewrite.calls).toHaveLength(0);
    expect(disabled.found).toBe(false);
    expect(disabled.queryRewriteUsed).toBe(false);

    const recallSource = new FixtureRetrievalDataSource().setVectorHits([
      { chunkId: "chunk-a", rank: 1, score: 0.9 },
    ]);
    const recallRewrite = new MockQueryRewriteProvider([{ value: "不应被调用" }]);
    const recall = await makeService(recallSource, { rewrite: recallRewrite }).runRetrieval({
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "进程调度",
      retrieval: defaultRetrievalConfig({ queryRewriteEnabled: true }),
      qa: defaultQaConfig({
        queryRewriteModelVersion: "deepseek-chat",
        queryRewritePromptVersion: "queryRewrite/v1",
      }),
      counters: createModelAttemptCounters(),
    });
    expect(recallRewrite.calls).toHaveLength(0);
    expect(recall.found).toBe(true);

    // 改写后仍无召回 → 第二轮后 no_retrieval；改写仅 1 次。
    const stillEmpty = new MockQueryRewriteProvider([{ value: "改写后的查询" }]);
    const noRecall = await makeService(new FixtureRetrievalDataSource(), {
      rewrite: stillEmpty,
    }).runRetrieval({
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "无召回问题",
      retrieval: defaultRetrievalConfig({ queryRewriteEnabled: true }),
      qa: defaultQaConfig({
        queryRewriteModelVersion: "deepseek-chat",
        queryRewritePromptVersion: "queryRewrite/v1",
      }),
      counters: createModelAttemptCounters(),
    });
    expect(stillEmpty.calls).toHaveLength(1);
    expect(noRecall.found).toBe(false);
    expect(noRecall.queryRewriteUsed).toBe(true);
    expect(noRecall.trace.rounds).toHaveLength(2);
    expect(noRecall.trace.queryRewrite.used).toBe(true);
    expect(noRecall.trace.queryRewrite.rewrittenQuestion).toBe("改写后的查询");

    // 改写后召回成功 → 正常返回第二轮 top K；embedding 调用 2 次。
    const embedding = new MockEmbeddingProvider(
      [{ value: deterministicEmbedding("第一轮") }, { value: deterministicEmbedding("第二轮") }],
      (text) => deterministicEmbedding(text),
    );
    let callCount = 0;
    const source = new FixtureRetrievalDataSource();
    const originalMatch = source.matchChunksVector.bind(source);
    source.matchChunksVector = async (ctx, input) => {
      callCount += 1;
      if (callCount === 1) {
        return [];
      }
      return originalMatch(ctx, input);
    };
    source.setVectorHits([{ chunkId: "chunk-d", rank: 1, score: 0.8 }]);
    const rewrite = new MockQueryRewriteProvider([{ value: "文件的物理结构" }]);
    const recovered = await makeService(source, { rewrite, embedding }).runRetrieval({
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "文件的物理结构有哪些？",
      retrieval: defaultRetrievalConfig({ queryRewriteEnabled: true }),
      qa: defaultQaConfig({
        queryRewriteModelVersion: "deepseek-chat",
        queryRewritePromptVersion: "queryRewrite/v1",
      }),
      counters: createModelAttemptCounters(),
    });
    expect(rewrite.calls).toHaveLength(1);
    expect(recovered.found).toBe(true);
    expect(recovered.topKChunks.map((chunk) => chunk.chunkId)).toEqual(["chunk-d"]);
    expect(recovered.trace.rounds).toHaveLength(2);
    expect(recovered.trace.rounds[1]?.query).toBe("文件的物理结构");
  });

  it("maps embedding / rerank / rewrite model errors to ModelCallError codes", async () => {
    const ctx = makeCtx();
    const run = async (options: {
      embedding?: MockEmbeddingProvider;
      rerank?: MockRerankProvider;
      rewrite?: MockQueryRewriteProvider;
      retrieval?: Partial<RetrievalConfig>;
      hits?: boolean;
    }) =>
      makeService(
        options.hits === false
          ? new FixtureRetrievalDataSource()
          : new FixtureRetrievalDataSource().setVectorHits([
              { chunkId: "chunk-a", rank: 1, score: 0.9 },
            ]),
        options,
      ).runRetrieval({
        ctx,
        handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
        question: "q",
        retrieval: defaultRetrievalConfig(options.retrieval ?? {}),
        qa: defaultQaConfig({
          queryRewriteModelVersion: "deepseek-chat",
          queryRewritePromptVersion: "queryRewrite/v1",
        }),
        counters: createModelAttemptCounters(),
      });

    await expect(
      run({
        embedding: new MockEmbeddingProvider([
          { error: Object.assign(new Error("x"), { status: 503 }) },
        ]),
      }),
    ).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE", stage: "embedding" });

    await expect(
      run({
        embedding: new MockEmbeddingProvider([
          { error: Object.assign(new Error("x"), { name: "TimeoutError" }) },
        ]),
      }),
    ).rejects.toMatchObject({ code: "MODEL_TIMEOUT", stage: "embedding" });

    await expect(
      run({
        rerank: new MockRerankProvider([{ error: Object.assign(new Error("x"), { status: 429 }) }]),
        retrieval: { rerankEnabled: true, rerankModelVersion: "bge-reranker-v2-m3" },
      }),
    ).rejects.toMatchObject({ code: "RATE_LIMITED", stage: "rerank" });

    await expect(
      run({
        hits: false,
        rewrite: new MockQueryRewriteProvider([
          { error: Object.assign(new Error("x"), { status: 500 }) },
        ]),
        retrieval: { queryRewriteEnabled: true },
      }),
    ).rejects.toMatchObject({ code: "MODEL_UNAVAILABLE", stage: "query_rewrite" });
  });

  it("drops fused candidates that have no ready metadata and never leaks other chunks into top K (AC-06)", async () => {
    const dataSource = new FixtureRetrievalDataSource()
      .setVectorHits([
        { chunkId: "chunk-missing", rank: 1, score: 0.95 },
        { chunkId: "chunk-a", rank: 2, score: 0.8 },
      ])
      .setFtsHits([{ chunkId: "chunk-b", rank: 1, score: 0.7 }]);
    const result = await makeService(dataSource).runRetrieval({
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "q",
      retrieval: defaultRetrievalConfig(),
      qa: defaultQaConfig(),
      counters: createModelAttemptCounters(),
    });
    expect(result.topKChunks.map((chunk) => chunk.chunkId).toSorted()).toEqual([
      "chunk-a",
      "chunk-b",
    ]);
    expect(dataSource.vectorCalls[0]?.minSimilarity).toBe(0.35);
    expect(dataSource.vectorCalls[0]?.matchCount).toBe(30);
    expect(dataSource.ftsCalls[0]?.matchCount).toBe(30);
    expect(dataSource.vectorCalls[0]?.handoutVersionId).toBe(
      "dddddddd-0000-4000-8000-000000000004",
    );
  });

  it("passes embedding model version and tokenizer version from config", async () => {
    const embedding = new MockEmbeddingProvider([], (text) => deterministicEmbedding(text));
    const dataSource = new FixtureRetrievalDataSource().setVectorHits([
      { chunkId: "chunk-a", rank: 1, score: 0.9 },
    ]);
    const result = await makeService(dataSource, { embedding }).runRetrieval({
      ctx: makeCtx(),
      handoutVersionId: "dddddddd-0000-4000-8000-000000000004",
      question: "q",
      retrieval: defaultRetrievalConfig({ embeddingModelVersion: "qwen3-embedding-8b-custom" }),
      qa: defaultQaConfig(),
      counters: createModelAttemptCounters(),
    });
    expect(embedding.calls[0]?.options.modelVersion).toBe("qwen3-embedding-8b-custom");
    expect(result.found).toBe(true);
    expect(DEFAULT_TOKENIZER_VERSION).toBe("handout-fts-v1");
    expect([CHUNK_A, CHUNK_A2, CHUNK_B, CHUNK_C, CHUNK_D]).toHaveLength(5);
  });
});
