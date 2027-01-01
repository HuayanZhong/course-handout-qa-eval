import { describe, expect, it } from "vitest";

import {
  createInitialNodeId,
  createMergedNodeId,
  formatNodeSequence,
} from "../../src/structure/node-id.ts";

describe("node-id (structureRuleVersion v1)", () => {
  it("pads sequence to at least 4 digits without truncating", () => {
    expect(formatNodeSequence(1)).toBe("0001");
    expect(formatNodeSequence(9999)).toBe("9999");
    expect(formatNodeSequence(10000)).toBe("10000");
    expect(formatNodeSequence(123456)).toBe("123456");
    expect(() => formatNodeSequence(0)).toThrow(RangeError);
    expect(() => formatNodeSequence(1.5)).toThrow(RangeError);
  });

  it("builds initial node ids per node type", () => {
    expect(createInitialNodeId("chapter", 1)).toBe("node-chapter-0001");
    expect(createInitialNodeId("section", 2)).toBe("node-section-0002");
    expect(createInitialNodeId("subsection", 3)).toBe("node-subsection-0003");
    expect(createInitialNodeId("paragraph", 10000)).toBe("node-paragraph-10000");
  });

  it("builds merged node ids per afterStructureVersion", () => {
    expect(createMergedNodeId(2, 1)).toBe("node-merged-v2-0001");
    expect(createMergedNodeId(12, 10000)).toBe("node-merged-v12-10000");
    expect(() => createMergedNodeId(1, 1)).toThrow(RangeError);
  });
});
