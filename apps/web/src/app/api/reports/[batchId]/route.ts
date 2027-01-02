import type { NextRequest } from "next/server";

import { reportBundleResponseSchema } from "@handout/contracts";

import { NEST_API_ROUTES, forwardJson } from "@/server/forward";
import { assertKnownFixtureBatch } from "@/server/fixtures/batch-lookup";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import { fixtureReportBundle } from "@/server/fixtures/responses";
import { handleBffRoute, jsonResponse } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ReportBundleContext {
  params: Promise<{ batchId: string }>;
}

/** 单批次报告汇总：`{ report: ReportSummary | null, batch: EvalBatchSummary }`。 */
export function GET(_request: NextRequest, context: ReportBundleContext): Promise<Response> {
  return handleBffRoute({ method: "GET", route: "/api/reports/[batchId]" }, async () => {
    const { batchId } = await context.params;
    if (isServerFixtureMode()) {
      assertKnownFixtureBatch(batchId);
      return jsonResponse(reportBundleResponseSchema.parse(fixtureReportBundle(batchId)));
    }
    const response = await forwardJson({
      method: "GET",
      apiPath: NEST_API_ROUTES.reportBundle(batchId),
      responseSchema: reportBundleResponseSchema,
    });
    return jsonResponse(response);
  });
}
