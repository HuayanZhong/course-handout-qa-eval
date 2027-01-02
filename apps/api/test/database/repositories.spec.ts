import { describe, expect, it } from "vitest";

import type { RlsTransaction, RowData } from "../../src/database/rls-transaction";
import { BizTraceRepository } from "../../src/database/biz-trace.repository";
import { QaRecordRepository } from "../../src/database/qa-record.repository";
import { RetrievalRpcClient } from "../../src/database/retrieval-rpc";
import { ValidationRecordRepository } from "../../src/database/validation-record.repository";

const IDS = {
  id: "11111111-1111-4111-8111-111111111111",
  workspaceId: "22222222-2222-4222-8222-222222222222",
  handoutVersionId: "33333333-3333-4333-8333-333333333333",
  configSnapshotId: "44444444-4444-4444-8444-444444444444",
  requestId: "55555555-5555-4555-8555-555555555555",
  userId: "66666666-6666-4666-8666-666666666666",
  qaRecordId: "77777777-7777-4777-8777-777777777777",
  traceId: "88888888-8888-4888-8888-888888888888",
};

const citation = {
  claimId: "claim-1",
  claimText: "RRF 融合按名次求和",
  citationId: "chunk-001",
  quotedText: "合成片段原文",
  citedPage: 3,
  rationale: "合成依据说明",
  handoutVersionId: IDS.handoutVersionId,
  headingPath: ["第一章", "1.2 检索"],
  pageRange: { start: 3, end: 3 },
  chunkCharRange: { start: 0, end: 8 },
};

function createFakeTx(rows: RowData[] | ((text: string) => RowData[])) {
  const calls: { text: string; values: readonly unknown[] | undefined }[] = [];
  const tx: RlsTransaction = {
    query: async (text, values) => {
      calls.push({ text, values });
      const resolved = typeof rows === "function" ? rows(text) : rows;
      return { rows: resolved, rowCount: resolved.length };
    },
  };
  return { tx, calls };
}

function qaRow(): RowData {
  return {
    id: IDS.id,
    workspace_id: IDS.workspaceId,
    handout_version_id: IDS.handoutVersionId,
    config_snapshot_id: IDS.configSnapshotId,
    request_id: IDS.requestId,
    user_id: IDS.userId,
    question: "合成问题",
    source: "online",
    batch_id: null,
    retrieval_result: [
      { chunkId: "chunk-001", rank: 1, score: 0.9, channels: ["vector", "fts"], rrfScore: 0.03 },
    ],
    outcome: "answered",
    answer: "合成回答",
    citations: [citation],
    regenerated_count: 0,
    generation_call_count: 1,
    created_at: new Date("2027-01-02T00:00:00.000Z"),
  };
}

function qaProjectionRow(): RowData {
  const row = qaRow();
  return {
    id: row.id,
    created_at: row.created_at,
    handout_version_id: row.handout_version_id,
    question: row.question,
    outcome: row.outcome,
    answer: row.answer,
    citations: row.citations,
    regenerated_count: row.regenerated_count,
  };
}

describe("QaRecordRepository", () => {
  const repository = new QaRecordRepository();

  it("inserts camelCase input as snake_case columns with JSONB payloads and parses the row", async () => {
    const { tx, calls } = createFakeTx([qaRow()]);
    const created = await repository.insert(tx, {
      workspaceId: IDS.workspaceId,
      handoutVersionId: IDS.handoutVersionId,
      configSnapshotId: IDS.configSnapshotId,
      requestId: IDS.requestId,
      userId: IDS.userId,
      question: "合成问题",
      source: "online",
      batchId: null,
      retrievalResult: [
        { chunkId: "chunk-001", rank: 1, score: 0.9, channels: ["vector", "fts"], rrfScore: 0.03 },
      ],
      outcome: "answered",
      answer: "合成回答",
      citations: [citation],
      regeneratedCount: 0,
      generationCallCount: 1,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.text).toContain("insert into public.qa_record");
    expect(calls[0]?.values?.[0]).toBe(IDS.workspaceId);
    expect(calls[0]?.values?.[8]).toBe(
      JSON.stringify([
        { chunkId: "chunk-001", rank: 1, score: 0.9, channels: ["vector", "fts"], rrfScore: 0.03 },
      ]),
    );
    expect(calls[0]?.values?.[11]).toBe(JSON.stringify([citation]));
    expect(created.id).toBe(IDS.id);
    expect(created.createdAt).toBe("2027-01-02T00:00:00.000Z");
    expect(created.citations[0]?.citationId).toBe("chunk-001");
  });

  it("parses JSON columns returned as strings and throws on malformed rows", async () => {
    const stringified = {
      ...qaRow(),
      retrieval_result: JSON.stringify([]),
      citations: JSON.stringify([citation]),
    };
    const { tx } = createFakeTx([stringified]);
    const found = await repository.findByRequestId(tx, IDS.workspaceId, IDS.requestId);
    expect(found?.requestId).toBe(IDS.requestId);
    expect(found?.citations[0]?.citationId).toBe("chunk-001");

    const malformed = { ...qaRow(), regenerated_count: "0" };
    const { tx: malformedTx } = createFakeTx([malformed]);
    await expect(
      repository.findByRequestId(malformedTx, IDS.workspaceId, IDS.requestId),
    ).rejects.toThrow("Unexpected database column type");
  });

  it("returns null when no row is found and filters explicitly by workspace", async () => {
    const { tx, calls } = createFakeTx([]);
    expect(await repository.findByRequestId(tx, IDS.workspaceId, IDS.requestId)).toBeNull();
    expect(calls[0]?.text).toContain("where workspace_id = $1 and request_id = $2");
    expect(calls[0]?.values).toEqual([IDS.workspaceId, IDS.requestId]);
  });

  it("throws when insert returns no row", async () => {
    const { tx } = createFakeTx([]);
    await expect(
      repository.insert(tx, {
        workspaceId: IDS.workspaceId,
        handoutVersionId: IDS.handoutVersionId,
        configSnapshotId: IDS.configSnapshotId,
        requestId: IDS.requestId,
        userId: IDS.userId,
        question: "合成问题",
        source: "online",
        batchId: null,
        retrievalResult: [],
        outcome: "no_retrieval",
        answer: null,
        citations: [],
        regeneratedCount: 0,
        generationCallCount: 0,
      }),
    ).rejects.toThrow("qa_record insert returned no row");
  });

  it("lists online record projections scoped to workspace / handout version with stable pagination", async () => {
    const { tx, calls } = createFakeTx([qaProjectionRow()]);
    const records = await repository.listOnlineRecords(tx, IDS.workspaceId, {
      handoutVersionId: IDS.handoutVersionId,
      limit: 20,
      offset: 40,
    });

    expect(records).toEqual([
      {
        qaRecordId: IDS.id,
        createdAt: "2027-01-02T00:00:00.000Z",
        handoutVersionId: IDS.handoutVersionId,
        question: "合成问题",
        outcome: "answered",
        answer: "合成回答",
        citations: [citation],
        regeneratedCount: 0,
      },
    ]);
    const sql = calls[0]?.text ?? "";
    expect(sql).toContain("from public.qa_record");
    expect(sql).toContain("where workspace_id = $1");
    expect(sql).toContain("handout_version_id = $2");
    expect(sql).toContain("source = 'online'");
    expect(sql).toContain("batch_id is null");
    expect(sql).toContain("order by created_at desc, id desc");
    expect(sql).toContain("limit $3 offset $4");
    expect(sql).not.toContain("retrieval_result");
    expect(sql).not.toContain("config_snapshot_id");
    expect(sql).not.toContain("user_id");
    expect(calls[0]?.values).toEqual([IDS.workspaceId, IDS.handoutVersionId, 20, 40]);
  });

  it("parses stringified citations and rejects malformed projection rows", async () => {
    const query = { handoutVersionId: IDS.handoutVersionId, limit: 20, offset: 0 };
    const list = (tx: RlsTransaction) => repository.listOnlineRecords(tx, IDS.workspaceId, query);

    const { tx } = createFakeTx([
      {
        ...qaProjectionRow(),
        citations: JSON.stringify([citation]),
        created_at: new Date("2027-01-02T00:00:00.000Z"),
      },
    ]);
    expect((await list(tx))[0]?.citations[0]?.citationId).toBe("chunk-001");

    const { tx: inconsistentTx } = createFakeTx([
      { ...qaProjectionRow(), outcome: "answered", answer: null },
    ]);
    await expect(list(inconsistentTx)).rejects.toThrow("outcome=answered 时 answer 必须非空");

    const { tx: badTypeTx } = createFakeTx([{ ...qaProjectionRow(), regenerated_count: "0" }]);
    await expect(list(badTypeTx)).rejects.toThrow("Unexpected database column type");

    const { tx: emptyTx } = createFakeTx([]);
    expect(await list(emptyTx)).toEqual([]);
  });
});

describe("ValidationRecordRepository", () => {
  const repository = new ValidationRecordRepository();

  it("inserts validation record and maps the row", async () => {
    const row: RowData = {
      id: IDS.id,
      workspace_id: IDS.workspaceId,
      qa_record_id: IDS.qaRecordId,
      outcome: "answered",
      regenerated_count: 0,
      generation_call_count: 1,
      schema_checks: [{ attempt: 1, schemaOk: true, issues: [] }],
      citation_checks: [
        {
          attempt: 1,
          index: 0,
          citationId: "chunk-001",
          claimText: "RRF 融合按名次求和",
          citationIdInRetrieval: true,
          quotedTextLocated: true,
          citedPage: 3,
          pageMatches: true,
          failureReasons: [],
          kept: true,
        },
      ],
      dropped_items: [],
      created_at: "2027-01-02T00:00:00.000Z",
    };
    const { tx, calls } = createFakeTx([row]);
    const created = await repository.insert(tx, {
      workspaceId: IDS.workspaceId,
      qaRecordId: IDS.qaRecordId,
      outcome: "answered",
      regeneratedCount: 0,
      generationCallCount: 1,
      schemaChecks: [{ attempt: 1, schemaOk: true, issues: [] }],
      citationChecks: [
        {
          attempt: 1,
          index: 0,
          citationId: "chunk-001",
          claimText: "RRF 融合按名次求和",
          citationIdInRetrieval: true,
          quotedTextLocated: true,
          citedPage: 3,
          pageMatches: true,
          failureReasons: [],
          kept: true,
        },
      ],
      droppedItems: [],
    });
    expect(calls[0]?.text).toContain("insert into public.validation_record");
    expect(typeof calls[0]?.values?.[5]).toBe("string");
    expect(created.qaRecordId).toBe(IDS.qaRecordId);

    const { tx: lookupTx, calls: lookupCalls } = createFakeTx([row]);
    const found = await repository.findByQaRecordId(lookupTx, IDS.workspaceId, IDS.qaRecordId);
    expect(found?.id).toBe(IDS.id);
    expect(lookupCalls[0]?.text).toContain("where workspace_id = $1 and qa_record_id = $2");
  });

  it("returns null when no validation record exists", async () => {
    const { tx } = createFakeTx([]);
    expect(await repository.findByQaRecordId(tx, IDS.workspaceId, IDS.qaRecordId)).toBeNull();
  });
});

describe("BizTraceRepository", () => {
  const repository = new BizTraceRepository();

  it("inserts a trace with JSON payload and maps nullable fields", async () => {
    const row: RowData = {
      id: IDS.id,
      request_id: IDS.requestId,
      workspace_id: IDS.workspaceId,
      user_id: null,
      qa_record_id: null,
      handout_version_id: IDS.handoutVersionId,
      config_snapshot_id: null,
      error_code: "MODEL_TIMEOUT",
      duration_ms: 15000,
      payload: { stage: "generation" },
      created_at: new Date("2027-01-02T00:00:00.000Z"),
    };
    const { tx, calls } = createFakeTx([row]);
    const created = await repository.insert(tx, {
      requestId: IDS.requestId,
      workspaceId: IDS.workspaceId,
      userId: null,
      qaRecordId: null,
      handoutVersionId: IDS.handoutVersionId,
      configSnapshotId: null,
      errorCode: "MODEL_TIMEOUT",
      durationMs: 15000,
      payload: { stage: "generation" },
    });
    expect(calls[0]?.text).toContain("insert into public.biz_trace");
    expect(calls[0]?.values?.[8]).toBe(JSON.stringify({ stage: "generation" }));
    expect(created.errorCode).toBe("MODEL_TIMEOUT");
    expect(created.userId).toBeNull();
    expect(created.createdAt).toBe("2027-01-02T00:00:00.000Z");
  });

  it("finds trace by requestId scoped to workspace", async () => {
    const row: RowData = {
      id: IDS.traceId,
      request_id: IDS.requestId,
      workspace_id: IDS.workspaceId,
      user_id: IDS.userId,
      qa_record_id: IDS.qaRecordId,
      handout_version_id: IDS.handoutVersionId,
      config_snapshot_id: IDS.configSnapshotId,
      error_code: null,
      duration_ms: 42,
      payload: { outcome: "answered" },
      created_at: "2027-01-02T00:00:00.000Z",
    };
    const { tx, calls } = createFakeTx([row]);
    const found = await repository.findByRequestId(tx, IDS.workspaceId, IDS.requestId);
    expect(found?.payload).toEqual({ outcome: "answered" });
    expect(calls[0]?.text).toContain("where workspace_id = $1 and request_id = $2");
  });
});

describe("RetrievalRpcClient", () => {
  const client = new RetrievalRpcClient();

  it("calls match_chunks_vector with vector literal and parameters", async () => {
    const { tx, calls } = createFakeTx([{ chunk_id: "chunk-1", rank: 1, score: 0.92 }]);
    const matches = await client.matchChunksVector(tx, {
      workspaceId: IDS.workspaceId,
      handoutVersionId: IDS.handoutVersionId,
      queryEmbedding: [0.1, 0.2, 0.3],
      matchCount: 30,
      minSimilarity: 0.35,
    });
    expect(matches).toEqual([{ chunkId: "chunk-1", rank: 1, score: 0.92 }]);
    expect(calls[0]?.text).toContain("public.match_chunks_vector");
    expect(calls[0]?.text).toContain("$3::vector");
    expect(calls[0]?.values).toEqual([
      IDS.workspaceId,
      IDS.handoutVersionId,
      "[0.1,0.2,0.3]",
      30,
      0.35,
    ]);
  });

  it("calls match_chunks_fts with tsquery text", async () => {
    const { tx, calls } = createFakeTx([{ chunk_id: "chunk-2", rank: 1, score: 0.8 }]);
    const matches = await client.matchChunksFts(tx, {
      workspaceId: IDS.workspaceId,
      handoutVersionId: IDS.handoutVersionId,
      queryTsquery: "rrf & 融合",
      matchCount: 30,
    });
    expect(matches).toEqual([{ chunkId: "chunk-2", rank: 1, score: 0.8 }]);
    expect(calls[0]?.text).toContain("public.match_chunks_fts");
    expect(calls[0]?.values).toEqual([IDS.workspaceId, IDS.handoutVersionId, "rrf & 融合", 30]);
  });

  it("rejects invalid embeddings and malformed RPC rows", async () => {
    const { tx } = createFakeTx([]);
    await expect(
      client.matchChunksVector(tx, {
        workspaceId: IDS.workspaceId,
        handoutVersionId: IDS.handoutVersionId,
        queryEmbedding: [],
        matchCount: 30,
        minSimilarity: 0.35,
      }),
    ).rejects.toThrow("queryEmbedding must not be empty");
    await expect(
      client.matchChunksVector(tx, {
        workspaceId: IDS.workspaceId,
        handoutVersionId: IDS.handoutVersionId,
        queryEmbedding: [0.1, Number.NaN],
        matchCount: 30,
        minSimilarity: 0.35,
      }),
    ).rejects.toThrow("non-finite");

    const { tx: badTx } = createFakeTx([{ chunk_id: "c", rank: 0, score: 0.5 }]);
    await expect(
      client.matchChunksFts(badTx, {
        workspaceId: IDS.workspaceId,
        handoutVersionId: IDS.handoutVersionId,
        queryTsquery: "rrf",
        matchCount: 30,
      }),
    ).rejects.toThrow('Unexpected RPC result column "rank"');
  });
});
