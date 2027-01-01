import { describe, expect, it } from "vitest";

import {
  TOKENIZER_VERSION,
  buildTsquery,
  buildTsvectorText,
  tokenize,
  tokenizeQuery,
} from "../src/index";

describe("deterministic tokenizer", () => {
  it("exposes a stable version constant", () => {
    expect(TOKENIZER_VERSION).toBe("handout-fts-v1");
  });

  it("tokenizes Han runs into bigrams and Latin/digit runs as lowercased words", () => {
    expect(tokenize("什么是TCP三次握手？")).toEqual([
      "什么",
      "么是",
      "tcp",
      "三次",
      "次握",
      "握手",
    ]);
    expect(tokenize("数据结构")).toEqual(["数据", "据结", "结构"]);
    expect(tokenize("树")).toEqual(["树"]);
  });

  it("normalizes full-width characters via NFKC and splits on punctuation/space", () => {
    expect(tokenize("ＡＢＣ１２３，IPv6")).toEqual(["abc123", "ipv6"]);
    expect(buildTsvectorText("TCP协议，UDP协议")).toBe("tcp 协议 udp 协议");
  });

  it("filters stopwords and deduplicates on the query side", () => {
    expect(tokenizeQuery("什么是 TCP 协议？")).toEqual(["么是", "tcp", "协议"]);
    expect(tokenizeQuery("数据 数据")).toEqual(["数据"]);
    expect(tokenizeQuery("什么 的 了")).toEqual([]);
  });

  it("builds a valid, safely escaped tsquery with OR semantics", () => {
    expect(buildTsquery("什么是 TCP 协议？")).toBe("'么是' | 'tcp' | '协议'");
    expect(buildTsquery("数据 数据")).toBe("'数据'");
    expect(buildTsquery(["a'b", "x\\y"])).toBe("'a''b' | 'x\\\\y'");
    expect(buildTsquery("，。！？")).toBe("");
    expect(buildTsquery([])).toBe("");
  });

  it("is deterministic for repeated calls", () => {
    const text = "进程调度算法有先来先服务、短作业优先等。";
    for (let run = 0; run < 50; run += 1) {
      expect(tokenize(text)).toEqual(tokenize(text));
      expect(buildTsquery(text)).toBe(buildTsquery(text));
    }
  });
});
