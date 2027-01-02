import { z } from "zod";

/**
 * 模块 7 领域 `detail.reasonCode` 冻结常量（FOMA-37 计划 v2 §B-1，架构师 §3.10-2 裁决）。
 *
 * - 不新增 `ERROR_CODES`（`biz_trace.error_code` CHECK 不动）；细分原因统一走
 *   `AppError.detail.reasonCode`；
 * - 本表为唯一字符串来源，服务端 / BFF / 桌面 / 契约测试均引用此处常量，禁止散落字面量；
 * - 契约单测冻结取值（新增 / 改名视为不兼容变更）。
 */
export const SYNC_REASON_CODES = Object.freeze({
  /** 本地同步开关关闭时 `sync:trigger` 返回 `SYNC_DISABLED`（409）的细分原因。 */
  SYNC_DISABLED_LOCAL: "SYNC_DISABLED_LOCAL",
  /** 服务端 `SYNC_SERVER_ENABLED=false` 时写路径返回 `SYNC_DISABLED`（409）的细分原因。 */
  SYNC_DISABLED_SERVER: "SYNC_DISABLED_SERVER",
  /** `sync:setEnabled` 首次开启未确认当前版本上传披露。 */
  DISCLOSURE_NOT_ACKNOWLEDGED: "DISCLOSURE_NOT_ACKNOWLEDGED",
  /** 同步单飞冲突（已有同步任务进行中）。 */
  SYNC_IN_PROGRESS: "SYNC_IN_PROGRESS",
  /** 同 `clientBatchKey` 但载荷哈希不同（幂等键被复用于不同载荷）。 */
  IDEMPOTENCY_KEY_REUSED: "IDEMPOTENCY_KEY_REUSED",
  /** 禁止字段或未知字段（不区分以免形成 oracle）。 */
  FORBIDDEN_FIELD: "FORBIDDEN_FIELD",
  /** 对象类型在当前版本未接入处理器。 */
  UNSUPPORTED_OBJECT_TYPE: "UNSUPPORTED_OBJECT_TYPE",
  /** 批次 / 对象 / 体积超限。 */
  SYNC_LIMIT_EXCEEDED: "SYNC_LIMIT_EXCEEDED",
  /** 同步载荷跨对象内容哈希 / 正文摘要重算不一致（T7 SyncModule 写库前校验，B-3）。 */
  SYNC_PAYLOAD_INCONSISTENT: "SYNC_PAYLOAD_INCONSISTENT",
  /** 标注 / 裁决职责分离违规（标注人 ≠ 裁决人、独立标注 ≥ 2）。 */
  ANNOTATION_SEPARATION_VIOLATION: "ANNOTATION_SEPARATION_VIOLATION",
  /** BFF 同源校验失败（Origin / Host 非本机回环 BFF）。 */
  BFF_ORIGIN_REJECTED: "BFF_ORIGIN_REJECTED",
  /** BFF 状态变更请求缺少自定义客户端头 `x-handout-client: desktop-main`。 */
  BFF_CLIENT_HEADER_MISSING: "BFF_CLIENT_HEADER_MISSING",
} as const);

export type SyncReasonCode = (typeof SYNC_REASON_CODES)[keyof typeof SYNC_REASON_CODES];

export const SYNC_REASON_CODE_VALUES = Object.values(SYNC_REASON_CODES) as [
  SyncReasonCode,
  ...SyncReasonCode[],
];

export const syncReasonCodeSchema = z.enum(SYNC_REASON_CODE_VALUES);

export function isSyncReasonCode(value: unknown): value is SyncReasonCode {
  return (
    typeof value === "string" && (SYNC_REASON_CODE_VALUES as readonly string[]).includes(value)
  );
}
