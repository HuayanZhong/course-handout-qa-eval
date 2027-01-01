/**
 * 节点 ID 规则 `structureRuleVersion = v1`（纯确定性）。
 *
 * - 初始解析：`node-<typeToken>-<序号>`，`typeToken ∈ {chapter, section, subsection, paragraph}`，
 *   序号按类型在本次解析内从 1 递增，最小 4 位补零、不截断（≥10000 自然顺延）；
 * - 合并新建节点：`node-merged-v<afterStructureVersion>-<序号>`，同样最小 4 位不截断；
 * - 未受影响节点保留原 ID；`paragraphId = nodeId`；断言 `nodeId` 与 `handoutVersionId` / `rootId` 不冲突。
 */

import { MERGED_NODE_ID_PREFIX, NODE_ID_MIN_WIDTH, STRUCTURE_RULE_VERSION } from "../config/structure.ts";
import type { NodeType } from "./types.ts";

export { STRUCTURE_RULE_VERSION };

/** 序号格式：最小 4 位补零、不截断。 */
export function formatNodeSequence(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new RangeError(`node sequence must be an integer >= 1; got ${String(sequence)}`);
  }
  return String(sequence).padStart(NODE_ID_MIN_WIDTH, "0");
}

/** 初始解析节点 ID：`node-<typeToken>-<序号>`。 */
export function createInitialNodeId(nodeType: NodeType, sequence: number): string {
  return `node-${nodeType}-${formatNodeSequence(sequence)}`;
}

/** 合并新建节点 ID：`node-merged-v<afterStructureVersion>-<序号>`。 */
export function createMergedNodeId(afterStructureVersion: number, sequence: number): string {
  if (!Number.isInteger(afterStructureVersion) || afterStructureVersion < 2) {
    throw new RangeError(
      `afterStructureVersion must be an integer >= 2; got ${String(afterStructureVersion)}`,
    );
  }
  return `${MERGED_NODE_ID_PREFIX}${String(afterStructureVersion)}-${formatNodeSequence(sequence)}`;
}

/** 断言节点 ID 与虚拟根 / 讲义版本 ID 不冲突且互不重复。 */
export function assertNodeIdAvailable(nodeId: string, reservedIds: ReadonlySet<string>): void {
  if (nodeId.length === 0) {
    throw new Error("nodeId must not be empty");
  }
  if (reservedIds.has(nodeId)) {
    throw new Error(`nodeId collision: ${nodeId}`);
  }
}
