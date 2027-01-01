import { Controller, Get } from "@nestjs/common";

import { healthResponseSchema, type HealthResponse } from "@handout/contracts";

import { Public } from "./public.decorator";

/** 接入层 HEALTH：健康检查白名单路由，不访问数据库 / 模型 / 外部网络。 */
@Public()
@Controller("health")
export class HealthController {
  @Get()
  getHealth(): HealthResponse {
    return healthResponseSchema.parse({ status: "ok", service: "api" });
  }
}
