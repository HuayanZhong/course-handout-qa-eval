import { describe, expect, it } from "vitest";

import {
  DEFAULT_EMBEDDING_MODEL_VERSION,
  DEFAULT_GENERATION_MODEL_VERSION,
} from "@handout/deterministic";

import { createChatModel } from "../../src/model/chat-client";
import { EMBEDDING_DIMENSION, createEmbeddingModel } from "../../src/model/embedding.provider";
import {
  DEFAULT_MODEL_BASE_URL,
  MODEL_USER_AGENT,
  buildModelHeaders,
  loadModelConfig,
} from "../../src/model/model-config";
import type { ModelRuntimeConfig } from "../../src/model/provider.types";

describe("model runtime config (OpenCode Go convention)", () => {
  it("uses the new model seeds and OpenCode Go defaults without any real key", () => {
    expect(DEFAULT_GENERATION_MODEL_VERSION).toBe("deepseek-v4.1-flash");
    expect(DEFAULT_EMBEDDING_MODEL_VERSION).toBe("qwen3-embedding-8b");
    expect(DEFAULT_MODEL_BASE_URL).toBe("https://opencode.ai/inference/go/openai/v1");
    expect(EMBEDDING_DIMENSION).toBe(1024);

    const config = loadModelConfig({});
    expect(config.mode).toBe("mock");
    expect(config.chat.apiKey).toBeNull();
    expect(config.chat.baseURL).toBe(DEFAULT_MODEL_BASE_URL);
    expect(config.embedding.apiKey).toBeNull();
    expect(config.embedding.baseURL).toBe(DEFAULT_MODEL_BASE_URL);
    expect(config.rerank).toEqual({ enabled: false, baseURL: null, apiKey: null });
    expect(config.chat.sessionId.length).toBeGreaterThan(0);
    expect(config.chat.userAgent).toBe(MODEL_USER_AGENT);
    expect(config.chat.userAgent).not.toContain("OpenAI");
  });

  it("reads env overrides (OPENCODE_GO_* shared by generation and embedding)", () => {
    const config = loadModelConfig({
      OPENCODE_GO_API_KEY: "test-key",
      OPENCODE_GO_BASE_URL: "https://opencode.example.test/v1",
      OPENCODE_SESSION_ID: "session-42",
      EMBEDDING_API_KEY: "embedding-key",
      RERANK_ENABLED: true,
      RERANK_BASE_URL: "https://rerank.example.test/v1/rerank",
      RERANK_API_KEY: "rerank-key",
    });
    expect(config.chat).toMatchObject({
      apiKey: "test-key",
      baseURL: "https://opencode.example.test/v1",
      sessionId: "session-42",
    });
    expect(config.embedding).toMatchObject({
      apiKey: "embedding-key",
      baseURL: "https://opencode.example.test/v1",
      sessionId: "session-42",
    });
    expect(config.rerank).toEqual({
      enabled: true,
      baseURL: "https://rerank.example.test/v1/rerank",
      apiKey: "rerank-key",
    });
  });

  it("builds session and custom User-Agent headers for OpenCode Go chat requests", () => {
    expect(buildModelHeaders("session-42", MODEL_USER_AGENT)).toEqual({
      "x-opencode-session": "session-42",
      "user-agent": MODEL_USER_AGENT,
    });

    const config: ModelRuntimeConfig["chat"] = {
      apiKey: "test-key",
      baseURL: DEFAULT_MODEL_BASE_URL,
      sessionId: "session-42",
      userAgent: MODEL_USER_AGENT,
    };
    const model = createChatModel(config, {
      modelVersion: "deepseek-v4.1-flash",
      timeoutMs: 1000,
      stage: "generation",
    });
    const raw = model as unknown as {
      model: string;
      clientConfig: { baseURL?: string; defaultHeaders?: Record<string, string> };
    };
    expect(raw.model).toBe("deepseek-v4.1-flash");
    expect(raw.clientConfig.baseURL).toBe(DEFAULT_MODEL_BASE_URL);
    expect(raw.clientConfig.defaultHeaders?.["x-opencode-session"]).toBe("session-42");
    expect(raw.clientConfig.defaultHeaders?.["user-agent"]).toBe(MODEL_USER_AGENT);
  });

  it("configures embedding requests with dimensions=1024 and OpenCode Go headers", () => {
    const model = createEmbeddingModel(
      {
        apiKey: "test-key",
        baseURL: DEFAULT_MODEL_BASE_URL,
        sessionId: "session-42",
        userAgent: MODEL_USER_AGENT,
      },
      { modelVersion: "qwen3-embedding-8b", timeoutMs: 1000 },
    );
    const raw = model as unknown as {
      model: string;
      dimensions?: number;
      clientConfig: { baseURL?: string; defaultHeaders?: Record<string, string> };
    };
    expect(raw.model).toBe("qwen3-embedding-8b");
    expect(raw.dimensions).toBe(1024);
    expect(raw.clientConfig.baseURL).toBe(DEFAULT_MODEL_BASE_URL);
    expect(raw.clientConfig.defaultHeaders?.["x-opencode-session"]).toBe("session-42");
    expect(raw.clientConfig.defaultHeaders?.["user-agent"]).toBe(MODEL_USER_AGENT);
  });
});
