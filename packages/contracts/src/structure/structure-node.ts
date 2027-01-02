import { z } from "zod";

import {
  NODE_LEVEL_BY_TYPE,
  nodeLevelSchema,
  nodeTypeSchema,
  validationCodePointLength,
} from "./primitives.ts";

/**
 * 结构树节点（计划 v3 §二）。
 *
 * - 章 / 节 / 小节（非段落）：`title` 非空、`text` 为 `null`；`charStart` / `charEnd` 为后代段落跨度
 *   （无后代段落时同为 `null`）；`pageStart` / `pageEnd` 为自身锚点与后代锚点并集。
 * - 段落：`text` 非空、`title` 为 `null`；`charStart` / `charEnd` 非空且
 *   `charEnd - charStart === codePointLength(text)`；`childIds` 恒为空数组。
 */
export const structureNodeSchema = z
  .object({
    nodeId: z.string().min(1),
    nodeType: nodeTypeSchema,
    level: nodeLevelSchema,
    title: z.string().min(1).nullable(),
    text: z.string().min(1).nullable(),
    parentId: z.string().min(1),
    childIds: z.array(z.string().min(1)),
    pageStart: z.number().int().min(1),
    pageEnd: z.number().int().min(1),
    charStart: z.number().int().min(0).nullable(),
    charEnd: z.number().int().min(1).nullable(),
  })
  .superRefine((node, ctx) => {
    const expectedLevel = NODE_LEVEL_BY_TYPE[node.nodeType];
    if (node.level !== expectedLevel) {
      ctx.addIssue({
        code: "custom",
        path: ["level"],
        message: `level must be ${String(expectedLevel)} for nodeType ${node.nodeType}`,
      });
    }
    if (node.pageEnd < node.pageStart) {
      ctx.addIssue({
        code: "custom",
        path: ["pageEnd"],
        message: "pageEnd must be greater than or equal to pageStart",
      });
    }
    if (new Set(node.childIds).size !== node.childIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["childIds"],
        message: "childIds must not contain duplicates",
      });
    }

    if (node.nodeType === "paragraph") {
      if (node.title !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["title"],
          message: "paragraph node title must be null",
        });
      }
      if (node.text === null) {
        ctx.addIssue({
          code: "custom",
          path: ["text"],
          message: "paragraph node text must be a non-empty string",
        });
      } else if (node.text.includes("\n")) {
        ctx.addIssue({
          code: "custom",
          path: ["text"],
          message: "text must not contain newline characters",
        });
      }
      if (node.childIds.length > 0) {
        ctx.addIssue({
          code: "custom",
          path: ["childIds"],
          message: "paragraph node must be a leaf (childIds must be empty)",
        });
      }
      if (node.charStart === null && node.charEnd === null) {
        ctx.addIssue({
          code: "custom",
          path: ["charStart"],
          message: "paragraph node requires non-null charStart and charEnd",
        });
      } else if (node.charStart === null) {
        ctx.addIssue({
          code: "custom",
          path: ["charStart"],
          message: "paragraph node requires non-null charStart",
        });
      } else if (node.charEnd === null) {
        ctx.addIssue({
          code: "custom",
          path: ["charEnd"],
          message: "paragraph node requires non-null charEnd",
        });
      } else if (node.charEnd <= node.charStart) {
        ctx.addIssue({
          code: "custom",
          path: ["charEnd"],
          message: "charEnd must be greater than charStart",
        });
      } else if (
        node.text !== null &&
        node.charEnd - node.charStart !== validationCodePointLength(node.text)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["charEnd"],
          message: "charEnd - charStart must equal the Unicode code point length of text",
        });
      }
      return;
    }

    // 章 / 节 / 小节（非段落节点）
    if (node.text !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["text"],
        message: "heading node text must be null",
      });
    }
    if (node.title === null) {
      ctx.addIssue({
        code: "custom",
        path: ["title"],
        message: "heading node title must be a non-empty string",
      });
    } else if (node.title.includes("\n")) {
      ctx.addIssue({
        code: "custom",
        path: ["title"],
        message: "title must not contain newline characters",
      });
    }
    if ((node.charStart === null) !== (node.charEnd === null)) {
      ctx.addIssue({
        code: "custom",
        path: ["charStart"],
        message: "charStart and charEnd must both be null or both be numbers",
      });
    } else if (node.charStart !== null && node.charEnd !== null && node.charEnd <= node.charStart) {
      ctx.addIssue({
        code: "custom",
        path: ["charEnd"],
        message: "charEnd must be greater than charStart when both are non-null",
      });
    }
  });

export type StructureNode = z.infer<typeof structureNodeSchema>;
