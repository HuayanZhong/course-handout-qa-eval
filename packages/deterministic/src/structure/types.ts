import type {
  CorrectionRecord,
  CorrectionRejectReason,
  CorrectionType,
  CorrectedBy,
  ExtractedBlock,
  HandoutError,
  NodeLevel,
  NodeType,
  NormalizedParagraph,
  NormalizedParagraphSequence,
  PageIndexKind,
  PageRun,
  PageSegment,
  SCHEMA_VERSION,
  StructureNode,
  StructureTree,
} from "@handout/contracts";
import type {
  DeletePreviewResult,
  HeaderFooterCandidateGroup,
  ListHeaderFooterCandidatesResult,
} from "@handout/contracts/ipc";

/**
 * 结构内核内部类型：全部直接复用 `@handout/contracts` 的 `z.infer` 派生类型，
 * 不手写与契约平行的类型（AC-28）。
 */

export type {
  CorrectedBy,
  CorrectionRecord,
  CorrectionRejectReason,
  CorrectionType,
  DeletePreviewResult,
  ExtractedBlock,
  HandoutError,
  HeaderFooterCandidateGroup,
  ListHeaderFooterCandidatesResult,
  NodeLevel,
  NodeType,
  NormalizedParagraph,
  NormalizedParagraphSequence,
  PageIndexKind,
  PageRun,
  PageSegment,
  StructureNode,
  StructureTree,
};

/** 节点内容字段（不含派生区间 / 页码，供快照持久化与重算）。 */
export interface SnapshotNode {
  nodeId: string;
  nodeType: NodeType;
  level: NodeLevel;
  title: string | null;
  text: string | null;
  parentId: string;
  childIds: string[];
}

/**
 * 内部状态快照 `snapshots/v<structureVersion>.json`（内部格式，不进公共契约 / 导出 / IPC）。
 *
 * 保留：虚拟根子节点顺序（架构师注记）、节点内容、节点自身来源页锚点、段落内部 `pageRuns`
 * （绝对码点区间，相对该快照版本的 `normalizedBodyText`，供校正 / 回退 / 恢复后重算）。
 */
export interface StructureSnapshot {
  schemaVersion: typeof SCHEMA_VERSION;
  handoutVersionId: string;
  structureVersion: number;
  totalPages: number;
  pageIndexKind: PageIndexKind;
  rootChildIds: string[];
  nodes: SnapshotNode[];
  /** nodeId → 节点自身来源页锚点（章/节/小节 = 标题所在页；段落 = 首字符所在页）。 */
  nodePageAnchors: Record<string, number>;
  /**
   * 可选：合并标题节点自身锚点跨页时的最大页（`nodeId → maxPage`）；缺省时自身锚点跨度 = 单页 `nodePageAnchors[nodeId]`。
   * 仅当合并后标题原来源页跨越多个页（且无后代段落可覆盖）时出现。
   */
  nodePageAnchorEnds?: Record<string, number>;
  /** nodeId（段落）→ 绝对码点区间页归属（相对 normalizedBodyText，连续覆盖段落区间）。 */
  paragraphPageRuns: Record<string, PageRun[]>;
}
