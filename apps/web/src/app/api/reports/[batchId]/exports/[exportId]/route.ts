import type { NextRequest } from "next/server";

import { NEST_API_ROUTES, forwardBinaryStream } from "@/server/forward";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import { handleBffRoute, throwRouteError } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ReportExportDownloadContext {
  params: Promise<{ batchId: string; exportId: string }>;
}

/**
 * 服务端导出产物同源下载（P1）：**经 NestJS 流式转发**，不直连 Storage / 签名 URL。
 * fixture 模式与未配置 `API_BASE_URL` 的真实模式均返回 `NOT_IMPLEMENTED`。
 */
export function GET(
  _request: NextRequest,
  context: ReportExportDownloadContext,
): Promise<Response> {
  return handleBffRoute(
    { method: "GET", route: "/api/reports/[batchId]/exports/[exportId]" },
    async () => {
      const { batchId, exportId } = await context.params;
      if (isServerFixtureMode()) {
        throwRouteError("NOT_IMPLEMENTED", {
          message: "导出产物下载尚未接入（合成样例模式不提供二进制产物）",
        });
      }
      return forwardBinaryStream({
        apiPath: NEST_API_ROUTES.reportExportDownload(batchId, exportId),
      });
    },
  );
}
