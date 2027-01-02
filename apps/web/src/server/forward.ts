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
import {
  NO_STORE_HEADERS,
  RouteError,
  createAppError,
  throwRouteError,
  type SafeParseSchema,
} from "./http";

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

function isLoopbackHostname(hostname: string): boolean {
  if (hostname === "localhost" || hostname === "::1" || hostname === "[::1]") {
    return true;
  }
  return /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

/**
 * 解析转发目标基址：
 * - 仅接受 http(s)，且不带 URL 凭据；
 * - 明文 `http:` 仅允许回环地址（本机 NestJS），其余必须 `https:`（P1 转发 Supabase JWT 时禁止明文出网）；
 * - 缺失 / 非法返回 null（按未接入处理）。
 */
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
  if (parsed.protocol === "http:" && !isLoopbackHostname(parsed.hostname)) {
    return null;
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return null;
  }
  const pathname = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${pathname}`;
}

/** 读取并校验 `API_BASE_URL`；未配置时抛 `NOT_IMPLEMENTED`（由路由层转错误信封）。 */
export function requireNestApiBaseUrl(): string {
  const baseUrl = resolveApiBaseUrl();
  if (baseUrl === null) {
    throwRouteError("NOT_IMPLEMENTED", {
      message: "云端服务尚未接入（未配置 API_BASE_URL）",
      guidance: "请在本机服务端环境配置 API_BASE_URL 指向 NestJS 服务后重试",
    });
  }
  return baseUrl;
}

/** 解析转发用令牌：显式传入优先，否则读取 BFF 会话（仅服务端内存 / Cookie）。 */
export async function resolveUpstreamAccessToken(
  explicit: string | null | undefined,
): Promise<string | null> {
  if (explicit !== undefined) {
    return explicit;
  }
  const { accessToken } = await getBffSession();
  return accessToken;
}

/** 构造上游请求头（统一 Accept / 可选 JSON Content-Type / Bearer 令牌）。 */
export function buildUpstreamHeaders(options: {
  accept: string;
  accessToken: string | null;
  jsonBody?: boolean;
}): Record<string, string> {
  const headers: Record<string, string> = { Accept: options.accept };
  if (options.jsonBody === true) {
    headers["Content-Type"] = "application/json";
  }
  if (options.accessToken !== null) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }
  return headers;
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

interface UpstreamRequestBase {
  apiPath: string;
  search?: string;
  /** `undefined` = 从 BFF 会话读取；测试可显式注入。 */
  accessToken?: string | null;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

async function prepareUpstreamRequest(
  options: UpstreamRequestBase,
  accept: string,
  jsonBody: boolean,
): Promise<{ url: string; headers: Record<string, string>; fetchImpl: typeof fetch }> {
  const baseUrl = requireNestApiBaseUrl();
  const accessToken = await resolveUpstreamAccessToken(options.accessToken);
  const url = `${baseUrl}${options.apiPath}${options.search === undefined ? "" : `?${options.search}`}`;
  return {
    url,
    headers: buildUpstreamHeaders({ accept, accessToken, jsonBody }),
    fetchImpl: options.fetchImpl ?? fetch,
  };
}

/** 上游 JSON 请求：超时覆盖「响应头 + 读取完整响应体」（防上游发完 200 头后挂起导致 BFF 挂死）。 */
async function requestJsonWithinTimeout<T>(
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  timeoutMs: number,
  fetchImpl: typeof fetch,
  consume: (response: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: init.method,
      headers: init.headers,
      ...(init.body === undefined ? {} : { body: init.body }),
      signal: controller.signal,
    });
    return await consume(response);
  } catch (error) {
    if (error instanceof RouteError) {
      throw error;
    }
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

/** 上游二进制流请求：超时覆盖到响应头返回（导出流式下载的大文件不设整体截止时间）。 */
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

export interface ForwardJsonOptions<T> extends UpstreamRequestBase {
  method: "GET" | "POST";
  body?: unknown;
  responseSchema: SafeParseSchema<T>;
}

/** 转发 JSON 请求：成功按 `responseSchema` 校验后返回契约 DTO；失败抛 `RouteError`（统一错误信封）。 */
export async function forwardJson<T>(options: ForwardJsonOptions<T>): Promise<T> {
  const { url, headers, fetchImpl } = await prepareUpstreamRequest(
    options,
    "application/json",
    options.body !== undefined,
  );
  return requestJsonWithinTimeout(
    url,
    {
      method: options.method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    },
    options.timeoutMs ?? DEFAULT_FORWARD_TIMEOUT_MS,
    fetchImpl,
    async (response) => {
      const payload = await readJsonSafely(response);
      if (!response.ok) {
        throw new RouteError(toUpstreamAppError(payload, response.status));
      }
      const parsed = options.responseSchema.safeParse(payload);
      if (!parsed.success) {
        throwRouteError("INVALID_RESPONSE");
      }
      return parsed.data;
    },
  );
}

export type ForwardStreamOptions = UpstreamRequestBase;

/**
 * 导出产物下载流式转发（经 NestJS，不直连 Storage / 签名 URL）：
 * 透传 `Content-Type` 与 `Content-Disposition`（作为展示名），其余上游响应头不透传；失败按统一错误信封返回。
 */
export async function forwardBinaryStream(options: ForwardStreamOptions): Promise<Response> {
  const { url, headers, fetchImpl } = await prepareUpstreamRequest(
    options,
    "application/octet-stream, application/pdf, text/csv",
    false,
  );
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
  const responseHeaders = new Headers({
    ...NO_STORE_HEADERS,
    // 同源流式响应强制下载 + 嗅探保护：不被上游的 text/html / inline 响应改写为同源页面渲染。
    "X-Content-Type-Options": "nosniff",
    "Content-Type": sanitizeDownloadContentType(response.headers.get("content-type")),
    "Content-Disposition": sanitizeAttachmentDisposition(
      response.headers.get("content-disposition"),
    ),
  });
  return new Response(response.body, { status: 200, headers: responseHeaders });
}

const ALLOWED_DOWNLOAD_CONTENT_TYPES: ReadonlySet<string> = new Set([
  "application/pdf",
  "text/csv",
  "application/octet-stream",
]);

/** 导出产物仅允许已知二进制 / 表格类型；其余（如 text/html、image/svg+xml）退回泛二进制下载。 */
function sanitizeDownloadContentType(raw: string | null): string {
  if (raw === null) {
    return "application/octet-stream";
  }
  const mediaType = raw.split(";")[0]?.trim().toLowerCase() ?? "";
  return ALLOWED_DOWNLOAD_CONTENT_TYPES.has(mediaType) ? raw : "application/octet-stream";
}

/** 始终以 `attachment` 下载（保留下游附件文件名；`inline` / 缺失时强制 `attachment` 并清理换行）。 */
function sanitizeAttachmentDisposition(raw: string | null): string {
  if (raw === null) {
    return "attachment";
  }
  const cleaned = raw.replace(/[\r\n]+/g, " ").trim();
  return /^attachment\b/i.test(cleaned) ? cleaned : "attachment";
}
