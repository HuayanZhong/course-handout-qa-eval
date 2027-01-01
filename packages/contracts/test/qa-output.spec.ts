import { describe, expect, it } from "vitest";

import { qaModelOutputSchema } from "../src/index";

const validCitation = {
  claimText: "RRF 融合按名次求和",
  citationId: "chunk-001",
  quotedText: "RRF 融合公式为 Σ 1/(k + rank)",
  citedPage: 3,
  rationale: "片段给出融合公式",
};

const coveredOutput = {
  answer: "RRF 融合按两路名次求和。",
  notCovered: false,
  citations: [validCitation],
};

describe("qaModelOutputSchema", () => {
  it("accepts a covered output with citations", () => {
    expect(qaModelOutputSchema.parse(coveredOutput)).toEqual(coveredOutput);
  });

  it("trims citation text fields", () => {
    const parsed = qaModelOutputSchema.parse({
      ...coveredOutput,
      citations: [{ ...validCitation, claimText: "  结论  ", rationale: "  说明  " }],
    });
    expect(parsed.citations[0]?.claimText).toBe("结论");
    expect(parsed.citations[0]?.rationale).toBe("说明");
  });

  it("accepts notCovered=true with empty citations and empty answer", () => {
    expect(
      qaModelOutputSchema.safeParse({ answer: "", notCovered: true, citations: [] }).success,
    ).toBe(true);
  });

  it("rejects notCovered=true with citations", () => {
    expect(
      qaModelOutputSchema.safeParse({
        answer: "",
        notCovered: true,
        citations: [validCitation],
      }).success,
    ).toBe(false);
  });

  it("rejects notCovered=false with empty citations or blank answer", () => {
    expect(
      qaModelOutputSchema.safeParse({ answer: "有答案", notCovered: false, citations: [] }).success,
    ).toBe(false);
    expect(
      qaModelOutputSchema.safeParse({
        answer: "   ",
        notCovered: false,
        citations: [validCitation],
      }).success,
    ).toBe(false);
  });

  it.each([
    ["missing answer", { notCovered: false, citations: [validCitation] }],
    ["missing notCovered", { answer: "有答案", citations: [validCitation] }],
    ["missing citations", { answer: "有答案", notCovered: false }],
    ["wrong type answer", { answer: 1, notCovered: false, citations: [validCitation] }],
    [
      "wrong type notCovered",
      { answer: "有答案", notCovered: "false", citations: [validCitation] },
    ],
    ["unknown top-level field", { ...coveredOutput, confidence: 0.9 }],
    [
      "unknown citation field",
      { ...coveredOutput, citations: [{ ...validCitation, supportLevel: "full" }] },
    ],
    [
      "missing citation field",
      {
        ...coveredOutput,
        citations: [{ ...validCitation, rationale: undefined }],
      },
    ],
    ["empty claimText", { ...coveredOutput, citations: [{ ...validCitation, claimText: "  " }] }],
    ["empty rationale", { ...coveredOutput, citations: [{ ...validCitation, rationale: "" }] }],
    ["empty quotedText", { ...coveredOutput, citations: [{ ...validCitation, quotedText: " " }] }],
    ["empty citationId", { ...coveredOutput, citations: [{ ...validCitation, citationId: "" }] }],
    [
      "non-positive citedPage",
      { ...coveredOutput, citations: [{ ...validCitation, citedPage: 0 }] },
    ],
    [
      "non-integer citedPage",
      { ...coveredOutput, citations: [{ ...validCitation, citedPage: 1.5 }] },
    ],
  ])("rejects %s", (_label, input) => {
    expect(qaModelOutputSchema.safeParse(input).success).toBe(false);
  });
});
