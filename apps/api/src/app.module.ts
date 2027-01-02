import { type DynamicModule, Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";

import type { ApiRuntimeConfig } from "@handout/contracts";

import { AUTH_TOKEN_VERIFIER, SupabaseJwtVerifier } from "./access/auth-token-verifier";
import { HealthController } from "./access/health.controller";
import { RedactedLoggingInterceptor } from "./access/redacted-logging.interceptor";
import { SupabaseAuthGuard } from "./access/supabase-auth.guard";
import { UnifiedExceptionFilter } from "./access/unified-exception.filter";
import { ConfigModule } from "./config/config.module";
import { RUNTIME_CONFIG } from "./config/runtime-config";
import { DatabaseModule } from "./database/database.module";
import { QaModule } from "./modules/qa/qa.module";

const APP_PROVIDERS = [
  {
    provide: AUTH_TOKEN_VERIFIER,
    useFactory: (config: ApiRuntimeConfig | null) =>
      new SupabaseJwtVerifier(
        config === null
          ? null
          : {
              supabaseUrl: config.SUPABASE_URL,
              publishableKey: config.SUPABASE_PUBLISHABLE_KEY,
            },
      ),
    inject: [RUNTIME_CONFIG],
  },
  { provide: APP_GUARD, useClass: SupabaseAuthGuard },
  { provide: APP_INTERCEPTOR, useClass: RedactedLoggingInterceptor },
  { provide: APP_FILTER, useClass: UnifiedExceptionFilter },
];

/**
 * 根模块：
 * - 默认形态（`imports: [AppModule]`，无 env 的单测 / 集成测试）注入 `RUNTIME_CONFIG=null`：
 *   不读 `process.env`、不因缺配置抛错，provider 延迟创建（`/health` 可用）；
 * - 生产入口 `main.ts` 在 `NestFactory.create` 前完成 `loadApiRuntimeConfig(process.env)`
 *   fail-fast，并以 `AppModule.forRoot(config)` 注入已校验配置。
 */
@Module({
  imports: [ConfigModule.forRoot(null), DatabaseModule, QaModule],
  controllers: [HealthController],
  providers: APP_PROVIDERS,
})
export class AppModule {
  static forRoot(config: ApiRuntimeConfig): DynamicModule {
    return {
      module: ConfiguredAppModule,
      imports: [ConfigModule.forRoot(config), DatabaseModule, QaModule],
      controllers: [HealthController],
      providers: APP_PROVIDERS,
    };
  }
}

/** `AppModule.forRoot(config)` 的独立模块令牌：避免与默认 `AppModule` 的 null 配置合并。 */
@Module({})
class ConfiguredAppModule {}
