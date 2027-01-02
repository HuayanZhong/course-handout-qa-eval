import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { errorEnvelopeSchema, qaAskResponseSchema } from "@handout/contracts";

import {
  NEST_API_ROUTES,
  forwardBinaryStream,
  forwardJson,
  resolveApiBaseUrl,
  toUpstreamAppError,
} from "../../src/server/forward";
import { RouteError, handleBffRoute, jsonResponse, parseInput } from "../../src/server/http";
import { formatBffLogRecord } from "../../src/server/log";

const API_BASE = "http://127.0.0.1:3000";

function catchRouteError(promise: Promise<unknown>): Promise<RouteError> {
  return promise.then(
    () => {
      throw new Error("expected RouteError rejection, but promise resolved");
    },
    (error: unknown) => {
      expect(error).toBeInstanceOf(RouteError);
      return error as RouteError;
    },
  );
}

const QA_RESPONSE_BODY = {
  requestId: "b5555555-5555-4555-8555-555555555502",
  qaRecordId: "b5555555-5555-4555-8555-555555555501",
  createdAt: "2027-01-01T10:00:00.000Z",
  configSnapshotId: "b4444444-4444-4444-8444-444444444401",
  outcome: "answered",
  answer: "栈是后进先出的线性表。",
  citations: [
    {
      claimId: "claim-001",
      claimText: "栈是后进先出的线性表",
      citationId: "chunk-0001",
      quotedText: "栈是后进先出的线性表",
      citedPage: 1,
      rationale: "片段给出定义",
      handoutVersionId: "b3333333-3333-4333-8333-333333333301",
      headingPath: ["第 1 章"],
      pageRange: { start: 1, end: 1 },
    },
  ],
  regeneratedCount: 0,
  droppedSummary: { count: 0, items: [] },
};

beforeEach(() => {
  vi.stubEnv("API_BASE_URL", API_BASE);
  vi.stubEnv("HANDOUT_FIXTURE_MODE", "");
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("resolveApiBaseUrl", () => {
  it("只接受 http(s) 且不带 URL 凭据；明文 http 仅允许回环地址，去掉末尾斜杠", () => {
    expect(resolveApiBaseUrl("http://127.0.0.1:3000/")).toBe("http://127.0.0.1:3000");
    expect(resolveApiBaseUrl("http://localhost:3000")).toBe("http://localhost:3000");
    expect(resolveApiBaseUrl("https://api.example.edu/base/")).toBe("https://api.example.edu/base");
    for (const raw of [
      "",
      "   ",
      "not-a-url",
      "ftp://127.0.0.1:3000",
      "http://user:pass@127.0.0.1:3000",
      // 明文 http 仅限本机回环，非回环必须 https（P1 转发会话 JWT 时禁止明文出网）
      "http://api.example.edu",
      "http://192.168.1.20:3000",
    ]) {
      expect(resolveApiBaseUrl(raw)).toBeNull();
    }
    // 缺省读取服务端环境变量 API_BASE_URL（undefined 走默认值）
    expect(resolveApiBaseUrl()).toBe(API_BASE);
    vi.stubEnv("API_BASE_URL", "");
    expect(resolveApiBaseUrl()).toBeNull();
  });

  it("NEST_API_ROUTES 对动态段编码，并拒绝点段（. / ..）纵深防御", () => {
    expect(NEST_API_ROUTES.reportBundle("a/b")).toBe("/reports/a%2Fb");
    expect(NEST_API_ROUTES.reportExportDownload("batch 1", "exp/1")).toBe(
      "/reports/batch%201/exports/exp%2F1",
    );
    expect(NEST_API_ROUTES.reportBundle(".well-known")).toBe("/reports/.well-known");

    for (const [build, field] of [
      [() => NEST_API_ROUTES.reportBundle("."), "batchId"],
      [() => NEST_API_ROUTES.reportBundle(".."), "batchId"],
      [() => NEST_API_ROUTES.reportDimensions(".."), "batchId"],
      [() => NEST_API_ROUTES.reportItems(".."), "batchId"],
      [() => NEST_API_ROUTES.reportExports(".."), "batchId"],
      [() => NEST_API_ROUTES.reportExportDownload("batch-1", ".."), "exportId"],
      [() => NEST_API_ROUTES.reportExportDownload("..", "export-1"), "batchId"],
    ] as const) {
      let caught: unknown;
      try {
        build();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(RouteError);
      expect((caught as RouteError).appError.code).toBe("VALIDATION_ERROR");
      expect((caught as RouteError).appError.detail?.field).toBe(field);
    }
  });
});

describe("forwardJson", () => {
  it("未配置 API_BASE_URL 时抛 NOT_IMPLEMENTED（不发起 fetch）", async () => {
    vi.stubEnv("API_BASE_URL", "");
    const fetchSpy = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchSpy);
    const error = await catchRouteError(
      forwardJson({
        method: "POST",
        apiPath: NEST_API_ROUTES.qaAsk(),
        body: { handoutVersionId: "b3333333-3333-4333-8333-333333333301", question: "什么是栈？" },
        responseSchema: qaAskResponseSchema,
      }),
    );
    expect(error.appError.code).toBe("NOT_IMPLEMENTED");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("转发 JSON：路径 / 方法 / 请求体 / Bearer 令牌 / 契约校验", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () =>
      Response.json(QA_RESPONSE_BODY, { status: 200 }),
    );
    const data = await forwardJson({
      method: "POST",
      apiPath: NEST_API_ROUTES.qaAsk(),
      body: { handoutVersionId: "b3333333-3333-4333-8333-333333333301", question: "什么是栈？" },
      responseSchema: qaAskResponseSchema,
      accessToken: "jwt-test-token",
      fetchImpl: fetchSpy,
    });
    expect(data.outcome).toBe("answered");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(`${API_BASE}/qa/ask`);
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: "Bearer jwt-test-token",
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      handoutVersionId: "b3333333-3333-4333-8333-333333333301",
      question: "什么是栈？",
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("accessToken=null 时不携带 Authorization 头", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () => Response.json(QA_RESPONSE_BODY));
    await forwardJson({
      method: "POST",
      apiPath: NEST_API_ROUTES.qaAsk(),
      body: { handoutVersionId: "b3333333-3333-4333-8333-333333333301", question: "什么是栈？" },
      responseSchema: qaAskResponseSchema,
      accessToken: null,
      fetchImpl: fetchSpy,
    });
    const init = fetchSpy.mock.calls[0]?.[1];
    expect(init?.headers).not.toHaveProperty("Authorization");
  });

  it("上游错误信封保真（code / message / guidance / detail / retryable），未知码归一 UNKNOWN_ERROR", async () => {
    const upstreamTimeout = {
      error: {
        code: "MODEL_TIMEOUT",
        message: "模型响应超时",
        guidance: "请稍后重试",
        retryable: true,
        detail: { field: "question" },
        requestId: "b5555555-5555-4555-8555-555555555502",
      },
    };
    const timeoutError = await catchRouteError(
      forwardJson({
        method: "POST",
        apiPath: NEST_API_ROUTES.qaAsk(),
        body: {},
        responseSchema: qaAskResponseSchema,
        accessToken: null,
        fetchImpl: vi.fn<typeof fetch>(async () => Response.json(upstreamTimeout, { status: 504 })),
      }),
    );
    expect(timeoutError.appError).toMatchObject({
      code: "MODEL_TIMEOUT",
      message: "模型响应超时",
      guidance: "请稍后重试",
      retryable: true,
      detail: { field: "question" },
    });

    const unknownPayload = {
      error: { code: "SOME_FUTURE_CODE", message: "upstream secret detail", retryable: false },
    };
    const unknownError = await catchRouteError(
      forwardJson({
        method: "POST",
        apiPath: NEST_API_ROUTES.qaAsk(),
        body: {},
        responseSchema: qaAskResponseSchema,
        accessToken: null,
        fetchImpl: vi.fn<typeof fetch>(async () => Response.json(unknownPayload, { status: 500 })),
      }),
    );
    expect(unknownError.appError.code).toBe("UNKNOWN_ERROR");
    expect(unknownError.appError.message).not.toContain("upstream secret detail");
    expect(JSON.stringify(unknownError.appError)).not.toContain("SOME_FUTURE_CODE");

    const htmlError = await catchRouteError(
      forwardJson({
        method: "POST",
        apiPath: NEST_API_ROUTES.qaAsk(),
        body: {},
        responseSchema: qaAskResponseSchema,
        accessToken: null,
        fetchImpl: vi.fn<typeof fetch>(
          async () => new Response("<html>internal stack trace</html>", { status: 500 }),
        ),
      }),
    );
    expect(htmlError.appError.code).toBe("UNKNOWN_ERROR");
    expect(JSON.stringify(htmlError.appError)).not.toContain("stack trace");
  });

  it("上游成功但响应不符合契约 → INVALID_RESPONSE", async () => {
    const error = await catchRouteError(
      forwardJson({
        method: "GET",
        apiPath: NEST_API_ROUTES.qaRecords(),
        responseSchema: qaAskResponseSchema,
        accessToken: null,
        fetchImpl: vi.fn<typeof fetch>(async () => Response.json({ unexpected: true })),
      }),
    );
    expect(error.appError.code).toBe("INVALID_RESPONSE");
  });

  it("网络异常 → NETWORK_ERROR（可重试），超时 → SERVICE_UNAVAILABLE（可重试）", async () => {
    const networkError = await catchRouteError(
      forwardJson({
        method: "GET",
        apiPath: NEST_API_ROUTES.evaluationBatches(),
        responseSchema: qaAskResponseSchema,
        accessToken: null,
        fetchImpl: vi.fn<typeof fetch>(async () => {
          throw new TypeError("fetch failed");
        }),
      }),
    );
    expect(networkError.appError).toMatchObject({ code: "NETWORK_ERROR", retryable: true });

    const abortingFetch = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        }),
    );
    const timeoutError = await catchRouteError(
      forwardJson({
        method: "GET",
        apiPath: NEST_API_ROUTES.evaluationBatches(),
        responseSchema: qaAskResponseSchema,
        accessToken: null,
        timeoutMs: 5,
        fetchImpl: abortingFetch,
      }),
    );
    expect(timeoutError.appError).toMatchObject({
      code: "SERVICE_UNAVAILABLE",
      retryable: true,
    });
  });

  it("上游返回 200 响应头后响应体挂起同样按超时归一 SERVICE_UNAVAILABLE（不挂死 BFF）", async () => {
    const hangingBodyFetch = vi.fn<typeof fetch>((_input, init) => {
      const signal = init?.signal;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          signal?.addEventListener("abort", () => {
            controller.error(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        },
      });
      return Promise.resolve(new Response(body, { status: 200 }));
    });
    const error = await catchRouteError(
      forwardJson({
        method: "GET",
        apiPath: NEST_API_ROUTES.evaluationBatches(),
        responseSchema: qaAskResponseSchema,
        accessToken: null,
        timeoutMs: 5,
        fetchImpl: hangingBodyFetch,
      }),
    );
    expect(error.appError).toMatchObject({ code: "SERVICE_UNAVAILABLE", retryable: true });
  });
});

describe("toUpstreamAppError", () => {
  it("合法错误信封原样保留；未知结构归一 UNKNOWN_ERROR", () => {
    const envelope = {
      error: {
        code: "SYNC_DISABLED",
        message: "同步功能已关闭",
        retryable: false,
        guidance: "前往设置开启同步",
        partial: { pagesWithoutText: [2] },
      },
    };
    const parsed = errorEnvelopeSchema.parse(envelope);
    expect(parsed.error.code).toBe("SYNC_DISABLED");

    expect(toUpstreamAppError(envelope, 409)).toMatchObject({
      code: "SYNC_DISABLED",
      message: "同步功能已关闭",
      guidance: "前往设置开启同步",
      retryable: false,
      partial: { pagesWithoutText: [2] },
    });
    expect(toUpstreamAppError({ message: "raw" }, 500).code).toBe("UNKNOWN_ERROR");
  });
});

describe("forwardBinaryStream", () => {
  it("成功时流式转发 Content-Type / Content-Disposition，不泄漏其他上游头", async () => {
    const upstream = new Response("pdf-bytes", {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="report.pdf"',
        "Set-Cookie": "should-not-forward=1",
        "X-Upstream-Internal": "secret",
      },
    });
    const fetchSpy = vi.fn<typeof fetch>(async () => upstream);
    const response = await forwardBinaryStream({
      apiPath: NEST_API_ROUTES.reportExportDownload("batch-1", "export-1"),
      accessToken: "jwt-test-token",
      fetchImpl: fetchSpy,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="report.pdf"');
    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect(response.headers.get("X-Upstream-Internal")).toBeNull();
    await expect(response.text()).resolves.toBe("pdf-bytes");
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(`${API_BASE}/reports/batch-1/exports/export-1`);
    expect(init?.method).toBe("GET");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer jwt-test-token" });
  });

  it("上游 text/html + inline 等非允许类型被降级为泛二进制附件下载（防同源页面注入）", async () => {
    const upstream = new Response("<html><script>alert(1)</script></html>", {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Disposition": "inline",
      },
    });
    const response = await forwardBinaryStream({
      apiPath: NEST_API_ROUTES.reportExportDownload("batch-1", "export-1"),
      accessToken: null,
      fetchImpl: vi.fn<typeof fetch>(async () => upstream),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(response.headers.get("Content-Disposition")).toBe("attachment");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("上游发完错误响应头后挂起错误体同样按超时归一 SERVICE_UNAVAILABLE（阻塞 3 回归）", async () => {
    const hangingErrorBodyFetch = vi.fn<typeof fetch>((_input, init) => {
      const signal = init?.signal;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          signal?.addEventListener("abort", () => {
            controller.error(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        },
      });
      return Promise.resolve(new Response(body, { status: 502 }));
    });
    const error = await catchRouteError(
      forwardBinaryStream({
        apiPath: NEST_API_ROUTES.reportExportDownload("batch-1", "export-1"),
        accessToken: null,
        timeoutMs: 5,
        fetchImpl: hangingErrorBodyFetch,
      }),
    );
    expect(error.appError).toMatchObject({ code: "SERVICE_UNAVAILABLE", retryable: true });
  });

  it("上游错误信封归一为 RouteError（未知结构 → UNKNOWN_ERROR）", async () => {
    const error = await catchRouteError(
      forwardBinaryStream({
        apiPath: NEST_API_ROUTES.reportExportDownload("batch-1", "export-1"),
        accessToken: null,
        fetchImpl: vi.fn<typeof fetch>(async () =>
          Response.json(
            { error: { code: "REPORT_NOT_FOUND", message: "未找到指定报告", retryable: false } },
            { status: 404 },
          ),
        ),
      }),
    );
    expect(error.appError.code).toBe("REPORT_NOT_FOUND");
  });

  it("未配置 API_BASE_URL 时抛 NOT_IMPLEMENTED", async () => {
    vi.stubEnv("API_BASE_URL", "");
    const error = await catchRouteError(
      forwardBinaryStream({ apiPath: NEST_API_ROUTES.reportExportDownload("b", "e") }),
    );
    expect(error.appError.code).toBe("NOT_IMPLEMENTED");
  });
});

describe("handleBffRoute 错误归一与脱敏日志", () => {
  it("未知内部异常 → INTERNAL_ERROR + requestId，不泄漏异常原文或堆栈", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const response = await handleBffRoute({ method: "POST", route: "/api/qa/ask" }, () => {
      throw new Error("database password=hunter2 at C:\\secret\\path.ts:10");
    });
    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const payload = errorEnvelopeSchema.parse(await response.json());
    expect(payload.error.code).toBe("INTERNAL_ERROR");
    expect(payload.error.requestId).toBeDefined();
    expect(JSON.stringify(payload)).not.toContain("hunter2");
    expect(JSON.stringify(payload)).not.toContain("secret");
    expect(JSON.stringify(payload)).not.toContain("path.ts");

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logLine = String(errorSpy.mock.calls[0]?.[0]);
    expect(logLine).not.toContain("hunter2");
    expect(logLine).not.toContain("secret");
    const logRecord = JSON.parse(logLine) as Record<string, unknown>;
    expect(Object.keys(logRecord).toSorted()).toEqual([
      "durationMs",
      "errorCode",
      "event",
      "method",
      "requestId",
      "route",
      "status",
    ]);
    expect(logRecord).toMatchObject({
      event: "bff.request",
      method: "POST",
      route: "/api/qa/ask",
      status: 500,
      errorCode: "INTERNAL_ERROR",
    });
    expect(infoSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("成功响应强制 Cache-Control: no-store；4xx 记 warn 级脱敏日志（路由模板不含查询值 / 正文）", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const okResponse = await handleBffRoute(
      { method: "GET", route: "/api/health" },
      () =>
        new Response(JSON.stringify({ status: "ok" }), {
          headers: { "Content-Type": "application/json" },
        }),
    );
    expect(okResponse.headers.get("Cache-Control")).toBe("no-store");
    const okLog = JSON.parse(String(infoSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(okLog.status).toBe(200);
    expect(okLog).not.toHaveProperty("errorCode");

    const badResponse = await handleBffRoute(
      { method: "GET", route: "/api/reports/[batchId]" },
      () => {
        parseInput(
          {
            safeParse: () => ({ success: false, error: { issues: [{ path: ["batchId"] }] } }),
          } as never,
          {},
          "参数不合法",
        );
        return jsonResponse({});
      },
    );
    expect(badResponse.status).toBe(400);
    const badLog = JSON.parse(String(warnSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(badLog).toMatchObject({
      route: "/api/reports/[batchId]",
      status: 400,
      errorCode: "VALIDATION_ERROR",
    });
  });

  it("日志记录只包含白名单元数据字段", () => {
    const record = formatBffLogRecord({
      requestId: "b5555555-5555-4555-8555-555555555502",
      method: "POST",
      route: "/api/qa/ask",
      status: 200,
      durationMs: 12,
      errorCode: "MODEL_TIMEOUT",
    });
    expect(record).toEqual({
      event: "bff.request",
      requestId: "b5555555-5555-4555-8555-555555555502",
      method: "POST",
      route: "/api/qa/ask",
      status: 200,
      durationMs: 12,
      errorCode: "MODEL_TIMEOUT",
    });
  });
});
