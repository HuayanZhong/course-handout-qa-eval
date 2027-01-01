import { describe, expect, it } from "vitest";

import { structureNodeSchema } from "../../src/index";
import { makeParagraphNode } from "./fixtures";

describe("structureNodeSchema", () => {
  it("accepts a paragraph node whose char span is measured in Unicode code points", () => {
    // "第一段😀" has 4 code points but 5 UTF-16 code units.
    const parsed = structureNodeSchema.parse(makeParagraphNode());
    expect(parsed.text).toBe("第一段😀");
    expect((parsed.charEnd ?? 0) - (parsed.charStart ?? 0)).toBe(4);
  });

  it("rejects UTF-16 length mistaken for code point length", () => {
    const wrong = makeParagraphNode({ charStart: 0, charEnd: 5 });
    expect(structureNodeSchema.safeParse(wrong).success).toBe(false);
  });

  it("rejects nodeType / level mismatches", () => {
    expect(structureNodeSchema.safeParse(makeParagraphNode({ level: 3 })).success).toBe(false);
    const chapter = {
      ...makeParagraphNode(),
      nodeType: "chapter",
      level: 2,
      title: "章",
      text: null,
      charStart: null,
      charEnd: null,
      parentId: "hv-1",
    };
    expect(structureNodeSchema.safeParse(chapter).success).toBe(false);
  });

  it("enforces heading / paragraph field exclusivity and single-line text", () => {
    expect(structureNodeSchema.safeParse(makeParagraphNode({ title: "标题" })).success).toBe(false);
    expect(structureNodeSchema.safeParse(makeParagraphNode({ text: null })).success).toBe(false);
    expect(
      structureNodeSchema.safeParse(makeParagraphNode({ text: "a\nb", charEnd: 4 })).success,
    ).toBe(false);
    const heading = {
      nodeId: "node-chapter-0001",
      nodeType: "chapter",
      level: 1,
      title: "第一章\n绪论",
      text: null,
      parentId: "hv-1",
      childIds: [],
      pageStart: 1,
      pageEnd: 1,
      charStart: null,
      charEnd: null,
    };
    expect(structureNodeSchema.safeParse(heading).success).toBe(false);
    expect(
      structureNodeSchema.safeParse({ ...heading, title: "第一章", text: "正文" }).success,
    ).toBe(false);
  });

  it("allows heading spans to be null or non-null pairs only", () => {
    const heading = {
      nodeId: "node-chapter-0001",
      nodeType: "chapter",
      level: 1,
      title: "第一章",
      text: null,
      parentId: "hv-1",
      childIds: [],
      pageStart: 1,
      pageEnd: 1,
      charStart: null,
      charEnd: null,
    };
    expect(structureNodeSchema.safeParse(heading).success).toBe(true);
    expect(structureNodeSchema.safeParse({ ...heading, charStart: 0, charEnd: 3 }).success).toBe(
      true,
    );
    expect(structureNodeSchema.safeParse({ ...heading, charStart: 0, charEnd: null }).success).toBe(
      false,
    );
    expect(structureNodeSchema.safeParse({ ...heading, charStart: null, charEnd: 3 }).success).toBe(
      false,
    );
    expect(structureNodeSchema.safeParse({ ...heading, charStart: 3, charEnd: 3 }).success).toBe(
      false,
    );
  });

  it("rejects paragraph nodes with children and inverted page ranges", () => {
    expect(
      structureNodeSchema.safeParse(makeParagraphNode({ childIds: ["node-paragraph-0002"] }))
        .success,
    ).toBe(false);
    expect(
      structureNodeSchema.safeParse(makeParagraphNode({ pageStart: 2, pageEnd: 1 })).success,
    ).toBe(false);
  });
});
