import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ZodValidationPipe } from "../src/access/zod-validation.pipe";

const querySchema = z.object({ query: z.string().min(1) });

describe("ZodValidationPipe", () => {
  const pipe = new ZodValidationPipe(querySchema);

  it("returns parsed data for valid input", () => {
    expect(pipe.transform({ query: "RRF 融合", extra: true })).toEqual({ query: "RRF 融合" });
  });

  it("throws BadRequestException for invalid input", () => {
    expect(() => pipe.transform({ query: "" })).toThrow(BadRequestException);
    expect(() => pipe.transform(null)).toThrow(BadRequestException);
  });
});
