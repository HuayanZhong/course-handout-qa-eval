import type { NextRequest } from "next/server";

import { reportItemsQuerySchema, reportItemsResponseSchema } from "@handout/contracts";

import { parseIntegerParam, readQueryParams } from "@/lib/query-params";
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

function parseBooleanQueryParam(value: string | null): boolean | string | undefined {
  if (value === null || value === "") {
    return undefined;
  }
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  return value;
}

/**
 * 下钻题项列表（`?dimension=&dimensionKey=&errorType=&failureOnly=&limit=&offset=`）：
 * 响应 `{ items, total, limit, offset }`；`dimension` 与 `dimensionKey` 必须成对出现；
 * 分页默认 20 / 上限 100（契约 `REPORT_ITEMS_DEFAULT_LIMIT` / `REPORT_ITEMS_MAX_LIMIT`）。
 */
export function GET(request: NextRequest, context: ReportItemsContext): Promise<Response> {
  return handleBffRoute({ method: "GET", route: "/api/reports/[batchId]/items" }, async () => {
    const { batchId } = await context.params;
    const searchParams = new URL(request.url).searchParams;
    const raw = readQueryParams(searchParams, ["dimension", "dimensionKey", "errorType"]);
    const failureOnly = parseBooleanQueryParam(searchParams.get("failureOnly"));
    if (failureOnly !== undefined) {
      raw.failureOnly = failureOnly;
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
      "报告题项查询参数不合法（dimension 与 dimensionKey 需成对出现，limit 1..100，offset ≥ 0）",
      "limit",
    );
    if (isServerFixtureMode()) {
      assertFixtureReportReady(batchId);
      const allItems = fixtureReportItems("answered").items;
      const { errorType, failureOnly: onlyFailures } = query;
      const filtered = allItems.filter((item) => {
        if (errorType !== undefined && !item.errorTypes.includes(errorType)) {
          return false;
        }
        if (onlyFailures === true && item.errorTypes.length === 0) {
          return false;
        }
        return true;
      });
      const items = filtered.slice(query.offset, query.offset + query.limit);
      return jsonResponse(
        reportItemsResponseSchema.parse({
          items,
          total: filtered.length,
          limit: query.limit,
          offset: query.offset,
        }),
      );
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
    if (query.failureOnly !== undefined) {
      upstreamQuery.set("failureOnly", String(query.failureOnly));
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
