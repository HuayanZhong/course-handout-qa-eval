/**
 * BFF fixture 批次查找辅助（只依赖 `@handout/contracts` 与同域 fixture 响应，不 import 渲染端域）。
 */
import { BFF_FIXTURE_IDS } from "./responses";
import { throwRouteError } from "../http";

const KNOWN_BATCH_IDS: ReadonlySet<string> = new Set([
  BFF_FIXTURE_IDS.batch,
  BFF_FIXTURE_IDS.batchRunning,
  BFF_FIXTURE_IDS.batchFailed,
  BFF_FIXTURE_IDS.batchQueued,
]);

const COMPLETED_BATCH_ID = BFF_FIXTURE_IDS.batch;

/** 未知批次 → `REPORT_NOT_FOUND`（404，领域码，不用通用 `NOT_FOUND`）。 */
export function assertKnownFixtureBatch(batchId: string): void {
  if (!KNOWN_BATCH_IDS.has(batchId)) {
    throwRouteError("REPORT_NOT_FOUND", {
      message: "未找到评测批次或报告（合成样例数据）",
    });
  }
}

/** 批次已知但尚未完成 / 报告未生成（queued / running / failed）→ `REPORT_NOT_READY`（409）。 */
export function assertFixtureReportReady(batchId: string): void {
  assertKnownFixtureBatch(batchId);
  if (batchId !== COMPLETED_BATCH_ID) {
    throwRouteError("REPORT_NOT_READY", {
      message: "报告尚未就绪，请等待评测批次完成",
      guidance: "可在评测页查看批次进度，完成后重试",
    });
  }
}
