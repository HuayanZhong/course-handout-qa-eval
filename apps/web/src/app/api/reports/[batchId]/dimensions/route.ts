import type { NextRequest } from "next/server";

import { reportDimensionsQuerySchema, reportDimensionsResponseSchema } from "@handout/contracts";

import { NEST_API_ROUTES, forwardJson } from "@/server/forward";
import { assertFixtureReportReady } from "@/server/fixtures/batch-lookup";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import { fixtureReportDimensions } from "@/server/fixtures/responses";
import { handleBffRoute, jsonResponse, parseInput } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ReportDimensionsContext {
  params: Promise<{ batchId: string }>;
}

/**
 * 维度汇总（`?dimension=` 仅单批次四维：course / handout / chapter / question_type）。
 * `dimension=eval_batch` 等非法值返回 400 `VALIDATION_ERROR`；fixture 缺省维度为 `chapter`（转发时省略）。
 */
export function GET(request: NextRequest, context: ReportDimensionsContext): Promise<Response> {
  return handleBffRoute({ method: "GET", route: "/api/reports/[batchId]/dimensions" }, async () => {
    const { batchId } = await context.params;
    const raw: Record<string, unknown> = {};
    const dimension = new URL(request.url).searchParams.get("dimension");
    if (dimension !== null && dimension !== "") {
      raw.dimension = dimension;
    }
    const query = parseInput(
      reportDimensionsQuerySchema,
      raw,
      "维度参数不合法（仅支持 course / handout / chapter / question_type）",
      "dimension",
    );
    if (isServerFixtureMode()) {
      assertFixtureReportReady(batchId);
      return jsonResponse(
        reportDimensionsResponseSchema.parse(fixtureReportDimensions(query.dimension ?? "chapter")),
      );
    }
    const response = await forwardJson({
      method: "GET",
      apiPath: NEST_API_ROUTES.reportDimensions(batchId),
      ...(query.dimension === undefined
        ? {}
        : { search: `dimension=${encodeURIComponent(query.dimension)}` }),
      responseSchema: reportDimensionsResponseSchema,
    });
    return jsonResponse(response);
  });
}
