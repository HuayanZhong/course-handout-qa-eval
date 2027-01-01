import type { ErrorCode } from "@handout/contracts";

import type { ModelStage } from "./provider.types";

/** 模型异常可映射的错误码子集（不包含 schema_invalid —— 那属于重生成路径）。 */
export type ModelFailureCode = Extract<
  ErrorCode,
  "MODEL_UNAVAILABLE" | "MODEL_TIMEOUT" | "RATE_LIMITED"
>;

/**
 * 模型调用异常（仅供服务端内部与统一错误过滤器使用）。
 * 不携带上游原始错误消息 / 响应体，避免透传客户端或进入日志 / trace（架构师 C8-3）。
 */
export class ModelCallError extends Error {
  readonly code: ModelFailureCode;
  readonly stage: ModelStage;
  /** 是否属于可做传输级重试的瞬时故障（仅连接失败 / 5xx）。 */
  readonly transportRetryable: boolean;

  constructor(
    code: ModelFailureCode,
    stage: ModelStage,
    options: { transportRetryable?: boolean } = {},
  ) {
    super(`model ${stage} call failed: ${code}`);
    this.name = "ModelCallError";
    this.code = code;
    this.stage = stage;
    this.transportRetryable = options.transportRetryable ?? false;
  }
}

const CONNECTION_FAILURE_CODES: ReadonlySet<string> = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ECONNABORTED",
  "EPIPE",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EAI_AGAIN",
  "UND_ERR_SOCKET",
  "UND_ERR_CLOSED",
]);

function readStringProperty(value: unknown, key: string): string | undefined {
  if (value === null || typeof value !== "object") {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const field = record[key];
  return typeof field === "string" ? field : undefined;
}

function readNumberProperty(value: unknown, key: string): number | undefined {
  if (value === null || typeof value !== "object") {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const field = record[key];
  return typeof field === "number" ? field : undefined;
}

function readStatus(error: unknown): number | undefined {
  const direct = readNumberProperty(error, "status") ?? readNumberProperty(error, "statusCode");
  if (direct !== undefined) {
    return direct;
  }
  if (error !== null && typeof error === "object") {
    const response = (error as Record<string, unknown>).response;
    return readNumberProperty(response, "status");
  }
  return undefined;
}

function isTimeoutLike(
  error: unknown,
  name: string,
  code: string | undefined,
  message: string,
): boolean {
  if (
    name === "AbortError" ||
    name === "TimeoutError" ||
    name === "APIConnectionTimeoutError" ||
    name.includes("Timeout")
  ) {
    return true;
  }
  if (code === "ETIMEDOUT") {
    return true;
  }
  return /\btimed?\s*out\b/i.test(message);
}

function isRateLimitLike(status: number | undefined, message: string): boolean {
  return status === 429 || /rate[\s_-]?limit|too many requests/i.test(message);
}

function isConnectionFailureLike(error: unknown, name: string, message: string): boolean {
  if (name === "APIConnectionError" || name === "FetchError") {
    return true;
  }
  if (name === "TypeError" && /fetch failed|network/i.test(message)) {
    return true;
  }
  const cause =
    error !== null && typeof error === "object"
      ? (error as Record<string, unknown>).cause
      : undefined;
  const codes = [readStringProperty(error, "code"), readStringProperty(cause, "code")].filter(
    (code): code is string => code !== undefined,
  );
  if (codes.some((code) => CONNECTION_FAILURE_CODES.has(code))) {
    return true;
  }
  const causeName = readStringProperty(cause, "name");
  return causeName === "APIConnectionError" || causeName === "FetchError";
}

/**
 * 把任意上游异常映射为脱敏的 `ModelCallError`：
 * - 超时（Abort / Timeout / ETIMEDOUT / 408 / 504）→ `MODEL_TIMEOUT`（不重试）；
 * - 429 / 限流 → `RATE_LIMITED`（不重试）；
 * - 5xx → `MODEL_UNAVAILABLE`（可传输重试）；
 * - 连接失败 → `MODEL_UNAVAILABLE`（可传输重试）；
 * - 其它（含 4xx 配置 / 鉴权错误）→ `MODEL_UNAVAILABLE`（不重试）。
 */
export function classifyModelError(error: unknown, stage: ModelStage): ModelCallError {
  if (error instanceof ModelCallError) {
    return error;
  }
  const name = readStringProperty(error, "name") ?? "";
  const message = readStringProperty(error, "message") ?? "";
  const code = readStringProperty(error, "code");
  const status = readStatus(error);

  if (status === 408 || status === 504) {
    return new ModelCallError("MODEL_TIMEOUT", stage);
  }
  if (isTimeoutLike(error, name, code, message)) {
    return new ModelCallError("MODEL_TIMEOUT", stage);
  }
  if (isRateLimitLike(status, message)) {
    return new ModelCallError("RATE_LIMITED", stage);
  }
  if (status !== undefined && status >= 500) {
    return new ModelCallError("MODEL_UNAVAILABLE", stage, { transportRetryable: true });
  }
  if (status !== undefined && status >= 400) {
    return new ModelCallError("MODEL_UNAVAILABLE", stage);
  }
  if (isConnectionFailureLike(error, name, message)) {
    return new ModelCallError("MODEL_UNAVAILABLE", stage, { transportRetryable: true });
  }
  return new ModelCallError("MODEL_UNAVAILABLE", stage);
}
