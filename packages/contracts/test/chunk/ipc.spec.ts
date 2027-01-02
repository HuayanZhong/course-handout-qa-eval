/* oxlint-disable vitest/expect-expect -- 断言经 expectInvalid / expectValid 辅助函数执行（校验失败即抛错） */
import { describe, expect, it } from "vitest";

import { CHUNK_BOUNDARY_UNATTACHED, chunkingFileSchema } from "../../src/index";
import {
  CHUNK_IPC_CHANNELS,
  IPC_CHANNELS,
  chunkCancelInputSchema,
  chunkCancelResponseSchema,
  chunkGetResultInputSchema,
  chunkGetResultResponseSchema,
  chunkGetStatsInputSchema,
  chunkGetStatsResponseSchema,
  chunkGetStatusInputSchema,
  chunkGetStatusResponseSchema,
  chunkListChunksInputSchema,
  chunkListChunksResponseSchema,
  chunkProgressEventSchema,
  chunkStartInputSchema,
  chunkStartResponseSchema,
  ipcResultSchema,
} from "../../src/ipc/index";
import {
  expectInvalid,
  expectValid,
  makeChunk,
  makeEmptyResult,
  makeFile,
  makeMeta,
  makeParams,
  makeStatus,
  makeTwoChunkResult,
  makeZeroStats,
} from "./fixtures";

const HEX_HASH = "c".repeat(64);

describe("CHUNK_IPC_CHANNELS", () => {
  it("pins every chunk:* channel name", () => {
    expect(CHUNK_IPC_CHANNELS).toEqual({
      start: "chunk:start",
      cancel: "chunk:cancel",
      progress: "chunk:progress",
      getResult: "chunk:getResult",
      getStatus: "chunk:getStatus",
      listChunks: "chunk:listChunks",
      getStats: "chunk:getStats",
    });
  });
});

describe("chunk:* input schemas (.strict())", () => {
  it("accepts minimal and complete chunk:start inputs", () => {
    expect(chunkStartInputSchema.parse({ handoutVersionId: "hv-1" })).toEqual({
      handoutVersionId: "hv-1",
    });
    // params 缺省为 undefined（契约不写默认值）
    expect(chunkStartInputSchema.parse({ handoutVersionId: "hv-1" }).params).toBeUndefined();
    expect(
      chunkStartInputSchema.parse({
        handoutVersionId: "hv-1",
        params: makeParams({ minChars: 200, maxChars: 300 }),
        expectedStructureVersion: 3,
        expectedContentHash: HEX_HASH,
      }),
    ).toEqual({
      handoutVersionId: "hv-1",
      params: { minChars: 200, maxChars: 300, overlapChars: 0 },
      expectedStructureVersion: 3,
      expectedContentHash: HEX_HASH,
    });
  });

  it("passes semantically invalid params through so the engine maps CHUNK_* reason codes", () => {
    // 语义约束（overlapChars !== 0、minChars > maxChars、非正整数）由引擎按有序映射返回
    // CHUNK_OVERLAP_UNSUPPORTED / CHUNK_CONFIG_INVALID，入参层只校验形状。
    for (const params of [
      makeParams({ overlapChars: 10 }),
      makeParams({ minChars: 900, maxChars: 800 }),
      makeParams({ minChars: 0 }),
    ]) {
      expect(chunkStartInputSchema.parse({ handoutVersionId: "hv-1", params }).params).toEqual(
        params,
      );
    }
  });

  it("rejects malformed chunk:start params, missing fields and bad expectations", () => {
    expectInvalid(chunkStartInputSchema, {}, ["handoutVersionId"]);
    expectInvalid(chunkStartInputSchema, { handoutVersionId: "" }, ["handoutVersionId"]);
    expectInvalid(
      chunkStartInputSchema,
      { handoutVersionId: "hv-1", params: { minChars: 100, overlapChars: 0 } },
      ["params"],
    );
    expectInvalid(
      chunkStartInputSchema,
      { handoutVersionId: "hv-1", params: makeParams({ minChars: 10.5 }) },
      ["params"],
    );
    expectInvalid(
      chunkStartInputSchema,
      { handoutVersionId: "hv-1", params: { ...makeParams(), extra: true } },
      ["params"],
    );
    expectInvalid(
      chunkStartInputSchema,
      { handoutVersionId: "hv-1", expectedStructureVersion: 0 },
      ["expectedStructureVersion"],
    );
    expectInvalid(chunkStartInputSchema, { handoutVersionId: "hv-1", expectedContentHash: "ABC" }, [
      "expectedContentHash",
    ]);
  });

  it("rejects unknown fields on every input schema (including actorId)", () => {
    for (const schema of [
      chunkStartInputSchema,
      chunkCancelInputSchema,
      chunkGetResultInputSchema,
      chunkGetStatusInputSchema,
      chunkListChunksInputSchema,
      chunkGetStatsInputSchema,
    ]) {
      expectInvalid(schema, { handoutVersionId: "hv-1", actorId: "u-1" });
    }
  });

  it("requires handoutVersionId on all inputs", () => {
    for (const schema of [
      chunkCancelInputSchema,
      chunkGetResultInputSchema,
      chunkGetStatusInputSchema,
      chunkListChunksInputSchema,
      chunkGetStatsInputSchema,
    ]) {
      expectInvalid(schema, {});
      expectInvalid(schema, { handoutVersionId: "" }, ["handoutVersionId"]);
    }
  });

  it("supports optional chapterBoundaryNodeId filter on chunk:listChunks", () => {
    expect(chunkListChunksInputSchema.parse({ handoutVersionId: "hv-1" })).toEqual({
      handoutVersionId: "hv-1",
    });
    expect(
      chunkListChunksInputSchema.parse({
        handoutVersionId: "hv-1",
        chapterBoundaryNodeId: CHUNK_BOUNDARY_UNATTACHED,
      }),
    ).toEqual({ handoutVersionId: "hv-1", chapterBoundaryNodeId: CHUNK_BOUNDARY_UNATTACHED });
    expectInvalid(
      chunkListChunksInputSchema,
      { handoutVersionId: "hv-1", chapterBoundaryNodeId: "" },
      ["chapterBoundaryNodeId"],
    );
  });
});

describe("chunk:* output schemas", () => {
  it("accepts chunk:start and chunk:cancel payloads", () => {
    expectValid(chunkStartInputSchema, { handoutVersionId: "hv-1" });
    expect(
      chunkStartResponseSchema.parse({ ok: true, data: { jobId: "job-1", status: "running" } }),
    ).toEqual({ ok: true, data: { jobId: "job-1", status: "running" } });
    expect(chunkCancelResponseSchema.parse({ ok: true, data: { cancelled: false } })).toEqual({
      ok: true,
      data: { cancelled: false },
    });
    expectInvalid(chunkStartResponseSchema, { ok: true, data: { jobId: "job-1", status: "done" } });
    expectInvalid(chunkCancelResponseSchema, { ok: true, data: { cancelled: "yes" } });
  });

  it("wraps chunk:getResult / chunk:getStatus in IpcResult", () => {
    const result = makeEmptyResult();
    expect(chunkGetResultResponseSchema.parse({ ok: true, data: result })).toEqual({
      ok: true,
      data: result,
    });
    expect(chunkGetStatusResponseSchema.parse({ ok: true, data: makeStatus() })).toEqual({
      ok: true,
      data: makeStatus(),
    });
    expectInvalid(chunkGetResultResponseSchema, { ok: true, data: { schemaVersion: 1 } });
    expectInvalid(chunkGetStatusResponseSchema, {
      ok: true,
      data: makeStatus({ status: "missing", reasons: ["PARAMS_CHANGED"], meta: null }),
    });
  });

  it("accepts chunk:listChunks / chunk:getStats payloads and rejects malformed ones", () => {
    const meta = makeMeta();
    const chunk = makeChunk();
    const listResult = { meta, chunks: [chunk] };
    expect(chunkListChunksResponseSchema.parse({ ok: true, data: listResult })).toEqual({
      ok: true,
      data: listResult,
    });
    const statsResult = {
      meta,
      stats: makeZeroStats({ chunkCount: meta.chunkCount, inBudgetCount: meta.chunkCount }),
    };
    expect(chunkGetStatsResponseSchema.parse({ ok: true, data: statsResult })).toEqual({
      ok: true,
      data: statsResult,
    });
    expectInvalid(
      chunkListChunksResponseSchema,
      { ok: true, data: { meta, chunks: [{ ...chunk, charCount: 999 }] } },
      ["data", "chunks", 0, "charCount"],
    );
    expectInvalid(chunkGetStatsResponseSchema, {
      ok: true,
      data: { meta, stats: { ...makeZeroStats(), aboveMaxCount: 1 } },
    });
    expectInvalid(chunkGetStatsResponseSchema, { ok: true, data: { meta } });

    // 交叉断言：chunks 归属 / 升序 / orderIndex 上界 / 预算与 meta.params 一致；stats.chunkCount === meta.chunkCount
    const secondChunk = makeChunk({ chunkId: "chk_fedcba9876543210", orderIndex: 2 });
    expectValid(chunkListChunksResponseSchema, {
      ok: true,
      data: { meta: makeMeta({ chunkCount: 2 }), chunks: [chunk, secondChunk] },
    });
    expectInvalid(
      chunkListChunksResponseSchema,
      { ok: true, data: { meta: makeMeta({ chunkCount: 2 }), chunks: [secondChunk, chunk] } },
      ["data", "chunks", 1, "orderIndex"],
    );
    expectInvalid(
      chunkListChunksResponseSchema,
      {
        ok: true,
        data: {
          meta: makeMeta({ chunkCount: 1 }),
          chunks: [chunk, secondChunk],
        },
      },
      ["data", "chunks"],
    );
    expectInvalid(
      chunkListChunksResponseSchema,
      { ok: true, data: { meta, chunks: [makeChunk({ handoutVersionId: "hv-other" })] } },
      ["data", "chunks", 0, "handoutVersionId"],
    );
    expectInvalid(
      chunkListChunksResponseSchema,
      {
        ok: true,
        data: { meta: makeMeta({ chunkCount: 1 }), chunks: [makeChunk({ orderIndex: 2 })] },
      },
      ["data", "chunks", 0, "orderIndex"],
    );
    expectInvalid(
      chunkListChunksResponseSchema,
      {
        ok: true,
        data: {
          meta,
          chunks: [
            makeChunk({
              text: "数".repeat(801),
              charCount: 801,
              shortChunkReason: null,
              pageSpans: [{ page: 1, charStart: 0, charEnd: 801 }],
            }),
          ],
        },
      },
      ["data", "chunks", 0, "charCount"],
    );
    expectInvalid(
      chunkListChunksResponseSchema,
      { ok: true, data: { meta, chunks: [makeChunk({ shortChunkReason: null })] } },
      ["data", "chunks", 0, "shortChunkReason"],
    );
    expectInvalid(
      chunkGetStatsResponseSchema,
      {
        ok: true,
        data: {
          meta: makeMeta({ chunkCount: 2 }),
          stats: makeZeroStats({ chunkCount: 1, inBudgetCount: 1 }),
        },
      },
      ["data", "stats", "chunkCount"],
    );
  });

  it("propagates AppError through the ok:false branch", () => {
    const error = {
      code: "CHUNK_RESULT_NOT_FOUND",
      detail: { reasonCode: "NO_RESULT_YET" },
      message: "尚未生成切分结果",
      guidance: "请先执行切分",
      retryable: true,
    };
    expect(chunkGetResultResponseSchema.parse({ ok: false, error })).toEqual({ ok: false, error });
    expect(chunkGetStatsResponseSchema.parse({ ok: false, error })).toEqual({ ok: false, error });
    expectInvalid(chunkGetResultResponseSchema, {
      ok: false,
      error: { ...error, code: "CHUNK_CANCELLED" },
    });
    expectInvalid(chunkGetResultResponseSchema, { ok: false });
    expectInvalid(chunkGetResultResponseSchema, { ok: true, error });
  });
});

const validProgressEvent = (overrides: any = {}): any => ({
  schemaVersion: 1,
  handoutVersionId: "hv-1",
  jobId: "job-1",
  stage: "split",
  processedBoundaries: 1,
  totalBoundaries: 3,
  percent: 33.3,
  status: "running",
  ...overrides,
});

describe("chunkProgressEventSchema（chunk:progress 为 P0 事件流）", () => {
  it("accepts running and terminal events with optional errorCode", () => {
    expectValid(chunkProgressEventSchema, validProgressEvent());
    expectValid(
      chunkProgressEventSchema,
      validProgressEvent({ stage: "load", status: "running", percent: 0 }),
    );
    expectValid(
      chunkProgressEventSchema,
      validProgressEvent({
        stage: "finalize",
        processedBoundaries: 3,
        totalBoundaries: 3,
        percent: 100,
        status: "succeeded",
      }),
    );
    expectValid(
      chunkProgressEventSchema,
      validProgressEvent({ status: "failed", errorCode: "CHUNK_INPUT_INVALID" }),
    );
    expectValid(chunkProgressEventSchema, validProgressEvent({ status: "cancelled", percent: 40 }));
  });

  it("rejects out-of-range counts / percent, unknown enums and unknown fields", () => {
    expectInvalid(
      chunkProgressEventSchema,
      validProgressEvent({ processedBoundaries: 4, totalBoundaries: 3 }),
      ["processedBoundaries"],
    );
    expectInvalid(chunkProgressEventSchema, validProgressEvent({ percent: -1 }), ["percent"]);
    expectInvalid(chunkProgressEventSchema, validProgressEvent({ percent: 101 }), ["percent"]);
    expectInvalid(chunkProgressEventSchema, validProgressEvent({ stage: "parse" }), ["stage"]);
    expectInvalid(chunkProgressEventSchema, validProgressEvent({ status: "done" }), ["status"]);
    expectInvalid(chunkProgressEventSchema, validProgressEvent({ errorCode: "NOT_A_CODE" }), [
      "errorCode",
    ]);
    expectInvalid(chunkProgressEventSchema, validProgressEvent({ text: "正文泄露" }));
    expectInvalid(chunkProgressEventSchema, { ...validProgressEvent(), extra: true });
    expectInvalid(chunkProgressEventSchema, {
      handoutVersionId: "hv-1",
      status: "running",
    });
    expectInvalid(chunkProgressEventSchema, validProgressEvent({ schemaVersion: 2 }), [
      "schemaVersion",
    ]);
    expectInvalid(chunkProgressEventSchema, validProgressEvent({ status: "failed" }), [
      "errorCode",
    ]);
    expectInvalid(chunkProgressEventSchema, validProgressEvent({ errorCode: "CHUNK_JOB_FAILED" }), [
      "errorCode",
    ]);
    const { schemaVersion: _omitted, ...withoutSchemaVersion } = validProgressEvent();
    expectInvalid(chunkProgressEventSchema, withoutSchemaVersion, ["schemaVersion"]);
  });
});

describe("ipcResultSchema generic helper", () => {
  it("builds a discriminated union envelope for any data schema", () => {
    const schema = ipcResultSchema(chunkingFileSchema);
    const file = makeFile();
    expect(schema.parse({ ok: true, data: file })).toEqual({ ok: true, data: file });
    expect(
      schema.safeParse({
        ok: false,
        error: {
          code: "CHUNK_PERSIST_FAILED",
          detail: { reasonCode: "ATOMIC_WRITE_FAILED" },
          message: "写入切分结果失败",
          guidance: "请重试",
          retryable: true,
        },
      }).success,
    ).toBe(true);
    expect(schema.safeParse({ ok: "yes", data: file }).success).toBe(false);
  });

  it("keeps existing non-chunk IPC exports intact", () => {
    // 回归：既有 app:info 通道与 ipc result 同经 @handout/contracts/ipc 导出
    expect(IPC_CHANNELS.appInfo).toBe("app:info");
    expect(chunkGetResultInputSchema.parse({ handoutVersionId: "hv-1" })).toEqual({
      handoutVersionId: "hv-1",
    });
    expect(makeTwoChunkResult().chunks).toHaveLength(2);
  });
});
