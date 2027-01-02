import { describe, expect, it } from "vitest";

import {
  buildSyncPayloadHashPreimage,
  canonicalJson as contractCanonicalJson,
  compareCodePoints as contractCompareCodePoints,
  stringifySyncPayloadHashPreimage,
} from "@handout/contracts";

import { canonicalJson, compareCodePoints, sha256Hex } from "../src/index";

/**
 * B-2 下沉一致性：`canonicalJson` / `compareCodePoints` 单一实现在 `@handout/contracts`，
 * deterministic 侧 re-export；以及 `payload_hash = sha256Hex(canonicalJson(preimage))` 固定向量。
 */
describe("canonicalJson / compareCodePoints single source parity (B-2)", () => {
  it("re-exports are the same functions as @handout/contracts", () => {
    expect(canonicalJson).toBe(contractCanonicalJson);
    expect(compareCodePoints).toBe(contractCompareCodePoints);
    expect(compareCodePoints("😀", "�")).toBeGreaterThan(0);
  });

  it("computes the frozen payload_hash vector for the sync preimage", () => {
    const preimage = buildSyncPayloadHashPreimage({
      schemaVersion: "1",
      handoutVersionId: "33333333-3333-4333-8333-333333333333",
      objects: [
        {
          objectType: "handout_metadata",
          payload: {
            handoutId: "44444444-4444-4444-8444-444444444444",
            title: "数据结构第一章讲义",
          },
        },
      ],
    });
    const preimageJson = stringifySyncPayloadHashPreimage(preimage);
    expect(preimageJson).toBe(
      '{"handoutVersionId":"33333333-3333-4333-8333-333333333333","objects":[{"objectType":"handout_metadata","payload":{"handoutId":"44444444-4444-4444-8444-444444444444","title":"数据结构第一章讲义"}}],"schemaVersion":"1"}',
    );
    expect(sha256Hex(canonicalJson(preimage))).toBe(
      "af560fd2ee5a3e111d6b2d1f04a812829af7d4bf102a2b216d783024a3ef62c6",
    );
  });
});
