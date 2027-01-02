import { describe, expect, it } from "vitest";

import {
  EXPERIMENT_VARIABLES,
  EXPERIMENT_VARIABLE_ALLOWED_FIELD_PATHS,
  isAllowedExperimentVariablePath,
  validateExperimentVariants,
} from "../src/config/experiment";

const BASELINE_CONFIG = {
  split: { mode: "structure_aware", minChars: 600, maxChars: 800, overlapChars: 0 },
  retrieval: {
    topK: 8,
    rerankEnabled: false,
    rerankModelVersion: null,
    rerankTopN: 20,
    embeddingModelVersion: "qwen3-embedding-8b",
  },
  qa: { promptVersion: "qa/v1", generationModelVersion: "deepseek-v4.1-flash" },
  evaluation: { confidenceLevel: 0.95, bootstrapResamples: 1000 },
};

function snap(
  snapshotId: string,
  config: unknown,
  promptBindings: unknown = { qa: { version: "qa/v1" } },
) {
  return { snapshotId, content: { config, promptBindings } };
}

function withSplit(overrides: Record<string, unknown>) {
  return { ...BASELINE_CONFIG, split: { ...BASELINE_CONFIG.split, ...overrides } };
}

describe("validateExperimentVariants (AC-19 single-variable constraint)", () => {
  it("lists the variable allowed field table", () => {
    expect(EXPERIMENT_VARIABLES).toEqual(["split", "retrieval.rerankEnabled", "qa.promptVersion"]);
    expect(EXPERIMENT_VARIABLE_ALLOWED_FIELD_PATHS.split).toEqual(["split.*"]);
    expect(EXPERIMENT_VARIABLE_ALLOWED_FIELD_PATHS["retrieval.rerankEnabled"]).toEqual([
      "retrieval.rerankEnabled",
      "retrieval.rerankModelVersion",
      "retrieval.rerankTopN",
    ]);
    expect(EXPERIMENT_VARIABLE_ALLOWED_FIELD_PATHS["qa.promptVersion"]).toEqual([
      "qa.promptVersion",
    ]);
    expect(isAllowedExperimentVariablePath("split", "split.minChars")).toBe(true);
    expect(isAllowedExperimentVariablePath("split", "retrieval.topK")).toBe(false);
    expect(isAllowedExperimentVariablePath("retrieval.rerankEnabled", "retrieval.rerankTopN")).toBe(
      true,
    );
    expect(
      isAllowedExperimentVariablePath("retrieval.rerankEnabled", "retrieval.rerankModelVersion"),
    ).toBe(true);
    expect(isAllowedExperimentVariablePath("retrieval.rerankEnabled", "retrieval.topK")).toBe(
      false,
    );
    expect(isAllowedExperimentVariablePath("qa.promptVersion", "qa.promptVersion")).toBe(true);
    expect(isAllowedExperimentVariablePath("qa.promptVersion", "qa.generationModelVersion")).toBe(
      false,
    );
  });

  it("accepts variants that differ only in allowed fields of the declared variable", () => {
    const splitResult = validateExperimentVariants({
      variable: "split",
      baseline: snap("base", BASELINE_CONFIG),
      variants: [snap("v1", withSplit({ minChars: 400, maxChars: 600 }))],
    });
    expect(splitResult).toEqual({ ok: true, violations: [] });

    const rerankResult = validateExperimentVariants({
      variable: "retrieval.rerankEnabled",
      baseline: snap("base", BASELINE_CONFIG),
      variants: [
        snap("v1", {
          ...BASELINE_CONFIG,
          retrieval: {
            ...BASELINE_CONFIG.retrieval,
            rerankEnabled: true,
            rerankModelVersion: "bge-reranker-v2-m3",
            rerankTopN: 10,
          },
        }),
      ],
    });
    expect(rerankResult).toEqual({ ok: true, violations: [] });

    const promptResult = validateExperimentVariants({
      variable: "qa.promptVersion",
      baseline: snap("base", BASELINE_CONFIG),
      variants: [
        snap("v1", { ...BASELINE_CONFIG, qa: { ...BASELINE_CONFIG.qa, promptVersion: "qa/v2" } }),
      ],
    });
    expect(promptResult).toEqual({ ok: true, violations: [] });
  });

  it("rejects out-of-scope field changes and returns the field path list", () => {
    const result = validateExperimentVariants({
      variable: "retrieval.rerankEnabled",
      baseline: snap("base", BASELINE_CONFIG),
      variants: [
        snap("v1", {
          ...BASELINE_CONFIG,
          retrieval: {
            ...BASELINE_CONFIG.retrieval,
            rerankEnabled: true,
            rerankModelVersion: "bge-reranker-v2-m3",
            topK: 5,
          },
          qa: { ...BASELINE_CONFIG.qa, generationModelVersion: "other-model" },
        }),
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.violations).toEqual([
      {
        variantOrdinal: 1,
        snapshotId: "v1",
        reasonCode: "OUT_OF_SCOPE_FIELD",
        fieldPaths: ["qa.generationModelVersion", "retrieval.topK"],
      },
    ]);
  });

  it("rejects a variant identical to the baseline (no difference) and ignores promptBindings changes", () => {
    const result = validateExperimentVariants({
      variable: "qa.promptVersion",
      baseline: snap("base", BASELINE_CONFIG, { qa: { version: "qa/v1" } }),
      variants: [snap("v1", BASELINE_CONFIG, { qa: { version: "qa/v2" } })],
    });
    expect(result).toEqual({
      ok: false,
      violations: [
        { variantOrdinal: 1, snapshotId: "v1", reasonCode: "NO_DIFFERENCE", fieldPaths: [] },
      ],
    });
  });

  it("reports violations per variant ordinal and rejects empty variant lists", () => {
    const result = validateExperimentVariants({
      variable: "split",
      baseline: snap("base", BASELINE_CONFIG),
      variants: [
        snap("v1", BASELINE_CONFIG),
        snap("v2", {
          ...withSplit({ maxChars: 1000 }),
          retrieval: { ...BASELINE_CONFIG.retrieval, topK: 6 },
        }),
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.violations).toEqual([
      { variantOrdinal: 1, snapshotId: "v1", reasonCode: "NO_DIFFERENCE", fieldPaths: [] },
      {
        variantOrdinal: 2,
        snapshotId: "v2",
        reasonCode: "OUT_OF_SCOPE_FIELD",
        fieldPaths: ["retrieval.topK"],
      },
    ]);

    expect(
      validateExperimentVariants({
        variable: "split",
        baseline: snap("base", BASELINE_CONFIG),
        variants: [],
      }),
    ).toEqual({
      ok: false,
      violations: [
        { variantOrdinal: 0, snapshotId: "", reasonCode: "NO_VARIANTS", fieldPaths: [] },
      ],
    });
  });
});
