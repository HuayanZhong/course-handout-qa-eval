import { z } from "zod";

import {
  FIXED_LENGTH_SPLIT_VERSION,
  fixedLengthRuleVersionsSchema,
  STRUCTURE_AWARE_SPLIT_VERSION,
  splitModeSchema,
} from "../config/split.ts";
import { chunkingRuleVersionsSchema } from "../chunk/chunking-result.ts";
import {
  CHUNK_BOUNDARY_UNATTACHED,
  chunkBoundaryKindSchema,
  chunkIdSchema,
  chunkPageStatusSchema,
  countVisibleCharsForContract,
  pageSpanSchema,
  pageUnavailableReasonSchema,
  refineChunkPageSpans,
  structurePathEntrySchema,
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
    // 规则版本按 splitMode 收窄（与 config/split.ts 同源；具体分支一致性在 chunk 级 superRefine 校验）
    ruleVersions: z.union([chunkingRuleVersionsSchema, fixedLengthRuleVersionsSchema]),
    pageStatus: chunkPageStatusSchema,
    pageStart: z.number().int().min(1).nullable(),
    pageEnd: z.number().int().min(1).nullable(),
    pageSpans: z.array(pageSpanSchema).nullable(),
    pageUnavailableReason: pageUnavailableReasonSchema.nullable(),
    startNodeId: optionalNullableId,
    endNodeId: optionalNullableId,
    startParagraphId: optionalNullableId,
    endParagraphId: optionalNullableId,
    chapterBoundaryKind: chunkBoundaryKindSchema.nullable().optional(),
    chapterBoundaryNodeId: optionalNullableId,
    chapterId: optionalNullableId,
    sectionId: optionalNullableId,
    subsectionId: optionalNullableId,
    // 结构路径（与模块 2 Chunk.startPath/endPath 同形；findBatchChunks 由 startPath 生成 headingPath）
    startPath: z.array(structurePathEntrySchema).nullable().optional(),
    endPath: z.array(structurePathEntrySchema).nullable().optional(),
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
    refineChunkPageSpans(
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
      if (!chunkingRuleVersionsSchema.safeParse(chunk.chunkMeta.ruleVersions).success) {
        addIssue(
          ["chunkMeta", "ruleVersions"],
          "structure_aware ruleVersions must match chunkingRuleVersionsSchema",
        );
      }
      if (
        chunk.chunkMeta.startPath === null ||
        chunk.chunkMeta.startPath === undefined ||
        chunk.chunkMeta.startPath.length === 0 ||
        chunk.chunkMeta.endPath === null ||
        chunk.chunkMeta.endPath === undefined ||
        chunk.chunkMeta.endPath.length === 0
      ) {
        addIssue(
          ["chunkMeta", "startPath"],
          "structure_aware chunkMeta requires non-empty startPath and endPath",
        );
      } else {
        const boundaryKind = chunk.chunkMeta.chapterBoundaryKind;
        const boundaryNodeId = chunk.chunkMeta.chapterBoundaryNodeId;
        if (boundaryKind === "node" && boundaryNodeId === CHUNK_BOUNDARY_UNATTACHED) {
          addIssue(
            ["chunkMeta", "chapterBoundaryNodeId"],
            "node-boundary chunk chapterBoundaryNodeId must not be __unattached__",
          );
        }
        if (boundaryKind === "unattached") {
          if (boundaryNodeId !== CHUNK_BOUNDARY_UNATTACHED) {
            addIssue(
              ["chunkMeta", "chapterBoundaryNodeId"],
              "unattached chunk chapterBoundaryNodeId must be __unattached__",
            );
          }
          for (const [pathKey, path] of [
            ["startPath", chunk.chunkMeta.startPath],
            ["endPath", chunk.chunkMeta.endPath],
          ] as const) {
            if (path.length !== 1 || path[0]?.nodeType !== "paragraph") {
              addIssue(
                ["chunkMeta", pathKey],
                "unattached chunk path must be a single paragraph entry",
              );
            }
          }
        }
        if (boundaryKind === "node") {
          if (
            chunk.chunkMeta.startPath[0]?.nodeType === "paragraph" ||
            chunk.chunkMeta.endPath[0]?.nodeType === "paragraph"
          ) {
            addIssue(
              ["chunkMeta", "startPath"],
              "node-boundary chunk path must not start with a paragraph entry",
            );
          }
          if (
            boundaryNodeId !== null &&
            boundaryNodeId !== undefined &&
            (chunk.chunkMeta.startPath[0]?.nodeId !== boundaryNodeId ||
              chunk.chunkMeta.endPath[0]?.nodeId !== boundaryNodeId)
          ) {
            addIssue(
              ["chunkMeta", "startPath"],
              "node-boundary chunk startPath[0]/endPath[0] nodeId must equal chapterBoundaryNodeId",
            );
          }
        }
        for (const [pathKey, path] of [
          ["startPath", chunk.chunkMeta.startPath],
          ["endPath", chunk.chunkMeta.endPath],
        ] as const) {
          path.forEach((entry, entryIndex) => {
            if (entry.nodeType === "paragraph") {
              if (entry.title !== null) {
                addIssue(
                  ["chunkMeta", pathKey, entryIndex, "title"],
                  "paragraph path entry title must be null",
                );
              }
              if (entryIndex !== path.length - 1) {
                addIssue(
                  ["chunkMeta", pathKey, entryIndex, "nodeType"],
                  "paragraph path entry must be the last entry",
                );
              }
            } else if (entry.title === null) {
              addIssue(
                ["chunkMeta", pathKey, entryIndex, "title"],
                "heading path entry title must not be null",
              );
            }
          });
          const lastEntry = path[path.length - 1];
          if (lastEntry !== undefined && lastEntry.nodeType !== "paragraph") {
            addIssue(["chunkMeta", pathKey], "last path entry must be a paragraph entry");
          }
        }
      }
      if (
        chunk.chunkMeta.structureVersion === null ||
        chunk.chunkMeta.structureContentHash === null ||
        chunk.chunkMeta.startNodeId === null ||
        chunk.chunkMeta.startNodeId === undefined ||
        chunk.chunkMeta.endNodeId === null ||
        chunk.chunkMeta.endNodeId === undefined ||
        chunk.chunkMeta.startParagraphId === null ||
        chunk.chunkMeta.startParagraphId === undefined ||
        chunk.chunkMeta.endParagraphId === null ||
        chunk.chunkMeta.endParagraphId === undefined ||
        chunk.chunkMeta.chapterBoundaryKind === null ||
        chunk.chunkMeta.chapterBoundaryKind === undefined ||
        chunk.chunkMeta.chapterBoundaryNodeId === null ||
        chunk.chunkMeta.chapterBoundaryNodeId === undefined
      ) {
        addIssue(
          ["chunkMeta"],
          "structure_aware chunkMeta requires structureVersion / structureContentHash / node path fields",
        );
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
      if (!fixedLengthRuleVersionsSchema.safeParse(chunk.chunkMeta.ruleVersions).success) {
        addIssue(
          ["chunkMeta", "ruleVersions"],
          "fixed_length ruleVersions must match fixedLengthRuleVersionsSchema",
        );
      }
      const structureMetaValues = [
        chunk.chunkMeta.structureVersion,
        chunk.chunkMeta.structureContentHash,
        chunk.chunkMeta.startNodeId,
        chunk.chunkMeta.endNodeId,
        chunk.chunkMeta.startParagraphId,
        chunk.chunkMeta.endParagraphId,
        chunk.chunkMeta.chapterBoundaryKind,
        chunk.chunkMeta.chapterBoundaryNodeId,
        chunk.chunkMeta.chapterId,
        chunk.chunkMeta.sectionId,
        chunk.chunkMeta.subsectionId,
        chunk.chunkMeta.startPath,
        chunk.chunkMeta.endPath,
      ];
      if (structureMetaValues.some((value) => value !== null && value !== undefined)) {
        addIssue(["chunkMeta"], "fixed_length chunkMeta must not carry structure path fields");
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
