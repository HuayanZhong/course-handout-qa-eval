import type { ChunkingBinding, ChunkingParams, ChunkingStaleReason } from "@handout/contracts";

import { sha256Hex } from "../citation/sha256.ts";
import { canonicalJson } from "../structure/canonicalize.ts";
import {
  CHUNK_RULE_VERSIONS,
  DEFAULT_CHUNKING_PARAMS,
  SPLIT_ALGORITHM_VERSION,
} from "../config/chunking.ts";

/**
 * 切分结果过期判定与正文摘要（模块 2，D-3 / AC-15）。
 *
 * - `normalizedBodyDigest = sha256(utf8(normalizedBodyText))`（纯 TS SHA-256）；
 * - `isChunkingStale(binding, current)`：逐项比较并输出有序原因集合（空数组即 `current`）；
 * - `current` 中 `structureVersion` / `structureContentHash` 取自主进程读取的当前 `meta.json`，
 *   `normalizedBodyDigest` 用当前正文计算，版本 / 参数取自当前构建常量与配置。
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

/** 当前输入 / 版本 / 参数快照（用于与已存 `binding` 比较）。 */
export interface ChunkingCurrent {
  structureVersion: number;
  structureContentHash: string;
  normalizedBodyDigest: string;
  algorithmVersion: ChunkingBinding["algorithmVersion"];
  ruleVersions: ChunkingBinding["ruleVersions"];
  params: ChunkingParams;
}

/** 计算规范化正文摘要（小写 64 位 hex）。 */
export function computeNormalizedBodyDigest(normalizedBodyText: string): string {
  return sha256Hex(normalizedBodyText);
}

/**
 * 判断已存 `binding` 相对当前快照是否过期；返回有序原因（按契约顺序），空数组表示最新（`current`）。
 */
export function isChunkingStale(
  binding: ChunkingBinding,
  current: ChunkingCurrent,
): ChunkingStaleReason[] {
  const reasons: ChunkingStaleReason[] = [];
  if (binding.structureVersion !== current.structureVersion) {
    reasons.push("STRUCTURE_VERSION_CHANGED");
  }
  if (binding.structureContentHash !== current.structureContentHash) {
    reasons.push("STRUCTURE_CONTENT_CHANGED");
  }
  if (binding.normalizedBodyDigest !== current.normalizedBodyDigest) {
    reasons.push("BODY_DIGEST_CHANGED");
  }
  if (binding.algorithmVersion !== current.algorithmVersion) {
    reasons.push("ALGORITHM_VERSION_CHANGED");
  }
  if (canonicalJson(binding.ruleVersions) !== canonicalJson(current.ruleVersions)) {
    reasons.push("RULE_VERSION_CHANGED");
  }
  if (canonicalJson(binding.params) !== canonicalJson(current.params)) {
    reasons.push("PARAMS_CHANGED");
  }
  return reasons;
}

/** 由当前输入构造 `ChunkingCurrent`（正文摘要由正文计算；参数缺省用默认参数；版本取当前构建常量）。 */
export function createChunkingCurrent(input: {
  structureVersion: number;
  structureContentHash: string;
  normalizedBodyText: string;
  params?: Partial<ChunkingParams>;
}): ChunkingCurrent {
  return {
    structureVersion: input.structureVersion,
    structureContentHash: input.structureContentHash,
    normalizedBodyDigest: computeNormalizedBodyDigest(input.normalizedBodyText),
    algorithmVersion: SPLIT_ALGORITHM_VERSION,
    ruleVersions: { ...CHUNK_RULE_VERSIONS },
    params: {
      minChars: input.params?.minChars ?? DEFAULT_CHUNKING_PARAMS.minChars,
      maxChars: input.params?.maxChars ?? DEFAULT_CHUNKING_PARAMS.maxChars,
      overlapChars: 0,
    },
  };
}
