import type { NextRequest } from "next/server";

import { kbCloudStatusSchema } from "@handout/contracts";

import { getBffSession, isAuthenticatedSession } from "@/server/auth/session";
import { NEST_API_ROUTES, forwardJson } from "@/server/forward";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import { fixtureKbCloudStatus } from "@/server/fixtures/responses";
import { handleBffRoute, jsonResponse, throwRouteError } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseHandoutVersionId(searchParams: URLSearchParams): string {
  const value = searchParams.get("handoutVersionId");
  if (value === null || value === "" || !UUID_PATTERN.test(value)) {
    throwRouteError("VALIDATION_ERROR", {
      message: "handoutVersionId 必填且必须为合法 UUID",
      detail: { field: "handoutVersionId" },
    });
  }
  return value;
}

/**
 * 云端同步 / 索引状态（`?handoutVersionId=` → `KbCloudStatus`）。
 * fixture 模式返回夹具状态；真实模式未登录（含认证未配置 `unavailable`）返回 401 `UNAUTHENTICATED`。
 */
export function GET(request: NextRequest): Promise<Response> {
  return handleBffRoute({ method: "GET", route: "/api/knowledge-base/status" }, async () => {
    const handoutVersionId = parseHandoutVersionId(new URL(request.url).searchParams);
    if (isServerFixtureMode()) {
      return jsonResponse(kbCloudStatusSchema.parse(fixtureKbCloudStatus(handoutVersionId)));
    }
    const { session, accessToken } = await getBffSession();
    if (!isAuthenticatedSession(session)) {
      throwRouteError("UNAUTHENTICATED", {
        message: "请先登录后查看云端同步状态",
        guidance: "前往登录页完成登录后重试",
      });
    }
    const response = await forwardJson({
      method: "GET",
      apiPath: NEST_API_ROUTES.knowledgeBaseStatus(),
      search: `handoutVersionId=${encodeURIComponent(handoutVersionId)}`,
      accessToken,
      responseSchema: kbCloudStatusSchema,
    });
    return jsonResponse(response);
  });
}
