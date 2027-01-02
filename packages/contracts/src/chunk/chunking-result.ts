import { z } from "zod";

import {
  chunkIdRuleVersionSchema,
  chunkingParamsSchema,
  graphemeRuleVersionSchema,
  oversizeSplitRuleVersionSchema,
  sentenceBoundaryRuleVersionSchema,
  splitAlgorithmVersionSchema,
  visibleCharRuleVersionSchema,
  type ChunkingParams,
} from "../config/chunking.ts";
import { schemaVersionSchema, sha256HexSchema } from "../structure/primitives.ts";
import {
  CHUNK_SHORT_REASONS,
  chunkSchema,
  shortChunkReasonSchema,
  type Chunk,
  type ShortChunkReason,
} from "./chunk.ts";

/**
 * 切分结果、绑定、统计、持久化包装与过期状态契约（FOMA-31 计划 v2 §3.3）。
 *
 * - `ChunkingResult` 为纯确定性输出（不含时钟 / 耗时 / 重复顶层 `handoutVersionId`），
 *   同一输入 + 配置 + 算法版本规范化序列化后逐字节一致。
 * - `superRefine` 不变量见 `chunkingResultSchema` / `chunkingFileSchema` / `chunkingStatusSchema`。
 */

export const NO_BODY_TEXT_MESSAGE = "讲义无可用正文，未生成片段";

/** `shortChunkReason` → `oversizedSplit` 的固定关系（非短片段的 `null` 不在此表中）。 */
const OVERSIZED_SPLIT_BY_SHORT_REASON: Record<ShortChunkReason, boolean> = {
  SHORT_CHAPTER: false,
  UNSPLITTABLE_SENTENCE: false,
  OVERSIZED_SENTENCE_SPLIT: true,
};

export const chunkingRuleVersionsSchema = z
  .object({
    sentenceBoundary: sentenceBoundaryRuleVersionSchema,
    visibleChar: visibleCharRuleVersionSchema,
    grapheme: graphemeRuleVersionSchema,
    oversizeSplit: oversizeSplitRuleVersionSchema,
    chunkId: chunkIdRuleVersionSchema,
  })
  .strict();
export type ChunkingRuleVersions = z.infer<typeof chunkingRuleVersionsSchema>;

export const chunkingBindingSchema = z
  .object({
    handoutVersionId: z.string().min(1),
    structureVersion: z.number().int().min(1),
    structureContentHash: sha256HexSchema, // 唯一来源：模块 1 meta.json 的 contentHash
    normalizedBodyDigest: sha256HexSchema, // sha256(utf8(normalizedBodyText))
    algorithmVersion: splitAlgorithmVersionSchema,
    ruleVersions: chunkingRuleVersionsSchema,
    params: chunkingParamsSchema,
  })
  .strict();
export type ChunkingBinding = z.infer<typeof chunkingBindingSchema>;

export const chunkingNoticeSchema = z
  .object({
    code: z.literal("NO_BODY_TEXT"),
    message: z.string().min(1), // 展示文案；UI 以 code 为准
  })
  .strict();
export type ChunkingNotice = z.infer<typeof chunkingNoticeSchema>;

export const chunkingStatsSchema = z
  .object({
    chunkCount: z.number().int().min(0),
    inBudgetCount: z.number().int().min(0), // minChars <= charCount <= maxChars
    belowMinCount: z.number().int().min(0),
    // 键集合由 CHUNK_SHORT_REASONS 派生的穷尽 record（缺键 / 多余键均拒绝）
    belowMinByReason: z.record(shortChunkReasonSchema, z.number().int().min(0)),
    oversizedSplitChunkCount: z.number().int().min(0),
    emptyChapterCount: z.number().int().min(0), // 根下第一层标题节点中未产生片段的边界节点数
    aboveMaxCount: z.number().int().min(0), // 恒为 0（不变量断言字段）
  })
  .strict()
  .superRefine((stats, ctx) => {
    if (stats.aboveMaxCount !== 0) {
      ctx.addIssue({
        code: "custom",
        path: ["aboveMaxCount"],
        message: "stats.aboveMaxCount must be 0",
      });
    }
    const belowMinByReasonSum =
      stats.belowMinByReason.SHORT_CHAPTER +
      stats.belowMinByReason.UNSPLITTABLE_SENTENCE +
      stats.belowMinByReason.OVERSIZED_SENTENCE_SPLIT;
    if (belowMinByReasonSum !== stats.belowMinCount) {
      ctx.addIssue({
        code: "custom",
        path: ["belowMinByReason"],
        message: "sum of belowMinByReason must equal belowMinCount",
      });
    }
    if (stats.inBudgetCount + stats.belowMinCount !== stats.chunkCount) {
      ctx.addIssue({
        code: "custom",
        path: ["chunkCount"],
        message: "inBudgetCount + belowMinCount must equal chunkCount",
      });
    }
    if (stats.oversizedSplitChunkCount > stats.chunkCount) {
      ctx.addIssue({
        code: "custom",
        path: ["oversizedSplitChunkCount"],
        message: "oversizedSplitChunkCount must be <= chunkCount",
      });
    }
  });
export type ChunkingStats = z.infer<typeof chunkingStatsSchema>;

/**
 * 契约层内部复用：按 `params` 校验单个片段的预算 / `shortChunkReason` / `oversizedSplit` 关系。
 * `basePath` 为片段在容器中的路径（如 `["chunks", 0]`）；结果与 `chunk:listChunks` 响应共用。
 */
export function refineChunkBudget(
  chunk: Chunk,
  params: ChunkingParams,
  basePath: (string | number)[],
  report: (path: (string | number)[], message: string) => void,
): void {
  if (chunk.charCount > params.maxChars) {
    report([...basePath, "charCount"], "chunk charCount must be <= params.maxChars");
  }
  if ((chunk.shortChunkReason === null) !== chunk.charCount >= params.minChars) {
    report(
      [...basePath, "shortChunkReason"],
      "shortChunkReason must be null iff charCount >= params.minChars",
    );
  }
  if (chunk.shortChunkReason !== null) {
    const expectedOversizedSplit = OVERSIZED_SPLIT_BY_SHORT_REASON[chunk.shortChunkReason];
    if (chunk.oversizedSplit !== expectedOversizedSplit) {
      report(
        [...basePath, "oversizedSplit"],
        `oversizedSplit must be ${String(expectedOversizedSplit)} for ${chunk.shortChunkReason}`,
      );
    }
  }
}

/**
 * 片段序列批内校验（chunkingResultSchema 与同步载荷 `chunks` 共用）：
 * chunkId 唯一、handoutVersionId 与绑定一致、预算 / shortChunkReason / oversizedSplit（refineChunkBudget）、
 * orderIndex 连续 1..N、prevChunkId / nextChunkId 双向链。
 */
export function refineChunkSequence(
  chunks: readonly Chunk[],
  binding: Pick<ChunkingBinding, "handoutVersionId" | "params">,
  basePath: (string | number)[],
  report: (path: (string | number)[], message: string) => void,
): void {
  const seenChunkIds = new Map<string, number>();
  chunks.forEach((chunk, index) => {
    const firstIndex = seenChunkIds.get(chunk.chunkId);
    if (firstIndex !== undefined) {
      report(
        [...basePath, index, "chunkId"],
        `chunkId must be unique within a result (duplicates chunks[${firstIndex}])`,
      );
    } else {
      seenChunkIds.set(chunk.chunkId, index);
    }

    if (chunk.handoutVersionId !== binding.handoutVersionId) {
      report(
        [...basePath, index, "handoutVersionId"],
        "chunk handoutVersionId must equal binding.handoutVersionId",
      );
    }
    refineChunkBudget(chunk, binding.params, [...basePath, index], report);

    if (chunk.orderIndex !== index + 1) {
      report([...basePath, index, "orderIndex"], "orderIndex must be consecutive 1..N");
    }
    const prevChunk = chunks[index - 1];
    const expectedPrevChunkId = prevChunk === undefined ? null : prevChunk.chunkId;
    if (chunk.prevChunkId !== expectedPrevChunkId) {
      report(
        [...basePath, index, "prevChunkId"],
        prevChunk === undefined
          ? "first chunk prevChunkId must be null"
          : "prevChunkId must equal the previous chunkId",
      );
    }
    const nextChunk = chunks[index + 1];
    const expectedNextChunkId = nextChunk === undefined ? null : nextChunk.chunkId;
    if (chunk.nextChunkId !== expectedNextChunkId) {
      report(
        [...basePath, index, "nextChunkId"],
        nextChunk === undefined
          ? "last chunk nextChunkId must be null"
          : "nextChunkId must equal the following chunkId",
      );
    }
  });
}

export const chunkingResultSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    binding: chunkingBindingSchema,
    status: z.literal("succeeded"),
    chunks: z.array(chunkSchema), // 按阅读顺序；无正文时 []
    stats: chunkingStatsSchema,
    notice: chunkingNoticeSchema.nullable(),
  })
  .strict()
  .superRefine((result, ctx) => {
    const addIssue = (path: (string | number)[], message: string) => {
      ctx.addIssue({ code: "custom", path, message });
    };
    const { binding, chunks, stats, notice } = result;
    const { minChars, maxChars } = binding.params;

    refineChunkSequence(chunks, binding, ["chunks"], addIssue);
    let inBudgetCount = 0;
    let belowMinCount = 0;
    let oversizedSplitCount = 0;
    const belowMinByReason: Record<ShortChunkReason, number> = {
      SHORT_CHAPTER: 0,
      UNSPLITTABLE_SENTENCE: 0,
      OVERSIZED_SENTENCE_SPLIT: 0,
    };
    chunks.forEach((chunk) => {
      if (chunk.charCount >= minChars && chunk.charCount <= maxChars) inBudgetCount += 1;
      if (chunk.charCount < minChars) belowMinCount += 1;
      if (chunk.oversizedSplit) oversizedSplitCount += 1;
      if (chunk.shortChunkReason !== null) belowMinByReason[chunk.shortChunkReason] += 1;
    });

    // stats 与 chunks 计数一致（aboveMaxCount 与 belowMinByReason 之和由 chunkingStatsSchema 校验）
    if (stats.chunkCount !== chunks.length) {
      addIssue(["stats", "chunkCount"], "stats.chunkCount must equal chunks.length");
    }
    if (stats.inBudgetCount !== inBudgetCount) {
      addIssue(
        ["stats", "inBudgetCount"],
        "stats.inBudgetCount must equal the number of in-budget chunks",
      );
    }
    if (stats.belowMinCount !== belowMinCount) {
      addIssue(
        ["stats", "belowMinCount"],
        "stats.belowMinCount must equal the number of chunks below minChars",
      );
    }
    for (const reason of CHUNK_SHORT_REASONS) {
      if (stats.belowMinByReason[reason] !== belowMinByReason[reason]) {
        addIssue(
          ["stats", "belowMinByReason", reason],
          `stats.belowMinByReason.${reason} must equal the number of chunks with that shortChunkReason`,
        );
      }
    }
    if (stats.oversizedSplitChunkCount !== oversizedSplitCount) {
      addIssue(
        ["stats", "oversizedSplitChunkCount"],
        "stats.oversizedSplitChunkCount must equal the number of oversizedSplit chunks",
      );
    }

    // notice ⇔ 空片段
    if (chunks.length === 0) {
      if (notice === null) {
        addIssue(["notice"], "notice with code NO_BODY_TEXT is required when chunks is empty");
      }
    } else if (notice !== null) {
      addIssue(["notice"], "notice must be null when chunks is non-empty");
    }
  });
export type ChunkingResult = z.infer<typeof chunkingResultSchema>;

export const chunkingRunSchema = z
  .object({
    computedAt: z.string().datetime(), // 主进程注入；不参与确定性相等比较
    durationMs: z.number().int().min(0), // 主进程注入；不参与确定性相等比较
  })
  .strict();
export type ChunkingRun = z.infer<typeof chunkingRunSchema>;

export const chunkingFileSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    binding: chunkingBindingSchema,
    run: chunkingRunSchema,
    result: chunkingResultSchema,
  })
  .strict()
  .superRefine((file, ctx) => {
    // 两侧均已经由同一 strict `chunkingBindingSchema` 解析（键集合与顺序固定），可直接比较序列化结果
    if (JSON.stringify(file.result.binding) !== JSON.stringify(file.binding)) {
      ctx.addIssue({
        code: "custom",
        path: ["result", "binding"],
        message: "result.binding must deeply equal file binding",
      });
    }
  });
export type ChunkingFile = z.infer<typeof chunkingFileSchema>;

export const CHUNK_STALE_REASONS = [
  "STRUCTURE_VERSION_CHANGED",
  "STRUCTURE_CONTENT_CHANGED",
  "BODY_DIGEST_CHANGED",
  "ALGORITHM_VERSION_CHANGED",
  "RULE_VERSION_CHANGED",
  "PARAMS_CHANGED",
] as const;
export const chunkingStaleReasonSchema = z.enum(CHUNK_STALE_REASONS);
export type ChunkingStaleReason = z.infer<typeof chunkingStaleReasonSchema>;

export const chunkingMetaSchema = z
  .object({
    ...chunkingBindingSchema.shape,
    chunkCount: z.number().int().min(0),
    ...chunkingRunSchema.shape,
  })
  .strict();
export type ChunkingMeta = z.infer<typeof chunkingMetaSchema>;

export const chunkingStatusSchema = z
  .object({
    status: z.enum(["missing", "current", "stale"]),
    reasons: z.array(chunkingStaleReasonSchema),
    meta: chunkingMetaSchema.nullable(),
  })
  .strict()
  .superRefine((status, ctx) => {
    const addIssue = (path: (string | number)[], message: string) => {
      ctx.addIssue({ code: "custom", path, message });
    };
    if (new Set(status.reasons).size !== status.reasons.length) {
      addIssue(["reasons"], "reasons must not contain duplicates");
    }
    if (status.status === "missing") {
      if (status.reasons.length !== 0) {
        addIssue(["reasons"], "reasons must be empty when status is missing");
      }
      if (status.meta !== null) {
        addIssue(["meta"], "meta must be null when status is missing");
      }
      return;
    }
    if (status.meta === null) {
      addIssue(["meta"], `meta is required when status is ${status.status}`);
    }
    if (status.status === "current" && status.reasons.length !== 0) {
      addIssue(["reasons"], "reasons must be empty when status is current");
    }
    if (status.status === "stale" && status.reasons.length === 0) {
      addIssue(["reasons"], "reasons must be non-empty when status is stale");
    }
  });
export type ChunkingStatus = z.infer<typeof chunkingStatusSchema>;
