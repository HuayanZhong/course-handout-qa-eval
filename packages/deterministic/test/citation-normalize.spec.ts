import { describe, expect, it } from "vitest";

import {
  CITATION_NORMALIZATION_VERSION,
  normalizeText,
  normalizeWithOffsets,
} from "../src/index";

describe("citation normalize", () => {
  it("exposes the locked rules version constant", () => {
    expect(CITATION_NORMALIZATION_VERSION).toBe("citation-normalize-v1");
  });

  it("folds whitespace runs (including newlines and full-width spaces) and trims ends", () => {
    expect(normalizeText("  数据结构　是\t核心\n\n内容  ")).toBe("数据结构 是 核心 内容");
  });

  it("unifies punctuation variants and full-width forms via NFKC", () => {
    expect(normalizeText("“引用”，见《讲义》。")).toBe('"引用",见<讲义>.');
    expect(normalizeText("A—B–C")).toBe("A-B-C");
    expect(normalizeText("第１章　概述")).toBe("第1章 概述");
  });

  it("is stable and idempotent for repeated normalization", () => {
    const input = "  完整引用： “数据结构” 是核心。  ";
    const once = normalizeText(input);
    expect(normalizeText(once)).toBe(once);
  });

  it("maps normalized offsets back to original UTF-16 offsets", () => {
    const input = "  “数据  结构”  ";
    const normalized = normalizeWithOffsets(input);
    expect(normalized.text).toBe('"数据 结构"');
    expect(normalized.startOffsets).toHaveLength(normalized.text.length);
    // 规范化文本第 0 个字符（引号）对应原文下标 2 的 “。
    expect(normalized.startOffsets[0]).toBe(2);
    // 末尾引号结束于原文下标 9（“ 位于 2，数 3，据 4，空格 5-6，结 7，构 8，” 9）。
    expect(normalized.endOffsets[normalized.text.length - 1]).toBe(10);
  });
});
