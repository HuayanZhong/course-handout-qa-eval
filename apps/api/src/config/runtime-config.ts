import {
  apiRuntimeConfigSchema,
  parseRuntimeConfig,
  type ApiRuntimeConfig,
} from "@handout/contracts";

/** NestJS 注入令牌：已校验的 API 运行配置（无配置 / 单测时为 `null`）。 */
export const RUNTIME_CONFIG = "HANDOUT_RUNTIME_CONFIG";

export type { ApiRuntimeConfig };

/**
 * 唯一读取 API 运行环境并校验的入口（仅 `main.ts` 进程入口调用；模块 provider 工厂不读 `process.env`）。
 * 校验失败抛 `ConfigValidationError`（`issues` 仅 `{ field, reason }`，不含任何配置值 / 密钥）。
 */
export function loadApiRuntimeConfig(
  env: Readonly<Record<string, string | undefined>>,
): ApiRuntimeConfig {
  return parseRuntimeConfig(apiRuntimeConfigSchema, env);
}
