import { z } from "zod";

import {
  FIXED_LENGTH_OVERLAP_CHARS,
  FIXED_LENGTH_SPLIT_VERSION,
  fixedLengthChunkSizeSchema,
} from "../config/split.ts";
import { validationCodePointLength } from "../structure/primitives.ts";
import {
  chunkPageStatusSchema,
  countVisibleCharsForContract,
  pageSpanSchema,
  pageUnavailableReasonSchema,
  refineChunkPageSpans,
} from "./chunk.ts";

/**
 * 固定长度切分基线契约（REQ-M4-001 F-05 / AC-08、计划 v3.1 §3.3；算法 `baseline-fixed-v1`）。
 *
 * - 独立编号域 `fchk_`：`fchk_` + 16 位小写 hex（可选确定性碰撞后缀 `_2`、`_3`…）；
 *   **不改** `chunk.ts` 既有 `chunkIdSchema`（`chk_`），不复用结构感知编号。
 * - 与结构感知片段共用坐标 / 字数口径：`charStart` / `charEnd` 为相对 `normalizedBodyText`
 *   的 Unicode 码点偏移、左闭右开；`text` 为精确码点切片；`charCount` 为 `visible-v1`
 *   可见字符数（不计 `WHITESPACE_CODE_POINTS`）；页码复用 `computePageSpans` 语义。
 * - 固定长度基线按可见字符窗口硬切、重叠 100 字、切点回退字素簇边界、允许跨章
 *   （`chapterBoundaryKind` 恒为 `unattached`）、无 `minChars` 下限（末片可短）。
 * - 本文件只做契约校验；算法唯一实现在 `@handout/deterministic/src/split/fixed-length.ts`。
 */

export const FIXED_LENGTH_CHUNK_ID_REGEX = /^fchk_[0-9a-f]{16}(?:_[0-9]+)?$/;
export const fixedLengthChunkIdSchema = z.string().regex(FIXED_LENGTH_CHUNK_ID_REGEX);
export type FixedLengthChunkId = z.infer<typeof fixedLengthChunkIdSchema>;

/**
 * 固定长度基线片段（与模块 2 `Chunk` 共享坐标 / 字数 / 页码语义的子集；无结构路径字段）。
 * 固定长度片段允许跨章，`chapterBoundaryKind` 恒为 `unattached`。
 */
export const fixedLengthChunkSchema = z
  .object({
    chunkId: fixedLengthChunkIdSchema,
    handoutVersionId: z.string().min(1),
    orderIndex: z.number().int().min(1), // 讲义内按阅读顺序 1..N 连续递增
    text: z.string().min(1), // 严格等于 normalizedBodyText 码点切片 [charStart, charEnd)
    charStart: z.number().int().min(0),
    charEnd: z.number().int().min(1),
    charCount: z.number().int().min(1), // visible-v1 可见字符数
    chapterBoundaryKind: z.literal("unattached"),
    pageStatus: chunkPageStatusSchema,
    pageStart: z.number().int().min(1).nullable(),
    pageEnd: z.number().int().min(1).nullable(),
    pageSpans: z.array(pageSpanSchema).nullable(),
    pageUnavailableReason: pageUnavailableReasonSchema.nullable(),
    prevChunkId: fixedLengthChunkIdSchema.nullable(),
    nextChunkId: fixedLengthChunkIdSchema.nullable(),
  })
  .strict()
  .superRefine((chunk, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };

    const textCodePointLength = validationCodePointLength(chunk.text);
    if (chunk.charStart >= chunk.charEnd) {
      addIssue(["charEnd"], "charEnd must be > charStart");
    } else if (chunk.charEnd - chunk.charStart !== textCodePointLength) {
      addIssue(["charEnd"], "charEnd - charStart must equal the code point length of chunk text");
    }
    if (chunk.charCount !== countVisibleCharsForContract(chunk.text)) {
      addIssue(["charCount"], "charCount must equal the visible-v1 count of chunk text");
    }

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
          "pageUnavailableReason must be PAGE_INFO_UNAVAILABLE when pageStatus is unavailable",
        );
      }
      return;
    }

    if (chunk.pageUnavailableReason !== null) {
      addIssue(
        ["pageUnavailableReason"],
        "pageUnavailableReason must be null when pageStatus is available",
      );
    }
    if (chunk.pageStart === null || chunk.pageEnd === null || chunk.pageSpans === null) {
      addIssue(
        ["pageStatus"],
        "pageStart / pageEnd / pageSpans must be non-null when pageStatus is available",
      );
      return;
    }
    refineChunkPageSpans(
      chunk.pageSpans,
      { charEnd: textCodePointLength, pageStart: chunk.pageStart, pageEnd: chunk.pageEnd },
      addIssue,
    );
  });
export type FixedLengthChunk = z.infer<typeof fixedLengthChunkSchema>;

/** 固定长度切分结果（纯确定性输出；同一输入 + 配置逐字节一致）。 */
export const fixedLengthChunkingResultSchema = z
  .object({
    algorithmVersion: z.literal(FIXED_LENGTH_SPLIT_VERSION),
    handoutVersionId: z.string().min(1),
    chunkSize: fixedLengthChunkSizeSchema,
    overlapChars: z.literal(FIXED_LENGTH_OVERLAP_CHARS),
    chunks: z.array(fixedLengthChunkSchema),
  })
  .strict()
  .superRefine((result, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    const seenChunkIds = new Set<string>();
    result.chunks.forEach((chunk, index) => {
      if (chunk.orderIndex !== index + 1) {
        addIssue(["chunks", index, "orderIndex"], "chunks orderIndex must be 1..N sequential");
      }
      if (chunk.handoutVersionId !== result.handoutVersionId) {
        addIssue(
          ["chunks", index, "handoutVersionId"],
          "chunk handoutVersionId must equal result handoutVersionId",
        );
      }
      if (seenChunkIds.has(chunk.chunkId)) {
        addIssue(["chunks", index, "chunkId"], "chunkId must be unique within the result");
      }
      seenChunkIds.add(chunk.chunkId);
      const expectedPrev = index === 0 ? null : (result.chunks[index - 1]?.chunkId ?? null);
      const expectedNext =
        index === result.chunks.length - 1 ? null : (result.chunks[index + 1]?.chunkId ?? null);
      if (chunk.prevChunkId !== expectedPrev) {
        addIssue(
          ["chunks", index, "prevChunkId"],
          "prevChunkId must point to the previous chunk (or null for the first chunk)",
        );
      }
      if (chunk.nextChunkId !== expectedNext) {
        addIssue(
          ["chunks", index, "nextChunkId"],
          "nextChunkId must point to the next chunk (or null for the last chunk)",
        );
      }
    });
  });
export type FixedLengthChunkingResult = z.infer<typeof fixedLengthChunkingResultSchema>;
