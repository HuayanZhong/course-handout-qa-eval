import { describe, expect, it } from "vitest";

import { sha256Bytes, sha256Hex, sha256HexBytes, utf8Encode } from "../../src/citation/sha256.ts";

describe("sha256（纯 TS 实现）", () => {
  it("通过 NIST 测试向量（空串 / abc / 长消息 / 百万 a）", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
    expect(sha256Hex("a".repeat(1_000_000))).toBe(
      "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0",
    );
  });

  it("按 UTF-8 编码中文 / emoji / 组合字符", () => {
    expect(Array.from(utf8Encode("中文"))).toEqual([0xe4, 0xb8, 0xad, 0xe6, 0x96, 0x87]);
    expect(sha256Hex("中文")).toBe(
      "72726d8818f693066ceb69afa364218b692e62ea92b385782363780f47529c21",
    );
    expect(sha256Hex("😀")).toBe(
      "f0443a342c5ef54783a111b51ba56c938e474c32324d90c3a60c9c8e3a37e2d9",
    );
    expect(sha256Hex("课程讲义。")).toBe(
      "964637a27fc4c0fdd42a59b0e44bf8e6ace04115be76692a8297c1c2a3d8335f",
    );
    expect(sha256Hex("é")).toBe("bf12767b0f2a56b2190075bae8169f656e3ce8d6357d4aff184bc6c7ea48f9f6");
    expect(sha256Hex("👨‍👩‍👧‍👦")).toBe(
      "32b7d42dae221e37043eef14ee3525ad7c3c081364c26eb3652709873ee78f15",
    );
  });

  it("字节重载与字符串重载一致（小写 hex 64 位）", () => {
    const bytes = Uint8Array.from([0x61, 0x62, 0x63]);
    expect(sha256HexBytes(bytes)).toBe(sha256Hex("abc"));
    expect(sha256Bytes(bytes)).toHaveLength(32);
  });
});
