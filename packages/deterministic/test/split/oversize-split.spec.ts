import { describe, expect, it } from "vitest";

import { splitOversizeUnit } from "../../src/split/oversize-split.ts";
import { sliceByCodePoint } from "../../src/text/code-point.ts";
import { toCodePointValues, visibleCharCount } from "../../src/text/visible-chars.ts";

function runSplit(text: string, maxChars: number) {
  const codes = toCodePointValues(text);
  const result = splitOversizeUnit(codes, 0, codes.length, maxChars);
  if (!result.ok) {
    return result;
  }
  return {
    ok: true as const,
    texts: result.ranges.map((range) => sliceByCodePoint(text, range.start, range.end)),
  };
}

describe("oversize-v1 超长句拆分", () => {
  it("优先在次级逗号处断开（2000 字带逗号中文长句）", () => {
    const text = `${"甲".repeat(199)}，`.repeat(10); // 2000 可见字符
    expect(visibleCharCount(text)).toBe(2000);
    const result = runSplit(text, 800);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.texts.map((part) => visibleCharCount(part))).toEqual([800, 800, 400]);
    expect(result.texts[0]?.endsWith("，")).toBe(true);
    expect(result.texts[1]?.endsWith("，")).toBe(true);
    expect(result.texts.join("")).toBe(text);
  });

  it("无标点但含空格的英文长串在空白处断开（1800 字）", () => {
    const text = "word ".repeat(450); // 1800 可见字符（字母）
    expect(visibleCharCount(text)).toBe(1800);
    const result = runSplit(text, 800);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.texts.map((part) => visibleCharCount(part))).toEqual([800, 800, 200]);
    for (const part of result.texts) {
      expect(part.endsWith(" ")).toBe(false);
    }
    expect(result.texts.join(" ")).toBe(text.trimEnd());
  });

  it("无标点中文长串按第 maxChars 个可见字符硬切（1700 字）", () => {
    const text = "甲".repeat(1700);
    const result = runSplit(text, 800);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.texts.map((part) => visibleCharCount(part))).toEqual([800, 800, 100]);
    expect(result.texts.join("")).toBe(text);
  });

  it("硬切点落在字素簇内部时左移到簇边界，不拆代理对 / 组合字符", () => {
    // 799 个中文 + 家庭 emoji（单簇 7 个可见码点）+ 100 个中文。
    const family = "👨‍👩‍👧‍👦";
    const text = `${"甲".repeat(799)}${family}${"乙".repeat(100)}`;
    const result = runSplit(text, 800);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    // 第 800 个可见码点落在家庭 emoji 簇内部 → 左移到簇边界（799）。
    expect(result.texts.map((part) => visibleCharCount(part))).toEqual([799, 107]);
    expect(result.texts[0]).toBe("甲".repeat(799));
    expect(result.texts[1]).toBe(family + "乙".repeat(100));
    expect(result.texts.join("")).toBe(text);
  });

  it("800 边界附近普通 emoji 不被拆成孤立代理项", () => {
    const text = `${"甲".repeat(799)}😀${"乙".repeat(100)}`;
    const result = runSplit(text, 800);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.texts.map((part) => visibleCharCount(part))).toEqual([800, 100]);
    expect(result.texts.join("")).toBe(text);
    for (const part of result.texts) {
      expect(part).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
      expect(part).not.toMatch(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    }
  });

  it("D4：首个字素簇可见数 > maxChars 时返回 UNSPLITTABLE_GRAPHEME", () => {
    const family = "👨‍👩‍👧‍👦"; // 7 个可见码点，1 个字素簇
    for (const maxChars of [1, 2, 3]) {
      const result = runSplit(`${family}后续`, maxChars);
      expect(result).toEqual({ ok: false, reasonCode: "UNSPLITTABLE_GRAPHEME" });
    }
    const combining = "é后续"; // e + 组合记号 = 1 个簇（2 个可见码点）
    expect(runSplit(combining, 1)).toEqual({
      ok: false,
      reasonCode: "UNSPLITTABLE_GRAPHEME",
    });
    // 簇可见数 ≤ maxChars 时可切分。
    const okResult = runSplit(`${family}后续`, 7);
    expect(okResult.ok).toBe(true);
  });

  it("恰好 maxChars 时作为最后子段整体返回", () => {
    const text = "甲".repeat(1600);
    const result = runSplit(text, 800);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.texts.map((part) => visibleCharCount(part))).toEqual([800, 800]);
  });
});
