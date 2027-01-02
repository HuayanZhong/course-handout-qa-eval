import { describe, expect, it } from "vitest";

import {
  DEFAULT_EMBEDDING_MODEL_VERSION,
  DEFAULT_GENERATION_MODEL_VERSION,
  DEFAULT_PROMPT_VERSION,
  DEFAULT_TOKENIZER_VERSION,
  QA_DEFAULTS,
  RETRIEVAL_DEFAULTS,
  TOKENIZER_VERSION,
  buildDefaultQaConfig,
  buildDefaultRetrievalConfig,
  compareIndexVersions,
  mergeQaConfigDefaults,
  mergeRetrievalConfigDefaults,
} from "../src/index";

describe("default config constants (AC-33 single source)", () => {
  it("matches REQ §6.2 defaults", () => {
    expect(RETRIEVAL_DEFAULTS).toEqual({
      topK: 8,
      vectorCandidateLimit: 30,
      ftsCandidateLimit: 30,
      fusionTopN: 20,
      rrfK: 60,
      compositeAlpha: 0.7,
      compositeBeta: 0.3,
      minVectorSimilarity: 0.35,
      rerankEnabled: false,
      rerankTopN: 20,
      queryRewriteEnabled: false,
      embeddingTimeoutMs: 15000,
      rerankTimeoutMs: 30000,
      queryRewriteTimeoutMs: 15000,
    });
    expect(QA_DEFAULTS).toEqual({
      generationTimeoutMs: 60000,
      maxTransportRetries: 0,
      transportRetryBackoffMs: 500,
    });
    expect(DEFAULT_TOKENIZER_VERSION).toBe(TOKENIZER_VERSION);
  });

  it("builds a full default retrieval config with version fields and nullable rerank version", () => {
    const config = buildDefaultRetrievalConfig();
    expect(config.topK).toBe(8);
    expect(config.embeddingModelVersion).toBe(DEFAULT_EMBEDDING_MODEL_VERSION);
    expect(config.tokenizerVersion).toBe(TOKENIZER_VERSION);
    expect(config.rerankModelVersion).toBeNull();
  });

  it("merges overrides and ignores undefined values", () => {
    const merged = mergeRetrievalConfigDefaults({ topK: 5, rrfK: 10, rerankEnabled: true });
    expect(merged.topK).toBe(5);
    expect(merged.rrfK).toBe(10);
    expect(merged.rerankEnabled).toBe(true);
    expect(merged.fusionTopN).toBe(20);

    expect(mergeRetrievalConfigDefaults({ topK: undefined }).topK).toBe(8);

    const qa = buildDefaultQaConfig({ generationTimeoutMs: 100 });
    expect(qa.generationTimeoutMs).toBe(100);
    expect(qa.promptVersion).toBe(DEFAULT_PROMPT_VERSION);
    expect(qa.generationModelVersion).toBe(DEFAULT_GENERATION_MODEL_VERSION);
    expect(qa.queryRewriteModelVersion).toBeNull();
    expect(qa.queryRewritePromptVersion).toBeNull();

    expect(mergeQaConfigDefaults({ maxTransportRetries: 1 }).maxTransportRetries).toBe(1);
    expect(mergeQaConfigDefaults(null).maxTransportRetries).toBe(0);
  });
});

describe("compareIndexVersions", () => {
  const snapshot = {
    embeddingModelVersion: "qwen3-embedding-8b",
    tokenizerVersion: TOKENIZER_VERSION,
  };

  it("passes when index versions match the snapshot", () => {
    expect(compareIndexVersions(snapshot, snapshot)).toEqual({ ok: true, mismatches: [] });
  });

  it("reports mismatches on embedding or tokenizer version drift", () => {
    expect(
      compareIndexVersions(snapshot, {
        embeddingModelVersion: "qwen3-embedding-8b-v2",
        tokenizerVersion: TOKENIZER_VERSION,
      }),
    ).toEqual({ ok: false, mismatches: ["embeddingModelVersion"] });
    expect(
      compareIndexVersions(snapshot, {
        embeddingModelVersion: "qwen3-embedding-8b",
        tokenizerVersion: "old-v0",
      }),
    ).toEqual({ ok: false, mismatches: ["tokenizerVersion"] });
    expect(
      compareIndexVersions(snapshot, { embeddingModelVersion: null, tokenizerVersion: null }),
    ).toEqual({
      ok: false,
      mismatches: ["embeddingModelVersion", "tokenizerVersion"],
    });
  });
});
