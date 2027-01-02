import { z } from "zod";

import { WHITESPACE_CODE_POINTS } from "../config/chunking.ts";
import {
  nodeTypeSchema,
  pageSegmentSchema,
  validationCodePointLength,
} from "../structure/primitives.ts";

/**
 * 片段 `Chunk` 契约（FOMA-31 计划 v2 §3.3）。
 *
 * - 全部偏移为相对 `normalizedBodyText` 的 **Unicode 码点**偏移、左闭右开。
 * - `chunkId` = `chk_` + SHA-256 前 16 位小写 hex（碰撞时按阅读顺序对后出现者追加 `_2`、`_3`…）。
 * - `charCount` 按 `visible-v1` 口径计可见字符（不计 `WHITESPACE_CODE_POINTS` 中的空白码点）。
 */

export const CHUNK_BOUNDARY_UNATTACHED = "__unattached__" as const;

export const CHUNK_ID_REGEX = /^chk_[0-9a-f]{16}(?:_[0-9]+)?$/;
export const chunkIdSchema = z.string().regex(CHUNK_ID_REGEX);

export const chunkBoundaryKindSchema = z.enum(["node", "unattached"]);
export type ChunkBoundaryKind = z.infer<typeof chunkBoundaryKindSchema>;

export const structurePathEntrySchema = z
  .object({
    nodeId: z.string().min(1),
    nodeType: nodeTypeSchema,
    title: z.string().min(1).nullable(),
  })
  .strict();
export type StructurePathEntry = z.infer<typeof structurePathEntrySchema>;

/**
 * 片段内码点偏移的页子区间（`[0, codePointLength(text))`，按页升序连续覆盖整个片段）。
 * 复用 `pageSegmentSchema` 的 `{ page, charStart, charEnd }` 形状与 `charEnd > charStart` 约束。
 */
export const pageSpanSchema = pageSegmentSchema;
export type PageSpan = z.infer<typeof pageSpanSchema>;

export const CHUNK_SHORT_REASONS = [
  "SHORT_CHAPTER",
  "UNSPLITTABLE_SENTENCE",
  "OVERSIZED_SENTENCE_SPLIT",
] as const;
export const shortChunkReasonSchema = z.enum(CHUNK_SHORT_REASONS);
export type ShortChunkReason = z.infer<typeof shortChunkReasonSchema>;

export const pageUnavailableReasonSchema = z.literal("PAGE_INFO_UNAVAILABLE");
export type PageUnavailableReason = z.infer<typeof pageUnavailableReasonSchema>;

export const chunkPageStatusSchema = z.enum(["available", "unavailable"]);
export type ChunkPageStatus = z.infer<typeof chunkPageStatusSchema>;

const WHITESPACE_CODE_POINT_SET: ReadonlySet<number> = new Set(WHITESPACE_CODE_POINTS);

/**
 * 契约层 `superRefine` 用可见字符计数（与 deterministic `text/visible-chars.ts` 共用同一
 * `WHITESPACE_CODE_POINTS` 表；码点长度用 `validationCodePointLength`；算法唯一实现仍在
 * deterministic；供本包内固定长度 / 评测片段契约复用）。
 */
export function countVisibleCharsForContract(text: string): number {
  let count = 0;
  for (let index = 0; index < text.length;) {
    const codePoint = text.codePointAt(index);
    if (codePoint === undefined) break;
    index += codePoint > 0xffff ? 2 : 1;
    if (!WHITESPACE_CODE_POINT_SET.has(codePoint)) {
      count += 1;
    }
  }
  return count;
}

/**
 * 片段页子区间连续覆盖、页号非降、首尾与 pageStart/pageEnd 一致；
 * `expected.charEnd === null` 时跳过末页 charEnd 校验（由调用方按片段文本长度校验）。
 * 供模块 2 Chunk、固定长度片段与评测片段契约共用。
 */
export function refineChunkPageSpans(
  spans: readonly PageSpan[],
  expected: { charEnd: number | null; pageStart: number; pageEnd: number },
  report: (path: (string | number)[], message: string) => void,
): void {
  if (expected.pageStart > expected.pageEnd) {
    report(["pageEnd"], "pageEnd must be >= pageStart");
  }
  const first = spans[0];
  if (first === undefined) {
    report(["pageSpans"], "pageSpans must be non-empty");
    return;
  }
  if (first.charStart !== 0) {
    report(["pageSpans", 0, "charStart"], "first pageSpan charStart must be 0");
  }
  if (first.page !== expected.pageStart) {
    report(["pageStart"], "pageStart must equal the first pageSpan page");
  }
  for (let index = 1; index < spans.length; index += 1) {
    const prev = spans[index - 1];
    const cur = spans[index];
    if (prev === undefined || cur === undefined) continue;
    if (cur.charStart !== prev.charEnd) {
      report(
        ["pageSpans", index, "charStart"],
        "pageSpans must be contiguous (charStart === previous charEnd)",
      );
    }
    if (cur.page < prev.page) {
      report(["pageSpans", index, "page"], "pageSpans pages must be non-decreasing");
    }
  }
  const last = spans[spans.length - 1];
  if (last !== undefined) {
    if (expected.charEnd !== null && last.charEnd !== expected.charEnd) {
      report(
        ["pageSpans", spans.length - 1, "charEnd"],
        "last pageSpan charEnd must equal the code point length of chunk text",
      );
    }
    if (last.page !== expected.pageEnd) {
      report(["pageEnd"], "pageEnd must equal the last pageSpan page");
    }
  }
}

export const chunkSchema = z
  .object({
    chunkId: chunkIdSchema,
    handoutVersionId: z.string().min(1),
    orderIndex: z.number().int().min(1), // 讲义内按阅读顺序 1..N 连续递增
    text: z.string().min(1), // 严格等于 normalizedBodyText 码点切片 [charStart, charEnd)
    charStart: z.number().int().min(0),
    charEnd: z.number().int().min(1),
    charCount: z.number().int().min(1), // visible-v1 可见字符数
    chapterBoundaryKind: chunkBoundaryKindSchema,
    chapterBoundaryNodeId: z.string().min(1), // unattached 时恒为 CHUNK_BOUNDARY_UNATTACHED
    startNodeId: z.string().min(1),
    endNodeId: z.string().min(1),
    startParagraphId: z.string().min(1),
    endParagraphId: z.string().min(1),
    startPath: z.array(structurePathEntrySchema).min(1),
    endPath: z.array(structurePathEntrySchema).min(1),
    coveredNodeIds: z.array(z.string().min(1)).min(1),
    pageStatus: chunkPageStatusSchema,
    pageStart: z.number().int().min(1).nullable(),
    pageEnd: z.number().int().min(1).nullable(),
    pageSpans: z.array(pageSpanSchema).nullable(),
    pageUnavailableReason: pageUnavailableReasonSchema.nullable(),
    oversizedSplit: z.boolean(), // 片段是否包含超长句拆分单元
    shortChunkReason: shortChunkReasonSchema.nullable(),
    prevChunkId: chunkIdSchema.nullable(),
    nextChunkId: chunkIdSchema.nullable(),
  })
  .strict()
  .superRefine((chunk, ctx) => {
    const addIssue = (path: (string | number)[], message: string) => {
      ctx.addIssue({ code: "custom", path, message });
    };

    // 起止结构节点 = 首 / 末段落节点
    if (chunk.startNodeId !== chunk.startParagraphId) {
      addIssue(["startNodeId"], "startNodeId must equal startParagraphId");
    }
    if (chunk.endNodeId !== chunk.endParagraphId) {
      addIssue(["endNodeId"], "endNodeId must equal endParagraphId");
    }

    // 边界组标识与类型一一对应
    if (chunk.chapterBoundaryKind === "unattached") {
      if (chunk.chapterBoundaryNodeId !== CHUNK_BOUNDARY_UNATTACHED) {
        addIssue(
          ["chapterBoundaryNodeId"],
          `unattached chunk chapterBoundaryNodeId must be ${CHUNK_BOUNDARY_UNATTACHED}`,
        );
      }
    } else if (chunk.chapterBoundaryNodeId === CHUNK_BOUNDARY_UNATTACHED) {
      addIssue(
        ["chapterBoundaryNodeId"],
        `node chunk chapterBoundaryNodeId must not be ${CHUNK_BOUNDARY_UNATTACHED}`,
      );
    }

    // 路径与覆盖节点一致性：startPath/endPath 为首 / 末段落 pathNodeIds 映射
    const firstStartPath = chunk.startPath[0];
    const lastStartPath = chunk.startPath[chunk.startPath.length - 1];
    const firstEndPath = chunk.endPath[0];
    const lastEndPath = chunk.endPath[chunk.endPath.length - 1];
    if (lastStartPath?.nodeId !== chunk.startParagraphId) {
      addIssue(["startPath"], "startPath must end with startParagraphId");
    }
    if (lastEndPath?.nodeId !== chunk.endParagraphId) {
      addIssue(["endPath"], "endPath must end with endParagraphId");
    }
    if (lastStartPath !== undefined && lastStartPath.nodeType !== "paragraph") {
      addIssue(["startPath"], "last startPath entry must be a paragraph node");
    }
    if (lastEndPath !== undefined && lastEndPath.nodeType !== "paragraph") {
      addIssue(["endPath"], "last endPath entry must be a paragraph node");
    }
    // 路径条目语义：标题节点 title 非空、段落节点 title 为 null 且只能作为末项
    for (const [fieldName, path] of [
      ["startPath", chunk.startPath],
      ["endPath", chunk.endPath],
    ] as const) {
      path.forEach((entry, entryIndex) => {
        if (entry.nodeType === "paragraph") {
          if (entry.title !== null) {
            addIssue([fieldName, entryIndex, "title"], "paragraph path entry title must be null");
          }
          if (entryIndex !== path.length - 1) {
            addIssue(
              [fieldName, entryIndex, "nodeType"],
              "paragraph path entry must be the last entry",
            );
          }
        } else if (entry.title === null) {
          addIssue([fieldName, entryIndex, "title"], "heading path entry title must not be null");
        }
      });
    }
    if (chunk.chapterBoundaryKind === "node") {
      if (firstStartPath !== undefined && firstStartPath.nodeType === "paragraph") {
        addIssue(
          ["startPath", 0, "nodeType"],
          "node-boundary chunk startPath must not start with a paragraph node",
        );
      }
      if (firstEndPath !== undefined && firstEndPath.nodeType === "paragraph") {
        addIssue(
          ["endPath", 0, "nodeType"],
          "node-boundary chunk endPath must not start with a paragraph node",
        );
      }
      if (firstStartPath !== undefined && firstStartPath.nodeId !== chunk.chapterBoundaryNodeId) {
        addIssue(
          ["startPath", 0, "nodeId"],
          "node-boundary chunk startPath must start with chapterBoundaryNodeId",
        );
      }
      if (firstEndPath !== undefined && firstEndPath.nodeId !== chunk.chapterBoundaryNodeId) {
        addIssue(
          ["endPath", 0, "nodeId"],
          "node-boundary chunk endPath must start with chapterBoundaryNodeId",
        );
      }
      if (!chunk.coveredNodeIds.includes(chunk.chapterBoundaryNodeId)) {
        addIssue(
          ["coveredNodeIds"],
          "coveredNodeIds must include the chapterBoundaryNodeId for node-boundary chunks",
        );
      }
    } else {
      if (chunk.startPath.length !== 1 || firstStartPath?.nodeId !== chunk.startParagraphId) {
        addIssue(["startPath"], "unattached chunk startPath must be [startParagraphId]");
      }
      if (chunk.endPath.length !== 1 || firstEndPath?.nodeId !== chunk.endParagraphId) {
        addIssue(["endPath"], "unattached chunk endPath must be [endParagraphId]");
      }
    }
    if (!chunk.coveredNodeIds.includes(chunk.startNodeId)) {
      addIssue(["coveredNodeIds"], "coveredNodeIds must include startNodeId");
    }
    if (!chunk.coveredNodeIds.includes(chunk.endNodeId)) {
      addIssue(["coveredNodeIds"], "coveredNodeIds must include endNodeId");
    }
    if (chunk.coveredNodeIds.includes(CHUNK_BOUNDARY_UNATTACHED)) {
      addIssue(["coveredNodeIds"], `coveredNodeIds must not include ${CHUNK_BOUNDARY_UNATTACHED}`);
    }
    if (new Set(chunk.coveredNodeIds).size !== chunk.coveredNodeIds.length) {
      addIssue(["coveredNodeIds"], "coveredNodeIds must not contain duplicates");
    }
    for (const pathNodeId of [
      ...chunk.startPath.map((entry) => entry.nodeId),
      ...chunk.endPath.map((entry) => entry.nodeId),
    ]) {
      if (!chunk.coveredNodeIds.includes(pathNodeId)) {
        addIssue(["coveredNodeIds"], `coveredNodeIds must include path node ${pathNodeId}`);
      }
    }

    // 码点区间、正文长度与可见字符计数
    const textCodePointLength = validationCodePointLength(chunk.text);
    const recomputedCharCount = countVisibleCharsForContract(chunk.text);
    if (chunk.charStart >= chunk.charEnd) {
      addIssue(["charEnd"], "charEnd must be > charStart");
    } else if (chunk.charEnd - chunk.charStart !== textCodePointLength) {
      addIssue(["charEnd"], "charEnd - charStart must equal the code point length of chunk text");
    }
    if (chunk.charCount !== recomputedCharCount) {
      addIssue(["charCount"], "charCount must equal the visible-v1 count of chunk text");
    }

    // 页码状态与字段一一对应
    if (chunk.pageStatus === "unavailable") {
      if (chunk.pageStart !== null || chunk.pageEnd !== null || chunk.pageSpans !== null) {
        addIssue(
          ["pageStatus"],
          "pageStart / pageEnd / pageSpans must be null when pageStatus is unavailable",
        );
      }
      if (chunk.pageUnavailableReason !== "PAGE_INFO_UNAVAILABLE") {
        addIssue(
          ["pageUnavailableReason"],
          'pageUnavailableReason must be "PAGE_INFO_UNAVAILABLE" when pageStatus is unavailable',
        );
      }
      return;
    }

    if (
      chunk.pageStart === null ||
      chunk.pageEnd === null ||
      chunk.pageSpans === null ||
      chunk.pageUnavailableReason !== null
    ) {
      addIssue(
        ["pageStatus"],
        "pageStart / pageEnd / pageSpans must be non-null and pageUnavailableReason null when pageStatus is available",
      );
      return;
    }
    refineChunkPageSpans(
      chunk.pageSpans,
      {
        charEnd: textCodePointLength,
        pageStart: chunk.pageStart,
        pageEnd: chunk.pageEnd,
      },
      addIssue,
    );
  });
export type Chunk = z.infer<typeof chunkSchema>;
