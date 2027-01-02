import {
  evalBatchCreateRequestSchema,
  evalBatchCreateResponseSchema,
  evalBatchListResponseSchema,
  evalBatchSummarySchema,
} from "@handout/contracts";

import { NEST_API_ROUTES, forwardJson } from "@/server/forward";
import { isServerFixtureMode } from "@/server/fixtures/gate";
import {
  BFF_FIXTURE_IDS,
  fixtureEvalBatchSummary,
  fixtureEvalBatches,
} from "@/server/fixtures/responses";
import { handleBffRoute, jsonResponse, parseInput, readJsonBody } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 评测批次列表（`?courseId=`）：fixture 模式返回夹具批次（非合成样例课程无批次）；真实模式转发。 */
export function GET(request: Request): Promise<Response> {
  return handleBffRoute({ method: "GET", route: "/api/evaluation/batches" }, async () => {
    const courseId = new URL(request.url).searchParams.get("courseId");
    if (isServerFixtureMode()) {
      const batches =
        courseId === null || courseId === "" || courseId === BFF_FIXTURE_IDS.course
          ? fixtureEvalBatches()
          : [];
      return jsonResponse(evalBatchListResponseSchema.parse({ batches }));
    }
    const response = await forwardJson({
      method: "GET",
      apiPath: NEST_API_ROUTES.evaluationBatches(),
      ...(courseId === null || courseId === ""
        ? {}
        : { search: `courseId=${encodeURIComponent(courseId)}` }),
      responseSchema: evalBatchListResponseSchema,
    });
    return jsonResponse(response);
  });
}

/** 创建评测批次（P1；fixture 模式校验入参后返回排队中的夹具批次；真实模式转发）。 */
export function POST(request: Request): Promise<Response> {
  return handleBffRoute({ method: "POST", route: "/api/evaluation/batches" }, async () => {
    const body = await readJsonBody(request);
    const input = parseInput(
      evalBatchCreateRequestSchema,
      body,
      "创建评测批次参数不合法",
      "evalDatasetVersionId",
    );
    if (isServerFixtureMode()) {
      const batch = evalBatchSummarySchema.parse({
        ...fixtureEvalBatchSummary("queued"),
        evalDatasetVersionId: input.evalDatasetVersionId,
        configSnapshotId: input.configSnapshotId,
      });
      return jsonResponse(evalBatchCreateResponseSchema.parse({ batch }));
    }
    const response = await forwardJson({
      method: "POST",
      apiPath: NEST_API_ROUTES.evaluationBatches(),
      body: input,
      responseSchema: evalBatchCreateResponseSchema,
    });
    return jsonResponse(response);
  });
}
