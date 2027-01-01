import { describe, expect, it } from "vitest";

import { locateQuotedText } from "../src/index";

describe("locateQuotedText", () => {
  it("locates a verbatim quote and returns original offsets across collapsed whitespace", () => {
    const chunkText = "前言\n\n  数据结构   是核心  ";
    const result = locateQuotedText({ chunkText, quotedText: "数据结构 是核心" });
    expect(result).toEqual({ found: true, charStart: 6, charEnd: 16 });
    if (result.found) {
      expect(chunkText.slice(result.charStart, result.charEnd)).toBe("数据结构   是核心");
    }
  });

  it("matches across punctuation variants and NFKC expansions, mapping back to original offsets", () => {
    expect(
      locateQuotedText({ chunkText: "“数据结构”是核心", quotedText: '"数据结构"是核心' }),
    ).toEqual({ found: true, charStart: 0, charEnd: 9 });

    const expansion = locateQuotedText({ chunkText: "使用…省略", quotedText: "使用...省略" });
    expect(expansion).toEqual({ found: true, charStart: 0, charEnd: 5 });

    const fullWidth = locateQuotedText({ chunkText: "第１章 概述", quotedText: "第1章 概述" });
    expect(fullWidth).toEqual({ found: true, charStart: 0, charEnd: 6 });
  });

  it("returns the first occurrence deterministically", () => {
    expect(locateQuotedText({ chunkText: "甲乙甲乙", quotedText: "乙甲" })).toEqual({
      found: true,
      charStart: 1,
      charEnd: 3,
    });
  });

  it("fails when the quote is rewritten, absent, or stitched across chunks", () => {
    expect(
      locateQuotedText({ chunkText: "进程调度采用时间片轮转算法", quotedText: "采用轮转调度" }),
    ).toEqual({ found: false });
    expect(locateQuotedText({ chunkText: "片段一的内容", quotedText: "片段二的内容" })).toEqual({
      found: false,
    });
    expect(locateQuotedText({ chunkText: "任意文本", quotedText: "   " })).toEqual({ found: false });
    expect(locateQuotedText({ chunkText: "", quotedText: "文本" })).toEqual({ found: false });
  });

  it("is stable for the same normalized input", () => {
    const input = { chunkText: "“引用”  原文", quotedText: '"引用" 原文' };
    const first = locateQuotedText(input);
    expect(first.found).toBe(true);
    for (let run = 0; run < 50; run += 1) {
      expect(locateQuotedText(input)).toEqual(first);
    }
  });
});
