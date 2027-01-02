import { authLoginRequestSchema, authSessionSchema } from "@handout/contracts";

import { isServerFixtureMode } from "@/server/fixtures/gate";
import { fixtureAuthSession } from "@/server/fixtures/responses";
import {
  handleBffRoute,
  jsonResponse,
  parseInput,
  readJsonBody,
  throwRouteError,
} from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 登录入口（P1 由 BFF 调 Supabase Auth）。
 * P0：fixture 模式接受空体或合法 `{ email, password }` 并返回夹具会话；真实模式未接入返回 `NOT_IMPLEMENTED`。
 */
export function POST(request: Request): Promise<Response> {
  return handleBffRoute({ method: "POST", route: "/api/auth/login" }, async () => {
    if (!isServerFixtureMode()) {
      throwRouteError("NOT_IMPLEMENTED", {
        message: "登录能力尚未接入（认证服务未配置）",
        guidance: "请配置 BFF 认证会话后重试",
      });
    }
    const body = await readJsonBody(request);
    let email: string | undefined;
    if (body !== undefined) {
      const input = parseInput(authLoginRequestSchema, body, "登录参数不合法", "email");
      email = input.email;
    }
    const base = fixtureAuthSession();
    const session = authSessionSchema.parse({
      ...base,
      user: base.user === null ? null : { ...base.user, ...(email === undefined ? {} : { email }) },
    });
    return jsonResponse(session);
  });
}
