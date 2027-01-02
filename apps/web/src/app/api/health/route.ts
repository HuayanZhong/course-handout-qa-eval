import { healthResponseSchema } from "@handout/contracts";

import { jsonResponse } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Route Handler（BFF）健康检查最小接入：
 * 仅返回本机服务状态，不转发 NestJS、不连接 Supabase / 模型 / 数据库。
 */
export function GET(): Response {
  return jsonResponse(healthResponseSchema.parse({ status: "ok", service: "web" }));
}
