import { z } from "zod";

/** 健康检查响应：只返回组件名 + ok / degraded（Q-23、DD-25）。 */
export const healthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  service: z.string().min(1),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
