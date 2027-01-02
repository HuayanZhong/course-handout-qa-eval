import { describe, expect, it } from "vitest";

import { DATASET_SCHEMA_VERSION, QUESTION_TYPES, datasetManifestSchema } from "@handout/contracts";

import { buildDatasetManifest } from "../../src/dataset/manifest";

const CONTENT_HASH = "a".repeat(64);

describe("buildDatasetManifest (AC-10 manifest / counts)", () => {
  const items = [
    {
      itemId: "q1",
      questionType: "factual_query",
      courseId: "data-structures",
      courseName: "数据结构",
    },
    {
      itemId: "q2",
      questionType: "concept_definition",
      courseId: "computer-networks",
      courseName: "计算机网络",
    },
    {
      itemId: "q3",
      questionType: "factual_query",
      courseId: "data-structures",
      courseName: "数据结构",
    },
    {
      itemId: "q4",
      questionType: "not_covered_by_handout",
      courseId: "database-systems",
      courseName: "数据库原理",
    },
  ];

  it("counts items by six question types (zero-filled) and by course sorted by courseId", () => {
    const manifest = buildDatasetManifest({
      datasetVersion: "ds-v1",
      schemaVersion: DATASET_SCHEMA_VERSION,
      items,
      contentHash: CONTENT_HASH,
      publishedAt: "2027-01-02T00:00:00Z",
    });
    expect(QUESTION_TYPES).toEqual([
      "factual_query",
      "concept_definition",
      "process_explanation",
      "comparative_analysis",
      "cross_chapter_synthesis",
      "not_covered_by_handout",
    ]);
    expect(manifest).toEqual({
      datasetVersion: "ds-v1",
      schemaVersion: "dataset-schema/v1",
      itemCount: 4,
      courseCounts: [
        {
          courseId: "computer-networks",
          courseName: "计算机网络",
          itemCount: 1,
          questionTypeCounts: {
            factual_query: 0,
            concept_definition: 1,
            process_explanation: 0,
            comparative_analysis: 0,
            cross_chapter_synthesis: 0,
            not_covered_by_handout: 0,
          },
        },
        {
          courseId: "data-structures",
          courseName: "数据结构",
          itemCount: 2,
          questionTypeCounts: {
            factual_query: 2,
            concept_definition: 0,
            process_explanation: 0,
            comparative_analysis: 0,
            cross_chapter_synthesis: 0,
            not_covered_by_handout: 0,
          },
        },
        {
          courseId: "database-systems",
          courseName: "数据库原理",
          itemCount: 1,
          questionTypeCounts: {
            factual_query: 0,
            concept_definition: 0,
            process_explanation: 0,
            comparative_analysis: 0,
            cross_chapter_synthesis: 0,
            not_covered_by_handout: 1,
          },
        },
      ],
      questionTypeCounts: {
        factual_query: 2,
        concept_definition: 1,
        process_explanation: 0,
        comparative_analysis: 0,
        cross_chapter_synthesis: 0,
        not_covered_by_handout: 1,
      },
      contentHash: CONTENT_HASH,
      sourceFileSha256: null,
      publishedAt: "2027-01-02T00:00:00Z",
    });
    // 输出满足契约 `datasetManifestSchema`。
    expect(() => datasetManifestSchema.parse(manifest)).not.toThrow();
  });

  it("carries sourceFileSha256 when provided and is repeatable", () => {
    const input = {
      datasetVersion: "ds-v1",
      schemaVersion: DATASET_SCHEMA_VERSION,
      items,
      contentHash: "b".repeat(64),
      sourceFileSha256: "c".repeat(64),
      publishedAt: "2027-01-02T00:00:00Z",
    };
    const first = buildDatasetManifest(input);
    expect(first.sourceFileSha256).toBe("c".repeat(64));
    for (let run = 0; run < 100; run += 1) {
      expect(buildDatasetManifest(input)).toEqual(first);
    }
  });

  it("throws on unknown question types or inconsistent course names", () => {
    expect(() =>
      buildDatasetManifest({
        datasetVersion: "ds-v1",
        schemaVersion: DATASET_SCHEMA_VERSION,
        items: [{ itemId: "q1", questionType: "unknown_type", courseId: "c", courseName: "课程" }],
        contentHash: CONTENT_HASH,
        publishedAt: "2027-01-02T00:00:00Z",
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildDatasetManifest({
        datasetVersion: "ds-v1",
        schemaVersion: DATASET_SCHEMA_VERSION,
        items: [
          { itemId: "q1", questionType: "factual_query", courseId: "c", courseName: "课程甲" },
          { itemId: "q2", questionType: "factual_query", courseId: "c", courseName: "课程乙" },
        ],
        contentHash: CONTENT_HASH,
        publishedAt: "2027-01-02T00:00:00Z",
      }),
    ).toThrow(RangeError);
  });
});
