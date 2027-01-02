import "reflect-metadata";

import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";

import {
  ConfigValidationError,
  apiRuntimeConfigSchema,
  parseRuntimeConfig,
  type ApiRuntimeConfig,
} from "@handout/contracts";

import { SupabaseJwtVerifier } from "../../src/access/auth-token-verifier";
import { AppModule } from "../../src/app.module";
import { ConfigModule } from "../../src/config/config.module";
import { RUNTIME_CONFIG, loadApiRuntimeConfig } from "../../src/config/runtime-config";
import { DatabaseModule } from "../../src/database/database.module";
import { PG_POOL_FACTORY } from "../../src/database/pg-pool";
import {
  CHAT_PROVIDER,
  EMBEDDING_PROVIDER,
  MODEL_RUNTIME_CONFIG,
  QUERY_REWRITE_PROVIDER,
  RERANK_PROVIDER,
} from "../../src/model/model.module";
import { loadModelConfig } from "../../src/model/model-config";
import {
  MockChatProvider,
  MockEmbeddingProvider,
  MockQueryRewriteProvider,
  MockRerankProvider,
} from "../../src/model/mock-providers";
import { LangChainChatProvider } from "../../src/model/chat.provider";
import { LangChainEmbeddingProvider } from "../../src/model/embedding.provider";
import { LangChainQueryRewriteProvider } from "../../src/model/query-rewrite.provider";
import { HttpRerankProvider } from "../../src/model/rerank.provider";

const BASE_ENV = {
  PORT: "4010",
  DATABASE_URL: "postgresql://user:pass@127.0.0.1:5432/handout",
  SUPABASE_URL: "https://project.supabase.example.test",
  SUPABASE_PUBLISHABLE_KEY: "pk-public-test",
};

function mockConfig(overrides: Partial<Record<string, string>> = {}): ApiRuntimeConfig {
  return loadApiRuntimeConfig({ ...BASE_ENV, ...overrides });
}

describe("loadApiRuntimeConfig (startup fail-fast validation)", () => {
  it("loads a valid env with defaults and never reads process.env", () => {
    const config = loadApiRuntimeConfig({
      ...BASE_ENV,
      PATH: "/usr/bin",
      MODEL_MODE: "mock",
    });
    expect(config).toMatchObject({
      PORT: 4010,
      DATABASE_URL: BASE_ENV.DATABASE_URL,
      SUPABASE_URL: BASE_ENV.SUPABASE_URL,
      SUPABASE_PUBLISHABLE_KEY: BASE_ENV.SUPABASE_PUBLISHABLE_KEY,
      MODEL_MODE: "mock",
      SYNC_SERVER_ENABLED: true,
      RERANK_ENABLED: false,
    });
  });

  it("fails with ConfigValidationError listing only field names / reasons (no values, no keys)", () => {
    const secretLike = "sk-SENTINEL-should-not-leak";
    let caught: unknown;
    try {
      loadApiRuntimeConfig({
        ...BASE_ENV,
        PORT: "not-a-port",
        MODEL_MODE: "real",
        OPENCODE_GO_API_KEY: secretLike,
        EMBEDDING_API_KEY: secretLike,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConfigValidationError);
    const configError = caught as ConfigValidationError;
    expect(configError.issues.map((issue) => issue.field)).toContain("PORT");
    expect(JSON.stringify(configError.issues)).not.toContain(secretLike);
    expect(configError.message).not.toContain(secretLike);
  });

  it("requires OPENCODE_GO_API_KEY or EMBEDDING_API_KEY only in real mode", () => {
    expect(() => mockConfig({ MODEL_MODE: "mock" })).not.toThrow();
    expect(() => mockConfig({ MODEL_MODE: "real" })).toThrow(ConfigValidationError);
    expect(() => mockConfig({ MODEL_MODE: "real", OPENCODE_GO_API_KEY: "sk-test" })).not.toThrow();
    expect(() => mockConfig({ MODEL_MODE: "real", EMBEDDING_API_KEY: "sk-test" })).not.toThrow();
  });
});

describe("AppModule / ConfigModule (no env required in module factories)", () => {
  it("default AppModule compiles without any env vars and injects RUNTIME_CONFIG=null with mock providers", async () => {
    const keys = [
      "PORT",
      "DATABASE_URL",
      "SUPABASE_URL",
      "SUPABASE_PUBLISHABLE_KEY",
      "MODEL_MODE",
      "OPENCODE_GO_API_KEY",
      "EMBEDDING_API_KEY",
    ] as const;
    const saved = new Map<string, string | undefined>(keys.map((key) => [key, process.env[key]]));
    for (const key of keys) {
      delete process.env[key];
    }
    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
      expect(moduleRef.get(RUNTIME_CONFIG)).toBeNull();
      expect(moduleRef.get(MODEL_RUNTIME_CONFIG)).toMatchObject({ mode: "mock" });
      expect(moduleRef.get(EMBEDDING_PROVIDER)).toBeInstanceOf(MockEmbeddingProvider);
      expect(moduleRef.get(RERANK_PROVIDER)).toBeInstanceOf(MockRerankProvider);
      expect(moduleRef.get(CHAT_PROVIDER)).toBeInstanceOf(MockChatProvider);
      expect(moduleRef.get(QUERY_REWRITE_PROVIDER)).toBeInstanceOf(MockQueryRewriteProvider);
      await moduleRef.close();
    } finally {
      for (const key of keys) {
        const previous = saved.get(key);
        if (previous === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = previous;
        }
      }
    }
  });

  it("forRoot(config) uses the injected mock config and ignores process.env", async () => {
    const config = mockConfig();
    const savedMode = process.env.MODEL_MODE;
    const savedKey = process.env.OPENCODE_GO_API_KEY;
    process.env.MODEL_MODE = "real";
    process.env.OPENCODE_GO_API_KEY = "sk-env-should-be-ignored";
    try {
      const moduleRef = await Test.createTestingModule({
        imports: [AppModule.forRoot(config)],
      }).compile();
      expect(moduleRef.get(RUNTIME_CONFIG)).toEqual(config);
      expect(moduleRef.get(MODEL_RUNTIME_CONFIG)).toMatchObject({ mode: "mock" });
      expect(moduleRef.get(EMBEDDING_PROVIDER)).toBeInstanceOf(MockEmbeddingProvider);
      expect(moduleRef.get(CHAT_PROVIDER)).toBeInstanceOf(MockChatProvider);
      await moduleRef.close();
    } finally {
      if (savedMode === undefined) {
        delete process.env.MODEL_MODE;
      } else {
        process.env.MODEL_MODE = savedMode;
      }
      if (savedKey === undefined) {
        delete process.env.OPENCODE_GO_API_KEY;
      } else {
        process.env.OPENCODE_GO_API_KEY = savedKey;
      }
    }
  });

  it("mock mode produces deterministic 1024-dim embeddings without any network / keys", async () => {
    const config = mockConfig();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(config)],
    }).compile();
    const embedding = moduleRef.get<MockEmbeddingProvider>(EMBEDDING_PROVIDER);
    const first = await embedding.embedQuery("数据结构", {
      modelVersion: "qwen3-embedding-8b",
      timeoutMs: 1000,
    });
    const second = await embedding.embedQuery("数据结构", {
      modelVersion: "qwen3-embedding-8b",
      timeoutMs: 1000,
    });
    expect(first).toHaveLength(1024);
    expect(first).toEqual(second);
    await moduleRef.close();
  });

  it("real mode assembles the LangChain / HTTP providers from injected config", async () => {
    const config = mockConfig({
      MODEL_MODE: "real",
      OPENCODE_GO_API_KEY: "sk-real-test",
      RERANK_ENABLED: "true",
      RERANK_BASE_URL: "https://rerank.example.test/v1/rerank",
      RERANK_API_KEY: "rerank-key-test",
    });
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(config)],
    }).compile();
    expect(moduleRef.get(MODEL_RUNTIME_CONFIG)).toMatchObject({
      mode: "real",
      chat: { apiKey: "sk-real-test" },
      rerank: { baseURL: "https://rerank.example.test/v1/rerank" },
    });
    expect(moduleRef.get(EMBEDDING_PROVIDER)).toBeInstanceOf(LangChainEmbeddingProvider);
    expect(moduleRef.get(CHAT_PROVIDER)).toBeInstanceOf(LangChainChatProvider);
    expect(moduleRef.get(QUERY_REWRITE_PROVIDER)).toBeInstanceOf(LangChainQueryRewriteProvider);
    expect(moduleRef.get(RERANK_PROVIDER)).toBeInstanceOf(HttpRerankProvider);
    await moduleRef.close();
  });
});

describe("config-injected verifier and pg pool (lazy creation)", () => {
  it("SupabaseJwtVerifier does not read process.env and throws lazily when unconfigured", async () => {
    const verifier = new SupabaseJwtVerifier(null);
    await expect(verifier.verify("any-token")).rejects.toThrow(
      "Supabase auth verification configuration is missing",
    );
    expect(() => new SupabaseJwtVerifier()).not.toThrow();
  });

  it("DatabaseModule injects DATABASE_URL from RUNTIME_CONFIG and keeps pool creation lazy", async () => {
    const withoutConfig = await Test.createTestingModule({ imports: [DatabaseModule] }).compile();
    const noConfigFactory = withoutConfig.get<() => unknown>(PG_POOL_FACTORY);
    expect(() => noConfigFactory()).toThrow("DATABASE_URL is not configured");
    await withoutConfig.close();

    const configured = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(mockConfig()), DatabaseModule],
    }).compile();
    const factory = configured.get<() => { end(): Promise<void> }>(PG_POOL_FACTORY);
    const pool = factory();
    await pool.end();
    await configured.close();
  });

  it("loadModelConfig resolves deprecated env aliases only after canonical names", () => {
    const canonical = loadModelConfig({
      MODEL_MODE: "real",
      OPENCODE_GO_API_KEY: "canonical-key",
      OPENCODE_GO_BASE_URL: "https://canonical.example.test/v1",
      MODEL_API_KEY: "alias-key",
      MODEL_BASE_URL: "https://alias.example.test/v1",
      RERANK_ENABLED: true,
      BGE_RERANKER_BASE_URL: "https://alias-rerank.example.test",
      BGE_RERANKER_API_KEY: "alias-rerank-key",
    });
    expect(canonical.chat.apiKey).toBe("canonical-key");
    expect(canonical.chat.baseURL).toBe("https://canonical.example.test/v1");
    expect(canonical.rerank).toEqual({
      enabled: true,
      baseURL: "https://alias-rerank.example.test",
      apiKey: "alias-rerank-key",
    });

    const aliasOnly = loadModelConfig({
      MODEL_MODE: "real",
      MODEL_API_KEY: "alias-key",
      MODEL_BASE_URL: "https://alias.example.test/v1",
    });
    expect(aliasOnly.chat.apiKey).toBe("alias-key");
    expect(aliasOnly.chat.baseURL).toBe("https://alias.example.test/v1");

    expect(() => parseRuntimeConfig(apiRuntimeConfigSchema, { ...BASE_ENV, PORT: "0" })).toThrow(
      ConfigValidationError,
    );
  });
});
