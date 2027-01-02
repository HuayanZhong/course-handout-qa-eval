import { z } from "zod";

import {
  PAGE_INDEX_KIND_BY_FORMAT,
  documentFormatSchema,
  pageIndexKindSchema,
  pageRunSchema,
  validationCodePointLength,
} from "./primitives.ts";

export const headingSourceHintSchema = z.enum(["style", "font_size", "slide_title", "none"]);
export type HeadingSourceHint = z.infer<typeof headingSourceHintSchema>;

/**
 * 解析工作单元输出的提取块（瞬态，v3 §四 A3）。
 *
 * - `pageRuns` 连续覆盖 `[0, codePointLength(text))`，页号非降；
 * - 无原始版面 / 坐标字段；仅瞬态 `headingLevelHint`。
 */
export const extractedBlockSchema = z
  .object({
    order: z.number().int().min(0),
    kind: z.enum(["heading", "paragraph"]),
    text: z.string().min(1),
    pageRuns: z.array(pageRunSchema).min(1),
    headingLevelHint: z.number().int().min(1).max(6).nullable().optional(),
    sourceHint: headingSourceHintSchema,
  })
  .superRefine((block, ctx) => {
    const textCodePointLength = validationCodePointLength(block.text);
    const runs = block.pageRuns;
    const first = runs[0];
    const last = runs[runs.length - 1];
    if (first !== undefined && first.start !== 0) {
      ctx.addIssue({
        code: "custom",
        path: ["pageRuns", 0, "start"],
        message: "first pageRun must start at 0",
      });
    }
    if (last !== undefined && last.end !== textCodePointLength) {
      ctx.addIssue({
        code: "custom",
        path: ["pageRuns", runs.length - 1, "end"],
        message: "last pageRun must end at the Unicode code point length of text",
      });
    }
    for (let index = 1; index < runs.length; index += 1) {
      const previous = runs[index - 1];
      const current = runs[index];
      if (previous === undefined || current === undefined) {
        continue;
      }
      if (current.start !== previous.end) {
        ctx.addIssue({
          code: "custom",
          path: ["pageRuns", index, "start"],
          message: "pageRuns must contiguously cover the block text",
        });
      }
      if (current.page < previous.page) {
        ctx.addIssue({
          code: "custom",
          path: ["pageRuns", index, "page"],
          message: "pageRuns pages must be non-decreasing",
        });
      }
    }
  });
export type ExtractedBlock = z.infer<typeof extractedBlockSchema>;

/** 解析工作单元统一输出（仅内存传回主进程，不落盘原始坐标）。 */
export const extractedDocumentSchema = z
  .object({
    format: documentFormatSchema,
    totalPages: z.number().int().min(1),
    pageIndexKind: pageIndexKindSchema,
    parserName: z.string().min(1),
    parserVersion: z.string().min(1),
    blocks: z.array(extractedBlockSchema),
  })
  .superRefine((document, ctx) => {
    const expectedKind = PAGE_INDEX_KIND_BY_FORMAT[document.format];
    if (document.pageIndexKind !== expectedKind) {
      ctx.addIssue({
        code: "custom",
        path: ["pageIndexKind"],
        message: `pageIndexKind must be ${expectedKind} for format ${document.format}`,
      });
    }
    document.blocks.forEach((block, blockIndex) => {
      if (block.order !== blockIndex) {
        ctx.addIssue({
          code: "custom",
          path: ["blocks", blockIndex, "order"],
          message: "block order must equal its index",
        });
      }
      block.pageRuns.forEach((run, runIndex) => {
        if (run.page > document.totalPages) {
          ctx.addIssue({
            code: "custom",
            path: ["blocks", blockIndex, "pageRuns", runIndex, "page"],
            message: "page must not exceed totalPages",
          });
        }
      });
    });
  });
export type ExtractedDocument = z.infer<typeof extractedDocumentSchema>;
