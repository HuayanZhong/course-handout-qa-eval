import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as postAuthLogout } from "../../src/app/api/auth/logout/route";
import { POST as postQaAsk } from "../../src/app/api/qa/ask/route";
import { MAX_JSON_BODY_BYTES, readJsonBody } from "../../src/server/http";
import { RouteError } from "../../src/server/http";

import { BFF_BASE_URL, expectErrorEnvelope } from "./helpers";

const FIXTURE_VERSION_ID = "b3333333-3333-4333-8333-333333333301";

function buildRequest(
  path: string,
  options: {
    headers?: Record<string, string>;
    body?: BodyInit | null;
    method?: string;
  } = {},
): Request {
  return new Request(`${BFF_BASE_URL}${path}`, {
    method: options.method ?? "POST",
    headers: options.headers,
    body: options.body,
  });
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

describe("本地 BFF 写请求防护（同源校验 / Content-Type / 请求体上限）", () => {
  it("跨站 Origin 或 Sec-Fetch-Site: cross-site 的 POST 被拒绝为 403 FORBIDDEN", async () => {
    const crossOriginRequest = buildRequest("/api/qa/ask", {
      headers: {
        Host: "localhost:3000",
        Origin: "https://evil.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ handoutVersionId: FIXTURE_VERSION_ID, question: "什么是栈？" }),
    });
    const crossOriginResponse = await postQaAsk(crossOriginRequest);
    const crossOriginError = await expectErrorEnvelope(crossOriginResponse, 403, "FORBIDDEN");
    expect(crossOriginError.requestId).toBeDefined();

    const crossSiteRequest = buildRequest("/api/qa/ask", {
      headers: { "Sec-Fetch-Site": "cross-site", "Content-Type": "application/json" },
      body: JSON.stringify({ handoutVersionId: FIXTURE_VERSION_ID, question: "什么是栈？" }),
    });
    await expectErrorEnvelope(await postQaAsk(crossSiteRequest), 403, "FORBIDDEN");

    const logoutCrossOrigin = buildRequest("/api/auth/logout", {
      headers: { Host: "localhost:3000", Origin: "https://evil.example" },
    });
    await expectErrorEnvelope(await postAuthLogout(logoutCrossOrigin), 403, "FORBIDDEN");
  });

  it("同源 Origin 与 Host 一致的 POST 正常放行", async () => {
    const request = buildRequest("/api/qa/ask", {
      headers: {
        Host: "localhost:3000",
        Origin: "http://localhost:3000",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ handoutVersionId: FIXTURE_VERSION_ID, question: "什么是栈？" }),
    });
    const response = await postQaAsk(request);
    expect(response.status).toBe(200);
  });

  it("非 application/json 的请求体被拒绝（VALIDATION_ERROR）", async () => {
    const request = buildRequest("/api/qa/ask", {
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ handoutVersionId: FIXTURE_VERSION_ID, question: "什么是栈？" }),
    });
    const error = await expectErrorEnvelope(await postQaAsk(request), 400, "VALIDATION_ERROR");
    expect(error.message).toContain("application/json");
  });

  it("声明或实际超过 1 MiB 的请求体被拒绝且不缓冲完整内容", async () => {
    const declaredTooLarge = buildRequest("/api/qa/ask", {
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(MAX_JSON_BODY_BYTES + 1),
      },
      body: "{}",
    });
    const declaredError = await readJsonBody(declaredTooLarge).then(
      () => {
        throw new Error("expected rejection");
      },
      (error: unknown) => error as RouteError,
    );
    expect(declaredError.appError.code).toBe("VALIDATION_ERROR");
    expect(declaredError.appError.message).toContain("请求体过大");

    const hugeBody = `{"question":"${"x".repeat(MAX_JSON_BODY_BYTES + 10)}"}`;
    const streamedTooLarge = buildRequest("/api/qa/ask", {
      headers: { "Content-Type": "application/json" },
      body: hugeBody,
    });
    const streamedError = await readJsonBody(streamedTooLarge).then(
      () => {
        throw new Error("expected rejection");
      },
      (error: unknown) => error as RouteError,
    );
    expect(streamedError.appError.code).toBe("VALIDATION_ERROR");
    expect(streamedError.appError.message).toContain("请求体过大");
  });
});
