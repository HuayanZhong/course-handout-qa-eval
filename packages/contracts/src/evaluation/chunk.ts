import { z } from "zod";

import { WHITESPACE_CODE_POINTS } from "../config/chunking.ts";
import {
  FIXED_LENGTH_SPLIT_VERSION,
  STRUCTURE_AWARE_SPLIT_VERSION,
  splitModeSchema,
} from "../config/split.ts";
import {
  chunkIdSchema,
  chunkPageStatusSchema,
  pageSpanSchema,
  type PageSpan,
} from "../chunk/chunk.ts";
import { fixedLengthChunkIdSchema } from "../chunk/fixed-length.ts";
import {
  isoTimestampSchema,
  sha256HexSchema,
  validationCodePointLength,
} from "../structure/primitives.ts";

/**
 * 批次专用片段集契约（`evaluation_batch_chunk`；REQ-M4-001 F-05 / AC-08、计划 v3.1 §3.8）。
 *
 * - 名称按 M1 钉死：表 `evaluation_batch_chunk`、contract `evaluationBatchChunkSchema`；
 * - `chunkId = chunkIdSchema | fixedLengthChunkIdSchema`（`chk_` 结构感知 / `fchk_` 固定长度基线）；
 *   `splitMode` 与 `algorithmVersion` / 编号域必须一致（不得用结构感知结果伪装基线）；
 * - P0 始终按快照 `split` 重建，`indexStatus` 常值 `ready`（append-only 单事务就绪，无 `pendingIndex`）；
 *   `chunkMeta` 保留规则版本 / 页码 / `pageSpans` / 结构路径与节点 / 前后指针 /
 *   `normalizedBodyDigest` / 结构修订等元数据（jsonb，strict 对象，写入前校验）。
 */

const WHITESPACE_CODE_POINT_SET: ReadonlySet<number> = new Set(WHITESPACE_CODE_POINTS);

function countVisibleCharsForContract(text: string): number {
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

function addPageSpanIssues(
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

const optionalNullableId = z.string().min(1).nullable().optional();

/**
 * `chunk_meta` 契约：页码 / 规则版本 / 结构归属 / 指针 / 正文摘要 / 结构修订。
 * 固定长度基线片段无结构路径字段（`null` 或省略）。
 */
export const evaluationBatchChunkMetaSchema = z
  .object({
    normalizedBodyDigest: sha256HexSchema,
    structureVersion: z.number().int().min(1).nullable(),
    structureContentHash: sha256HexSchema.nullable(),
    ruleVersions: z
      .record(z.string(), z.string().trim().min(1))
      .refine((value) => Object.keys(value).length > 0, {
        message: "ruleVersions must contain at least one rule version",
      }),
    pageStatus: chunkPageStatusSchema,
    pageStart: z.number().int().min(1).nullable(),
    pageEnd: z.number().int().min(1).nullable(),
    pageSpans: z.array(pageSpanSchema).nullable(),
    pageUnavailableReason: z.string().min(1).nullable(),
    startNodeId: optionalNullableId,
    endNodeId: optionalNullableId,
    startParagraphId: optionalNullableId,
    endParagraphId: optionalNullableId,
    chapterBoundaryKind: z.enum(["node", "unattached"]).nullable().optional(),
    chapterBoundaryNodeId: optionalNullableId,
    chapterId: optionalNullableId,
    sectionId: optionalNullableId,
    subsectionId: optionalNullableId,
    prevChunkId: optionalNullableId,
    nextChunkId: optionalNullableId,
  })
  .strict()
  .superRefine((meta, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    if (meta.pageStatus === "unavailable") {
      if (meta.pageStart !== null || meta.pageEnd !== null || meta.pageSpans !== null) {
        addIssue(
          ["pageStatus"],
          "pageStart / pageEnd / pageSpans must be null when pageStatus is unavailable",
        );
      }
      if (meta.pageUnavailableReason === null) {
        addIssue(
          ["pageUnavailableReason"],
          "pageUnavailableReason is required when pageStatus is unavailable",
        );
      }
      return;
    }
    if (meta.pageUnavailableReason !== null) {
      addIssue(
        ["pageUnavailableReason"],
        "pageUnavailableReason must be null when pageStatus is available",
      );
    }
    if (meta.pageStart === null || meta.pageEnd === null || meta.pageSpans === null) {
      addIssue(
        ["pageStatus"],
        "pageStart / pageEnd / pageSpans must be non-null when pageStatus is available",
      );
      return;
    }
    addPageSpanIssues(
      meta.pageSpans,
      { charEnd: null, pageStart: meta.pageStart, pageEnd: meta.pageEnd },
      addIssue,
    );
  });
export type EvaluationBatchChunkMeta = z.infer<typeof evaluationBatchChunkMetaSchema>;

export const evaluationBatchChunkIdSchema = z.union([chunkIdSchema, fixedLengthChunkIdSchema]);
export type EvaluationBatchChunkId = z.infer<typeof evaluationBatchChunkIdSchema>;

export const evaluationBatchChunkSchema = z
  .object({
    id: z.string().uuid(),
    workspaceId: z.string().uuid(),
    batchId: z.string().uuid(),
    handoutVersionId: z.string().uuid(),
    chunkId: evaluationBatchChunkIdSchema,
    orderIndex: z.number().int().min(1),
    text: z.string().min(1),
    charStart: z.number().int().min(0),
    charEnd: z.number().int().min(1),
    charCount: z.number().int().min(1),
    splitMode: splitModeSchema,
    algorithmVersion: z.union([
      z.literal(STRUCTURE_AWARE_SPLIT_VERSION),
      z.literal(FIXED_LENGTH_SPLIT_VERSION),
    ]),
    chunkMeta: evaluationBatchChunkMetaSchema,
    embeddingModelVersion: z.string().trim().min(1),
    tokenizerVersion: z.string().trim().min(1),
    indexStatus: z.literal("ready"),
    createdAt: isoTimestampSchema,
  })
  .strict()
  .superRefine((chunk, ctx) => {
    const addIssue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: "custom", path, message });
    };
    if (chunk.splitMode === "structure_aware") {
      if (chunk.algorithmVersion !== STRUCTURE_AWARE_SPLIT_VERSION) {
        addIssue(
          ["algorithmVersion"],
          `splitMode=structure_aware requires algorithmVersion=${STRUCTURE_AWARE_SPLIT_VERSION}`,
        );
      }
      if (!chunkIdSchema.safeParse(chunk.chunkId).success) {
        addIssue(["chunkId"], "structure_aware chunkId must use chk_ domain");
      }
    } else {
      if (chunk.algorithmVersion !== FIXED_LENGTH_SPLIT_VERSION) {
        addIssue(
          ["algorithmVersion"],
          `splitMode=fixed_length requires algorithmVersion=${FIXED_LENGTH_SPLIT_VERSION}`,
        );
      }
      if (!fixedLengthChunkIdSchema.safeParse(chunk.chunkId).success) {
        addIssue(["chunkId"], "fixed_length chunkId must use fchk_ domain");
      }
    }

    const textCodePointLength = validationCodePointLength(chunk.text);
    if (chunk.charStart >= chunk.charEnd) {
      addIssue(["charEnd"], "charEnd must be > charStart");
    } else if (chunk.charEnd - chunk.charStart !== textCodePointLength) {
      addIssue(["charEnd"], "charEnd - charStart must equal the code point length of chunk text");
    }
    if (chunk.charCount !== countVisibleCharsForContract(chunk.text)) {
      addIssue(["charCount"], "charCount must equal the visible-v1 count of chunk text");
    }
    if (
      chunk.chunkMeta.pageStatus === "available" &&
      chunk.chunkMeta.pageSpans !== null &&
      chunk.chunkMeta.pageSpans[chunk.chunkMeta.pageSpans.length - 1]?.charEnd !==
        textCodePointLength
    ) {
      addIssue(
        ["chunkMeta", "pageSpans"],
        "last pageSpan charEnd must equal the code point length of chunk text",
      );
    }
  });
export type EvaluationBatchChunk = z.infer<typeof evaluationBatchChunkSchema>;
