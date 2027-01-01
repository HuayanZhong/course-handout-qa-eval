import { z } from "zod";

import {
  pageIndexKindSchema,
  pageSegmentSchema,
  schemaVersionSchema,
  validationCodePointLength,
  validationSliceByCodePoint,
} from "./primitives.ts";

/**
 * 规范化正文段落（计划 v3 §二，A1 / A2 / A3）。
 *
 * - `paragraphId = nodeId`；`text` 为单行规范化文本（不含 `\n`）。
 * - `charStart` / `charEnd`、`pageSegments[].charStart / charEnd` 均为相对 `normalizedBodyText`
 *   的 Unicode 码点偏移（左闭右开）；`charEnd - charStart === codePointLength(text)`。
 * - `pageSegments` 与 `pageStart` / `pageEnd` 同为 null 或同为非空；非空时首尾页与起止码点一致。
 * - `pathNodeIds`：已归属段落为根下第一层章 / 节 / 小节节点到段落自身；根级段落为 `[nodeId]`。
 */
export const normalizedParagraphSchema = z
  .object({
    paragraphId: z.string().min(1),
    nodeId: z.string().min(1),
    order: z.number().int().min(0),
    text: z
      .string()
      .min(1)
      .refine((text) => !text.includes("\n"), {
        message: "text must not contain newline characters",
      }),
    pageStart: z.number().int().min(1).nullable(),
    pageEnd: z.number().int().min(1).nullable(),
    pageSegments: z.array(pageSegmentSchema).min(1).nullable(),
    charStart: z.number().int().min(0),
    charEnd: z.number().int().min(1),
    pathNodeIds: z.array(z.string().min(1)).min(1),
  })
  .superRefine((paragraph, ctx) => {
    if (paragraph.paragraphId !== paragraph.nodeId) {
      ctx.addIssue({
        code: "custom",
        path: ["paragraphId"],
        message: "paragraphId must equal nodeId",
      });
    }
    if (paragraph.charEnd <= paragraph.charStart) {
      ctx.addIssue({
        code: "custom",
        path: ["charEnd"],
        message: "charEnd must be greater than charStart",
      });
    } else if (
      paragraph.charEnd - paragraph.charStart !==
      validationCodePointLength(paragraph.text)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["charEnd"],
        message: "charEnd - charStart must equal the Unicode code point length of text",
      });
    }

    const bothPagesNull = paragraph.pageStart === null && paragraph.pageEnd === null;
    if (paragraph.pageSegments === null) {
      if (!bothPagesNull) {
        ctx.addIssue({
          code: "custom",
          path: ["pageSegments"],
          message: "pageSegments must be null exactly when pageStart and pageEnd are null",
        });
      }
    } else {
      if (paragraph.pageStart === null || paragraph.pageEnd === null) {
        ctx.addIssue({
          code: "custom",
          path: ["pageSegments"],
          message: "pageStart and pageEnd must be non-null when pageSegments is present",
        });
      }
      const segments = paragraph.pageSegments;
      const first = segments[0];
      const last = segments[segments.length - 1];
      if (first !== undefined && first.charStart !== paragraph.charStart) {
        ctx.addIssue({
          code: "custom",
          path: ["pageSegments", 0, "charStart"],
          message: "first pageSegments charStart must equal paragraph charStart",
        });
      }
      if (last !== undefined && last.charEnd !== paragraph.charEnd) {
        ctx.addIssue({
          code: "custom",
          path: ["pageSegments", segments.length - 1, "charEnd"],
          message: "last pageSegments charEnd must equal paragraph charEnd",
        });
      }
      if (
        first !== undefined &&
        paragraph.pageStart !== null &&
        first.page !== paragraph.pageStart
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["pageStart"],
          message: "pageStart must equal the first pageSegments page",
        });
      }
      if (last !== undefined && paragraph.pageEnd !== null && last.page !== paragraph.pageEnd) {
        ctx.addIssue({
          code: "custom",
          path: ["pageEnd"],
          message: "pageEnd must equal the last pageSegments page",
        });
      }
      if (
        paragraph.pageStart !== null &&
        paragraph.pageEnd !== null &&
        paragraph.pageStart > paragraph.pageEnd
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["pageStart"],
          message: "pageStart must not be greater than pageEnd",
        });
      }
      for (let index = 1; index < segments.length; index += 1) {
        const previous = segments[index - 1];
        const current = segments[index];
        if (previous === undefined || current === undefined) {
          continue;
        }
        if (current.charStart !== previous.charEnd) {
          ctx.addIssue({
            code: "custom",
            path: ["pageSegments", index, "charStart"],
            message: "pageSegments must contiguously cover the paragraph range",
          });
        }
        if (current.page < previous.page) {
          ctx.addIssue({
            code: "custom",
            path: ["pageSegments", index, "page"],
            message: "pageSegments pages must be non-decreasing",
          });
        }
      }
    }

    const lastPathId = paragraph.pathNodeIds[paragraph.pathNodeIds.length - 1];
    if (lastPathId !== paragraph.nodeId) {
      ctx.addIssue({
        code: "custom",
        path: ["pathNodeIds", paragraph.pathNodeIds.length - 1],
        message: "pathNodeIds must end with the paragraph nodeId",
      });
    }
    if (new Set(paragraph.pathNodeIds).size !== paragraph.pathNodeIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["pathNodeIds"],
        message: "pathNodeIds must not contain duplicates",
      });
    }
  });

export type NormalizedParagraph = z.infer<typeof normalizedParagraphSchema>;

/**
 * 规范化正文段落序列（计划 v3 §二 + 勘误 `01a2d282`）。
 *
 * - `normalizedBodyText` 仅由全部段落 `text` 按 `order` 以单个 `\n` 连接（不含任何标题）。
 * - 空序列合法：`paragraphs.length === 0 ⇔ normalizedBodyText === ""`（仅供模块 2 引擎输入与
 *   AC-11 夹具；模块 1 解析运行时无可提取正文时返回 `PARSE_FAILED` / `NO_EXTRACTABLE_TEXT`，不写空序列）。
 */
export const normalizedParagraphSequenceSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    handoutVersionId: z.string().min(1),
    structureVersion: z.number().int().min(1),
    totalPages: z.number().int().min(1),
    pageIndexKind: pageIndexKindSchema,
    normalizedBodyText: z.string(),
    paragraphs: z.array(normalizedParagraphSchema),
  })
  .superRefine((sequence, ctx) => {
    if (sequence.paragraphs.length === 0) {
      if (sequence.normalizedBodyText !== "") {
        ctx.addIssue({
          code: "custom",
          path: ["normalizedBodyText"],
          message: "normalizedBodyText must be empty when paragraphs is empty",
        });
      }
      return;
    }
    if (sequence.normalizedBodyText === "") {
      ctx.addIssue({
        code: "custom",
        path: ["normalizedBodyText"],
        message: "normalizedBodyText must not be empty when paragraphs is non-empty",
      });
      return;
    }

    const bodyCodePoints = Array.from(sequence.normalizedBodyText);
    const seenNodeIds = new Set<string>();
    sequence.paragraphs.forEach((paragraph, index) => {
      if (paragraph.order !== index) {
        ctx.addIssue({
          code: "custom",
          path: ["paragraphs", index, "order"],
          message: "order must equal the paragraph index",
        });
      }
      if (seenNodeIds.has(paragraph.nodeId)) {
        ctx.addIssue({
          code: "custom",
          path: ["paragraphs", index, "nodeId"],
          message: `duplicate paragraph nodeId: ${paragraph.nodeId}`,
        });
      }
      seenNodeIds.add(paragraph.nodeId);
      if (paragraph.pathNodeIds.includes(sequence.handoutVersionId)) {
        ctx.addIssue({
          code: "custom",
          path: ["paragraphs", index, "pathNodeIds"],
          message: "pathNodeIds must not contain handoutVersionId (rootId)",
        });
      }
      if (paragraph.pageSegments !== null) {
        paragraph.pageSegments.forEach((segment, segmentIndex) => {
          if (segment.page > sequence.totalPages) {
            ctx.addIssue({
              code: "custom",
              path: ["paragraphs", index, "pageSegments", segmentIndex, "page"],
              message: "page must not exceed totalPages",
            });
          }
        });
      }
      if (paragraph.pageStart !== null && paragraph.pageStart > sequence.totalPages) {
        ctx.addIssue({
          code: "custom",
          path: ["paragraphs", index, "pageStart"],
          message: "pageStart must not exceed totalPages",
        });
      }
      if (paragraph.pageEnd !== null && paragraph.pageEnd > sequence.totalPages) {
        ctx.addIssue({
          code: "custom",
          path: ["paragraphs", index, "pageEnd"],
          message: "pageEnd must not exceed totalPages",
        });
      }

      if (index === 0) {
        if (paragraph.charStart !== 0) {
          ctx.addIssue({
            code: "custom",
            path: ["paragraphs", 0, "charStart"],
            message: "first paragraph charStart must be 0",
          });
        }
      } else {
        const previous = sequence.paragraphs[index - 1];
        if (previous !== undefined) {
          if (paragraph.charStart !== previous.charEnd + 1) {
            ctx.addIssue({
              code: "custom",
              path: ["paragraphs", index, "charStart"],
              message: "adjacent paragraphs must be separated by exactly one code point",
            });
          } else if (bodyCodePoints[previous.charEnd] !== "\n") {
            ctx.addIssue({
              code: "custom",
              path: ["paragraphs", index, "charStart"],
              message: "the separator between adjacent paragraphs must be a single newline",
            });
          }
        }
      }

      if (
        paragraph.charStart >= 0 &&
        paragraph.charEnd <= bodyCodePoints.length &&
        paragraph.charStart < paragraph.charEnd
      ) {
        const slice = validationSliceByCodePoint(
          sequence.normalizedBodyText,
          paragraph.charStart,
          paragraph.charEnd,
        );
        if (slice !== paragraph.text) {
          ctx.addIssue({
            code: "custom",
            path: ["paragraphs", index, "text"],
            message: "text must equal the code point slice of normalizedBodyText",
          });
        }
      }
    });

    const last = sequence.paragraphs[sequence.paragraphs.length - 1];
    if (last !== undefined && last.charEnd !== bodyCodePoints.length) {
      ctx.addIssue({
        code: "custom",
        path: ["paragraphs", sequence.paragraphs.length - 1, "charEnd"],
        message: "last paragraph charEnd must equal the code point length of normalizedBodyText",
      });
    }
  });

export type NormalizedParagraphSequence = z.infer<typeof normalizedParagraphSequenceSchema>;
