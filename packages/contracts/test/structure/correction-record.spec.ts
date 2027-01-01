import { describe, expect, it } from "vitest";

import { correctionRecordSchema, structureChangeEventSchema } from "../../src/index";
import { CREATED_AT, HANDOUT_VERSION_ID, HASH_B, makeCorrectionRecord } from "./fixtures";

describe("correctionRecordSchema", () => {
  it("accepts each correction type with type-specific params", () => {
    expect(correctionRecordSchema.safeParse(makeCorrectionRecord()).success).toBe(true);

    const changeLevel = makeCorrectionRecord({
      correctionType: "change_level",
      params: {
        nodeId: "node-paragraph-0001",
        action: "reparent",
        newParentId: "node-chapter-0001",
        previousParentId: "node-section-0001",
      },
      affectedNodeIds: ["node-paragraph-0001"],
      predecessorNodeIds: [],
    });
    expect(correctionRecordSchema.safeParse(changeLevel).success).toBe(true);

    const merge = makeCorrectionRecord({
      correctionType: "merge_nodes",
      params: { nodeIds: ["node-paragraph-0001", "node-paragraph-0002"] },
      affectedNodeIds: ["node-merged-v2-0001"],
      predecessorNodeIds: ["node-paragraph-0001", "node-paragraph-0002"],
    });
    expect(correctionRecordSchema.safeParse(merge).success).toBe(true);

    const revert = makeCorrectionRecord({
      correctionId: `c-${HANDOUT_VERSION_ID}-v4`,
      correctionType: "revert_to_version",
      params: { targetStructureVersion: 1 },
      affectedNodeIds: ["node-paragraph-0001"],
      predecessorNodeIds: [],
      beforeStructureVersion: 3,
      afterStructureVersion: 4,
    });
    expect(correctionRecordSchema.safeParse(revert).success).toBe(true);
  });

  it("rejects version jumps and mismatched correctionType / params", () => {
    expect(
      correctionRecordSchema.safeParse(
        makeCorrectionRecord({
          beforeStructureVersion: 1,
          afterStructureVersion: 3,
          correctionId: `c-${HANDOUT_VERSION_ID}-v3`,
        }),
      ).success,
    ).toBe(false);

    expect(
      correctionRecordSchema.safeParse(
        makeCorrectionRecord({
          correctionType: "merge_nodes",
          params: { mode: "selected", nodeIds: ["node-paragraph-0002"], ruleVersion: "v1" },
        }),
      ).success,
    ).toBe(false);

    expect(
      correctionRecordSchema.safeParse(
        makeCorrectionRecord({
          correctionType: "delete_header_footer",
          params: { mode: "selected", nodeIds: ["a"], ruleVersion: "v1", actorId: "x" } as never,
        }),
      ).success,
    ).toBe(false);
  });

  it("enforces v2.1 predecessor / affected rules per correction type", () => {
    expect(
      correctionRecordSchema.safeParse(
        makeCorrectionRecord({
          correctionType: "merge_nodes",
          params: { nodeIds: ["node-paragraph-0001", "node-paragraph-0002"] },
          affectedNodeIds: ["node-merged-v2-0001"],
          predecessorNodeIds: ["node-paragraph-0001"],
        }),
      ).success,
    ).toBe(false);

    expect(
      correctionRecordSchema.safeParse(
        makeCorrectionRecord({
          correctionType: "delete_header_footer",
          params: { mode: "repeated_text", nodeIds: ["node-paragraph-0002"], ruleVersion: "v1" },
          affectedNodeIds: ["node-paragraph-0001"],
          predecessorNodeIds: [],
        }),
      ).success,
    ).toBe(false);

    expect(
      correctionRecordSchema.safeParse(
        makeCorrectionRecord({
          correctionType: "change_level",
          params: { nodeId: "node-paragraph-0001", action: "promote" },
          affectedNodeIds: ["node-paragraph-0001"],
          predecessorNodeIds: ["node-paragraph-0002"],
        }),
      ).success,
    ).toBe(false);

    expect(
      correctionRecordSchema.safeParse(
        makeCorrectionRecord({
          correctionType: "change_level",
          params: { nodeId: "node-paragraph-0001", action: "reparent" },
          affectedNodeIds: ["node-paragraph-0001"],
          predecessorNodeIds: [],
        }),
      ).success,
    ).toBe(false);
  });

  it("validates revert target range and correctionId format", () => {
    expect(
      correctionRecordSchema.safeParse(
        makeCorrectionRecord({
          correctionId: `c-${HANDOUT_VERSION_ID}-v3`,
          correctionType: "revert_to_version",
          params: { targetStructureVersion: 2 },
          affectedNodeIds: [],
          predecessorNodeIds: [],
          beforeStructureVersion: 2,
          afterStructureVersion: 3,
        }),
      ).success,
    ).toBe(false);
    expect(
      correctionRecordSchema.safeParse(makeCorrectionRecord({ correctionId: "wrong-id" })).success,
    ).toBe(false);
  });
});

describe("structureChangeEventSchema", () => {
  it("accepts parse / correction events and rejects invalid version steps", () => {
    expect(
      structureChangeEventSchema.safeParse({
        schemaVersion: 1,
        handoutVersionId: HANDOUT_VERSION_ID,
        reason: "parse",
        structureVersion: 1,
        previousStructureVersion: 0,
        contentHash: HASH_B,
        occurredAt: CREATED_AT,
      }).success,
    ).toBe(true);
    expect(
      structureChangeEventSchema.safeParse({
        schemaVersion: 1,
        handoutVersionId: HANDOUT_VERSION_ID,
        reason: "correction",
        structureVersion: 3,
        previousStructureVersion: 1,
        contentHash: HASH_B,
        occurredAt: CREATED_AT,
      }).success,
    ).toBe(false);
    expect(
      structureChangeEventSchema.safeParse({
        schemaVersion: 1,
        handoutVersionId: HANDOUT_VERSION_ID,
        reason: "parse",
        structureVersion: 2,
        previousStructureVersion: 1,
        contentHash: HASH_B,
        occurredAt: CREATED_AT,
      }).success,
    ).toBe(false);
  });
});
