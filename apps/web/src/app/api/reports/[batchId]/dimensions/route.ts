import type { NextRequest } from "next/server";

import { reportDimensionsQuerySchema, reportDimensionsResponseSchema } from "@handout/contracts";

import { readQueryParams } from "@/lib/query-params";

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
 * 维度汇总（`?dimension=` 单批次五维：course / handout / chapter / question_type / eval_batch；
 * `eval_batch` 返回 1 行）。非法维度返回 400 `VALIDATION_ERROR`；fixture 缺省维度为 `chapter`（转发时省略）。
 */
export function GET(request: NextRequest, context: ReportDimensionsContext): Promise<Response> {
  return handleBffRoute({ method: "GET", route: "/api/reports/[batchId]/dimensions" }, async () => {
    const { batchId } = await context.params;
    const raw = readQueryParams(new URL(request.url).searchParams, ["dimension"]);
    const query = parseInput(
      reportDimensionsQuerySchema,
      raw,
      "维度参数不合法（仅支持 course / handout / chapter / question_type / eval_batch）",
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
