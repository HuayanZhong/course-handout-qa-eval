import { fixedLengthChunkingResultSchema } from "@handout/contracts";
import { describe, expect, it } from "vitest";

import {
  canonicalJson,
  chunkHandout,
  codePointLength,
  graphemeBoundariesFromCodes,
  sliceByCodePoint,
  splitFixedLength,
  toCodePointValues,
  visibleCharCount,
} from "../../src/index.ts";
import { buildChunkFixture, headingNode, paragraphNode } from "../fixtures/chunk/builder.ts";

const FCHK_ID_REGEX = /^fchk_[0-9a-f]{16}(?:_[0-9]+)?$/;

function asciiText(length: number, offset = 0): string {
  return Array.from({ length }, (_, index) =>
    String.fromCharCode(97 + ((index + offset) % 26)),
  ).join("");
}

function buildSingleParagraph(text: string, page = 1) {
  const fixture = buildChunkFixture([
    headingNode("ch1", "chapter", "第一章", [paragraphNode("p1", text, { page })]),
  ]);
  return fixture.paragraphSequence;
}

function assertCoverage(
  chunks: readonly { charStart: number; charEnd: number }[],
  totalCodePoints: number,
): void {
  let coveredUntil = 0;
  for (const chunk of chunks) {
    expect(chunk.charStart).toBeLessThanOrEqual(coveredUntil);
    expect(chunk.charEnd).toBeGreaterThan(chunk.charStart);
    coveredUntil = Math.max(coveredUntil, chunk.charEnd);
  }
  expect(coveredUntil).toBe(totalCodePoints);
}

describe("固定长度基线切分 baseline-fixed-v1（AC-08 / AC-26 / AC-27）", () => {
  it("三档 500 / 800 / 1000：窗口、重叠 100、末片可短、覆盖连续无丢字", () => {
    const body = asciiText(2600);
    const sequence = buildSingleParagraph(body);
    expect(sequence.normalizedBodyText).toBe(body);

    const expectations: Record<number, { count: number; starts: number[]; ends: number[] }> = {
      500: {
        count: 7,
        starts: [0, 400, 800, 1200, 1600, 2000, 2400],
        ends: [500, 900, 1300, 1700, 2100, 2500, 2600],
      },
      800: { count: 4, starts: [0, 700, 1400, 2100], ends: [800, 1500, 2200, 2600] },
      1000: { count: 3, starts: [0, 900, 1800], ends: [1000, 1900, 2600] },
    };

    for (const chunkSize of [500, 800, 1000] as const) {
      const result = splitFixedLength({
        handoutVersionId: "hv-fixed-1",
        normalizedBodyText: body,
        paragraphs: sequence.paragraphs,
        chunkSize,
      });
      const expected = expectations[chunkSize];
      if (expected === undefined) {
        throw new Error(`missing expectation for chunkSize ${String(chunkSize)}`);
      }
      expect(result.algorithmVersion).toBe("baseline-fixed-v1");
      expect(result.overlapChars).toBe(100);
      expect(result.chunkSize).toBe(chunkSize);
      expect(result.chunks).toHaveLength(expected.count);
      expect(result.chunks.map((chunk) => chunk.charStart)).toEqual(expected.starts);
      expect(result.chunks.map((chunk) => chunk.charEnd)).toEqual(expected.ends);

      result.chunks.forEach((chunk, index) => {
        expect(chunk.orderIndex).toBe(index + 1);
        expect(chunk.text).toBe(sliceByCodePoint(body, chunk.charStart, chunk.charEnd));
        expect(chunk.charCount).toBe(visibleCharCount(chunk.text));
        expect(chunk.chapterBoundaryKind).toBe("unattached");
        expect(chunk.chunkId).toMatch(FCHK_ID_REGEX);
        expect(chunk.prevChunkId).toBe(
          index === 0 ? null : (result.chunks[index - 1]?.chunkId ?? null),
        );
        expect(chunk.nextChunkId).toBe(
          index === result.chunks.length - 1 ? null : (result.chunks[index + 1]?.chunkId ?? null),
        );
      });
      // 非末片：可见字符数不超过窗口；与下一片重叠 100 可见字符（纯 ASCII 场景，边界在每个码点）
      const nonLastChunks = result.chunks.slice(0, -1);
      expect(nonLastChunks.every((chunk) => chunk.charCount <= chunkSize)).toBe(true);
      const overlapDeltas = result.chunks.slice(1).map((next, offset) => {
        const previous = result.chunks[offset];
        if (previous === undefined) {
          throw new Error("missing previous chunk");
        }
        return next.charStart - (previous.charEnd - 100);
      });
      expect(overlapDeltas.every((delta) => delta === 0)).toBe(true);
      const overlapVisibleCounts = result.chunks.slice(1).map((next, offset) => {
        const previous = result.chunks[offset];
        if (previous === undefined) {
          throw new Error("missing previous chunk");
        }
        return visibleCharCount(body.slice(next.charStart, previous.charEnd));
      });
      expect(overlapVisibleCounts.every((count) => count === 100)).toBe(true);
      // 末片可短
      const last = result.chunks.at(-1);
      if (last === undefined) {
        throw new Error("expected at least one chunk");
      }
      expect(last.charCount).toBeLessThanOrEqual(chunkSize);
      expect(last.nextChunkId).toBeNull();
      assertCoverage(result.chunks, codePointLength(body));
      // 输出形状与契约 strict schema 严格一致（无多余字段）
      expect(fixedLengthChunkingResultSchema.parse(result)).toEqual(result);

      // 重复运行逐字节一致
      const again = splitFixedLength({
        handoutVersionId: "hv-fixed-1",
        normalizedBodyText: body,
        paragraphs: sequence.paragraphs,
        chunkSize,
      });
      expect(canonicalJson(again)).toBe(canonicalJson(result));
    }
  });

  it("短文本 / 末片短：不足一窗时单片；520 字两片且末片 120", () => {
    const shortSequence = buildSingleParagraph(asciiText(300));
    const shortResult = splitFixedLength({
      handoutVersionId: "hv-short",
      normalizedBodyText: shortSequence.normalizedBodyText,
      paragraphs: shortSequence.paragraphs,
      chunkSize: 500,
    });
    expect(shortResult.chunks).toHaveLength(1);
    expect(shortResult.chunks[0]?.charCount).toBe(300);

    const body = asciiText(520);
    const sequence = buildSingleParagraph(body);
    const result = splitFixedLength({
      handoutVersionId: "hv-last-short",
      normalizedBodyText: body,
      paragraphs: sequence.paragraphs,
      chunkSize: 500,
    });
    expect(result.chunks.map((chunk) => [chunk.charStart, chunk.charEnd])).toEqual([
      [0, 500],
      [400, 520],
    ]);
    expect(result.chunks[1]?.charCount).toBe(120);
  });

  it("字素簇边界回退：组合字符簇不被拆开、UTF-16 代理对按码点切分", () => {
    // "abc" + ("e" + U+0301) × 260：码点 523；第 500 个可见码点落在组合簇中间 → 回退到簇起点 499。
    const combiningBody = `abc${"é".repeat(260)}`;
    const combiningSequence = buildSingleParagraph(combiningBody);
    const boundaries = graphemeBoundariesFromCodes(toCodePointValues(combiningBody));
    const combined = splitFixedLength({
      handoutVersionId: "hv-grapheme",
      normalizedBodyText: combiningBody,
      paragraphs: combiningSequence.paragraphs,
      chunkSize: 500,
    });
    expect(combined.chunks.map((chunk) => [chunk.charStart, chunk.charEnd])).toEqual([
      [0, 499],
      [399, 523],
    ]);
    expect(boundaries).toContain(499);
    expect(boundaries).toContain(399);
    for (const chunk of combined.chunks) {
      expect(chunk.text).toBe(sliceByCodePoint(combiningBody, chunk.charStart, chunk.charEnd));
      expect(boundaries).toContain(chunk.charEnd);
    }
    assertCoverage(combined.chunks, codePointLength(combiningBody));

    // 代理对：每个 😀 计 1 码点（UTF-16 长度 2）；切分不拆代理对。
    const emojiBody = "😀".repeat(1200);
    const emojiSequence = buildSingleParagraph(emojiBody);
    const emojiResult = splitFixedLength({
      handoutVersionId: "hv-emoji",
      normalizedBodyText: emojiBody,
      paragraphs: emojiSequence.paragraphs,
      chunkSize: 500,
    });
    expect(emojiResult.chunks.map((chunk) => [chunk.charStart, chunk.charEnd])).toEqual([
      [0, 500],
      [400, 900],
      [800, 1200],
    ]);
    for (const chunk of emojiResult.chunks) {
      expect(chunk.text).toBe("😀".repeat(chunk.charEnd - chunk.charStart));
      expect(chunk.charCount).toBe(chunk.charEnd - chunk.charStart);
    }
  });

  it("超长单字素簇独占一片并前进（不丢字、不死循环）", () => {
    const oversizedCluster = `👨${"‍👩".repeat(300)}`; // 601 码点，单字素簇（ZWJ 连续吸收）
    const body = `${oversizedCluster}${"z".repeat(100)}`;
    const sequence = buildSingleParagraph(body);
    const boundaries = graphemeBoundariesFromCodes(toCodePointValues(oversizedCluster));
    expect(boundaries).toEqual([0, 601]);

    const result = splitFixedLength({
      handoutVersionId: "hv-cluster",
      normalizedBodyText: body,
      paragraphs: sequence.paragraphs,
      chunkSize: 500,
    });
    expect(result.chunks[0]).toMatchObject({
      charStart: 0,
      charEnd: 601,
      charCount: 601,
    });
    expect(result.chunks[0]?.text).toBe(oversizedCluster);
    expect(result.chunks[1]).toMatchObject({
      charStart: 601,
      charEnd: 701,
      charCount: 100,
    });
    assertCoverage(result.chunks, codePointLength(body));
  });

  it("空白不计入可见窗口；全空白文本产生单一片", () => {
    const spaced = "a ".repeat(300); // 600 码点 / 300 可见字符
    const sequence = buildSingleParagraph(spaced);
    const result = splitFixedLength({
      handoutVersionId: "hv-space",
      normalizedBodyText: spaced,
      paragraphs: sequence.paragraphs,
      chunkSize: 500,
    });
    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0]?.text).toBe(spaced);
    expect(result.chunks[0]?.charCount).toBe(300);

    const blank = "    ";
    const blankSequence = buildSingleParagraph(blank);
    const blankResult = splitFixedLength({
      handoutVersionId: "hv-blank",
      normalizedBodyText: blank,
      paragraphs: blankSequence.paragraphs,
      chunkSize: 500,
    });
    // 全空白正文无可见内容（契约 charCount >= 1）→ 空片段集
    expect(blankResult.chunks).toEqual([]);
  });

  it("前导纯空白窗口并入后一片，保证每片 charCount >= 1 且与契约 schema 一致", () => {
    const oversizedCluster = `👨${"‍👩".repeat(300)}`; // 601 码点，单字素簇
    const body = `${" ".repeat(10)}${oversizedCluster}${"z".repeat(100)}`;
    const sequence = buildSingleParagraph(body);
    const result = splitFixedLength({
      handoutVersionId: "hv-leading-ws",
      normalizedBodyText: body,
      paragraphs: sequence.paragraphs,
      chunkSize: 500,
    });
    expect(result.chunks.map((chunk) => [chunk.charStart, chunk.charEnd, chunk.charCount])).toEqual(
      [
        [0, 611, 601],
        [611, 711, 100],
      ],
    );
    expect(result.chunks[0]?.text).toBe(`${" ".repeat(10)}${oversizedCluster}`);
    assertCoverage(result.chunks, codePointLength(body));
    expect(fixedLengthChunkingResultSchema.parse(result)).toEqual(result);
  });

  it("可跨章（unattached）且页码复用 computePageSpans（跨段 / 跨页连续）", () => {
    const p1Text = asciiText(300, 0);
    const p2Text = asciiText(300, 3);
    const fixture = buildChunkFixture([
      headingNode("ch1", "chapter", "第一章", [paragraphNode("p1", p1Text, { page: 1 })]),
      headingNode("ch2", "chapter", "第二章", [paragraphNode("p2", p2Text, { page: 2 })]),
    ]);
    const sequence = fixture.paragraphSequence;
    const body = sequence.normalizedBodyText;
    expect(codePointLength(body)).toBe(601);

    const result = splitFixedLength({
      handoutVersionId: "hv-cross",
      normalizedBodyText: body,
      paragraphs: sequence.paragraphs,
      chunkSize: 500,
    });
    expect(result.chunks).toHaveLength(2);
    const first = result.chunks[0];
    const second = result.chunks[1];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (first === undefined || second === undefined) return;

    expect(first.chapterBoundaryKind).toBe("unattached");
    expect([first.charStart, first.charEnd]).toEqual([0, 501]);
    expect(first.pageStatus).toBe("available");
    expect(first.pageStart).toBe(1);
    expect(first.pageEnd).toBe(2);
    expect(first.pageSpans).toEqual([
      { page: 1, charStart: 0, charEnd: 301 },
      { page: 2, charStart: 301, charEnd: 501 },
    ]);

    expect([second.charStart, second.charEnd]).toEqual([401, 601]);
    expect(second.pageStatus).toBe("available");
    expect(second.pageStart).toBe(2);
    expect(second.pageEnd).toBe(2);
    expect(second.pageSpans).toEqual([{ page: 2, charStart: 0, charEnd: 200 }]);
    expect(fixedLengthChunkingResultSchema.parse(result)).toEqual(result);
  });

  it("段落无页码信息 → pageStatus=unavailable 且 PAGE_INFO_UNAVAILABLE", () => {
    const fixture = buildChunkFixture([
      headingNode("ch1", "chapter", "第一章", [
        paragraphNode("p1", asciiText(600), { pageRuns: null }),
      ]),
    ]);
    const sequence = fixture.paragraphSequence;
    const result = splitFixedLength({
      handoutVersionId: "hv-nopage",
      normalizedBodyText: sequence.normalizedBodyText,
      paragraphs: sequence.paragraphs,
      chunkSize: 500,
    });
    expect(result.chunks.length).toBeGreaterThan(0);
    for (const chunk of result.chunks) {
      expect(chunk.pageStatus).toBe("unavailable");
      expect(chunk.pageStart).toBeNull();
      expect(chunk.pageEnd).toBeNull();
      expect(chunk.pageSpans).toBeNull();
      expect(chunk.pageUnavailableReason).toBe("PAGE_INFO_UNAVAILABLE");
    }
  });

  it("fchk_ 独立编号域：与结构感知 chk_ 可区分；编号随 chunkSize 变化", () => {
    const fixture = buildChunkFixture(
      [headingNode("ch1", "chapter", "第一章", [paragraphNode("p1", asciiText(900), { page: 1 })])],
      { handoutVersionId: "hv-domain" },
    );
    const sequence = fixture.paragraphSequence;

    const fixed500 = splitFixedLength({
      handoutVersionId: "hv-domain",
      normalizedBodyText: sequence.normalizedBodyText,
      paragraphs: sequence.paragraphs,
      chunkSize: 500,
    });
    const fixed800 = splitFixedLength({
      handoutVersionId: "hv-domain",
      normalizedBodyText: sequence.normalizedBodyText,
      paragraphs: sequence.paragraphs,
      chunkSize: 800,
    });
    for (const chunk of fixed500.chunks) {
      expect(chunk.chunkId).toMatch(FCHK_ID_REGEX);
      expect(chunk.chunkId.startsWith("fchk_")).toBe(true);
    }
    expect(new Set(fixed500.chunks.map((chunk) => chunk.chunkId)).size).toBe(
      fixed500.chunks.length,
    );
    expect(new Set(fixed800.chunks.map((chunk) => chunk.chunkId)).size).toBe(
      fixed800.chunks.length,
    );
    // 同 preimage 去掉 chunkSize/overlap 也会不同；这里验证不同参数编号域分离。
    expect(fixed500.chunks[0]?.chunkId).not.toBe(fixed800.chunks[0]?.chunkId);

    const structureResult = chunkHandout(fixture.input);
    if (!structureResult.ok) {
      throw new Error("expected structure-aware chunking to succeed");
    }
    expect(structureResult.result.binding.algorithmVersion).toBe("split-v1");
    expect(structureResult.result.chunks.every((chunk) => chunk.chunkId.startsWith("chk_"))).toBe(
      true,
    );
    // 结构感知与固定长度基线可区分（编号域不同；固定长度不产生短片段原因 / 节点边界）
    expect(fixed500.chunks.every((chunk) => chunk.chapterBoundaryKind === "unattached")).toBe(true);
    expect(
      structureResult.result.chunks.some((chunk) => chunk.chapterBoundaryKind === "node"),
    ).toBe(true);
  });

  it("fchk_ 编号黄金向量（冻结 preimage 字段与哈希）", () => {
    const body = asciiText(520);
    const sequence = buildSingleParagraph(body);
    const result500 = splitFixedLength({
      handoutVersionId: "hv-fixed-golden",
      normalizedBodyText: body,
      paragraphs: sequence.paragraphs,
      chunkSize: 500,
    });
    expect(
      result500.chunks.map((chunk) => ({
        chunkId: chunk.chunkId,
        charStart: chunk.charStart,
        charEnd: chunk.charEnd,
      })),
    ).toEqual([
      { chunkId: "fchk_ae14bdc7f1f6a432", charStart: 0, charEnd: 500 },
      { chunkId: "fchk_7531291c8a39b7e5", charStart: 400, charEnd: 520 },
    ]);

    const result800 = splitFixedLength({
      handoutVersionId: "hv-fixed-golden",
      normalizedBodyText: body,
      paragraphs: sequence.paragraphs,
      chunkSize: 800,
    });
    expect(result800.chunks.map((chunk) => chunk.chunkId)).toEqual(["fchk_7b609f3aab4030a9"]);
  });

  it("非法参数（chunkSize / overlapChars）被拒绝；空正文返回空片段", () => {
    const sequence = buildSingleParagraph(asciiText(100));
    expect(() =>
      splitFixedLength({
        handoutVersionId: "hv",
        normalizedBodyText: sequence.normalizedBodyText,
        paragraphs: sequence.paragraphs,
        chunkSize: 600 as unknown as 500,
      }),
    ).toThrow(RangeError);
    expect(() =>
      splitFixedLength({
        handoutVersionId: "hv",
        normalizedBodyText: sequence.normalizedBodyText,
        paragraphs: sequence.paragraphs,
        chunkSize: 500,
        overlapChars: 50,
      }),
    ).toThrow(RangeError);

    const empty = splitFixedLength({
      handoutVersionId: "hv",
      normalizedBodyText: "",
      paragraphs: [],
      chunkSize: 500,
    });
    expect(empty.chunks).toEqual([]);
  });
});
