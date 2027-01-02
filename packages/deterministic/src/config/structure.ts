/**
 * 模块 1（讲义解析与结构建模）确定性规则版本常量与阈值（纯常量，不读环境变量）。
 *
 * 规则版本写入 `ParseMetadata`；任一规则变更须升版并经架构师复核（高风险路径）。
 * 契约 schema / 类型归 `@handout/contracts`，本文件只放确定性的版本与默认阈值。
 */

/** 结构规则版本（节点 ID、层级合法性、合并 / 校正规则）。 */
export const STRUCTURE_RULE_VERSION = "v1" as const;

/** 文本规范化规则版本（BOM / 换行 / NFC / 空白折叠 / 换行合并）。 */
export const TEXT_NORMALIZATION_VERSION = "v1" as const;

/** 页眉页脚候选规则版本。 */
export const HEADER_FOOTER_RULE_VERSION = "v1" as const;

/** DOCX 逻辑页分页规则版本（不表述为 Word 物理页）。 */
export const PAGINATION_RULE_VERSION = "v1" as const;

/** 节点 ID 序号最小位宽（`String(seq).padStart(4, "0")`；≥10000 自然顺延，不截断）。 */
export const NODE_ID_MIN_WIDTH = 4;

/** 合并新建节点 ID 前缀中的版本段前缀（`node-merged-v<afterStructureVersion>-<seq>`）。 */
export const MERGED_NODE_ID_PREFIX = "node-merged-v" as const;

/** 页眉页脚候选规则 `headerFooterRuleVersion = v1` 的确定性阈值。 */
export const HEADER_FOOTER_RULE_V1 = {
  /** 同一规范化文本出现在至少多少个不同页上才成为重复文本候选。 */
  minDistinctPages: 2,
  /** 位置阈值：仅页内首 / 尾各多少段视为页边位置（与跨页重复联合判定）。 */
  edgeParagraphWindow: 1,
  /** `normalizedTextPreview` 最大码点数（与契约 `max(80)` 一致）。 */
  previewMaxCodePoints: 80,
} as const;
