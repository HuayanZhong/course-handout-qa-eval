import { describe, expect, it } from "vitest";

import {
  canonicalJson,
  chunkHandout,
  computeNormalizedBodyDigest,
  createChunkingCurrent,
  DEFAULT_CHUNKING_PARAMS,
  isChunkingStale,
  type ChunkingCurrent,
} from "../../src/index.ts";
import { buildChunkFixture, cnSentences } from "../fixtures/chunk/builder.ts";
import { unwrapOk } from "../fixtures/chunk/checks.ts";

function baseResult() {
  const fixture = buildChunkFixture([
    {
      kind: "heading",
      id: "ch1",
      type: "chapter",
      title: "第一章",
      children: [
        {
          kind: "paragraph",
          id: "p1",
          text: cnSentences(8, 50, "甲"),
        },
      ],
    },
  ]);
  return { fixture, result: unwrapOk(chunkHandout(fixture.input)) };
}

describe("AC-15 过期判定与正文摘要", () => {
  it("未变化时 current（reasons 为空）；正文摘要 = sha256(utf8(body))", () => {
    const { fixture, result } = baseResult();
    const body = fixture.paragraphSequence.normalizedBodyText;
    expect(result.binding.normalizedBodyDigest).toBe(computeNormalizedBodyDigest(body));
    expect(result.binding.normalizedBodyDigest).toMatch(/^[0-9a-f]{64}$/);
    const current = createChunkingCurrent({
      structureVersion: fixture.structureTree.structureVersion,
      structureContentHash: fixture.structureContentHash,
      normalizedBodyText: body,
    });
    expect(isChunkingStale(result.binding, current)).toEqual([]);
    // 重复构造等价
    const again = createChunkingCurrent({
      structureVersion: fixture.structureTree.structureVersion,
      structureContentHash: fixture.structureContentHash,
      normalizedBodyText: body,
    });
    expect(canonicalJson(again)).toBe(canonicalJson(current));
    expect(current.params).toEqual({
      minChars: DEFAULT_CHUNKING_PARAMS.minChars,
      maxChars: DEFAULT_CHUNKING_PARAMS.maxChars,
      overlapChars: 0,
    });
  });

  it("逐项原因与有序输出", () => {
    const { fixture, result } = baseResult();
    const body = fixture.paragraphSequence.normalizedBodyText;
    const current = createChunkingCurrent({
      structureVersion: fixture.structureTree.structureVersion,
      structureContentHash: fixture.structureContentHash,
      normalizedBodyText: body,
    });

    expect(isChunkingStale(result.binding, { ...current, structureVersion: 2 })).toEqual([
      "STRUCTURE_VERSION_CHANGED",
    ]);
    expect(
      isChunkingStale(result.binding, {
        ...current,
        structureContentHash: "0".repeat(64),
      }),
    ).toEqual(["STRUCTURE_CONTENT_CHANGED"]);
    expect(
      isChunkingStale(result.binding, {
        ...current,
        normalizedBodyDigest: "1".repeat(64),
      }),
    ).toEqual(["BODY_DIGEST_CHANGED"]);
    expect(
      isChunkingStale(result.binding, {
        ...current,
        algorithmVersion: "split-v2" as ChunkingCurrent["algorithmVersion"],
      }),
    ).toEqual(["ALGORITHM_VERSION_CHANGED"]);
    expect(
      isChunkingStale(result.binding, {
        ...current,
        ruleVersions: {
          ...current.ruleVersions,
          sentenceBoundary: "sentence-v2" as ChunkingCurrent["ruleVersions"]["sentenceBoundary"],
        },
      }),
    ).toEqual(["RULE_VERSION_CHANGED"]);
    expect(
      isChunkingStale(result.binding, {
        ...current,
        params: { minChars: 500, maxChars: 800, overlapChars: 0 },
      }),
    ).toEqual(["PARAMS_CHANGED"]);

    const allChanged: ChunkingCurrent = {
      structureVersion: current.structureVersion + 1,
      structureContentHash: "0".repeat(64),
      normalizedBodyDigest: "1".repeat(64),
      algorithmVersion: "split-v2" as ChunkingCurrent["algorithmVersion"],
      ruleVersions: {
        ...current.ruleVersions,
        chunkId: "chunkid-v2" as ChunkingCurrent["ruleVersions"]["chunkId"],
      },
      params: { minChars: 400, maxChars: 700, overlapChars: 0 },
    };
    expect(isChunkingStale(result.binding, allChanged)).toEqual([
      "STRUCTURE_VERSION_CHANGED",
      "STRUCTURE_CONTENT_CHANGED",
      "BODY_DIGEST_CHANGED",
      "ALGORITHM_VERSION_CHANGED",
      "RULE_VERSION_CHANGED",
      "PARAMS_CHANGED",
    ]);
  });

  it("createChunkingCurrent 透传自定义参数与新值", () => {
    const current = createChunkingCurrent({
      structureVersion: 3,
      structureContentHash: "a".repeat(64),
      normalizedBodyText: "正文",
      params: { minChars: 200, maxChars: 300 },
    });
    expect(current.structureVersion).toBe(3);
    expect(current.params).toEqual({ minChars: 200, maxChars: 300, overlapChars: 0 });
    expect(current.normalizedBodyDigest).toBe(computeNormalizedBodyDigest("正文"));
  });
});
