import type { ChunkingBinding, ChunkingParams } from "@handout/contracts";

/**
 * 结构感知切分默认参数与版本常量（模块 2）。
 *
 * - 默认参数唯一来源在此（契约 `ChunkingParams` 不写默认值）；不读环境变量；
 * - 版本常量与 `@handout/contracts` 字面量类型同源（`satisfies` 对齐），写入 `ChunkingBinding`；
 * - 任一规则变更须升版并经架构师复核（高风险路径）。
 */

/** 默认切分参数（`minChars = 600`、`maxChars = 800`、`overlapChars = 0`）。 */
export const DEFAULT_CHUNKING_PARAMS = {
  minChars: 600,
  maxChars: 800,
  overlapChars: 0,
} as const satisfies ChunkingParams;

/** 切分算法版本（`split-v1`：章内均衡合并）。 */
export const SPLIT_ALGORITHM_VERSION =
  "split-v1" as const satisfies ChunkingBinding["algorithmVersion"];

/** 句界规则版本。 */
export const SENTENCE_BOUNDARY_RULE_VERSION =
  "sentence-v1" as const satisfies ChunkingBinding["ruleVersions"]["sentenceBoundary"];

/** 可见字符口径版本。 */
export const VISIBLE_CHAR_RULE_VERSION =
  "visible-v1" as const satisfies ChunkingBinding["ruleVersions"]["visibleChar"];

/** 字素簇边界规则版本。 */
export const GRAPHEME_RULE_VERSION =
  "grapheme-v1" as const satisfies ChunkingBinding["ruleVersions"]["grapheme"];

/** 超长句拆分规则版本。 */
export const OVERSIZE_SPLIT_RULE_VERSION =
  "oversize-v1" as const satisfies ChunkingBinding["ruleVersions"]["oversizeSplit"];

/** 稳定片段编号规则版本。 */
export const CHUNK_ID_RULE_VERSION =
  "chunkid-v1" as const satisfies ChunkingBinding["ruleVersions"]["chunkId"];

/** 规则版本快照（写入 `ChunkingBinding.ruleVersions`）。 */
export const CHUNK_RULE_VERSIONS = {
  sentenceBoundary: SENTENCE_BOUNDARY_RULE_VERSION,
  visibleChar: VISIBLE_CHAR_RULE_VERSION,
  grapheme: GRAPHEME_RULE_VERSION,
  oversizeSplit: OVERSIZE_SPLIT_RULE_VERSION,
  chunkId: CHUNK_ID_RULE_VERSION,
} as const satisfies ChunkingBinding["ruleVersions"];
