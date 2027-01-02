import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";

import { AUTH_TOKEN_VERIFIER, SupabaseJwtVerifier } from "./access/auth-token-verifier";
import { HealthController } from "./access/health.controller";
import { RedactedLoggingInterceptor } from "./access/redacted-logging.interceptor";
import { SupabaseAuthGuard } from "./access/supabase-auth.guard";
import { UnifiedExceptionFilter } from "./access/unified-exception.filter";
import { DatabaseModule } from "./database/database.module";
import { QaModule } from "./modules/qa/qa.module";

@Module({
  imports: [DatabaseModule, QaModule],
  controllers: [HealthController],
  providers: [
    {
      provide: AUTH_TOKEN_VERIFIER,
      useFactory: () => new SupabaseJwtVerifier(),
    },
    { provide: APP_GUARD, useClass: SupabaseAuthGuard },
    { provide: APP_INTERCEPTOR, useClass: RedactedLoggingInterceptor },
    { provide: APP_FILTER, useClass: UnifiedExceptionFilter },
  ],
})
export class AppModule {}
