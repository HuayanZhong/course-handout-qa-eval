/// <reference types="node" />
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  CHUNK_RULE_VERSIONS,
  DEFAULT_CONFIG_SNAPSHOT_ID,
  DEFAULT_EMBEDDING_MODEL_VERSION,
  DEFAULT_FAITHFULNESS_PROMPT_VERSION,
  DEFAULT_GENERATION_MODEL_VERSION,
  DEFAULT_SUPPORT_JUDGE_PROMPT_VERSION,
  DEFAULT_TOKENIZER_VERSION,
  DEFAULT_SPLIT_CONFIG,
  EVALUATION_DEFAULTS,
  FIXED_LENGTH_CHUNK_SIZES,
  FIXED_LENGTH_OVERLAP_CHARS,
  FIXED_LENGTH_RULE_VERSIONS,
  FIXED_LENGTH_SPLIT_VERSION,
  buildDefaultConfigSnapshot,
  buildDefaultConfigSnapshotContent,
  buildDefaultEvaluationConfig,
  buildDefaultSplitConfig,
  buildFixedLengthSplitConfig,
  canonicalJson,
  computeConfigSnapshotContentHash,
  isFixedLengthChunkSize,
  mergeEvaluationConfigDefaults,
  mergeSplitConfigDefaults,
  validateHandoutBindings,
} from "../src/index.ts";

const promptBindings = {
  qa: { version: "qa/v1", contentHash: "a".repeat(64) },
  regenerate: { version: "regenerate/v1", contentHash: "b".repeat(64) },
  queryRewrite: null,
  supportJudge: { version: "supportJudge/v1", contentHash: "c".repeat(64) },
  faithfulness: { version: "faithfulness/v1", contentHash: "d".repeat(64) },
} as const;

describe("M4 配置默认值唯一来源（AC-26）", () => {
  it("EVALUATION_DEFAULTS 与 REQ §6.2 一致", () => {
    expect(EVALUATION_DEFAULTS).toEqual({
      ciMethod: "bootstrap",
      confidenceLevel: 0.95,
      bootstrapResamples: 1000,
      bootstrapSeed: 42,
      minSampleSizeForCi: 2,
      supportJudgeModelVersion: "deepseek-v4.1-flash",
      faithfulnessModelVersion: "deepseek-v4.1-flash",
      supportJudgePromptVersion: "supportJudge/v1",
      faithfulnessPromptVersion: "faithfulness/v1",
    });
    expect(DEFAULT_GENERATION_MODEL_VERSION).toBe("deepseek-v4.1-flash");
    expect(DEFAULT_SUPPORT_JUDGE_PROMPT_VERSION).toBe("supportJudge/v1");
    expect(DEFAULT_FAITHFULNESS_PROMPT_VERSION).toBe("faithfulness/v1");
  });

  it("split 默认常量与模块 2 同源", () => {
    expect(DEFAULT_SPLIT_CONFIG).toEqual({
      mode: "structure_aware",
      minChars: 600,
      maxChars: 800,
      overlapChars: 0,
      algorithmVersion: "split-v1",
      ruleVersions: CHUNK_RULE_VERSIONS,
    });
    expect(FIXED_LENGTH_CHUNK_SIZES).toEqual([500, 800, 1000]);
    expect(FIXED_LENGTH_OVERLAP_CHARS).toBe(100);
    expect(FIXED_LENGTH_SPLIT_VERSION).toBe("baseline-fixed-v1");
    expect(FIXED_LENGTH_RULE_VERSIONS).toEqual({
      visibleChar: "visible-v1",
      grapheme: "grapheme-v1",
    });
    expect(FIXED_LENGTH_CHUNK_SIZES.map(isFixedLengthChunkSize)).toEqual([true, true, true]);
    expect(isFixedLengthChunkSize(600)).toBe(false);
  });

  it("按 mode 合并默认值：structure_aware 与 fixed_length 隔离（不继承 overlapChars=0）", () => {
    expect(buildDefaultSplitConfig()).toEqual(DEFAULT_SPLIT_CONFIG);
    expect(mergeSplitConfigDefaults(null)).toEqual(DEFAULT_SPLIT_CONFIG);
    expect(
      mergeSplitConfigDefaults({ mode: "structure_aware", minChars: 400, maxChars: 600 }),
    ).toEqual({
      mode: "structure_aware",
      minChars: 400,
      maxChars: 600,
      overlapChars: 0,
      algorithmVersion: "split-v1",
      ruleVersions: CHUNK_RULE_VERSIONS,
    });

    const fixed = mergeSplitConfigDefaults({ mode: "fixed_length", chunkSize: 500 });
    expect(fixed).toEqual({
      mode: "fixed_length",
      chunkSize: 500,
      overlapChars: 100,
      algorithmVersion: "baseline-fixed-v1",
      ruleVersions: { visibleChar: "visible-v1", grapheme: "grapheme-v1" },
    });
    expect(fixed).not.toHaveProperty("minChars");
    expect(fixed).not.toHaveProperty("maxChars");

    // chunkSize 无默认值：缺失保持缺失（由契约 schema 拒绝），不得回退到 structure_aware 预算。
    const missingSize = mergeSplitConfigDefaults({ mode: "fixed_length" });
    expect(missingSize).not.toHaveProperty("chunkSize");
    expect(missingSize.overlapChars).toBe(100);

    // 显式非法 overlapChars 原样保留（交给 contracts 拒绝，不静默改写）。
    expect(buildFixedLengthSplitConfig({ chunkSize: 800, overlapChars: 50 }).overlapChars).toBe(50);
    expect(mergeSplitConfigDefaults({ mode: "other" })).toEqual({ mode: "other" });
  });

  it("评测配置默认值合并支持覆盖并忽略 undefined", () => {
    const merged = mergeEvaluationConfigDefaults({
      confidenceLevel: 0.9,
      bootstrapResamples: 200,
      bootstrapSeed: 0,
      supportJudgeModelVersion: undefined,
    });
    expect(merged).toEqual({
      ...EVALUATION_DEFAULTS,
      confidenceLevel: 0.9,
      bootstrapResamples: 200,
      bootstrapSeed: 0,
    });
    expect(buildDefaultEvaluationConfig(null)).toEqual(EVALUATION_DEFAULTS);
  });

  it("默认快照含四组配置（split / retrieval / qa / evaluation），保留 M3 兼容字段", () => {
    const snapshot = buildDefaultConfigSnapshot();
    expect(snapshot.id).toBe(DEFAULT_CONFIG_SNAPSHOT_ID);
    expect(snapshot.split).toEqual(DEFAULT_SPLIT_CONFIG);
    expect(snapshot.evaluation).toEqual(EVALUATION_DEFAULTS);
    expect(snapshot.retrieval.embeddingModelVersion).toBe(DEFAULT_EMBEDDING_MODEL_VERSION);
    expect(snapshot.retrieval.tokenizerVersion).toBe(DEFAULT_TOKENIZER_VERSION);
    expect(snapshot.qa.promptVersion).toBe("qa/v1");

    const overridden = buildDefaultConfigSnapshot({
      split: { mode: "fixed_length", chunkSize: 1000 },
      evaluation: { ciMethod: "bootstrap", bootstrapSeed: 7 },
    });
    expect(overridden.split).toEqual({
      mode: "fixed_length",
      chunkSize: 1000,
      overlapChars: 100,
      algorithmVersion: "baseline-fixed-v1",
      ruleVersions: { visibleChar: "visible-v1", grapheme: "grapheme-v1" },
    });
    expect(overridden.evaluation.bootstrapSeed).toBe(7);
  });

  it("快照内容哈希覆盖 config + promptBindings，与独立 SHA-256 实现一致且与键顺序无关", () => {
    const content = buildDefaultConfigSnapshotContent({ promptBindings });
    expect(Object.keys(content.config)).toEqual(["split", "retrieval", "qa", "evaluation"]);
    expect(Object.keys(content.promptBindings)).toEqual([
      "qa",
      "regenerate",
      "queryRewrite",
      "supportJudge",
      "faithfulness",
    ]);

    const hash = computeConfigSnapshotContentHash(content);
    const oracle = createHash("sha256").update(canonicalJson(content), "utf8").digest("hex");
    expect(hash).toBe(oracle);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);

    // 键插入顺序不同不影响内容哈希
    const reordered = {
      promptBindings: {
        faithfulness: promptBindings.faithfulness,
        supportJudge: promptBindings.supportJudge,
        queryRewrite: promptBindings.queryRewrite,
        regenerate: promptBindings.regenerate,
        qa: promptBindings.qa,
      },
      config: {
        evaluation: content.config.evaluation,
        qa: content.config.qa,
        retrieval: content.config.retrieval,
        split: content.config.split,
      },
    };
    expect(computeConfigSnapshotContentHash(reordered)).toBe(hash);

    // 任一分组 / 提示词哈希变化 → contentHash 变化
    const changedBinding = {
      ...content,
      promptBindings: {
        ...promptBindings,
        supportJudge: { version: "supportJudge/v1", contentHash: "e".repeat(64) },
      },
    };
    expect(computeConfigSnapshotContentHash(changedBinding)).not.toBe(hash);
    const changedEval = buildDefaultConfigSnapshotContent({
      promptBindings,
      overrides: { evaluation: { bootstrapSeed: 43 } },
    });
    expect(computeConfigSnapshotContentHash(changedEval)).not.toBe(hash);
  });

  it("validateHandoutBindings 校验 strict handout_bindings（uuid 键 + 摘要 + 结构版本）", () => {
    const handoutVersionId = "11111111-1111-4111-8111-111111111111";
    const valid = {
      [handoutVersionId]: {
        normalizedBodyDigest: "a".repeat(64),
        structureVersion: 2,
      },
    };
    expect(validateHandoutBindings(valid)).toEqual(valid);
    expect(() => validateHandoutBindings({})).toThrow(/./);
    expect(() =>
      validateHandoutBindings({
        [handoutVersionId]: { normalizedBodyDigest: "not-hex", structureVersion: 2 },
      }),
    ).toThrow(/./);
    expect(() =>
      validateHandoutBindings({
        [handoutVersionId]: {
          normalizedBodyDigest: "a".repeat(64),
          structureVersion: 0,
        },
      }),
    ).toThrow(/./);
    expect(() =>
      validateHandoutBindings({
        [handoutVersionId]: {
          normalizedBodyDigest: "a".repeat(64),
          structureVersion: 1,
          extra: true,
        },
      }),
    ).toThrow(/./);
  });

  it("contentHash 黄金向量（canonicalJson + SHA-256）", () => {
    expect(computeConfigSnapshotContentHash({ b: "x", a: 1 })).toBe(
      "ecf9e98ec0641e23113ff3ce8bdc78d0ddd249886517fd4a7f68cc83d4e65667",
    );
  });
});
