import { describe, expect, it } from "vitest";

import { resolveCitedPage } from "../src/index";

const spans = [
  { page: 3, charStart: 0, charEnd: 10 },
  { page: 4, charStart: 10, charEnd: 20 },
  { page: 5, charStart: 20, charEnd: 30 },
];

describe("resolveCitedPage", () => {
  it("returns the page containing the quote start offset", () => {
    expect(resolveCitedPage({ pageSpans: spans, charStart: 0 })).toEqual({
      chunkPageStart: 3,
      chunkPageEnd: 5,
      expectedPage: 3,
    });
    expect(resolveCitedPage({ pageSpans: spans, charStart: 9 })).toEqual({
      chunkPageStart: 3,
      chunkPageEnd: 5,
      expectedPage: 3,
    });
    expect(resolveCitedPage({ pageSpans: spans, charStart: 10 })?.expectedPage).toBe(4);
    expect(resolveCitedPage({ pageSpans: spans, charStart: 25 })?.expectedPage).toBe(5);
  });

  it("uses the start page for a quote spanning pages", () => {
    // 引用从第 3 页末尾开始、跨到第 4 页 → 只认起始页 3。
    expect(resolveCitedPage({ pageSpans: spans, charStart: 8 })?.expectedPage).toBe(3);
  });

  it("sorts unsorted spans and handles an offset at the very end", () => {
    const unsorted = [
      { page: 5, charStart: 20, charEnd: 30 },
      { page: 3, charStart: 0, charEnd: 10 },
      { page: 4, charStart: 10, charEnd: 20 },
    ];
    expect(resolveCitedPage({ pageSpans: unsorted, charStart: 5 })?.expectedPage).toBe(3);
    expect(resolveCitedPage({ pageSpans: spans, charStart: 30 })?.expectedPage).toBe(5);
  });

  it("returns null when page_spans is missing", () => {
    expect(resolveCitedPage({ pageSpans: [], charStart: 0 })).toBeNull();
  });
});
