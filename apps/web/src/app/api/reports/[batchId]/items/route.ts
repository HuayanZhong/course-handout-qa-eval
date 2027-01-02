import type { NextRequest } from "next/server";

import { reportItemsQuerySchema, reportItemsResponseSchema } from "@handout/contracts";

import { parseIntegerParam } from "@/lib/query-params";
import { NEST_API_ROUTES, forwardJson } from "@/server/forward";
import { assertFixtureReportReady } from "@/server/fixtures/batch-lookup";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import { fixtureReportItems } from "@/server/fixtures/responses";
import { handleBffRoute, jsonResponse, parseInput } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ReportItemsContext {
  params: Promise<{ batchId: string }>;
}

/**
 * 下钻题项列表（`?dimension=&dimensionKey=&errorType=&limit=&offset=`）：
 * 响应 `{ items: EvalItemResult[], total }`；`dimension` 与 `dimensionKey` 必须成对出现。
 */
export function GET(request: NextRequest, context: ReportItemsContext): Promise<Response> {
  return handleBffRoute({ method: "GET", route: "/api/reports/[batchId]/items" }, async () => {
    const { batchId } = await context.params;
    const searchParams = new URL(request.url).searchParams;
    const raw: Record<string, unknown> = {};
    const dimension = searchParams.get("dimension");
    if (dimension !== null && dimension !== "") {
      raw.dimension = dimension;
    }
    const dimensionKey = searchParams.get("dimensionKey");
    if (dimensionKey !== null && dimensionKey !== "") {
      raw.dimensionKey = dimensionKey;
    }
    const errorType = searchParams.get("errorType");
    if (errorType !== null && errorType !== "") {
      raw.errorType = errorType;
    }
    const limit = parseIntegerParam(searchParams.get("limit"));
    if (limit !== undefined) {
      raw.limit = limit;
    }
    const offset = parseIntegerParam(searchParams.get("offset"));
    if (offset !== undefined) {
      raw.offset = offset;
    }
    const query = parseInput(
      reportItemsQuerySchema,
      raw,
      "报告题项查询参数不合法（dimension 与 dimensionKey 需成对出现，limit 1..200，offset ≥ 0）",
      "limit",
    );
    if (isServerFixtureMode()) {
      assertFixtureReportReady(batchId);
      const allItems = fixtureReportItems("answered").items;
      const filtered =
        query.errorType === undefined
          ? allItems
          : allItems.filter((item) =>
              item.errorTypes.includes(query.errorType as NonNullable<typeof query.errorType>),
            );
      const items = filtered.slice(query.offset, query.offset + query.limit);
      return jsonResponse(reportItemsResponseSchema.parse({ items, total: filtered.length }));
    }
    const upstreamQuery = new URLSearchParams();
    if (query.dimension !== undefined) {
      upstreamQuery.set("dimension", query.dimension);
    }
    if (query.dimensionKey !== undefined) {
      upstreamQuery.set("dimensionKey", query.dimensionKey);
    }
    if (query.errorType !== undefined) {
      upstreamQuery.set("errorType", query.errorType);
    }
    upstreamQuery.set("limit", String(query.limit));
    upstreamQuery.set("offset", String(query.offset));
    const response = await forwardJson({
      method: "GET",
      apiPath: NEST_API_ROUTES.reportItems(batchId),
      search: upstreamQuery.toString(),
      responseSchema: reportItemsResponseSchema,
    });
    return jsonResponse(response);
  });
}
