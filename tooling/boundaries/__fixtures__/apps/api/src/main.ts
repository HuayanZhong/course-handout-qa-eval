import { Module } from "@nestjs/common";

import { healthResponseSchema } from "@handout/contracts";

@Module({})
export class AppModule {}

export const mainOk = { Module, healthResponseSchema };
