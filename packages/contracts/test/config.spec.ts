import { describe, expect, it } from "vitest";

import { qaConfigSchema, qaConfigSnapshotSchema, retrievalConfigSchema } from "../src/index";

function validRetrieval() {
  return {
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
    rerankModelVersion: null,
    queryRewriteEnabled: false,
    embeddingModelVersion: "qwen3-embedding-8b@1.0",
    tokenizerVersion: "zh-tokenizer@1.0",
    embeddingTimeoutMs: 15000,
    rerankTimeoutMs: 30000,
    queryRewriteTimeoutMs: 15000,
  };
}

function validQa() {
  return {
    promptVersion: "qa/v1+regenerate/v1",
    generationModelVersion: "deepseek-v4.1-flash@v1",
    generationTimeoutMs: 60000,
    maxTransportRetries: 0,
    transportRetryBackoffMs: 500,
    queryRewriteModelVersion: null,
    queryRewritePromptVersion: null,
  };
}

function snapshot() {
  return {
    retrieval: validRetrieval(),
    qa: validQa(),
  };
}

describe("retrievalConfigSchema", () => {
  it("accepts the committed default snapshot", () => {
    expect(retrievalConfigSchema.parse(validRetrieval())).toEqual(validRetrieval());
  });

  it("accepts boundary values topK=5 and topK=8", () => {
    for (const topK of [5, 8]) {
      expect(
        retrievalConfigSchema.safeParse({
          ...validRetrieval(),
          topK,
          vectorCandidateLimit: topK,
          ftsCandidateLimit: topK,
          fusionTopN: topK,
          rerankTopN: topK,
        }).success,
      ).toBe(true);
    }
  });

  it("uses epsilon 1e-9 for alpha+beta=1", () => {
    expect(
      retrievalConfigSchema.safeParse({
        ...validRetrieval(),
        compositeAlpha: 0.1,
        compositeBeta: 0.9,
      }).success,
    ).toBe(true);
    expect(
      retrievalConfigSchema.safeParse({
        ...validRetrieval(),
        compositeAlpha: 0.333333333,
        compositeBeta: 0.666666667,
      }).success,
    ).toBe(true);
    expect(
      retrievalConfigSchema.safeParse({
        ...validRetrieval(),
        compositeAlpha: 0.7,
        compositeBeta: 0.300001,
      }).success,
    ).toBe(false);
  });

  it.each([
    ["topK=4", { topK: 4 }],
    ["topK=9", { topK: 9 }],
    ["rrfK=0", { rrfK: 0 }],
    ["alpha<0", { compositeAlpha: -0.1, compositeBeta: 1.1 }],
    ["beta>1", { compositeAlpha: -0.2, compositeBeta: 1.2 }],
    ["alpha>1", { compositeAlpha: 1.2, compositeBeta: -0.2 }],
    ["sum != 1", { compositeAlpha: 0.6, compositeBeta: 0.3 }],
    ["vectorCandidateLimit < topK", { vectorCandidateLimit: 7 }],
    ["ftsCandidateLimit < topK", { ftsCandidateLimit: 7 }],
    ["fusionTopN < topK", { fusionTopN: 7 }],
    ["rerankTopN < topK", { rerankTopN: 7 }],
    ["minVectorSimilarity<0", { minVectorSimilarity: -0.01 }],
    ["minVectorSimilarity>1", { minVectorSimilarity: 1.01 }],
    ["embeddingTimeoutMs=0", { embeddingTimeoutMs: 0 }],
    ["rerankTimeoutMs=0", { rerankTimeoutMs: 0 }],
    ["queryRewriteTimeoutMs=0", { queryRewriteTimeoutMs: 0 }],
    ["empty embeddingModelVersion", { embeddingModelVersion: "" }],
    ["empty tokenizerVersion", { tokenizerVersion: " " }],
    ["rerankEnabled without model version", { rerankEnabled: true }],
    ["unknown field", { extra: 1 }],
  ])("rejects %s", (_label, patch) => {
    expect(retrievalConfigSchema.safeParse({ ...validRetrieval(), ...patch }).success).toBe(false);
  });

  it("accepts rerankEnabled=true when rerankModelVersion is present", () => {
    expect(
      retrievalConfigSchema.safeParse({
        ...validRetrieval(),
        rerankEnabled: true,
        rerankModelVersion: "bge-reranker-v2-m3@1.0",
      }).success,
    ).toBe(true);
  });
});

describe("qaConfigSchema", () => {
  it("accepts a valid qa config", () => {
    expect(qaConfigSchema.parse(validQa())).toEqual(validQa());
  });

  it.each([
    ["empty promptVersion", { promptVersion: "" }],
    ["empty generationModelVersion", { generationModelVersion: " " }],
    ["generationTimeoutMs=0", { generationTimeoutMs: 0 }],
    ["maxTransportRetries=2", { maxTransportRetries: 2 }],
    ["maxTransportRetries=-1", { maxTransportRetries: -1 }],
    ["transportRetryBackoffMs<0", { transportRetryBackoffMs: -1 }],
    ["unknown field", { extra: 1 }],
  ])("rejects %s", (_label, patch) => {
    expect(qaConfigSchema.safeParse({ ...validQa(), ...patch }).success).toBe(false);
  });

  it("allows maxTransportRetries=1", () => {
    expect(qaConfigSchema.safeParse({ ...validQa(), maxTransportRetries: 1 }).success).toBe(true);
  });
});

describe("qaConfigSnapshotSchema", () => {
  it("accepts default snapshot and ignores unrelated groups of a full snapshot", () => {
    const parsed = qaConfigSnapshotSchema.parse({
      ...snapshot(),
      split: { budgetMin: 600, budgetMax: 800 },
      evaluation: { supportJudgeEnabled: true },
    });
    expect(parsed.retrieval.topK).toBe(8);
    expect(parsed.qa.maxTransportRetries).toBe(0);
  });

  it("requires query rewrite model and prompt versions when rewrite is enabled", () => {
    const enabled = {
      retrieval: { ...validRetrieval(), queryRewriteEnabled: true },
      qa: validQa(),
    };
    expect(qaConfigSnapshotSchema.safeParse(enabled).success).toBe(false);
    expect(
      qaConfigSnapshotSchema.safeParse({
        retrieval: { ...validRetrieval(), queryRewriteEnabled: true },
        qa: {
          ...validQa(),
          queryRewriteModelVersion: "deepseek-v4.1-flash@v1",
          queryRewritePromptVersion: "queryRewrite/v1",
        },
      }).success,
    ).toBe(true);
    expect(
      qaConfigSnapshotSchema.safeParse({
        retrieval: { ...validRetrieval(), queryRewriteEnabled: true },
        qa: { ...validQa(), queryRewriteModelVersion: "deepseek-v4.1-flash@v1" },
      }).success,
    ).toBe(false);
  });

  it("rejects out-of-range retrieval values through the snapshot", () => {
    expect(
      qaConfigSnapshotSchema.safeParse({
        retrieval: { ...validRetrieval(), topK: 4 },
        qa: validQa(),
      }).success,
    ).toBe(false);
  });
});
