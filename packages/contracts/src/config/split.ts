import { z } from "zod";

import { chunkingRuleVersionsSchema } from "../chunk/chunking-result.ts";
import {
  graphemeRuleVersionSchema,
  SPLIT_ALGORITHM_VERSIONS,
  splitAlgorithmVersionSchema,
  visibleCharRuleVersionSchema,
} from "./chunking.ts";

/**
 * 批次切分配置契约（REQ-M4-001 §6.2、计划 v3.1 §3.3）。
 *
 * - `splitConfigSchema` 为**独立新 schema**（判别联合 `mode`），供配置快照 `config.split` 使用；
 *   既有 `chunkingParamsSchema`（模块 2 `ChunkingBinding` / IPC 用）原样不动。
 * - 两个分支均 `.strict()`，**不写 `.default()`**；默认值唯一来源是
 *   `@handout/deterministic/src/config/split.ts`（`DEFAULT_SPLIT_CONFIG` 600 / 800 / 0、
 *   `FIXED_LENGTH_CHUNK_SIZES` 500 / 800 / 1000、`FIXED_LENGTH_OVERLAP_CHARS` 100、
 *   `FIXED_LENGTH_SPLIT_VERSION` `baseline-fixed-v1`）。
 * - `fixed_length` 必须显式给出 `chunkSize ∈ {500, 800, 1000}`，`overlapChars` 仅允许 100
 *   （不继承 `structure_aware` 的 0）；`structure_aware` 沿用模块 2 预算（`minChars <= maxChars`、
 *   `overlapChars = 0`、`algorithmVersion = "split-v1"`）。
 * - 版本字面量是契约枚举的一部分（与 deterministic 常量同源），不属于默认值。
 */

/** 结构感知切分算法版本（沿用模块 2）。 */
export const STRUCTURE_AWARE_SPLIT_VERSION = SPLIT_ALGORITHM_VERSIONS[0];
/** 固定长度切分基线算法版本（DD-09，归本模块）。 */
export const FIXED_LENGTH_SPLIT_VERSION = "baseline-fixed-v1" as const;
/** 固定长度基线三档 `chunkSize`（字）。 */
export const FIXED_LENGTH_CHUNK_SIZES = [500, 800, 1000] as const;
/** 固定长度基线重叠字数（固定 100）。 */
export const FIXED_LENGTH_OVERLAP_CHARS = 100 as const;

export const splitModeSchema = z.enum(["structure_aware", "fixed_length"]);
export type SplitMode = z.infer<typeof splitModeSchema>;

export const fixedLengthChunkSizeSchema = z.union([
  z.literal(500),
  z.literal(800),
  z.literal(1000),
]);
export type FixedLengthChunkSize = z.infer<typeof fixedLengthChunkSizeSchema>;

/** `structure_aware` 分支（`ruleVersions` 复用模块 2 `chunkingRuleVersionsSchema`）。 */
export const structureAwareSplitConfigSchema = z
  .object({
    mode: z.literal("structure_aware"),
    minChars: z.number().int().min(1),
    maxChars: z.number().int().min(1),
    overlapChars: z.literal(0),
    algorithmVersion: splitAlgorithmVersionSchema,
    ruleVersions: chunkingRuleVersionsSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.minChars > value.maxChars) {
      ctx.addIssue({
        code: "custom",
        path: ["minChars"],
        message: "minChars must be <= maxChars",
      });
    }
  });
export type StructureAwareSplitConfig = z.infer<typeof structureAwareSplitConfigSchema>;

/** 固定长度基线规则版本（可见字符计数 `visible-v1` + 字素簇边界 `grapheme-v1`）。 */
export const fixedLengthRuleVersionsSchema = z
  .object({
    visibleChar: visibleCharRuleVersionSchema,
    grapheme: graphemeRuleVersionSchema,
  })
  .strict();
export type FixedLengthRuleVersions = z.infer<typeof fixedLengthRuleVersionsSchema>;

/** `fixed_length` 分支（`chunkSize` 必填、`overlapChars` 仅 100、跨章 `unattached`）。 */
export const fixedLengthSplitConfigSchema = z
  .object({
    mode: z.literal("fixed_length"),
    chunkSize: fixedLengthChunkSizeSchema,
    overlapChars: z.literal(FIXED_LENGTH_OVERLAP_CHARS),
    algorithmVersion: z.literal(FIXED_LENGTH_SPLIT_VERSION),
    ruleVersions: fixedLengthRuleVersionsSchema,
  })
  .strict();
export type FixedLengthSplitConfig = z.infer<typeof fixedLengthSplitConfigSchema>;

export const splitConfigSchema = z.discriminatedUnion("mode", [
  structureAwareSplitConfigSchema,
  fixedLengthSplitConfigSchema,
]);
export type SplitConfig = z.infer<typeof splitConfigSchema>;
