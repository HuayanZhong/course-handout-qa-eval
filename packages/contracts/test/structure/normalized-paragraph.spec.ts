import { describe, expect, it } from "vitest";

import {
  normalizedParagraphSchema,
  normalizedParagraphSequenceSchema,
  type NormalizedParagraph,
} from "../../src/index";
import { HANDOUT_VERSION_ID, makeParagraph, makeSequence } from "./fixtures";

describe("normalizedParagraphSchema", () => {
  it("accepts a cross-page paragraph with pageSegments in code points", () => {
    const parsed = normalizedParagraphSchema.parse(makeParagraph());
    expect(parsed.pageSegments).toHaveLength(2);
  });

  it("rejects UTF-16 length mistaken for code point length", () => {
    expect(normalizedParagraphSchema.safeParse(makeParagraph({ charEnd: 5 })).success).toBe(false);
  });

  it("rejects mismatched ids, newlines and root-level path mistakes", () => {
    expect(
      normalizedParagraphSchema.safeParse(makeParagraph({ paragraphId: "other" })).success,
    ).toBe(false);
    expect(
      normalizedParagraphSchema.safeParse(makeParagraph({ text: "a\nb", charEnd: 4 })).success,
    ).toBe(false);
    expect(
      normalizedParagraphSchema.safeParse(
        makeParagraph({ pathNodeIds: ["node-chapter-0001", "node-paragraph-0001", "x"] }),
      ).success,
    ).toBe(false);
  });

  it("enforces pageSegments continuity, monotonic pages and pageStart / pageEnd consistency", () => {
    expect(
      normalizedParagraphSchema.safeParse(
        makeParagraph({
          pageSegments: [
            { page: 1, charStart: 0, charEnd: 2 },
            { page: 2, charStart: 3, charEnd: 4 },
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      normalizedParagraphSchema.safeParse(
        makeParagraph({
          pageSegments: [
            { page: 2, charStart: 0, charEnd: 2 },
            { page: 1, charStart: 2, charEnd: 4 },
          ],
          pageStart: 2,
          pageEnd: 1,
        }),
      ).success,
    ).toBe(false);
    expect(
      normalizedParagraphSchema.safeParse(makeParagraph({ pageStart: 1, pageEnd: 1 })).success,
    ).toBe(false);
    expect(
      normalizedParagraphSchema.safeParse(
        makeParagraph({ pageStart: null, pageEnd: null, pageSegments: null }),
      ).success,
    ).toBe(true);
    expect(
      normalizedParagraphSchema.safeParse(
        makeParagraph({
          pageStart: null,
          pageEnd: null,
          pageSegments: null,
          pathNodeIds: ["node-paragraph-0001"],
        }),
      ).success,
    ).toBe(true);
  });
});

describe("normalizedParagraphSequenceSchema", () => {
  it("accepts a sequence whose body is paragraphs joined by a single newline", () => {
    const parsed = normalizedParagraphSequenceSchema.parse(makeSequence());
    expect(parsed.normalizedBodyText).toBe("第一段😀\nSecond ✓");
    expect(parsed.paragraphs.map((paragraph) => paragraph.order)).toEqual([0, 1]);
  });

  it("accepts the empty sequence and rejects inconsistent emptiness (erratum 01a2d282)", () => {
    expect(
      normalizedParagraphSequenceSchema.safeParse(
        makeSequence({ normalizedBodyText: "", paragraphs: [] }),
      ).success,
    ).toBe(true);
    expect(
      normalizedParagraphSequenceSchema.safeParse(
        makeSequence({ normalizedBodyText: "x", paragraphs: [] }),
      ).success,
    ).toBe(false);
    expect(
      normalizedParagraphSequenceSchema.safeParse(
        makeSequence({ normalizedBodyText: "", paragraphs: makeSequence().paragraphs }),
      ).success,
    ).toBe(false);
  });

  it("rejects body containing headings or non-contiguous paragraph ranges", () => {
    // 标题混入 body：首段 charStart 不再是 0
    expect(
      normalizedParagraphSequenceSchema.safeParse(
        makeSequence({
          normalizedBodyText: "第一章\n第一段😀\nSecond ✓",
          paragraphs: [
            makeParagraph({ order: 0, charStart: 4, charEnd: 8 }),
            {
              ...makeSequence().paragraphs[1]!,
              charStart: 9,
              charEnd: 17,
              pageSegments: [{ page: 2, charStart: 9, charEnd: 17 }],
            },
          ],
        }),
      ).success,
    ).toBe(false);

    // 相邻段落间隔不是恰好 1 个码点
    expect(
      normalizedParagraphSequenceSchema.safeParse(
        makeSequence({
          normalizedBodyText: "第一段😀\n\nSecond ✓",
          paragraphs: [
            makeParagraph(),
            {
              ...makeSequence().paragraphs[1]!,
              charStart: 6,
              charEnd: 14,
              pageSegments: [{ page: 2, charStart: 6, charEnd: 14 }],
            },
          ],
        }),
      ).success,
    ).toBe(false);

    // 分隔符不是 \n
    expect(
      normalizedParagraphSequenceSchema.safeParse(
        makeSequence({
          normalizedBodyText: "第一段😀 Second ✓",
          paragraphs: makeSequence().paragraphs,
        }),
      ).success,
    ).toBe(false);
  });

  it("rejects text that is not the code point slice of normalizedBodyText", () => {
    const sequence = makeSequence();
    const paragraphs = [makeParagraph({ text: "第一段😀!" }), { ...sequence.paragraphs[1]! }];
    expect(normalizedParagraphSequenceSchema.safeParse(makeSequence({ paragraphs })).success).toBe(
      false,
    );
  });

  it("rejects bad order, duplicate ids, rootId in path and pages beyond totalPages", () => {
    const sequence = makeSequence();
    expect(
      normalizedParagraphSequenceSchema.safeParse(
        makeSequence({
          paragraphs: [makeParagraph({ order: 1 }), { ...sequence.paragraphs[1]!, order: 0 }],
        }),
      ).success,
    ).toBe(false);
    expect(
      normalizedParagraphSequenceSchema.safeParse(
        makeSequence({
          paragraphs: [
            makeParagraph(),
            {
              ...sequence.paragraphs[1]!,
              nodeId: "node-paragraph-0001",
              paragraphId: "node-paragraph-0001",
            },
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      normalizedParagraphSequenceSchema.safeParse(
        makeSequence({
          paragraphs: [
            makeParagraph({
              pathNodeIds: [HANDOUT_VERSION_ID, "node-chapter-0001", "node-paragraph-0001"],
            }),
            sequence.paragraphs[1]!,
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      normalizedParagraphSequenceSchema.safeParse(makeSequence({ totalPages: 1 })).success,
    ).toBe(false);
  });

  it("accepts a large multi-paragraph sequence (linear code-point slicing regression)", () => {
    const texts: string[] = [];
    const paragraphs: NormalizedParagraph[] = [];
    let charStart = 0;
    for (let index = 0; index < 500; index += 1) {
      const nodeId = `node-paragraph-${String(index + 1).padStart(4, "0")}`;
      const text = `段${index % 10}😀${"讲义正文内容".repeat(6)}`;
      const charEnd = charStart + Array.from(text).length;
      paragraphs.push({
        paragraphId: nodeId,
        nodeId,
        order: index,
        text,
        pageStart: 1,
        pageEnd: 1,
        pageSegments: [{ page: 1, charStart, charEnd }],
        charStart,
        charEnd,
        pathNodeIds: [nodeId],
      });
      texts.push(text);
      charStart = charEnd + 1;
    }
    const normalizedBodyText = texts.join("\n");
    const parsed = normalizedParagraphSequenceSchema.parse({
      schemaVersion: 1,
      handoutVersionId: HANDOUT_VERSION_ID,
      structureVersion: 1,
      totalPages: 1,
      pageIndexKind: "pdf_physical",
      normalizedBodyText,
      paragraphs,
    });
    expect(parsed.paragraphs).toHaveLength(500);
    expect(parsed.paragraphs[499]?.charEnd).toBe(Array.from(normalizedBodyText).length);
  });

  it("rejects a last paragraph that does not end at the body length", () => {
    expect(
      normalizedParagraphSequenceSchema.safeParse(
        makeSequence({ normalizedBodyText: "第一段😀\nSecond ✓!" }),
      ).success,
    ).toBe(false);
  });
});
