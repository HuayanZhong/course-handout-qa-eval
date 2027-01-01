import { describe, expect, it } from "vitest";

import { validateModelOutput, type ValidationChunk } from "../src/index";

const chunkA: ValidationChunk = {
  chunkId: "chunk-a",
  text: "进程调度采用时间片轮转算法。",
  pageSpans: [{ page: 12, charStart: 0, charEnd: 14 }],
};

const chunkB: ValidationChunk = {
  chunkId: "chunk-b",
  text: "内存管理采用分页机制。",
  pageSpans: [
    { page: 20, charStart: 0, charEnd: 6 },
    { page: 21, charStart: 6, charEnd: 11 },
  ],
};

const chunkC: ValidationChunk = {
  chunkId: "chunk-c",
  text: "没有页码范围假设的片段。",
  pageSpans: [],
};

const chunks = [chunkA, chunkB, chunkC];
const allowed = ["chunk-a", "chunk-b", "chunk-c"];

function outputWithCitation(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    answer: "进程调度采用时间片轮转算法。",
    notCovered: false,
    citations: [
      {
        claimText: "进程调度采用时间片轮转算法",
        citationId: "chunk-a",
        quotedText: "时间片轮转算法",
        citedPage: 12,
        rationale: "片段明确说明调度算法",
      },
    ],
    ...overrides,
  };
}

describe("validateModelOutput", () => {
  it("passes schema and all three localization checks for a verbatim quote with correct page", () => {
    const result = validateModelOutput({
      rawOutput: outputWithCitation(),
      allowedChunkIds: allowed,
      chunks,
    });
    expect(result.schemaOk).toBe(true);
    expect(result.notCovered).toBe(false);
    expect(result.passed).toBe(true);
    expect(result.failureReasonCodes).toEqual([]);
    expect(result.items).toHaveLength(1);
    const item = result.items[0];
    expect(item?.passed).toBe(true);
    expect(item?.checks).toEqual({
      citationIdInRetrieval: true,
      quotedTextLocated: true,
      pageMatches: true,
    });
    expect(item?.expectedPage).toBe(12);
    expect(item?.charStart).toBe(6);
    expect(item?.charEnd).toBe(13);
  });

  it("treats a valid notCovered=true output as passed with no citation items", () => {
    const result = validateModelOutput({
      rawOutput: { answer: "", notCovered: true, citations: [] },
      allowedChunkIds: allowed,
      chunks,
    });
    expect(result.schemaOk).toBe(true);
    expect(result.notCovered).toBe(true);
    expect(result.passed).toBe(true);
    expect(result.items).toEqual([]);
    expect(result.failureReasonCodes).toEqual([]);
  });

  it.each([
    ["missing required field", { answer: "答案", notCovered: false }],
    [
      "unknown top-level field",
      outputWithCitation({ extraField: "not allowed" }),
    ],
    [
      "unknown citation field",
      outputWithCitation({
        citations: [{ ...outputWithCitation().citations[0], chunkId: "chunk-a" }],
      }),
    ],
    ["notCovered=false with empty citations", { answer: "答案", notCovered: false, citations: [] }],
    [
      "notCovered=true with non-empty citations",
      { answer: "", notCovered: true, citations: outputWithCitation().citations },
    ],
    [
      "empty claimText",
      outputWithCitation({
        citations: [{ ...outputWithCitation().citations[0], claimText: "   " }],
      }),
    ],
    [
      "empty rationale",
      outputWithCitation({
        citations: [{ ...outputWithCitation().citations[0], rationale: "" }],
      }),
    ],
    [
      "wrong type for citedPage",
      outputWithCitation({
        citations: [{ ...outputWithCitation().citations[0], citedPage: "12" }],
      }),
    ],
    ["empty answer when notCovered=false", outputWithCitation({ answer: "   " })],
  ])("rejects schema violation: %s", (_name, rawOutput) => {
    const result = validateModelOutput({ rawOutput, allowedChunkIds: allowed, chunks });
    expect(result.schemaOk).toBe(false);
    expect(result.passed).toBe(false);
    expect(result.items).toEqual([]);
    expect(result.failureReasonCodes).toEqual(["schema_invalid"]);
    expect(result.schemaIssues.length).toBeGreaterThan(0);
  });

  it("fails with citation_id_not_in_retrieval when citationId is not in the top-K candidate set", () => {
    const result = validateModelOutput({
      rawOutput: outputWithCitation({
        citations: [
          { ...outputWithCitation().citations[0], citationId: "chunk-fabricated" },
        ],
      }),
      allowedChunkIds: allowed,
      chunks,
    });
    expect(result.passed).toBe(false);
    expect(result.items[0]?.checks).toEqual({
      citationIdInRetrieval: false,
      quotedTextLocated: false,
      pageMatches: false,
    });
    expect(result.items[0]?.failureReasonCodes).toEqual(["citation_id_not_in_retrieval"]);
    expect(result.failureReasonCodes).toEqual(["citation_id_not_in_retrieval"]);
  });

  it("fails with quoted_text_not_found when the quote is rewritten, absent, or from another chunk", () => {
    for (const quotedText of ["时间轮转调度算法", "内存管理采用分页机制", "时间片 轮转算法"]) {
      const result = validateModelOutput({
        rawOutput: outputWithCitation({
          citations: [{ ...outputWithCitation().citations[0], quotedText }],
        }),
        allowedChunkIds: allowed,
        chunks,
      });
      expect(result.passed).toBe(false);
      expect(result.items[0]?.checks.quotedTextLocated).toBe(false);
      expect(result.items[0]?.failureReasonCodes).toEqual(["quoted_text_not_found"]);
    }
  });

  it("fails with cited_page_mismatch when citedPage differs from the quote start page", () => {
    const result = validateModelOutput({
      rawOutput: outputWithCitation({
        citations: [{ ...outputWithCitation().citations[0], citedPage: 13 }],
      }),
      allowedChunkIds: allowed,
      chunks,
    });
    expect(result.passed).toBe(false);
    expect(result.items[0]?.checks.pageMatches).toBe(false);
    expect(result.items[0]?.failureReasonCodes).toEqual(["cited_page_mismatch"]);
    expect(result.items[0]?.expectedPage).toBe(12);
  });

  it("uses the start page for quotes spanning pages", () => {
    // “分页机制”起始偏移 6 位于第 20 页（区间 [0,6)）？第 20 页区间为 [0,6)，偏移 6 属第 21 页。
    const page21Quote = validateModelOutput({
      rawOutput: {
        answer: "内存管理采用分页机制。",
        notCovered: false,
        citations: [
          {
            claimText: "内存管理采用分页机制",
            citationId: "chunk-b",
            quotedText: "分页机制",
            citedPage: 21,
            rationale: "片段说明分页机制",
          },
        ],
      },
      allowedChunkIds: allowed,
      chunks,
    });
    expect(page21Quote.passed).toBe(true);
    expect(page21Quote.items[0]?.expectedPage).toBe(21);

    // “管理和采用分页”跨 20→21 页，起始偏移在 20 页 → 只认起始页 20。
    const crossPage = validateModelOutput({
      rawOutput: {
        answer: "内存管理采用分页机制。",
        notCovered: false,
        citations: [
          {
            claimText: "内存管理采用分页机制",
            citationId: "chunk-b",
            quotedText: "理采用分页",
            citedPage: 20,
            rationale: "片段说明分页机制",
          },
        ],
      },
      allowedChunkIds: allowed,
      chunks,
    });
    expect(crossPage.passed).toBe(true);
    expect(crossPage.items[0]?.expectedPage).toBe(20);
    expect(crossPage.items[0]?.charStart).toBe(3);
    expect(crossPage.items[0]?.charEnd).toBe(8);
  });

  it("fails page check when page_spans is missing", () => {
    const result = validateModelOutput({
      rawOutput: {
        answer: "没有页码范围假设的片段。",
        notCovered: false,
        citations: [
          {
            claimText: "存在一个片段",
            citationId: "chunk-c",
            quotedText: "没有页码范围假设的片段",
            citedPage: 1,
            rationale: "依据说明",
          },
        ],
      },
      allowedChunkIds: allowed,
      chunks,
    });
    expect(result.passed).toBe(false);
    expect(result.items[0]?.checks.quotedTextLocated).toBe(true);
    expect(result.items[0]?.checks.pageMatches).toBe(false);
    expect(result.items[0]?.failureReasonCodes).toEqual(["cited_page_mismatch"]);
    expect(result.items[0]?.expectedPage).toBeNull();
  });

  it("reports per-item failures and the union of failure reasons for mixed citations", () => {
    const result = validateModelOutput({
      rawOutput: {
        answer: "混合作答",
        notCovered: false,
        citations: [
          {
            claimText: "正确项",
            citationId: "chunk-a",
            quotedText: "时间片轮转算法",
            citedPage: 12,
            rationale: "正确",
          },
          {
            claimText: "页码错项",
            citationId: "chunk-b",
            quotedText: "分页机制",
            citedPage: 20,
            rationale: "页码不对",
          },
          {
            claimText: "编号错项",
            citationId: "chunk-zzz",
            quotedText: "任意",
            citedPage: 1,
            rationale: "编号不在候选集",
          },
        ],
      },
      allowedChunkIds: allowed,
      chunks,
    });
    expect(result.passed).toBe(false);
    expect(result.items.map((item) => item.passed)).toEqual([true, false, false]);
    expect(result.items[1]?.failureReasonCodes).toEqual(["cited_page_mismatch"]);
    expect(result.items[2]?.failureReasonCodes).toEqual(["citation_id_not_in_retrieval"]);
    expect(result.failureReasonCodes).toEqual([
      "cited_page_mismatch",
      "citation_id_not_in_retrieval",
    ]);
  });

  it("normalizes whitespace and punctuation consistently when locating quotes", () => {
    const chunk: ValidationChunk = {
      chunkId: "chunk-n",
      text: "“数据结构” 是 核心 概念。",
      pageSpans: [{ page: 5, charStart: 0, charEnd: 15 }],
    };
    const result = validateModelOutput({
      rawOutput: {
        answer: "数据结构是核心概念。",
        notCovered: false,
        citations: [
          {
            claimText: "数据结构是核心概念",
            citationId: "chunk-n",
            quotedText: '"数据结构" 是 核心',
            citedPage: 5,
            rationale: "逐字引用",
          },
        ],
      },
      allowedChunkIds: ["chunk-n"],
      chunks: [chunk],
    });
    expect(result.passed).toBe(true);
    expect(result.items[0]?.charStart).toBe(0);
    expect(result.items[0]?.charEnd).toBe(11);
  });
});
