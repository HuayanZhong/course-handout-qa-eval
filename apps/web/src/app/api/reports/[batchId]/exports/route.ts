import type { NextRequest } from "next/server";

import { reportExportCreateResponseSchema } from "@handout/contracts";

import { NEST_API_ROUTES, forwardJson } from "@/server/forward";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import { handleBffRoute, jsonResponse, readJsonBody, throwRouteError } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ReportExportsContext {
  params: Promise<{ batchId: string }>;
}

/**
 * 生成服务端导出产物（候选，P1，待模块 5 定稿）：`{ exportId }`。
 * fixture 模式与未配置 `API_BASE_URL` 的真实模式返回 `NOT_IMPLEMENTED`；请求体须为 JSON 对象。
 */
export function POST(request: NextRequest, context: ReportExportsContext): Promise<Response> {
  return handleBffRoute({ method: "POST", route: "/api/reports/[batchId]/exports" }, async () => {
    const { batchId } = await context.params;
    if (isServerFixtureMode()) {
      throwRouteError("NOT_IMPLEMENTED", {
        message: "服务端导出尚未接入（合成样例模式不提供）",
      });
    }
    const body = await readJsonBody(request);
    if (body !== undefined && (typeof body !== "object" || body === null || Array.isArray(body))) {
      throwRouteError("VALIDATION_ERROR", {
        message: "请求体必须为 JSON 对象",
        detail: { field: "body" },
      });
    }
    const response = await forwardJson({
      method: "POST",
      apiPath: NEST_API_ROUTES.reportExports(batchId),
      body: body ?? {},
      responseSchema: reportExportCreateResponseSchema,
    });
    return jsonResponse(response);
  });
}
