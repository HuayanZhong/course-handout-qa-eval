import type { EvalBatchProgress } from "@handout/contracts";

import { isServerFixtureMode } from "@/server/fixtures/gate";
import { fixtureEvalBatchProgress } from "@/server/fixtures/responses";
import { handleBffRoute } from "@/server/http";
import {
  BATCH_PROGRESS_EVENT_NAME,
  bridgeRealtimeToSse,
  createSseResponse,
} from "@/server/sse/realtime-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 批次进度 SSE（`event: batch-progress`，心跳 15s）。
 * P0 fixture 模式立即推送一条夹具进度事件；P1 真实模式经 Realtime 桥接（未配置时返回 `NOT_IMPLEMENTED`）。
 */
export function GET(request: Request): Promise<Response> {
  return handleBffRoute({ method: "GET", route: "/api/evaluation/batches/events" }, async () => {
    if (isServerFixtureMode()) {
      return createSseResponse<EvalBatchProgress>({
        eventName: BATCH_PROGRESS_EVENT_NAME,
        signal: request.signal,
        subscribe: (emit) => {
          emit(fixtureEvalBatchProgress());
          return () => {};
        },
      });
    }
    return bridgeRealtimeToSse({ signal: request.signal });
  });
}
