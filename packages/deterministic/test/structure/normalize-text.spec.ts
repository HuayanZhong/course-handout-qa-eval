import { describe, expect, it } from "vitest";

import {
  normalizePartsWithPages,
  normalizeText,
  normalizeTextWithPages,
} from "../../src/structure/normalize-text.ts";

describe("normalizeText (textNormalizationVersion v1)", () => {
  it("strips BOM, unifies newlines, trims and collapses whitespace to a single line", () => {
    expect(normalizeText("\uFEFF  hello\r\n  world  ")).toBe("hello world");
    expect(normalizeText("a\t\t b\n\nc")).toBe("a b c");
    expect(normalizeText("a\u00A0b\u3000c")).toBe("a b c");
    expect(normalizeText("a\u2028b\u2029c")).toBe("a b c");
    expect(normalizeText(" \t\n\r ")).toBe("");
    expect(normalizeText("")).toBe("");
  });

  it("drops BOM characters inside text", () => {
    expect(normalizeText("ab\uFEFFcd")).toBe("abcd");
  });

  it("merges CJK line breaks without a space but keeps a space for Latin/digit or mixed pairs", () => {
    expect(normalizeText("中文\n内容")).toBe("中文内容");
    expect(normalizeText("中文 \n 内容")).toBe("中文内容");
    expect(normalizeText("中文，\n内容")).toBe("中文，内容");
    expect(normalizeText("hello\nworld")).toBe("hello world");
    expect(normalizeText("中文\nEnglish")).toBe("中文 English");
    expect(normalizeText("v1.0\n版本")).toBe("v1.0 版本");
  });

  it("keeps a single space for non-newline whitespace even between CJK characters", () => {
    expect(normalizeText("中文 内容")).toBe("中文 内容");
    expect(normalizeText("中\u3000文")).toBe("中 文");
  });

  it("applies Unicode NFC", () => {
    expect(normalizeText("e\u0301")).toBe("é");
    const decomposed = "e\u0301";
    expect(decomposed.length).toBe(2);
    expect(normalizeText(decomposed).length).toBe(1);
  });

  it("keeps astral code points intact", () => {
    expect(normalizeText("A😀B")).toBe("A😀B");
    expect(normalizeText("😀\n😀")).toBe("😀 😀");
  });
});

describe("normalizeTextWithPages (A3 page ownership)", () => {
  it("preserves per-code-point page runs for plain text", () => {
    const result = normalizeTextWithPages("ABCD", [
      { page: 1, start: 0, end: 2 },
      { page: 2, start: 2, end: 4 },
    ]);
    expect(result).toEqual({
      text: "ABCD",
      pageRuns: [
        { page: 1, start: 0, end: 2 },
        { page: 2, start: 2, end: 4 },
      ],
    });
  });

  it("assigns merged whitespace to the page of the left adjacent source code point", () => {
    const result = normalizeTextWithPages("AB \n CD", [
      { page: 1, start: 0, end: 2 },
      { page: 2, start: 2, end: 7 },
    ]);
    expect(result.text).toBe("AB CD");
    expect(result.pageRuns).toEqual([
      { page: 1, start: 0, end: 3 },
      { page: 2, start: 3, end: 5 },
    ]);
  });

  it("keeps page boundaries across CJK line-break merging", () => {
    const result = normalizeTextWithPages("中文\n内容", [
      { page: 1, start: 0, end: 3 },
      { page: 2, start: 3, end: 5 },
    ]);
    expect(result.text).toBe("中文内容");
    expect(result.pageRuns).toEqual([
      { page: 1, start: 0, end: 2 },
      { page: 2, start: 2, end: 4 },
    ]);
  });

  it("assigns NFC-composed code points to the page of their first NFD source code point", () => {
    const result = normalizeTextWithPages("e\u0301x", [
      { page: 1, start: 0, end: 1 },
      { page: 2, start: 1, end: 3 },
    ]);
    expect(result.text).toBe("éx");
    expect(result.pageRuns).toEqual([
      { page: 1, start: 0, end: 1 },
      { page: 2, start: 1, end: 2 },
    ]);
  });

  it("handles canonical reordering of combining marks across source code points", () => {
    const result = normalizeTextWithPages("a\u0315\u0300", [
      { page: 1, start: 0, end: 1 },
      { page: 2, start: 1, end: 2 },
      { page: 3, start: 2, end: 3 },
    ]);
    expect(result.text).toBe("a\u0315\u0300".normalize("NFC"));
    expect(result.text).toBe("\u00e0\u0315");
    expect(result.pageRuns).toEqual([
      { page: 1, start: 0, end: 1 },
      { page: 2, start: 1, end: 2 },
    ]);
  });

  it("returns an empty normalized result for whitespace-only text", () => {
    expect(normalizeTextWithPages(" \n ", [{ page: 1, start: 0, end: 3 }])).toEqual({
      text: "",
      pageRuns: [],
    });
  });

  it("rejects page runs that do not contiguously cover the text", () => {
    expect(() => normalizeTextWithPages("abc", [{ page: 1, start: 0, end: 2 }])).toThrow(
      RangeError,
    );
    expect(() =>
      normalizeTextWithPages("abc", [
        { page: 2, start: 0, end: 1 },
        { page: 1, start: 1, end: 3 },
      ]),
    ).toThrow(RangeError);
  });
});

describe("normalizePartsWithPages (merge text)", () => {
  it("joins parts with a newline and inherits the separator page from the left part", () => {
    const result = normalizePartsWithPages([
      { text: "alpha", pageRuns: [{ page: 1, start: 0, end: 5 }] },
      { text: "beta", pageRuns: [{ page: 3, start: 0, end: 4 }] },
    ]);
    expect(result.text).toBe("alpha beta");
    expect(result.pageRuns).toEqual([
      { page: 1, start: 0, end: 6 },
      { page: 3, start: 6, end: 10 },
    ]);
  });

  it("mirrors normalizeText(parts.join('\\n')) for text", () => {
    const parts = ["中文", "内容", "English", "v1.0"];
    const texts = parts.map((text) => ({
      text,
      pageRuns: [{ page: 1, start: 0, end: Array.from(text).length }],
    }));
    expect(normalizePartsWithPages(texts).text).toBe(normalizeText(parts.join("\n")));
  });

  it("rejects empty parts", () => {
    expect(() =>
      normalizePartsWithPages([
        { text: "", pageRuns: [] },
        { text: "a", pageRuns: [{ page: 1, start: 0, end: 1 }] },
      ]),
    ).toThrow(RangeError);
  });
});
