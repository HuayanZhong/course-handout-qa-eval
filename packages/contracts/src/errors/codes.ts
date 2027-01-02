import { z } from "zod";

import {
  CHUNK_ERROR_CODES,
  CHUNK_ERROR_CODE_DEFAULT_MESSAGES,
  CHUNK_ERROR_CODE_HTTP_STATUS,
  CHUNK_ERROR_CODE_RETRYABLE,
} from "./chunk.ts";

/**
 * 全仓唯一错误码枚举（FOMA-32 平台层 + FOMA-30 桌面端 + FOMA-33 前端 / BFF 并集，单一来源）。
 *
 * - `UNAUTHENTICATED` 精确表达「无 / 无效 JWT」，与 `FORBIDDEN`（403）不混淆；
 * - 400 统一使用 `VALIDATION_ERROR`（Zod 入参 / 配置校验；`BAD_REQUEST` 作废）；
 * - `NO_RETRIEVAL` / `CITATION_CHECK_FAILED` 属于问答 `outcome` 四值（HTTP 200 + `outcome`），
 *   不是错误码，不得加入本枚举；通用 `NOT_FOUND` 已删除（使用领域码）。
 */
export const ERROR_CODES = [
  // FOMA-32 平台层（原 PR #29）
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "VALIDATION_ERROR",
  "SYNC_DISABLED",
  "HANDOUT_NOT_SYNCED",
  "INDEX_NOT_READY",
  "MODEL_UNAVAILABLE",
  "MODEL_TIMEOUT",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  // FOMA-30 桌面端（并入同一枚举）
  "IMPORT_REJECTED",
  "PARSE_FAILED",
  "PARSE_IN_PROGRESS",
  "VERSION_NOT_PARSED",
  "VERSION_ALREADY_PARSED",
  "CORRECTION_REJECTED",
  "STALE_STRUCTURE_VERSION",
  "NODE_NOT_FOUND",
  "COURSE_NOT_FOUND",
  "HANDOUT_NOT_FOUND",
  "HANDOUT_VERSION_NOT_FOUND",
  "WORKSPACE_ACCESS_DENIED",
  "SOURCE_FILE_NOT_FOUND",
  "EXPORT_FAILED",
  "IPC_INVALID_ARGUMENT",
  "IPC_FORBIDDEN_CHANNEL",
  "IPC_UNTRUSTED_SENDER",
  "IPC_INTERNAL_ERROR",
  // FOMA-33 前端 / BFF（EXPORT_FAILED 与 FOMA-30 共用）
  "CONFLICT",
  "SERVICE_UNAVAILABLE",
  "NETWORK_ERROR",
  "INVALID_RESPONSE",
  "NOT_IMPLEMENTED",
  "UNKNOWN_ERROR",
  "SYNC_STATE_UNKNOWN",
  "REPORT_NOT_READY",
  "REPORT_NOT_FOUND",
  "EXPORT_UNAVAILABLE",
  "IPC_UNAVAILABLE",
  // FOMA-31 模块 2 切分（`errors/chunk.ts`）
  ...CHUNK_ERROR_CODES,
  // FOMA-36 模块 6 数据集与配置管理（7 个新领域码；不写入 `biz_trace.error_code`）
  "DATASET_VERSION_NOT_FOUND",
  "DATASET_ITEM_NOT_FOUND",
  "CONFIG_SNAPSHOT_NOT_FOUND",
  "EXPERIMENT_NOT_FOUND",
  "ANNOTATION_RULE_VIOLATION",
  "DATASET_PUBLISH_REJECTED",
  "EXPERIMENT_VARIABLE_VIOLATION",
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);

export type ErrorCode = z.infer<typeof errorCodeSchema>;

/**
 * 错误码 → HTTP 状态码映射（`Record<ErrorCode, number>` 编译期穷举，无「其余 → 500」兜底）。
 * 单一来源：NestJS 统一异常过滤器、BFF `forward.ts` 与测试共用此处。
 */
export const ERROR_CODE_HTTP_STATUS = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  VALIDATION_ERROR: 400,
  SYNC_DISABLED: 409,
  HANDOUT_NOT_SYNCED: 409,
  INDEX_NOT_READY: 409,
  MODEL_UNAVAILABLE: 503,
  MODEL_TIMEOUT: 504,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  IMPORT_REJECTED: 400,
  PARSE_FAILED: 500,
  PARSE_IN_PROGRESS: 409,
  VERSION_NOT_PARSED: 409,
  VERSION_ALREADY_PARSED: 409,
  CORRECTION_REJECTED: 400,
  STALE_STRUCTURE_VERSION: 409,
  NODE_NOT_FOUND: 404,
  COURSE_NOT_FOUND: 404,
  HANDOUT_NOT_FOUND: 404,
  HANDOUT_VERSION_NOT_FOUND: 404,
  WORKSPACE_ACCESS_DENIED: 403,
  SOURCE_FILE_NOT_FOUND: 404,
  EXPORT_FAILED: 500,
  IPC_INVALID_ARGUMENT: 400,
  IPC_FORBIDDEN_CHANNEL: 500,
  IPC_UNTRUSTED_SENDER: 500,
  IPC_INTERNAL_ERROR: 500,
  CONFLICT: 409,
  SERVICE_UNAVAILABLE: 503,
  NETWORK_ERROR: 503,
  INVALID_RESPONSE: 502,
  NOT_IMPLEMENTED: 501,
  UNKNOWN_ERROR: 500,
  SYNC_STATE_UNKNOWN: 409,
  REPORT_NOT_READY: 409,
  REPORT_NOT_FOUND: 404,
  EXPORT_UNAVAILABLE: 503,
  IPC_UNAVAILABLE: 503,
  ...CHUNK_ERROR_CODE_HTTP_STATUS,
  // FOMA-36 模块 6
  DATASET_VERSION_NOT_FOUND: 404,
  DATASET_ITEM_NOT_FOUND: 404,
  CONFIG_SNAPSHOT_NOT_FOUND: 404,
  EXPERIMENT_NOT_FOUND: 404,
  ANNOTATION_RULE_VIOLATION: 409,
  DATASET_PUBLISH_REJECTED: 409,
  EXPERIMENT_VARIABLE_VIOLATION: 400,
} as const satisfies Record<ErrorCode, number>;

/** 错误码默认对外文案（不含任何上游原始错误或敏感内容）。 */
export const ERROR_CODE_DEFAULT_MESSAGES = {
  UNAUTHENTICATED: "未认证或登录状态无效",
  FORBIDDEN: "无权访问该资源",
  VALIDATION_ERROR: "请求参数不合法",
  SYNC_DISABLED: "同步功能已关闭",
  HANDOUT_NOT_SYNCED: "讲义尚未同步",
  INDEX_NOT_READY: "讲义索引尚未就绪",
  MODEL_UNAVAILABLE: "模型服务暂不可用",
  MODEL_TIMEOUT: "模型响应超时",
  RATE_LIMITED: "模型调用过于频繁",
  INTERNAL_ERROR: "服务内部错误",
  IMPORT_REJECTED: "导入文件被拒绝",
  PARSE_FAILED: "讲义解析失败",
  PARSE_IN_PROGRESS: "讲义正在解析中",
  VERSION_NOT_PARSED: "讲义版本尚未解析成功",
  VERSION_ALREADY_PARSED: "讲义版本已解析成功",
  CORRECTION_REJECTED: "结构校正被拒绝",
  STALE_STRUCTURE_VERSION: "结构版本已过期，请刷新后重试",
  NODE_NOT_FOUND: "未找到指定的结构节点",
  COURSE_NOT_FOUND: "未找到指定课程",
  HANDOUT_NOT_FOUND: "未找到指定讲义",
  HANDOUT_VERSION_NOT_FOUND: "未找到指定讲义版本",
  WORKSPACE_ACCESS_DENIED: "无权访问该工作区",
  SOURCE_FILE_NOT_FOUND: "未找到本地讲义原件",
  EXPORT_FAILED: "导出失败",
  IPC_INVALID_ARGUMENT: "调用参数不合法",
  IPC_FORBIDDEN_CHANNEL: "通道不在允许清单内",
  IPC_UNTRUSTED_SENDER: "调用来源不受信任",
  IPC_INTERNAL_ERROR: "桌面服务内部错误",
  CONFLICT: "资源已存在或状态冲突",
  SERVICE_UNAVAILABLE: "服务暂不可用",
  NETWORK_ERROR: "网络异常",
  INVALID_RESPONSE: "上游响应不符合契约",
  NOT_IMPLEMENTED: "该功能尚未接入",
  UNKNOWN_ERROR: "未知错误",
  SYNC_STATE_UNKNOWN: "同步状态未知",
  REPORT_NOT_READY: "报告尚未就绪",
  REPORT_NOT_FOUND: "未找到指定报告",
  EXPORT_UNAVAILABLE: "导出能力不可用",
  IPC_UNAVAILABLE: "本地桌面服务不可用",
  ...CHUNK_ERROR_CODE_DEFAULT_MESSAGES,
  // FOMA-36 模块 6
  DATASET_VERSION_NOT_FOUND: "未找到指定的评测集版本",
  DATASET_ITEM_NOT_FOUND: "未找到指定的评测题项",
  CONFIG_SNAPSHOT_NOT_FOUND: "未找到指定的配置快照",
  EXPERIMENT_NOT_FOUND: "未找到指定的实验",
  ANNOTATION_RULE_VIOLATION: "标注与裁决记录不满足规则",
  DATASET_PUBLISH_REJECTED: "评测集版本发布校验未通过",
  EXPERIMENT_VARIABLE_VIOLATION: "实验变体差异超出声明的变量范围",
} as const satisfies Record<ErrorCode, string>;

/** 错误码默认是否可重试（由过滤器填充 `AppError.retryable`）。 */
export const ERROR_CODE_RETRYABLE = {
  UNAUTHENTICATED: false,
  FORBIDDEN: false,
  VALIDATION_ERROR: false,
  SYNC_DISABLED: false,
  HANDOUT_NOT_SYNCED: false,
  INDEX_NOT_READY: false,
  MODEL_UNAVAILABLE: true,
  MODEL_TIMEOUT: true,
  RATE_LIMITED: true,
  INTERNAL_ERROR: false,
  IMPORT_REJECTED: false,
  PARSE_FAILED: false,
  PARSE_IN_PROGRESS: false,
  VERSION_NOT_PARSED: false,
  VERSION_ALREADY_PARSED: false,
  CORRECTION_REJECTED: false,
  STALE_STRUCTURE_VERSION: false,
  NODE_NOT_FOUND: false,
  COURSE_NOT_FOUND: false,
  HANDOUT_NOT_FOUND: false,
  HANDOUT_VERSION_NOT_FOUND: false,
  WORKSPACE_ACCESS_DENIED: false,
  SOURCE_FILE_NOT_FOUND: false,
  EXPORT_FAILED: false,
  IPC_INVALID_ARGUMENT: false,
  IPC_FORBIDDEN_CHANNEL: false,
  IPC_UNTRUSTED_SENDER: false,
  IPC_INTERNAL_ERROR: false,
  CONFLICT: false,
  SERVICE_UNAVAILABLE: true,
  NETWORK_ERROR: true,
  INVALID_RESPONSE: false,
  NOT_IMPLEMENTED: false,
  UNKNOWN_ERROR: false,
  SYNC_STATE_UNKNOWN: false,
  REPORT_NOT_READY: false,
  REPORT_NOT_FOUND: false,
  EXPORT_UNAVAILABLE: false,
  IPC_UNAVAILABLE: false,
  ...CHUNK_ERROR_CODE_RETRYABLE,
  // FOMA-36 模块 6（7 码全部不可重试）
  DATASET_VERSION_NOT_FOUND: false,
  DATASET_ITEM_NOT_FOUND: false,
  CONFIG_SNAPSHOT_NOT_FOUND: false,
  EXPERIMENT_NOT_FOUND: false,
  ANNOTATION_RULE_VIOLATION: false,
  DATASET_PUBLISH_REJECTED: false,
  EXPERIMENT_VARIABLE_VIOLATION: false,
} as const satisfies Record<ErrorCode, boolean>;

export function httpStatusForErrorCode(code: ErrorCode): number {
  return ERROR_CODE_HTTP_STATUS[code];
}

const ERROR_CODE_SET: ReadonlySet<string> = new Set(ERROR_CODES);

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && ERROR_CODE_SET.has(value);
}

/** 上游未知 / 缺失错误码归一：统一归 `UNKNOWN_ERROR`（原始标识不得原样进响应或 DOM）。 */
export function normalizeErrorCode(raw: unknown): ErrorCode {
  return isErrorCode(raw) ? raw : "UNKNOWN_ERROR";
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
