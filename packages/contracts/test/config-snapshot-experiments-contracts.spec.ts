import { describe, expect, it } from "vitest";

import {
  CONFIG_SNAPSHOT_SOURCES,
  EXPERIMENT_TYPES,
  EXPERIMENT_VARIABLES,
  PROMPT_BINDING_KEYS,
  PROMPT_HASH_DRIFT,
  configSnapshotCopyAsBaselineRequestSchema,
  configSnapshotCopyRequestSchema,
  configSnapshotCreateRequestSchema,
  configSnapshotDiffEntrySchema,
  configSnapshotDiffRequestSchema,
  configSnapshotDiffResponseSchema,
  configSnapshotOverridesSchema,
  configSnapshotSummarySchema,
  effectiveConfigSnapshotSchema,
  experimentCreateRequestSchema,
  experimentDetailSchema,
  experimentListQuerySchema,
  experimentListResponseSchema,
  experimentSchema,
  experimentSummaryFields,
  experimentVariantSchema,
  promptBindingSchema,
  promptBindingsSchema,
  qaConfigOverrideSchema,
  retrievalConfigOverrideSchema,
  setEffectiveConfigSnapshotRequestSchema,
} from "../src/index";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);

describe("promptBindings (five bundles)", () => {
  const binding = { version: "qa/v1", contentHash: HASH_A };

  it("locks five bundle keys and rejects legacy qaBundle", () => {
    expect(PROMPT_BINDING_KEYS).toEqual([
      "qa",
      "regenerate",
      "queryRewrite",
      "supportJudge",
      "faithfulness",
    ]);
    expect(PROMPT_HASH_DRIFT).toBe("PROMPT_HASH_DRIFT");
    const bindings = {
      qa: binding,
      regenerate: { version: "regenerate/v1", contentHash: HASH_B },
      queryRewrite: null,
      supportJudge: { version: "supportJudge/v1", contentHash: HASH_A },
      faithfulness: { version: "faithfulness/v1", contentHash: HASH_B },
    };
    expect(promptBindingsSchema.parse(bindings)).toEqual(bindings);
    expect(promptBindingsSchema.safeParse({ ...bindings, queryRewrite: binding }).success).toBe(
      true,
    );
    expect(
      promptBindingsSchema.safeParse({
        qaBundle: binding,
        supportJudge: binding,
        faithfulness: binding,
      }).success,
    ).toBe(false);
    expect(promptBindingsSchema.safeParse({ ...bindings, extra: binding }).success).toBe(false);
    expect(promptBindingSchema.safeParse({ version: "qa/v1", contentHash: "xyz" }).success).toBe(
      false,
    );
  });
});

describe("config snapshot metadata / overrides / diff / effective", () => {
  it("validates snapshot summary metadata", () => {
    expect(CONFIG_SNAPSHOT_SOURCES).toEqual(["default", "created", "copied"]);
    const summary = {
      id: ID_A,
      configVersion: "cfg-v1",
      name: "结构感知默认基线",
      description: null,
      isBaseline: true,
      copiedFromSnapshotId: null,
      source: "created",
      createdBy: ID_B,
      createdAt: "2027-01-02T10:00:00.000Z",
      contentHash: HASH_A,
    };
    expect(configSnapshotSummarySchema.safeParse(summary).success).toBe(true);
    expect(
      configSnapshotSummarySchema.safeParse({ ...summary, contentHash: "short" }).success,
    ).toBe(false);
  });

  it("accepts only retrieval / qa overrides until M4 PR-A adds split / evaluation", () => {
    expect(
      configSnapshotOverridesSchema.safeParse({
        retrieval: { rerankEnabled: true, rerankModelVersion: "bge-reranker-v2-m3" },
        qa: { promptVersion: "qa/v2" },
      }).success,
    ).toBe(true);
    expect(retrievalConfigOverrideSchema.safeParse({ topK: 9 }).success).toBe(false);
    expect(qaConfigOverrideSchema.safeParse({ maxTransportRetries: 2 }).success).toBe(false);
    expect(configSnapshotOverridesSchema.safeParse({ unknownGroup: { mode: "x" } }).success).toBe(
      false,
    );
    expect(
      configSnapshotCreateRequestSchema.safeParse({
        name: "基线",
        overrides: { retrieval: { topK: 5 } },
      }).success,
    ).toBe(true);
    expect(configSnapshotCreateRequestSchema.safeParse({ name: "  ", overrides: {} }).success).toBe(
      false,
    );
    expect(configSnapshotCopyRequestSchema.safeParse({}).success).toBe(true);
    expect(
      configSnapshotCopyRequestSchema.safeParse({
        configVersion: "cfg-v2",
        name: "复制并调参",
        overrides: { retrieval: { topK: 5 } },
      }).success,
    ).toBe(true);
    expect(
      configSnapshotCopyRequestSchema.safeParse({ overrides: { unknownGroup: {} } }).success,
    ).toBe(false);
    expect(configSnapshotCopyAsBaselineRequestSchema.safeParse({}).success).toBe(true);
    expect(
      configSnapshotCopyAsBaselineRequestSchema.safeParse({
        configVersion: "cfg-baseline",
        name: "基线副本",
      }).success,
    ).toBe(true);
    expect(
      configSnapshotCopyAsBaselineRequestSchema.safeParse({
        overrides: { retrieval: { topK: 5 } },
      }).success,
    ).toBe(false);
  });

  it("validates diff entries by kind and sorted unique paths", () => {
    expect(
      configSnapshotDiffEntrySchema.safeParse({
        path: "retrieval.rerankEnabled",
        kind: "changed",
        before: false,
        after: true,
      }).success,
    ).toBe(true);
    expect(
      configSnapshotDiffEntrySchema.safeParse({
        path: "retrieval.rerankEnabled",
        kind: "changed",
        after: true,
      }).success,
    ).toBe(false);
    expect(
      configSnapshotDiffEntrySchema.safeParse({ path: "x", kind: "added", after: 1, before: 0 })
        .success,
    ).toBe(false);
    expect(
      configSnapshotDiffEntrySchema.safeParse({ path: "x", kind: "removed", before: 1 }).success,
    ).toBe(true);
    expect(
      configSnapshotDiffEntrySchema.safeParse({ path: "x", kind: "removed", before: 1, after: 2 })
        .success,
    ).toBe(false);
    expect(
      configSnapshotDiffRequestSchema.safeParse({ fromSnapshotId: ID_A, toSnapshotId: ID_B })
        .success,
    ).toBe(true);
    const result = {
      fromSnapshotId: ID_A,
      toSnapshotId: ID_B,
      fromContentHash: HASH_A,
      toContentHash: HASH_B,
      equal: false,
      entries: [
        { path: "qa.promptVersion", kind: "changed", before: "qa/v1", after: "qa/v2" },
        { path: "retrieval.rerankEnabled", kind: "changed", before: false, after: true },
      ],
    };
    expect(configSnapshotDiffResponseSchema.safeParse(result).success).toBe(true);
    expect(configSnapshotDiffResponseSchema.safeParse({ ...result, equal: true }).success).toBe(
      false,
    );
    expect(
      configSnapshotDiffResponseSchema.safeParse({
        ...result,
        entries: result.entries.toReversed(),
      }).success,
    ).toBe(false);
    expect(
      configSnapshotDiffResponseSchema.safeParse({
        ...result,
        equal: true,
        entries: [],
      }).success,
    ).toBe(true);
  });

  it("validates effective pointer request / response invariants", () => {
    expect(
      effectiveConfigSnapshotSchema.safeParse({
        configSnapshotId: ID_A,
        isDefault: true,
        updatedAt: null,
        updatedBy: null,
      }).success,
    ).toBe(true);
    expect(
      effectiveConfigSnapshotSchema.safeParse({
        configSnapshotId: ID_A,
        isDefault: true,
        updatedAt: "2027-01-02T10:00:00.000Z",
        updatedBy: ID_B,
      }).success,
    ).toBe(false);
    expect(
      effectiveConfigSnapshotSchema.safeParse({
        configSnapshotId: ID_A,
        isDefault: false,
        updatedAt: "2027-01-02T10:00:00.000Z",
        updatedBy: null,
      }).success,
    ).toBe(false);
    expect(
      effectiveConfigSnapshotSchema.safeParse({
        configSnapshotId: ID_A,
        isDefault: false,
        updatedAt: "2027-01-02T10:00:00.000Z",
        updatedBy: ID_B,
      }).success,
    ).toBe(true);
    expect(
      setEffectiveConfigSnapshotRequestSchema.safeParse({ configSnapshotId: ID_A }).success,
    ).toBe(true);
    expect(
      setEffectiveConfigSnapshotRequestSchema.safeParse({ configSnapshotId: "cfg-v1" }).success,
    ).toBe(false);
  });
});

describe("experiments API", () => {
  it("locks types and variables", () => {
    expect(EXPERIMENT_TYPES).toEqual(["comparative", "ablation"]);
    expect(EXPERIMENT_VARIABLES).toEqual(["split", "retrieval.rerankEnabled", "qa.promptVersion"]);
  });

  it("validates create request and rejects duplicate variant snapshotIds", () => {
    const request = {
      name: "固定长度 vs 结构感知",
      type: "comparative",
      datasetVersionId: ID_A,
      baselineSnapshotId: ID_B,
      variable: "split",
      variants: [{ snapshotId: ID_A, label: "fixed-500" }, { snapshotId: ID_B }],
    };
    expect(experimentCreateRequestSchema.safeParse(request).success).toBe(true);
    expect(
      experimentCreateRequestSchema.safeParse({
        ...request,
        variants: [{ snapshotId: ID_A }, { snapshotId: ID_A }],
      }).success,
    ).toBe(false);
    expect(experimentCreateRequestSchema.safeParse({ ...request, variants: [] }).success).toBe(
      false,
    );
    expect(
      experimentCreateRequestSchema.safeParse({ ...request, variable: "retrieval.topK" }).success,
    ).toBe(false);
    expect(experimentCreateRequestSchema.safeParse({ ...request, extra: true }).success).toBe(
      false,
    );
  });

  it("validates summary / variant / detail / list schemas", () => {
    const summary = {
      id: ID_A,
      name: "实验",
      description: null,
      type: "ablation",
      datasetVersionId: ID_A,
      baselineSnapshotId: ID_B,
      variable: "qa.promptVersion",
      createdBy: ID_B,
      createdAt: "2027-01-02T10:00:00.000Z",
    };
    expect(experimentSchema.safeParse(summary).success).toBe(true);
    expect(
      experimentVariantSchema.safeParse({
        id: ID_A,
        snapshotId: ID_B,
        label: null,
        ordinal: 1,
      }).success,
    ).toBe(true);
    expect(
      experimentDetailSchema.safeParse({
        ...summary,
        variants: [{ id: ID_A, snapshotId: ID_B, label: "qa-v2", ordinal: 1 }],
      }).success,
    ).toBe(true);
    expect(
      experimentDetailSchema.safeParse({
        ...summary,
        variants: [
          { id: ID_A, snapshotId: ID_A, label: null, ordinal: 1 },
          { id: ID_B, snapshotId: ID_B, label: null, ordinal: 1 },
        ],
      }).success,
    ).toBe(false);
    expect(experimentListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(experimentListQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);
    expect(
      experimentListResponseSchema.safeParse({
        items: [summary],
        page: 1,
        pageSize: 20,
        total: 1,
      }).success,
    ).toBe(true);
    expect(Object.keys(experimentSummaryFields)).not.toContain("workspaceId");
  });
});
