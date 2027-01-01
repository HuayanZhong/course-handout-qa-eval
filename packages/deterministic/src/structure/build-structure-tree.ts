/**
 * 结构树构建（纯确定性）：`ExtractedDocument` 提取块 → 结构树 / 规范化段落序列 / 内部快照 / contentHash。
 *
 * 规则（`structureRuleVersion v1` / `textNormalizationVersion v1`）：
 * - 提取块按 `order` 升序处理；规范化后为空的块确定性丢弃（不建节点，不触发层级伪造）；
 * - 标题块：`headingLevelHint` 1 → 章（L1）、2 → 节（L2）、3～6 / 缺省 → 小节（L3），
 *   按层级栈挂到最近的更高级标题下 / 虚拟根（允许缺级跳级）；
 * - 段落块：挂到当前层级栈顶标题下，无标题时挂虚拟根（AC-07，不伪造章节标题）；
 * - 节点 ID 按类型在本次解析内从 1 递增（`node-<typeToken>-0001`，最小 4 位不截断）；
 * - 标题节点自身页锚点 / 段落节点自身页锚点 = 提取块 `pageRuns[0].page`；
 * - 段落 `pageSegments` 由块内 `pageRuns` 经规范化页归属映射后平移为绝对码点区间；
 * - 每次建树后全量 `recomputeStructure` 并断言不变量；空提取结果产出合法空树 / 空序列
 *   （模块 1 解析运行时须由上层以 `NO_EXTRACTABLE_TEXT` 拒绝写出，不落空产物）。
 */

import { codePointLength } from "../text/code-point.ts";
import { computeContentHash } from "./content-hash.ts";
import { createInitialNodeId } from "./node-id.ts";
import { normalizeTextWithPages } from "./normalize-text.ts";
import { recomputeStructure, type RecomputeResult } from "./recompute-ranges.ts";
import type {
  ExtractedBlock,
  NodeLevel,
  NodeType,
  PageIndexKind,
  PageRun,
  StructureSnapshot,
} from "./types.ts";

export interface BuildStructureInput {
  handoutVersionId: string;
  totalPages: number;
  pageIndexKind: PageIndexKind;
  blocks: readonly ExtractedBlock[];
  /** 初始成功解析固定为 1；缺省 1。 */
  structureVersion?: number;
}

export interface BuildStructureResult extends RecomputeResult {
  contentHash: string;
  snapshot: StructureSnapshot;
}

const NODE_TYPE_BY_LEVEL: Readonly<Record<1 | 2 | 3, NodeType>> = {
  1: "chapter",
  2: "section",
  3: "subsection",
};

/** `headingLevelHint`（1..6 / null / undefined）→ 结构层级：1 → 章，2 → 节，3～6 或缺省 → 小节。 */
export function resolveHeadingLevel(headingLevelHint: number | null | undefined): 1 | 2 | 3 {
  if (headingLevelHint === null || headingLevelHint === undefined) {
    return 1;
  }
  if (!Number.isInteger(headingLevelHint) || headingLevelHint < 1) {
    throw new RangeError(`headingLevelHint must be a positive integer; got ${String(headingLevelHint)}`);
  }
  if (headingLevelHint <= 1) {
    return 1;
  }
  if (headingLevelHint === 2) {
    return 2;
  }
  return 3;
}

interface InitialNodeRecord {
  nodeId: string;
  nodeType: NodeType;
  level: NodeLevel;
  title: string | null;
  text: string | null;
  parentId: string;
  childIds: string[];
  anchorPage: number;
  /** 段落规范化后的相对页区间（相对段落文本）；标题无此字段。 */
  relativePageRuns?: PageRun[];
}

/**
 * 由提取块构建结构树、段落序列、内部快照与 contentHash。
 * 输入 `blocks[].pageRuns` 相对 `blocks[].text` 的 Unicode 码点区间。
 */
export function buildStructureTree(input: BuildStructureInput): BuildStructureResult {
  const { handoutVersionId, totalPages, pageIndexKind, blocks } = input;
  const structureVersion = input.structureVersion ?? 1;
  if (handoutVersionId.length === 0) {
    throw new Error("handoutVersionId must not be empty");
  }
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new RangeError(`totalPages must be an integer >= 1; got ${String(totalPages)}`);
  }
  if (!Number.isInteger(structureVersion) || structureVersion < 1) {
    throw new RangeError(`structureVersion must be an integer >= 1; got ${String(structureVersion)}`);
  }

  const sortedBlocks = [...blocks].sort((left, right) => left.order - right.order);
  for (let index = 0; index < sortedBlocks.length; index += 1) {
    const block = sortedBlocks[index];
    if (block === undefined) {
      continue;
    }
    if (!Number.isInteger(block.order) || block.order < 0) {
      throw new RangeError(`block.order must be an integer >= 0; got ${String(block.order)}`);
    }
    if (index > 0) {
      const previous = sortedBlocks[index - 1];
      if (previous !== undefined && previous.order === block.order) {
        throw new Error(`duplicate block.order: ${String(block.order)}`);
      }
    }
  }

  const rootId = handoutVersionId;
  const records: InitialNodeRecord[] = [];
  const recordById = new Map<string, InitialNodeRecord>();
  const rootChildIds: string[] = [];
  const counters: Record<NodeType, number> = {
    chapter: 0,
    section: 0,
    subsection: 0,
    paragraph: 0,
  };
  const stack: { nodeId: string; level: NodeLevel }[] = [];

  const nextNodeId = (nodeType: NodeType): string => {
    counters[nodeType] += 1;
    const nodeId = createInitialNodeId(nodeType, counters[nodeType]);
    if (nodeId === handoutVersionId || nodeId === rootId) {
      throw new Error(`nodeId collides with handoutVersionId / rootId: ${nodeId}`);
    }
    if (recordById.has(nodeId)) {
      throw new Error(`nodeId collision: ${nodeId}`);
    }
    return nodeId;
  };

  const appendToParent = (parentId: string, nodeId: string): void => {
    if (parentId === rootId) {
      rootChildIds.push(nodeId);
      return;
    }
    const parent = recordById.get(parentId);
    if (parent === undefined) {
      throw new Error(`parent not found: ${parentId}`);
    }
    parent.childIds.push(nodeId);
  };

  for (const block of sortedBlocks) {
    const firstRun = block.pageRuns[0];
    if (firstRun === undefined) {
      throw new Error(`block ${String(block.order)} has no pageRuns`);
    }
    if (!Number.isInteger(firstRun.page) || firstRun.page < 1 || firstRun.page > totalPages) {
      throw new RangeError(
        `block ${String(block.order)} pageRuns[0].page must be within 1..${String(totalPages)}; got ${String(firstRun.page)}`,
      );
    }
    const anchorPage = firstRun.page;
    const normalized = normalizeTextWithPages(block.text, block.pageRuns);
    if (normalized.text.length === 0) {
      // 规范化后为空的标题 / 段落提取块确定性丢弃。
      continue;
    }

    if (block.kind === "heading") {
      const level = resolveHeadingLevel(block.headingLevelHint);
      const nodeType = NODE_TYPE_BY_LEVEL[level];
      while (stack.length > 0) {
        const top = stack[stack.length - 1];
        if (top === undefined || top.level < level) {
          break;
        }
        stack.pop();
      }
      const parentId = stack[stack.length - 1]?.nodeId ?? rootId;
      const nodeId = nextNodeId(nodeType);
      const record: InitialNodeRecord = {
        nodeId,
        nodeType,
        level,
        title: normalized.text,
        text: null,
        parentId,
        childIds: [],
        anchorPage,
      };
      records.push(record);
      recordById.set(nodeId, record);
      appendToParent(parentId, nodeId);
      stack.push({ nodeId, level });
    } else {
      const parentId = stack[stack.length - 1]?.nodeId ?? rootId;
      const nodeId = nextNodeId("paragraph");
      const record: InitialNodeRecord = {
        nodeId,
        nodeType: "paragraph",
        level: 4,
        title: null,
        text: normalized.text,
        parentId,
        childIds: [],
        anchorPage,
        relativePageRuns: normalized.pageRuns,
      };
      records.push(record);
      recordById.set(nodeId, record);
      appendToParent(parentId, nodeId);
    }
  }

  // Assign absolute paragraph page runs in DFS reading order (records are already DFS preorder).
  const paragraphPageRuns: Record<string, PageRun[]> = {};
  let cursor = 0;
  for (const record of records) {
    if (record.nodeType !== "paragraph") {
      continue;
    }
    const text = record.text ?? "";
    const charStart = cursor;
    const charEnd = charStart + codePointLength(text);
    const relativeRuns = record.relativePageRuns ?? [];
    paragraphPageRuns[record.nodeId] = relativeRuns.map((run) => ({
      page: run.page,
      start: charStart + run.start,
      end: charStart + run.end,
    }));
    cursor = charEnd + 1;
  }

  const nodePageAnchors: Record<string, number> = {};
  const snapshotNodes = records.map((record) => {
    nodePageAnchors[record.nodeId] = record.anchorPage;
    return {
      nodeId: record.nodeId,
      nodeType: record.nodeType,
      level: record.level,
      title: record.title,
      text: record.text,
      parentId: record.parentId,
      childIds: [...record.childIds],
    };
  });

  const recomputed = recomputeStructure({
    handoutVersionId,
    structureVersion,
    totalPages,
    pageIndexKind,
    rootChildIds,
    nodes: snapshotNodes,
    nodePageAnchors,
    paragraphPageRuns,
  });

  return {
    ...recomputed,
    contentHash: computeContentHash(recomputed.tree, recomputed.sequence),
  };
}
