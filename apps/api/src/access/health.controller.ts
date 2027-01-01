import { Controller, Get } from "@nestjs/common";

import { healthResponseSchema, type HealthResponse } from "@handout/contracts";

/** 接入层 HEALTH：健康检查最小接入，不访问数据库 / 模型 / 外部网络。 */
@Controller("health")
export class HealthController {
  @Get()
  getHealth(): HealthResponse {
    return healthResponseSchema.parse({ status: "ok", service: "api" });
  }
}
