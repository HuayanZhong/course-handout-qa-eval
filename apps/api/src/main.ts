import "reflect-metadata";

import { NestFactory } from "@nestjs/core";

import { ConfigValidationError, type ApiRuntimeConfig } from "@handout/contracts";

import { AppModule } from "./app.module";
import { loadApiRuntimeConfig } from "./config/runtime-config";

/**
 * 启动期配置 fail-fast：校验失败只输出 `{ field, reason }`（不含任何配置值 / 密钥），
 * 不监听端口、进程以非零码退出。
 */
function readStartupConfig(): ApiRuntimeConfig | null {
  try {
    return loadApiRuntimeConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigValidationError) {
      for (const issue of error.issues) {
        console.error(JSON.stringify({ field: issue.field, reason: issue.reason }));
      }
      process.exitCode = 1;
      return null;
    }
    throw error;
  }
}

async function bootstrap(): Promise<void> {
  const config = readStartupConfig();
  if (config === null) {
    return;
  }
  const app = await NestFactory.create(AppModule.forRoot(config));
  await app.listen(config.PORT);
}

void bootstrap();
