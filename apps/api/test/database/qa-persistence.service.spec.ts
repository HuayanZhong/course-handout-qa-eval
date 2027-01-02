import { describe, expect, it } from "vitest";

import type { RequestContext } from "../../src/access/request-context";
import { BizTraceRepository } from "../../src/database/biz-trace.repository";
import { QaPersistenceService } from "../../src/database/qa-persistence.service";
import { QaRecordRepository } from "../../src/database/qa-record.repository";
import type {
  RlsContext,
  RlsTransaction,
  RlsTransactionRunner,
  RowData,
} from "../../src/database/rls-transaction";
import { ValidationRecordRepository } from "../../src/database/validation-record.repository";

const IDS = {
  recordId: "11111111-1111-4111-8111-111111111111",
  workspaceId: "22222222-2222-4222-8222-222222222222",
  handoutVersionId: "33333333-3333-4333-8333-333333333333",
  configSnapshotId: "44444444-4444-4444-8444-444444444444",
  requestId: "55555555-5555-4555-8555-555555555555",
  userId: "66666666-6666-4666-8666-666666666666",
  validationId: "77777777-7777-4777-8777-777777777777",
  traceId: "88888888-8888-4888-8888-888888888888",
};

const CONTEXT: RequestContext = {
  requestId: IDS.requestId,
  userId: IDS.userId,
  workspaceId: IDS.workspaceId,
  workspaceIds: [IDS.workspaceId],
  roles: ["teacher"],
  claims: { sub: IDS.userId, workspace_ids: [IDS.workspaceId] },
};

const citation = {
  claimId: "claim-1",
  claimText: "RRF 融合按名次求和",
  citationId: "chunk-001",
  quotedText: "合成片段原文",
  citedPage: 3,
  rationale: "合成依据说明",
  handoutVersionId: IDS.handoutVersionId,
  headingPath: ["第一章"],
  pageRange: { start: 3, end: 3 },
  chunkCharRange: { start: 0, end: 8 },
};

function qaRow(): RowData {
  return {
    id: IDS.recordId,
    workspace_id: IDS.workspaceId,
    handout_version_id: IDS.handoutVersionId,
    config_snapshot_id: IDS.configSnapshotId,
    request_id: IDS.requestId,
    user_id: IDS.userId,
    question: "合成问题",
    source: "online",
    batch_id: null,
    retrieval_result: [],
    outcome: "answered",
    answer: "合成回答",
    citations: [citation],
    regenerated_count: 0,
    generation_call_count: 1,
    created_at: "2027-01-02T00:00:00.000Z",
  };
}

function validationRow(): RowData {
  return {
    id: IDS.validationId,
    workspace_id: IDS.workspaceId,
    qa_record_id: IDS.recordId,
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
}

function traceRow(): RowData {
  return {
    id: IDS.traceId,
    request_id: IDS.requestId,
    workspace_id: IDS.workspaceId,
    user_id: IDS.userId,
    qa_record_id: IDS.recordId,
    handout_version_id: IDS.handoutVersionId,
    config_snapshot_id: IDS.configSnapshotId,
    error_code: null,
    duration_ms: 20,
    payload: { outcome: "answered" },
    created_at: "2027-01-02T00:00:00.000Z",
  };
}

function createHarness(options?: { lookupEmpty?: boolean }) {
  const calls: { text: string; values: readonly unknown[] | undefined }[] = [];
  let runs = 0;
  let lastContext: RlsContext | undefined;
  const tx: RlsTransaction = {
    query: async (text, values) => {
      calls.push({ text, values });
      if (options?.lookupEmpty) {
        return { rows: [], rowCount: 0 };
      }
      if (text.includes("insert into public.qa_record")) {
        return { rows: [qaRow()], rowCount: 1 };
      }
      if (text.includes("insert into public.validation_record")) {
        return { rows: [validationRow()], rowCount: 1 };
      }
      if (text.includes("insert into public.biz_trace")) {
        const row = traceRow();
        row.user_id = values?.[2] ?? null;
        row.qa_record_id = values?.[3] ?? null;
        row.error_code = values?.[6] ?? null;
        row.payload = JSON.parse(String(values?.[8]));
        return { rows: [row], rowCount: 1 };
      }
      if (text.includes("from public.qa_record")) {
        return { rows: [qaRow()], rowCount: 1 };
      }
      if (text.includes("from public.validation_record")) {
        return { rows: [validationRow()], rowCount: 1 };
      }
      if (text.includes("from public.biz_trace")) {
        return { rows: [traceRow()], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const runner: RlsTransactionRunner = {
    run: async (ctx, work) => {
      runs += 1;
      lastContext = ctx;
      return work(tx);
    },
  };
  const service = new QaPersistenceService(
    runner,
    new QaRecordRepository(),
    new ValidationRecordRepository(),
    new BizTraceRepository(),
  );
  return {
    service,
    calls,
    get runs() {
      return runs;
    },
    get lastContext() {
      return lastContext;
    },
  };
}

describe("QaPersistenceService", () => {
  it("writes qa_record + validation_record + biz_trace in one RLS transaction using context identity", async () => {
    const harness = createHarness();
    const saved = await harness.service.saveOutcome(CONTEXT, {
      qaRecord: {
        handoutVersionId: IDS.handoutVersionId,
        configSnapshotId: IDS.configSnapshotId,
        question: "合成问题",
        source: "online",
        batchId: null,
        retrievalResult: [],
        outcome: "answered",
        answer: "合成回答",
        citations: [citation],
        regeneratedCount: 0,
        generationCallCount: 1,
      },
      validationRecord: {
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
      },
      trace: {
        handoutVersionId: IDS.handoutVersionId,
        configSnapshotId: IDS.configSnapshotId,
        errorCode: null,
        durationMs: 20,
        payload: { outcome: "answered" },
      },
    });

    expect(harness.runs).toBe(1);
    expect(harness.lastContext).toBe(CONTEXT);
    expect(harness.calls.map((call) => call.text.split("(")[0]?.trim())).toEqual([
      "insert into public.qa_record",
      "insert into public.validation_record",
      "insert into public.biz_trace",
    ]);
    expect(harness.calls[0]?.values?.[0]).toBe(IDS.workspaceId);
    expect(harness.calls[0]?.values?.[3]).toBe(IDS.requestId);
    expect(harness.calls[0]?.values?.[4]).toBe(IDS.userId);
    expect(harness.calls[1]?.values?.[1]).toBe(IDS.recordId);
    expect(harness.calls[2]?.values?.[3]).toBe(IDS.recordId);
    expect(saved.qaRecord.id).toBe(IDS.recordId);
    expect(saved.validationRecord.qaRecordId).toBe(IDS.recordId);
    expect(saved.trace.qaRecordId).toBe(IDS.recordId);
  });

  it("writes only a failure trace for model / precheck failures", async () => {
    const harness = createHarness();
    const trace = await harness.service.saveFailureTrace(CONTEXT, {
      handoutVersionId: IDS.handoutVersionId,
      configSnapshotId: null,
      errorCode: "MODEL_TIMEOUT",
      durationMs: 60000,
      payload: { stage: "generation", errorCode: "MODEL_TIMEOUT" },
    });

    expect(harness.runs).toBe(1);
    expect(harness.calls).toHaveLength(1);
    expect(harness.calls[0]?.text).toContain("insert into public.biz_trace");
    expect(harness.calls[0]?.values?.[0]).toBe(IDS.requestId);
    expect(harness.calls[0]?.values?.[1]).toBe(IDS.workspaceId);
    expect(harness.calls[0]?.values?.[2]).toBe(IDS.userId);
    expect(harness.calls[0]?.values?.[3]).toBeNull();
    expect(harness.calls[0]?.values?.[6]).toBe("MODEL_TIMEOUT");
    expect(trace.errorCode).toBe("MODEL_TIMEOUT");
    expect(trace.qaRecordId).toBeNull();
  });

  it("looks up qa_record, validation_record and trace by requestId scoped to workspace", async () => {
    const harness = createHarness();
    const lookup = await harness.service.findByRequestId(CONTEXT, IDS.requestId);
    expect(lookup.qaRecord?.id).toBe(IDS.recordId);
    expect(lookup.validationRecord?.qaRecordId).toBe(IDS.recordId);
    expect(lookup.trace?.requestId).toBe(IDS.requestId);
    expect(harness.calls.every((call) => call.text.includes("workspace_id = $1"))).toBe(true);
    expect(harness.calls[0]?.values).toEqual([IDS.workspaceId, IDS.requestId]);
  });

  it("rejects mismatched qa_record / validation_record outcome metadata before writing", async () => {
    const harness = createHarness();
    await expect(
      harness.service.saveOutcome(CONTEXT, {
        qaRecord: {
          handoutVersionId: IDS.handoutVersionId,
          configSnapshotId: IDS.configSnapshotId,
          question: "合成问题",
          source: "online",
          batchId: null,
          retrievalResult: [],
          outcome: "answered",
          answer: "合成回答",
          citations: [citation],
          regeneratedCount: 0,
          generationCallCount: 1,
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
          handoutVersionId: IDS.handoutVersionId,
          configSnapshotId: IDS.configSnapshotId,
          errorCode: null,
          durationMs: 20,
          payload: { outcome: "answered" },
        },
      }),
    ).rejects.toThrow("outcome metadata mismatch");
    expect(harness.runs).toBe(0);
  });

  it("returns empty lookup for a malformed requestId without opening a transaction", async () => {
    const harness = createHarness();
    const lookup = await harness.service.findByRequestId(CONTEXT, "not-a-uuid");
    expect(lookup).toEqual({ qaRecord: null, validationRecord: null, trace: null });
    expect(harness.runs).toBe(0);
  });

  it("returns null entries when no records exist for the requestId", async () => {
    const harness = createHarness({ lookupEmpty: true });
    const lookup = await harness.service.findByRequestId(CONTEXT, IDS.requestId);
    expect(lookup).toEqual({ qaRecord: null, validationRecord: null, trace: null });
    expect(harness.calls).toHaveLength(2);
  });

  it("lists online records in a request-scoped RLS transaction with workspace and paging params", async () => {
    const harness = createHarness();
    const records = await harness.service.listOnlineRecords(CONTEXT, {
      handoutVersionId: IDS.handoutVersionId,
      limit: 10,
      offset: 20,
    });

    expect(harness.runs).toBe(1);
    expect(harness.lastContext).toBe(CONTEXT);
    expect(harness.calls).toHaveLength(1);
    expect(harness.calls[0]?.text).toContain("from public.qa_record");
    expect(harness.calls[0]?.values).toEqual([IDS.workspaceId, IDS.handoutVersionId, 10, 20]);
    expect(records).toHaveLength(1);
    expect(records[0]?.qaRecordId).toBe(IDS.recordId);
    expect(records[0]?.handoutVersionId).toBe(IDS.handoutVersionId);
    expect("workspaceId" in (records[0] as object)).toBe(false);
    expect("userId" in (records[0] as object)).toBe(false);
    expect("retrievalResult" in (records[0] as object)).toBe(false);
  });
});
