import { DynamicModule, Global, Module } from "@nestjs/common";

import type { ApiRuntimeConfig } from "@handout/contracts";

import { RUNTIME_CONFIG } from "./runtime-config";

/**
 * 运行配置模块（全局）：`AppModule.forRoot(config)` 注入入口校验后的配置；
 * 默认 `AppModule`（无 env 的单测 / 集成测试）注入 `null`，不抛错、不读 `process.env`。
 */
@Global()
@Module({})
export class ConfigModule {
  static forRoot(config: ApiRuntimeConfig | null): DynamicModule {
    return {
      module: ConfigModule,
      global: true,
      providers: [{ provide: RUNTIME_CONFIG, useValue: config }],
      exports: [RUNTIME_CONFIG],
    };
  }
}
