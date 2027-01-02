/**
 * BFF Route Handler 公共工具（FOMA-33 计划 v2 §3.3 / §3.7 / §3.8）：
 *
 * - 统一 `Cache-Control: no-store`；
 * - 统一错误响应 `{ error: AppError }` + HTTP 状态码（映射引用 `@handout/contracts` 的
 *   `ERROR_CODE_HTTP_STATUS`，与 NestJS 统一异常过滤器同源），所有 HTTP 错误响应必带 `requestId`；
 * - 入参用契约 Zod schema 校验（任何校验失败归一 `VALIDATION_ERROR` + `detail.field`，不泄露值）；
 * - 未知 / 内部异常归一 `INTERNAL_ERROR`，不把堆栈或上游原文透传响应或 DOM；
 * - 日志只记脱敏元数据（见 `./log.ts`）。
 */
import {
  ERROR_CODE_DEFAULT_MESSAGES,
  ERROR_CODE_HTTP_STATUS,
  ERROR_CODE_RETRYABLE,
  appErrorSchema,
  type AppError,
  type ErrorCode,
} from "@handout/contracts";

import { createRequestId } from "@/lib/request-id";
import { logBffRequest } from "./log";

export const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

/** 契约 Zod schema 的最小结构约束（`safeParse`），避免在 apps/web 直接依赖 zod。 */
export interface SafeParseSchema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false; error: unknown };
}

export interface AppErrorOverrides {
  message?: string;
  guidance?: string;
  retryable?: boolean;
  detail?: AppError["detail"];
  partial?: AppError["partial"];
  requestId?: string;
}

/** 构造 `AppError`：缺省文案 / 可重试性来自 `ERROR_CODES` 单一来源。 */
export function createAppError(code: ErrorCode, overrides: AppErrorOverrides = {}): AppError {
  const error: AppError = {
    code,
    message: overrides.message ?? ERROR_CODE_DEFAULT_MESSAGES[code],
    retryable: overrides.retryable ?? ERROR_CODE_RETRYABLE[code],
  };
  if (overrides.guidance !== undefined) {
    error.guidance = overrides.guidance;
  }
  if (overrides.detail !== undefined && Object.keys(overrides.detail).length > 0) {
    error.detail = overrides.detail;
  }
  if (overrides.partial !== undefined) {
    error.partial = overrides.partial;
  }
  if (overrides.requestId !== undefined) {
    error.requestId = overrides.requestId;
  }
  return error;
}

/** 路由内业务错误：抛出后由 `handleBffRoute` 统一转成错误信封（保留 code / detail / retryable）。 */
export class RouteError extends Error {
  readonly appError: AppError;

  constructor(appError: AppError) {
    super(appError.message);
    this.name = "RouteError";
    this.appError = appError;
  }
}

export function throwRouteError(code: ErrorCode, overrides: AppErrorOverrides = {}): never {
  throw new RouteError(createAppError(code, overrides));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function extractFirstIssueField(error: unknown): string | undefined {
  const issues = isRecord(error) && Array.isArray(error.issues) ? error.issues : [];
  const first: unknown = issues[0];
  const path = isRecord(first) && Array.isArray(first.path) ? first.path : [];
  return path.length === 0 ? undefined : path.map(String).join(".");
}

function isZodIssueError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const candidate = error as { name?: unknown; issues?: unknown };
  return candidate.name === "ZodError" || Array.isArray(candidate.issues);
}

function hasIssueList(error: unknown): boolean {
  return isRecord(error) && Array.isArray(error.issues) && error.issues.length > 0;
}

/**
 * 校验入参：失败抛 `RouteError(VALIDATION_ERROR)`，`detail.field` 为字段路径（不含值）。
 * 结构化 Zod 校验错误只上报首个带路径的字段；`unrecognized_keys`（路径为空）等无路径问题不上报误导性字段。
 * `fallbackField` 仅在抛出物不是结构化校验错误时使用。
 */
export function parseInput<T>(
  schema: SafeParseSchema<T>,
  input: unknown,
  message: string = ERROR_CODE_DEFAULT_MESSAGES.VALIDATION_ERROR,
  fallbackField?: string,
): T {
  const result = schema.safeParse(input);
  if (result.success) {
    return result.data;
  }
  const structuredIssues = hasIssueList(result.error);
  const field =
    extractFirstIssueField(result.error) ?? (structuredIssues ? undefined : fallbackField);
  throw new RouteError(
    createAppError("VALIDATION_ERROR", {
      message,
      ...(field === undefined ? {} : { detail: { field } }),
    }),
  );
}

/** JSON 请求体上限（1 MiB，防本地 BFF 进程被超大请求体耗尽内存）。 */
export const MAX_JSON_BODY_BYTES = 1024 * 1024;

async function readBodyTextWithinLimit(request: Request): Promise<string> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_JSON_BODY_BYTES) {
      throwRouteError("VALIDATION_ERROR", { message: "请求体过大（上限 1 MiB）" });
    }
  }
  if (request.body === null) {
    return "";
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    totalBytes += value.byteLength;
    if (totalBytes > MAX_JSON_BODY_BYTES) {
      await reader.cancel();
      throwRouteError("VALIDATION_ERROR", { message: "请求体过大（上限 1 MiB）" });
    }
    chunks.push(value);
  }
  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

/**
 * 同源写请求校验（本地 BFF 防跨站请求）：
 * 浏览器携带 `Origin` 时必须与请求 `Host` 一致；无 `Origin` 但 `Sec-Fetch-Site: cross-site` 同样拒绝。
 * 同源 fetch / 非浏览器调用（无该头）不受影响。
 */
export function assertSameOriginRequest(request: Request): void {
  const origin = request.headers.get("origin");
  if (origin === null) {
    if (request.headers.get("sec-fetch-site") === "cross-site") {
      throwRouteError("FORBIDDEN", {
        message: "已拒绝跨站请求",
        guidance: "请从本机应用界面发起操作",
      });
    }
    return;
  }
  const host = request.headers.get("host");
  let originHost: string | null = null;
  try {
    originHost = new URL(origin).host;
  } catch {
    originHost = null;
  }
  if (host === null || originHost === null || originHost !== host) {
    throwRouteError("FORBIDDEN", {
      message: "已拒绝跨站请求",
      guidance: "请从本机应用界面发起操作",
    });
  }
}

/**
 * 解析 JSON 请求体：
 * - 先做同源校验（防本地 BFF 跨站请求）与大小上限；
 * - 空体返回 `undefined`（由调用方决定是否必填）；
 * - 非空体必须声明 `Content-Type: application/json`，非法 JSON 归一 `VALIDATION_ERROR`（不回显正文）。
 */
export async function readJsonBody(request: Request): Promise<unknown> {
  assertSameOriginRequest(request);
  const text = await readBodyTextWithinLimit(request);
  if (text.trim() === "") {
    return undefined;
  }
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throwRouteError("VALIDATION_ERROR", {
      message: "请求体必须使用 Content-Type: application/json",
    });
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throwRouteError("VALIDATION_ERROR", { message: "请求体必须为合法 JSON" });
  }
}

export function jsonResponse<T>(
  body: T,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return Response.json(body, {
    status,
    headers: { ...NO_STORE_HEADERS, ...headers },
  });
}

export function errorResponse(error: AppError, status?: number): Response {
  return Response.json(
    { error },
    {
      status: status ?? ERROR_CODE_HTTP_STATUS[error.code],
      headers: NO_STORE_HEADERS,
    },
  );
}

/** 把任意抛出物归一为携带 `requestId` 的 `AppError`（未知 / 内部异常不外泄原文）。 */
export function toAppError(error: unknown, requestId: string): AppError {
  if (error instanceof RouteError) {
    return { ...error.appError, requestId };
  }
  if (isZodIssueError(error)) {
    const field = extractFirstIssueField(error);
    return createAppError("VALIDATION_ERROR", {
      ...(field === undefined ? {} : { detail: { field } }),
      requestId,
    });
  }
  const parsed = appErrorSchema.safeParse(error);
  if (parsed.success) {
    return { ...parsed.data, requestId };
  }
  return createAppError("INTERNAL_ERROR", { requestId });
}

function withNoStore(response: Response): Response {
  if (response.headers.get("Cache-Control") === "no-store") {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export interface BffRouteMeta {
  method: "GET" | "POST";
  /** 路由模板（不含查询值 / 正文；用于脱敏日志）。 */
  route: string;
}

/**
 * BFF Route Handler 统一外壳：生成 `requestId`、计时、捕获异常归一错误信封、强制 `no-store`、记录脱敏日志。
 */
export async function handleBffRoute(
  meta: BffRouteMeta,
  handler: (requestId: string) => Promise<Response> | Response,
): Promise<Response> {
  const requestId = createRequestId();
  const startedAt = Date.now();
  let status = 500;
  let errorCode: string | undefined;
  try {
    const response = await handler(requestId);
    status = response.status;
    return withNoStore(response);
  } catch (error) {
    const appError = toAppError(error, requestId);
    status = ERROR_CODE_HTTP_STATUS[appError.code];
    errorCode = appError.code;
    return errorResponse(appError, status);
  } finally {
    logBffRequest({
      requestId,
      method: meta.method,
      route: meta.route,
      status,
      durationMs: Date.now() - startedAt,
      ...(errorCode === undefined ? {} : { errorCode }),
    });
  }
}
