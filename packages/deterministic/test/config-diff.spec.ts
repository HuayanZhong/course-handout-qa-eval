import { describe, expect, it } from "vitest";

import { diffConfigSnapshots, type ConfigDiffEntry } from "../src/config/diff";

function snapshot(config: unknown, promptBindings: unknown = { qa: { version: "qa/v1" } }) {
  return { config, promptBindings, configVersion: "v1", id: "s1" };
}

const CONFIG_A = {
  split: { mode: "structure_aware", minChars: 600, maxChars: 800, overlapChars: 0 },
  retrieval: {
    topK: 8,
    rerankEnabled: false,
    rerankModelVersion: null,
    rerankTopN: 20,
    embeddingModelVersion: "qwen3-embedding-8b",
  },
  qa: { promptVersion: "qa/v1", generationModelVersion: "deepseek-v4.1-flash" },
  evaluation: {
    ciMethod: "bootstrap",
    confidenceLevel: 0.95,
    bootstrapResamples: 1000,
    bootstrapSeed: 42,
    minSampleSizeForCi: 2,
  },
};

const CONFIG_B = {
  ...CONFIG_A,
  split: { ...CONFIG_A.split, maxChars: 1000 },
  retrieval: {
    ...CONFIG_A.retrieval,
    rerankEnabled: true,
    rerankModelVersion: "bge-reranker-v2-m3",
  },
  qa: { ...CONFIG_A.qa, promptVersion: "qa/v2" },
  evaluation: { ...CONFIG_A.evaluation, confidenceLevel: 0.9 },
};

describe("diffConfigSnapshots (AC-15 deterministic config diff)", () => {
  it("returns an empty diff for identical config, regardless of key insertion order and promptBindings", () => {
    const reordered = {
      evaluation: {
        minSampleSizeForCi: 2,
        bootstrapSeed: 42,
        bootstrapResamples: 1000,
        confidenceLevel: 0.95,
        ciMethod: "bootstrap",
      },
      qa: { generationModelVersion: "deepseek-v4.1-flash", promptVersion: "qa/v1" },
      retrieval: {
        embeddingModelVersion: "qwen3-embedding-8b",
        rerankTopN: 20,
        rerankModelVersion: null,
        rerankEnabled: false,
        topK: 8,
      },
      split: { overlapChars: 0, maxChars: 800, minChars: 600, mode: "structure_aware" },
    };
    const a = snapshot(CONFIG_A, { qa: { version: "qa/v1", contentHash: "x" } });
    const b = snapshot(reordered, { qa: { version: "qa/v9", contentHash: "y" } });
    expect(diffConfigSnapshots(a, b)).toEqual([]);
  });

  it("reports nested changed paths sorted by code point and ignores promptBindings differences", () => {
    const diff = diffConfigSnapshots(snapshot(CONFIG_A), snapshot(CONFIG_B));
    expect(diff).toEqual([
      {
        path: "evaluation.confidenceLevel",
        kind: "changed",
        before: 0.95,
        after: 0.9,
      },
      { path: "qa.promptVersion", kind: "changed", before: "qa/v1", after: "qa/v2" },
      { path: "retrieval.rerankEnabled", kind: "changed", before: false, after: true },
      {
        path: "retrieval.rerankModelVersion",
        kind: "changed",
        before: null,
        after: "bge-reranker-v2-m3",
      },
      { path: "split.maxChars", kind: "changed", before: 800, after: 1000 },
    ]);
    expect(diff.every((entry) => !entry.path.startsWith("promptBindings"))).toBe(true);
  });

  it("reports added and removed keys when groups or fields appear/disappear", () => {
    const before = {
      split: { mode: "fixed_length", chunkSize: 500, overlapChars: 100 },
      retrieval: CONFIG_A.retrieval,
      qa: CONFIG_A.qa,
      evaluation: CONFIG_A.evaluation,
    };
    const after = {
      split: { mode: "structure_aware", minChars: 600, maxChars: 800, overlapChars: 0 },
      retrieval: CONFIG_A.retrieval,
      qa: CONFIG_A.qa,
      evaluation: CONFIG_A.evaluation,
    };
    const diff = diffConfigSnapshots(snapshot(before), snapshot(after));
    expect(diff).toEqual([
      { path: "split.chunkSize", kind: "removed", before: 500 },
      { path: "split.maxChars", kind: "added", after: 800 },
      { path: "split.minChars", kind: "added", after: 600 },
      { path: "split.mode", kind: "changed", before: "fixed_length", after: "structure_aware" },
      { path: "split.overlapChars", kind: "changed", before: 100, after: 0 },
    ]);
  });

  it("is byte-for-byte repeatable across 100 runs and independent of input key order", () => {
    const first = diffConfigSnapshots(snapshot(CONFIG_A), snapshot(CONFIG_B));
    for (let run = 0; run < 100; run += 1) {
      expect(diffConfigSnapshots(snapshot(CONFIG_A), snapshot(CONFIG_B))).toEqual(first);
    }
    const reversedConfig = Object.fromEntries(Object.entries(CONFIG_B).toReversed());
    expect(diffConfigSnapshots(snapshot(CONFIG_A), snapshot(reversedConfig))).toEqual(first);
    expect(first).toEqual(
      [...first].toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
    );
  });

  it("treats explicit undefined keys as absent (no invalid before/after entries)", () => {
    const diff = diffConfigSnapshots(
      snapshot({ ...CONFIG_A, extra: { present: 1, absent: undefined } }),
      snapshot({ ...CONFIG_A, extra: { present: 1 } }),
    );
    expect(diff).toEqual([]);
    const change = diffConfigSnapshots(
      snapshot({ ...CONFIG_A, extra: { value: undefined } }),
      snapshot({ ...CONFIG_A, extra: { value: 2 } }),
    );
    expect(change).toEqual([{ path: "extra.value", kind: "added", after: 2 }]);
  });

  it("treats array / primitive changes as changed leaves", () => {
    const a = snapshot({ ...CONFIG_A, extra: { list: [1, 2] } as Record<string, unknown> });
    const b = snapshot({ ...CONFIG_A, extra: { list: [1, 3] } as Record<string, unknown> });
    const diff: ConfigDiffEntry[] = diffConfigSnapshots(a, b);
    expect(diff).toEqual([{ path: "extra.list", kind: "changed", before: [1, 2], after: [1, 3] }]);
  });
});
