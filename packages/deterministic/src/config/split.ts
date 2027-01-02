/**
 * 判分配置快照 `split` 分组默认值与按模式合并（模块 4，REQ-M4-001 §6.2 / AC-26）。
 *
 * - 默认值唯一来源在此（`@handout/contracts` 的 `splitConfigSchema` 只校验完整快照、不写默认值字面量）；
 * - 版本枚举 / 三档 `chunkSize` / 重叠字数与契约同源（契约 `config/split.ts` 导出常量，本文件复用）；
 * - `structure_aware` 沿用模块 2 切分预算（600 / 800 / 0、`split-v1` 与规则版本）；
 * - `fixed_length` 必须显式给出 `chunkSize ∈ {500, 800, 1000}`，`overlapChars` 缺省 100 且仅允许 100，
 *   不继承 `structure_aware` 的 `overlapChars = 0`；
 * - 本文件只放纯常量与纯函数（不读环境变量、不读时钟 / 随机源）。
 */

import {
  FIXED_LENGTH_CHUNK_SIZES as CONTRACT_FIXED_LENGTH_CHUNK_SIZES,
  FIXED_LENGTH_OVERLAP_CHARS as CONTRACT_FIXED_LENGTH_OVERLAP_CHARS,
  FIXED_LENGTH_SPLIT_VERSION as CONTRACT_FIXED_LENGTH_SPLIT_VERSION,
  type FixedLengthChunkSize,
  type FixedLengthRuleVersions,
  type SplitConfig,
  type SplitMode,
  type StructureAwareSplitConfig,
} from "@handout/contracts";

import {
  CHUNK_RULE_VERSIONS,
  DEFAULT_CHUNKING_PARAMS,
  GRAPHEME_RULE_VERSION,
  SPLIT_ALGORITHM_VERSION,
  VISIBLE_CHAR_RULE_VERSION,
} from "./chunking.ts";
import { stripUndefinedEntries } from "./retrieval.ts";

/** 批次切分模式（`structure_aware` 结构感知重切 / `fixed_length` 固定长度基线）。 */
export const SPLIT_MODES = [
  "structure_aware",
  "fixed_length",
] as const satisfies readonly SplitMode[];

/** 结构感知切分默认配置（与模块 2 `DEFAULT_CHUNKING_PARAMS` / 版本常量同源）。 */
export const DEFAULT_SPLIT_CONFIG = {
  mode: "structure_aware",
  ...DEFAULT_CHUNKING_PARAMS,
  algorithmVersion: SPLIT_ALGORITHM_VERSION,
  ruleVersions: CHUNK_RULE_VERSIONS,
} as const satisfies StructureAwareSplitConfig;

/** 固定长度基线三档窗口（可见字符数）；与契约 `FIXED_LENGTH_CHUNK_SIZES` 同源。 */
export const FIXED_LENGTH_CHUNK_SIZES = CONTRACT_FIXED_LENGTH_CHUNK_SIZES;
export type { FixedLengthChunkSize };

/** 固定长度基线固定重叠可见字符数（仅允许 100）。 */
export const FIXED_LENGTH_OVERLAP_CHARS = CONTRACT_FIXED_LENGTH_OVERLAP_CHARS;

/** 固定长度基线切分算法版本（`baseline-fixed-v1`，与契约同源）。 */
export const FIXED_LENGTH_SPLIT_VERSION = CONTRACT_FIXED_LENGTH_SPLIT_VERSION;

/** 固定长度基线规则版本（仅 visible / grapheme 两条规则，复用模块 2 版本常量）。 */
export const FIXED_LENGTH_RULE_VERSIONS = {
  visibleChar: VISIBLE_CHAR_RULE_VERSION,
  grapheme: GRAPHEME_RULE_VERSION,
} as const satisfies FixedLengthRuleVersions;

/** 校验 `chunkSize` 是否为固定长度基线允许的三档之一。 */
export function isFixedLengthChunkSize(value: unknown): value is FixedLengthChunkSize {
  return (FIXED_LENGTH_CHUNK_SIZES as readonly unknown[]).includes(value);
}

/** 构造默认结构感知切分配置（可覆盖；覆盖值为 `undefined` 时忽略）。 */
export function buildDefaultStructureAwareSplitConfig(
  overrides: Readonly<Record<string, unknown>> | null | undefined = undefined,
): Record<string, unknown> {
  return {
    ...DEFAULT_SPLIT_CONFIG,
    ruleVersions: { ...CHUNK_RULE_VERSIONS },
    ...stripUndefinedEntries(overrides),
  };
}

/**
 * 构造固定长度基线切分配置（可覆盖；覆盖值为 `undefined` 时忽略）。
 * 不提供 `chunkSize` 默认值：缺失时保持缺失，由契约 schema 报 `VALIDATION_ERROR`。
 */
export function buildFixedLengthSplitConfig(
  overrides: Readonly<Record<string, unknown>> | null | undefined = undefined,
): Record<string, unknown> {
  return {
    mode: "fixed_length",
    overlapChars: FIXED_LENGTH_OVERLAP_CHARS,
    algorithmVersion: FIXED_LENGTH_SPLIT_VERSION,
    ruleVersions: { ...FIXED_LENGTH_RULE_VERSIONS },
    ...stripUndefinedEntries(overrides),
  };
}

/**
 * 按 `mode` 合并 `split` 分组默认值（供配置快照创建 / 校验前使用）。
 * - 缺省 / `structure_aware` → 结构感知默认值；
 * - `fixed_length` → 固定长度默认值（不继承 `overlapChars = 0`，`chunkSize` 必须显式）；
 * - 未知 `mode` → 原样返回（交给契约 schema 拒绝）。
 */
export function mergeSplitConfigDefaults(
  raw: Readonly<Record<string, unknown>> | null | undefined,
): Record<string, unknown> {
  if (raw === null || raw === undefined) {
    return buildDefaultStructureAwareSplitConfig();
  }
  const entries = stripUndefinedEntries(raw);
  if (entries.mode === undefined || entries.mode === "structure_aware") {
    return buildDefaultStructureAwareSplitConfig(entries);
  }
  if (entries.mode === "fixed_length") {
    return buildFixedLengthSplitConfig(entries);
  }
  return entries;
}

/** 默认切分配置（结构感知）；与 `mergeSplitConfigDefaults(undefined)` 一致。 */
export function buildDefaultSplitConfig(
  overrides: Readonly<Record<string, unknown>> | null | undefined = undefined,
): Record<string, unknown> {
  return mergeSplitConfigDefaults(overrides);
}

/** 默认切分配置的契约类型（`SplitConfig`）。 */
export type { SplitConfig };
