import { authSessionSchema } from "@handout/contracts";

import { getBffSession } from "@/server/auth/session";
import { handleBffRoute, jsonResponse } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 读取 BFF 会话：fixture 模式返回夹具会话；真实模式未配置认证返回 `unavailable` + `NOT_CONFIGURED`。 */
export function GET(): Promise<Response> {
  return handleBffRoute({ method: "GET", route: "/api/auth/session" }, async () => {
    const { session } = await getBffSession();
    return jsonResponse(authSessionSchema.parse(session));
  });
}
