import { describe, expect, it } from "vitest";

import {
  FORBIDDEN_SYNC_FIELDS,
  FORBIDDEN_SYNC_OBJECT_TYPES,
  P0_SUPPORTED_SYNC_OBJECT_TYPES,
  SYNC_MAX_CHUNKS_PER_BATCH,
  SYNC_MAX_EXPORT_BYTES,
  SYNC_MAX_OBJECT_JSON_BYTES,
  SYNC_MAX_OBJECT_TEXT_CHARS,
  SYNC_MAX_OBJECTS_PER_BATCH,
  SYNC_MAX_REQUEST_BYTES,
  SYNC_RECORDS_DEFAULT_LIMIT,
  SYNC_RECORDS_MAX_LIMIT,
  SYNC_REASON_CODES,
  SYNC_STATE_TRANSITIONS,
  SYNC_STATES,
  UPLOAD_DISCLOSURE,
  canTransitionSyncState,
  canonicalJson,
  buildSyncPayloadHashPreimage,
  findForbiddenSyncFieldPath,
  firstSyncValidationIssue,
  mapSyncValidationIssues,
  stringifySyncPayloadHashPreimage,
  indexStatusSchema,
  isForbiddenSyncFieldName,
  isForbiddenSyncObjectType,
  isP0SupportedSyncObjectType,
  normalizeSyncFieldName,
  syncBatchReceiptSchema,
  syncBatchRequestSchema,
  syncObjectSchema,
  syncObjectTypeSchema,
  syncReasonCodeSchema,
  syncRecordSchema,
  syncRecordsQuerySchema,
  syncStateSchema,
  syncStatusViewSchema,
  uploadDisclosureSchema,
  utf8ByteLength,
} from "../../src/index";
import { makeBinding, makeChunk } from "../chunk/fixtures";
import { makeSequence, makeTree } from "../structure/fixtures";

const IDS = {
  handoutId: "44444444-4444-4444-8444-444444444444",
  courseId: "55555555-5555-4555-8555-555555555555",
  handoutVersionId: "33333333-3333-4333-8333-333333333333",
  configSnapshotId: "66666666-6666-4666-8666-666666666666",
  requestId: "77777777-7777-4777-8777-777777777777",
  userId: "88888888-8888-4888-8888-888888888888",
  workspaceId: "22222222-2222-4222-8222-222222222222",
  qaRecordId: "99999999-9999-4999-8999-999999999999",
};

const CITATION = {
  claimId: "claim-1",
  claimText: "RRF 融合按名次求和",
  citationId: "chunk-001",
  quotedText: "RRF 融合公式为 Σ 1/(k + rank)",
  citedPage: 3,
  rationale: "片段给出融合公式",
  handoutVersionId: IDS.handoutVersionId,
  headingPath: ["第一章"],
  pageRange: { start: 3, end: 3 },
  chunkCharRange: { start: 0, end: 20 },
};

function handoutMetadataPayload(overrides: Record<string, unknown> = {}) {
  return {
    handoutId: IDS.handoutId,
    courseId: IDS.courseId,
    title: "数据结构第一章讲义",
    version: "1",
    generatedAt: "2027-01-02T00:00:00.000Z",
    ...overrides,
  };
}

function makeSyncTree() {
  const tree = makeTree();
  const rootId = IDS.handoutVersionId;
  return {
    ...tree,
    handoutVersionId: rootId,
    rootId,
    nodes: tree.nodes.map((node) =>
      node.parentId === tree.rootId ? { ...node, parentId: rootId } : node,
    ),
  };
}

function structureTreePayload() {
  return {
    structureTree: makeSyncTree(),
    structureContentHash: "a".repeat(64),
    structureVersion: 1,
  };
}

function chunksPayload() {
  return {
    chunks: [makeChunk({ handoutVersionId: IDS.handoutVersionId })],
    chunkingBinding: makeBinding({ handoutVersionId: IDS.handoutVersionId }),
  };
}

function qaRecordPayload() {
  return {
    workspaceId: IDS.workspaceId,
    handoutVersionId: IDS.handoutVersionId,
    configSnapshotId: IDS.configSnapshotId,
    requestId: IDS.requestId,
    userId: IDS.userId,
    question: "RRF 是什么？",
    source: "online",
    batchId: null,
    retrievalResult: [{ chunkId: "chunk-001", rank: 1, score: 0.92, channels: ["vector", "fts"] }],
    outcome: "answered",
    answer: "RRF 融合按两路名次求和。",
    citations: [CITATION],
    regeneratedCount: 0,
    generationCallCount: 1,
  };
}

function validationRecordPayload() {
  return {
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
  };
}

function makeBatch(objects: unknown[], extra: Record<string, unknown> = {}) {
  return {
    schemaVersion: "1",
    clientBatchKey: "batch-001",
    handoutVersionId: IDS.handoutVersionId,
    objects,
    ...extra,
  };
}

function issueMessages(input: unknown): string[] {
  const result = syncBatchRequestSchema.safeParse(input);
  expect(result.success).toBe(false);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe("sync object types and P0 handler scope", () => {
  it("excludes index_task_meta and sync_record from client object types", () => {
    expect(syncObjectTypeSchema.options).not.toContain("index_task_meta");
    expect(syncObjectTypeSchema.options).not.toContain("sync_record");
    expect(FORBIDDEN_SYNC_OBJECT_TYPES).toEqual(["index_task_meta", "sync_record"]);
    expect(isForbiddenSyncObjectType("index_task_meta")).toBe(true);
    expect(isForbiddenSyncObjectType("sync_record")).toBe(true);
    expect(isForbiddenSyncObjectType("chunks")).toBe(false);
  });

  it("keeps contract types for module 4/5/6 but marks only the six P0 handlers supported", () => {
    for (const type of [
      "dataset_version",
      "dataset_item",
      "gold_evidence",
      "annotation_record",
      "arbitration_record",
      "config_snapshot",
      "eval_batch",
      "eval_result",
      "eval_validation_record",
    ]) {
      expect(syncObjectTypeSchema.options).toContain(type);
      expect(isP0SupportedSyncObjectType(type)).toBe(false);
    }
    expect([...P0_SUPPORTED_SYNC_OBJECT_TYPES]).toEqual([
      "handout_metadata",
      "structure_tree",
      "normalized_paragraphs",
      "chunks",
      "qa_record",
      "validation_record",
    ]);
    for (const type of P0_SUPPORTED_SYNC_OBJECT_TYPES) {
      expect(isP0SupportedSyncObjectType(type)).toBe(true);
    }
  });
});

describe("sync payload schemas", () => {
  it("accepts every P0 payload object", () => {
    const objects = [
      { objectType: "handout_metadata", payload: handoutMetadataPayload() },
      { objectType: "structure_tree", payload: structureTreePayload() },
      {
        objectType: "normalized_paragraphs",
        payload: {
          normalizedParagraphSequence: makeSequence({ handoutVersionId: IDS.handoutVersionId }),
        },
      },
      { objectType: "chunks", payload: chunksPayload() },
      { objectType: "qa_record", payload: qaRecordPayload() },
      { objectType: "validation_record", payload: validationRecordPayload() },
    ];
    for (const object of objects) {
      expect(syncObjectSchema.parse(object)).toMatchObject({ objectType: object.objectType });
    }
    expect(syncBatchRequestSchema.parse(makeBatch(objects)).objects).toHaveLength(6);
  });

  it("accepts future object types with opaque payloads but rejects forbidden keys recursively", () => {
    expect(
      syncObjectSchema.parse({
        objectType: "eval_batch",
        payload: { batchId: "b-1", status: "queued" },
      }).objectType,
    ).toBe("eval_batch");

    const messages = issueMessages(
      makeBatch([
        {
          objectType: "dataset_version",
          payload: { versionId: "v-1", ACCESS_TOKEN: "never" },
        },
      ]),
    );
    expect(messages.some((message) => message.startsWith(SYNC_REASON_CODES.FORBIDDEN_FIELD))).toBe(
      true,
    );
  });

  it("rejects unknown and forbidden fields on strict P0 payloads", () => {
    expect(
      syncObjectSchema.safeParse({
        objectType: "handout_metadata",
        payload: { ...handoutMetadataPayload(), rawFile: "base64..." },
      }).success,
    ).toBe(false);

    const chunkWithEmbedding = { ...makeChunk(), embedding: [0.1, 0.2] };
    expect(
      syncObjectSchema.safeParse({
        objectType: "chunks",
        payload: {
          chunks: [chunkWithEmbedding],
          chunkingBinding: makeBinding({ handoutVersionId: IDS.handoutVersionId }),
        },
      }).success,
    ).toBe(false);
  });

  it("rejects index_task_meta and sync_record object types", () => {
    for (const objectType of ["index_task_meta", "sync_record"]) {
      expect(
        syncBatchRequestSchema.safeParse(
          makeBatch([{ objectType, payload: { reason: "initial" } }]),
        ).success,
      ).toBe(false);
    }
  });

  it("validates chunks consistency (handoutVersionId, unique chunkId)", () => {
    const mismatched = {
      chunks: [
        {
          ...makeChunk({ handoutVersionId: IDS.handoutVersionId }),
          handoutVersionId: "other-version",
        },
      ],
      chunkingBinding: makeBinding({ handoutVersionId: IDS.handoutVersionId }),
    };
    expect(syncObjectSchema.safeParse({ objectType: "chunks", payload: mismatched }).success).toBe(
      false,
    );

    const duplicate = {
      chunks: [
        makeChunk({ handoutVersionId: IDS.handoutVersionId }),
        makeChunk({ handoutVersionId: IDS.handoutVersionId }),
      ],
      chunkingBinding: makeBinding({ handoutVersionId: IDS.handoutVersionId }),
    };
    expect(syncObjectSchema.safeParse({ objectType: "chunks", payload: duplicate }).success).toBe(
      false,
    );
  });

  it("validates structure tree version consistency", () => {
    expect(
      syncObjectSchema.safeParse({
        objectType: "structure_tree",
        payload: { ...structureTreePayload(), structureVersion: 2 },
      }).success,
    ).toBe(false);
  });
});

describe("forbidden field denylist and normalization", () => {
  it("normalizes case, underscores and hyphens", () => {
    expect(normalizeSyncFieldName("Raw-File")).toBe("rawfile");
    expect(normalizeSyncFieldName("access_Token")).toBe("accesstoken");
    expect(isForbiddenSyncFieldName("API_KEY")).toBe(true);
    expect(isForbiddenSyncFieldName("API-Key")).toBe(true);
    expect(isForbiddenSyncFieldName("title")).toBe(false);
    expect(FORBIDDEN_SYNC_FIELDS).toContain("rawFile");
  });

  it("finds first forbidden path recursively", () => {
    expect(
      findForbiddenSyncFieldPath({ payload: { nested: [{ good: "ok", refresh_token: "x" }] } }),
    ).toBe("payload.nested.0.refresh_token");
    expect(findForbiddenSyncFieldPath({ payload: { title: "ok" } })).toBeNull();
  });
});

describe("batch request limits", () => {
  it("freezes the limit constants", () => {
    expect(SYNC_MAX_OBJECTS_PER_BATCH).toBe(500);
    expect(SYNC_MAX_CHUNKS_PER_BATCH).toBe(2000);
    expect(SYNC_MAX_OBJECT_TEXT_CHARS).toBe(200_000);
    expect(SYNC_MAX_OBJECT_JSON_BYTES).toBe(1024 * 1024);
    expect(SYNC_MAX_REQUEST_BYTES).toBe(16 * 1024 * 1024);
    expect(SYNC_MAX_EXPORT_BYTES).toBe(20 * 1024 * 1024);
    expect(SYNC_RECORDS_DEFAULT_LIMIT).toBe(20);
    expect(SYNC_RECORDS_MAX_LIMIT).toBe(100);
  });

  it("rejects empty objects and more than SYNC_MAX_OBJECTS_PER_BATCH objects", () => {
    expect(syncBatchRequestSchema.safeParse(makeBatch([])).success).toBe(false);
    const tooMany = Array.from({ length: SYNC_MAX_OBJECTS_PER_BATCH + 1 }, () => ({
      objectType: "handout_metadata",
      payload: handoutMetadataPayload(),
    }));
    const messages = issueMessages(makeBatch(tooMany));
    expect(
      messages.some((message) =>
        message.startsWith(`${SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED}: objects`),
      ),
    ).toBe(true);
  });

  it("rejects single-object text over SYNC_MAX_OBJECT_TEXT_CHARS", () => {
    const messages = issueMessages(
      makeBatch([
        {
          objectType: "dataset_version",
          payload: { note: "字".repeat(SYNC_MAX_OBJECT_TEXT_CHARS + 1) },
        },
      ]),
    );
    expect(
      messages.some((message) => message.startsWith(SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED)),
    ).toBe(true);
  });

  it("rejects single-object JSON over SYNC_MAX_OBJECT_JSON_BYTES", () => {
    const messages = issueMessages(
      makeBatch([
        {
          objectType: "dataset_version",
          payload: { blob: "a".repeat(SYNC_MAX_OBJECT_JSON_BYTES + 1) },
        },
      ]),
    );
    expect(
      messages.some((message) => message.includes(SYNC_MAX_OBJECT_JSON_BYTES.toString())),
    ).toBe(true);
  });

  it("rejects more than SYNC_MAX_CHUNKS_PER_BATCH chunks across the batch", () => {
    const chunks = Array.from({ length: SYNC_MAX_CHUNKS_PER_BATCH + 1 }, (_, index) => ({
      ...makeChunk({ handoutVersionId: IDS.handoutVersionId }),
      chunkId: `chk_${(index + 1).toString(16).padStart(16, "0")}`,
      orderIndex: index + 1,
    }));
    const messages = issueMessages(
      makeBatch([
        {
          objectType: "chunks",
          payload: {
            chunks,
            chunkingBinding: makeBinding({ handoutVersionId: IDS.handoutVersionId }),
          },
        },
      ]),
    );
    expect(messages.some((message) => message.includes("chunks exceed"))).toBe(true);
  });

  it("accepts reasonHint only as a hint and rejects unknown batch fields", () => {
    const parsed = syncBatchRequestSchema.parse(
      makeBatch([{ objectType: "handout_metadata", payload: handoutMetadataPayload() }], {
        reasonHint: "resync",
        displayMeta: { clientAppVersion: "0.1.0", syncStartedAt: "2027-01-02T00:00:00.000Z" },
      }),
    );
    expect(parsed.reasonHint).toBe("resync");
    expect(
      syncBatchRequestSchema.safeParse(
        makeBatch([{ objectType: "handout_metadata", payload: handoutMetadataPayload() }], {
          indexTaskMeta: { reason: "initial" },
        }),
      ).success,
    ).toBe(false);
  });
});

describe("raw batch audit (before Zod strips unknown keys)", () => {
  it("runs forbidden-field scanning on nested P0 payload unknown fields", () => {
    const tree = makeSyncTree();
    const nodes = tree.nodes.map((node, index) =>
      index === 0
        ? { ...node, bbox: { x: 0, y: 0 }, extra: { absolutePath: "/tmp/raw.pdf" } }
        : node,
    );
    const messages = issueMessages(
      makeBatch([
        {
          objectType: "structure_tree",
          payload: {
            structureTree: { ...tree, nodes },
            structureContentHash: "a".repeat(64),
            structureVersion: 1,
          },
        },
      ]),
    );
    const forbidden = messages.filter((message) =>
      message.startsWith(SYNC_REASON_CODES.FORBIDDEN_FIELD),
    );
    expect(forbidden.length).toBeGreaterThanOrEqual(2);
  });

  it("counts unknown nested payload fields toward object JSON size", () => {
    const tree = makeSyncTree();
    const nodes = tree.nodes.map((node, index) =>
      index === 0 ? { ...node, junk: "a".repeat(SYNC_MAX_OBJECT_JSON_BYTES + 1) } : node,
    );
    const messages = issueMessages(
      makeBatch([
        {
          objectType: "structure_tree",
          payload: {
            structureTree: { ...tree, nodes },
            structureContentHash: "a".repeat(64),
            structureVersion: 1,
          },
        },
      ]),
    );
    expect(
      messages.some((message) =>
        message.includes(`object JSON exceeds ${SYNC_MAX_OBJECT_JSON_BYTES}`),
      ),
    ).toBe(true);
  });

  it("rejects payloads whose handoutVersionId differs from the batch header", () => {
    const messages = issueMessages(
      makeBatch([
        {
          objectType: "structure_tree",
          payload: {
            structureTree: makeTree(),
            structureContentHash: "a".repeat(64),
            structureVersion: 1,
          },
        },
      ]),
    );
    expect(messages.some((message) => message.includes("handoutVersionId must equal"))).toBe(true);
  });
});

describe("payload hash preimage and canonical JSON (B-2)", () => {
  it("builds the preimage {schemaVersion, handoutVersionId, reasonHint?, objects} excluding clientBatchKey / displayMeta", () => {
    const batch = syncBatchRequestSchema.parse(
      makeBatch(
        [
          {
            objectType: "handout_metadata",
            payload: { handoutId: IDS.handoutId, title: "数据结构第一章讲义" },
          },
        ],
        { displayMeta: { clientAppVersion: "0.1.0" } },
      ),
    );
    const preimageA = buildSyncPayloadHashPreimage({
      schemaVersion: "1",
      handoutVersionId: IDS.handoutVersionId,
      objects: batch.objects,
    });
    expect(preimageA).not.toHaveProperty("clientBatchKey");
    expect(preimageA).not.toHaveProperty("displayMeta");
    expect(JSON.stringify(preimageA)).toBe(
      '{"schemaVersion":"1","handoutVersionId":"33333333-3333-4333-8333-333333333333","objects":[{"objectType":"handout_metadata","payload":{"handoutId":"44444444-4444-4444-8444-444444444444","title":"数据结构第一章讲义"}}]}',
    );
    const preimageJson = stringifySyncPayloadHashPreimage({
      schemaVersion: batch.schemaVersion,
      handoutVersionId: batch.handoutVersionId,
      reasonHint: batch.reasonHint,
      objects: batch.objects,
    });
    expect(preimageJson).toBe(
      '{"handoutVersionId":"33333333-3333-4333-8333-333333333333","objects":[{"objectType":"handout_metadata","payload":{"handoutId":"44444444-4444-4444-8444-444444444444","title":"数据结构第一章讲义"}}],"schemaVersion":"1"}',
    );
    // 消费方：sha256Hex(canonicalJson(preimage))；固定向量校验见 deterministic 包 canonical-parity 测试。
    expect(
      stringifySyncPayloadHashPreimage({
        schemaVersion: "1",
        handoutVersionId: IDS.handoutVersionId,
        reasonHint: "reindex",
        objects: batch.objects,
      }),
    ).not.toBe(preimageJson);
  });

  it("canonicalizes keys by Unicode code point order and measures UTF-8 bytes", () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(canonicalJson({ list: [3, 1, 2], skip: undefined })).toBe('{"list":[3,1,2]}');
    // U+FFFD (65533) < U+1F600 (128512) by code point; UTF-16 order would flip these.
    expect(canonicalJson({ "😀": 1, "�": 2 })).toBe('{"�":2,"😀":1}');
    expect(utf8ByteLength("汉字")).toBe(6);
  });
});

describe("batch cross-object consistency (B-3)", () => {
  it("rejects inconsistent structureVersion between structure_tree and chunks binding", () => {
    const tree = makeSyncTree();
    const treeV2 = { ...tree, structureVersion: 2 };
    const messages = issueMessages(
      makeBatch([
        {
          objectType: "structure_tree",
          payload: {
            structureTree: treeV2,
            structureContentHash: "a".repeat(64),
            structureVersion: 2,
          },
        },
        { objectType: "chunks", payload: chunksPayload() },
      ]),
    );
    expect(
      messages.some((message) => message.includes("structureVersion must be consistent")),
    ).toBe(true);
  });

  it("rejects structureContentHash mismatch between structure_tree and chunkingBinding", () => {
    const messages = issueMessages(
      makeBatch([
        {
          objectType: "structure_tree",
          payload: {
            structureTree: makeSyncTree(),
            structureContentHash: "a".repeat(64),
            structureVersion: 1,
          },
        },
        {
          objectType: "chunks",
          payload: {
            chunks: [makeChunk({ handoutVersionId: IDS.handoutVersionId })],
            chunkingBinding: makeBinding({
              handoutVersionId: IDS.handoutVersionId,
              structureContentHash: "b".repeat(64),
            }),
          },
        },
      ]),
    );
    expect(messages.some((message) => message.includes("structureContentHash must equal"))).toBe(
      true,
    );
  });

  it("rejects normalized paragraphs referencing nodes missing from the structure tree", () => {
    const sequence = makeSequence({ handoutVersionId: IDS.handoutVersionId });
    const paragraphs = sequence.paragraphs.map((paragraph, index) =>
      index === 0
        ? { ...paragraph, nodeId: "node-missing", paragraphId: "node-missing" }
        : paragraph,
    );
    const messages = issueMessages(
      makeBatch([
        { objectType: "structure_tree", payload: structureTreePayload() },
        {
          objectType: "normalized_paragraphs",
          payload: { normalizedParagraphSequence: { ...sequence, paragraphs } },
        },
      ]),
    );
    expect(messages.some((message) => message.includes("must exist in structureTree"))).toBe(true);
  });

  it("validates chunks orderIndex / prev-next links and budget via refineChunkSequence", () => {
    const chunk = makeChunk({ handoutVersionId: IDS.handoutVersionId });
    const messages = issueMessages(
      makeBatch([
        {
          objectType: "chunks",
          payload: {
            chunks: [
              { ...chunk, orderIndex: 2 },
              { ...chunk, chunkId: "chk_fedcba9876543210", orderIndex: 3 },
            ],
            chunkingBinding: makeBinding({ handoutVersionId: IDS.handoutVersionId }),
          },
        },
      ]),
    );
    expect(messages.some((message) => message.includes("orderIndex must be consecutive"))).toBe(
      true,
    );
    expect(messages.some((message) => message.includes("prevChunkId"))).toBe(true);
  });
});

describe("mapSyncValidationIssues (B-4)", () => {
  it("maps nested strict unknown keys to FORBIDDEN_FIELD with key path", () => {
    const tree = makeSyncTree();
    const nodes = tree.nodes.map((node, index) =>
      index === 1 ? { ...node, bbox: { x: 0 } } : node,
    );
    const result = syncBatchRequestSchema.safeParse(
      makeBatch([
        {
          objectType: "structure_tree",
          payload: {
            structureTree: { ...tree, nodes },
            structureContentHash: "a".repeat(64),
            structureVersion: 1,
          },
        },
      ]),
    );
    expect(result.success).toBe(false);
    const mapped = mapSyncValidationIssues(result.success ? { issues: [] } : result.error);
    expect(mapped).toContainEqual({
      reasonCode: SYNC_REASON_CODES.FORBIDDEN_FIELD,
      field: "objects.0.payload.structureTree.nodes.1.bbox",
    });
  });

  it("maps top-level strict unknown keys and raw denylist hits to FORBIDDEN_FIELD", () => {
    const strictResult = syncBatchRequestSchema.safeParse(
      makeBatch([
        { objectType: "handout_metadata", payload: { ...handoutMetadataPayload(), rawFile: "x" } },
      ]),
    );
    expect(strictResult.success).toBe(false);
    expect(
      mapSyncValidationIssues(strictResult.success ? { issues: [] } : strictResult.error),
    ).toContainEqual({
      reasonCode: SYNC_REASON_CODES.FORBIDDEN_FIELD,
      field: "objects.0.payload.rawFile",
    });

    const denylistResult = syncBatchRequestSchema.safeParse(
      makeBatch([
        { objectType: "dataset_version", payload: { versionId: "v", access_token: "t" } },
      ]),
    );
    expect(denylistResult.success).toBe(false);
    expect(
      mapSyncValidationIssues(denylistResult.success ? { issues: [] } : denylistResult.error),
    ).toContainEqual({
      reasonCode: SYNC_REASON_CODES.FORBIDDEN_FIELD,
      field: "objects.0.payload.access_token",
    });
  });

  it("maps limit issues and invalid object types structurally", () => {
    const limitResult = syncBatchRequestSchema.safeParse(
      makeBatch([
        {
          objectType: "dataset_version",
          payload: { note: "字".repeat(SYNC_MAX_OBJECT_TEXT_CHARS + 1) },
        },
      ]),
    );
    expect(limitResult.success).toBe(false);
    const firstLimit = firstSyncValidationIssue(
      limitResult.success ? { issues: [] } : limitResult.error,
    );
    expect(firstLimit.reasonCode).toBe(SYNC_REASON_CODES.SYNC_LIMIT_EXCEEDED);
    expect(firstLimit.field).toBe("objects.0.payload");

    const badType = syncBatchRequestSchema.safeParse(
      makeBatch([{ objectType: "index_task_meta", payload: { reason: "initial" } }]),
    );
    expect(badType.success).toBe(false);
    const firstBadType = firstSyncValidationIssue(badType.success ? { issues: [] } : badType.error);
    expect(firstBadType.reasonCode).toBe("VALIDATION_ERROR");
    expect(firstBadType.field).toBe("objects.0.objectType");
  });
});

describe("sync reason codes, state machine, receipts and records", () => {
  it("freezes SYNC_REASON_CODES values", () => {
    expect(Object.isFrozen(SYNC_REASON_CODES)).toBe(true);
    expect(Object.values(SYNC_REASON_CODES).toSorted()).toEqual(
      [
        "ANNOTATION_SEPARATION_VIOLATION",
        "BFF_CLIENT_HEADER_MISSING",
        "BFF_ORIGIN_REJECTED",
        "DISCLOSURE_NOT_ACKNOWLEDGED",
        "FORBIDDEN_FIELD",
        "IDEMPOTENCY_KEY_REUSED",
        "SYNC_DISABLED_LOCAL",
        "SYNC_DISABLED_SERVER",
        "SYNC_IN_PROGRESS",
        "SYNC_LIMIT_EXCEEDED",
        "SYNC_PAYLOAD_INCONSISTENT",
        "UNSUPPORTED_OBJECT_TYPE",
      ].toSorted(),
    );
    expect(syncReasonCodeSchema.parse("IDEMPOTENCY_KEY_REUSED")).toBe("IDEMPOTENCY_KEY_REUSED");
  });

  it("defines the sync state machine and transitions", () => {
    expect(syncStateSchema.options).toEqual([...SYNC_STATES]);
    expect(Object.isFrozen(SYNC_STATE_TRANSITIONS)).toBe(true);
    expect(SYNC_STATE_TRANSITIONS.not_synced).toEqual(["pending"]);
    expect(canTransitionSyncState("pending", "syncing")).toBe(true);
    expect(canTransitionSyncState("syncing", "synced")).toBe(true);
    expect(canTransitionSyncState("syncing", "failed")).toBe(true);
    expect(canTransitionSyncState("synced", "pending")).toBe(true);
    expect(canTransitionSyncState("synced", "stale")).toBe(true);
    expect(canTransitionSyncState("failed", "stale")).toBe(true);
    expect(canTransitionSyncState("synced", "failed")).toBe(false);
    expect(canTransitionSyncState("not_synced", "synced")).toBe(false);
    expect(canTransitionSyncState("stale", "synced")).toBe(false);
  });

  it("receipt has no status field (success-only) and rejects one", () => {
    const receipt = {
      syncRecordId: IDS.requestId,
      clientBatchKey: "batch-001",
      replayed: false,
      objectCounts: { handout_metadata: 1, chunks: 2 },
      pendingIndexCount: 2,
      indexTaskEnqueued: true,
      createdAt: "2027-01-02T00:00:00.000Z",
    };
    expect(syncBatchReceiptSchema.parse(receipt)).toEqual(receipt);
    expect(syncBatchReceiptSchema.safeParse({ ...receipt, status: "succeeded" }).success).toBe(
      false,
    );
    expect(
      syncBatchReceiptSchema.safeParse({ ...receipt, objectCounts: { unknown_type: 1 } }).success,
    ).toBe(false);
  });

  it("validates sync record projection, query defaults and status view", () => {
    const record = {
      id: IDS.requestId,
      clientBatchKey: "batch-001",
      handoutVersionId: IDS.handoutVersionId,
      status: "succeeded",
      errorCode: null,
      objectCounts: { chunks: 1 },
      pendingIndexCount: 1,
      indexTaskEnqueued: true,
      durationMs: 12,
      createdAt: "2027-01-02T00:00:00.000Z",
    };
    expect(syncRecordSchema.parse(record)).toEqual(record);
    expect(syncRecordSchema.safeParse({ ...record, status: "pending" }).success).toBe(false);
    expect(syncRecordSchema.safeParse({ ...record, errorCode: "NOT_A_CODE" }).success).toBe(false);
    expect(syncRecordSchema.safeParse({ ...record, objectType: "chunks" }).success).toBe(false);

    expect(syncRecordsQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(syncRecordsQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(syncRecordsQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(
      syncRecordsQuerySchema.parse({ limit: 20, handoutVersionId: IDS.handoutVersionId }),
    ).toEqual({
      limit: 20,
      handoutVersionId: IDS.handoutVersionId,
    });

    const view = {
      handoutVersionId: IDS.handoutVersionId,
      syncState: "synced",
      pendingObjectCount: 0,
      pendingIndexCount: 3,
      lastSyncedAt: "2027-01-02T00:00:00.000Z",
      indexStatus: "pendingIndex",
      embeddingModelVersion: "qwen3-embedding-8b",
      tokenizerVersion: "handout-fts-v1",
      lastErrorCode: null,
    };
    expect(syncStatusViewSchema.parse(view)).toEqual(view);
    expect(syncStatusViewSchema.safeParse({ ...view, syncState: "unknown" }).success).toBe(false);
    expect(syncStatusViewSchema.safeParse({ ...view, indexStatus: "unknown" }).success).toBe(false);
    expect(indexStatusSchema.options).toEqual(["absent", "pendingIndex", "ready", "failed"]);
  });

  it("exports a valid versioned upload disclosure covering all Q-11 object types", () => {
    expect(UPLOAD_DISCLOSURE.version).toBe("1");
    expect(uploadDisclosureSchema.parse(UPLOAD_DISCLOSURE)).toEqual(UPLOAD_DISCLOSURE);
    // NB-3：披露上传清单与 P0 可接收范围一致（6 类）；后续处理器接入时同步扩展
    expect(UPLOAD_DISCLOSURE.upload).toEqual([...P0_SUPPORTED_SYNC_OBJECT_TYPES]);
    expect(UPLOAD_DISCLOSURE.doNotUpload).toEqual(
      expect.arrayContaining([
        "原始讲义文件本体",
        "原始版面 / 坐标",
        "解析临时文件",
        "客户端向量",
        "密钥",
      ]),
    );
    expect(Object.isFrozen(UPLOAD_DISCLOSURE)).toBe(true);
    expect(Object.isFrozen(UPLOAD_DISCLOSURE.upload)).toBe(true);
    expect(Object.isFrozen(UPLOAD_DISCLOSURE.doNotUpload)).toBe(true);
    expect(uploadDisclosureSchema.safeParse({ ...UPLOAD_DISCLOSURE, version: "2" }).success).toBe(
      false,
    );
  });
});
