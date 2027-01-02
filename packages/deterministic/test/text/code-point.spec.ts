import { describe, expect, it } from "vitest";

import {
  codePointLength,
  codePoints,
  compareCodePoints,
  sliceByCodePoint,
} from "../../src/text/code-point.ts";

describe("code-point", () => {
  it("counts Unicode code points instead of UTF-16 code units", () => {
    expect(codePointLength("abc")).toBe(3);
    expect(codePointLength("中文")).toBe(2);
    expect(codePointLength("😀")).toBe(1);
    expect("😀".length).toBe(2);
    expect(codePointLength("a😀中")).toBe(3);
    expect(codePointLength("")).toBe(0);
  });

  it("splits text into code points without breaking surrogate pairs", () => {
    expect(codePoints("a😀中")).toEqual(["a", "😀", "中"]);
    expect(codePoints("")).toEqual([]);
  });

  it("slices by code point bounds [start, end)", () => {
    const text = "中😀文𠀀";
    expect(sliceByCodePoint(text, 0, 4)).toBe("中😀文𠀀");
    expect(sliceByCodePoint(text, 1, 2)).toBe("😀");
    expect(sliceByCodePoint(text, 2, 4)).toBe("文𠀀");
    expect(sliceByCodePoint(text, 4, 4)).toBe("");
    expect(sliceByCodePoint(text, 2)).toBe("文𠀀");
  });

  it("rejects non-integer or out-of-range bounds", () => {
    expect(() => sliceByCodePoint("abc", -1, 2)).toThrow(RangeError);
    expect(() => sliceByCodePoint("abc", 2, 1)).toThrow(RangeError);
    expect(() => sliceByCodePoint("abc", 0, 4)).toThrow(RangeError);
    expect(() => sliceByCodePoint("abc", 0.5, 2)).toThrow(RangeError);
  });

  it("compares strings by Unicode code point order", () => {
    expect(compareCodePoints("a", "a")).toBe(0);
    expect(compareCodePoints("a", "b")).toBe(-1);
    expect(compareCodePoints("b", "a")).toBe(1);
    expect(compareCodePoints("ab", "a")).toBe(1);
    expect(compareCodePoints("a", "ab")).toBe(-1);
    // U+FFFD (BMP) < U+1F600 (astral) in code point order, while UTF-16 order is opposite.
    expect(compareCodePoints("�", "😀")).toBe(-1);
    expect(compareCodePoints("😀", "�")).toBe(1);
    // Default array sort compares UTF-16 code units, so the astral char sorts first there.
    expect(["�", "😀"].toSorted()).toEqual(["😀", "�"]);
  });
});
