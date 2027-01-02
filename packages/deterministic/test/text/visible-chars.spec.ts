import { describe, expect, it } from "vitest";

import { isWhitespaceCodePoint, visibleCharCount } from "../../src/text/visible-chars.ts";

describe("visible-v1 可见字符口径", () => {
  it("不计空白字符（ASCII 空白 / 全角空格 / NBSP / 行分隔符等）", () => {
    expect(visibleCharCount("你好 世界\t\n")).toBe(4);
    expect(visibleCharCount("\u3000\u5168\u89d2\u00a0\u7a7a\u683c\u2000\u2028\u205f\u1680")).toBe(
      4,
    );
    expect(visibleCharCount(" \t\r\n")).toBe(0);
  });

  it("按 Unicode 码点计数：emoji / 辅助平面字符计 1", () => {
    expect(visibleCharCount("😀")).toBe(1);
    expect(visibleCharCount("课程😀A1，。")).toBe(7);
    expect(visibleCharCount("ganbare")).toBe(7);
  });

  it("空白码点判定覆盖 visible-v1 全部范围", () => {
    for (let codePoint = 0x0009; codePoint <= 0x000d; codePoint += 1) {
      expect(isWhitespaceCodePoint(codePoint)).toBe(true);
    }
    for (let codePoint = 0x2000; codePoint <= 0x200a; codePoint += 1) {
      expect(isWhitespaceCodePoint(codePoint)).toBe(true);
    }
    for (const codePoint of [
      0x0020, 0x0085, 0x00a0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
    ]) {
      expect(isWhitespaceCodePoint(codePoint)).toBe(true);
    }
    for (const codePoint of [
      0x0000, 0x0008, 0x000e, 0x0021, 0x00a1, 0x200b, 0x2030, 0x3001, 0x1f600,
    ]) {
      expect(isWhitespaceCodePoint(codePoint)).toBe(false);
    }
  });
});
