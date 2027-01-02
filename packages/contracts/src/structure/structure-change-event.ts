import { z } from "zod";

import { isoTimestampSchema, schemaVersionSchema, sha256HexSchema } from "./primitives.ts";

export const structureChangeReasonSchema = z.enum(["parse", "correction", "revert"]);
export type StructureChangeReason = z.infer<typeof structureChangeReasonSchema>;

/**
 * 结构变更事件（`meta.json` 提交点之后写出；供模块 2 / 同步判定派生片段过期）。
 *
 * - `reason = 'parse'`（初始解析成功）：`previousStructureVersion = 0`、`structureVersion = 1`；
 * - `reason = 'correction' | 'revert'`：`structureVersion = previousStructureVersion + 1`。
 */
export const structureChangeEventSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    handoutVersionId: z.string().min(1),
    reason: structureChangeReasonSchema,
    structureVersion: z.number().int().min(1),
    previousStructureVersion: z.number().int().min(0),
    contentHash: sha256HexSchema,
    occurredAt: isoTimestampSchema,
  })
  .superRefine((event, ctx) => {
    if (event.reason === "parse") {
      if (event.previousStructureVersion !== 0 || event.structureVersion !== 1) {
        ctx.addIssue({
          code: "custom",
          path: ["structureVersion"],
          message: "parse event must have previousStructureVersion 0 and structureVersion 1",
        });
      }
      return;
    }
    if (event.structureVersion !== event.previousStructureVersion + 1) {
      ctx.addIssue({
        code: "custom",
        path: ["structureVersion"],
        message: "structureVersion must equal previousStructureVersion + 1",
      });
    }
  });
export type StructureChangeEvent = z.infer<typeof structureChangeEventSchema>;
