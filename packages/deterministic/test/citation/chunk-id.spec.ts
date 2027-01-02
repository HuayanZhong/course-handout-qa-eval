import { CHUNK_ID_REGEX } from "@handout/contracts";
import { describe, expect, it } from "vitest";

import {
  assignChunkIds,
  chunkBoundaryKey,
  computeChunkIdBase,
  type ChunkIdSeed,
} from "../../src/citation/chunk-id.ts";

describe("chunkid-v1 稳定片段编号", () => {
  it("黄金预像与编号（Python hashlib 独立复算）", () => {
    expect(
      computeChunkIdBase({
        handoutVersionId: "hv-1",
        boundary: "node:ch-1",
        text: "第一句话。",
        occurrence: 1,
      }),
    ).toBe("chk_85b3571b72f50831");
    expect(
      computeChunkIdBase({
        handoutVersionId: "hv-1",
        boundary: "unattached",
        text: "第一句话。",
        occurrence: 1,
      }),
    ).toBe("chk_331e9dc3b54be038");
    expect(chunkBoundaryKey("node", "ch-1")).toBe("node:ch-1");
    expect(chunkBoundaryKey("unattached", "__unattached__")).toBe("unattached");
  });

  it("同边界同正文按出现顺序区分，重复运行完全一致", () => {
    const seeds: ChunkIdSeed[] = [
      {
        handoutVersionId: "hv-1",
        chapterBoundaryKind: "node",
        chapterBoundaryNodeId: "ch-1",
        text: "相同正文。",
      },
      {
        handoutVersionId: "hv-1",
        chapterBoundaryKind: "node",
        chapterBoundaryNodeId: "ch-1",
        text: "相同正文。",
      },
      {
        handoutVersionId: "hv-1",
        chapterBoundaryKind: "node",
        chapterBoundaryNodeId: "ch-2",
        text: "相同正文。",
      },
    ];
    const first = assignChunkIds(seeds);
    const second = assignChunkIds(seeds);
    expect(first).toEqual(second);
    expect(first[0]).not.toBe(first[1]);
    expect(first[0]).not.toBe(first[2]);
    expect(new Set(first).size).toBe(3);
    for (const id of first) {
      expect(id).toMatch(CHUNK_ID_REGEX);
    }
    // 同一正文在不同边界下编号不同。
    expect(first[0]).not.toBe(first[2]);
  });

  it("unattached 跨 run 连续计数 occurrence", () => {
    const runA: ChunkIdSeed[] = [
      {
        handoutVersionId: "hv-1",
        chapterBoundaryKind: "unattached",
        chapterBoundaryNodeId: "__unattached__",
        text: "前言段落。",
      },
    ];
    const twice: ChunkIdSeed[] = [...runA, ...runA];
    const ids = assignChunkIds(twice);
    expect(ids[0]).toBe(
      computeChunkIdBase({
        handoutVersionId: "hv-1",
        boundary: "unattached",
        text: "前言段落。",
        occurrence: 1,
      }),
    );
    expect(ids[1]).toBe(
      computeChunkIdBase({
        handoutVersionId: "hv-1",
        boundary: "unattached",
        text: "前言段落。",
        occurrence: 2,
      }),
    );
    expect(ids[0]).not.toBe(ids[1]);
  });

  it("occurrence 作用域含 handoutVersionId：跨版本种子不串计数", () => {
    const seedV1: ChunkIdSeed = {
      handoutVersionId: "hv-1",
      chapterBoundaryKind: "node",
      chapterBoundaryNodeId: "ch-1",
      text: "相同正文。",
    };
    const seedV2: ChunkIdSeed = { ...seedV1, handoutVersionId: "hv-2" };
    const mixed = assignChunkIds([seedV1, seedV2]);
    const solo = assignChunkIds([seedV2]);
    expect(mixed[1]).toBe(solo[0]);
    expect(mixed[1]).toBe(
      computeChunkIdBase({
        handoutVersionId: "hv-2",
        boundary: "node:ch-1",
        text: "相同正文。",
        occurrence: 1,
      }),
    );
  });

  it("编号不含明文正文子串，偏移不进入哈希输入", () => {
    const text = "课程讲义问答与评估。";
    const base = computeChunkIdBase({
      handoutVersionId: "hv-1",
      boundary: "node:ch-1",
      text,
      occurrence: 1,
    });
    expect(base).toMatch(CHUNK_ID_REGEX);
    expect(base).not.toContain("课程");
    expect(base.length).toBe(20);
  });
});
