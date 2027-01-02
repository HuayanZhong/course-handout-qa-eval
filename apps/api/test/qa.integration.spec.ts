import "reflect-metadata";

import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { errorEnvelopeSchema, qaRecordsResponseSchema } from "@handout/contracts";
import { DEFAULT_EMBEDDING_MODEL_VERSION, DEFAULT_TOKENIZER_VERSION } from "@handout/deterministic";

import { AppModule } from "../src/app.module";
import {
  AUTH_TOKEN_VERIFIER,
  type AuthTokenVerifier,
  type VerifiedAuthClaims,
} from "../src/access/auth-token-verifier";
import {
  CHAT_PROVIDER,
  EMBEDDING_PROVIDER,
  QUERY_REWRITE_PROVIDER,
  RERANK_PROVIDER,
} from "../src/model/model.module";
import {
  MockChatProvider,
  MockEmbeddingProvider,
  MockQueryRewriteProvider,
  MockRerankProvider,
  deterministicEmbedding,
} from "../src/model/mock-providers";
import type { ChatProvider } from "../src/model/provider.types";
import {
  CONFIG_SNAPSHOT_PORT,
  HANDOUT_STATUS_PORT,
  QA_PERSISTENCE,
  type ConfigSnapshotPort,
  type HandoutStatusPort,
  type QaPersistencePort,
} from "../src/modules/qa/qa.ports";
import { RETRIEVAL_DATA_SOURCE } from "../src/modules/retrieval/retrieval.ports";
import {
  CHUNK_A,
  CONFIG_SNAPSHOT_ID,
  FixtureConfigSnapshotProvider,
  FixtureHandoutStatusProvider,
  FixtureRetrievalDataSource,
  GOOD_CITATION_A,
  HANDOUT_ID,
  InMemoryQaPersistence,
  USER_ID,
  WORKSPACE_A,
  WORKSPACE_B,
  defaultAskRequest,
  makeRawOutput,
} from "./support/qa-fixtures";

const tokensByValue = new Map<string, VerifiedAuthClaims>([
  ["token-a", { claims: { sub: USER_ID, workspace_ids: [WORKSPACE_A], roles: ["teacher"] } }],
  ["token-b", { claims: { sub: USER_ID, workspace_ids: [WORKSPACE_B], roles: ["teacher"] } }],
]);

function parseErrorEnvelope(body: unknown) {
  return errorEnvelopeSchema.parse(body).error;
}

describe("POST /qa/ask integration (ERR-RESP / auth / contracts)", () => {
  let app: INestApplication;
  let persistence: InMemoryQaPersistence;
  let configSnapshots: FixtureConfigSnapshotProvider;
  let handoutStatus: FixtureHandoutStatusProvider;
  let dataSource: FixtureRetrievalDataSource;
  let embedding: MockEmbeddingProvider;
  let rerank: MockRerankProvider;
  let rewrite: MockQueryRewriteProvider;
  let chatDelegate: ChatProvider;

  const validBody = defaultAskRequest();

  beforeAll(async () => {
    persistence = new InMemoryQaPersistence();
    configSnapshots = new FixtureConfigSnapshotProvider();
    handoutStatus = new FixtureHandoutStatusProvider();
    dataSource = new FixtureRetrievalDataSource();
    embedding = new MockEmbeddingProvider([], (text) => deterministicEmbedding(text));
    rerank = new MockRerankProvider();
    rewrite = new MockQueryRewriteProvider();
    chatDelegate = new MockChatProvider([]);
    const currentChat: ChatProvider = {
      generateStructured: (input) => chatDelegate.generateStructured(input),
    };

    const verifier: AuthTokenVerifier = {
      verify: async (token: string) => tokensByValue.get(token) ?? null,
    };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AUTH_TOKEN_VERIFIER)
      .useValue(verifier)
      .overrideProvider(QA_PERSISTENCE)
      .useValue(persistence as QaPersistencePort)
      .overrideProvider(CONFIG_SNAPSHOT_PORT)
      .useValue(configSnapshots as ConfigSnapshotPort)
      .overrideProvider(HANDOUT_STATUS_PORT)
      .useValue(handoutStatus as HandoutStatusPort)
      .overrideProvider(RETRIEVAL_DATA_SOURCE)
      .useValue(dataSource)
      .overrideProvider(CHAT_PROVIDER)
      .useValue(currentChat)
      .overrideProvider(EMBEDDING_PROVIDER)
      .useValue(embedding)
      .overrideProvider(RERANK_PROVIDER)
      .useValue(rerank)
      .overrideProvider(QUERY_REWRITE_PROVIDER)
      .useValue(rewrite)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    persistence.outcomes.length = 0;
    persistence.failureTraces.length = 0;
    persistence.failureTracePayloads.length = 0;
    persistence.listCalls.length = 0;
    embedding.calls.length = 0;
    rerank.calls.length = 0;
    rewrite.calls.length = 0;
    dataSource.vectorCalls.length = 0;
    dataSource.ftsCalls.length = 0;
    dataSource.findCalls.length = 0;
    dataSource.setVectorHits([
      { chunkId: "chunk-a", rank: 1, score: 0.9 },
      { chunkId: "chunk-b", rank: 2, score: 0.8 },
    ]);
    dataSource.setFtsHits([]);
    configSnapshots.setEffective();
    handoutStatus.setStatus({
      synced: true,
      pendingIndexCount: 0,
      embeddingModelVersion: DEFAULT_EMBEDDING_MODEL_VERSION,
      tokenizerVersion: DEFAULT_TOKENIZER_VERSION,
    });
    chatDelegate = new MockChatProvider([
      { value: makeRawOutput({ citations: [GOOD_CITATION_A] }) },
    ]);
  });

  it("rejects unauthenticated requests with UNAUTHENTICATED error envelope and zero model calls (AC-01)", async () => {
    const response = await request(app.getHttpServer()).post("/qa/ask").send(validBody).expect(401);
    const error = parseErrorEnvelope(response.body);
    expect(error.code).toBe("UNAUTHENTICATED");
    expect(error.message.length).toBeGreaterThan(0);
    expect(error.retryable).toBe(false);
    expect(error.requestId).toBeTruthy();
    expect(embedding.calls).toHaveLength(0);
    expect(persistence.outcomes).toHaveLength(0);
    expect(persistence.failureTraces).toHaveLength(0);
  });

  it("rejects invalid Authorization tokens and keeps /health public", async () => {
    await request(app.getHttpServer())
      .post("/qa/ask")
      .set("authorization", "Bearer unknown-token")
      .send(validBody)
      .expect(401);
    const health = await request(app.getHttpServer()).get("/health").expect(200);
    expect(health.body).toEqual({ status: "ok", service: "api" });
  });

  it("returns VALIDATION_ERROR envelope for invalid body including forbidden mode/requestId fields (AC-03)", async () => {
    const response = await request(app.getHttpServer())
      .post("/qa/ask")
      .set("authorization", "Bearer token-a")
      .send({ ...validBody, mode: "replay" })
      .expect(400);
    const error = parseErrorEnvelope(response.body);
    expect(error.code).toBe("VALIDATION_ERROR");
    expect(embedding.calls).toHaveLength(0);
    expect(persistence.outcomes).toHaveLength(0);

    const invalidVersion = await request(app.getHttpServer())
      .post("/qa/ask")
      .set("authorization", "Bearer token-a")
      .send({ ...validBody, handoutVersionId: "not-a-uuid" })
      .expect(400);
    const invalidVersionError = parseErrorEnvelope(invalidVersion.body);
    expect(invalidVersionError.code).toBe("VALIDATION_ERROR");
    expect(invalidVersionError.detail).toEqual({ field: "handoutVersionId" });

    const emptyQuestion = await request(app.getHttpServer())
      .post("/qa/ask")
      .set("authorization", "Bearer token-a")
      .send({ ...validBody, question: "   " })
      .expect(400);
    expect(parseErrorEnvelope(emptyQuestion.body).code).toBe("VALIDATION_ERROR");
  });

  it("answers 200 with the contract response and server-generated requestId (AC-13 / AC-25)", async () => {
    const response = await request(app.getHttpServer())
      .post("/qa/ask")
      .set("authorization", "Bearer token-a")
      .send(validBody)
      .expect(200);
    expect(response.body.outcome).toBe("answered");
    expect(response.body.answer).toBe("进程调度采用时间片轮转算法。");
    expect(response.body.citations).toHaveLength(1);
    expect(response.body.citations[0].citationId).toBe("chunk-a");
    expect(response.body.citations[0].chunkId).toBeUndefined();
    expect(typeof response.body.citations[0].claimId).toBe("string");
    expect(response.body.citations[0].claimId.length).toBeGreaterThan(0);
    expect(response.body.citations[0].citedPage).toBe(response.body.citations[0].pageRange.start);
    expect(response.body.configSnapshotId).toBe(CONFIG_SNAPSHOT_ID);
    expect(typeof response.body.requestId).toBe("string");
    expect(typeof response.body.qaRecordId).toBe("string");
    expect(typeof response.body.createdAt).toBe("string");

    const saved = persistence.outcomes[0];
    expect(saved?.qaRecord.id).toBe(response.body.qaRecordId);
    expect(saved?.qaRecord.requestId).toBe(response.body.requestId);
    expect(saved?.ctx.requestId).toBe(response.body.requestId);
    expect(saved?.ctx.workspaceId).toBe(WORKSPACE_A);
    expect(saved?.qaRecord.workspaceId).toBe(WORKSPACE_A);
    expect(saved?.rawTracePayload.retrieval).toBeDefined();
    expect(CHUNK_A.chunkId).toBe(saved?.qaRecord.retrievalResult[0]?.chunkId);
  });

  it("returns FORBIDDEN for a config snapshot owned by another workspace (AC-02)", async () => {
    const response = await request(app.getHttpServer())
      .post("/qa/ask")
      .set("authorization", "Bearer token-b")
      .send({ ...validBody, configSnapshotId: CONFIG_SNAPSHOT_ID })
      .expect(403);
    const error = parseErrorEnvelope(response.body);
    expect(error.code).toBe("FORBIDDEN");
    expect(embedding.calls).toHaveLength(0);
    expect(persistence.outcomes).toHaveLength(0);
  });

  it("returns model errors as unified ERR-RESP with HTTP mapping (AC-23 / AC-31)", async () => {
    chatDelegate = new MockChatProvider([
      { error: Object.assign(new Error("upstream secret detail"), { status: 503 }) },
    ]);
    const unavailable = await request(app.getHttpServer())
      .post("/qa/ask")
      .set("authorization", "Bearer token-a")
      .send(validBody)
      .expect(503);
    const unavailableError = parseErrorEnvelope(unavailable.body);
    expect(unavailableError.code).toBe("MODEL_UNAVAILABLE");
    expect(unavailableError.retryable).toBe(true);
    expect(JSON.stringify(unavailable.body)).not.toContain("upstream secret detail");
    expect(persistence.outcomes).toHaveLength(0);
    expect(persistence.failureTraces).toHaveLength(1);

    persistence.failureTraces.length = 0;
    chatDelegate = new MockChatProvider([
      { error: Object.assign(new Error("rate"), { status: 429 }) },
    ]);
    const rateLimited = await request(app.getHttpServer())
      .post("/qa/ask")
      .set("authorization", "Bearer token-a")
      .send(validBody)
      .expect(429);
    expect(parseErrorEnvelope(rateLimited.body).code).toBe("RATE_LIMITED");
    expect(persistence.outcomes).toHaveLength(0);

    // 业务降级（非 answered）是 200 响应而不是系统错误，可与错误封套区分（AC-31）。
    chatDelegate = new MockChatProvider([
      { value: { answer: "", notCovered: true, citations: [] } },
    ]);
    const notCovered = await request(app.getHttpServer())
      .post("/qa/ask")
      .set("authorization", "Bearer token-a")
      .send(validBody)
      .expect(200);
    expect(notCovered.body.outcome).toBe("model_judged_not_covered");
    expect(notCovered.body.message).toBe("讲义未覆盖");
    expect(notCovered.body.code).toBeUndefined();
  });

  it("returns HANDOUT_NOT_SYNCED (409) when the handout version is not synced (AC-04)", async () => {
    handoutStatus.setStatus({
      synced: false,
      pendingIndexCount: 0,
      embeddingModelVersion: null,
      tokenizerVersion: null,
    });
    const response = await request(app.getHttpServer())
      .post("/qa/ask")
      .set("authorization", "Bearer token-a")
      .send(validBody)
      .expect(409);
    expect(parseErrorEnvelope(response.body).code).toBe("HANDOUT_NOT_SYNCED");
    expect(persistence.outcomes).toHaveLength(0);
  });

  it("rejects unauthenticated GET /qa/records with UNAUTHENTICATED and no persistence call", async () => {
    const response = await request(app.getHttpServer())
      .get("/qa/records")
      .query({ handoutVersionId: HANDOUT_ID })
      .expect(401);
    expect(parseErrorEnvelope(response.body).code).toBe("UNAUTHENTICATED");
    expect(persistence.listCalls).toHaveLength(0);
  });

  it.each([
    ["missing handoutVersionId", {}, "handoutVersionId"],
    ["limit above range", { handoutVersionId: HANDOUT_ID, limit: "101" }, "limit"],
    ["negative offset", { handoutVersionId: HANDOUT_ID, offset: "-1" }, "offset"],
  ])(
    "validates GET /qa/records query (%s) with field paths and no persistence call (AC-03)",
    async (_label, query, field) => {
      const response = await request(app.getHttpServer())
        .get("/qa/records")
        .set("authorization", "Bearer token-a")
        .query(query)
        .expect(400);
      expect(parseErrorEnvelope(response.body)).toMatchObject({
        code: "VALIDATION_ERROR",
        detail: { field },
      });
      expect(persistence.listCalls).toHaveLength(0);
    },
  );

  it("rejects unknown GET /qa/records query keys with VALIDATION_ERROR", async () => {
    const response = await request(app.getHttpServer())
      .get("/qa/records")
      .set("authorization", "Bearer token-a")
      .query({ handoutVersionId: HANDOUT_ID, source: "replay" })
      .expect(400);
    expect(parseErrorEnvelope(response.body)).toMatchObject({
      code: "VALIDATION_ERROR",
      detail: { field: "source" },
    });
    expect(persistence.listCalls).toHaveLength(0);
  });

  it("lists safe record projections for the request workspace with default paging (GET /qa/records)", async () => {
    const asked = await request(app.getHttpServer())
      .post("/qa/ask")
      .set("authorization", "Bearer token-a")
      .send(validBody)
      .expect(200);

    const response = await request(app.getHttpServer())
      .get("/qa/records")
      .set("authorization", "Bearer token-a")
      .query({ handoutVersionId: HANDOUT_ID })
      .expect(200);
    const body = qaRecordsResponseSchema.parse(response.body);
    expect(body.records).toHaveLength(1);
    expect(body.records[0]).toEqual({
      qaRecordId: asked.body.qaRecordId,
      createdAt: asked.body.createdAt,
      handoutVersionId: HANDOUT_ID,
      question: validBody.question,
      outcome: "answered",
      answer: asked.body.answer,
      citations: asked.body.citations,
      regeneratedCount: 0,
    });
    expect(persistence.listCalls.at(-1)).toMatchObject({
      ctx: { workspaceId: WORKSPACE_A },
      query: { handoutVersionId: HANDOUT_ID, limit: 20, offset: 0 },
    });

    const paged = await request(app.getHttpServer())
      .get("/qa/records")
      .set("authorization", "Bearer token-a")
      .query({ handoutVersionId: HANDOUT_ID, limit: "1", offset: "0" })
      .expect(200);
    expect(paged.body.records).toHaveLength(1);
    expect(persistence.listCalls.at(-1)?.query).toEqual({
      handoutVersionId: HANDOUT_ID,
      limit: 1,
      offset: 0,
    });

    const otherWorkspace = await request(app.getHttpServer())
      .get("/qa/records")
      .set("authorization", "Bearer token-b")
      .query({ handoutVersionId: HANDOUT_ID })
      .expect(200);
    expect(otherWorkspace.body).toEqual({ records: [] });
    expect(persistence.listCalls.at(-1)?.ctx.workspaceId).toBe(WORKSPACE_B);
  });
});
