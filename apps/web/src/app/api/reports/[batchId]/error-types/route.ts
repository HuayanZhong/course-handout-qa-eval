import type { NextRequest } from "next/server";

import { reportErrorTypesResponseSchema } from "@handout/contracts";

import { NEST_API_ROUTES, forwardJson } from "@/server/forward";
import { assertFixtureReportReady } from "@/server/fixtures/batch-lookup";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import { fixtureErrorTypeStats } from "@/server/fixtures/responses";
import { handleBffRoute, jsonResponse } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ReportErrorTypesContext {
  params: Promise<{ batchId: string }>;
}

/** 五类错误类型统计（`{ errorTypes: ErrorTypeStat[] }`）。 */
export function GET(_request: NextRequest, context: ReportErrorTypesContext): Promise<Response> {
  return handleBffRoute(
    { method: "GET", route: "/api/reports/[batchId]/error-types" },
    async () => {
      const { batchId } = await context.params;
      if (isServerFixtureMode()) {
        assertFixtureReportReady(batchId);
        return jsonResponse(
          reportErrorTypesResponseSchema.parse({ errorTypes: fixtureErrorTypeStats() }),
        );
      }
      const response = await forwardJson({
        method: "GET",
        apiPath: NEST_API_ROUTES.reportErrorTypes(batchId),
        responseSchema: reportErrorTypesResponseSchema,
      });
      return jsonResponse(response);
    },
  );
}
