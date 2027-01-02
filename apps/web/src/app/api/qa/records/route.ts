import { qaRecordsQuerySchema, qaRecordsResponseSchema } from "@handout/contracts";

import { parseIntegerParam } from "@/lib/query-params";
import { NEST_API_ROUTES, forwardJson } from "@/server/forward";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import { fixtureQaRecords } from "@/server/fixtures/responses";
import { handleBffRoute, jsonResponse, parseInput } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 问答记录列表（`?handoutVersionId=&limit=&offset=`，默认 20、上限 100，仅在线记录）。 */
export function GET(request: Request): Promise<Response> {
  return handleBffRoute({ method: "GET", route: "/api/qa/records" }, async () => {
    const searchParams = new URL(request.url).searchParams;
    const raw: Record<string, unknown> = {};
    const handoutVersionId = searchParams.get("handoutVersionId");
    if (handoutVersionId !== null && handoutVersionId !== "") {
      raw.handoutVersionId = handoutVersionId;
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
      qaRecordsQuerySchema,
      raw,
      "问答记录查询参数不合法（handoutVersionId 必填且为 UUID，limit 1..100，offset ≥ 0）",
      "handoutVersionId",
    );
    if (isServerFixtureMode()) {
      const records = fixtureQaRecords().slice(query.offset, query.offset + query.limit);
      return jsonResponse(qaRecordsResponseSchema.parse({ records }));
    }
    const upstreamQuery = new URLSearchParams({
      handoutVersionId: query.handoutVersionId,
      limit: String(query.limit),
      offset: String(query.offset),
    });
    const response = await forwardJson({
      method: "GET",
      apiPath: NEST_API_ROUTES.qaRecords(),
      search: upstreamQuery.toString(),
      responseSchema: qaRecordsResponseSchema,
    });
    return jsonResponse(response);
  });
}
