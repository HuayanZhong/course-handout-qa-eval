import { describe, expect, it } from "vitest";

import {
  CI_METHOD_UNSUPPORTED_REASON,
  EVALUATION_CI_METHOD_FIELD,
  configSnapshotContentSchema,
  evaluationConfigSchema,
  fixedLengthSplitConfigSchema,
  PROMPT_BINDING_KEYS,
  promptBindingsSchema,
  splitConfigSchema,
  structureAwareSplitConfigSchema,
  validateEvaluationCiMethodForP0,
} from "../../src/index";
import {
  HASH_A,
  validEvaluationConfig,
  validPromptBindings,
  validSnapshotContent,
  validSplitFixedLength,
  validSplitStructureAware,
} from "./fixtures";

describe("splitConfigSchema（判别联合；chunkingParamsSchema 不动）", () => {
  it("accepts structure_aware and fixed_length branches", () => {
    expect(splitConfigSchema.parse(validSplitStructureAware()).mode).toBe("structure_aware");
    expect(splitConfigSchema.parse(validSplitFixedLength()).mode).toBe("fixed_length");
  });

  it("accepts all three fixed-length chunk sizes with overlap 100 and baseline-fixed-v1", () => {
    for (const chunkSize of [500, 800, 1000]) {
      const parsed = fixedLengthSplitConfigSchema.parse(validSplitFixedLength({ chunkSize }));
      expect(parsed.chunkSize).toBe(chunkSize);
      expect(parsed.overlapChars).toBe(100);
      expect(parsed.algorithmVersion).toBe("baseline-fixed-v1");
    }
  });

  it("rejects invalid fixed_length chunkSize / overlapChars / unknown fields", () => {
    for (const chunkSize of [499, 600, 1200, undefined]) {
      expect(
        fixedLengthSplitConfigSchema.safeParse(validSplitFixedLength({ chunkSize })).success,
      ).toBe(false);
    }
    expect(
      fixedLengthSplitConfigSchema.safeParse(validSplitFixedLength({ overlapChars: 0 })).success,
    ).toBe(false);
    expect(
      fixedLengthSplitConfigSchema.safeParse(
        validSplitFixedLength({ ruleVersions: { visibleChar: "visible-v1" } }),
      ).success,
    ).toBe(false);
    expect(
      fixedLengthSplitConfigSchema.safeParse({ ...validSplitFixedLength(), extra: true }).success,
    ).toBe(false);
  });

  it("rejects structure_aware overlapChars != 0 / minChars > maxChars / unknown fields", () => {
    expect(
      structureAwareSplitConfigSchema.safeParse(validSplitStructureAware({ overlapChars: 100 }))
        .success,
    ).toBe(false);
    expect(
      structureAwareSplitConfigSchema.safeParse(
        validSplitStructureAware({ minChars: 900, maxChars: 800 }),
      ).success,
    ).toBe(false);
    expect(
      structureAwareSplitConfigSchema.safeParse({
        ...validSplitStructureAware(),
        extra: true,
      }).success,
    ).toBe(false);
  });

  it("requires chunkSize on fixed_length (no inheritance of structure_aware defaults)", () => {
    const { chunkSize: _chunkSize, ...withoutChunkSize } = validSplitFixedLength();
    expect(splitConfigSchema.safeParse(withoutChunkSize).success).toBe(false);
  });
});

describe("evaluationConfigSchema（9 字段，无默认值字面量）", () => {
  it("accepts the full 9-field config", () => {
    expect(evaluationConfigSchema.parse(validEvaluationConfig())).toEqual(validEvaluationConfig());
  });

  it("rejects missing fields, out-of-range values and unknown fields", () => {
    const { bootstrapSeed: _seed, ...missingSeed } = validEvaluationConfig();
    expect(evaluationConfigSchema.safeParse(missingSeed).success).toBe(false);
    const invalidCases: Record<string, unknown>[] = [
      { confidenceLevel: 0 },
      { confidenceLevel: 1 },
      { bootstrapResamples: 0 },
      { bootstrapResamples: 1.5 },
      { bootstrapSeed: -1 },
      { minSampleSizeForCi: 1 },
      { supportJudgeModelVersion: "  " },
      { faithfulnessPromptVersion: "" },
      { ciMethod: "z" },
      { unknownField: true },
    ];
    for (const patch of invalidCases) {
      expect(evaluationConfigSchema.safeParse(validEvaluationConfig(patch)).success).toBe(false);
    }
  });

  it("accepts ciMethod=t at schema level for P1 forward compatibility", () => {
    expect(evaluationConfigSchema.parse(validEvaluationConfig({ ciMethod: "t" })).ciMethod).toBe(
      "t",
    );
  });
});

describe("validateEvaluationCiMethodForP0（ciMethod=t 拒绝双字段）", () => {
  it("accepts bootstrap", () => {
    expect(validateEvaluationCiMethodForP0("bootstrap")).toEqual({
      ok: true,
      ciMethod: "bootstrap",
    });
  });

  it("rejects t with BOTH reasonCode and field in detail", () => {
    const result = validateEvaluationCiMethodForP0("t");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reasonCode).toBe("CI_METHOD_UNSUPPORTED");
    expect(result.field).toBe("evaluation.ciMethod");
    expect(result.detail).toEqual({
      reasonCode: CI_METHOD_UNSUPPORTED_REASON,
      field: EVALUATION_CI_METHOD_FIELD,
    });
  });
});

describe("configSnapshotContentSchema（五键 promptBindings 与一致性断言）", () => {
  it("pins the five prompt binding keys including nullable queryRewrite", () => {
    expect(PROMPT_BINDING_KEYS).toEqual([
      "qa",
      "regenerate",
      "queryRewrite",
      "supportJudge",
      "faithfulness",
    ]);
    expect(promptBindingsSchema.parse(validPromptBindings()).queryRewrite).toBeNull();
    expect(promptBindingsSchema.safeParse({ ...validPromptBindings(), extra: {} }).success).toBe(
      false,
    );
  });

  it("accepts a consistent snapshot and qa/v2 bundle pair", () => {
    expect(configSnapshotContentSchema.parse(validSnapshotContent())).toBeTruthy();
    expect(
      configSnapshotContentSchema.parse(
        validSnapshotContent({
          config: {
            split: validSplitStructureAware(),
            retrieval: (validSnapshotContent().config as { retrieval: Record<string, unknown> })
              .retrieval,
            qa: {
              promptVersion: "qa/v2",
              generationModelVersion: "deepseek-v4.1-flash",
              generationTimeoutMs: 60000,
              maxTransportRetries: 0,
              transportRetryBackoffMs: 500,
              queryRewriteModelVersion: null,
              queryRewritePromptVersion: null,
            },
            evaluation: validEvaluationConfig(),
          },
          promptBindings: validPromptBindings({
            qa: { version: "qa/v2", contentHash: HASH_A },
            regenerate: { version: "regenerate/v2", contentHash: HASH_A },
          }),
        }),
      ),
    ).toBeTruthy();
  });

  it("rejects qa / regenerate pair mismatches and unknown qa bundle", () => {
    const base = validSnapshotContent();
    const withBindings = (
      bindings: Record<string, unknown>,
      configPatch: Record<string, unknown> = {},
    ) =>
      validSnapshotContent({
        config: { ...(base.config as Record<string, unknown>), ...configPatch },
        promptBindings: validPromptBindings(bindings),
      });

    expect(
      configSnapshotContentSchema.safeParse(
        withBindings({ qa: { version: "qa/v2", contentHash: HASH_A } }),
      ).success,
    ).toBe(false);
    expect(
      configSnapshotContentSchema.safeParse(
        withBindings({ regenerate: { version: "regenerate/v2", contentHash: HASH_A } }),
      ).success,
    ).toBe(false);
    expect(
      configSnapshotContentSchema.safeParse(
        withBindings({
          qa: { version: "qa/v9", contentHash: HASH_A },
          regenerate: { version: "regenerate/v9", contentHash: HASH_A },
        }),
      ).success,
    ).toBe(false);
  });

  it("enforces queryRewrite non-null iff queryRewriteEnabled and version equality", () => {
    const base = validSnapshotContent();
    const baseConfig = base.config as {
      split: unknown;
      retrieval: Record<string, unknown>;
      qa: Record<string, unknown>;
      evaluation: unknown;
    };
    const enabledConfig = {
      ...baseConfig,
      retrieval: {
        ...baseConfig.retrieval,
        queryRewriteEnabled: true,
      },
      qa: {
        ...baseConfig.qa,
        queryRewriteModelVersion: "deepseek-v4.1-flash",
        queryRewritePromptVersion: "queryRewrite/v1",
      },
    };
    const binding = { version: "queryRewrite/v1", contentHash: HASH_A };

    expect(
      configSnapshotContentSchema.safeParse(
        validSnapshotContent({
          config: enabledConfig,
          promptBindings: validPromptBindings({ queryRewrite: binding }),
        }),
      ).success,
    ).toBe(true);
    expect(
      configSnapshotContentSchema.safeParse(
        validSnapshotContent({
          config: enabledConfig,
          promptBindings: validPromptBindings({ queryRewrite: null }),
        }),
      ).success,
    ).toBe(false);
    expect(
      configSnapshotContentSchema.safeParse(
        validSnapshotContent({
          config: enabledConfig,
          promptBindings: validPromptBindings({
            queryRewrite: { version: "queryRewrite/v2", contentHash: HASH_A },
          }),
        }),
      ).success,
    ).toBe(false);
    expect(
      configSnapshotContentSchema.safeParse(
        validSnapshotContent({
          promptBindings: validPromptBindings({ queryRewrite: binding }),
        }),
      ).success,
    ).toBe(false);
  });

  it("enforces supportJudge / faithfulness version equality with evaluation config", () => {
    const base = validSnapshotContent();
    const patchedConfig = {
      ...(base.config as Record<string, unknown>),
      evaluation: validEvaluationConfig({ supportJudgePromptVersion: "supportJudge/v2" }),
    };
    expect(
      configSnapshotContentSchema.safeParse(validSnapshotContent({ config: patchedConfig }))
        .success,
    ).toBe(false);
    expect(
      configSnapshotContentSchema.safeParse(
        validSnapshotContent({
          promptBindings: validPromptBindings({
            faithfulness: { version: "faithfulness/v2", contentHash: HASH_A },
          }),
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects unknown top-level config group (no model / prompt / tokenizer group)", () => {
    const base = validSnapshotContent();
    expect(
      configSnapshotContentSchema.safeParse({
        ...base,
        config: { ...(base.config as Record<string, unknown>), model: {} },
      }).success,
    ).toBe(false);
  });
});
