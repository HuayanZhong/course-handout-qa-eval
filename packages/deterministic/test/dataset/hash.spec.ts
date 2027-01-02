import { describe, expect, it } from "vitest";

import {
  DATASET_SCHEMA_VERSION,
  datasetHashAdjudicationGroupSchema,
  datasetHashAnnotationGroupSchema,
  datasetHashItemSchema,
  type AdjudicationRecord,
  type AnnotationLabels,
  type AnnotationRecord,
  type DatasetHashAdjudicationGroup,
  type EvalItemInput,
  type GoldEvidence,
} from "@handout/contracts";

import {
  computeAdjudicationDigest,
  computeAnnotationDigest,
  computeDatasetContentHash,
  normalizeAdjudicationGroupsForDigest,
  normalizeAnnotationGroupsForDigest,
  normalizeGoldEvidenceForHash,
  normalizeItemForHash,
  orderItemsForHash,
  type DatasetHashAnnotationGroupInput,
} from "../../src/dataset/hash";

const HV = "11111111-1111-4111-8111-111111111111";
const HASH_A = "a".repeat(64);

function goldEvidence(overrides: Partial<GoldEvidence> & { ordinal?: number } = {}): GoldEvidence {
  return {
    handoutVersionId: HV,
    contentHash: HASH_A,
    page: 1,
    charStart: 0,
    charEnd: 6,
    quote: "进程是资源",
    ...overrides,
  } as GoldEvidence;
}

function item(overrides: Partial<EvalItemInput> = {}): EvalItemInput {
  return {
    itemId: "q1",
    itemOrder: 1,
    handoutVersionId: HV,
    question: "进程是什么？",
    questionType: "concept_definition",
    referenceAnswer: "资源分配基本单位",
    goldEvidence: [goldEvidence()],
    ...overrides,
  };
}

function labels(overrides: Partial<AnnotationLabels> = {}): AnnotationLabels {
  return {
    referenceAnswer: "资源分配基本单位",
    goldEvidence: [goldEvidence()],
    questionType: "concept_definition",
    ...overrides,
  };
}

describe("normalizeItemForHash (optional fields explicit null, no itemOrder)", () => {
  it("normalizes omitted optional fields to explicit null and drops ordinal/itemOrder", () => {
    const normalized = normalizeItemForHash(
      item({
        itemOrder: 7,
        goldEvidence: [goldEvidence({ ordinal: 1, keyPoint: undefined })],
      }),
    );
    expect(normalized).toEqual({
      itemId: "q1",
      handoutVersionId: HV,
      question: "进程是什么？",
      questionType: "concept_definition",
      referenceAnswer: "资源分配基本单位",
      goldEvidence: [
        {
          handoutVersionId: HV,
          contentHash: HASH_A,
          page: 1,
          pageUnavailableReason: null,
          charStart: 0,
          charEnd: 6,
          quote: "进程是资源",
          headingPath: null,
          keyPoint: null,
        },
      ],
    });
    expect(Object.hasOwn(normalized, "itemOrder")).toBe(false);
    // 规范化结果满足契约 `datasetHashItemSchema`。
    expect(() => datasetHashItemSchema.parse(normalized)).not.toThrow();
  });

  it("treats omitted optional fields the same as explicit null", () => {
    const omitted = normalizeGoldEvidenceForHash(goldEvidence());
    const explicitNull = normalizeGoldEvidenceForHash(
      goldEvidence({ pageUnavailableReason: null, headingPath: null, keyPoint: null }),
    );
    expect(omitted).toEqual(explicitNull);
    expect(omitted.pageUnavailableReason).toBeNull();
    expect(omitted.headingPath).toBeNull();
    expect(omitted.keyPoint).toBeNull();
  });

  it("sorts gold evidence by ordinal when present and keeps headingPath arrays", () => {
    const normalized = normalizeItemForHash(
      item({
        goldEvidence: [
          goldEvidence({ ordinal: 2, quote: "第二条", headingPath: ["第一章", "1.1"] }),
          goldEvidence({ ordinal: 1, quote: "第一条" }),
        ],
      }),
    );
    expect(normalized.goldEvidence.map((evidence) => evidence.quote)).toEqual(["第一条", "第二条"]);
    expect(normalized.goldEvidence[1]?.headingPath).toEqual(["第一章", "1.1"]);
  });
});

describe("items ordering by itemOrder", () => {
  it("orders by itemOrder asc and falls back to array position when absent", () => {
    const ordered = orderItemsForHash([
      { itemId: "b", itemOrder: 2 },
      { itemId: "a", itemOrder: 1 },
      { itemId: "c" },
    ]);
    expect(ordered.map((entry) => entry.itemId)).toEqual(["a", "b", "c"]);
  });

  it("keeps input array order when no itemOrder is provided (CSV / JSON file order)", () => {
    const items = [
      item({ itemId: "q2", itemOrder: undefined }),
      item({ itemId: "q1", itemOrder: undefined }),
    ];
    expect(orderItemsForHash(items).map((entry) => entry.itemId)).toEqual(["q2", "q1"]);
  });
});

const ITEMS: EvalItemInput[] = [
  item({ itemId: "q1", itemOrder: 2 }),
  item({
    itemId: "q2",
    itemOrder: 1,
    question: "未覆盖的问题",
    questionType: "not_covered_by_handout",
    referenceAnswer: "讲义未覆盖",
    goldEvidence: [],
  }),
];

const ANNOTATION_GROUPS: DatasetHashAnnotationGroupInput[] = [
  {
    itemId: "q1",
    annotations: [
      { annotatorId: "u1", labels: labels(), note: "无异议" },
      { annotatorId: "u2", labels: labels({ goldEvidence: [goldEvidence({ keyPoint: null })] }) },
    ],
  },
  {
    itemId: "q2",
    annotations: [
      {
        annotatorId: "u1",
        labels: {
          referenceAnswer: "讲义未覆盖",
          goldEvidence: [],
          questionType: "not_covered_by_handout",
        },
        note: null,
      },
    ],
  },
];

const ADJUDICATION_GROUPS: DatasetHashAdjudicationGroup[] = [
  {
    itemId: "q1",
    adjudication: {
      adjudicatorId: "u3",
      finalLabels: labels(),
      disputedFields: [],
      disputeNote: "一致",
    },
  },
  { itemId: "q2", adjudication: null },
];

describe("annotation / adjudication digests and dataset contentHash golden vectors", () => {
  it("pins fixed golden hex values", () => {
    expect(computeAnnotationDigest(ANNOTATION_GROUPS)).toBe(
      "e8e20d8211014c37c66f8c026b9d8a0d21233e1ebd058fb86a6d6fd6b578eb6c",
    );
    expect(computeAdjudicationDigest(ADJUDICATION_GROUPS)).toBe(
      "1c0c18f2945cfcbd77729f3a7232de673aae11fc0c153969c1600a17d6f61430",
    );
    expect(
      computeDatasetContentHash({
        schemaVersion: DATASET_SCHEMA_VERSION,
        items: ITEMS,
        annotationGroups: ANNOTATION_GROUPS,
        adjudicationGroups: ADJUDICATION_GROUPS,
      }),
    ).toBe("5ef460dfba18210f301e6fb632bde3fd100738b46347f4b8cda3144ab84a133c");
  });

  it("normalized digests satisfy contract hash group schemas", () => {
    const normalizedGroups = normalizeAnnotationGroupsForDigest([
      {
        itemId: "q1",
        annotations: [
          {
            annotatorId: "22222222-2222-4222-8222-222222222222",
            labels: labels(),
            note: null,
          },
          {
            annotatorId: "11111111-1111-4111-8111-111111111111",
            labels: labels(),
            note: "无异议",
          },
        ],
      },
    ]);
    for (const group of normalizedGroups) {
      expect(() => datasetHashAnnotationGroupSchema.parse(group)).not.toThrow();
    }
    const normalizedAdjudications = normalizeAdjudicationGroupsForDigest([
      {
        itemId: "q1",
        adjudication: {
          adjudicatorId: "33333333-3333-4333-8333-333333333333",
          finalLabels: labels(),
          disputedFields: [],
          disputeNote: "一致",
        },
      },
      { itemId: "q2", adjudication: null },
    ]);
    for (const group of normalizedAdjudications) {
      expect(() => datasetHashAdjudicationGroupSchema.parse(group)).not.toThrow();
    }
  });

  it("is independent of input order (itemOrder / annotatorId / group order) and key order", () => {
    const expected = "5ef460dfba18210f301e6fb632bde3fd100738b46347f4b8cda3144ab84a133c";
    const reordered = computeDatasetContentHash({
      schemaVersion: DATASET_SCHEMA_VERSION,
      items: [...ITEMS].toReversed(),
      annotationGroups: [...ANNOTATION_GROUPS].toReversed().map((group) => ({
        itemId: group.itemId,
        annotations: [...group.annotations].toReversed().map((annotation) => ({
          note: annotation.note,
          labels: {
            questionType: annotation.labels.questionType,
            goldEvidence: annotation.labels.goldEvidence,
            referenceAnswer: annotation.labels.referenceAnswer,
          },
          annotatorId: annotation.annotatorId,
        })),
      })),
      adjudicationGroups: [...ADJUDICATION_GROUPS].toReversed(),
    });
    expect(reordered).toBe(expected);
    // `note` 省略与显式 null 等价。
    const normalizedNote = computeAnnotationDigest(
      ANNOTATION_GROUPS.map((group) => ({
        itemId: group.itemId,
        annotations: group.annotations.map((annotation) => ({
          ...annotation,
          note: annotation.note ?? null,
        })),
      })),
    );
    expect(normalizedNote).toBe(computeAnnotationDigest(ANNOTATION_GROUPS));
  });

  it("covers CSV / JSON / manual / copied-version paths with the same hash when content & order match", () => {
    const q2 = ITEMS[1] as EvalItemInput;
    const q1 = ITEMS[0] as EvalItemInput;
    const orderedPair = [q2, q1];
    const manual = orderedPair.map((entry) => ({ ...entry }));
    const csv = orderedPair.map((entry) => ({ ...entry, itemOrder: undefined }));
    const json = orderedPair.map((entry) => ({ ...entry, itemOrder: undefined }));
    const copied = orderedPair.map((entry, index) => ({ ...entry, itemOrder: index + 1 }));

    const hashes = [manual, csv, json, copied].map((items) =>
      computeDatasetContentHash({
        schemaVersion: DATASET_SCHEMA_VERSION,
        items,
        annotationGroups: ANNOTATION_GROUPS,
        adjudicationGroups: ADJUDICATION_GROUPS,
      }),
    );
    expect(new Set(hashes).size).toBe(1);
    expect(hashes[0]).toBe("5ef460dfba18210f301e6fb632bde3fd100738b46347f4b8cda3144ab84a133c");
  });

  it("changes hash when itemOrder is swapped, gold evidence / labels change, or optional fields gain values", () => {
    const base = {
      schemaVersion: DATASET_SCHEMA_VERSION,
      items: ITEMS,
      annotationGroups: ANNOTATION_GROUPS,
      adjudicationGroups: ADJUDICATION_GROUPS,
    };
    const expected = computeDatasetContentHash(base);
    const swappedOrder = computeDatasetContentHash({
      ...base,
      items: [
        item({ itemId: "q1", itemOrder: 1 }),
        item({
          itemId: "q2",
          itemOrder: 2,
          question: "未覆盖的问题",
          questionType: "not_covered_by_handout",
          referenceAnswer: "讲义未覆盖",
          goldEvidence: [],
        }),
      ],
    });
    expect(swappedOrder).not.toBe(expected);

    const changedGold = computeDatasetContentHash({
      ...base,
      items: [
        item({ itemId: "q1", itemOrder: 2, goldEvidence: [goldEvidence({ quote: "改过的引文" })] }),
        ITEMS[1] as EvalItemInput,
      ],
    });
    expect(changedGold).not.toBe(expected);

    const changedLabel = computeDatasetContentHash({
      ...base,
      annotationGroups: ANNOTATION_GROUPS.map((group, index) =>
        index === 0
          ? {
              ...group,
              annotations: group.annotations.map((annotation, annotationIndex) =>
                annotationIndex === 0
                  ? { ...annotation, labels: labels({ referenceAnswer: "改过的标签" }) }
                  : annotation,
              ),
            }
          : group,
      ),
    });
    expect(changedLabel).not.toBe(expected);

    const changedOptional = computeDatasetContentHash({
      ...base,
      items: ITEMS.map((entry, index) =>
        index === 0 ? { ...entry, goldEvidence: [goldEvidence({ keyPoint: "要点" })] } : entry,
      ),
    });
    expect(changedOptional).not.toBe(expected);
  });

  it("contract annotation / adjudication record types are accepted as digest group inputs", () => {
    const annotation: AnnotationRecord = {
      recordId: "22222222-2222-4222-8222-222222222222",
      recordType: "annotation",
      itemId: "q1",
      annotatorId: "u1",
      labels: labels(),
      note: null,
      submittedAt: "2027-01-02T00:00:00Z",
    };
    const adjudication: AdjudicationRecord = {
      recordId: "33333333-3333-4333-8333-333333333333",
      recordType: "adjudication",
      itemId: "q1",
      adjudicatorId: "u3",
      finalLabels: labels(),
      disputedFields: [],
      disputeNote: "一致",
      adjudicatedAt: "2027-01-02T00:00:00Z",
    };
    expect(
      computeAnnotationDigest([{ itemId: annotation.itemId, annotations: [annotation] }]),
    ).toHaveLength(64);
    expect(
      computeAdjudicationDigest([
        {
          itemId: adjudication.itemId,
          adjudication: {
            adjudicatorId: adjudication.adjudicatorId,
            finalLabels: adjudication.finalLabels,
            disputedFields: adjudication.disputedFields,
            disputeNote: adjudication.disputeNote,
          },
        },
      ]),
    ).toHaveLength(64);
  });
});
