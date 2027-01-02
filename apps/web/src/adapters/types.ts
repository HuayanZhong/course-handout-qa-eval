import type {
  AuthLoginRequest,
  AuthSession,
  EvalBatchCreateRequest,
  EvalBatchProgress,
  EvalBatchSummary,
  EvalOptions,
  ErrorTypeStat,
  IpcResult,
  KbCloudStatus,
  QaAskRequest,
  QaAskResponse,
  QaRecord,
  QaRecordsQuery,
  ReportBundleResponse,
  ReportDimensionsResponse,
  ReportFilters,
  ReportItemsQuery,
  ReportItemsResponse,
  SingleBatchDimension,
} from "@handout/contracts";
import type { DesktopApi } from "@handout/contracts/ipc";

/**
 * 渲染端适配层接口（计划 v2 §3.2 / §3.6）。
 *
 * 页面 / 组件 / feature 只依赖 `DesktopAdapter`（本地能力）与 `CloudAdapter`（同源 BFF），
 * 不裸调 `window.desktopAPI` / `fetch` / `EventSource`。适配器方法已解包：
 * - `DesktopAdapter` 解包 `IpcResult<T>`：`ok: true` 返回 `data`，`ok: false` 抛出 `AppError`；
 * - `CloudAdapter` 解析同源 BFF 响应：成功返回契约 DTO，`{ error }` / 网络 / schema 失败抛出 `AppError`。
 * 切换真实实现 / fixture 实现只替换适配器工厂返回值，页面与组件不改。
 */

type UnwrapIpcResult<T> = T extends Promise<IpcResult<infer Data>> ? Promise<Data> : T;

type UnwrapIpcSurface<T> = {
  [K in keyof T]: T[K] extends (...args: infer Args) => infer Result
    ? (...args: Args) => UnwrapIpcResult<Result>
    : UnwrapIpcSurface<T[K]>;
};

/**
 * 桌面适配器：直接由契约聚合类型 `DesktopApi`（`@handout/contracts/ipc`）逐方法解包派生，
 * 不手写第二份通道签名；契约增改通道 / 字段时适配层类型自动跟随。
 */
export type DesktopAdapter = UnwrapIpcSurface<DesktopApi>;

/**
 * 提问记录列表查询参数（`GET /api/qa/records`）：契约 `qaRecordsQuerySchema` 的 `handoutVersionId`
 * 必填，`limit`（默认 20、上限 100）/ `offset`（默认 0）由调用方可选、由 BFF 补默认值。
 */
export type QaRecordsQueryInput = Omit<QaRecordsQuery, "limit" | "offset"> &
  Partial<Pick<QaRecordsQuery, "limit" | "offset">>;

/** 报告题项下钻查询参数（筛选 + 分页；契约字段来自 `reportItemsQuerySchema`，`limit` / `offset` 可省略）。 */
export type ReportItemsQueryInput = ReportFilters &
  Partial<Pick<ReportItemsQuery, "limit" | "offset">>;

export interface CloudAdapter {
  auth: {
    getSession(): Promise<AuthSession>;
    login(input: AuthLoginRequest): Promise<AuthSession>;
    logout(): Promise<AuthSession>;
  };
  qa: {
    ask(input: QaAskRequest): Promise<QaAskResponse>;
    /** 安全投影后的在线问答记录（`source="online"`，按 `createdAt desc`）。 */
    listRecords(query: QaRecordsQueryInput): Promise<QaRecord[]>;
  };
  evaluation: {
    listBatches(courseId?: string): Promise<EvalBatchSummary[]>;
    createBatch(input: EvalBatchCreateRequest): Promise<EvalBatchSummary>;
    getOptions(): Promise<EvalOptions>;
    /**
     * 订阅批次进度 SSE（`event: batch-progress`）；连接失败 / 断开 / 不支持时由实现降级为 5s 轮询
     * `listBatches()` 并回调 `options.onFallback`。返回取消订阅函数。
     */
    subscribeBatchProgress(
      listener: (progress: EvalBatchProgress) => void,
      options?: { onFallback?: (reason: "unsupported" | "disconnected") => void },
    ): () => void;
  };
  report: {
    getBundle(batchId: string): Promise<ReportBundleResponse>;
    getDimensions(
      batchId: string,
      dimension: SingleBatchDimension,
    ): Promise<ReportDimensionsResponse>;
    getErrorTypes(batchId: string): Promise<ErrorTypeStat[]>;
    getItems(batchId: string, query?: ReportItemsQueryInput): Promise<ReportItemsResponse>;
  };
  knowledgeBase: {
    getStatus(handoutVersionId: string): Promise<KbCloudStatus>;
  };
}
