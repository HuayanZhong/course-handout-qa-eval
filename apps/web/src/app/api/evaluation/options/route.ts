import { evalOptionsSchema } from "@handout/contracts";

import { NEST_API_ROUTES, forwardJson } from "@/server/forward";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import { fixtureEvalOptions } from "@/server/fixtures/responses";
import { handleBffRoute, jsonResponse } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 评测集版本 / 配置快照下拉数据（P1；fixture 模式返回夹具选项；真实模式转发）。 */
export function GET(): Promise<Response> {
  return handleBffRoute({ method: "GET", route: "/api/evaluation/options" }, async () => {
    if (isServerFixtureMode()) {
      return jsonResponse(evalOptionsSchema.parse(fixtureEvalOptions()));
    }
    const response = await forwardJson({
      method: "GET",
      apiPath: NEST_API_ROUTES.evaluationOptions(),
      responseSchema: evalOptionsSchema,
    });
    return jsonResponse(response);
  });
}
