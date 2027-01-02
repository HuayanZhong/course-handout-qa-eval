import {
  NO_BODY_TEXT_MESSAGE,
  type Chunk,
  type ChunkingResult,
  type AppError,
} from "@handout/contracts";
import { describe, expect, it } from "vitest";

import {
  canonicalJson,
  chunkHandout,
  codePointLength,
  computeChunkIdBase,
  sliceByCodePoint,
  visibleCharCount,
} from "../../src/index.ts";
import {
  assertChunkInvariants,
  cloneJson,
  unwrapError,
  unwrapOk,
} from "../fixtures/chunk/checks.ts";
import {
  buildChunkFixture,
  chapterWithParagraphs,
  cnSentence,
  cnSentences,
  headingNode,
  paragraphNode,
  type BuiltFixture,
} from "../fixtures/chunk/builder.ts";

function expectOk(input: unknown, options?: unknown): ChunkingResult {
  return unwrapOk(chunkHandout(input, options));
}

function expectErr(input: unknown, options?: unknown): AppError {
  return unwrapError(chunkHandout(input, options));
}

function chunkAt(result: ChunkingResult, index: number): Chunk {
  const chunk = result.chunks[index];
  if (chunk === undefined) {
    throw new Error(`missing chunk at index ${String(index)}`);
  }
  return chunk;
}

function charCounts(result: ChunkingResult): number[] {
  return result.chunks.map((chunk) => chunk.charCount);
}

function runFixture(fixture: BuiltFixture, options?: unknown): ChunkingResult {
  const result = expectOk(fixture.input, options);
  assertChunkInvariants(
    fixture,
    result,
    options === undefined || typeof options !== "object" || options === null
      ? undefined
      : (options as { minChars: number; maxChars: number; overlapChars: 0 }),
  );
  return result;
}

function singleChapterFixture(
  texts: readonly string[],
  options?: Parameters<typeof buildChunkFixture>[1],
): BuiltFixture {
  return buildChunkFixture([chapterWithParagraphs("ch1", "第一章", texts)], options);
}

// ---------------------------------------------------------------------------
// AC-01 边界组与不跨章 / D1 unattached 连续 run
// ---------------------------------------------------------------------------

describe("AC-01 边界组与不跨章（含 D1 unattached 连续 run）", () => {
  it("两章各 400 字 → 2 个片段，各自只含一章正文，不跨章", () => {
    const fixture = buildChunkFixture([
      chapterWithParagraphs("ch1", "第一章", [cnSentences(8, 50, "甲")]),
      chapterWithParagraphs("ch2", "第二章", [cnSentences(8, 50, "乙")]),
    ]);
    const result = runFixture(fixture);
    expect(result.chunks).toHaveLength(2);
    expect(charCounts(result)).toEqual([400, 400]);
    expect(result.chunks.map((chunk) => chunk.chapterBoundaryKind)).toEqual(["node", "node"]);
    expect(result.chunks.map((chunk) => chunk.chapterBoundaryNodeId)).toEqual(["ch1", "ch2"]);
    expect(chunkAt(result, 0).text).not.toContain("乙");
    expect(chunkAt(result, 1).text).not.toContain("甲");
    expect(chunkAt(result, 0).text).not.toContain("第一章");
    expect(chunkAt(result, 1).text).not.toContain("第二章");
    expect(result.stats.emptyChapterCount).toBe(0);
  });

  it("无章、根下两个节各 400 字 → 2 个片段，各属一个节边界组，不跨节", () => {
    const fixture = buildChunkFixture([
      headingNode("s1", "section", "第一节", [paragraphNode("s1-p1", cnSentences(8, 50, "甲"))]),
      headingNode("s2", "section", "第二节", [paragraphNode("s2-p1", cnSentences(8, 50, "乙"))]),
    ]);
    const result = runFixture(fixture);
    expect(result.chunks).toHaveLength(2);
    expect(result.chunks.map((chunk) => chunk.chapterBoundaryNodeId)).toEqual(["s1", "s2"]);
    expect(result.chunks.map((chunk) => chunk.chapterBoundaryKind)).toEqual(["node", "node"]);
    expect(chunkAt(result, 0).startParagraphId).toBe("s1-p1");
    expect(chunkAt(result, 1).startParagraphId).toBe("s2-p1");
  });

  it("D1 黄金夹具：前言 P1 + 第一章 + 根级 P2 → 3 个边界组、顺序 / 指针 / 不夹带章正文", () => {
    const preText = cnSentences(4, 50, "前");
    const chapterText = cnSentences(8, 50, "章");
    const postText = cnSentences(4, 50, "后");
    const fixture = buildChunkFixture([
      paragraphNode("p-pre", preText),
      chapterWithParagraphs("ch1", "第一章", [chapterText]),
      paragraphNode("p-post", postText),
    ]);
    const result = runFixture(fixture);
    expect(result.chunks).toHaveLength(3);
    expect(result.chunks.map((chunk) => chunk.orderIndex)).toEqual([1, 2, 3]);
    expect(result.chunks.map((chunk) => chunk.chapterBoundaryKind)).toEqual([
      "unattached",
      "node",
      "unattached",
    ]);
    expect(result.chunks.map((chunk) => chunk.chapterBoundaryNodeId)).toEqual([
      "__unattached__",
      "ch1",
      "__unattached__",
    ]);
    expect(chunkAt(result, 0).text).toBe(preText);
    expect(chunkAt(result, 1).text).toBe(chapterText);
    expect(chunkAt(result, 2).text).toBe(postText);
    expect(chunkAt(result, 0).text).not.toContain("章");
    expect(chunkAt(result, 2).text).not.toContain("章");
    expect(chunkAt(result, 1).text).not.toContain("前");
    expect(chunkAt(result, 1).text).not.toContain("后");
    // unattached 结构元数据
    expect(chunkAt(result, 0).startPath).toEqual([
      { nodeId: "p-pre", nodeType: "paragraph", title: null },
    ]);
    expect(chunkAt(result, 0).coveredNodeIds).toEqual(["p-pre"]);
    expect(chunkAt(result, 0).startParagraphId).toBe("p-pre");
    expect(chunkAt(result, 2).coveredNodeIds).toEqual(["p-post"]);
    // 指针：三个片段按阅读顺序串成单链（跨边界组仍相连）
    expect(chunkAt(result, 0).prevChunkId).toBeNull();
    expect(chunkAt(result, 0).nextChunkId).toBe(chunkAt(result, 1).chunkId);
    expect(chunkAt(result, 1).prevChunkId).toBe(chunkAt(result, 0).chunkId);
    expect(chunkAt(result, 1).nextChunkId).toBe(chunkAt(result, 2).chunkId);
    expect(chunkAt(result, 2).prevChunkId).toBe(chunkAt(result, 1).chunkId);
    expect(chunkAt(result, 2).nextChunkId).toBeNull();
    expect(result.stats.emptyChapterCount).toBe(0);
  });

  it("中间插入空章：空章不产生片段、不影响相邻边界组，emptyChapterCount = 1", () => {
    const fixture = buildChunkFixture([
      chapterWithParagraphs("ch1", "第一章", [cnSentences(8, 50, "甲")]),
      headingNode("ch-empty", "chapter", "空章", []),
      chapterWithParagraphs("ch3", "第三章", [cnSentences(8, 50, "丙")]),
    ]);
    const result = runFixture(fixture);
    expect(result.chunks).toHaveLength(2);
    expect(result.chunks.map((chunk) => chunk.chapterBoundaryNodeId)).toEqual(["ch1", "ch3"]);
    expect(chunkAt(result, 0).nextChunkId).toBe(chunkAt(result, 1).chunkId);
    expect(chunkAt(result, 1).prevChunkId).toBe(chunkAt(result, 0).chunkId);
    expect(result.stats.emptyChapterCount).toBe(1);
  });

  it("空 unattached run 不计入 emptyChapterCount", () => {
    const fixture = buildChunkFixture([
      paragraphNode("p-blank", "  　\t "),
      chapterWithParagraphs("ch1", "第一章", [cnSentences(8, 50, "甲")]),
    ]);
    const result = runFixture(fixture);
    expect(result.chunks).toHaveLength(1);
    expect(chunkAt(result, 0).chapterBoundaryNodeId).toBe("ch1");
    expect(result.stats.emptyChapterCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// AC-03 预算与配置参数
// ---------------------------------------------------------------------------

describe("AC-03 默认预算与配置参数", () => {
  it("默认 600/800/0：500 / 600 / 800 / 801 / 1600 边界", () => {
    const r500 = runFixture(singleChapterFixture([cnSentences(10, 50)]));
    expect(charCounts(r500)).toEqual([500]);
    expect(chunkAt(r500, 0).shortChunkReason).toBe("SHORT_CHAPTER");
    expect(r500.stats.belowMinCount).toBe(1);
    expect(r500.stats.belowMinByReason.SHORT_CHAPTER).toBe(1);

    const r600 = runFixture(singleChapterFixture([cnSentences(12, 50)]));
    expect(charCounts(r600)).toEqual([600]);
    expect(chunkAt(r600, 0).shortChunkReason).toBeNull();
    expect(r600.stats.inBudgetCount).toBe(1);

    const r800 = runFixture(singleChapterFixture([cnSentences(16, 50)]));
    expect(charCounts(r800)).toEqual([800]);
    expect(r800.stats.inBudgetCount).toBe(1);

    const r801 = runFixture(singleChapterFixture([cnSentences(16, 50) + "。"]));
    expect(r801.chunks.length).toBeGreaterThanOrEqual(2);
    expect(charCounts(r801)).toEqual([400, 401]);
    // 801～1199 数学上无法分成两个都 >= 600 的片段 → 允许低于下限（UNSPLITTABLE_SENTENCE）
    expect(r801.stats.inBudgetCount).toBe(0);
    expect(r801.stats.belowMinCount).toBe(2);
    expect(r801.chunks.map((chunk) => chunk.shortChunkReason)).toEqual([
      "UNSPLITTABLE_SENTENCE",
      "UNSPLITTABLE_SENTENCE",
    ]);

    const r1600 = runFixture(singleChapterFixture([cnSentences(32, 50)]));
    expect(r1600.chunks.length).toBeGreaterThanOrEqual(2);
    expect(charCounts(r1600)).toEqual([800, 800]);
  });

  it("自定义预算 minChars=200, maxChars=300（options 参数与 input.options 两种入口）", () => {
    const fixture = singleChapterFixture([cnSentences(9, 100)]);
    const params = { minChars: 200, maxChars: 300, overlapChars: 0 as const };

    const viaArg = expectOk(fixture.input, params);
    assertChunkInvariants(fixture, viaArg, params);
    expect(charCounts(viaArg)).toEqual([300, 300, 300]);
    expect(viaArg.binding.params).toEqual(params);

    const viaInput = expectOk({ ...fixture.input, options: params });
    assertChunkInvariants(fixture, viaInput, params);
    expect(canonicalJson(viaInput)).toBe(canonicalJson(viaArg));

    // 部分参数缺省用默认值填充
    const partial = expectOk(fixture.input, { minChars: 200, maxChars: 300 });
    expect(partial.binding.params).toEqual(params);
    expect(canonicalJson(partial)).toBe(canonicalJson(viaArg));
  });
});

// ---------------------------------------------------------------------------
// AC-04 / AC-10 均衡切分与结构归属
// ---------------------------------------------------------------------------

describe("AC-04 / AC-10 均衡合并与结构归属", () => {
  it("同章两节各 350 字 → 合并为 1 个 700 字片段，可跨节且结构归属完整", () => {
    const fixture = buildChunkFixture([
      headingNode("ch1", "chapter", "第一章", [
        headingNode("s1", "section", "第一节", [paragraphNode("s1-p1", cnSentences(7, 50, "甲"))]),
        headingNode("s2", "section", "第二节", [paragraphNode("s2-p1", cnSentences(7, 50, "乙"))]),
      ]),
    ]);
    const result = runFixture(fixture);
    expect(charCounts(result)).toEqual([700]);
    const chunk = chunkAt(result, 0);
    expect(chunk.chapterBoundaryKind).toBe("node");
    expect(chunk.chapterBoundaryNodeId).toBe("ch1");
    expect(chunk.startNodeId).toBe("s1-p1");
    expect(chunk.endNodeId).toBe("s2-p1");
    expect(chunk.startParagraphId).toBe("s1-p1");
    expect(chunk.endParagraphId).toBe("s2-p1");
    expect(chunk.startPath).toEqual([
      { nodeId: "ch1", nodeType: "chapter", title: "第一章" },
      { nodeId: "s1", nodeType: "section", title: "第一节" },
      { nodeId: "s1-p1", nodeType: "paragraph", title: null },
    ]);
    expect(chunk.endPath).toEqual([
      { nodeId: "ch1", nodeType: "chapter", title: "第一章" },
      { nodeId: "s2", nodeType: "section", title: "第二节" },
      { nodeId: "s2-p1", nodeType: "paragraph", title: null },
    ]);
    expect(chunk.coveredNodeIds).toEqual(["ch1", "s1", "s1-p1", "s2", "s2-p1"]);
    expect(chunk.text).not.toContain("第一章");
    expect(chunk.text).not.toContain("第一节");
    expect(chunk.text).not.toContain("第二节");
  });

  it("AC-04 需求夹具：900 / 1000 / 1300 / 1500 / 2500 / 2×500", () => {
    const r900 = runFixture(singleChapterFixture([cnSentences(18, 50)]));
    expect(charCounts(r900)).toEqual([450, 450]);

    const r1000 = runFixture(singleChapterFixture([cnSentences(10, 100)]));
    expect(charCounts(r1000)).toEqual([500, 500]);

    const r1300 = runFixture(singleChapterFixture([cnSentences(26, 50)]));
    expect(charCounts(r1300)).toEqual([650, 650]);

    const r2500 = runFixture(singleChapterFixture([cnSentences(50, 50)]));
    expect(r2500.chunks).toHaveLength(4);
    expect(Math.min(...charCounts(r2500))).toBeGreaterThanOrEqual(600);
    expect(Math.max(...charCounts(r2500))).toBeLessThanOrEqual(800);
    expect(r2500.stats.inBudgetCount).toBe(4);
    expect(r2500.stats.belowMinCount).toBe(0);

    const rTwoLong = runFixture(singleChapterFixture([cnSentences(2, 500)]));
    expect(charCounts(rTwoLong)).toEqual([500, 500]);
    expect(rTwoLong.chunks.map((chunk) => chunk.shortChunkReason)).toEqual([
      "UNSPLITTABLE_SENTENCE",
      "UNSPLITTABLE_SENTENCE",
    ]);
    expect(rTwoLong.chunks.map((chunk) => chunk.oversizedSplit)).toEqual([false, false]);
    expect(rTwoLong.stats.belowMinCount).toBe(2);
    expect(rTwoLong.stats.belowMinByReason.UNSPLITTABLE_SENTENCE).toBe(2);
  });

  it("30 句 × 50 字 = 1500 字分布 3 个节（同章）→ 750 + 750 且跨节", () => {
    const fixture = buildChunkFixture([
      headingNode("ch1", "chapter", "第一章", [
        headingNode("s1", "section", "第一节", [paragraphNode("s1-p1", cnSentences(10, 50, "甲"))]),
        headingNode("s2", "section", "第二节", [paragraphNode("s2-p1", cnSentences(10, 50, "乙"))]),
        headingNode("s3", "section", "第三节", [paragraphNode("s3-p1", cnSentences(10, 50, "丙"))]),
      ]),
    ]);
    const result = runFixture(fixture);
    expect(charCounts(result)).toEqual([750, 750]);
    for (const chunk of result.chunks) {
      expect(chunk.chapterBoundaryNodeId).toBe("ch1");
    }
    expect(chunkAt(result, 0).startParagraphId).toBe("s1-p1");
    expect(chunkAt(result, 0).endParagraphId).toBe("s2-p1");
    expect(chunkAt(result, 1).startParagraphId).toBe("s2-p1");
    expect(chunkAt(result, 1).endParagraphId).toBe("s3-p1");
    expect(chunkAt(result, 0).coveredNodeIds).toEqual(["ch1", "s1", "s1-p1", "s2", "s2-p1"]);
    expect(chunkAt(result, 1).coveredNodeIds).toEqual(["ch1", "s2", "s2-p1", "s3", "s3-p1"]);
    for (const chunk of result.chunks) {
      expect(chunk.text).not.toContain("第一章");
      expect(chunk.text).not.toContain("第一节");
    }
  });

  it("平局夹具黄金断言：801 / 821 / 1300 按切分点字典序更早", () => {
    const sentences267 = [cnSentence(267, "甲"), cnSentence(267, "乙"), cnSentence(267, "丙")];
    const r801 = runFixture(singleChapterFixture([sentences267.join("")]));
    expect(charCounts(r801)).toEqual([267, 534]);
    expect(chunkAt(r801, 0).text).toBe(sentences267[0]);
    expect(chunkAt(r801, 1).text).toBe(`${sentences267[1]}${sentences267[2]}`);

    const sentences821 = [cnSentence(400, "甲"), cnSentence(21, "乙"), cnSentence(400, "丙")];
    const r821 = runFixture(singleChapterFixture([sentences821.join("")]));
    expect(charCounts(r821)).toEqual([400, 421]);
    expect(chunkAt(r821, 0).text).toBe(sentences821[0]);
    expect(chunkAt(r821, 1).text).toBe(`${sentences821[1]}${sentences821[2]}`);

    const sentences1300Tie = [
      cnSentence(500, "甲"),
      cnSentence(300, "乙"),
      cnSentence(300, "丙"),
      cnSentence(200, "丁"),
    ];
    const r1300Tie = runFixture(singleChapterFixture([sentences1300Tie.join("")]));
    expect(charCounts(r1300Tie)).toEqual([500, 800]);
    expect(chunkAt(r1300Tie, 0).text).toBe(sentences1300Tie[0]);
    expect(chunkAt(r1300Tie, 1).text).toBe(
      `${sentences1300Tie[1]}${sentences1300Tie[2]}${sentences1300Tie[3]}`,
    );
  });
});

// ---------------------------------------------------------------------------
// AC-05 超长句拆分
// ---------------------------------------------------------------------------

describe("AC-05 超长句拆分", () => {
  it("2000 字带逗号中文长句 → 在逗号处断句，每片段 ≤ 800 且标记 oversizedSplit", () => {
    const text = `${"甲".repeat(199)}，`.repeat(10);
    const fixture = singleChapterFixture([text]);
    const result = runFixture(fixture);
    expect(charCounts(result)).toEqual([800, 800, 400]);
    expect(result.chunks.map((chunk) => chunk.oversizedSplit)).toEqual([true, true, true]);
    expect(chunkAt(result, 2).shortChunkReason).toBe("OVERSIZED_SENTENCE_SPLIT");
    expect(result.stats.oversizedSplitChunkCount).toBe(3);
    expect(result.stats.belowMinByReason.OVERSIZED_SENTENCE_SPLIT).toBe(1);
    expect(result.chunks.map((chunk) => chunk.text).join("")).toBe(text);
    expect(visibleCharCount(text)).toBe(2000);
  });

  it("1800 字英文空格长串 → 在空白处断句，每片段 ≤ 800", () => {
    const text = "word ".repeat(450);
    const fixture = singleChapterFixture([text]);
    const result = runFixture(fixture);
    expect(charCounts(result)).toEqual([800, 800, 200]);
    expect(result.chunks.map((chunk) => chunk.oversizedSplit)).toEqual([true, true, true]);
    expect(chunkAt(result, 0).text.endsWith(" ")).toBe(false);
    expect(result.chunks.map((chunk) => chunk.text).join(" ")).toBe(text.trimEnd());
  });

  it("1700 字无标点中文长串 → 第 800 可见字符硬切（800 + 800 + 100），无丢字", () => {
    const text = "甲".repeat(1700);
    const fixture = singleChapterFixture([text]);
    const result = runFixture(fixture);
    expect(charCounts(result)).toEqual([800, 800, 100]);
    expect(result.chunks.map((chunk) => chunk.text).join("")).toBe(text);
    expect(result.chunks.map((chunk) => chunk.oversizedSplit)).toEqual([true, true, true]);
  });

  it("800 边界附近含 emoji 的长句：切点不拆代理对 / 字素簇，重建逐字符一致", () => {
    const text = `${"甲".repeat(799)}😀${"乙".repeat(100)}。`;
    const fixture = singleChapterFixture([text]);
    const result = runFixture(fixture);
    expect(charCounts(result)).toEqual([800, 101]);
    expect(chunkAt(result, 0).text).toBe(`${"甲".repeat(799)}😀`);
    expect(chunkAt(result, 1).text).toBe(`${"乙".repeat(100)}。`);
    expect(result.chunks.map((chunk) => chunk.text).join("")).toBe(text);
    expect(chunkAt(result, 0).shortChunkReason).toBeNull();
    expect(chunkAt(result, 1).shortChunkReason).toBe("OVERSIZED_SENTENCE_SPLIT");
    // 重复运行结果一致
    const again = expectOk(fixture.input);
    expect(canonicalJson(again)).toBe(canonicalJson(result));
  });

  it("D4：maxChars=1..3 且正文含 ZWJ 家庭 emoji → UNSPLITTABLE_GRAPHEME（retryable=false）", () => {
    const family = "👨‍👩‍👧‍👦";
    const fixture = singleChapterFixture([`${family}。`]);
    for (const maxChars of [1, 2, 3]) {
      const error = expectErr(fixture.input, { minChars: 1, maxChars, overlapChars: 0 });
      expect(error.code).toBe("CHUNK_INPUT_INVALID");
      expect(error.detail?.reasonCode).toBe("UNSPLITTABLE_GRAPHEME");
      expect(error.retryable).toBe(false);
      expect(error.guidance).toContain("maxChars");
      expect(JSON.stringify(error)).not.toContain(family);
    }
  });
});

// ---------------------------------------------------------------------------
// AC-06 稳定编号
// ---------------------------------------------------------------------------

describe("AC-06 稳定片段编号", () => {
  it("同一输入重复运行 / JSON 往返后结果逐字节一致；编号正则、唯一、不含明文正文", () => {
    const text = "The quick brown fox jumps over the lazy dog. 第二句说明结构感知切分。";
    const fixture = singleChapterFixture([text]);
    const first = runFixture(fixture);
    const second = expectOk(cloneJson(fixture.input));
    expect(canonicalJson(second)).toBe(canonicalJson(first));
    const ids = first.chunks.map((chunk) => chunk.chunkId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const chunk of first.chunks) {
      expect(chunk.chunkId).toMatch(/^chk_[0-9a-f]{16}(?:_[0-9]+)?$/);
      expect(chunk.text.length).toBeGreaterThanOrEqual(8);
      expect(chunk.chunkId).not.toContain(chunk.text.slice(0, 8));
    }
  });

  it("修改第二章后重切：第一章全部 chunkId 不变", () => {
    const chapter1 = [cnSentences(8, 50, "甲")];
    const fixtureA = buildChunkFixture([
      chapterWithParagraphs("ch1", "第一章", chapter1),
      chapterWithParagraphs("ch2", "第二章", [cnSentences(8, 50, "乙")]),
    ]);
    const fixtureB = buildChunkFixture([
      chapterWithParagraphs("ch1", "第一章", chapter1),
      chapterWithParagraphs("ch2", "第二章", [cnSentences(12, 50, "丙")]),
    ]);
    const resultA = runFixture(fixtureA);
    const resultB = runFixture(fixtureB);
    const idsA = resultA.chunks
      .filter((chunk) => chunk.chapterBoundaryNodeId === "ch1")
      .map((chunk) => chunk.chunkId);
    const idsB = resultB.chunks
      .filter((chunk) => chunk.chapterBoundaryNodeId === "ch1")
      .map((chunk) => chunk.chunkId);
    expect(idsA).toEqual(idsB);
    expect(idsA).toHaveLength(1);
  });

  it("第一章开头插入 50 字后重切：未受影响尾段 chunkId 不变（偏移不入哈希）", () => {
    const baseText = `${cnSentence(400, "甲")}${cnSentence(400, "乙")}${cnSentence(400, "丙")}`;
    const prepended = `${cnSentence(50, "丁")}${baseText}`;
    const fixtureA = singleChapterFixture([baseText]);
    const fixtureB = singleChapterFixture([prepended]);
    const resultA = runFixture(fixtureA);
    const resultB = runFixture(fixtureB);
    expect(charCounts(resultA)).toEqual([400, 800]);
    expect(charCounts(resultB)).toEqual([450, 800]);
    expect(chunkAt(resultA, 1).text).toBe(chunkAt(resultB, 1).text);
    expect(chunkAt(resultB, 1).chunkId).toBe(chunkAt(resultA, 1).chunkId);
    expect(chunkAt(resultB, 1).charStart).toBe(chunkAt(resultA, 1).charStart + 50);
    expect(chunkAt(resultB, 0).chunkId).not.toBe(chunkAt(resultA, 0).chunkId);
  });

  it("正文变化或所属边界变化 → chunkId 变化", () => {
    const textA = cnSentences(8, 50, "甲");
    const textB = cnSentences(8, 50, "乙");
    const a = runFixture(buildChunkFixture([chapterWithParagraphs("ch1", "第一章", [textA])]));
    const b = runFixture(buildChunkFixture([chapterWithParagraphs("ch1", "第一章", [textB])]));
    expect(chunkAt(a, 0).chunkId).not.toBe(chunkAt(b, 0).chunkId);

    const sameText = cnSentences(8, 50, "甲");
    const underCh1 = runFixture(
      buildChunkFixture([
        chapterWithParagraphs("ch1", "第一章", [sameText]),
        chapterWithParagraphs("ch2", "第二章", [cnSentences(8, 50, "乙")]),
      ]),
    );
    const underCh2 = runFixture(
      buildChunkFixture([
        chapterWithParagraphs("ch1", "第一章", [cnSentences(8, 50, "乙")]),
        chapterWithParagraphs("ch2", "第二章", [sameText]),
      ]),
    );
    const idCh1 = underCh1.chunks.find((chunk) => chunk.chapterBoundaryNodeId === "ch1")?.chunkId;
    const idCh2 = underCh2.chunks.find((chunk) => chunk.chapterBoundaryNodeId === "ch2")?.chunkId;
    expect(idCh1).not.toBe(idCh2);
  });

  it("同章重复正文按出现顺序生成不同编号且重复运行稳定", () => {
    const identicalParagraph = `${"甲".repeat(799)}。`; // 单句 800 字
    const fixture = singleChapterFixture([identicalParagraph, identicalParagraph]);
    const result = runFixture(fixture);
    expect(result.chunks).toHaveLength(2);
    expect(chunkAt(result, 0).text).toBe(identicalParagraph);
    expect(chunkAt(result, 1).text).toBe(identicalParagraph);
    expect(chunkAt(result, 0).chunkId).not.toBe(chunkAt(result, 1).chunkId);
    expect(chunkAt(result, 0).chunkId).toBe(
      computeChunkIdBase({
        handoutVersionId: fixture.handoutVersionId,
        boundary: "node:ch1",
        text: identicalParagraph,
        occurrence: 1,
      }),
    );
    expect(chunkAt(result, 1).chunkId).toBe(
      computeChunkIdBase({
        handoutVersionId: fixture.handoutVersionId,
        boundary: "node:ch1",
        text: identicalParagraph,
        occurrence: 2,
      }),
    );
    const again = expectOk(fixture.input);
    expect(canonicalJson(again)).toBe(canonicalJson(result));
  });

  it("unattached 跨全部 run 连续计数 occurrence；不同讲义版本编号不同", () => {
    const sharedText = cnSentences(8, 50, "前");
    const fixture = buildChunkFixture([
      paragraphNode("p-pre", sharedText),
      chapterWithParagraphs("ch1", "第一章", [cnSentences(8, 50, "章")]),
      paragraphNode("p-post", sharedText),
    ]);
    const result = runFixture(fixture);
    expect(chunkAt(result, 0).text).toBe(sharedText);
    expect(chunkAt(result, 2).text).toBe(sharedText);
    expect(chunkAt(result, 0).chunkId).toBe(
      computeChunkIdBase({
        handoutVersionId: fixture.handoutVersionId,
        boundary: "unattached",
        text: sharedText,
        occurrence: 1,
      }),
    );
    expect(chunkAt(result, 2).chunkId).toBe(
      computeChunkIdBase({
        handoutVersionId: fixture.handoutVersionId,
        boundary: "unattached",
        text: sharedText,
        occurrence: 2,
      }),
    );
    expect(chunkAt(result, 0).chunkId).not.toBe(chunkAt(result, 2).chunkId);

    const otherVersion = runFixture(
      buildChunkFixture([paragraphNode("p-pre", sharedText)], {
        handoutVersionId: "hv-other-version",
      }),
    );
    expect(chunkAt(otherVersion, 0).chunkId).not.toBe(chunkAt(result, 0).chunkId);
  });
});

// ---------------------------------------------------------------------------
// AC-07 / AC-08 区间与页码
// ---------------------------------------------------------------------------

describe("AC-07 字符区间与正文一致", () => {
  it("混合字符（全角空格 / emoji / 中英混排 / 小数点）+ 空白段落：不产纯空白片段、可反查段落", () => {
    const text = "  第一句😀。　第二句 3.14，第三段文字！  ";
    const fixture = buildChunkFixture([
      headingNode("ch1", "chapter", "第一章", [
        paragraphNode("p1", text),
        paragraphNode("p2", "   "),
        paragraphNode("p3", "收尾。"),
      ]),
    ]);
    const result = runFixture(fixture);
    const chunk = chunkAt(result, 0);
    expect(chunk.startParagraphId).toBe("p1");
    expect(chunk.endParagraphId).toBe("p3");
    expect(chunk.coveredNodeIds).toEqual(["ch1", "p1", "p2", "p3"]);
    expect(chunk.text.startsWith(" ")).toBe(false);
    expect(chunk.text.endsWith(" ")).toBe(false);
    expect(chunk.charCount).toBe(visibleCharCount(text) + 3);
    expect(
      sliceByCodePoint(
        fixture.paragraphSequence.normalizedBodyText,
        chunk.charStart,
        chunk.charEnd,
      ),
    ).toBe(chunk.text);
  });

  it("标题文字不出现在片段正文中，仅出现在结构元数据", () => {
    const fixture = buildChunkFixture([
      headingNode("ch1", "chapter", "唯一章节标题XYZ", [
        headingNode("s1", "section", "唯一小节标题ABC", [
          paragraphNode("p1", cnSentences(8, 50, "甲")),
        ]),
      ]),
    ]);
    const result = runFixture(fixture);
    for (const chunk of result.chunks) {
      expect(chunk.text).not.toContain("唯一章节标题XYZ");
      expect(chunk.text).not.toContain("唯一小节标题ABC");
    }
    expect(chunkAt(result, 0).startPath[0]?.title).toBe("唯一章节标题XYZ");
  });
});

describe("AC-08 页码定位与跨页映射", () => {
  it("跨页片段 pageStart / pageEnd 与 pageSpans 可映射到正确页码", () => {
    const text = `${cnSentence(400, "甲")}${cnSentence(400, "乙")}${cnSentence(400, "丙")}`;
    const fixture = buildChunkFixture([
      headingNode("ch1", "chapter", "第一章", [
        paragraphNode("p1", text, {
          pageRuns: [
            { page: 2, start: 0, end: 100 },
            { page: 3, start: 100, end: 500 },
            { page: 4, start: 500, end: 1200 },
          ],
        }),
      ]),
    ]);
    const result = runFixture(fixture);
    expect(charCounts(result)).toEqual([400, 800]);
    const first = chunkAt(result, 0);
    expect(first.pageStatus).toBe("available");
    expect(first.pageStart).toBe(2);
    expect(first.pageEnd).toBe(3);
    expect(first.pageSpans).toEqual([
      { page: 2, charStart: 0, charEnd: 100 },
      { page: 3, charStart: 100, charEnd: 400 },
    ]);

    const second = chunkAt(result, 1);
    expect(second.pageStart).toBe(3);
    expect(second.pageEnd).toBe(4);
    expect(second.pageSpans).toEqual([
      { page: 3, charStart: 0, charEnd: 100 },
      { page: 4, charStart: 100, charEnd: 800 },
    ]);
    // 片段内第 4 页子区间任意字符可映射到第 4 页
    const span = second.pageSpans?.find((item) => item.page === 4);
    expect(span).toBeDefined();
    expect(span?.charStart ?? -1).toBeLessThanOrEqual(150);
    expect(span?.charEnd ?? -1).toBeGreaterThan(150);
    expect(codePointLength(second.text)).toBe(800);
  });

  it("跨段落合并标签的换行符归属前一段所在页", () => {
    const fixture = buildChunkFixture([
      headingNode("ch1", "chapter", "第一章", [
        paragraphNode("p1", cnSentences(8, 50, "甲"), { page: 1 }),
        paragraphNode("p2", cnSentences(8, 50, "乙"), { page: 2 }),
      ]),
    ]);
    const result = runFixture(fixture);
    expect(charCounts(result)).toEqual([800]);
    const chunk = chunkAt(result, 0);
    expect(chunk.pageStart).toBe(1);
    expect(chunk.pageEnd).toBe(2);
    expect(chunk.pageSpans).toEqual([
      { page: 1, charStart: 0, charEnd: 401 },
      { page: 2, charStart: 401, charEnd: 801 },
    ]);
  });

  it("单页片段 pageStart === pageEnd，pageSpans 为单一段覆盖整个正文", () => {
    const fixture = singleChapterFixture([cnSentences(8, 50, "甲")]);
    const result = runFixture(fixture);
    const chunk = chunkAt(result, 0);
    expect(chunk.pageStart).toBe(1);
    expect(chunk.pageEnd).toBe(1);
    expect(chunk.pageSpans).toEqual([{ page: 1, charStart: 0, charEnd: 400 }]);
  });

  it("段落 pageSegments = null → 片段 unavailable + PAGE_INFO_UNAVAILABLE，不编造页码", () => {
    const fixture = buildChunkFixture([
      headingNode("ch1", "chapter", "第一章", [
        paragraphNode("p1", cnSentences(8, 50, "甲"), { pageRuns: null }),
      ]),
    ]);
    const result = runFixture(fixture);
    const chunk = chunkAt(result, 0);
    expect(chunk.pageStatus).toBe("unavailable");
    expect(chunk.pageStart).toBeNull();
    expect(chunk.pageEnd).toBeNull();
    expect(chunk.pageSpans).toBeNull();
    expect(chunk.pageUnavailableReason).toBe("PAGE_INFO_UNAVAILABLE");
  });
});

// ---------------------------------------------------------------------------
// AC-09 指针链
// ---------------------------------------------------------------------------

describe("AC-09 前后片段指针完整性", () => {
  it("第一章 2 片段 + 空章 + 第二章 1 片段：单链遍历、跨章相连、重切重算", () => {
    const fixture = buildChunkFixture([
      chapterWithParagraphs("ch1", "第一章", [cnSentences(32, 50, "甲")]),
      headingNode("ch-empty", "chapter", "空章", []),
      chapterWithParagraphs("ch2", "第二章", [cnSentences(8, 50, "乙")]),
    ]);
    const result = runFixture(fixture);
    expect(result.chunks).toHaveLength(3);
    const visited: string[] = [];
    let current: Chunk | undefined = result.chunks[0];
    const byId = new Map(result.chunks.map((chunk) => [chunk.chunkId, chunk]));
    while (current !== undefined) {
      visited.push(current.chunkId);
      expect(current.nextChunkId === null || byId.has(current.nextChunkId)).toBe(true);
      current = current.nextChunkId === null ? undefined : byId.get(current.nextChunkId);
    }
    expect(visited).toEqual(result.chunks.map((chunk) => chunk.chunkId));
    expect(new Set(visited).size).toBe(3);
    expect(chunkAt(result, 0).prevChunkId).toBeNull();
    expect(chunkAt(result, 2).nextChunkId).toBeNull();
    expect(chunkAt(result, 1).nextChunkId).toBe(chunkAt(result, 2).chunkId);
    expect(chunkAt(result, 2).prevChunkId).toBe(chunkAt(result, 1).chunkId);
    expect(result.stats.emptyChapterCount).toBe(1);

    const again = runFixture(fixture);
    expect(canonicalJson(again)).toBe(canonicalJson(result));
  });
});

// ---------------------------------------------------------------------------
// AC-11 空数据与无正文
// ---------------------------------------------------------------------------

describe("AC-11 空节点、纯空白与无正文讲义", () => {
  it("空段落序列 / 空树 → 成功 0 片段 + NO_BODY_TEXT，stats 全 0", () => {
    const fixture = buildChunkFixture([]);
    const result = expectOk(fixture.input);
    assertChunkInvariants(fixture, result);
    expect(result.chunks).toEqual([]);
    expect(result.notice).toEqual({
      code: "NO_BODY_TEXT",
      message: NO_BODY_TEXT_MESSAGE,
    });
    expect(result.stats).toEqual({
      chunkCount: 0,
      inBudgetCount: 0,
      belowMinCount: 0,
      belowMinByReason: {
        SHORT_CHAPTER: 0,
        UNSPLITTABLE_SENTENCE: 0,
        OVERSIZED_SENTENCE_SPLIT: 0,
      },
      oversizedSplitChunkCount: 0,
      emptyChapterCount: 0,
      aboveMaxCount: 0,
    });
    expect(result.binding.normalizedBodyDigest).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("仅空白段落（全空白段落序列）→ 成功 0 片段 + NO_BODY_TEXT，stats 全 0", () => {
    const fixture = buildChunkFixture([
      headingNode("ch1", "chapter", "空章", [paragraphNode("p1", "  　\t ")]),
    ]);
    const result = expectOk(fixture.input);
    assertChunkInvariants(fixture, result);
    expect(result.chunks).toEqual([]);
    expect(result.notice?.code).toBe("NO_BODY_TEXT");
    expect(result.stats.chunkCount).toBe(0);
    expect(result.stats.emptyChapterCount).toBe(0);
  });

  it("空树缺必要字段（如 rootId / totalPages / pageIndexKind）仍返回 MISSING_FIELD", () => {
    const empty = buildChunkFixture([]);
    const withoutRootId = cloneJson(empty.input) as Record<string, unknown>;
    const tree = withoutRootId.structureTree as Record<string, unknown>;
    delete tree.rootId;
    expect(expectErr(withoutRootId).code).toBe("CHUNK_INPUT_INVALID");
    expect(expectErr(withoutRootId).detail?.reasonCode).toBe("MISSING_FIELD");

    const withoutTotalPages = cloneJson(empty.input) as Record<string, unknown>;
    const tree2 = withoutTotalPages.structureTree as Record<string, unknown>;
    delete tree2.totalPages;
    expect(expectErr(withoutTotalPages).detail?.reasonCode).toBe("MISSING_FIELD");

    const withoutPageKind = cloneJson(empty.input) as Record<string, unknown>;
    const tree3 = withoutPageKind.structureTree as Record<string, unknown>;
    delete tree3.pageIndexKind;
    expect(expectErr(withoutPageKind).detail?.reasonCode).toBe("MISSING_FIELD");
  });
});
