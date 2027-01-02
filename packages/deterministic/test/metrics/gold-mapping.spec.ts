import { evaluationGoldMappingSchema } from "@handout/contracts";
import { describe, expect, it } from "vitest";

import {
  mapGoldAnchorsToChunks,
  resolveCitationGoldCoverage,
  toEvaluationGoldMapping,
  type GoldEvidenceAnchor,
  type MappableChunk,
} from "../../src/index.ts";

function chunk(overrides: Partial<MappableChunk> & Pick<MappableChunk, "chunkId">): MappableChunk {
  return {
    handoutVersionId: "hv-1",
    orderIndex: 1,
    charStart: 0,
    charEnd: 10,
    text: "0123456789",
    ...overrides,
  };
}

function anchor(
  overrides: Partial<GoldEvidenceAnchor> & Pick<GoldEvidenceAnchor, "charStart" | "charEnd">,
): GoldEvidenceAnchor {
  return {
    handoutVersionId: "hv-1",
    page: 1,
    quote: "",
    ...overrides,
  };
}

describe("mapGoldAnchorsToChunks（AC-09）", () => {
  const chunks: MappableChunk[] = [
    chunk({
      chunkId: "chk_0000000000000001",
      orderIndex: 1,
      charStart: 0,
      charEnd: 10,
      text: "0123456789",
    }),
    chunk({
      chunkId: "chk_0000000000000002",
      orderIndex: 2,
      charStart: 5,
      charEnd: 15,
      text: "56789abcde",
    }),
    chunk({
      chunkId: "chk_0000000000000003",
      orderIndex: 1,
      charStart: 0,
      charEnd: 10,
      text: "0123456789",
      handoutVersionId: "hv-2",
    }),
  ];

  it("按讲义版本与码点区间求交，多重叠片段按阅读顺序去重，并给出片段内区间", () => {
    const result = mapGoldAnchorsToChunks({
      anchors: [
        anchor({ charStart: 7, charEnd: 12, page: 2, quote: "789ab" }),
        anchor({ charStart: 20, charEnd: 25, quote: "unmapped" }),
        anchor({ charStart: 8, charEnd: 9, handoutVersionId: "hv-2" }),
        anchor({ charStart: 10, charEnd: 10 }), // 空区间不与任何片段相交
      ],
      chunks: [chunks[2] as MappableChunk, chunks[1] as MappableChunk, chunks[0] as MappableChunk],
    });

    expect(result.anchorCount).toBe(4);
    expect(result.unmappedAnchorIndices).toEqual([1, 3]);
    expect(result.anchors[0]).toEqual({
      anchorIndex: 0,
      chunkIds: ["chk_0000000000000001", "chk_0000000000000002"],
      chunkCharRanges: [
        { chunkId: "chk_0000000000000001", charStart: 7, charEnd: 10 },
        { chunkId: "chk_0000000000000002", charStart: 2, charEnd: 7 },
      ],
    });
    expect(result.anchors[1]).toEqual({ anchorIndex: 1, chunkIds: [], chunkCharRanges: [] });
    expect(result.anchors[2]?.chunkIds).toEqual(["chk_0000000000000003"]);
    expect(result.anchors[2]?.chunkCharRanges).toEqual([
      { chunkId: "chk_0000000000000003", charStart: 8, charEnd: 9 },
    ]);
    expect(result.anchors[3]).toEqual({ anchorIndex: 3, chunkIds: [], chunkCharRanges: [] });
    // 存在未映射锚点 → 不可转契约 goldMapping（创建批次应拒绝 GOLD_EVIDENCE_UNMAPPED）
    expect(() => toEvaluationGoldMapping(result)).toThrow(RangeError);

    // 全部可映射时与契约 `evaluationGoldMappingSchema` 严格一致
    const mapped = mapGoldAnchorsToChunks({
      anchors: [anchor({ charStart: 7, charEnd: 12, page: 2, quote: "789ab" })],
      chunks,
    });
    expect(mapped.unmappedAnchorIndices).toEqual([]);
    const goldMapping = toEvaluationGoldMapping(mapped);
    expect(goldMapping).toEqual({
      anchors: [
        {
          anchorIndex: 0,
          chunkIds: ["chk_0000000000000001", "chk_0000000000000002"],
          chunkCharRanges: [
            { chunkId: "chk_0000000000000001", charStart: 7, charEnd: 10 },
            { chunkId: "chk_0000000000000002", charStart: 2, charEnd: 7 },
          ],
        },
      ],
      anchorCount: 1,
    });
    expect(evaluationGoldMappingSchema.parse(goldMapping)).toEqual(goldMapping);
  });

  it("跨切分策略只改变片段集合：非重叠 vs 重叠 100 基线", () => {
    const structureAware: MappableChunk[] = [
      chunk({ chunkId: "a1", orderIndex: 1, charStart: 0, charEnd: 10, text: "0123456789" }),
      chunk({ chunkId: "a2", orderIndex: 2, charStart: 10, charEnd: 20, text: "abcdefghij" }),
    ];
    const fixedLength: MappableChunk[] = [
      chunk({ chunkId: "f1", orderIndex: 1, charStart: 0, charEnd: 10, text: "0123456789" }),
      chunk({ chunkId: "f2", orderIndex: 2, charStart: 5, charEnd: 15, text: "56789abcde" }),
      chunk({ chunkId: "f3", orderIndex: 3, charStart: 10, charEnd: 20, text: "abcdefghij" }),
    ];
    const target = anchor({ charStart: 8, charEnd: 9, quote: "8" });

    const mappedA = mapGoldAnchorsToChunks({ anchors: [target], chunks: structureAware });
    const mappedF = mapGoldAnchorsToChunks({ anchors: [target], chunks: fixedLength });
    expect(mappedA.anchors[0]?.chunkIds).toEqual(["a1"]);
    expect(mappedF.anchors[0]?.chunkIds).toEqual(["f1", "f2"]);
    // 锚点本身（码点区间）不随切分策略变化
    expect(mappedA.anchors[0]?.chunkCharRanges).toHaveLength(1);
    expect(mappedF.anchors[0]?.chunkCharRanges).toHaveLength(2);
  });
});

describe("resolveCitationGoldCoverage（AC-09）", () => {
  const chunksById = new Map<string, MappableChunk>([
    [
      "chk_0000000000000001",
      chunk({ chunkId: "chk_0000000000000001", charStart: 0, charEnd: 10, text: "0123456789" }),
    ],
    [
      "chk_0000000000000002",
      chunk({
        chunkId: "chk_0000000000000002",
        orderIndex: 2,
        charStart: 5,
        charEnd: 15,
        text: "56789abcde",
      }),
    ],
    [
      "chk_0000000000000004",
      chunk({
        chunkId: "chk_0000000000000004",
        orderIndex: 3,
        charStart: 100,
        charEnd: 105,
        text: "😀x😀ab",
      }),
    ],
    [
      "chk_0000000000000005",
      chunk({
        chunkId: "chk_0000000000000005",
        handoutVersionId: "hv-2",
        charStart: 0,
        charEnd: 10,
      }),
    ],
  ]);
  const anchors: GoldEvidenceAnchor[] = [
    anchor({ charStart: 7, charEnd: 12, page: 2 }),
    anchor({ charStart: 20, charEnd: 25 }),
    anchor({ handoutVersionId: "hv-2", charStart: 8, charEnd: 9 }),
  ];

  it("在片段的 citationId 内定位引文并换算全文码点区间；与锚点相交即 gold-hit", () => {
    const result = resolveCitationGoldCoverage({
      citations: [
        { citationId: "chk_0000000000000002", quotedText: "89ab" },
        { citationId: "chk_0000000000000001", quotedText: "not-present" },
        { citationId: "chk_0000000000000001", quotedText: "567" },
        { citationId: "missing", quotedText: "7" },
        { citationId: "chk_0000000000000005", quotedText: "89" },
      ],
      chunksById,
      anchors,
    });

    expect(result.pairResults).toEqual([
      {
        citationPairIndex: 0,
        citationId: "chk_0000000000000002",
        located: true,
        quotedRange: { charStart: 8, charEnd: 12 },
        goldHit: true,
        coveredAnchorIndices: [0],
      },
      {
        citationPairIndex: 1,
        citationId: "chk_0000000000000001",
        located: false,
        quotedRange: null,
        goldHit: false,
        coveredAnchorIndices: [],
      },
      {
        citationPairIndex: 2,
        citationId: "chk_0000000000000001",
        located: true,
        quotedRange: { charStart: 5, charEnd: 8 },
        goldHit: true,
        coveredAnchorIndices: [0],
      },
      {
        citationPairIndex: 3,
        citationId: "missing",
        located: false,
        quotedRange: null,
        goldHit: false,
        coveredAnchorIndices: [],
      },
      {
        // hv-2 片段上的引文只覆盖 hv-2 锚点（index 2）
        citationPairIndex: 4,
        citationId: "chk_0000000000000005",
        located: true,
        quotedRange: { charStart: 8, charEnd: 10 },
        goldHit: true,
        coveredAnchorIndices: [2],
      },
    ]);
  });

  it("UTF-16 偏移换算为码点偏移（代理对在前不漂移）", () => {
    const result = resolveCitationGoldCoverage({
      citations: [{ citationId: "chk_0000000000000004", quotedText: "ab" }],
      chunksById,
      anchors: [
        // 全文 [103, 105) 对应片段内码点 [3, 5)（"😀x😀" 占 3 个码点、5 个 UTF-16 code unit）
        anchor({ charStart: 103, charEnd: 105 }),
        // 若误用 UTF-16 偏移会落到 [105, 107)，不应命中该锚点
        anchor({ charStart: 105, charEnd: 107 }),
      ],
    });
    expect(result.pairResults[0]).toMatchObject({
      located: true,
      quotedRange: { charStart: 103, charEnd: 105 },
      goldHit: true,
      coveredAnchorIndices: [0],
    });
  });

  it("同一引文多处出现时按 locateQuotedText 确定性取首处；不跨片段拼接", () => {
    const repeated = new Map<string, MappableChunk>([
      [
        "chk_0000000000000006",
        chunk({ chunkId: "chk_0000000000000006", charStart: 50, charEnd: 59, text: "abxxabxxa" }),
      ],
      [
        "chk_0000000000000007",
        chunk({ chunkId: "chk_0000000000000007", charStart: 60, charEnd: 65, text: "xxxxx" }),
      ],
    ]);
    const result = resolveCitationGoldCoverage({
      citations: [
        { citationId: "chk_0000000000000006", quotedText: "ab" },
        // 跨片段拼接（c-rep 后缀 + c-tail 前缀）不应命中
        { citationId: "chk_0000000000000006", quotedText: "aab" },
      ],
      chunksById: repeated,
      anchors: [anchor({ charStart: 50, charEnd: 52 }), anchor({ charStart: 58, charEnd: 60 })],
    });
    expect(result.pairResults[0]?.quotedRange).toEqual({ charStart: 50, charEnd: 52 });
    expect(result.pairResults[0]?.coveredAnchorIndices).toEqual([0]);
    expect(result.pairResults[1]).toMatchObject({ located: false, goldHit: false });
  });
});
