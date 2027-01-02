/**
 * 人工校正应用（纯确定性，`structureRuleVersion v1` / `headerFooterRuleVersion v1`）。
 *
 * 支持（v2 §3.4 + v2.1 补丁 3/4 + v3）：
 * - `change_level`：`promote` / `demote` / `reparent`（插入位置、`insertIndex` 仅对 `reparent` 生效）；
 * - `merge_nodes`：相邻同父同类型 ≥2 节点合并（新节点取代首个被合并节点槽位，子节点按序拼接）；
 * - `delete_header_footer`：`selected` / `repeated_text`（仅允许删除当前页眉页脚候选段落）；
 * - `revert_to_version`：按目标版本快照重建并作为新版本追加（`revert_to_version` 记录）。
 *
 * 校正后按新 DFS 阅读顺序全量重算区间 / 页码 / `pageSegments` / `pathNodeIds` / `normalizedBodyText`，
 * 并断言不变量。`correctedBy` / `correctedAt` / 版本号由主进程注入（本模块不读时钟 / 随机）。
 * 拒绝返回 `{ ok: false, code, reasonCode, message }`（不修改任何输入；主进程映射为 `HandoutError`）。
 */

import { correctionRecordSchema, NODE_LEVEL_BY_TYPE, SCHEMA_VERSION } from "@handout/contracts";

import { HEADER_FOOTER_RULE_VERSION } from "../config/structure.ts";
import { canonicalJson } from "./canonicalize.ts";
import { computeContentHash } from "./content-hash.ts";
import { resolveHeaderFooterCandidates } from "./header-footer-candidates.ts";
import { createMergedNodeId } from "./node-id.ts";
import { normalizePartsWithPages, normalizeText } from "./normalize-text.ts";
import {
  absoluteParagraphPageRuns,
  recomputeStructure,
  restoreStructureFromSnapshot,
} from "./recompute-ranges.ts";
import type {
  CorrectedBy,
  CorrectionRecord,
  CorrectionRejectReason,
  CorrectionType,
  NormalizedParagraphSequence,
  PageIndexKind,
  PageRun,
  SnapshotNode,
  StructureNode,
  StructureSnapshot,
  StructureTree,
} from "./types.ts";

export type CorrectionCommand =
  | {
      type: "change_level";
      nodeId: string;
      action: "promote" | "demote" | "reparent";
      newParentId?: string;
      insertIndex?: number;
    }
  | { type: "merge_nodes"; nodeIds: readonly string[] }
  | {
      type: "delete_header_footer";
      mode: "selected" | "repeated_text";
      nodeIds?: readonly string[];
    }
  | {
      type: "revert_to_version";
      targetStructureVersion: number;
      targetSnapshot?: StructureSnapshot;
    };

export interface ApplyCorrectionInput {
  /** 当前结构树（须与 snapshot 同版本一致）。 */
  tree: StructureTree;
  /** 当前内部快照（权威内容 + 锚点 + pageRuns）。 */
  snapshot: StructureSnapshot;
  correction: CorrectionCommand;
  /** 主进程注入的校正人（P0 一律 `{ kind: "local", id: localUserId }`）。 */
  correctedBy: CorrectedBy;
  /** 主进程注入的 ISO 8601 时间。 */
  correctedAt: string;
}

export interface CorrectionRejection {
  ok: false;
  code: "CORRECTION_REJECTED" | "NODE_NOT_FOUND";
  reasonCode: CorrectionRejectReason;
  message: string;
}

export interface CorrectionApplied {
  ok: true;
  tree: StructureTree;
  sequence: NormalizedParagraphSequence;
  snapshot: StructureSnapshot;
  correction: CorrectionRecord;
  contentHash: string;
}

export type ApplyCorrectionResult = CorrectionApplied | CorrectionRejection;

interface WorkingState {
  handoutVersionId: string;
  afterVersion: number;
  totalPages: number;
  pageIndexKind: PageIndexKind;
  rootChildIds: string[];
  nodes: SnapshotNode[];
  nodeById: Map<string, SnapshotNode>;
  anchors: Record<string, number>;
  /** 节点自身锚点跨度最大页（合并标题跨页时出现；缺省 = anchors[nodeId]）。 */
  anchorEnds: Record<string, number>;
  /** 段落 nodeId → 相对段落文本的页区间（[0, codePointLength(text))）。 */
  relativeRuns: Record<string, PageRun[]>;
}

function reject(
  reasonCode: CorrectionRejectReason,
  message: string,
  code: CorrectionRejection["code"] = "CORRECTION_REJECTED",
): CorrectionRejection {
  return { ok: false, code, reasonCode, message };
}

function rejectNodeNotFound(nodeId: string): CorrectionRejection {
  return reject("NODE_NOT_FOUND", `节点不存在：${nodeId}`, "NODE_NOT_FOUND");
}

function must<T>(value: T | undefined | null, message: string): T {
  if (value === undefined || value === null) {
    throw new Error(message);
  }
  return value;
}

function buildWorking(
  currentTree: StructureTree,
  currentSequence: NormalizedParagraphSequence,
  snapshot: StructureSnapshot,
  afterVersion: number,
): WorkingState {
  const nodes = snapshot.nodes.map((node) => ({ ...node, childIds: [...node.childIds] }));
  const nodeById = new Map<string, SnapshotNode>();
  for (const node of nodes) {
    nodeById.set(node.nodeId, node);
  }
  const relativeRuns: Record<string, PageRun[]> = {};
  for (const paragraph of currentSequence.paragraphs) {
    const absoluteRuns = snapshot.paragraphPageRuns[paragraph.nodeId];
    if (absoluteRuns === undefined) {
      throw new Error(`snapshot missing pageRuns for paragraph ${paragraph.nodeId}`);
    }
    relativeRuns[paragraph.nodeId] = absoluteRuns.map((run) => ({
      page: run.page,
      start: run.start - paragraph.charStart,
      end: run.end - paragraph.charStart,
    }));
  }
  return {
    handoutVersionId: currentTree.handoutVersionId,
    afterVersion,
    totalPages: currentTree.totalPages,
    pageIndexKind: currentTree.pageIndexKind,
    rootChildIds: [...snapshot.rootChildIds],
    nodes,
    nodeById,
    anchors: { ...snapshot.nodePageAnchors },
    anchorEnds: { ...snapshot.nodePageAnchorEnds },
    relativeRuns,
  };
}

function childrenOf(working: WorkingState, parentId: string): string[] {
  if (parentId === working.handoutVersionId) {
    return working.rootChildIds;
  }
  const parent = must(working.nodeById.get(parentId), `missing parent node ${parentId}`);
  return parent.childIds;
}

function collectSubtreeIds(working: WorkingState, nodeId: string): string[] {
  const result: string[] = [];
  const visit = (currentId: string): void => {
    const node = must(working.nodeById.get(currentId), `missing node ${currentId}`);
    result.push(currentId);
    for (const childId of node.childIds) {
      visit(childId);
    }
  };
  visit(nodeId);
  return result;
}

function removeFromParent(working: WorkingState, nodeId: string, parentId: string): void {
  const siblings = childrenOf(working, parentId);
  const index = siblings.indexOf(nodeId);
  if (index < 0) {
    throw new Error(`node ${nodeId} is not a child of ${parentId}`);
  }
  siblings.splice(index, 1);
}

function orderedWorkingNodes(working: WorkingState): SnapshotNode[] {
  const ordered: SnapshotNode[] = [];
  const visited = new Set<string>();
  const visit = (nodeId: string): void => {
    if (visited.has(nodeId)) {
      throw new Error(`cycle in working tree at ${nodeId}`);
    }
    const node = must(working.nodeById.get(nodeId), `missing node ${nodeId}`);
    visited.add(nodeId);
    ordered.push(node);
    for (const childId of node.childIds) {
      visit(childId);
    }
  };
  for (const rootChildId of working.rootChildIds) {
    visit(rootChildId);
  }
  if (visited.size !== working.nodes.length) {
    throw new Error("orphan nodes in working tree");
  }
  return ordered;
}

function buildCorrectionRecord(input: {
  handoutVersionId: string;
  beforeVersion: number;
  afterVersion: number;
  correctionType: CorrectionType;
  correctedBy: CorrectedBy;
  correctedAt: string;
  params: object;
  affectedNodeIds: string[];
  predecessorNodeIds: string[];
}): CorrectionRecord {
  return correctionRecordSchema.parse({
    schemaVersion: SCHEMA_VERSION,
    correctionId: `c-${input.handoutVersionId}-v${String(input.afterVersion)}`,
    handoutVersionId: input.handoutVersionId,
    correctionType: input.correctionType,
    correctedBy: input.correctedBy,
    correctedAt: input.correctedAt,
    params: input.params,
    affectedNodeIds: input.affectedNodeIds,
    predecessorNodeIds: input.predecessorNodeIds,
    beforeStructureVersion: input.beforeVersion,
    afterStructureVersion: input.afterVersion,
  });
}

function finalizeFromWorking(
  working: WorkingState,
  recordInput: Omit<
    Parameters<typeof buildCorrectionRecord>[0],
    "handoutVersionId" | "beforeVersion" | "afterVersion"
  > & { beforeVersion: number },
): CorrectionApplied {
  const ordered = orderedWorkingNodes(working);
  const recomputed = recomputeStructure({
    handoutVersionId: working.handoutVersionId,
    structureVersion: working.afterVersion,
    totalPages: working.totalPages,
    pageIndexKind: working.pageIndexKind,
    rootChildIds: working.rootChildIds,
    nodes: ordered,
    nodePageAnchors: working.anchors,
    nodePageAnchorEnds: working.anchorEnds,
    paragraphPageRuns: absoluteParagraphPageRuns(ordered, working.relativeRuns),
  });
  const correction = buildCorrectionRecord({
    handoutVersionId: working.handoutVersionId,
    beforeVersion: recordInput.beforeVersion,
    afterVersion: working.afterVersion,
    correctionType: recordInput.correctionType,
    correctedBy: recordInput.correctedBy,
    correctedAt: recordInput.correctedAt,
    params: recordInput.params,
    affectedNodeIds: recordInput.affectedNodeIds,
    predecessorNodeIds: recordInput.predecessorNodeIds,
  });
  return {
    ok: true,
    tree: recomputed.tree,
    sequence: recomputed.sequence,
    snapshot: recomputed.snapshot,
    correction,
    contentHash: computeContentHash(recomputed.tree, recomputed.sequence),
  };
}

function applyChangeLevel(
  working: WorkingState,
  correction: Extract<CorrectionCommand, { type: "change_level" }>,
  beforeVersion: number,
  correctedBy: CorrectedBy,
  correctedAt: string,
): ApplyCorrectionResult {
  const rootId = working.handoutVersionId;
  const node = working.nodeById.get(correction.nodeId);
  if (node === undefined) {
    return rejectNodeNotFound(correction.nodeId);
  }
  const previousParentId = node.parentId;

  if (correction.action === "promote") {
    if (previousParentId === rootId) {
      return reject("ROOT_CANNOT_PROMOTE", "顶层节点不能再提升");
    }
    const parent = must(working.nodeById.get(previousParentId), "parent missing");
    const grandParentId = parent.parentId;
    if (grandParentId !== rootId) {
      const grandParent = must(working.nodeById.get(grandParentId), "grandparent missing");
      if (grandParent.level >= node.level) {
        return reject("ILLEGAL_PARENT_CHILD", "提升后的父子层级不合法");
      }
    }
    const grandParentChildren = childrenOf(working, grandParentId);
    const parentIndex = grandParentChildren.indexOf(previousParentId);
    if (parentIndex < 0) {
      throw new Error(`parent ${previousParentId} not found under ${grandParentId}`);
    }
    const affectedNodeIds = collectSubtreeIds(working, node.nodeId);
    removeFromParent(working, node.nodeId, previousParentId);
    grandParentChildren.splice(parentIndex + 1, 0, node.nodeId);
    node.parentId = grandParentId;
    return finalizeFromWorking(working, {
      beforeVersion,
      correctionType: "change_level",
      correctedBy,
      correctedAt,
      params: { nodeId: node.nodeId, action: "promote", previousParentId },
      affectedNodeIds,
      predecessorNodeIds: [],
    });
  }

  if (correction.action === "demote") {
    const siblings = childrenOf(working, previousParentId);
    const index = siblings.indexOf(node.nodeId);
    if (index <= 0) {
      return reject(
        "DEMOTE_NO_PREVIOUS_HEADING_SIBLING",
        "没有可作为新父节点的前一个同级章/节/小节",
      );
    }
    const previousSiblingId = must(siblings[index - 1], "previous sibling missing");
    const previousSibling = must(
      working.nodeById.get(previousSiblingId),
      "previous sibling node missing",
    );
    if (previousSibling.nodeType === "paragraph") {
      return reject("DEMOTE_NO_PREVIOUS_HEADING_SIBLING", "前一个同级节点是段落，不能作为父节点");
    }
    if (previousSibling.level >= node.level) {
      return reject("ILLEGAL_PARENT_CHILD", "降级后的父子层级不合法");
    }
    const affectedNodeIds = collectSubtreeIds(working, node.nodeId);
    removeFromParent(working, node.nodeId, previousParentId);
    previousSibling.childIds.push(node.nodeId);
    node.parentId = previousSiblingId;
    return finalizeFromWorking(working, {
      beforeVersion,
      correctionType: "change_level",
      correctedBy,
      correctedAt,
      params: { nodeId: node.nodeId, action: "demote", previousParentId },
      affectedNodeIds,
      predecessorNodeIds: [],
    });
  }

  // action === "reparent"
  const newParentId = correction.newParentId;
  if (newParentId === undefined || newParentId.length === 0) {
    return reject("ILLEGAL_PARENT_CHILD", "reparent 需要 newParentId");
  }
  if (newParentId === node.nodeId) {
    return reject("TARGET_IS_SELF_OR_DESCENDANT", "不能将节点挂到自身");
  }
  const affectedNodeIds = collectSubtreeIds(working, node.nodeId);
  if (newParentId !== rootId) {
    const newParent = working.nodeById.get(newParentId);
    if (newParent === undefined) {
      return rejectNodeNotFound(newParentId);
    }
    if (affectedNodeIds.includes(newParentId)) {
      return reject("TARGET_IS_SELF_OR_DESCENDANT", "不能将节点挂到自身后代");
    }
    if (newParent.nodeType === "paragraph") {
      return reject("ILLEGAL_PARENT_CHILD", "段落不可作父节点");
    }
    if (newParent.level >= node.level) {
      return reject("ILLEGAL_PARENT_CHILD", "目标父节点层级必须低于被移动节点");
    }
  }
  const targetChildren = childrenOf(working, newParentId);
  const currentIndexInTarget =
    previousParentId === newParentId ? targetChildren.indexOf(node.nodeId) : -1;
  const lengthAfterRemoval = targetChildren.length - (currentIndexInTarget >= 0 ? 1 : 0);
  let insertIndex = lengthAfterRemoval;
  if (correction.insertIndex !== undefined) {
    if (
      !Number.isInteger(correction.insertIndex) ||
      correction.insertIndex < 0 ||
      correction.insertIndex > lengthAfterRemoval
    ) {
      return reject(
        "INSERT_INDEX_OUT_OF_RANGE",
        `insertIndex 超出合法区间 0..${String(lengthAfterRemoval)}`,
      );
    }
    insertIndex = correction.insertIndex;
  }
  removeFromParent(working, node.nodeId, previousParentId);
  targetChildren.splice(insertIndex, 0, node.nodeId);
  node.parentId = newParentId;
  const params: Record<string, unknown> = {
    nodeId: node.nodeId,
    action: "reparent",
    newParentId,
    previousParentId,
  };
  if (correction.insertIndex !== undefined) {
    params.insertIndex = correction.insertIndex;
  }
  return finalizeFromWorking(working, {
    beforeVersion,
    correctionType: "change_level",
    correctedBy,
    correctedAt,
    params,
    affectedNodeIds,
    predecessorNodeIds: [],
  });
}

function applyMergeNodes(
  working: WorkingState,
  correction: Extract<CorrectionCommand, { type: "merge_nodes" }>,
  beforeVersion: number,
  correctedBy: CorrectedBy,
  correctedAt: string,
): ApplyCorrectionResult {
  const nodeIds = [...correction.nodeIds];
  if (nodeIds.length < 2) {
    return reject("MERGE_REQUIRES_AT_LEAST_TWO_SIBLINGS", "合并至少需要 2 个同级节点");
  }
  if (new Set(nodeIds).size !== nodeIds.length) {
    return reject("MERGE_NOT_ADJACENT_SIBLINGS", "合并节点不得重复");
  }
  const mergedNodes: SnapshotNode[] = [];
  for (const nodeId of nodeIds) {
    const node = working.nodeById.get(nodeId);
    if (node === undefined) {
      return rejectNodeNotFound(nodeId);
    }
    mergedNodes.push(node);
  }
  const firstNode = must(mergedNodes[0], "merged nodes empty");
  const parentId = firstNode.parentId;
  const nodeType = firstNode.nodeType;
  for (const node of mergedNodes) {
    if (node.parentId !== parentId) {
      return reject("MERGE_CROSS_PARENT_FORBIDDEN", "只能合并同一父节点下的节点");
    }
    if (node.nodeType !== nodeType) {
      return reject("MERGE_TYPE_MISMATCH", "只能合并同类型节点");
    }
  }
  const siblings = childrenOf(working, parentId);
  const firstIndex = siblings.indexOf(firstNode.nodeId);
  if (firstIndex < 0) {
    throw new Error(`merged node ${firstNode.nodeId} not found under parent ${parentId}`);
  }
  for (let offset = 0; offset < nodeIds.length; offset += 1) {
    if (siblings[firstIndex + offset] !== nodeIds[offset]) {
      return reject("MERGE_NOT_ADJACENT_SIBLINGS", "合并节点必须是同父且连续的相邻兄弟节点");
    }
  }

  const newMergedId = createMergedNodeId(working.afterVersion, 1);
  if (working.nodeById.has(newMergedId) || newMergedId === working.handoutVersionId) {
    throw new Error(`merged node id collision: ${newMergedId}`);
  }

  let newTitle: string | null = null;
  let newText: string | null = null;
  if (nodeType === "paragraph") {
    const merged = normalizePartsWithPages(
      mergedNodes.map((node) => ({
        text: must(node.text, `paragraph ${node.nodeId} missing text`),
        pageRuns: must(
          working.relativeRuns[node.nodeId],
          `paragraph ${node.nodeId} missing pageRuns`,
        ),
      })),
    );
    for (let index = 1; index < merged.pageRuns.length; index += 1) {
      const previous = merged.pageRuns[index - 1];
      const current = merged.pageRuns[index];
      if (previous !== undefined && current !== undefined && current.page < previous.page) {
        return reject(
          "ILLEGAL_PARENT_CHILD",
          "合并后段落页序非单调，无法形成合法 pageSegments；请先恢复阅读顺序",
        );
      }
    }
    if (merged.text.length === 0) {
      return reject("MERGE_TYPE_MISMATCH", "合并后文本为空");
    }
    newText = merged.text;
    working.relativeRuns[newMergedId] = merged.pageRuns;
  } else {
    const parts = mergedNodes.map((node) =>
      must(node.title, `heading ${node.nodeId} missing title`),
    );
    const mergedText = normalizeText(parts.join("\n"));
    if (mergedText.length === 0) {
      return reject("MERGE_TYPE_MISMATCH", "合并后文本为空");
    }
    newTitle = mergedText;
  }

  const mergedChildIds: string[] = [];
  for (const node of mergedNodes) {
    for (const childId of node.childIds) {
      const child = must(working.nodeById.get(childId), `child ${childId} missing`);
      child.parentId = newMergedId;
      mergedChildIds.push(childId);
    }
  }
  const newNode: SnapshotNode = {
    nodeId: newMergedId,
    nodeType,
    level: NODE_LEVEL_BY_TYPE[nodeType],
    title: newTitle,
    text: newText,
    parentId,
    childIds: mergedChildIds,
  };
  const mergedAnchors = mergedNodes.map((node) =>
    must(working.anchors[node.nodeId], `anchor missing for ${node.nodeId}`),
  );
  const mergedAnchorEnds = mergedNodes.map((node) => {
    const anchor = must(working.anchors[node.nodeId], `anchor missing for ${node.nodeId}`);
    return Math.max(anchor, working.anchorEnds[node.nodeId] ?? anchor);
  });
  working.anchors[newMergedId] = Math.min(...mergedAnchors);
  const mergedAnchorEnd = Math.max(...mergedAnchorEnds);
  if (mergedAnchorEnd > working.anchors[newMergedId]) {
    working.anchorEnds[newMergedId] = mergedAnchorEnd;
  }
  const mergedIdSet = new Set(nodeIds);
  working.nodes = working.nodes.filter((node) => !mergedIdSet.has(node.nodeId));
  working.nodes.push(newNode);
  working.nodeById.set(newMergedId, newNode);
  for (const node of mergedNodes) {
    working.nodeById.delete(node.nodeId);
    delete working.anchors[node.nodeId];
    delete working.anchorEnds[node.nodeId];
    if (nodeType === "paragraph") {
      delete working.relativeRuns[node.nodeId];
    }
  }
  siblings.splice(firstIndex, nodeIds.length, newMergedId);

  return finalizeFromWorking(working, {
    beforeVersion,
    correctionType: "merge_nodes",
    correctedBy,
    correctedAt,
    params: { nodeIds },
    affectedNodeIds: [newMergedId],
    predecessorNodeIds: nodeIds,
  });
}

function applyDeleteHeaderFooter(
  working: WorkingState,
  currentSequence: NormalizedParagraphSequence,
  correction: Extract<CorrectionCommand, { type: "delete_header_footer" }>,
  beforeVersion: number,
  correctedBy: CorrectedBy,
  correctedAt: string,
): ApplyCorrectionResult {
  const resolved = resolveHeaderFooterCandidates(currentSequence);
  const candidateSet = new Set(resolved.paragraphIds);
  const inputNodeIds = correction.nodeIds;

  let requestedIds: readonly string[];
  if (inputNodeIds !== undefined) {
    if (inputNodeIds.length === 0) {
      return reject("SELECTION_REQUIRED", "nodeIds 不能为空数组");
    }
    requestedIds = inputNodeIds;
  } else if (correction.mode === "selected") {
    return reject("SELECTION_REQUIRED", "未选择要删除的页眉页脚段落");
  } else {
    if (resolved.paragraphIds.length === 0) {
      return reject("NO_DELETE_CANDIDATES", "当前未发现页眉页脚候选段落");
    }
    requestedIds = resolved.paragraphIds;
  }

  const orderByNodeId = new Map(
    currentSequence.paragraphs.map((paragraph) => [paragraph.nodeId, paragraph.order]),
  );
  for (const nodeId of requestedIds) {
    const node = working.nodeById.get(nodeId);
    if (node === undefined) {
      return rejectNodeNotFound(nodeId);
    }
    if (node.nodeType !== "paragraph" || !candidateSet.has(nodeId)) {
      return reject("DELETE_ONLY_HEADER_FOOTER_ALLOWED", "仅允许删除当前页眉页脚候选段落");
    }
  }
  const orderedIds = [...new Set(requestedIds)].toSorted(
    (left, right) =>
      (orderByNodeId.get(left) ?? Number.MAX_SAFE_INTEGER) -
      (orderByNodeId.get(right) ?? Number.MAX_SAFE_INTEGER),
  );
  const deletedSet = new Set(orderedIds);
  const affectedParentIds = new Set<string>();
  for (const nodeId of orderedIds) {
    const node = must(working.nodeById.get(nodeId), `paragraph ${nodeId} missing`);
    affectedParentIds.add(node.parentId);
    working.nodeById.delete(nodeId);
    delete working.anchors[nodeId];
    delete working.anchorEnds[nodeId];
    delete working.relativeRuns[nodeId];
  }
  for (const parentId of affectedParentIds) {
    if (parentId === working.handoutVersionId) {
      working.rootChildIds = working.rootChildIds.filter((childId) => !deletedSet.has(childId));
    } else {
      const parent = must(working.nodeById.get(parentId), `parent ${parentId} missing`);
      parent.childIds = parent.childIds.filter((childId) => !deletedSet.has(childId));
    }
  }
  working.nodes = working.nodes.filter((node) => !deletedSet.has(node.nodeId));

  return finalizeFromWorking(working, {
    beforeVersion,
    correctionType: "delete_header_footer",
    correctedBy,
    correctedAt,
    params: {
      mode: correction.mode,
      nodeIds: orderedIds,
      ruleVersion: HEADER_FOOTER_RULE_VERSION,
    },
    affectedNodeIds: orderedIds,
    predecessorNodeIds: [],
  });
}

function nodesEqual(left: StructureNode, right: StructureNode): boolean {
  return (
    left.nodeId === right.nodeId &&
    left.nodeType === right.nodeType &&
    left.level === right.level &&
    left.title === right.title &&
    left.text === right.text &&
    left.parentId === right.parentId &&
    left.pageStart === right.pageStart &&
    left.pageEnd === right.pageEnd &&
    left.charStart === right.charStart &&
    left.charEnd === right.charEnd &&
    left.childIds.length === right.childIds.length &&
    left.childIds.every((childId, index) => childId === right.childIds[index])
  );
}

function diffAffectedNodeIds(before: StructureTree, after: StructureTree): string[] {
  const beforeById = new Map(before.nodes.map((node) => [node.nodeId, node]));
  const afterById = new Map(after.nodes.map((node) => [node.nodeId, node]));
  const affected: string[] = [];
  for (const node of after.nodes) {
    const beforeNode = beforeById.get(node.nodeId);
    if (beforeNode === undefined || !nodesEqual(beforeNode, node)) {
      affected.push(node.nodeId);
    }
  }
  for (const node of before.nodes) {
    if (!afterById.has(node.nodeId)) {
      affected.push(node.nodeId);
    }
  }
  return affected;
}

function applyRevertToVersion(
  working: WorkingState,
  currentTree: StructureTree,
  correction: Extract<CorrectionCommand, { type: "revert_to_version" }>,
  beforeVersion: number,
  correctedBy: CorrectedBy,
  correctedAt: string,
): ApplyCorrectionResult {
  const targetVersion = correction.targetStructureVersion;
  if (!Number.isInteger(targetVersion) || targetVersion < 1 || targetVersion >= beforeVersion) {
    return reject(
      "REVERT_TARGET_INVALID",
      `回退目标版本必须满足 1 <= target < ${String(beforeVersion)}`,
    );
  }
  const targetSnapshot = correction.targetSnapshot;
  if (
    targetSnapshot === undefined ||
    targetSnapshot.structureVersion !== targetVersion ||
    targetSnapshot.handoutVersionId !== working.handoutVersionId
  ) {
    return reject("REVERT_TARGET_INVALID", "回退目标快照缺失或与目标版本不一致");
  }
  let recomputed: ReturnType<typeof recomputeStructure>;
  try {
    recomputed = restoreStructureFromSnapshot(targetSnapshot, {
      structureVersion: working.afterVersion,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "invalid target snapshot";
    return reject("REVERT_TARGET_INVALID", `回退目标快照无法重建结构：${detail}`);
  }
  const affectedNodeIds = diffAffectedNodeIds(currentTree, recomputed.tree);
  const correctionRecord = buildCorrectionRecord({
    handoutVersionId: working.handoutVersionId,
    beforeVersion,
    afterVersion: working.afterVersion,
    correctionType: "revert_to_version",
    correctedBy,
    correctedAt,
    params: { targetStructureVersion: targetVersion },
    affectedNodeIds,
    predecessorNodeIds: [],
  });
  return {
    ok: true,
    tree: recomputed.tree,
    sequence: recomputed.sequence,
    snapshot: recomputed.snapshot,
    correction: correctionRecord,
    contentHash: computeContentHash(recomputed.tree, recomputed.sequence),
  };
}

/**
 * 应用一次人工校正（纯函数）：返回新树 / 新序列 / 新快照 / 校正记录 / 新内容哈希，或拒绝原因。
 * `expectedStructureVersion` 乐观并发校验由主进程在调用前完成（`STALE_STRUCTURE_VERSION`）。
 */
export function applyCorrection(input: ApplyCorrectionInput): ApplyCorrectionResult {
  const current = restoreStructureFromSnapshot(input.snapshot);
  if (
    input.tree.handoutVersionId !== input.snapshot.handoutVersionId ||
    input.tree.structureVersion !== input.snapshot.structureVersion ||
    canonicalJson(current.tree) !== canonicalJson(input.tree)
  ) {
    throw new Error("applyCorrection: current tree and snapshot are inconsistent");
  }
  const beforeVersion = current.tree.structureVersion;
  const afterVersion = beforeVersion + 1;
  const working = buildWorking(current.tree, current.sequence, current.snapshot, afterVersion);

  switch (input.correction.type) {
    case "change_level":
      return applyChangeLevel(
        working,
        input.correction,
        beforeVersion,
        input.correctedBy,
        input.correctedAt,
      );
    case "merge_nodes":
      return applyMergeNodes(
        working,
        input.correction,
        beforeVersion,
        input.correctedBy,
        input.correctedAt,
      );
    case "delete_header_footer":
      return applyDeleteHeaderFooter(
        working,
        current.sequence,
        input.correction,
        beforeVersion,
        input.correctedBy,
        input.correctedAt,
      );
    case "revert_to_version":
      return applyRevertToVersion(
        working,
        current.tree,
        input.correction,
        beforeVersion,
        input.correctedBy,
        input.correctedAt,
      );
  }
}
