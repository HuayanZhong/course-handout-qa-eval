/**
 * BFF → NestJS 转发（FOMA-33 计划 v2 §3.7 / T10）。
 *
 * 边界：
 * - 目标地址只读服务端环境变量 `API_BASE_URL`（不得加 `NEXT_PUBLIC_` 前缀，不经渲染端）；
 * - 只做请求转发（携带 BFF 会话的 Supabase JWT 放 `Authorization: Bearer`）、响应校验与错误归一；
 * - 不持 secret key、不调模型、不直连 PostgreSQL / Storage，不向前端暴露 PostgREST / Data API；
 * - 上游错误统一为 `{ error: AppError }`，未知错误码归一 `UNKNOWN_ERROR`，HTTP 状态引用
 *   `ERROR_CODE_HTTP_STATUS` 同一映射表；不把上游原文 / 堆栈透传响应或 DOM；
 * - 超时与网络错误归一为 `SERVICE_UNAVAILABLE` / `NETWORK_ERROR`。
 */
import {
  ERROR_CODE_DEFAULT_MESSAGES,
  errorEnvelopeSchema,
  normalizeErrorCode,
  type AppError,
} from "@handout/contracts";

import { getBffSession } from "./auth/session";
import { createAppError, RouteError, throwRouteError, type SafeParseSchema } from "./http";

export const API_BASE_URL_ENV_NAME = "API_BASE_URL";
export const DEFAULT_FORWARD_TIMEOUT_MS = 15_000;

/**
 * 同源 BFF 路由 → NestJS REST 路径映射表（集中此处；待模块 3/4/5 计划冻结后只改本表）。
 * NestJS 当前无全局前缀（见 `apps/api/src/modules/qa/qa.controller.ts` 的 `POST /qa/ask`）。
 */
export const NEST_API_ROUTES = {
  qaAsk: () => "/qa/ask",
  qaRecords: () => "/qa/records",
  evaluationBatches: () => "/evaluation/batches",
  evaluationEvents: () => "/evaluation/batches/events",
  evaluationOptions: () => "/evaluation/options",
  reportBundle: (batchId: string) => `/reports/${encodeURIComponent(batchId)}`,
  reportDimensions: (batchId: string) => `/reports/${encodeURIComponent(batchId)}/dimensions`,
  reportErrorTypes: (batchId: string) => `/reports/${encodeURIComponent(batchId)}/error-types`,
  reportItems: (batchId: string) => `/reports/${encodeURIComponent(batchId)}/items`,
  reportExports: (batchId: string) => `/reports/${encodeURIComponent(batchId)}/exports`,
  reportExportDownload: (batchId: string, exportId: string) =>
    `/reports/${encodeURIComponent(batchId)}/exports/${encodeURIComponent(exportId)}`,
  knowledgeBaseStatus: () => "/knowledge-base/status",
} as const;

/** 解析转发目标基址：仅接受 http(s)、不带 URL 凭据；缺失 / 非法返回 null（按未接入处理）。 */
export function resolveApiBaseUrl(
  raw: string | undefined = process.env.API_BASE_URL,
): string | null {
  if (raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed === "") {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return null;
  }
  const pathname = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${pathname}`;
}

function requireNestApiBaseUrl(): string {
  const baseUrl = resolveApiBaseUrl();
  if (baseUrl === null) {
    throwRouteError("NOT_IMPLEMENTED", {
      message: "云端服务尚未接入（未配置 API_BASE_URL）",
      guidance: "请在本机服务端环境配置 API_BASE_URL 指向 NestJS 服务后重试",
    });
  }
  return baseUrl;
}

function isAbortError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const name = (error as { name?: unknown }).name;
  return name === "AbortError" || name === "TimeoutError";
}

async function readJsonSafely(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.trim() === "") {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** 上游错误体归一：合法 `{ error }` 信封保真（code / detail / partial / guidance / retryable）；否则 `UNKNOWN_ERROR`。 */
export function toUpstreamAppError(payload: unknown, status: number): AppError {
  const parsed = errorEnvelopeSchema.safeParse(payload);
  if (parsed.success) {
    const code = normalizeErrorCode(parsed.data.error.code);
    return createAppError(code, {
      message: code === parsed.data.error.code ? parsed.data.error.message : undefined,
      retryable: parsed.data.error.retryable,
      ...(parsed.data.error.guidance === undefined ? {} : { guidance: parsed.data.error.guidance }),
      ...(parsed.data.error.detail === undefined ? {} : { detail: parsed.data.error.detail }),
      ...(parsed.data.error.partial === undefined ? {} : { partial: parsed.data.error.partial }),
    });
  }
  return createAppError("UNKNOWN_ERROR", {
    message: status >= 500 ? "上游服务异常，请稍后重试" : ERROR_CODE_DEFAULT_MESSAGES.UNKNOWN_ERROR,
  });
}

export interface ForwardJsonOptions<T> {
  method: "GET" | "POST";
  apiPath: string;
  /** 已编码查询串（不含前导 `?`）。 */
  search?: string;
  body?: unknown;
  responseSchema: SafeParseSchema<T>;
  /** `undefined` = 从 BFF 会话读取；测试可显式注入。 */
  accessToken?: string | null;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

async function resolveAccessToken(explicit: string | null | undefined): Promise<string | null> {
  if (explicit !== undefined) {
    return explicit;
  }
  const { accessToken } = await getBffSession();
  return accessToken;
}

async function requestUpstream(
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      method: init.method,
      headers: init.headers,
      ...(init.body === undefined ? {} : { body: init.body }),
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted || isAbortError(error)) {
      throwRouteError("SERVICE_UNAVAILABLE", {
        message: "上游服务响应超时，请稍后重试",
        retryable: true,
      });
    }
    throwRouteError("NETWORK_ERROR", {
      message: "无法连接上游服务，请检查网络或服务状态",
      retryable: true,
    });
  } finally {
    clearTimeout(timer);
  }
}

/** 转发 JSON 请求：成功按 `responseSchema` 校验后返回契约 DTO；失败抛 `RouteError`（统一错误信封）。 */
export async function forwardJson<T>(options: ForwardJsonOptions<T>): Promise<T> {
  const baseUrl = requireNestApiBaseUrl();
  const accessToken = await resolveAccessToken(options.accessToken);
  const fetchImpl = options.fetchImpl ?? fetch;
  const url = `${baseUrl}${options.apiPath}${options.search === undefined ? "" : `?${options.search}`}`;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (accessToken !== null) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const response = await requestUpstream(
    url,
    {
      method: options.method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    },
    options.timeoutMs ?? DEFAULT_FORWARD_TIMEOUT_MS,
    fetchImpl,
  );
  const payload = await readJsonSafely(response);
  if (!response.ok) {
    throw new RouteError(toUpstreamAppError(payload, response.status));
  }
  const parsed = options.responseSchema.safeParse(payload);
  if (!parsed.success) {
    throwRouteError("INVALID_RESPONSE", { message: "上游响应不符合契约" });
  }
  return parsed.data;
}

export interface ForwardStreamOptions {
  apiPath: string;
  search?: string;
  accessToken?: string | null;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * 导出产物下载流式转发（经 NestJS，不直连 Storage / 签名 URL）：
 * 透传 `Content-Type` 与 `Content-Disposition`（作为展示名），其余上游响应头不透传；失败按统一错误信封返回。
 */
export async function forwardBinaryStream(options: ForwardStreamOptions): Promise<Response> {
  const baseUrl = requireNestApiBaseUrl();
  const accessToken = await resolveAccessToken(options.accessToken);
  const fetchImpl = options.fetchImpl ?? fetch;
  const url = `${baseUrl}${options.apiPath}${options.search === undefined ? "" : `?${options.search}`}`;
  const headers: Record<string, string> = {
    Accept: "application/octet-stream, application/pdf, text/csv",
  };
  if (accessToken !== null) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const response = await requestUpstream(
    url,
    { method: "GET", headers },
    options.timeoutMs ?? DEFAULT_FORWARD_TIMEOUT_MS,
    fetchImpl,
  );
  if (!response.ok) {
    const payload = await readJsonSafely(response);
    throw new RouteError(toUpstreamAppError(payload, response.status));
  }
  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  const contentType = response.headers.get("content-type");
  if (contentType !== null) {
    responseHeaders.set("Content-Type", contentType);
  }
  const disposition = response.headers.get("content-disposition");
  if (disposition !== null) {
    responseHeaders.set("Content-Disposition", disposition);
  }
  return new Response(response.body, { status: 200, headers: responseHeaders });
}
