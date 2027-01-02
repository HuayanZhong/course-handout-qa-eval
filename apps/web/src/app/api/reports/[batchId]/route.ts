import type { NextRequest } from "next/server";

import { reportBundleResponseSchema } from "@handout/contracts";

import { NEST_API_ROUTES, forwardJson } from "@/server/forward";
import { assertFixtureReportReady } from "@/server/fixtures/batch-lookup";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import { fixtureReportBundle } from "@/server/fixtures/responses";
import { handleBffRoute, jsonResponse } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ReportBundleContext {
  params: Promise<{ batchId: string }>;
}

/**
 * 单批次报告汇总：`{ report: ReportSummary, batch: EvalBatchSummary }`（200 必有报告）。
 * 未知批次 → 404 `REPORT_NOT_FOUND`；已知但非 `completed`（含 `partially_failed` / 失败 / 取消 / 进行中）→ 409 `REPORT_NOT_READY`。
 */
export function GET(_request: NextRequest, context: ReportBundleContext): Promise<Response> {
  return handleBffRoute({ method: "GET", route: "/api/reports/[batchId]" }, async () => {
    const { batchId } = await context.params;
    if (isServerFixtureMode()) {
      assertFixtureReportReady(batchId);
      return jsonResponse(reportBundleResponseSchema.parse(fixtureReportBundle()));
    }
    const response = await forwardJson({
      method: "GET",
      apiPath: NEST_API_ROUTES.reportBundle(batchId),
      responseSchema: reportBundleResponseSchema,
    });
    return jsonResponse(response);
  });
}
