/**
 * 同步业务 API DTO（NestJS 无全局前缀，如 `POST /qa/ask`；路由与 DTO 见计划 §3.5 B / v2 §B-1）。
 *
 * | 路由 | 入参 → 出参 |
 * | --- | --- |
 * | `POST /sync/batches` | `SyncBatchRequest` → `SyncBatchReceipt`（首次 201 / 重放 200） |
 * | `GET /sync/status?handoutVersionId=` | → `SyncStatusView` |
 * | `GET /sync/records?handoutVersionId=&limit=&cursor=` | → `{ items, nextCursor }` |
 *
 * 失败统一走 `{ error: AppError }` 封套（错误码 → HTTP 状态唯一来源 `ERROR_CODE_HTTP_STATUS`）；
 * 同步细分原因见 `SYNC_REASON_CODES`。
 */

export const SYNC_API_ROUTES = Object.freeze({
  batches: Object.freeze({ method: "POST", path: "/sync/batches" }),
  status: Object.freeze({ method: "GET", path: "/sync/status" }),
  records: Object.freeze({ method: "GET", path: "/sync/records" }),
});

export {
  syncBatchReceiptSchema as syncBatchesResponseSchema,
  syncBatchRequestSchema as syncBatchesRequestSchema,
  syncRecordsQuerySchema as syncRecordsListQuerySchema,
  syncRecordsResponseSchema as syncRecordsListResponseSchema,
  syncStatusQuerySchema as syncStatusRequestQuerySchema,
  type SyncBatchReceipt as SyncBatchesResponse,
  type SyncBatchRequest as SyncBatchesRequest,
  type SyncRecordsQuery as SyncRecordsListQuery,
  type SyncRecordsResponse as SyncRecordsListResponse,
  type SyncStatusQuery as SyncStatusRequestQuery,
} from "../sync/sync-batch.ts";
export { syncStatusViewSchema as syncStatusResponseSchema } from "../sync/sync-state.ts";
export type { SyncStatusView as SyncStatusResponse } from "../sync/sync-state.ts";
