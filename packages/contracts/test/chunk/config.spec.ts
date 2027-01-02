/* oxlint-disable vitest/expect-expect -- 断言经 expectInvalid / expectValid 辅助函数执行（校验失败即抛错） */
import { describe, expect, it } from "vitest";

import {
  CHUNK_ID_RULE_VERSIONS,
  CHUNK_REASON_CODES,
  chunkingParamsSchema,
  GRAPHEME_RULE_VERSIONS,
  OVERSIZE_SPLIT_RULE_VERSIONS,
  SENTENCE_BOUNDARY_RULE_VERSIONS,
  SPLIT_ALGORITHM_VERSIONS,
  VISIBLE_CHAR_RULE_VERSIONS,
  WHITESPACE_CODE_POINTS,
  chunkReasonCodeSchema,
  chunkErrorCodeSchema,
  CHUNK_ERROR_CODES,
} from "../../src/index";
import { expectInvalid, makeParams, visibleCharCount } from "./fixtures";

const EXPECTED_WHITESPACE = [
  0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x0020, 0x0085, 0x00a0, 0x1680, 0x2000, 0x2001, 0x2002,
  0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f,
  0x3000,
];

describe("WHITESPACE_CODE_POINTS（visible-v1 单一规则表）", () => {
  it("contains exactly the documented code points in ascending order", () => {
    expect([...WHITESPACE_CODE_POINTS]).toEqual(EXPECTED_WHITESPACE);
    expect(new Set(WHITESPACE_CODE_POINTS).size).toBe(EXPECTED_WHITESPACE.length);
    for (let i = 1; i < WHITESPACE_CODE_POINTS.length; i += 1) {
      expect(WHITESPACE_CODE_POINTS[i]!).toBeGreaterThan(WHITESPACE_CODE_POINTS[i - 1]!);
    }
  });

  it("counts visible characters excluding every whitespace code point", () => {
    for (const codePoint of EXPECTED_WHITESPACE) {
      const char = String.fromCodePoint(codePoint);
      expect(visibleCharCount(`${char}a${char}`)).toBe(1);
      expect(visibleCharCount(char)).toBe(0);
    }
  });

  it("counts non-whitespace boundary code points and astral characters once per code point", () => {
    expect(visibleCharCount("\u0008")).toBe(1); // BACKSPACE 不在表内
    expect(visibleCharCount("\u200b")).toBe(1); // ZERO WIDTH SPACE 不在表内
    expect(visibleCharCount("\ufeff")).toBe(1); // BOM / ZWNBSP 不在表内
    expect(visibleCharCount("😀好")).toBe(2); // 代理对按 1 个码点计
    expect(visibleCharCount("a b\tc\n")).toBe(3);
    expect(visibleCharCount("")).toBe(0);
  });
});

describe("chunkingParamsSchema（不写默认值）", () => {
  it("accepts explicit valid params", () => {
    expect(chunkingParamsSchema.parse({ minChars: 600, maxChars: 800, overlapChars: 0 })).toEqual({
      minChars: 600,
      maxChars: 800,
      overlapChars: 0,
    });
    expect(chunkingParamsSchema.parse({ minChars: 200, maxChars: 300, overlapChars: 0 })).toEqual({
      minChars: 200,
      maxChars: 300,
      overlapChars: 0,
    });
    expect(chunkingParamsSchema.parse({ minChars: 1, maxChars: 1, overlapChars: 0 })).toEqual({
      minChars: 1,
      maxChars: 1,
      overlapChars: 0,
    });
  });

  it("does not apply defaults", () => {
    expectInvalid(chunkingParamsSchema, {});
    expectInvalid(chunkingParamsSchema, { minChars: 600, maxChars: 800 });
    expectInvalid(chunkingParamsSchema, { minChars: 600, overlapChars: 0 });
    expectInvalid(chunkingParamsSchema, { maxChars: 800, overlapChars: 0 });
    expect(chunkingParamsSchema.parse(makeParams())).toEqual({
      minChars: 600,
      maxChars: 800,
      overlapChars: 0,
    });
  });

  it("rejects non-positive, non-integer and inverted bounds", () => {
    expectInvalid(chunkingParamsSchema, makeParams({ minChars: 0 }), ["minChars"]);
    expectInvalid(chunkingParamsSchema, makeParams({ minChars: -1 }), ["minChars"]);
    expectInvalid(chunkingParamsSchema, makeParams({ maxChars: 0 }), ["maxChars"]);
    expectInvalid(chunkingParamsSchema, makeParams({ minChars: 1.5 }), ["minChars"]);
    expectInvalid(chunkingParamsSchema, makeParams({ maxChars: 800.5 }), ["maxChars"]);
    expectInvalid(chunkingParamsSchema, makeParams({ minChars: 801, maxChars: 800 }), ["minChars"]);
  });

  it("rejects any overlapChars other than literal 0", () => {
    expectInvalid(chunkingParamsSchema, makeParams({ overlapChars: 100 }), ["overlapChars"]);
    expectInvalid(chunkingParamsSchema, makeParams({ overlapChars: 1 }), ["overlapChars"]);
    expectInvalid(chunkingParamsSchema, makeParams({ overlapChars: -1 }), ["overlapChars"]);
    expectInvalid(chunkingParamsSchema, {
      minChars: 600,
      maxChars: 800,
      overlapChars: "0",
    });
  });

  it("rejects unknown fields", () => {
    expectInvalid(chunkingParamsSchema, { ...makeParams(), topK: 5 });
  });
});

describe("chunk version literals", () => {
  it("pins the v1 version values used by binding.ruleVersions", () => {
    expect(SPLIT_ALGORITHM_VERSIONS).toEqual(["split-v1"]);
    expect(SENTENCE_BOUNDARY_RULE_VERSIONS).toEqual(["sentence-v1"]);
    expect(VISIBLE_CHAR_RULE_VERSIONS).toEqual(["visible-v1"]);
    expect(GRAPHEME_RULE_VERSIONS).toEqual(["grapheme-v1"]);
    expect(OVERSIZE_SPLIT_RULE_VERSIONS).toEqual(["oversize-v1"]);
    expect(CHUNK_ID_RULE_VERSIONS).toEqual(["chunkid-v1"]);
  });
});

describe("chunk error / reason code tables", () => {
  it("lists all chunk error codes and reason codes without duplicates", () => {
    expect([...CHUNK_ERROR_CODES]).toEqual([
      "CHUNK_INPUT_INVALID",
      "CHUNK_CONFIG_INVALID",
      "CHUNK_OVERLAP_UNSUPPORTED",
      "CHUNK_JOB_IN_PROGRESS",
      "CHUNK_STALE_INPUT",
      "CHUNK_PERSIST_FAILED",
      "CHUNK_RESULT_NOT_FOUND",
      "CHUNK_JOB_FAILED",
    ]);
    expect(CHUNK_REASON_CODES.length).toBe(33);
    expect(new Set(CHUNK_REASON_CODES).size).toBe(CHUNK_REASON_CODES.length);
    for (const code of CHUNK_REASON_CODES) {
      expect(chunkReasonCodeSchema.parse(code)).toBe(code);
    }
    for (const code of CHUNK_ERROR_CODES) {
      expect(chunkErrorCodeSchema.parse(code)).toBe(code);
    }
    expect(chunkReasonCodeSchema.safeParse("CHUNK_CANCELLED").success).toBe(false);
    expect(chunkReasonCodeSchema.safeParse("MAX_CHARS_EXCEEDED").success).toBe(false);
  });
});
