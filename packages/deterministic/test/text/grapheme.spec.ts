import { describe, expect, it } from "vitest";

import {
  graphemeBoundaries,
  graphemeBoundaryAtOrBefore,
  splitGraphemes,
} from "../../src/text/grapheme.ts";
import { codePoints } from "../../src/text/code-point.ts";

describe("grapheme-v1 字素簇边界", () => {
  it("ZWJ 家庭 emoji 为一个簇", () => {
    expect(splitGraphemes("a👨‍👩‍👧‍👦b")).toEqual(["a", "👨‍👩‍👧‍👦", "b"]);
  });

  it("肤色修饰符与组合记号并入前一簇", () => {
    expect(splitGraphemes("👍🏽ok")).toEqual(["👍🏽", "o", "k"]);
    expect(splitGraphemes("éx")).toEqual(["é", "x"]);
    expect(splitGraphemes("中😀文")).toEqual(["中", "😀", "文"]);
  });

  it("区域指示符成对组成旗帜簇", () => {
    expect(splitGraphemes("🇨🇳🇺🇸")).toEqual(["🇨🇳", "🇺🇸"]);
    // 奇数个区域指示符：最后一个单独成簇。
    expect(splitGraphemes("🇨🇳🇺")).toEqual(["🇨🇳", "🇺"]);
    // 区域指示符对之后仍吸收组合记号（co-review #9）。
    expect(splitGraphemes("🇨🇳\u0301x")).toEqual(["🇨🇳\u0301", "x"]);
  });

  it("谚文 Jamo 组合为一个簇", () => {
    expect(splitGraphemes("각가")).toEqual(["각", "가"]);
    // 谚文音节之后仍吸收组合记号（co-review #9）。
    expect(splitGraphemes("각\u0301가")).toEqual(["각\u0301", "가"]);
    expect(splitGraphemes("가\u0301나")).toEqual(["가\u0301", "나"]);
  });

  it("边界与左移查找", () => {
    const points = codePoints("甲👨‍👩‍👧‍👦乙"); // 1 + 7 + 1 = 9 个码点
    expect(points).toHaveLength(9);
    const boundaries = graphemeBoundaries(points);
    expect(boundaries).toEqual([0, 1, 8, 9]);
    expect(graphemeBoundaryAtOrBefore(boundaries, 0)).toBe(0);
    expect(graphemeBoundaryAtOrBefore(boundaries, 1)).toBe(1);
    expect(graphemeBoundaryAtOrBefore(boundaries, 5)).toBe(1);
    expect(graphemeBoundaryAtOrBefore(boundaries, 8)).toBe(8);
    expect(graphemeBoundaryAtOrBefore(boundaries, 9)).toBe(9);
    expect(graphemeBoundaryAtOrBefore(boundaries, 2)).toBe(1);
  });

  it("空串返回空边界序列", () => {
    expect(graphemeBoundaries([])).toEqual([0]);
    expect(splitGraphemes("")).toEqual([]);
  });
});
