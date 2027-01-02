import { describe, expect, it } from "vitest";

import {
  ConfigValidationError,
  DEFAULT_OPENCODE_GO_BASE_URL,
  apiRuntimeConfigSchema,
  bffRuntimeConfigSchema,
  desktopRuntimeConfigSchema,
  modelModeSchema,
  parseRuntimeConfig,
} from "../src/index";

const VALID_API_ENV = {
  PORT: "3001",
  DATABASE_URL: "postgresql://user:pass@db.example.test:5432/postgres",
  SUPABASE_URL: "https://project.supabase.example.test",
  SUPABASE_PUBLISHABLE_KEY: "pk-test-public",
};

function expectConfigError(run: () => unknown): ConfigValidationError {
  try {
    run();
  } catch (error) {
    if (error instanceof ConfigValidationError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected ConfigValidationError");
}

describe("apiRuntimeConfigSchema / parseRuntimeConfig", () => {
  it("accepts minimal valid env and applies defaults (mock mode, sync enabled, rerank off)", () => {
    const config = parseRuntimeConfig(apiRuntimeConfigSchema, VALID_API_ENV);
    expect(config).toMatchObject({
      PORT: 3001,
      DATABASE_URL: VALID_API_ENV.DATABASE_URL,
      SUPABASE_URL: VALID_API_ENV.SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY: VALID_API_ENV.SUPABASE_PUBLISHABLE_KEY,
      MODEL_MODE: "mock",
      SYNC_SERVER_ENABLED: true,
      RERANK_ENABLED: false,
    });
    expect(config.OPENCODE_GO_API_KEY).toBeUndefined();
    expect(config.SUPABASE_SECRET_KEY).toBeUndefined();
  });

  it("reads only whitelisted keys and ignores unrelated environment variables", () => {
    const config = parseRuntimeConfig(apiRuntimeConfigSchema, {
      ...VALID_API_ENV,
      PATH: "/usr/bin",
      SECRET_THING: "not-a-config-var",
      MODEL_MODE: "mock",
    });
    expect(config.PORT).toBe(3001);
    expect("PATH" in config).toBe(false);
    expect("SECRET_THING" in config).toBe(false);
  });

  it("parses booleans and optional values; blank strings are treated as unset", () => {
    const config = parseRuntimeConfig(apiRuntimeConfigSchema, {
      ...VALID_API_ENV,
      SYNC_SERVER_ENABLED: "false",
      RERANK_ENABLED: " False ",
      SUPABASE_SECRET_KEY: "   ",
      OPENCODE_GO_BASE_URL: DEFAULT_OPENCODE_GO_BASE_URL,
      OPENCODE_SESSION_ID: " session-1 ",
    });
    expect(config.SYNC_SERVER_ENABLED).toBe(false);
    expect(config.RERANK_ENABLED).toBe(false);
    expect(config.SUPABASE_SECRET_KEY).toBeUndefined();
    expect(config.OPENCODE_GO_BASE_URL).toBe(DEFAULT_OPENCODE_GO_BASE_URL);
    expect(config.OPENCODE_SESSION_ID).toBe("session-1");
  });

  it("reports missing / malformed fields as { field, reason } without echoing values", () => {
    const secretSentinel = "SENTINEL_pk_should_never_appear_in_errors_9f8e7d";
    const urlSentinel = "SENTINEL_not_a_url_value_should_not_leak";
    const error = expectConfigError(() =>
      parseRuntimeConfig(apiRuntimeConfigSchema, {
        PORT: "70000",
        DATABASE_URL: urlSentinel,
        SUPABASE_URL: "ftp://not-http.example.test",
        SUPABASE_PUBLISHABLE_KEY: "   ",
        MODEL_MODE: secretSentinel,
      }),
    );
    const fields = error.issues.map((issue) => issue.field).toSorted();
    expect(fields).toEqual(
      ["DATABASE_URL", "MODEL_MODE", "PORT", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_URL"].toSorted(),
    );
    for (const issue of error.issues) {
      expect(issue.reason.length).toBeGreaterThan(0);
      expect(issue.reason).not.toContain(secretSentinel);
      expect(issue.reason).not.toContain(urlSentinel);
    }
    expect(error.message).not.toContain(secretSentinel);
    expect(error.message).not.toContain(urlSentinel);
  });

  it.each([
    ["missing PORT", { ...VALID_API_ENV, PORT: "" }],
    ["non-numeric PORT", { ...VALID_API_ENV, PORT: "abc" }],
    ["PORT out of range", { ...VALID_API_ENV, PORT: "65536" }],
    ["invalid DATABASE_URL protocol", { ...VALID_API_ENV, DATABASE_URL: "mysql://db:3306/app" }],
    ["missing SUPABASE_URL", { ...VALID_API_ENV, SUPABASE_URL: "" }],
    ["invalid MODEL_MODE", { ...VALID_API_ENV, MODEL_MODE: "prod" }],
    ["invalid SYNC_SERVER_ENABLED", { ...VALID_API_ENV, SYNC_SERVER_ENABLED: "yes" }],
  ])("rejects %s", (_label, env) => {
    const error = expectConfigError(() => parseRuntimeConfig(apiRuntimeConfigSchema, env));
    expect(error.issues.length).toBeGreaterThan(0);
  });

  it("requires at least one model key when MODEL_MODE=real", () => {
    const none = expectConfigError(() =>
      parseRuntimeConfig(apiRuntimeConfigSchema, { ...VALID_API_ENV, MODEL_MODE: "real" }),
    );
    expect(none.issues.map((issue) => issue.field)).toContain("OPENCODE_GO_API_KEY");
    expect(none.message).toContain("MODEL_MODE=real");

    const withChatKey = parseRuntimeConfig(apiRuntimeConfigSchema, {
      ...VALID_API_ENV,
      MODEL_MODE: "real",
      OPENCODE_GO_API_KEY: "sk-chat-test",
    });
    expect(withChatKey.MODEL_MODE).toBe("real");

    const withEmbeddingKey = parseRuntimeConfig(apiRuntimeConfigSchema, {
      ...VALID_API_ENV,
      MODEL_MODE: "real",
      EMBEDDING_API_KEY: "sk-embedding-test",
    });
    expect(withEmbeddingKey.EMBEDDING_API_KEY).toBe("sk-embedding-test");

    const withDeprecatedAlias = parseRuntimeConfig(apiRuntimeConfigSchema, {
      ...VALID_API_ENV,
      MODEL_MODE: "real",
      MODEL_API_KEY: "sk-alias-test",
    });
    expect(withDeprecatedAlias.MODEL_API_KEY).toBe("sk-alias-test");
  });

  it("requires rerank endpoint and key only when RERANK_ENABLED=true", () => {
    const missing = expectConfigError(() =>
      parseRuntimeConfig(apiRuntimeConfigSchema, {
        ...VALID_API_ENV,
        RERANK_ENABLED: "true",
      }),
    );
    expect(missing.issues.map((issue) => issue.field)).toContain("RERANK_BASE_URL");
    expect(missing.issues.map((issue) => issue.field)).toContain("RERANK_API_KEY");

    const withAliases = parseRuntimeConfig(apiRuntimeConfigSchema, {
      ...VALID_API_ENV,
      RERANK_ENABLED: "true",
      BGE_RERANKER_BASE_URL: "https://rerank.example.test/v1",
      BGE_RERANKER_API_KEY: "rerank-key-test",
    });
    expect(withAliases.RERANK_ENABLED).toBe(true);
    expect(withAliases.BGE_RERANKER_BASE_URL).toBe("https://rerank.example.test/v1");

    const configuredButDisabled = expectConfigError(() =>
      parseRuntimeConfig(apiRuntimeConfigSchema, {
        ...VALID_API_ENV,
        RERANK_BASE_URL: "https://rerank.example.test/v1",
        RERANK_API_KEY: "rerank-key-test",
      }),
    );
    expect(configuredButDisabled.issues.map((issue) => issue.field)).toContain("RERANK_ENABLED");
  });

  it.each(["http://localhost:abc", "http://localhost:", "http://127.0.0.1:99999"])(
    "rejects malformed URL port %s for SUPABASE_URL",
    (supabaseUrl) => {
      const error = expectConfigError(() =>
        parseRuntimeConfig(apiRuntimeConfigSchema, { ...VALID_API_ENV, SUPABASE_URL: supabaseUrl }),
      );
      expect(error.issues.map((issue) => issue.field)).toContain("SUPABASE_URL");
    },
  );

  it("exposes the mock|real model mode enum", () => {
    expect(modelModeSchema.options).toEqual(["mock", "real"]);
  });

  it("rejects non-object schemas passed to parseRuntimeConfig", () => {
    expect(() => parseRuntimeConfig(modelModeSchema, { MODEL_MODE: "mock" })).toThrow(TypeError);
  });
});

describe("bffRuntimeConfigSchema", () => {
  it("accepts the required BFF env", () => {
    const config = parseRuntimeConfig(bffRuntimeConfigSchema, {
      SUPABASE_URL: "https://project.supabase.example.test",
      SUPABASE_PUBLISHABLE_KEY: "pk-public",
      API_BASE_URL: "http://127.0.0.1:4000",
    });
    expect(config).toEqual({
      SUPABASE_URL: "https://project.supabase.example.test",
      SUPABASE_PUBLISHABLE_KEY: "pk-public",
      API_BASE_URL: "http://127.0.0.1:4000",
    });
  });

  it("reports each missing required field", () => {
    const error = expectConfigError(() => parseRuntimeConfig(bffRuntimeConfigSchema, {}));
    expect(error.issues.map((issue) => issue.field).toSorted()).toEqual(
      ["API_BASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_URL"].toSorted(),
    );
  });

  it("accepts optional NEXT_PUBLIC_SUPABASE_URL build placeholder", () => {
    const config = parseRuntimeConfig(bffRuntimeConfigSchema, {
      SUPABASE_URL: "https://project.supabase.example.test",
      SUPABASE_PUBLISHABLE_KEY: "pk-public",
      API_BASE_URL: "http://127.0.0.1:4000",
      NEXT_PUBLIC_SUPABASE_URL: "https://project.supabase.example.test",
    });
    expect(config.NEXT_PUBLIC_SUPABASE_URL).toBe("https://project.supabase.example.test");
  });
});

describe("desktopRuntimeConfigSchema", () => {
  it.each([
    "http://127.0.0.1:3000",
    "http://localhost:3000",
    "https://localhost:3443/",
    "http://127.0.0.1",
  ])("accepts loopback BFF_URL %s", (bffBaseUrl) => {
    expect(parseRuntimeConfig(desktopRuntimeConfigSchema, { BFF_BASE_URL: bffBaseUrl })).toEqual({
      BFF_BASE_URL: bffBaseUrl,
    });
  });

  it.each([
    ["external host", "https://bff.example.com"],
    ["non-http protocol", "ftp://localhost"],
    ["non-root path", "http://localhost:3000/api"],
    ["credentials", "http://user:pass@localhost:3000"],
    ["query string", "http://localhost:3000/?x=1"],
    ["hash", "http://localhost:3000/#x"],
    ["non-numeric port", "http://localhost:abc"],
    ["empty port", "http://localhost:"],
    ["port out of range", "http://127.0.0.1:99999"],
    ["trailing garbage after ipv6", "http://[::1]abc:3000"],
    ["missing", ""],
  ])("rejects %s", (_label, bffBaseUrl) => {
    const error = expectConfigError(() =>
      parseRuntimeConfig(desktopRuntimeConfigSchema, { BFF_BASE_URL: bffBaseUrl }),
    );
    expect(error.issues.map((issue) => issue.field)).toContain("BFF_BASE_URL");
  });
});
