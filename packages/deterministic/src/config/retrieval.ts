/**
 * 检索默认值常量（单一来源）。
 *
 * 架构师 C4-2：`@handout/contracts` 的配置快照 schema 只校验完整快照、不写默认值字面量；
 * 调用方先把本文件的默认值合并进快照，再交给 contracts schema 解析，避免两处默认值漂移。
 * 本文件只放纯常量与纯函数（不读环境变量、不读时钟）。
 */

import { TOKENIZER_VERSION } from "../retrieval/tokenizer.ts";

/** 检索参数默认值（REQ-M3-001 §6.2 / AC-33）。 */
export const RETRIEVAL_DEFAULTS = {
  topK: 8,
  vectorCandidateLimit: 30,
  ftsCandidateLimit: 30,
  fusionTopN: 20,
  rrfK: 60,
  compositeAlpha: 0.7,
  compositeBeta: 0.3,
  minVectorSimilarity: 0.35,
  rerankEnabled: false,
  rerankTopN: 20,
  queryRewriteEnabled: false,
  embeddingTimeoutMs: 15000,
  rerankTimeoutMs: 30000,
  queryRewriteTimeoutMs: 15000,
} as const;

/** 默认向量模型版本（Qwen3-Embedding-8B，1024 维；进配置快照与 trace，与索引元数据比对）。 */
export const DEFAULT_EMBEDDING_MODEL_VERSION = "qwen3-embedding-8b";

/** 默认分词器版本：与确定性分词器实现同源。 */
export const DEFAULT_TOKENIZER_VERSION = TOKENIZER_VERSION;

/** 与索引元数据比对、决定 `INDEX_NOT_READY` 的版本字段。 */
export const RETRIEVAL_INDEX_VERSION_KEYS = ["embeddingModelVersion", "tokenizerVersion"] as const;

export type RetrievalIndexVersionKey = (typeof RETRIEVAL_INDEX_VERSION_KEYS)[number];

/** 去掉值为 `undefined` 的键，避免缺省覆盖默认值（`null` 保留，表示显式可空）。 */
export function stripUndefinedEntries(
  input: Readonly<Record<string, unknown>> | null | undefined,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (input === null || input === undefined) {
    return result;
  }
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

export type RetrievalConfigWithDefaults = typeof RETRIEVAL_DEFAULTS & {
  embeddingModelVersion: string;
  tokenizerVersion: string;
  rerankModelVersion: string | null;
};

/** 构造默认检索配置（可覆盖；覆盖值为 `undefined` 时忽略）。 */
export function buildDefaultRetrievalConfig(
  overrides: Readonly<Record<string, unknown>> | null | undefined = undefined,
): Record<string, unknown> {
  return {
    ...RETRIEVAL_DEFAULTS,
    embeddingModelVersion: DEFAULT_EMBEDDING_MODEL_VERSION,
    tokenizerVersion: DEFAULT_TOKENIZER_VERSION,
    rerankModelVersion: null,
    ...stripUndefinedEntries(overrides),
  };
}

/** 把检索默认值合并进（可能不完整的）检索配置快照片段，供 contracts 完整快照校验前使用。 */
export function mergeRetrievalConfigDefaults(
  raw: Readonly<Record<string, unknown>> | null | undefined,
): Record<string, unknown> {
  return {
    embeddingModelVersion: DEFAULT_EMBEDDING_MODEL_VERSION,
    tokenizerVersion: DEFAULT_TOKENIZER_VERSION,
    rerankModelVersion: null,
    ...RETRIEVAL_DEFAULTS,
    ...stripUndefinedEntries(raw),
  };
}

export interface IndexVersionPair {
  embeddingModelVersion?: string | null;
  tokenizerVersion?: string | null;
}

export interface IndexVersionComparison {
  ok: boolean;
  mismatches: RetrievalIndexVersionKey[];
}

/**
 * 比较配置快照与索引实际版本（纯函数）：任一字段缺失或与快照不一致即不匹配 → `INDEX_NOT_READY`。
 */
export function compareIndexVersions(
  snapshot: IndexVersionPair,
  index: IndexVersionPair,
): IndexVersionComparison {
  const mismatches: RetrievalIndexVersionKey[] = [];
  if (
    typeof index.embeddingModelVersion !== "string" ||
    index.embeddingModelVersion.length === 0 ||
    index.embeddingModelVersion !== snapshot.embeddingModelVersion
  ) {
    mismatches.push("embeddingModelVersion");
  }
  if (
    typeof index.tokenizerVersion !== "string" ||
    index.tokenizerVersion.length === 0 ||
    index.tokenizerVersion !== snapshot.tokenizerVersion
  ) {
    mismatches.push("tokenizerVersion");
  }
  return { ok: mismatches.length === 0, mismatches };
}
