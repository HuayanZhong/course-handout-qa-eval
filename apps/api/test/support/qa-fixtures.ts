import { randomUUID } from "node:crypto";

import {
  bizTraceCreateSchema,
  bizTraceSchema,
  qaRecordCreateSchema,
  qaRecordRowSchema,
  validationRecordCreateSchema,
  validationRecordSchema,
  type BizTrace,
  type QaRecord,
  type QaRecordRow,
  type QaRecordsQuery,
  type ValidationRecord,
} from "@handout/contracts";
import {
  DEFAULT_EMBEDDING_MODEL_VERSION,
  DEFAULT_TOKENIZER_VERSION,
  buildDefaultConfigSnapshot,
} from "@handout/deterministic";

import type { RequestContext } from "../../src/access/request-context";
import { projectQaRecord } from "../../src/database/qa-record.repository";
import type {
  FailureTraceInput,
  QaOutcomeQaRecordInput,
  QaOutcomeTraceInput,
  QaOutcomeValidationInput,
  QaPersistenceContext,
} from "../../src/database/qa-persistence.service";
import {
  MockChatProvider,
  MockEmbeddingProvider,
  MockQueryRewriteProvider,
  MockRerankProvider,
  deterministicEmbedding,
} from "../../src/model/mock-providers";
import type {
  ChatProvider,
  EmbeddingProvider,
  QueryRewriteProvider,
  RerankProvider,
} from "../../src/model/provider.types";
import { createModelAttemptCounters } from "../../src/modules/model-attempts";
import type {
  ConfigSnapshotPort,
  ConfigSnapshotRecord,
  HandoutIndexStatus,
  HandoutStatusPort,
  QaPersistencePort,
} from "../../src/modules/qa/qa.ports";
import { QaService } from "../../src/modules/qa/qa.service";
import type {
  FtsCandidateInput,
  FindChunksInput,
  RetrievalChunkRecord,
  RetrievalDataSourcePort,
  RetrievalRpcHit,
  VectorCandidateInput,
} from "../../src/modules/retrieval/retrieval.ports";
import { RetrievalService } from "../../src/modules/retrieval/retrieval.service";

export const USER_ID = "11111111-1111-4111-8111-111111111111";
export const WORKSPACE_A = "aaaaaaaa-0000-4000-8000-000000000001";
export const WORKSPACE_B = "bbbbbbbb-0000-4000-8000-000000000002";
export const HANDOUT_ID = "dddddddd-0000-4000-8000-000000000004";
export const CONFIG_SNAPSHOT_ID = "cccccccc-0000-4000-8000-000000000003";
export const REQUEST_ID = "eeeeeeee-0000-4000-8000-000000000005";

export function makeCtx(overrides: Partial<RequestContext> = {}): RequestContext {
  const workspaceId = overrides.workspaceId ?? WORKSPACE_A;
  return {
    requestId: REQUEST_ID,
    userId: USER_ID,
    workspaceId,
    workspaceIds: [workspaceId],
    roles: ["teacher"],
    claims: { sub: USER_ID, workspace_ids: [workspaceId] },
    ...overrides,
  };
}

export const CHUNK_A: RetrievalChunkRecord = {
  chunkId: "chunk-a",
  text: "进程调度采用时间片轮转算法。",
  headingPath: ["第3章 进程管理", "3.2 调度算法"],
  pageStart: 12,
  pageEnd: 12,
  charStart: 100,
  charEnd: 114,
  pageSpans: [{ page: 12, charStart: 0, charEnd: 14 }],
  chapterId: "ch-3",
  sectionId: "sec-3-2",
  subsectionId: "sub-3-2-1",
};

export const CHUNK_A2: RetrievalChunkRecord = {
  chunkId: "chunk-a2",
  text: "先来先服务调度算法按进程到达顺序执行。",
  headingPath: ["第3章 进程管理", "3.2 调度算法"],
  pageStart: 13,
  pageEnd: 13,
  charStart: 120,
  charEnd: 139,
  pageSpans: [{ page: 13, charStart: 0, charEnd: 19 }],
  chapterId: "ch-3",
  sectionId: "sec-3-2",
  subsectionId: "sub-3-2-1",
};

export const CHUNK_B: RetrievalChunkRecord = {
  chunkId: "chunk-b",
  text: "内存管理采用分页机制。",
  headingPath: ["第4章 内存管理", "4.1 分页"],
  pageStart: 20,
  pageEnd: 21,
  charStart: 200,
  charEnd: 211,
  pageSpans: [
    { page: 20, charStart: 0, charEnd: 6 },
    { page: 21, charStart: 6, charEnd: 11 },
  ],
  chapterId: "ch-4",
  sectionId: "sec-4-1",
  subsectionId: "sub-4-1-1",
};

export const CHUNK_C: RetrievalChunkRecord = {
  chunkId: "chunk-c",
  text: "死锁的四个必要条件是互斥、占有并等待、非抢占和循环等待。",
  headingPath: ["第5章 死锁", "5.1 必要条件"],
  pageStart: 30,
  pageEnd: 30,
  charStart: 300,
  charEnd: 328,
  pageSpans: [{ page: 30, charStart: 0, charEnd: 28 }],
  chapterId: "ch-5",
  sectionId: "sec-5-1",
  subsectionId: "sub-5-1-1",
};

export const CHUNK_D: RetrievalChunkRecord = {
  chunkId: "chunk-d",
  text: "文件的物理结构包括连续分配、链接分配和索引分配。",
  headingPath: ["第6章 文件系统", "6.2 物理结构"],
  pageStart: 40,
  pageEnd: 40,
  charStart: 400,
  charEnd: 424,
  pageSpans: [{ page: 40, charStart: 0, charEnd: 24 }],
  chapterId: "ch-6",
  sectionId: "sec-6-2",
  subsectionId: "sub-6-2-1",
};

export const CHUNK_E: RetrievalChunkRecord = {
  chunkId: "chunk-e",
  text: "不属于最终回答的额外片段。",
  headingPath: ["第6章 文件系统", "6.3 其他"],
  pageStart: 41,
  pageEnd: 41,
  charStart: 430,
  charEnd: 443,
  pageSpans: [{ page: 41, charStart: 0, charEnd: 13 }],
  chapterId: "ch-6",
  sectionId: "sec-6-3",
  subsectionId: "sub-6-3-1",
};

export const ALL_CHUNKS: RetrievalChunkRecord[] = [
  CHUNK_A,
  CHUNK_A2,
  CHUNK_B,
  CHUNK_C,
  CHUNK_D,
  CHUNK_E,
];

export class FixtureRetrievalDataSource implements RetrievalDataSourcePort {
  readonly vectorCalls: VectorCandidateInput[] = [];
  readonly ftsCalls: FtsCandidateInput[] = [];
  readonly findCalls: FindChunksInput[] = [];
  vectorHits: readonly RetrievalRpcHit[] = [];
  ftsHits: readonly RetrievalRpcHit[] = [];
  chunks = new Map<string, RetrievalChunkRecord>(ALL_CHUNKS.map((chunk) => [chunk.chunkId, chunk]));

  setVectorHits(hits: readonly RetrievalRpcHit[]): this {
    this.vectorHits = hits;
    return this;
  }

  setFtsHits(hits: readonly RetrievalRpcHit[]): this {
    this.ftsHits = hits;
    return this;
  }

  async matchChunksVector(
    _ctx: RequestContext,
    input: VectorCandidateInput,
  ): Promise<RetrievalRpcHit[]> {
    this.vectorCalls.push(input);
    return this.vectorHits.map((hit) => ({ ...hit }));
  }

  async matchChunksFts(_ctx: RequestContext, input: FtsCandidateInput): Promise<RetrievalRpcHit[]> {
    this.ftsCalls.push(input);
    return this.ftsHits.map((hit) => ({ ...hit }));
  }

  async findChunks(_ctx: RequestContext, input: FindChunksInput): Promise<RetrievalChunkRecord[]> {
    this.findCalls.push(input);
    const records: RetrievalChunkRecord[] = [];
    for (const chunkId of input.chunkIds) {
      const record = this.chunks.get(chunkId);
      if (record !== undefined) {
        records.push(record);
      }
    }
    return records;
  }
}

export class InMemoryQaPersistence implements QaPersistencePort {
  readonly outcomes: {
    ctx: QaPersistenceContext;
    qaRecord: QaRecordRow;
    validationRecord: ValidationRecord;
    trace: BizTrace;
    rawTracePayload: Record<string, unknown>;
  }[] = [];
  readonly failureTraces: BizTrace[] = [];
  readonly failureTracePayloads: Record<string, unknown>[] = [];
  readonly listCalls: { ctx: QaPersistenceContext; query: QaRecordsQuery }[] = [];

  async listOnlineRecords(ctx: QaPersistenceContext, query: QaRecordsQuery): Promise<QaRecord[]> {
    this.listCalls.push({ ctx, query });
    const rows = this.outcomes
      .map((outcome) => outcome.qaRecord)
      .filter(
        (record) =>
          record.workspaceId === ctx.workspaceId &&
          record.handoutVersionId === query.handoutVersionId &&
          record.source === "online" &&
          record.batchId === null,
      )
      .toSorted(
        (a, b) =>
          Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
          (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
      );
    return rows.slice(query.offset, query.offset + query.limit).map(projectQaRecord);
  }

  async saveOutcome(
    ctx: QaPersistenceContext,
    input: {
      qaRecord: QaOutcomeQaRecordInput;
      validationRecord: QaOutcomeValidationInput;
      trace: QaOutcomeTraceInput;
    },
  ): Promise<{ qaRecord: QaRecordRow; validationRecord: ValidationRecord; trace: BizTrace }> {
    if (
      input.qaRecord.outcome !== input.validationRecord.outcome ||
      input.qaRecord.regeneratedCount !== input.validationRecord.regeneratedCount ||
      input.qaRecord.generationCallCount !== input.validationRecord.generationCallCount
    ) {
      throw new Error("qa_record and validation_record outcome metadata mismatch");
    }
    const qaCreate = qaRecordCreateSchema.parse({
      ...input.qaRecord,
      workspaceId: ctx.workspaceId,
      requestId: ctx.requestId,
      userId: ctx.userId,
    });
    const qaRecord = qaRecordRowSchema.parse({
      id: randomUUID(),
      createdAt: "2027-01-02T00:00:00.000Z",
      ...qaCreate,
    });
    const validationCreate = validationRecordCreateSchema.parse({
      ...input.validationRecord,
      workspaceId: ctx.workspaceId,
      qaRecordId: qaRecord.id,
    });
    const validationRecord = validationRecordSchema.parse({
      id: randomUUID(),
      createdAt: "2027-01-02T00:00:00.000Z",
      ...validationCreate,
    });
    const traceCreate = bizTraceCreateSchema.parse({
      ...input.trace,
      workspaceId: ctx.workspaceId,
      requestId: ctx.requestId,
      userId: ctx.userId,
      qaRecordId: qaRecord.id,
    });
    const trace = bizTraceSchema.parse({
      id: randomUUID(),
      createdAt: "2027-01-02T00:00:00.000Z",
      ...traceCreate,
    });
    this.outcomes.push({
      ctx,
      qaRecord,
      validationRecord,
      trace,
      rawTracePayload: input.trace.payload,
    });
    return { qaRecord, validationRecord, trace };
  }

  async saveFailureTrace(ctx: QaPersistenceContext, input: FailureTraceInput): Promise<BizTrace> {
    const payload = input.payload;
    const traceCreate = bizTraceCreateSchema.parse({
      ...input,
      workspaceId: ctx.workspaceId,
      requestId: ctx.requestId,
      userId: ctx.userId,
      qaRecordId: null,
    });
    const trace = bizTraceSchema.parse({
      id: randomUUID(),
      createdAt: "2027-01-02T00:00:00.000Z",
      ...traceCreate,
    });
    this.failureTraces.push(trace);
    this.failureTracePayloads.push(payload);
    return trace;
  }
}

export class FixtureConfigSnapshotProvider implements ConfigSnapshotPort {
  readonly byId = new Map<string, ConfigSnapshotRecord>();
  effective: ConfigSnapshotRecord | null = null;
  readonly explicitLookups: string[] = [];

  setEffective(
    overrides: {
      retrieval?: Record<string, unknown>;
      qa?: Record<string, unknown>;
    } = {},
    options: { id?: string; workspaceId?: string } = {},
  ): ConfigSnapshotRecord {
    const id = options.id ?? CONFIG_SNAPSHOT_ID;
    const workspaceId = options.workspaceId ?? WORKSPACE_A;
    const snapshot = buildDefaultConfigSnapshot(overrides);
    const record: ConfigSnapshotRecord = {
      id,
      workspaceId,
      retrieval: snapshot.retrieval,
      qa: snapshot.qa,
    };
    this.effective = record;
    this.byId.set(id, record);
    return record;
  }

  async findEffective(_ctx: RequestContext): Promise<ConfigSnapshotRecord | null> {
    return this.effective;
  }

  async findById(
    _ctx: RequestContext,
    configSnapshotId: string,
  ): Promise<ConfigSnapshotRecord | null> {
    this.explicitLookups.push(configSnapshotId);
    return this.byId.get(configSnapshotId) ?? null;
  }
}

export class FixtureHandoutStatusProvider implements HandoutStatusPort {
  status: HandoutIndexStatus | null = {
    synced: true,
    pendingIndexCount: 0,
    embeddingModelVersion: DEFAULT_EMBEDDING_MODEL_VERSION,
    tokenizerVersion: DEFAULT_TOKENIZER_VERSION,
  };
  readonly calls: { workspaceId: string; handoutVersionId: string }[] = [];

  setStatus(status: HandoutIndexStatus | null): this {
    this.status = status;
    return this;
  }

  async getHandoutIndexStatus(
    ctx: RequestContext,
    handoutVersionId: string,
  ): Promise<HandoutIndexStatus | null> {
    this.calls.push({ workspaceId: ctx.workspaceId, handoutVersionId });
    return this.status;
  }
}

export interface QaHarnessOptions {
  chunks?: RetrievalChunkRecord[];
  vectorHits?: readonly RetrievalRpcHit[];
  ftsHits?: readonly RetrievalRpcHit[];
  embedding?: MockEmbeddingProvider;
  rerank?: MockRerankProvider;
  chat?: MockChatProvider;
  queryRewrite?: MockQueryRewriteProvider;
  snapshot?: {
    retrieval?: Record<string, unknown>;
    qa?: Record<string, unknown>;
  };
  snapshotId?: string;
  workspaceId?: string;
  handoutStatus?: HandoutIndexStatus | null;
}

export interface QaHarness {
  service: QaService;
  retrieval: RetrievalService;
  dataSource: FixtureRetrievalDataSource;
  persistence: InMemoryQaPersistence;
  configSnapshots: FixtureConfigSnapshotProvider;
  handoutStatus: FixtureHandoutStatusProvider;
  embedding: MockEmbeddingProvider;
  rerank: MockRerankProvider;
  chat: MockChatProvider;
  queryRewrite: MockQueryRewriteProvider;
  counters: ReturnType<typeof createModelAttemptCounters>;
}

export function createHarness(options: QaHarnessOptions = {}): QaHarness {
  const dataSource = new FixtureRetrievalDataSource();
  if (options.chunks !== undefined) {
    dataSource.chunks = new Map(options.chunks.map((chunk) => [chunk.chunkId, chunk]));
  }
  if (options.vectorHits !== undefined) {
    dataSource.setVectorHits(options.vectorHits);
  }
  if (options.ftsHits !== undefined) {
    dataSource.setFtsHits(options.ftsHits);
  }
  const persistence = new InMemoryQaPersistence();
  const configSnapshots = new FixtureConfigSnapshotProvider();
  configSnapshots.setEffective(options.snapshot ?? {}, {
    id: options.snapshotId ?? CONFIG_SNAPSHOT_ID,
    workspaceId: options.workspaceId ?? WORKSPACE_A,
  });
  const handoutStatus = new FixtureHandoutStatusProvider();
  if (options.handoutStatus !== undefined) {
    handoutStatus.setStatus(options.handoutStatus);
  }
  const embedding =
    options.embedding ?? new MockEmbeddingProvider([], (text) => deterministicEmbedding(text));
  const rerank = options.rerank ?? new MockRerankProvider();
  const chat = options.chat ?? new MockChatProvider();
  const queryRewrite = options.queryRewrite ?? new MockQueryRewriteProvider();
  const counters = createModelAttemptCounters();
  const retrieval = new RetrievalService(
    dataSource,
    embedding as EmbeddingProvider,
    rerank as RerankProvider,
    queryRewrite as QueryRewriteProvider,
  );
  const service = new QaService(
    retrieval,
    configSnapshots,
    handoutStatus,
    persistence,
    chat as ChatProvider,
  );
  return {
    service,
    retrieval,
    dataSource,
    persistence,
    configSnapshots,
    handoutStatus,
    embedding,
    rerank,
    chat,
    queryRewrite,
    counters,
  };
}

export interface RawModelCitation {
  claimText: string;
  citationId: string;
  quotedText: string;
  citedPage: number;
  rationale: string;
}

export function makeRawOutput(input: {
  answer?: string;
  notCovered?: boolean;
  citations: RawModelCitation[];
}): Record<string, unknown> {
  return {
    answer: input.answer ?? "进程调度采用时间片轮转算法。",
    notCovered: input.notCovered ?? false,
    citations: input.citations,
  };
}

export const GOOD_CITATION_A: RawModelCitation = {
  claimText: "进程调度采用时间片轮转算法",
  citationId: "chunk-a",
  quotedText: "时间片轮转算法",
  citedPage: 12,
  rationale: "片段直接给出时间片轮转算法",
};

export const GOOD_CITATION_B: RawModelCitation = {
  claimText: "内存管理采用分页机制",
  citationId: "chunk-b",
  quotedText: "分页机制",
  citedPage: 21,
  rationale: "片段直接给出分页机制",
};

export const BAD_PAGE_CITATION_B: RawModelCitation = {
  ...GOOD_CITATION_B,
  citedPage: 20,
};

export function defaultAskRequest(
  overrides: Partial<{ handoutVersionId: string; question: string; configSnapshotId: string }> = {},
) {
  return {
    handoutVersionId: HANDOUT_ID,
    question: "进程调度有哪些算法？",
    ...overrides,
  };
}
