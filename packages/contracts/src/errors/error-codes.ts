import { z } from "zod";

/**
 * 统一错误码（ERR-RESP）。`no_retrieval` / `citation_check_failed` 等属于 `outcome`，
 * 不是错误码，不得加入本枚举。
 */
export const ERROR_CODES = [
  "UNAUTHORIZED",
  "FORBIDDEN",
  "VALIDATION_ERROR",
  "SYNC_DISABLED",
  "HANDOUT_NOT_SYNCED",
  "INDEX_NOT_READY",
  "MODEL_UNAVAILABLE",
  "MODEL_TIMEOUT",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);

export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** 错误码 → HTTP 状态码映射（单一来源：统一异常过滤器与测试共用此处）。 */
export const ERROR_CODE_HTTP_STATUS = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  VALIDATION_ERROR: 400,
  SYNC_DISABLED: 409,
  HANDOUT_NOT_SYNCED: 409,
  INDEX_NOT_READY: 409,
  MODEL_UNAVAILABLE: 503,
  MODEL_TIMEOUT: 504,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
} as const satisfies Record<ErrorCode, number>;

/** 错误码默认对外文案（不包含任何上游原始错误或敏感内容）。 */
export const ERROR_CODE_DEFAULT_MESSAGES = {
  UNAUTHORIZED: "未认证或登录状态无效",
  FORBIDDEN: "无权访问该资源",
  VALIDATION_ERROR: "请求参数不合法",
  SYNC_DISABLED: "同步功能已关闭",
  HANDOUT_NOT_SYNCED: "讲义尚未同步",
  INDEX_NOT_READY: "讲义索引尚未就绪",
  MODEL_UNAVAILABLE: "模型服务暂不可用",
  MODEL_TIMEOUT: "模型响应超时",
  RATE_LIMITED: "模型调用过于频繁",
  INTERNAL_ERROR: "服务内部错误",
} as const satisfies Record<ErrorCode, string>;

export function httpStatusForErrorCode(code: ErrorCode): number {
  return ERROR_CODE_HTTP_STATUS[code];
}

/** 在线引用校验 / 重生成反馈使用的失败原因枚举。 */
export const CITATION_FAILURE_REASONS = [
  "schema_invalid",
  "citation_id_not_in_retrieval",
  "quoted_text_not_found",
  "cited_page_mismatch",
] as const;

export const citationFailureReasonSchema = z.enum(CITATION_FAILURE_REASONS);

export type CitationFailureReason = z.infer<typeof citationFailureReasonSchema>;
