import { Module } from "@nestjs/common";

import { HealthController } from "./access/health.controller";

@Module({
  controllers: [HealthController],
})
export class AppModule {}
