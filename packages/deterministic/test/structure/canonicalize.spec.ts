import { describe, expect, it } from "vitest";

import { canonicalJson } from "../../src/structure/canonicalize.ts";

describe("canonicalJson", () => {
  it("serializes primitives like JSON", () => {
    expect(canonicalJson(null)).toBe("null");
    expect(canonicalJson(true)).toBe("true");
    expect(canonicalJson(false)).toBe("false");
    expect(canonicalJson(0)).toBe("0");
    expect(canonicalJson(-0)).toBe("0");
    expect(canonicalJson(1.5)).toBe("1.5");
    expect(canonicalJson('a"b\\c\n😀')).toBe('"a\\"b\\\\c\\n😀"');
  });

  it("sorts object keys by Unicode code point order and keeps arrays in order", () => {
    const value = {
      z: 1,
      a: 2,
      中: 3,
      "😀": 4,
      "�": 5,
      list: [{ b: 1, a: 2 }, "x"],
    };
    expect(canonicalJson(value)).toBe(
      '{"a":2,"list":[{"a":2,"b":1},"x"],"z":1,"中":3,"�":5,"😀":4}',
    );
  });

  it("omits undefined object properties but rejects undefined array elements", () => {
    expect(canonicalJson({ a: 1, b: undefined, c: { d: undefined } })).toBe('{"a":1,"c":{}}');
    expect(() => canonicalJson([1, undefined])).toThrow(TypeError);
  });

  it("rejects values that are not JSON", () => {
    expect(() => canonicalJson(undefined)).toThrow(TypeError);
    expect(() => canonicalJson(Number.NaN)).toThrow(TypeError);
    expect(() => canonicalJson(Number.POSITIVE_INFINITY)).toThrow(TypeError);
    expect(() => canonicalJson(10n)).toThrow(TypeError);
    expect(() => canonicalJson(() => 1)).toThrow(TypeError);
    expect(() => canonicalJson(new Date(0))).toThrow(TypeError);
    expect(() => canonicalJson(new Map())).toThrow(TypeError);
  });

  it("is independent of insertion order", () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
  });
});
