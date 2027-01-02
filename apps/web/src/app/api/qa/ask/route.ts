import { qaAskRequestSchema, qaAskResponseSchema } from "@handout/contracts";

import { NEST_API_ROUTES, forwardJson } from "@/server/forward";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import { fixtureQaAskResponse } from "@/server/fixtures/responses";
import { handleBffRoute, jsonResponse, parseInput, readJsonBody } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 交互提问：`QaAskRequest` → `QaAskResponse`。
 * 非 `answered` 的降级出口（`no_retrieval` / `citation_check_failed` / `model_judged_not_covered`）
 * 为 HTTP 200 + `outcome`，不是错误信封。
 */
export function POST(request: Request): Promise<Response> {
  return handleBffRoute({ method: "POST", route: "/api/qa/ask" }, async () => {
    const body = await readJsonBody(request);
    const input = parseInput(
      qaAskRequestSchema,
      body,
      "提问参数不合法（问题不能为空且不超过 2000 字）",
      "question",
    );
    if (isServerFixtureMode()) {
      return jsonResponse(qaAskResponseSchema.parse(fixtureQaAskResponse("answered")));
    }
    const response = await forwardJson({
      method: "POST",
      apiPath: NEST_API_ROUTES.qaAsk(),
      body: input,
      responseSchema: qaAskResponseSchema,
    });
    return jsonResponse(response);
  });
}
