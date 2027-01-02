import type { NextRequest } from "next/server";

import {
  reportExportCreateRequestSchema,
  reportExportCreateResponseSchema,
} from "@handout/contracts";

import { NEST_API_ROUTES, forwardJson } from "@/server/forward";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import {
  handleBffRoute,
  jsonResponse,
  parseInput,
  readJsonBody,
  throwRouteError,
} from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ReportExportsContext {
  params: Promise<{ batchId: string }>;
}

/**
 * 生成服务端导出产物（P1，契约 `reportExportCreateRequestSchema`：仅 `{ format: "csv" | "pdf" }`）：
 * 成功返回 `{ exportId, format, redacted, sizeBytes, createdAt, expiresAt, status, downloadPath }`。
 * fixture 模式与未配置 `API_BASE_URL` 的真实模式返回 `NOT_IMPLEMENTED`。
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
    const input = parseInput(
      reportExportCreateRequestSchema,
      body,
      "导出参数不合法（仅支持 format: csv / pdf）",
      "format",
    );
    const response = await forwardJson({
      method: "POST",
      apiPath: NEST_API_ROUTES.reportExports(batchId),
      body: input,
      responseSchema: reportExportCreateResponseSchema,
    });
    return jsonResponse(response);
  });
}
