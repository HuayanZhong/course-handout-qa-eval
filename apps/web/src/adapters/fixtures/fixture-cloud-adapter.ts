import {
  authLoginRequestSchema,
  evalBatchCreateRequestSchema,
  evalBatchSummarySchema,
  qaAskRequestSchema,
  qaRecordsQuerySchema,
  reportItemsQuerySchema,
  type AuthSession,
  type AuthSessionStatus,
  type Outcome,
  type QaRecord,
  type ReportItemsResponse,
} from "@handout/contracts";

import { parseAdapterInput, throwAppError } from "../app-error";
import type { CloudAdapter, QaRecordsQueryInput, ReportItemsQueryInput } from "../types";
import { createAdapterCallRecorder, type AdapterCallRecorder } from "./adapter-call";
import {
  FIXTURE_CHAPTER_KEY,
  FIXTURE_IDS,
  FIXTURE_TIMESTAMPS,
  FIXTURE_VERSION_SYNC_INDEX,
  createFixtureAuthSession,
  createFixtureBatches,
  createFixtureErrorTypesMixed,
  createFixtureEvalItemResult,
  createFixtureEvalOptions,
  createFixtureKbCloudStatus,
  createFixtureQaAskResponse,
  createFixtureQaRecord,
  createFixtureReportBundle,
  createFixtureReportDimensions,
} from "./fixture-data";

export interface FixtureCloudAdapterOptions {
  recorder?: AdapterCallRecorder;
  session?: AuthSessionStatus;
  qaOutcome?: Outcome;
}

const KNOWN_BATCH_IDS: ReadonlySet<string> = new Set([
  FIXTURE_IDS.batchCompleted,
  FIXTURE_IDS.batchRunning,
  FIXTURE_IDS.batchFailed,
  FIXTURE_IDS.batchQueued,
  FIXTURE_IDS.batchCreated,
]);

/**
 * 渲染端 fixture 模式的 `CloudAdapter`（同源 BFF `/api/**` 的占位实现）。
 *
 * - 所有响应经 `@handout/contracts` schema 校验；
 * - 纯内存，不发起任何 `fetch` / `EventSource` 网络请求，不写浏览器存储；
 * - 默认会话为 `authenticated`（合成样例用户），可经 `session` 选项切换为 `anonymous` / `unavailable`。
 */
const BATCH_STATUS_BY_ID: Readonly<Record<string, string>> = {
  [FIXTURE_IDS.batchRunning]: "running",
  [FIXTURE_IDS.batchFailed]: "failed",
  [FIXTURE_IDS.batchQueued]: "queued",
  [FIXTURE_IDS.batchCreated]: "queued",
};

function assertKnownBatch(batchId: string): void {
  if (!KNOWN_BATCH_IDS.has(batchId)) {
    throwAppError("REPORT_NOT_FOUND", "未找到评测批次或报告（合成样例数据）");
  }
}

/** 仅 `completed` 批次有报告；其余状态（含 `partially_failed`）→ 409 `REPORT_NOT_READY`。 */
function assertReportReady(batchId: string): void {
  assertKnownBatch(batchId);
  if (batchId === FIXTURE_IDS.batchCompleted) {
    return;
  }
  throwAppError("REPORT_NOT_READY", "报告尚未就绪", {
    guidance: `批次当前状态：${BATCH_STATUS_BY_ID[batchId] ?? "unknown"}，报告尚未生成`,
  });
}

export function createFixtureCloudAdapter(options: FixtureCloudAdapterOptions = {}): CloudAdapter {
  const recorder = options.recorder ?? createAdapterCallRecorder();
  let session: AuthSession = createFixtureAuthSession(options.session ?? "authenticated");
  const qaOutcome: Outcome = options.qaOutcome ?? "answered";

  const record = (method: string, input?: unknown): void => {
    recorder.record("cloud", method, input);
  };

  const adapter: CloudAdapter = {
    auth: {
      async getSession() {
        record("auth.getSession");
        return { ...session };
      },
      async login(input) {
        record("auth.login", input);
        const parsed = parseAdapterInput(authLoginRequestSchema, input, "登录参数不合法", "email");
        session = createFixtureAuthSession("authenticated", { email: parsed.email });
        return { ...session };
      },
      async logout() {
        record("auth.logout");
        session = createFixtureAuthSession("anonymous");
        return { ...session };
      },
    },

    qa: {
      async ask(input) {
        record("qa.ask", input);
        const parsed = parseAdapterInput(
          qaAskRequestSchema,
          input,
          "提问参数不合法（问题不能为空且不超过 2000 字）",
          "question",
        );
        return createFixtureQaAskResponse({
          handoutVersionId: parsed.handoutVersionId,
          outcome: qaOutcome,
        });
      },
      async listRecords(query: QaRecordsQueryInput): Promise<QaRecord[]> {
        record("qa.listRecords", query);
        const parsed = parseAdapterInput(
          qaRecordsQuerySchema,
          query,
          "handoutVersionId 必填",
          "handoutVersionId",
        );
        const records: QaRecord[] = [
          createFixtureQaRecord({
            handoutVersionId: parsed.handoutVersionId,
            outcome: "answered",
            qaRecordId: FIXTURE_IDS.qaRecord,
            question: "什么是栈？",
          }),
          createFixtureQaRecord({
            handoutVersionId: parsed.handoutVersionId,
            outcome: "no_retrieval",
            qaRecordId: FIXTURE_IDS.qaRecordNotCovered,
            question: "图的最小生成树如何证明？",
          }),
        ];
        return records.slice(parsed.offset, parsed.offset + parsed.limit);
      },
    },

    evaluation: {
      async listBatches(courseId) {
        record("evaluation.listBatches", courseId === undefined ? undefined : { courseId });
        const batches = createFixtureBatches();
        if (courseId === undefined) {
          return batches;
        }
        // 夹具批次归属默认合成课程（契约 EvalBatchSummary 不含 courseId）；其他课程无批次。
        return courseId === FIXTURE_IDS.courseDs ? batches : [];
      },
      async createBatch(input) {
        record("evaluation.createBatch", input);
        const parsed = parseAdapterInput(
          evalBatchCreateRequestSchema,
          input,
          "创建评测批次参数不合法",
          "evalDatasetVersionId",
        );
        return evalBatchSummarySchema.parse({
          batchId: FIXTURE_IDS.batchCreated,
          evalDatasetVersionId: parsed.evalDatasetVersionId,
          configSnapshotId: parsed.configSnapshotId,
          status: "queued",
          processed: 0,
          total: 0,
          createdAt: FIXTURE_TIMESTAMPS.updatedAt,
          finishedAt: null,
          error: null,
        });
      },
      async getOptions() {
        record("evaluation.getOptions");
        return createFixtureEvalOptions();
      },
      subscribeBatchProgress(_listener, subscriptionOptions) {
        record("evaluation.subscribeBatchProgress");
        // fixture 模式无真实 SSE：通知调用方降级为轮询（与不可用适配器同口径），不伪造服务端事件。
        subscriptionOptions?.onFallback?.("unsupported");
        return () => {};
      },
    },

    report: {
      async getBundle(batchId) {
        record("report.getBundle", { batchId });
        assertReportReady(batchId);
        return createFixtureReportBundle(batchId);
      },
      async getDimensions(batchId, dimension) {
        record("report.getDimensions", { batchId, dimension });
        assertReportReady(batchId);
        return createFixtureReportDimensions(dimension);
      },
      async getErrorTypes(batchId) {
        record("report.getErrorTypes", { batchId });
        assertReportReady(batchId);
        return createFixtureErrorTypesMixed();
      },
      async getItems(batchId, query?: ReportItemsQueryInput): Promise<ReportItemsResponse> {
        record("report.getItems", { batchId, ...query });
        assertReportReady(batchId);
        const parsedQuery = parseAdapterInput(
          reportItemsQuerySchema,
          query ?? {},
          "报告筛选参数不合法",
        );
        const items = [
          createFixtureEvalItemResult({ outcome: "answered", withOptionalTrace: true }),
          createFixtureEvalItemResult({
            outcome: "no_retrieval",
            withOptionalTrace: true,
            itemId: "item-0002",
          }),
        ];
        const matchesDimension = (item: (typeof items)[number]): boolean => {
          if (parsedQuery.dimension === undefined) {
            return true;
          }
          // 契约 reportFiltersSchema 已保证 dimension 与 dimensionKey 成对出现。
          const dimensionKey = parsedQuery.dimensionKey;
          switch (parsedQuery.dimension) {
            case "question_type":
              return item.questionType === dimensionKey;
            case "course":
              return dimensionKey === FIXTURE_IDS.courseDs;
            case "handout":
              return dimensionKey === FIXTURE_IDS.handoutDs;
            case "chapter":
              return dimensionKey === FIXTURE_CHAPTER_KEY;
            case "eval_batch":
              return dimensionKey === batchId;
            default:
              return false;
          }
        };
        const errorTypeFilter = parsedQuery.errorType;
        const failureOnly = parsedQuery.failureOnly === true;
        const filtered = items.filter(
          (item) =>
            matchesDimension(item) &&
            (errorTypeFilter === undefined || item.errorTypes.includes(errorTypeFilter)) &&
            (!failureOnly || item.errorTypes.length > 0),
        );
        const page = filtered.slice(parsedQuery.offset, parsedQuery.offset + parsedQuery.limit);
        return {
          items: page,
          total: filtered.length,
          limit: parsedQuery.limit,
          offset: parsedQuery.offset,
        };
      },
    },

    knowledgeBase: {
      async getStatus(handoutVersionId) {
        record("knowledgeBase.getStatus", { handoutVersionId });
        const status = FIXTURE_VERSION_SYNC_INDEX[handoutVersionId];
        if (status === undefined) {
          throwAppError("HANDOUT_VERSION_NOT_FOUND", "未找到讲义版本（合成样例数据）");
        }
        return createFixtureKbCloudStatus(handoutVersionId, status.syncState, status.indexStatus);
      },
    },
  };

  return adapter;
}
