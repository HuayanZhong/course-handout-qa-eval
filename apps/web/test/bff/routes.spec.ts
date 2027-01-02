import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  authSessionSchema,
  errorTypeStatSchema,
  evalBatchSummarySchema,
  evalItemResultSchema,
  evalOptionsSchema,
  kbCloudStatusSchema,
  qaAskResponseSchema,
  qaRecordSchema,
  reportBundleResponseSchema,
  reportDimensionsResponseSchema,
  reportErrorTypesResponseSchema,
  reportItemsResponseSchema,
} from "@handout/contracts";

import { GET as getHealth } from "../../src/app/api/health/route";
import { GET as getAuthSession } from "../../src/app/api/auth/session/route";
import { POST as postAuthLogin } from "../../src/app/api/auth/login/route";
import { POST as postAuthLogout } from "../../src/app/api/auth/logout/route";
import { POST as postQaAsk } from "../../src/app/api/qa/ask/route";
import { GET as getQaRecords } from "../../src/app/api/qa/records/route";
import {
  GET as getEvalBatches,
  POST as postEvalBatches,
} from "../../src/app/api/evaluation/batches/route";
import { GET as getEvalEvents } from "../../src/app/api/evaluation/batches/events/route";
import { GET as getEvalOptions } from "../../src/app/api/evaluation/options/route";
import { GET as getReportBundle } from "../../src/app/api/reports/[batchId]/route";
import { GET as getReportDimensions } from "../../src/app/api/reports/[batchId]/dimensions/route";
import { GET as getReportErrorTypes } from "../../src/app/api/reports/[batchId]/error-types/route";
import { GET as getReportItems } from "../../src/app/api/reports/[batchId]/items/route";
import { POST as postReportExports } from "../../src/app/api/reports/[batchId]/exports/route";
import { GET as getReportExportDownload } from "../../src/app/api/reports/[batchId]/exports/[exportId]/route";
import { GET as getKbStatus } from "../../src/app/api/knowledge-base/status/route";
import { BFF_FIXTURE_IDS } from "../../src/server/fixtures/responses";

import {
  expectErrorEnvelope,
  expectJson,
  jsonRequest,
  parseSseFrame,
  UUID_PATTERN,
} from "./helpers";

const VERSION_ID = BFF_FIXTURE_IDS.handoutVersion;
const COMPLETED_BATCH = BFF_FIXTURE_IDS.batch;
const RUNNING_BATCH = BFF_FIXTURE_IDS.batchRunning;
const UNKNOWN_BATCH = "b6666666-6666-4666-8666-666666666699";

function asNextRequest(request: Request): NextRequest {
  return request as unknown as NextRequest;
}

function reportContext(batchId: string): { params: Promise<{ batchId: string }> } {
  return { params: Promise.resolve({ batchId }) };
}

beforeEach(() => {
  vi.stubEnv("HANDOUT_FIXTURE_MODE", "1");
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("API_BASE_URL", "");
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/health", () => {
  it("返回本机健康状态且 no-store", async () => {
    const response = await getHealth();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ status: "ok", service: "web" });
  });
});

describe("auth 路由", () => {
  it("GET /api/auth/session：fixture 模式返回已登录夹具会话", async () => {
    const response = await getAuthSession();
    const session = await expectJson(response, authSessionSchema);
    expect(session.status).toBe("authenticated");
    expect(session.user).not.toBeNull();
  });

  it("GET /api/auth/session：真实模式未配置认证返回 unavailable + NOT_CONFIGURED", async () => {
    vi.stubEnv("HANDOUT_FIXTURE_MODE", "");
    const session = await expectJson(await getAuthSession(), authSessionSchema);
    expect(session).toEqual({
      status: "unavailable",
      reason: "NOT_CONFIGURED",
      user: null,
      workspace: null,
    });
  });

  it("POST /api/auth/login：fixture 模式接受空体或合法入参", async () => {
    const emptyBody = await expectJson(
      await postAuthLogin(jsonRequest("/api/auth/login", { method: "POST" })),
      authSessionSchema,
    );
    expect(emptyBody.status).toBe("authenticated");

    const withEmail = await expectJson(
      await postAuthLogin(
        jsonRequest("/api/auth/login", {
          method: "POST",
          body: { email: "teacher@example.edu", password: "secret-password" },
        }),
      ),
      authSessionSchema,
    );
    expect(withEmail.status).toBe("authenticated");
    expect(withEmail.user?.email).toBe("teacher@example.edu");
  });

  it("POST /api/auth/login：非法入参返回 400 VALIDATION_ERROR（不回显密码）", async () => {
    const response = await postAuthLogin(
      jsonRequest("/api/auth/login", {
        method: "POST",
        body: { email: "", password: "should-not-echo" },
      }),
    );
    const error = await expectErrorEnvelope(response, 400, "VALIDATION_ERROR");
    expect(error.detail?.field).toBe("email");
    expect(JSON.stringify(error)).not.toContain("should-not-echo");
  });

  it("POST /api/auth/login、POST /api/auth/logout：真实模式返回 501 NOT_IMPLEMENTED", async () => {
    vi.stubEnv("HANDOUT_FIXTURE_MODE", "");
    const loginError = await expectErrorEnvelope(
      await postAuthLogin(jsonRequest("/api/auth/login", { method: "POST" })),
      501,
      "NOT_IMPLEMENTED",
    );
    expect(loginError.retryable).toBe(false);
    const logoutError = await expectErrorEnvelope(await postAuthLogout(), 501, "NOT_IMPLEMENTED");
    expect(logoutError.retryable).toBe(false);
  });

  it("POST /api/auth/logout：fixture 模式返回匿名会话", async () => {
    const session = await expectJson(await postAuthLogout(), authSessionSchema);
    expect(session).toEqual({ status: "anonymous", user: null, workspace: null });
  });
});

describe("qa 路由", () => {
  it("POST /api/qa/ask：fixture 返回 answered 响应（citationId、无 chunkId）", async () => {
    const response = await postQaAsk(
      jsonRequest("/api/qa/ask", {
        method: "POST",
        body: { handoutVersionId: VERSION_ID, question: "什么是栈？" },
      }),
    );
    const body = await expectJson(response, qaAskResponseSchema);
    expect(body.outcome).toBe("answered");
    expect(body.answer).not.toBeNull();
    expect(body.citations.length).toBeGreaterThan(0);
    expect(body.citations[0]).toHaveProperty("citationId");
    expect(JSON.stringify(body)).not.toContain("chunkId");
  });

  it("POST /api/qa/ask：入参校验失败返回 400 + detail.field", async () => {
    const cases: Array<{ body?: unknown; rawBody?: string; field?: string }> = [
      { body: {}, field: "handoutVersionId" },
      { body: { handoutVersionId: VERSION_ID, question: "   " }, field: "question" },
      { body: { handoutVersionId: VERSION_ID, question: "题".repeat(2001) }, field: "question" },
      {
        body: { handoutVersionId: "not-a-uuid", question: "什么是栈？" },
        field: "handoutVersionId",
      },
      {
        body: { handoutVersionId: VERSION_ID, question: "什么是栈？", unexpected: true },
        field: undefined,
      },
      { rawBody: "{ invalid json", field: undefined },
    ];
    for (const testCase of cases) {
      const response = await postQaAsk(
        jsonRequest("/api/qa/ask", {
          method: "POST",
          ...(testCase.body === undefined ? {} : { body: testCase.body }),
          ...(testCase.rawBody === undefined ? {} : { rawBody: testCase.rawBody }),
        }),
      );
      const error = await expectErrorEnvelope(response, 400, "VALIDATION_ERROR");
      expect(error.detail?.field).toBe(testCase.field);
    }
  });

  it("POST /api/qa/ask、GET /api/qa/records：真实模式未配置 API_BASE_URL 返回 501", async () => {
    vi.stubEnv("HANDOUT_FIXTURE_MODE", "");
    const askError = await expectErrorEnvelope(
      await postQaAsk(
        jsonRequest("/api/qa/ask", {
          method: "POST",
          body: { handoutVersionId: VERSION_ID, question: "什么是栈？" },
        }),
      ),
      501,
      "NOT_IMPLEMENTED",
    );
    expect(askError.message).toContain("API_BASE_URL");
    const recordsError = await expectErrorEnvelope(
      await getQaRecords(jsonRequest(`/api/qa/records?handoutVersionId=${VERSION_ID}`)),
      501,
      "NOT_IMPLEMENTED",
    );
    expect(recordsError.guidance).toBeDefined();
  });

  it("GET /api/qa/records：fixture 分页且校验查询参数", async () => {
    const all = await expectJson(
      await getQaRecords(jsonRequest(`/api/qa/records?handoutVersionId=${VERSION_ID}`)),
      { parse: (input) => input as { records: unknown[] } },
    );
    expect(all.records.length).toBe(2);
    for (const record of all.records) {
      expect(qaRecordSchema.safeParse(record).success).toBe(true);
      expect(JSON.stringify(record)).not.toContain("chunkId");
    }

    const firstPage = await expectJson(
      await getQaRecords(
        jsonRequest(`/api/qa/records?handoutVersionId=${VERSION_ID}&limit=1&offset=0`),
      ),
      { parse: (input) => input as { records: unknown[] } },
    );
    expect(firstPage.records.length).toBe(1);

    // fixture 模式按 handoutVersionId 过滤（非夹具讲义版本返回空列表，与真实模式语义一致）
    const otherVersion = await expectJson(
      await getQaRecords(
        jsonRequest("/api/qa/records?handoutVersionId=b3333333-3333-4333-8333-333333333399"),
      ),
      { parse: (input) => input as { records: unknown[] } },
    );
    expect(otherVersion.records).toEqual([]);

    const missing = await getQaRecords(jsonRequest("/api/qa/records"));
    expect((await expectErrorEnvelope(missing, 400, "VALIDATION_ERROR")).detail?.field).toBe(
      "handoutVersionId",
    );

    for (const [query, field] of [
      ["limit=0", "limit"],
      ["limit=101", "limit"],
      ["limit=abc", "limit"],
      ["offset=-1", "offset"],
    ] as const) {
      const response = await getQaRecords(
        jsonRequest(`/api/qa/records?handoutVersionId=${VERSION_ID}&${query}`),
      );
      expect((await expectErrorEnvelope(response, 400, "VALIDATION_ERROR")).detail?.field).toBe(
        field,
      );
    }
  });
});

describe("evaluation 路由", () => {
  it("GET /api/evaluation/batches：fixture 批次字段为 status（非 state）", async () => {
    const response = await getEvalBatches(jsonRequest("/api/evaluation/batches"));
    const body = await expectJson(response, {
      parse: (input) => input as { batches: unknown[] },
    });
    expect(body.batches.length).toBe(3);
    for (const batch of body.batches) {
      const parsed = evalBatchSummarySchema.parse(batch);
      expect(parsed.status).toBeDefined();
      expect(batch).not.toHaveProperty("state");
    }

    const filtered = await expectJson(
      await getEvalBatches(
        jsonRequest(`/api/evaluation/batches?courseId=${BFF_FIXTURE_IDS.course}`),
      ),
      { parse: (input) => input as { batches: unknown[] } },
    );
    expect(filtered.batches.length).toBe(3);

    const otherCourse = await expectJson(
      await getEvalBatches(
        jsonRequest("/api/evaluation/batches?courseId=b1111111-1111-4111-8111-111111111199"),
      ),
      { parse: (input) => input as { batches: unknown[] } },
    );
    expect(otherCourse.batches).toEqual([]);
  });

  it("POST /api/evaluation/batches：fixture 校验入参后返回排队中的批次", async () => {
    const response = await postEvalBatches(
      jsonRequest("/api/evaluation/batches", {
        method: "POST",
        body: {
          evalDatasetVersionId: BFF_FIXTURE_IDS.datasetVersion,
          configSnapshotId: BFF_FIXTURE_IDS.configSnapshot,
        },
      }),
    );
    const body = await expectJson(response, {
      parse: (input) => input as { batch: unknown },
    });
    const batch = evalBatchSummarySchema.parse(body.batch);
    expect(batch.status).toBe("queued");
    expect(batch.evalDatasetVersionId).toBe(BFF_FIXTURE_IDS.datasetVersion);

    const invalid = await postEvalBatches(
      jsonRequest("/api/evaluation/batches", { method: "POST", body: {} }),
    );
    expect((await expectErrorEnvelope(invalid, 400, "VALIDATION_ERROR")).detail?.field).toBe(
      "evalDatasetVersionId",
    );
  });

  it("GET /api/evaluation/batches/events：fixture SSE 编码 batch-progress 事件", async () => {
    const response = await getEvalEvents(jsonRequest("/api/evaluation/batches/events"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/event-stream; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const reader = response.body?.getReader();
    expect(reader).toBeDefined();
    const { value, done } = await reader!.read();
    expect(done).toBe(false);
    const frame = new TextDecoder().decode(value);
    expect(frame.endsWith("\n\n")).toBe(true);
    const event = parseSseFrame(frame.trimEnd());
    expect(event.event).toBe("batch-progress");
    expect(event.data).toMatchObject({
      batchId: BFF_FIXTURE_IDS.batchRunning,
      status: "running",
      processed: 4,
      total: 10,
    });
    await reader!.cancel();
  });

  it("GET /api/evaluation/options：fixture 返回评测集版本与配置快照选项", async () => {
    const options = await expectJson(await getEvalOptions(), evalOptionsSchema);
    expect(options.datasetVersions.length).toBeGreaterThan(0);
    expect(options.configSnapshots.length).toBeGreaterThan(0);
  });

  it("真实模式下 evaluation 路由未配置 API_BASE_URL 返回 501", async () => {
    vi.stubEnv("HANDOUT_FIXTURE_MODE", "");
    const batchesError = await expectErrorEnvelope(
      await getEvalBatches(jsonRequest("/api/evaluation/batches")),
      501,
      "NOT_IMPLEMENTED",
    );
    expect(batchesError.message).toContain("API_BASE_URL");
    const optionsError = await expectErrorEnvelope(await getEvalOptions(), 501, "NOT_IMPLEMENTED");
    expect(optionsError.code).toBe("NOT_IMPLEMENTED");
    const createError = await expectErrorEnvelope(
      await postEvalBatches(
        jsonRequest("/api/evaluation/batches", {
          method: "POST",
          body: {
            evalDatasetVersionId: BFF_FIXTURE_IDS.datasetVersion,
            configSnapshotId: BFF_FIXTURE_IDS.configSnapshot,
          },
        }),
      ),
      501,
      "NOT_IMPLEMENTED",
    );
    expect(createError.requestId).toBeDefined();
    const eventsError = await expectErrorEnvelope(
      await getEvalEvents(jsonRequest("/api/evaluation/batches/events")),
      501,
      "NOT_IMPLEMENTED",
    );
    expect(eventsError.retryable).toBe(false);
  });
});

describe("reports 路由", () => {
  it("GET /api/reports/[batchId]：仅 completed 批次返回报告（200）；非 completed → 409；未知批次 → 404", async () => {
    const bundle = await expectJson(
      await getReportBundle(
        asNextRequest(jsonRequest(`/api/reports/${COMPLETED_BATCH}`)),
        reportContext(COMPLETED_BATCH),
      ),
      reportBundleResponseSchema,
    );
    expect(bundle.batch.status).toBe("completed");
    expect(bundle.report.reportId).toMatch(UUID_PATTERN);
    expect(bundle.report.metrics.length).toBe(8);
    expect(bundle.report.errorTypes.length).toBe(5);
    expect(bundle.report.outcomeDistribution.length).toBe(4);

    for (const batchId of [
      RUNNING_BATCH,
      BFF_FIXTURE_IDS.batchFailed,
      BFF_FIXTURE_IDS.batchQueued,
    ]) {
      const response = await getReportBundle(
        asNextRequest(jsonRequest(`/api/reports/${batchId}`)),
        reportContext(batchId),
      );
      const error = await expectErrorEnvelope(response, 409, "REPORT_NOT_READY");
      expect(error.retryable).toBe(false);
    }

    await expectErrorEnvelope(
      await getReportBundle(
        asNextRequest(jsonRequest(`/api/reports/${UNKNOWN_BATCH}`)),
        reportContext(UNKNOWN_BATCH),
      ),
      404,
      "REPORT_NOT_FOUND",
    );
  });

  it("GET /api/reports/[batchId]/dimensions：支持单批次五维（含 eval_batch 返回 1 行），拒绝未知维度", async () => {
    const defaultDimension = await expectJson(
      await getReportDimensions(
        asNextRequest(jsonRequest(`/api/reports/${COMPLETED_BATCH}/dimensions`)),
        reportContext(COMPLETED_BATCH),
      ),
      reportDimensionsResponseSchema,
    );
    expect(defaultDimension.dimension).toBe("chapter");
    expect(defaultDimension.rows.length).toBe(1);
    expect(defaultDimension.rowsAdditive).toBe(false);
    expect(defaultDimension.aggregationNotice).toBeDefined();

    const questionType = await expectJson(
      await getReportDimensions(
        asNextRequest(
          jsonRequest(`/api/reports/${COMPLETED_BATCH}/dimensions?dimension=question_type`),
        ),
        reportContext(COMPLETED_BATCH),
      ),
      reportDimensionsResponseSchema,
    );
    expect(questionType.dimension).toBe("question_type");
    expect(questionType.rowsAdditive).toBe(true);

    const evalBatch = await expectJson(
      await getReportDimensions(
        asNextRequest(
          jsonRequest(`/api/reports/${COMPLETED_BATCH}/dimensions?dimension=eval_batch`),
        ),
        reportContext(COMPLETED_BATCH),
      ),
      reportDimensionsResponseSchema,
    );
    expect(evalBatch.dimension).toBe("eval_batch");
    expect(evalBatch.rows.length).toBe(1);

    const invalidDimension = await getReportDimensions(
      asNextRequest(jsonRequest(`/api/reports/${COMPLETED_BATCH}/dimensions?dimension=bogus`)),
      reportContext(COMPLETED_BATCH),
    );
    expect(
      (await expectErrorEnvelope(invalidDimension, 400, "VALIDATION_ERROR")).detail?.field,
    ).toBe("dimension");

    await expectErrorEnvelope(
      await getReportDimensions(
        asNextRequest(jsonRequest(`/api/reports/${RUNNING_BATCH}/dimensions`)),
        reportContext(RUNNING_BATCH),
      ),
      409,
      "REPORT_NOT_READY",
    );
    await expectErrorEnvelope(
      await getReportDimensions(
        asNextRequest(jsonRequest(`/api/reports/${UNKNOWN_BATCH}/dimensions`)),
        reportContext(UNKNOWN_BATCH),
      ),
      404,
      "REPORT_NOT_FOUND",
    );
  });

  it("GET /api/reports/[batchId]/error-types：五类错误类型统计（固定顺序）", async () => {
    const body = await expectJson(
      await getReportErrorTypes(
        asNextRequest(jsonRequest(`/api/reports/${COMPLETED_BATCH}/error-types`)),
        reportContext(COMPLETED_BATCH),
      ),
      reportErrorTypesResponseSchema,
    );
    expect(body.errorTypes.length).toBe(5);
    for (const stat of body.errorTypes) {
      expect(errorTypeStatSchema.safeParse(stat).success).toBe(true);
    }
    await expectErrorEnvelope(
      await getReportErrorTypes(
        asNextRequest(jsonRequest(`/api/reports/${RUNNING_BATCH}/error-types`)),
        reportContext(RUNNING_BATCH),
      ),
      409,
      "REPORT_NOT_READY",
    );
  });

  it("GET /api/reports/[batchId]/items：分页（默认 20 / 上限 100）、筛选与参数校验", async () => {
    const all = await expectJson(
      await getReportItems(
        asNextRequest(jsonRequest(`/api/reports/${COMPLETED_BATCH}/items`)),
        reportContext(COMPLETED_BATCH),
      ),
      reportItemsResponseSchema,
    );
    expect(all.total).toBe(1);
    expect(all.items.length).toBe(1);
    expect(all.limit).toBe(20);
    expect(all.offset).toBe(0);
    expect(evalItemResultSchema.safeParse(all.items[0]).success).toBe(true);
    expect(all.items[0]).not.toHaveProperty("claimCitationPairs");

    const filtered = await expectJson(
      await getReportItems(
        asNextRequest(
          jsonRequest(
            `/api/reports/${COMPLETED_BATCH}/items?errorType=wrong_page_citation&limit=10&offset=0`,
          ),
        ),
        reportContext(COMPLETED_BATCH),
      ),
      reportItemsResponseSchema,
    );
    expect(filtered.items).toEqual([]);
    expect(filtered.total).toBe(0);

    const failureOnly = await expectJson(
      await getReportItems(
        asNextRequest(
          jsonRequest(`/api/reports/${COMPLETED_BATCH}/items?failureOnly=true&limit=10&offset=0`),
        ),
        reportContext(COMPLETED_BATCH),
      ),
      reportItemsResponseSchema,
    );
    expect(failureOnly.items).toEqual([]);
    expect(failureOnly.total).toBe(0);

    const paged = await expectJson(
      await getReportItems(
        asNextRequest(jsonRequest(`/api/reports/${COMPLETED_BATCH}/items?limit=1&offset=1`)),
        reportContext(COMPLETED_BATCH),
      ),
      reportItemsResponseSchema,
    );
    expect(paged.items).toEqual([]);
    expect(paged.total).toBe(1);
    expect(paged.limit).toBe(1);
    expect(paged.offset).toBe(1);

    const invalidQueries: Array<[string, string]> = [
      ["dimension=chapter", "dimensionKey"],
      ["dimension=bogus&dimensionKey=x", "dimension"],
      ["dimension=chapter&dimensionKey=ch-001&errorType=bogus", "errorType"],
      ["failureOnly=maybe", "failureOnly"],
      ["limit=101", "limit"],
      ["limit=201", "limit"],
      ["limit=0", "limit"],
      ["limit=abc", "limit"],
      ["offset=-1", "offset"],
    ];
    for (const [query, field] of invalidQueries) {
      const response = await getReportItems(
        asNextRequest(jsonRequest(`/api/reports/${COMPLETED_BATCH}/items?${query}`)),
        reportContext(COMPLETED_BATCH),
      );
      expect((await expectErrorEnvelope(response, 400, "VALIDATION_ERROR")).detail?.field).toBe(
        field,
      );
    }

    await expectErrorEnvelope(
      await getReportItems(
        asNextRequest(jsonRequest(`/api/reports/${RUNNING_BATCH}/items`)),
        reportContext(RUNNING_BATCH),
      ),
      409,
      "REPORT_NOT_READY",
    );
    await expectErrorEnvelope(
      await getReportItems(
        asNextRequest(jsonRequest(`/api/reports/${UNKNOWN_BATCH}/items`)),
        reportContext(UNKNOWN_BATCH),
      ),
      404,
      "REPORT_NOT_FOUND",
    );
  });

  it("GET /api/reports/[batchId]/exports/[exportId] 与 POST exports：fixture / 未接入返回 501，非法导出参数 400", async () => {
    const fixtureDownloadError = await expectErrorEnvelope(
      await getReportExportDownload(
        asNextRequest(jsonRequest(`/api/reports/${COMPLETED_BATCH}/exports/export-1`)),
        { params: Promise.resolve({ batchId: COMPLETED_BATCH, exportId: "export-1" }) },
      ),
      501,
      "NOT_IMPLEMENTED",
    );
    expect(fixtureDownloadError.message).toContain("尚未接入");
    const fixtureCreateError = await expectErrorEnvelope(
      await postReportExports(
        asNextRequest(
          jsonRequest(`/api/reports/${COMPLETED_BATCH}/exports`, {
            method: "POST",
            body: { format: "csv" },
          }),
        ),
        reportContext(COMPLETED_BATCH),
      ),
      501,
      "NOT_IMPLEMENTED",
    );
    expect(fixtureCreateError.requestId).toBeDefined();

    vi.stubEnv("HANDOUT_FIXTURE_MODE", "");
    const downloadError = await expectErrorEnvelope(
      await getReportExportDownload(
        asNextRequest(jsonRequest(`/api/reports/${COMPLETED_BATCH}/exports/export-1`)),
        { params: Promise.resolve({ batchId: COMPLETED_BATCH, exportId: "export-1" }) },
      ),
      501,
      "NOT_IMPLEMENTED",
    );
    expect(downloadError.message).toContain("API_BASE_URL");
    const createError = await expectErrorEnvelope(
      await postReportExports(
        asNextRequest(
          jsonRequest(`/api/reports/${COMPLETED_BATCH}/exports`, {
            method: "POST",
            body: { format: "csv" },
          }),
        ),
        reportContext(COMPLETED_BATCH),
      ),
      501,
      "NOT_IMPLEMENTED",
    );
    expect(createError.message).toContain("API_BASE_URL");

    const invalidFormat = await postReportExports(
      asNextRequest(
        jsonRequest(`/api/reports/${COMPLETED_BATCH}/exports`, {
          method: "POST",
          body: { format: "png" },
        }),
      ),
      reportContext(COMPLETED_BATCH),
    );
    expect((await expectErrorEnvelope(invalidFormat, 400, "VALIDATION_ERROR")).detail?.field).toBe(
      "format",
    );
  });
});

describe("knowledge-base 路由", () => {
  it("GET /api/knowledge-base/status：fixture 返回同步 / 索引状态并校验 UUID", async () => {
    const status = await expectJson(
      await getKbStatus(
        asNextRequest(jsonRequest(`/api/knowledge-base/status?handoutVersionId=${VERSION_ID}`)),
      ),
      kbCloudStatusSchema,
    );
    expect(status.handoutVersionId).toBe(VERSION_ID);
    expect(status.syncState).toBe("synced");
    expect(status.indexStatus).toBe("ready");

    for (const query of ["", "?handoutVersionId=", "?handoutVersionId=not-a-uuid"]) {
      const response = await getKbStatus(
        asNextRequest(jsonRequest(`/api/knowledge-base/status${query}`)),
      );
      expect((await expectErrorEnvelope(response, 400, "VALIDATION_ERROR")).detail?.field).toBe(
        "handoutVersionId",
      );
    }
  });

  it("GET /api/knowledge-base/status：真实模式未登录（认证未配置）返回 401 UNAUTHENTICATED", async () => {
    vi.stubEnv("HANDOUT_FIXTURE_MODE", "");
    const response = await getKbStatus(
      asNextRequest(jsonRequest(`/api/knowledge-base/status?handoutVersionId=${VERSION_ID}`)),
    );
    const error = await expectErrorEnvelope(response, 401, "UNAUTHENTICATED");
    expect(error.guidance).toBeDefined();
    expect(error.retryable).toBe(false);
  });
});

describe("BFF fixture 生产硬门禁（NODE_ENV=production 即使误设 HANDOUT_FIXTURE_MODE=1 也不生效）", () => {
  beforeEach(() => {
    vi.stubEnv("HANDOUT_FIXTURE_MODE", "1");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("API_BASE_URL", "");
  });

  it("auth/session 返回真实 unavailable，不返回夹具已登录会话", async () => {
    const session = await expectJson(await getAuthSession(), authSessionSchema);
    expect(session.status).toBe("unavailable");
    expect(session.reason).toBe("NOT_CONFIGURED");
  });

  it("qa/ask、evaluation/batches、evaluation/options 返回 501 而非夹具数据", async () => {
    const askError = await expectErrorEnvelope(
      await postQaAsk(
        jsonRequest("/api/qa/ask", {
          method: "POST",
          body: { handoutVersionId: VERSION_ID, question: "什么是栈？" },
        }),
      ),
      501,
      "NOT_IMPLEMENTED",
    );
    expect(askError.code).toBe("NOT_IMPLEMENTED");
    const batchesError = await expectErrorEnvelope(
      await getEvalBatches(jsonRequest("/api/evaluation/batches")),
      501,
      "NOT_IMPLEMENTED",
    );
    expect(batchesError.code).toBe("NOT_IMPLEMENTED");
    const optionsError = await expectErrorEnvelope(await getEvalOptions(), 501, "NOT_IMPLEMENTED");
    expect(optionsError.code).toBe("NOT_IMPLEMENTED");
  });

  it("reports 与 knowledge-base 不返回夹具报告（401 / 501）", async () => {
    await expectErrorEnvelope(
      await getReportBundle(
        asNextRequest(jsonRequest(`/api/reports/${COMPLETED_BATCH}`)),
        reportContext(COMPLETED_BATCH),
      ),
      501,
      "NOT_IMPLEMENTED",
    );
    await expectErrorEnvelope(
      await getKbStatus(
        asNextRequest(jsonRequest(`/api/knowledge-base/status?handoutVersionId=${VERSION_ID}`)),
      ),
      401,
      "UNAUTHENTICATED",
    );
    // fixture 路径的请求标识也必须是合法 UUID
    expect(VERSION_ID).toMatch(UUID_PATTERN);
  });
});
