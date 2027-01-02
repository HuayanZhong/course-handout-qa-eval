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

function extractFirstIssueField(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("issues" in error)) {
    return undefined;
  }
  const issues = (error as { issues?: unknown }).issues;
  if (!Array.isArray(issues) || issues.length === 0) {
    return undefined;
  }
  const first: unknown = issues[0];
  if (typeof first !== "object" || first === null || !("path" in first)) {
    return undefined;
  }
  const path = (first as { path?: unknown }).path;
  if (!Array.isArray(path) || path.length === 0) {
    return undefined;
  }
  return path.map(String).join(".");
}

function isZodIssueError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const candidate = error as { name?: unknown; issues?: unknown };
  return candidate.name === "ZodError" || Array.isArray(candidate.issues);
}

/** 校验入参：失败抛 `RouteError(VALIDATION_ERROR)`，`detail.field` 为字段路径（不含值）。 */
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
  const field = extractFirstIssueField(result.error) ?? fallbackField;
  throw new RouteError(
    createAppError("VALIDATION_ERROR", {
      message,
      ...(field === undefined ? {} : { detail: { field } }),
    }),
  );
}

/** 解析 JSON 请求体；非法 JSON 归一 `VALIDATION_ERROR`（不回显正文）。 */
export async function readJsonBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.trim() === "") {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throwRouteError("VALIDATION_ERROR", { message: "请求体必须为合法 JSON" });
  }
}

export function jsonResponse<T>(body: T, status = 200, headers: HeadersInit = {}): Response {
  return Response.json(body, {
    status,
    headers: { ...NO_STORE_HEADERS, ...(headers as Record<string, string>) },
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
