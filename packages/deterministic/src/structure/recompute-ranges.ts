/**
 * 结构树 / 段落序列 / 快照全量重算与不变量断言（纯确定性）。
 *
 * v3 口径（A1 / A2 / A3）：
 * - 字符偏移一律 Unicode 码点、左闭右开、相对 `normalizedBodyText`；
 * - `normalizedBodyText` 仅由全部段落节点 `text` 按 DFS 阅读顺序以单个 `\n` 连接（不含标题）；
 * - 章 / 节 / 小节节点 `charStart/charEnd` = 后代段落跨度（无后代段落为 `null`）；
 * - 段落 `pageSegments` 由快照 `paragraphPageRuns`（绝对码点区间）生成，`pageStart/pageEnd` = 首 / 末页；
 * - `pathNodeIds`：根下第一层章/节/小节节点 → 段落节点自身；直接挂根的段落为 `[nodeId]`；
 * - 节点 `pageStart/pageEnd` = 自身来源页锚点与全部后代页码的并集（min / max）。
 *
 * 每次建树 / 校正 / 恢复后全量调用；失败即抛 `Error`（调用方视为内部不变量破坏）。
 */

import {
  NODE_LEVEL_BY_TYPE,
  normalizedParagraphSequenceSchema,
  pageIndexKindSchema,
  SCHEMA_VERSION,
  structureTreeSchema,
} from "@handout/contracts";

import { codePointLength } from "../text/code-point.ts";
import { canonicalJson } from "./canonicalize.ts";
import type {
  NormalizedParagraph,
  NormalizedParagraphSequence,
  PageIndexKind,
  PageRun,
  PageSegment,
  SnapshotNode,
  StructureNode,
  StructureSnapshot,
  StructureTree,
} from "./types.ts";

export interface RecomputeInput {
  handoutVersionId: string;
  structureVersion: number;
  totalPages: number;
  pageIndexKind: PageIndexKind;
  rootChildIds: readonly string[];
  nodes: readonly SnapshotNode[];
  nodePageAnchors: Readonly<Record<string, number>>;
  /** 可选：节点自身锚点跨度最大页（缺省 = `nodePageAnchors[nodeId]`）。 */
  nodePageAnchorEnds?: Readonly<Record<string, number>>;
  /** 段落节点 → 绝对码点区间页归属（相对本次 `normalizedBodyText`，连续覆盖段落区间）。 */
  paragraphPageRuns: Readonly<Record<string, readonly PageRun[]>>;
}

export interface RecomputeResult {
  tree: StructureTree;
  sequence: NormalizedParagraphSequence;
  snapshot: StructureSnapshot;
}

function must<T>(value: T | undefined | null, message: string): T {
  if (value === undefined || value === null) {
    throw new Error(message);
  }
  return value;
}

const KNOWN_PAGE_INDEX_KINDS: ReadonlySet<string> = new Set(pageIndexKindSchema.options);

function assertIntAtLeast(value: number, minimum: number, name: string): void {
  if (!Number.isInteger(value) || value < minimum) {
    throw new Error(`${name} must be an integer >= ${String(minimum)}; got ${String(value)}`);
  }
}

/**
 * 按 DFS 阅读顺序把段落相对页区间（相对段落文本）平移为绝对码点区间（相对 normalizedBodyText）。
 * 供建树与校正共用；`ordered` 必须已是 DFS 前序。
 */
export function absoluteParagraphPageRuns(
  ordered: readonly SnapshotNode[],
  relativeRuns: Readonly<Record<string, readonly PageRun[]>>,
): Record<string, PageRun[]> {
  const result: Record<string, PageRun[]> = {};
  let cursor = 0;
  for (const node of ordered) {
    if (node.nodeType !== "paragraph") {
      continue;
    }
    const text = must(node.text, `paragraph ${node.nodeId} missing text`);
    const runs = relativeRuns[node.nodeId];
    if (runs === undefined) {
      throw new Error(`missing pageRuns for paragraph ${node.nodeId}`);
    }
    const charStart = cursor;
    result[node.nodeId] = runs.map((run) => ({
      page: run.page,
      start: charStart + run.start,
      end: charStart + run.end,
    }));
    cursor = charStart + codePointLength(text) + 1;
  }
  return result;
}

function sameStringArray(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function assertNodeContentShape(node: SnapshotNode, handoutVersionId: string): void {
  if (node.nodeId.length === 0 || node.parentId.length === 0) {
    throw new Error("nodeId / parentId must not be empty");
  }
  if (node.nodeId === handoutVersionId) {
    throw new Error(`nodeId must not equal handoutVersionId: ${node.nodeId}`);
  }
  if (NODE_LEVEL_BY_TYPE[node.nodeType] !== node.level) {
    throw new Error(`nodeType/level mismatch on ${node.nodeId}`);
  }
  if (node.nodeType === "paragraph") {
    if (node.title !== null) {
      throw new Error(`paragraph node must have title=null: ${node.nodeId}`);
    }
    if (node.text === null || node.text.length === 0 || node.text.includes("\n")) {
      throw new Error(`paragraph node text must be non-empty single line: ${node.nodeId}`);
    }
    if (node.childIds.length !== 0) {
      throw new Error(`paragraph node must be a leaf: ${node.nodeId}`);
    }
  } else {
    if (node.text !== null) {
      throw new Error(`heading node must have text=null: ${node.nodeId}`);
    }
    if (node.title === null || node.title.length === 0 || node.title.includes("\n")) {
      throw new Error(`heading node title must be non-empty single line: ${node.nodeId}`);
    }
  }
  const seenChildren = new Set<string>();
  for (const childId of node.childIds) {
    if (childId.length === 0) {
      throw new Error(`childIds contains empty id on ${node.nodeId}`);
    }
    if (seenChildren.has(childId)) {
      throw new Error(`duplicate child id ${childId} on ${node.nodeId}`);
    }
    seenChildren.add(childId);
  }
}

interface DfsResult {
  ordered: SnapshotNode[];
  nodeMap: Map<string, SnapshotNode>;
}

function dfsPreorder(
  handoutVersionId: string,
  rootChildIds: readonly string[],
  nodes: readonly SnapshotNode[],
): DfsResult {
  const nodeMap = new Map<string, SnapshotNode>();
  for (const node of nodes) {
    assertNodeContentShape(node, handoutVersionId);
    if (nodeMap.has(node.nodeId)) {
      throw new Error(`duplicate nodeId: ${node.nodeId}`);
    }
    nodeMap.set(node.nodeId, node);
  }
  const ordered: SnapshotNode[] = [];
  const visited = new Set<string>();

  const visit = (nodeId: string, expectedParentId: string, parent: SnapshotNode | null): void => {
    if (nodeId === handoutVersionId) {
      throw new Error("rootId must not appear in nodes / childIds");
    }
    if (visited.has(nodeId)) {
      throw new Error(`cycle or duplicate node reference: ${nodeId}`);
    }
    const node = nodeMap.get(nodeId);
    if (node === undefined) {
      throw new Error(`orphan child reference: ${nodeId}`);
    }
    if (node.parentId !== expectedParentId) {
      throw new Error(
        `parentId mismatch on ${nodeId}: expected ${expectedParentId}, got ${node.parentId}`,
      );
    }
    if (parent !== null) {
      if (parent.nodeType === "paragraph") {
        throw new Error(`paragraph node cannot be a parent: ${parent.nodeId}`);
      }
      if (parent.level >= node.level) {
        throw new Error(
          `illegal parent-child levels: parent ${parent.nodeId} (L${String(parent.level)}) -> child ${nodeId} (L${String(node.level)})`,
        );
      }
    }
    visited.add(nodeId);
    ordered.push(node);
    for (const childId of node.childIds) {
      visit(childId, node.nodeId, node);
    }
  };

  const seenRootChildren = new Set<string>();
  for (const rootChildId of rootChildIds) {
    if (seenRootChildren.has(rootChildId)) {
      throw new Error(`duplicate root child id: ${rootChildId}`);
    }
    seenRootChildren.add(rootChildId);
    visit(rootChildId, handoutVersionId, null);
  }
  if (visited.size !== nodeMap.size) {
    throw new Error(`orphan nodes not reachable from root: ${String(nodeMap.size - visited.size)}`);
  }
  return { ordered, nodeMap };
}

function pathNodeIdsFor(
  paragraph: SnapshotNode,
  nodeMap: ReadonlyMap<string, SnapshotNode>,
  rootId: string,
): string[] {
  const path: string[] = [paragraph.nodeId];
  let current = paragraph;
  while (current.parentId !== rootId) {
    const parent = must(nodeMap.get(current.parentId), `missing parent ${current.parentId}`);
    if (parent.nodeType === "paragraph") {
      throw new Error(`paragraph cannot be an ancestor: ${parent.nodeId}`);
    }
    path.push(parent.nodeId);
    current = parent;
  }
  path.reverse();
  return path;
}

/** 把段落绝对页区间归一化为规范 `pageSegments`（合并相邻同页段并校验覆盖 / 页序）。 */
function normalizePageSegments(
  runs: readonly PageRun[],
  charStart: number,
  charEnd: number,
  totalPages: number,
  nodeId: string,
): PageSegment[] {
  if (runs.length === 0) {
    throw new Error(`paragraph ${nodeId} must have at least one page run`);
  }
  let cursor = charStart;
  let previousPage = 0;
  const segments: PageSegment[] = [];
  for (const run of runs) {
    assertIntAtLeast(run.page, 1, `pageRuns.page(${nodeId})`);
    if (!Number.isInteger(run.start) || !Number.isInteger(run.end)) {
      throw new Error(`pageRuns bounds must be integers on ${nodeId}`);
    }
    if (run.start !== cursor || run.end <= run.start) {
      throw new Error(
        `pageRuns must contiguously cover paragraph ${nodeId} [${String(charStart)}, ${String(charEnd)}); got [${String(run.start)}, ${String(run.end)}) at cursor ${String(cursor)}`,
      );
    }
    if (run.page < previousPage) {
      throw new Error(`pageRuns.page must be non-decreasing on ${nodeId}`);
    }
    if (run.page > totalPages) {
      throw new Error(`pageRuns.page ${String(run.page)} exceeds totalPages ${String(totalPages)}`);
    }
    previousPage = run.page;
    cursor = run.end;
    const last = segments[segments.length - 1];
    if (last !== undefined && last.page === run.page && last.charEnd === run.start) {
      last.charEnd = run.end;
    } else {
      segments.push({ page: run.page, charStart: run.start, charEnd: run.end });
    }
  }
  if (cursor !== charEnd) {
    throw new Error(
      `pageRuns must cover paragraph ${nodeId} up to charEnd ${String(charEnd)}; ended at ${String(cursor)}`,
    );
  }
  return segments;
}

/**
 * 全量重算结构树、段落序列与内部快照并校验不变量。
 * `paragraphPageRuns` 必须是相对本次布局的绝对码点区间（由调用方按新阅读顺序平移 / 拼接）。
 */
export function recomputeStructure(input: RecomputeInput): RecomputeResult {
  const {
    handoutVersionId,
    structureVersion,
    totalPages,
    pageIndexKind,
    rootChildIds,
    nodes,
    nodePageAnchors,
    nodePageAnchorEnds,
    paragraphPageRuns,
  } = input;
  if (handoutVersionId.length === 0) {
    throw new Error("handoutVersionId must not be empty");
  }
  assertIntAtLeast(structureVersion, 1, "structureVersion");
  assertIntAtLeast(totalPages, 1, "totalPages");
  if (!KNOWN_PAGE_INDEX_KINDS.has(pageIndexKind)) {
    throw new Error(`unknown pageIndexKind: ${String(pageIndexKind)}`);
  }

  const { ordered, nodeMap } = dfsPreorder(handoutVersionId, rootChildIds, nodes);
  const rootId = handoutVersionId;

  // Validate anchors exist for every node and are within 1..totalPages.
  for (const node of ordered) {
    const anchor = nodePageAnchors[node.nodeId];
    if (anchor === undefined) {
      throw new Error(`missing page anchor for node ${node.nodeId}`);
    }
    assertIntAtLeast(anchor, 1, `nodePageAnchors[${node.nodeId}]`);
    if (anchor > totalPages) {
      throw new Error(`page anchor ${String(anchor)} exceeds totalPages ${String(totalPages)}`);
    }
    const anchorEnd = nodePageAnchorEnds?.[node.nodeId];
    if (anchorEnd !== undefined) {
      assertIntAtLeast(anchorEnd, anchor, `nodePageAnchorEnds[${node.nodeId}]`);
      if (anchorEnd > totalPages) {
        throw new Error(
          `page anchor end ${String(anchorEnd)} exceeds totalPages ${String(totalPages)}`,
        );
      }
    }
  }

  // Paragraph ranges (code point offsets, paragraph-only body).
  const paragraphs: NormalizedParagraph[] = [];
  const paragraphById = new Map<string, NormalizedParagraph>();
  let cursor = 0;
  for (const node of ordered) {
    if (node.nodeType !== "paragraph") {
      continue;
    }
    const text = must(node.text, `paragraph ${node.nodeId} missing text`);
    const charStart = cursor;
    const charEnd = charStart + codePointLength(text);
    const runs = paragraphPageRuns[node.nodeId];
    if (runs === undefined) {
      throw new Error(`missing pageRuns for paragraph ${node.nodeId}`);
    }
    const segments = normalizePageSegments(runs, charStart, charEnd, totalPages, node.nodeId);
    const firstSegment = must(segments[0], `paragraph ${node.nodeId} has empty pageSegments`);
    const lastSegment = must(
      segments[segments.length - 1],
      `paragraph ${node.nodeId} has empty pageSegments`,
    );
    const paragraph: NormalizedParagraph = {
      paragraphId: node.nodeId,
      nodeId: node.nodeId,
      order: paragraphs.length,
      text,
      pageStart: firstSegment.page,
      pageEnd: lastSegment.page,
      pageSegments: segments,
      charStart,
      charEnd,
      pathNodeIds: pathNodeIdsFor(node, nodeMap, rootId),
    };
    paragraphs.push(paragraph);
    paragraphById.set(node.nodeId, paragraph);
    cursor = charEnd + 1;
  }
  const normalizedBodyText = paragraphs.map((paragraph) => paragraph.text).join("\n");

  interface SubtreeAggregate {
    charStart: number | null;
    charEnd: number | null;
    minPage: number;
    maxPage: number;
  }
  const aggregate = new Map<string, SubtreeAggregate>();
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const node = must(ordered[index], `ordered node missing at ${String(index)}`);
    const anchor = must(nodePageAnchors[node.nodeId], `anchor missing on ${node.nodeId}`);
    let minPage = anchor;
    let maxPage = Math.max(anchor, nodePageAnchorEnds?.[node.nodeId] ?? anchor);
    let firstCharStart: number | null = null;
    let lastCharEnd: number | null = null;
    for (const childId of node.childIds) {
      const childAggregate = must(aggregate.get(childId), `aggregate missing for child ${childId}`);
      minPage = Math.min(minPage, childAggregate.minPage);
      maxPage = Math.max(maxPage, childAggregate.maxPage);
      if (childAggregate.charStart !== null && childAggregate.charEnd !== null) {
        if (firstCharStart === null) {
          firstCharStart = childAggregate.charStart;
        }
        lastCharEnd = childAggregate.charEnd;
      }
    }
    if (node.nodeType === "paragraph") {
      const paragraph = must(paragraphById.get(node.nodeId), `paragraph missing ${node.nodeId}`);
      const pageStart = must(paragraph.pageStart, `paragraph ${node.nodeId} pageStart null`);
      const pageEnd = must(paragraph.pageEnd, `paragraph ${node.nodeId} pageEnd null`);
      minPage = Math.min(minPage, pageStart);
      maxPage = Math.max(maxPage, pageEnd);
      aggregate.set(node.nodeId, {
        charStart: paragraph.charStart,
        charEnd: paragraph.charEnd,
        minPage,
        maxPage,
      });
    } else {
      aggregate.set(node.nodeId, {
        charStart: firstCharStart,
        charEnd: lastCharEnd,
        minPage,
        maxPage,
      });
    }
  }

  const outNodes: StructureNode[] = ordered.map((node) => {
    const item = must(aggregate.get(node.nodeId), `aggregate missing ${node.nodeId}`);
    return {
      nodeId: node.nodeId,
      nodeType: node.nodeType,
      level: node.level,
      title: node.title,
      text: node.text,
      parentId: node.parentId,
      childIds: [...node.childIds],
      pageStart: item.minPage,
      pageEnd: item.maxPage,
      charStart: item.charStart,
      charEnd: item.charEnd,
    };
  });

  const tree: StructureTree = {
    schemaVersion: SCHEMA_VERSION,
    handoutVersionId,
    structureVersion,
    rootId,
    totalPages,
    pageIndexKind,
    nodes: outNodes,
  };
  const sequence: NormalizedParagraphSequence = {
    schemaVersion: SCHEMA_VERSION,
    handoutVersionId,
    structureVersion,
    totalPages,
    pageIndexKind,
    normalizedBodyText,
    paragraphs,
  };
  const anchorEndEntries = ordered.flatMap((node) => {
    const anchor = must(nodePageAnchors[node.nodeId], "anchor missing");
    const anchorEnd = nodePageAnchorEnds?.[node.nodeId];
    return anchorEnd !== undefined && anchorEnd > anchor ? [[node.nodeId, anchorEnd] as const] : [];
  });
  const snapshot: StructureSnapshot = {
    schemaVersion: SCHEMA_VERSION,
    handoutVersionId,
    structureVersion,
    totalPages,
    pageIndexKind,
    rootChildIds: [...rootChildIds],
    nodes: ordered.map((node) => ({
      nodeId: node.nodeId,
      nodeType: node.nodeType,
      level: node.level,
      title: node.title,
      text: node.text,
      parentId: node.parentId,
      childIds: [...node.childIds],
    })),
    nodePageAnchors: Object.fromEntries(
      ordered.map((node) => [node.nodeId, must(nodePageAnchors[node.nodeId], "anchor missing")]),
    ),
    ...(anchorEndEntries.length > 0
      ? { nodePageAnchorEnds: Object.fromEntries(anchorEndEntries) }
      : {}),
    paragraphPageRuns: Object.fromEntries(
      paragraphs.map((paragraph) => [
        paragraph.nodeId,
        must(paragraph.pageSegments, `paragraph ${paragraph.nodeId} pageSegments null`).map(
          (segment) => ({ page: segment.page, start: segment.charStart, end: segment.charEnd }),
        ),
      ]),
    ),
  };

  return { tree, sequence, snapshot };
}

/** 从内部快照恢复结构树 / 段落序列（崩溃恢复 / 回退用；structureVersion 可覆盖）。 */
export function restoreStructureFromSnapshot(
  snapshot: StructureSnapshot,
  override?: { structureVersion?: number },
): RecomputeResult {
  return recomputeStructure({
    handoutVersionId: snapshot.handoutVersionId,
    structureVersion: override?.structureVersion ?? snapshot.structureVersion,
    totalPages: snapshot.totalPages,
    pageIndexKind: snapshot.pageIndexKind,
    rootChildIds: snapshot.rootChildIds,
    nodes: snapshot.nodes,
    nodePageAnchors: snapshot.nodePageAnchors,
    ...(snapshot.nodePageAnchorEnds !== undefined
      ? { nodePageAnchorEnds: snapshot.nodePageAnchorEnds }
      : {}),
    paragraphPageRuns: snapshot.paragraphPageRuns,
  });
}

/**
 * 独立不变量断言（AC-09～AC-12）：schema、图合法性、区间 / 页码 / 序列一致性；
 * 传入快照时再从快照重算并与给定树 / 序列逐字段比对（双算一致）。
 */
export function assertStructureInvariants(
  tree: StructureTree,
  sequence: NormalizedParagraphSequence,
  snapshot?: StructureSnapshot,
): void {
  structureTreeSchema.parse(tree);
  normalizedParagraphSequenceSchema.parse(sequence);

  if (tree.rootId !== tree.handoutVersionId) {
    throw new Error("structure invariant failed: rootId must equal handoutVersionId");
  }
  if (
    tree.handoutVersionId !== sequence.handoutVersionId ||
    tree.structureVersion !== sequence.structureVersion ||
    tree.totalPages !== sequence.totalPages ||
    tree.pageIndexKind !== sequence.pageIndexKind
  ) {
    throw new Error("structure invariant failed: tree / sequence header mismatch");
  }

  const rootId = tree.rootId;
  const snapshotNodes: SnapshotNode[] = tree.nodes.map((node) => ({
    nodeId: node.nodeId,
    nodeType: node.nodeType,
    level: node.level,
    title: node.title,
    text: node.text,
    parentId: node.parentId,
    childIds: [...node.childIds],
  }));
  const { ordered, nodeMap } = dfsPreorder(
    tree.handoutVersionId,
    tree.nodes.filter((node) => node.parentId === rootId).map((node) => node.nodeId),
    snapshotNodes,
  );
  // Reorder check: tree.nodes must already be DFS preorder.
  for (let index = 0; index < tree.nodes.length; index += 1) {
    const expected = ordered[index];
    const actual = tree.nodes[index];
    if (expected === undefined || actual === undefined || expected.nodeId !== actual.nodeId) {
      throw new Error("structure invariant failed: nodes are not in DFS preorder");
    }
  }

  // Paragraph sequence vs paragraph nodes.
  const paragraphNodes = tree.nodes.filter((node) => node.nodeType === "paragraph");
  if (paragraphNodes.length !== sequence.paragraphs.length) {
    throw new Error("structure invariant failed: paragraph count mismatch");
  }
  const body = sequence.paragraphs.map((paragraph) => paragraph.text).join("\n");
  if (body !== sequence.normalizedBodyText) {
    throw new Error("structure invariant failed: normalizedBodyText must join paragraph texts");
  }
  let cursor = 0;
  for (let index = 0; index < sequence.paragraphs.length; index += 1) {
    const paragraph = must(sequence.paragraphs[index], `paragraph missing at ${String(index)}`);
    const node = must(paragraphNodes[index], `paragraph node missing at ${String(index)}`);
    if (paragraph.paragraphId !== paragraph.nodeId || paragraph.nodeId !== node.nodeId) {
      throw new Error(
        `structure invariant failed: paragraph ${paragraph.nodeId} does not match node`,
      );
    }
    if (paragraph.order !== index) {
      throw new Error(
        `structure invariant failed: paragraph order mismatch on ${paragraph.nodeId}`,
      );
    }
    if (paragraph.text !== node.text) {
      throw new Error(`structure invariant failed: paragraph text mismatch on ${paragraph.nodeId}`);
    }
    if (paragraph.charStart !== cursor) {
      throw new Error(`structure invariant failed: charStart mismatch on ${paragraph.nodeId}`);
    }
    const charEnd = paragraph.charStart + codePointLength(paragraph.text);
    if (paragraph.charEnd !== charEnd) {
      throw new Error(`structure invariant failed: charEnd mismatch on ${paragraph.nodeId}`);
    }
    cursor = charEnd + 1;
    if (paragraph.pathNodeIds[paragraph.pathNodeIds.length - 1] !== paragraph.nodeId) {
      throw new Error(
        `structure invariant failed: pathNodeIds must end at nodeId on ${paragraph.nodeId}`,
      );
    }
    const expectedPath = pathNodeIdsFor(
      must(nodeMap.get(node.nodeId), "node missing"),
      nodeMap,
      rootId,
    );
    if (!sameStringArray(paragraph.pathNodeIds, expectedPath)) {
      throw new Error(`structure invariant failed: pathNodeIds mismatch on ${paragraph.nodeId}`);
    }
    if (paragraph.pageSegments === null) {
      if (paragraph.pageStart !== null || paragraph.pageEnd !== null) {
        throw new Error(
          `structure invariant failed: null pageSegments requires null pageStart/End on ${paragraph.nodeId}`,
        );
      }
    } else {
      const first = paragraph.pageSegments[0];
      const last = paragraph.pageSegments[paragraph.pageSegments.length - 1];
      if (first === undefined || last === undefined) {
        throw new Error(`structure invariant failed: empty pageSegments on ${paragraph.nodeId}`);
      }
      if (paragraph.pageStart !== first.page || paragraph.pageEnd !== last.page) {
        throw new Error(
          `structure invariant failed: pageStart/pageEnd vs pageSegments mismatch on ${paragraph.nodeId}`,
        );
      }
      if (first.charStart !== paragraph.charStart || last.charEnd !== paragraph.charEnd) {
        throw new Error(
          `structure invariant failed: pageSegments coverage mismatch on ${paragraph.nodeId}`,
        );
      }
      let segCursor = paragraph.charStart;
      let previousPage = 0;
      for (const segment of paragraph.pageSegments) {
        if (segment.charStart !== segCursor || segment.charEnd <= segment.charStart) {
          throw new Error(
            `structure invariant failed: pageSegments not contiguous on ${paragraph.nodeId}`,
          );
        }
        if (segment.page < previousPage || segment.page > sequence.totalPages) {
          throw new Error(
            `structure invariant failed: pageSegments page order/range invalid on ${paragraph.nodeId}`,
          );
        }
        previousPage = segment.page;
        segCursor = segment.charEnd;
      }
      if (segCursor !== paragraph.charEnd) {
        throw new Error(
          `structure invariant failed: pageSegments incomplete on ${paragraph.nodeId}`,
        );
      }
    }
  }
  if (sequence.paragraphs.length === 0 && sequence.normalizedBodyText !== "") {
    throw new Error("structure invariant failed: empty paragraph list requires empty body");
  }

  // Paragraph node ranges / pages must equal sequence ranges / pages.
  const treeNodeById = new Map(tree.nodes.map((node) => [node.nodeId, node]));
  for (const paragraph of sequence.paragraphs) {
    const node = must(treeNodeById.get(paragraph.nodeId), "paragraph node missing");
    if (node.charStart !== paragraph.charStart || node.charEnd !== paragraph.charEnd) {
      throw new Error(`structure invariant failed: node range mismatch on ${paragraph.nodeId}`);
    }
    if (
      paragraph.pageStart !== null &&
      paragraph.pageEnd !== null &&
      (node.pageStart !== paragraph.pageStart || node.pageEnd !== paragraph.pageEnd)
    ) {
      throw new Error(
        `structure invariant failed: node page range mismatch on ${paragraph.nodeId}`,
      );
    }
  }

  // Heading spans = descendant paragraph span or null.
  const paragraphByNodeId = new Map(
    sequence.paragraphs.map((paragraph) => [paragraph.nodeId, paragraph]),
  );
  interface SpanAggregate {
    charStart: number | null;
    charEnd: number | null;
    minPage: number | null;
    maxPage: number | null;
  }
  const headingSpan = new Map<string, SpanAggregate>();
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const node = must(ordered[index], "node missing");
    if (node.nodeType === "paragraph") {
      const paragraph = must(paragraphByNodeId.get(node.nodeId), "paragraph missing");
      headingSpan.set(node.nodeId, {
        charStart: paragraph.charStart,
        charEnd: paragraph.charEnd,
        minPage: paragraph.pageStart,
        maxPage: paragraph.pageEnd,
      });
    } else {
      let firstStart: number | null = null;
      let lastEnd: number | null = null;
      let minPage: number | null = null;
      let maxPage: number | null = null;
      for (const childId of node.childIds) {
        const childSpan = must(headingSpan.get(childId), `child span missing ${childId}`);
        if (childSpan.charStart !== null && childSpan.charEnd !== null) {
          if (firstStart === null) {
            firstStart = childSpan.charStart;
          }
          lastEnd = childSpan.charEnd;
        }
        if (childSpan.minPage !== null && childSpan.maxPage !== null) {
          minPage = minPage === null ? childSpan.minPage : Math.min(minPage, childSpan.minPage);
          maxPage = maxPage === null ? childSpan.maxPage : Math.max(maxPage, childSpan.maxPage);
        }
      }
      headingSpan.set(node.nodeId, {
        charStart: firstStart,
        charEnd: lastEnd,
        minPage,
        maxPage,
      });
    }
  }
  for (const node of tree.nodes) {
    const span = must(headingSpan.get(node.nodeId), `span missing ${node.nodeId}`);
    if (node.charStart !== span.charStart || node.charEnd !== span.charEnd) {
      throw new Error(`structure invariant failed: node ${node.nodeId} char span mismatch`);
    }
    if (
      span.minPage !== null &&
      span.maxPage !== null &&
      (node.pageStart > span.minPage || node.pageEnd < span.maxPage)
    ) {
      throw new Error(
        `structure invariant failed: node ${node.nodeId} page span does not cover descendants`,
      );
    }
    if (node.pageStart > node.pageEnd || node.pageEnd > tree.totalPages || node.pageStart < 1) {
      throw new Error(`structure invariant failed: node ${node.nodeId} page range invalid`);
    }
  }

  if (snapshot !== undefined) {
    if (
      snapshot.handoutVersionId !== tree.handoutVersionId ||
      snapshot.structureVersion !== tree.structureVersion ||
      snapshot.totalPages !== tree.totalPages ||
      snapshot.pageIndexKind !== tree.pageIndexKind
    ) {
      throw new Error("structure invariant failed: snapshot header mismatch");
    }
    const recomputed = restoreStructureFromSnapshot(snapshot);
    if (canonicalJson(recomputed.tree) !== canonicalJson(tree)) {
      throw new Error(
        "structure invariant failed: snapshot recompute tree differs from given tree",
      );
    }
    if (canonicalJson(recomputed.sequence) !== canonicalJson(sequence)) {
      throw new Error(
        "structure invariant failed: snapshot recompute sequence differs from given sequence",
      );
    }
  }
}
