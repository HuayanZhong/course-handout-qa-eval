import { authSessionSchema } from "@handout/contracts";

import { isServerFixtureMode } from "@/server/fixtures/gate";
import { fixtureAnonymousAuthSession } from "@/server/fixtures/responses";
import {
  assertSameOriginRequest,
  handleBffRoute,
  jsonResponse,
  throwRouteError,
} from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 退出登录：fixture 模式返回匿名会话；真实模式未接入返回 `NOT_IMPLEMENTED`。 */
export function POST(request?: Request): Promise<Response> {
  return handleBffRoute({ method: "POST", route: "/api/auth/logout" }, async () => {
    if (request !== undefined) {
      assertSameOriginRequest(request);
    }
    if (!isServerFixtureMode()) {
      throwRouteError("NOT_IMPLEMENTED", {
        message: "退出登录能力尚未接入（认证服务未配置）",
        guidance: "请配置 BFF 认证会话后重试",
      });
    }
    return jsonResponse(authSessionSchema.parse(fixtureAnonymousAuthSession()));
  });
}
