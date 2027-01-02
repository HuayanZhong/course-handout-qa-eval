import { z } from "zod";

/**
 * 结构感知切分配置契约（FOMA-31 计划 v2 §3.3）。
 *
 * - `ChunkingParams` 只定义形状与约束，**不写 `.default()`**；默认值唯一来源是
 *   `@handout/deterministic` 的 `DEFAULT_CHUNKING_PARAMS`（600 / 800 / 0）。
 * - `WHITESPACE_CODE_POINTS` 是 `visible-v1` 空白码点单一规则表：契约层 `superRefine`
 *   复算 `charCount === visibleCharCount(text)` 与 deterministic `text/visible-chars.ts`
 *   共用本表；算法实现只在 deterministic。
 * - 版本字段以字面量类型 / schema 暴露，deterministic 侧常量以 `satisfies` 对齐（同源）。
 */

/** `visible-v1` 空白码点单表（Unicode 码点，升序）：不计入可见字符数。 */
export const WHITESPACE_CODE_POINTS: readonly number[] = Object.freeze([
  0x0009, // TAB
  0x000a, // LF
  0x000b, // VT
  0x000c, // FF
  0x000d, // CR
  0x0020, // SPACE
  0x0085, // NEL
  0x00a0, // NO-BREAK SPACE
  0x1680, // OGHAM SPACE MARK
  0x2000,
  0x2001,
  0x2002,
  0x2003,
  0x2004,
  0x2005,
  0x2006,
  0x2007,
  0x2008,
  0x2009,
  0x200a,
  0x2028, // LINE SEPARATOR
  0x2029, // PARAGRAPH SEPARATOR
  0x202f, // NARROW NO-BREAK SPACE
  0x205f, // MEDIUM MATHEMATICAL SPACE
  0x3000, // IDEOGRAPHIC SPACE（全角空格）
]);

export const SPLIT_ALGORITHM_VERSIONS = ["split-v1"] as const;
export const splitAlgorithmVersionSchema = z.enum(SPLIT_ALGORITHM_VERSIONS);
export type SplitAlgorithmVersion = z.infer<typeof splitAlgorithmVersionSchema>;

export const SENTENCE_BOUNDARY_RULE_VERSIONS = ["sentence-v1"] as const;
export const sentenceBoundaryRuleVersionSchema = z.enum(SENTENCE_BOUNDARY_RULE_VERSIONS);
export type SentenceBoundaryRuleVersion = z.infer<typeof sentenceBoundaryRuleVersionSchema>;

export const VISIBLE_CHAR_RULE_VERSIONS = ["visible-v1"] as const;
export const visibleCharRuleVersionSchema = z.enum(VISIBLE_CHAR_RULE_VERSIONS);
export type VisibleCharRuleVersion = z.infer<typeof visibleCharRuleVersionSchema>;

export const GRAPHEME_RULE_VERSIONS = ["grapheme-v1"] as const;
export const graphemeRuleVersionSchema = z.enum(GRAPHEME_RULE_VERSIONS);
export type GraphemeRuleVersion = z.infer<typeof graphemeRuleVersionSchema>;

export const OVERSIZE_SPLIT_RULE_VERSIONS = ["oversize-v1"] as const;
export const oversizeSplitRuleVersionSchema = z.enum(OVERSIZE_SPLIT_RULE_VERSIONS);
export type OversizeSplitRuleVersion = z.infer<typeof oversizeSplitRuleVersionSchema>;

export const CHUNK_ID_RULE_VERSIONS = ["chunkid-v1"] as const;
export const chunkIdRuleVersionSchema = z.enum(CHUNK_ID_RULE_VERSIONS);
export type ChunkIdRuleVersion = z.infer<typeof chunkIdRuleVersionSchema>;

/**
 * 切分参数（无默认值）。
 * 引擎校验顺序：`schemaVersion` → `overlapChars !== 0` → `ChunkingParams` schema，
 * 以确保 `SCHEMA_VERSION_UNSUPPORTED` / `OVERLAP_NOT_ZERO` / `MIN_GREATER_THAN_MAX`
 * 不被吞成通用 `CHUNK_INPUT_INVALID`。
 */
export const chunkingParamsSchema = z
  .object({
    minChars: z.number().int().min(1),
    maxChars: z.number().int().min(1),
    overlapChars: z.literal(0),
  })
  .strict()
  .superRefine((params, ctx) => {
    if (params.minChars > params.maxChars) {
      ctx.addIssue({
        code: "custom",
        path: ["minChars"],
        message: "minChars must be <= maxChars",
      });
    }
  });
export type ChunkingParams = z.infer<typeof chunkingParamsSchema>;

/**
 * IPC 入参（`chunk:start.params`）用的参数**形状**：只校验严格对象与整数字段，不应用语义约束。
 * `overlapChars !== 0`、`minChars` / `maxChars` 非正或 `minChars > maxChars` 交由引擎按
 * `CHUNK_OVERLAP_UNSUPPORTED / OVERLAP_NOT_ZERO`、`CHUNK_CONFIG_INVALID / MIN_CHARS_INVALID |
 * MAX_CHARS_INVALID | MIN_GREATER_THAN_MAX` 有序映射（避免被入参层先吞成 `IPC_INVALID_ARGUMENT`）。
 */
export const chunkingParamsInputSchema = z
  .object({
    minChars: z.number().int(),
    maxChars: z.number().int(),
    overlapChars: z.number().int(),
  })
  .strict();
export type ChunkingParamsInput = z.infer<typeof chunkingParamsInputSchema>;
