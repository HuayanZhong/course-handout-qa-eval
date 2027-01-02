import { z } from "zod";

/**
 * 启动期运行配置契约（模块 7，FOMA-37 T1 / 计划 v2 §B-2）。
 *
 * - 三个进程各一份 env schema：`apiRuntimeConfigSchema` / `bffRuntimeConfigSchema` /
 *   `desktopRuntimeConfigSchema`；字段名即环境变量名（`SCREAMING_SNAKE_CASE`）。
 * - `parseRuntimeConfig(schema, env)` **只读取 schema 白名单键**（不因 `PATH` 等系统变量报错），
 *   失败抛 `ConfigValidationError`，`issues` 仅含 `{ field, reason }`（字段路径 / 静态原因），
 *   **绝不回显任何配置值或密钥**。
 * - 本文件不读取 `process.env`（纯函数，可被服务端 / BFF / 桌面主进程与测试共用）。
 * - fail-fast 仅在进程入口触发（`apps/api/src/main.ts` 等）；模块 provider 工厂不抛错。
 */

/** OpenCode Go OpenAI 兼容端点默认基址（生成 / 向量共用）。 */
export const DEFAULT_OPENCODE_GO_BASE_URL = "https://opencode.ai/inference/go/openai/v1";

export const modelModeSchema = z.enum(["mock", "real"]);
export type ModelMode = z.infer<typeof modelModeSchema>;

export interface ConfigIssue {
  /** 出错的环境变量名 / 字段路径（不含值）。 */
  field: string;
  /** 静态原因（不含配置值、密钥或原始输入）。 */
  reason: string;
}

/** 启动期配置校验失败：`issues` 仅含 `{ field, reason }`，`message` 同样不含任何值。 */
export class ConfigValidationError extends Error {
  readonly issues: readonly ConfigIssue[];

  constructor(issues: readonly ConfigIssue[]) {
    super(
      `Invalid runtime configuration: ${issues.map((issue) => `${issue.field}: ${issue.reason}`).join("; ")}`,
    );
    this.name = "ConfigValidationError";
    this.issues = issues;
  }
}

function trimOrUndefined(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

interface ParsedUrl {
  protocol: string;
  hostname: string;
  username: string;
  password: string;
  pathname: string;
  search: string;
  hash: string;
}

/**
 * 纯字符串 URL 解析（`packages/contracts` 不依赖 `URL` 全局类型 / DOM lib，可在渲染进程 / preload / 服务端共用）。
 */
function parseUrl(value: string): ParsedUrl | null {
  if (/\s/.test(value)) {
    return null;
  }
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(value);
  if (match === null) {
    return null;
  }
  const protocol = `${(match[1] ?? "").toLowerCase()}:`;
  const authority = match[2] ?? "";
  if (authority.length === 0) {
    return null;
  }
  const atIndex = authority.lastIndexOf("@");
  const userInfo = atIndex >= 0 ? authority.slice(0, atIndex) : "";
  const hostPort = atIndex >= 0 ? authority.slice(atIndex + 1) : authority;
  if (hostPort.length === 0) {
    return null;
  }
  let hostname: string;
  let port: string | null = null;
  if (hostPort.startsWith("[")) {
    const closing = hostPort.indexOf("]");
    if (closing < 0) {
      return null;
    }
    hostname = hostPort.slice(1, closing);
    const rest = hostPort.slice(closing + 1);
    if (rest.length > 0) {
      if (!rest.startsWith(":")) {
        return null;
      }
      port = rest.slice(1);
    }
  } else {
    const colon = hostPort.lastIndexOf(":");
    if (colon >= 0) {
      hostname = hostPort.slice(0, colon);
      port = hostPort.slice(colon + 1);
    } else {
      hostname = hostPort;
    }
    if (hostname.includes(":")) {
      return null;
    }
  }
  if (hostname.length === 0) {
    return null;
  }
  if (port !== null) {
    if (!/^\d{1,5}$/.test(port)) {
      return null;
    }
    const portNumber = Number(port);
    if (portNumber < 1 || portNumber > 65535) {
      return null;
    }
  }
  const separator = userInfo.indexOf(":");
  return {
    protocol,
    hostname: hostname.toLowerCase(),
    username: separator >= 0 ? userInfo.slice(0, separator) : userInfo,
    password: separator >= 0 ? userInfo.slice(separator + 1) : "",
    pathname: match[3] ?? "",
    search: match[4] ?? "",
    hash: match[5] ?? "",
  };
}

function hasProtocol(value: string, protocols: readonly string[]): boolean {
  const url = parseUrl(value);
  return url !== null && protocols.includes(url.protocol);
}

function isHttpUrl(value: string): boolean {
  return hasProtocol(value, ["http:", "https:"]);
}

function isPostgresUrl(value: string): boolean {
  return hasProtocol(value, ["postgres:", "postgresql:"]);
}

/** 仅允许回环地址（`127.0.0.1` / `localhost`）、无凭据、无查询 / 片段、路径为空或仅根路径。 */
function isLoopbackBaseUrl(value: string): boolean {
  const url = parseUrl(value);
  if (url === null) {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return false;
  }
  const hostname = url.hostname;
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    return false;
  }
  if (url.username !== "" || url.password !== "") {
    return false;
  }
  if (url.pathname !== "" && url.pathname !== "/") {
    return false;
  }
  return url.search === "" && url.hash === "";
}

const requiredString = z.preprocess(trimOrUndefined, z.string().min(1, "is required"));
const optionalString = z.preprocess(trimOrUndefined, z.string().min(1).optional());
const requiredHttpUrl = z.preprocess(
  trimOrUndefined,
  z.string().min(1, "is required").refine(isHttpUrl, { message: "must be a valid http(s) URL" }),
);
const optionalHttpUrl = z.preprocess(
  trimOrUndefined,
  z.string().min(1).refine(isHttpUrl, { message: "must be a valid http(s) URL" }).optional(),
);
const requiredPostgresUrl = z.preprocess(
  trimOrUndefined,
  z
    .string()
    .min(1, "is required")
    .refine(isPostgresUrl, { message: "must be a valid postgres(ql):// URL" }),
);
const requiredLoopbackUrl = z.preprocess(
  trimOrUndefined,
  z.string().min(1, "is required").refine(isLoopbackBaseUrl, {
    message: "must be a loopback http(s) base URL (127.0.0.1 / localhost, root path only)",
  }),
);

function requiredIntRange(minimum: number, maximum: number) {
  return z.preprocess(
    trimOrUndefined,
    z
      .string()
      .min(1, "is required")
      .regex(/^\d+$/, "must be an integer")
      .transform((value) => Number(value))
      .pipe(
        z
          .number()
          .int("must be an integer")
          .min(minimum, `must be >= ${minimum}`)
          .max(maximum, `must be <= ${maximum}`),
      ),
  );
}

function booleanWithDefault(fallback: boolean) {
  const fallbackLiteral = fallback ? "true" : "false";
  return z.preprocess(
    (value) => {
      if (value === undefined) {
        return fallbackLiteral;
      }
      if (typeof value === "string") {
        const normalized = value.trim().toLowerCase();
        return normalized.length === 0 ? fallbackLiteral : normalized;
      }
      return value;
    },
    z
      .enum(["true", "false"], { error: "must be true or false" })
      .transform((value) => value === "true"),
  );
}

const modelModeWithDefault = z.preprocess((value) => {
  if (value === undefined) {
    return "mock";
  }
  if (typeof value === "string") {
    const normalized = value.trim();
    return normalized.length === 0 ? "mock" : normalized;
  }
  return value;
}, modelModeSchema);

function hasText(value: string | undefined): boolean {
  return value !== undefined;
}

/**
 * API（NestJS）运行配置。
 *
 * 必填：`PORT`（1..65535 整数）、`DATABASE_URL`（`postgres(ql)://`）、`SUPABASE_URL`、
 * `SUPABASE_PUBLISHABLE_KEY`。默认：`MODEL_MODE=mock`、`SYNC_SERVER_ENABLED=true`、
 * `RERANK_ENABLED=false`。旧别名 `MODEL_BASE_URL` / `MODEL_API_KEY` /
 * `BGE_RERANKER_BASE_URL` / `BGE_RERANKER_API_KEY` 仍可读取（规范名优先，deprecated）。
 * `MODEL_MODE=real` 要求 `OPENCODE_GO_API_KEY`（或旧别名 `MODEL_API_KEY`）与
 * `EMBEDDING_API_KEY` 至少其一；`RERANK_ENABLED=true` 时要求 `RERANK_BASE_URL`（或旧别名）
 * 与 `RERANK_API_KEY`（或旧别名）。
 */
export const apiRuntimeConfigSchema = z
  .object({
    PORT: requiredIntRange(1, 65535),
    DATABASE_URL: requiredPostgresUrl,
    SUPABASE_URL: requiredHttpUrl,
    SUPABASE_PUBLISHABLE_KEY: requiredString,
    SUPABASE_SECRET_KEY: optionalString,
    MODEL_MODE: modelModeWithDefault,
    SYNC_SERVER_ENABLED: booleanWithDefault(true),
    RERANK_ENABLED: booleanWithDefault(false),
    OPENCODE_GO_API_KEY: optionalString,
    OPENCODE_GO_BASE_URL: optionalHttpUrl,
    OPENCODE_SESSION_ID: optionalString,
    EMBEDDING_BASE_URL: optionalHttpUrl,
    EMBEDDING_API_KEY: optionalString,
    RERANK_BASE_URL: optionalHttpUrl,
    RERANK_API_KEY: optionalString,
    // deprecated 旧别名（规范名优先）
    MODEL_BASE_URL: optionalHttpUrl,
    MODEL_API_KEY: optionalString,
    BGE_RERANKER_BASE_URL: optionalHttpUrl,
    BGE_RERANKER_API_KEY: optionalString,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.MODEL_MODE === "real") {
      const hasChatKey = hasText(value.OPENCODE_GO_API_KEY) || hasText(value.MODEL_API_KEY);
      const hasEmbeddingKey = hasText(value.EMBEDDING_API_KEY);
      if (!hasChatKey && !hasEmbeddingKey) {
        ctx.addIssue({
          code: "custom",
          path: ["OPENCODE_GO_API_KEY"],
          message: "MODEL_MODE=real requires OPENCODE_GO_API_KEY or EMBEDDING_API_KEY",
        });
      }
    }
    if (value.RERANK_ENABLED) {
      if (!hasText(value.RERANK_BASE_URL) && !hasText(value.BGE_RERANKER_BASE_URL)) {
        ctx.addIssue({
          code: "custom",
          path: ["RERANK_BASE_URL"],
          message: "RERANK_ENABLED=true requires RERANK_BASE_URL",
        });
      }
      if (!hasText(value.RERANK_API_KEY) && !hasText(value.BGE_RERANKER_API_KEY)) {
        ctx.addIssue({
          code: "custom",
          path: ["RERANK_API_KEY"],
          message: "RERANK_ENABLED=true requires RERANK_API_KEY",
        });
      }
    } else if (
      hasText(value.RERANK_BASE_URL) ||
      hasText(value.RERANK_API_KEY) ||
      hasText(value.BGE_RERANKER_BASE_URL) ||
      hasText(value.BGE_RERANKER_API_KEY)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["RERANK_ENABLED"],
        message: "RERANK_ENABLED must be true when RERANK_* is configured",
      });
    }
  });
export type ApiRuntimeConfig = z.infer<typeof apiRuntimeConfigSchema>;

/** BFF（Next.js 本机服务）运行配置：懒校验（Route Handler 首次调用时），构建期不得因缺 env 失败。 */
export const bffRuntimeConfigSchema = z
  .object({
    SUPABASE_URL: requiredHttpUrl,
    SUPABASE_PUBLISHABLE_KEY: requiredString,
    API_BASE_URL: requiredHttpUrl,
    NEXT_PUBLIC_SUPABASE_URL: optionalHttpUrl,
  })
  .strict();
export type BffRuntimeConfig = z.infer<typeof bffRuntimeConfigSchema>;

/** 桌面主进程运行配置：`BFF_BASE_URL` 仅允许回环地址；校验失败不创建窗口。 */
export const desktopRuntimeConfigSchema = z
  .object({
    BFF_BASE_URL: requiredLoopbackUrl,
  })
  .strict();
export type DesktopRuntimeConfig = z.infer<typeof desktopRuntimeConfigSchema>;

/**
 * 按 schema 白名单键从 env 记录读取候选值并校验；失败抛 `ConfigValidationError`
 * （`issues` 仅 `{ field, reason }`，不包含任何值）。不读取 `process.env`，不修改入参。
 */
export function parseRuntimeConfig<T>(
  schema: z.ZodType<T>,
  env: Readonly<Record<string, string | undefined>>,
): T {
  const shape = (schema as unknown as { shape?: Record<string, unknown> }).shape;
  if (shape === undefined) {
    throw new TypeError("parseRuntimeConfig requires a Zod object schema");
  }
  const candidate: Record<string, unknown> = {};
  for (const key of Object.keys(shape)) {
    if (Object.prototype.hasOwnProperty.call(env, key)) {
      candidate[key] = env[key];
    }
  }
  const result = schema.safeParse(candidate);
  if (!result.success) {
    const issues: ConfigIssue[] = result.error.issues.map((issue) => ({
      field: issue.path.length > 0 ? issue.path.map(String).join(".") : "config",
      reason: issue.message,
    }));
    throw new ConfigValidationError(issues);
  }
  return result.data;
}
