import {
  CHUNK_BOUNDARY_UNATTACHED,
  NO_BODY_TEXT_MESSAGE,
  NODE_LEVEL_BY_TYPE,
  nodeTypeSchema,
  normalizedParagraphSequenceSchema,
  pageIndexKindSchema,
  SCHEMA_VERSION,
  SHA256_HEX_PATTERN,
  structureTreeSchema,
  type Chunk,
  type ChunkErrorCode,
  type ChunkingBinding,
  type ChunkingParams,
  type ChunkingResult,
  type ChunkReasonCode,
  type AppError,
  type NormalizedParagraph,
  type PageSegment,
  type StructureNode,
  type StructurePathEntry,
} from "@handout/contracts";

import { assignChunkIds } from "../citation/chunk-id.ts";
import { DEFAULT_CHUNKING_PARAMS } from "../config/chunking.ts";
import { codePointLength, codePoints } from "../text/code-point.ts";
import {
  toCodePointValues,
  visibleCharCount,
  visibleCharCountInRange,
} from "../text/visible-chars.ts";
import { partitionUnits } from "./balance.ts";
import { computeChunkingStats } from "./chunk-stats.ts";
import { splitOversizeUnit } from "./oversize-split.ts";
import { computePageSpans } from "./page-spans.ts";
import { splitSentenceRanges } from "./sentence.ts";
import { createChunkingCurrent } from "./stale.ts";

/**
 * 结构感知切分引擎入口 `chunkHandout`（模块 2，`split-v1`）。
 *
 * 输入：校正后的结构树 `StructureTree`（模块 1 v3）、规范化正文段落序列
 * `NormalizedParagraphSequence`（模块 1 v3）、`structureContentHash`（取自模块 1 `meta.json`
 * 的 `contentHash`）与可选 `ChunkingParams`。
 *
 * 输出：`{ ok: true, result: ChunkingResult }` 或 `{ ok: false, error: AppError }`
 * （统一 `AppError` 信封（`@handout/contracts` `errors/app.ts`），错误分类码放 `detail.reasonCode`；取消不是错误）。
 *
 * - 错误码映射顺序：`schemaVersion` → `overlapChars !== 0` → `ChunkingParams`（按架构师注记）。
 * - 空段落序列 / 空树 / 全空白段落序列为合法「无正文」输入 → 成功 0 片段 + `NO_BODY_TEXT`，
 *   `stats` 全 0。
 * - 纯确定性：零 I/O、零网络、零模型、不读时钟 / 随机 / 环境变量 / locale / `Intl`；
 *   输入数组顺序按契约即阅读顺序，不额外排序；输出构造顺序固定。
 */

export type ChunkHandoutOutcome =
  | { ok: true; result: ChunkingResult }
  | { ok: false; error: AppError };

type Validation<T> = { ok: true; value: T } | { ok: false; error: AppError };

interface ReasonText {
  message: string;
  guidance: string;
  retryable?: boolean;
}

const REASON_TEXT: Readonly<Partial<Record<ChunkReasonCode, ReasonText>>> = {
  SCHEMA_VERSION_UNSUPPORTED: {
    message: "输入 schemaVersion 不受支持",
    guidance: "请使用契约支持的 schemaVersion 1 重新生成结构树与段落序列",
  },
  ROOT_MISMATCH: {
    message: "结构树 rootId 与讲义版本不一致",
    guidance: "请校正结构树的根标识（rootId 必须等于 handoutVersionId）后重试",
  },
  MISSING_FIELD: {
    message: "输入缺少必要字段或字段类型非法",
    guidance: "请检查结构树 / 段落序列输入是否完整并符合契约",
  },
  NODE_NOT_FOUND: {
    message: "引用了不存在的结构节点",
    guidance: "请检查结构树节点引用或段落序列的节点 ID",
  },
  DUPLICATE_NODE_ID: {
    message: "结构树含重复 nodeId",
    guidance: "请校正结构树节点 ID 唯一性后重试",
  },
  TREE_CYCLE: {
    message: "结构树含环",
    guidance: "请校正结构树父子关系，确保为无环树",
  },
  ORPHAN_NODE: {
    message: "结构树含孤儿节点",
    guidance: "请校正结构树父子关系，确保全部节点可追溯到根",
  },
  INVALID_NODE_TYPE: {
    message: "节点类型或层级非法",
    guidance: "请检查 nodeType 与 level 的对应关系及标题 / 正文归属",
  },
  INVALID_PARENT_CHILD: {
    message: "结构树父子关系非法",
    guidance: "请检查节点父子关系、层级递增与子节点顺序",
  },
  PARAGRAPH_NODE_MISMATCH: {
    message: "段落序列与段落节点不一致",
    guidance: "请确保段落序列与结构树中的段落节点一一对应",
  },
  PARAGRAPH_ORDER_INVALID: {
    message: "段落顺序非法",
    guidance: "请按结构树阅读顺序重新生成段落序列并保证 order 从 0 连续递增",
  },
  PARAGRAPH_NOT_IN_TREE: {
    message: "段落序列与结构树段落节点不一一对应",
    guidance: "请重新生成段落序列，确保覆盖且仅覆盖全部段落节点",
  },
  HANDOUT_VERSION_MISMATCH: {
    message: "讲义版本标识不一致",
    guidance: "请确保结构树、段落序列与输入使用同一 handoutVersionId",
  },
  STRUCTURE_VERSION_MISMATCH: {
    message: "结构版本不一致",
    guidance: "请确保结构树与段落序列的 structureVersion 一致",
  },
  BODY_RANGE_MISMATCH: {
    message: "段落字符区间与规范化正文不一致",
    guidance: "请按码点坐标重新计算段落 charStart / charEnd 与规范化正文",
  },
  BODY_TEXT_MISMATCH: {
    message: "规范化正文与段落文本不一致",
    guidance: "请确保 normalizedBodyText 由全部段落 text 以单个换行符连接生成",
  },
  CHAR_RANGE_INVALID: {
    message: "节点字符区间非法",
    guidance: "请按码点坐标重新计算结构节点与段落的字符区间",
  },
  PAGE_MAPPING_INVALID: {
    message: "页码映射元数据非法",
    guidance: "请检查 totalPages、pageIndexKind 与节点页码锚点",
  },
  PAGE_SEGMENTS_INVALID: {
    message: "段落分页区间非法",
    guidance: "请确保 pageSegments 连续覆盖段落区间且页号非降并与起止页一致",
  },
  PATH_NODE_IDS_INVALID: {
    message: "段落结构路径非法",
    guidance: "请按结构树父子链重新生成段落 pathNodeIds",
  },
  UNSPLITTABLE_GRAPHEME: {
    message: "存在无法按字素簇边界拆分的超长句段",
    guidance: "当前 maxChars 小于首个字素簇的可见字符数，请调大 maxChars 后重试",
    retryable: false,
  },
  MIN_CHARS_INVALID: {
    message: "切分参数 minChars 非法",
    guidance: "minChars 须为不小于 1 的整数",
    retryable: false,
  },
  MAX_CHARS_INVALID: {
    message: "切分参数 maxChars 非法",
    guidance: "maxChars 须为不小于 1 的整数",
    retryable: false,
  },
  MIN_GREATER_THAN_MAX: {
    message: "切分参数 minChars 大于 maxChars",
    guidance: "请确保 minChars ≤ maxChars",
    retryable: false,
  },
  OVERLAP_NOT_ZERO: {
    message: "本期不支持非零重叠切分",
    guidance: "请将 overlapChars 设为 0（本期固定为 0，不提供重叠配置）",
    retryable: false,
  },
};

const FALLBACK_REASON_TEXT: ReasonText = {
  message: "切分输入非法",
  guidance: "请检查输入是否符合契约",
};

function makeError(code: ChunkErrorCode, reasonCode: ChunkReasonCode, field?: string): AppError {
  const text = REASON_TEXT[reasonCode] ?? FALLBACK_REASON_TEXT;
  const detail: { reasonCode: ChunkReasonCode; field?: string } = { reasonCode };
  if (field !== undefined) {
    detail.field = field;
  }
  return {
    code,
    message: text.message,
    guidance: text.guidance,
    retryable: text.retryable ?? false,
    detail,
  };
}

function inputFailure<T>(reasonCode: ChunkReasonCode, field?: string): Validation<T> {
  return { ok: false, error: makeError("CHUNK_INPUT_INVALID", reasonCode, field) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

// ---------------------------------------------------------------------------
// 结构树校验
// ---------------------------------------------------------------------------

interface TreeModel {
  raw: Record<string, unknown>;
  handoutVersionId: string;
  structureVersion: number;
  totalPages: number;
  pageIndexKind: string;
  rootId: string;
  nodes: StructureNode[];
  nodeById: Map<string, StructureNode>;
  rootChildren: StructureNode[];
  preorderIndex: Map<string, number>;
  ancestry: Map<string, string[]>;
}

function validateTree(
  raw: Record<string, unknown>,
  topHandoutVersionId: string,
): Validation<TreeModel> {
  const handoutVersionId = raw.handoutVersionId;
  if (handoutVersionId === undefined) {
    return inputFailure("MISSING_FIELD", "structureTree.handoutVersionId");
  }
  if (!isNonEmptyString(handoutVersionId)) {
    return inputFailure("MISSING_FIELD", "structureTree.handoutVersionId");
  }
  if (handoutVersionId !== topHandoutVersionId) {
    return inputFailure("HANDOUT_VERSION_MISMATCH", "structureTree.handoutVersionId");
  }
  const structureVersion = raw.structureVersion;
  if (structureVersion === undefined) {
    return inputFailure("MISSING_FIELD", "structureTree.structureVersion");
  }
  if (!isInteger(structureVersion) || structureVersion < 1) {
    return inputFailure("MISSING_FIELD", "structureTree.structureVersion");
  }
  const rootId = raw.rootId;
  if (rootId === undefined) {
    return inputFailure("MISSING_FIELD", "structureTree.rootId");
  }
  if (!isNonEmptyString(rootId)) {
    return inputFailure("MISSING_FIELD", "structureTree.rootId");
  }
  if (rootId !== handoutVersionId) {
    return inputFailure("ROOT_MISMATCH", "structureTree.rootId");
  }
  const totalPages = raw.totalPages;
  if (totalPages === undefined) {
    return inputFailure("MISSING_FIELD", "structureTree.totalPages");
  }
  if (!isInteger(totalPages) || totalPages < 1) {
    return inputFailure("MISSING_FIELD", "structureTree.totalPages");
  }
  const pageIndexKindRaw = raw.pageIndexKind;
  if (pageIndexKindRaw === undefined) {
    return inputFailure("MISSING_FIELD", "structureTree.pageIndexKind");
  }
  const pageIndexKindParsed = pageIndexKindSchema.safeParse(pageIndexKindRaw);
  if (!pageIndexKindParsed.success) {
    return inputFailure("MISSING_FIELD", "structureTree.pageIndexKind");
  }
  const pageIndexKind = pageIndexKindParsed.data;
  const rawNodes = raw.nodes;
  if (rawNodes === undefined) {
    return inputFailure("MISSING_FIELD", "structureTree.nodes");
  }
  if (!Array.isArray(rawNodes)) {
    return inputFailure("MISSING_FIELD", "structureTree.nodes");
  }

  const nodeById = new Map<string, StructureNode>();
  const nodes: StructureNode[] = [];
  for (let index = 0; index < rawNodes.length; index += 1) {
    const rawNode: unknown = rawNodes[index];
    const basePath = `structureTree.nodes[${String(index)}]`;
    if (!isRecord(rawNode)) {
      return inputFailure("MISSING_FIELD", basePath);
    }
    const nodeId = rawNode.nodeId;
    if (nodeId === undefined || !isNonEmptyString(nodeId)) {
      return inputFailure("MISSING_FIELD", `${basePath}.nodeId`);
    }
    if (nodeById.has(nodeId)) {
      return inputFailure("DUPLICATE_NODE_ID", `${basePath}.nodeId`);
    }
    if (nodeId === rootId || nodeId === handoutVersionId) {
      return inputFailure("ROOT_MISMATCH", `${basePath}.nodeId`);
    }
    if (nodeId === CHUNK_BOUNDARY_UNATTACHED) {
      // 保留常量 `__unattached__` 不得作为节点 ID，否则边界组 / 路径 / coveredNodeIds 会被契约拒绝。
      return inputFailure("PATH_NODE_IDS_INVALID", `${basePath}.nodeId`);
    }
    const nodeTypeRaw = rawNode.nodeType;
    if (nodeTypeRaw === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.nodeType`);
    }
    const nodeTypeParsed = nodeTypeSchema.safeParse(nodeTypeRaw);
    if (!nodeTypeParsed.success) {
      return inputFailure("INVALID_NODE_TYPE", `${basePath}.nodeType`);
    }
    const nodeType = nodeTypeParsed.data;
    const level = rawNode.level;
    if (level === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.level`);
    }
    if (!isInteger(level) || level !== NODE_LEVEL_BY_TYPE[nodeType]) {
      return inputFailure("INVALID_NODE_TYPE", `${basePath}.level`);
    }
    const title = rawNode.title;
    if (title === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.title`);
    }
    const text = rawNode.text;
    if (text === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.text`);
    }
    if (nodeType === "paragraph") {
      if (title !== null) {
        return inputFailure("INVALID_NODE_TYPE", `${basePath}.title`);
      }
      if (!isNonEmptyString(text)) {
        return inputFailure("MISSING_FIELD", `${basePath}.text`);
      }
      if (text.includes("\n")) {
        return inputFailure("BODY_TEXT_MISMATCH", `${basePath}.text`);
      }
    } else {
      if (!isNonEmptyString(title) || title.includes("\n")) {
        return inputFailure("INVALID_NODE_TYPE", `${basePath}.title`);
      }
      if (text !== null) {
        return inputFailure("INVALID_NODE_TYPE", `${basePath}.text`);
      }
    }
    const parentId = rawNode.parentId;
    if (parentId === undefined || !isNonEmptyString(parentId)) {
      return inputFailure("MISSING_FIELD", `${basePath}.parentId`);
    }
    const childIdsRaw = rawNode.childIds;
    if (childIdsRaw === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.childIds`);
    }
    if (!Array.isArray(childIdsRaw)) {
      return inputFailure("MISSING_FIELD", `${basePath}.childIds`);
    }
    const childIds: string[] = [];
    for (let childIndex = 0; childIndex < childIdsRaw.length; childIndex += 1) {
      const childId: unknown = childIdsRaw[childIndex];
      if (!isNonEmptyString(childId)) {
        return inputFailure("MISSING_FIELD", `${basePath}.childIds[${String(childIndex)}]`);
      }
      childIds.push(childId);
    }
    const pageStart = rawNode.pageStart;
    const pageEnd = rawNode.pageEnd;
    if (pageStart === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.pageStart`);
    }
    if (pageEnd === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.pageEnd`);
    }
    if (
      !isInteger(pageStart) ||
      !isInteger(pageEnd) ||
      pageStart < 1 ||
      pageEnd < pageStart ||
      pageEnd > totalPages
    ) {
      return inputFailure("PAGE_MAPPING_INVALID", `${basePath}.pageStart`);
    }
    const charStart = rawNode.charStart;
    const charEnd = rawNode.charEnd;
    if (charStart === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.charStart`);
    }
    if (charEnd === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.charEnd`);
    }
    if (nodeType === "paragraph") {
      if (
        !isInteger(charStart) ||
        !isInteger(charEnd) ||
        charStart < 0 ||
        charEnd <= charStart ||
        charEnd - charStart !== codePointLength(text as string)
      ) {
        return inputFailure("CHAR_RANGE_INVALID", `${basePath}.charStart`);
      }
    } else if (charStart === null && charEnd === null) {
      // 无后代段落的章 / 节 / 小节节点：区间为 null（跨度在下方按后代段落校验）。
    } else if (
      isInteger(charStart) &&
      isInteger(charEnd) &&
      charStart >= 0 &&
      charEnd > charStart
    ) {
      // 非空跨度在下方与后代段落首尾校验。
    } else {
      return inputFailure("CHAR_RANGE_INVALID", `${basePath}.charStart`);
    }
    const node = {
      nodeId,
      nodeType,
      level,
      title: title as string | null,
      text: text as string | null,
      parentId,
      childIds,
      pageStart,
      pageEnd,
      charStart: charStart as number | null,
      charEnd: charEnd as number | null,
    } as StructureNode;
    nodeById.set(nodeId, node);
    nodes.push(node);
  }

  // 子节点引用存在性检查 + 环检测（对 childIds 图做三色 DFS）。
  for (const node of nodes) {
    for (const childId of node.childIds) {
      if (!nodeById.has(childId)) {
        return inputFailure("NODE_NOT_FOUND", "structureTree.nodes.childIds");
      }
    }
  }
  const visitState = new Map<string, 0 | 1 | 2>();
  let hasCycle = false;
  for (const startNode of nodes) {
    if ((visitState.get(startNode.nodeId) ?? 0) !== 0) {
      continue;
    }
    visitState.set(startNode.nodeId, 1);
    const stack: Array<{ nodeId: string; childIndex: number }> = [
      { nodeId: startNode.nodeId, childIndex: 0 },
    ];
    while (stack.length > 0 && !hasCycle) {
      const frame = stack[stack.length - 1];
      if (frame === undefined) {
        break;
      }
      const children = nodeById.get(frame.nodeId)?.childIds ?? [];
      if (frame.childIndex >= children.length) {
        visitState.set(frame.nodeId, 2);
        stack.pop();
        continue;
      }
      const childId = children[frame.childIndex] ?? "";
      frame.childIndex += 1;
      const state = visitState.get(childId) ?? 0;
      if (state === 1) {
        hasCycle = true;
      } else if (state === 0) {
        visitState.set(childId, 1);
        stack.push({ nodeId: childId, childIndex: 0 });
      }
    }
    if (hasCycle) {
      break;
    }
  }
  if (hasCycle) {
    return inputFailure("TREE_CYCLE", "structureTree.nodes.childIds");
  }

  // 父子关系与层级合法性（根可挂任意类型；非根父节点须为非段落节点且 level 严格递增）。
  for (const node of nodes) {
    if (node.parentId === rootId) {
      continue;
    }
    const parent = nodeById.get(node.parentId);
    if (parent === undefined) {
      return inputFailure("ORPHAN_NODE", "structureTree.nodes.parentId");
    }
    if (parent.nodeType === "paragraph") {
      return inputFailure("INVALID_PARENT_CHILD", "structureTree.nodes.parentId");
    }
    if (!(parent.level < node.level)) {
      return inputFailure("INVALID_PARENT_CHILD", "structureTree.nodes.parentId");
    }
    if (!parent.childIds.includes(node.nodeId)) {
      return inputFailure("INVALID_PARENT_CHILD", "structureTree.nodes.childIds");
    }
  }
  for (const node of nodes) {
    const seenChildren = new Set<string>();
    for (const childId of node.childIds) {
      if (seenChildren.has(childId)) {
        return inputFailure("INVALID_PARENT_CHILD", "structureTree.nodes.childIds");
      }
      seenChildren.add(childId);
      const child = nodeById.get(childId);
      if (child === undefined) {
        return inputFailure("NODE_NOT_FOUND", "structureTree.nodes.childIds");
      }
      if (child.parentId !== node.nodeId) {
        return inputFailure("INVALID_PARENT_CHILD", "structureTree.nodes.childIds");
      }
    }
  }

  // 父子层级严格递增且父子双向一致 ⇒ 全部节点可沿 parentId 链追溯到根，无需额外可达性遍历。
  const rootChildren = nodes.filter((node) => node.parentId === rootId);

  // 前序与祖先链（根的子节点顺序 = nodes 中 parentId === rootId 的顺序）。
  const preorderIndex = new Map<string, number>();
  const ancestry = new Map<string, string[]>();
  const preorderIds: string[] = [];
  let preorderCursor = 0;
  const walk = (nodeId: string, chain: readonly string[]): void => {
    const node = nodeById.get(nodeId);
    if (node === undefined) {
      return;
    }
    preorderIndex.set(nodeId, preorderCursor);
    preorderCursor += 1;
    preorderIds.push(nodeId);
    const nextChain = [...chain, nodeId];
    ancestry.set(nodeId, nextChain);
    for (const childId of node.childIds) {
      walk(childId, nextChain);
    }
  };
  for (const child of rootChildren) {
    walk(child.nodeId, []);
  }
  for (let index = 0; index < nodes.length; index += 1) {
    if (nodes[index]?.nodeId !== preorderIds[index]) {
      return inputFailure("INVALID_PARENT_CHILD", "structureTree.nodes");
    }
  }

  // 非段落节点字符区间 = 后代段落跨度（无后代段落则为 null）。
  for (const node of nodes) {
    if (node.nodeType === "paragraph") {
      continue;
    }
    const descendantParagraphs: StructureNode[] = [];
    const gather = (current: StructureNode): void => {
      for (const childId of current.childIds) {
        const child = nodeById.get(childId);
        if (child === undefined) {
          continue;
        }
        if (child.nodeType === "paragraph") {
          descendantParagraphs.push(child);
        } else {
          gather(child);
        }
      }
    };
    gather(node);
    const first = descendantParagraphs[0];
    const last = descendantParagraphs[descendantParagraphs.length - 1];
    if (first === undefined || last === undefined) {
      if (node.charStart !== null || node.charEnd !== null) {
        return inputFailure("CHAR_RANGE_INVALID", "structureTree.nodes.charStart");
      }
    } else if (node.charStart !== first.charStart || node.charEnd !== last.charEnd) {
      return inputFailure("CHAR_RANGE_INVALID", "structureTree.nodes.charStart");
    }
  }

  return {
    ok: true,
    value: {
      raw,
      handoutVersionId,
      structureVersion,
      totalPages,
      pageIndexKind,
      rootId,
      nodes,
      nodeById,
      rootChildren,
      preorderIndex,
      ancestry,
    },
  };
}

// ---------------------------------------------------------------------------
// 规范化段落序列校验
// ---------------------------------------------------------------------------

interface SequenceModel {
  raw: Record<string, unknown>;
  handoutVersionId: string;
  structureVersion: number;
  totalPages: number;
  pageIndexKind: string;
  normalizedBodyText: string;
  normalizedBodyCodePoints: string[];
  paragraphs: NormalizedParagraph[];
  paragraphIndexByNodeId: Map<string, number>;
}

function validateSequence(
  raw: Record<string, unknown>,
  topHandoutVersionId: string,
  tree: TreeModel,
): Validation<SequenceModel> {
  const handoutVersionId = raw.handoutVersionId;
  if (handoutVersionId === undefined) {
    return inputFailure("MISSING_FIELD", "paragraphSequence.handoutVersionId");
  }
  if (!isNonEmptyString(handoutVersionId)) {
    return inputFailure("MISSING_FIELD", "paragraphSequence.handoutVersionId");
  }
  if (handoutVersionId !== topHandoutVersionId || handoutVersionId !== tree.handoutVersionId) {
    return inputFailure("HANDOUT_VERSION_MISMATCH", "paragraphSequence.handoutVersionId");
  }
  const structureVersion = raw.structureVersion;
  if (structureVersion === undefined) {
    return inputFailure("MISSING_FIELD", "paragraphSequence.structureVersion");
  }
  if (!isInteger(structureVersion) || structureVersion < 1) {
    return inputFailure("MISSING_FIELD", "paragraphSequence.structureVersion");
  }
  if (structureVersion !== tree.structureVersion) {
    return inputFailure("STRUCTURE_VERSION_MISMATCH", "paragraphSequence.structureVersion");
  }
  const totalPages = raw.totalPages;
  if (totalPages === undefined) {
    return inputFailure("MISSING_FIELD", "paragraphSequence.totalPages");
  }
  if (!isInteger(totalPages) || totalPages < 1) {
    return inputFailure("MISSING_FIELD", "paragraphSequence.totalPages");
  }
  if (totalPages !== tree.totalPages) {
    return inputFailure("PAGE_MAPPING_INVALID", "paragraphSequence.totalPages");
  }
  const pageIndexKindRaw = raw.pageIndexKind;
  if (pageIndexKindRaw === undefined) {
    return inputFailure("MISSING_FIELD", "paragraphSequence.pageIndexKind");
  }
  const pageIndexKindParsed = pageIndexKindSchema.safeParse(pageIndexKindRaw);
  if (!pageIndexKindParsed.success) {
    return inputFailure("MISSING_FIELD", "paragraphSequence.pageIndexKind");
  }
  const pageIndexKind = pageIndexKindParsed.data;
  if (pageIndexKind !== tree.pageIndexKind) {
    return inputFailure("PAGE_MAPPING_INVALID", "paragraphSequence.pageIndexKind");
  }
  const normalizedBodyText = raw.normalizedBodyText;
  if (normalizedBodyText === undefined) {
    return inputFailure("MISSING_FIELD", "paragraphSequence.normalizedBodyText");
  }
  if (typeof normalizedBodyText !== "string") {
    return inputFailure("MISSING_FIELD", "paragraphSequence.normalizedBodyText");
  }
  const rawParagraphs = raw.paragraphs;
  if (rawParagraphs === undefined) {
    return inputFailure("MISSING_FIELD", "paragraphSequence.paragraphs");
  }
  if (!Array.isArray(rawParagraphs)) {
    return inputFailure("MISSING_FIELD", "paragraphSequence.paragraphs");
  }

  const bodyCodePoints = codePoints(normalizedBodyText);
  const bodyLength = bodyCodePoints.length;
  if (rawParagraphs.length === 0) {
    if (normalizedBodyText !== "") {
      return inputFailure("BODY_TEXT_MISMATCH", "paragraphSequence.normalizedBodyText");
    }
  } else if (normalizedBodyText === "") {
    return inputFailure("BODY_TEXT_MISMATCH", "paragraphSequence.normalizedBodyText");
  }

  const paragraphs: NormalizedParagraph[] = [];
  const paragraphIndexByNodeId = new Map<string, number>();
  let previousCharEnd = -1;
  let previousPageEnd: number | null = null;
  for (let index = 0; index < rawParagraphs.length; index += 1) {
    const rawParagraph: unknown = rawParagraphs[index];
    const basePath = `paragraphSequence.paragraphs[${String(index)}]`;
    if (!isRecord(rawParagraph)) {
      return inputFailure("MISSING_FIELD", basePath);
    }
    const paragraphId = rawParagraph.paragraphId;
    if (paragraphId === undefined || !isNonEmptyString(paragraphId)) {
      return inputFailure("MISSING_FIELD", `${basePath}.paragraphId`);
    }
    const nodeId = rawParagraph.nodeId;
    if (nodeId === undefined || !isNonEmptyString(nodeId)) {
      return inputFailure("MISSING_FIELD", `${basePath}.nodeId`);
    }
    if (paragraphId !== nodeId) {
      return inputFailure("PARAGRAPH_NODE_MISMATCH", `${basePath}.paragraphId`);
    }
    const order = rawParagraph.order;
    if (order === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.order`);
    }
    if (!isInteger(order) || order !== index) {
      return inputFailure("PARAGRAPH_ORDER_INVALID", `${basePath}.order`);
    }
    const text = rawParagraph.text;
    if (text === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.text`);
    }
    if (!isNonEmptyString(text)) {
      return inputFailure("MISSING_FIELD", `${basePath}.text`);
    }
    if (text.includes("\n")) {
      return inputFailure("BODY_TEXT_MISMATCH", `${basePath}.text`);
    }
    const node = tree.nodeById.get(nodeId);
    if (node === undefined) {
      return inputFailure("NODE_NOT_FOUND", `${basePath}.nodeId`);
    }
    if (node.nodeType !== "paragraph") {
      return inputFailure("PARAGRAPH_NOT_IN_TREE", `${basePath}.nodeId`);
    }
    if (paragraphIndexByNodeId.has(nodeId)) {
      return inputFailure("PARAGRAPH_NOT_IN_TREE", `${basePath}.nodeId`);
    }
    if (node.text !== text) {
      return inputFailure("PARAGRAPH_NODE_MISMATCH", `${basePath}.text`);
    }
    const charStart = rawParagraph.charStart;
    const charEnd = rawParagraph.charEnd;
    if (charStart === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.charStart`);
    }
    if (charEnd === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.charEnd`);
    }
    if (
      !isInteger(charStart) ||
      !isInteger(charEnd) ||
      charStart < 0 ||
      charEnd <= charStart ||
      charEnd > bodyLength ||
      charEnd - charStart !== codePointLength(text)
    ) {
      return inputFailure("BODY_RANGE_MISMATCH", `${basePath}.charStart`);
    }
    if (node.charStart !== charStart || node.charEnd !== charEnd) {
      return inputFailure("CHAR_RANGE_INVALID", `${basePath}.charStart`);
    }
    if (index === 0) {
      if (charStart !== 0) {
        return inputFailure("BODY_RANGE_MISMATCH", `${basePath}.charStart`);
      }
    } else {
      if (charStart !== previousCharEnd + 1) {
        return inputFailure("BODY_RANGE_MISMATCH", `${basePath}.charStart`);
      }
      const separator = bodyCodePoints[previousCharEnd];
      if (separator !== "\n") {
        return inputFailure("BODY_TEXT_MISMATCH", `${basePath}.charStart`);
      }
    }
    const slice = bodyCodePoints.slice(charStart, charEnd).join("");
    if (slice !== text) {
      return inputFailure("BODY_TEXT_MISMATCH", `${basePath}.charStart`);
    }
    if (index === rawParagraphs.length - 1 && charEnd !== bodyLength) {
      return inputFailure("BODY_RANGE_MISMATCH", `${basePath}.charEnd`);
    }

    const pathNodeIdsRaw = rawParagraph.pathNodeIds;
    if (pathNodeIdsRaw === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.pathNodeIds`);
    }
    if (!Array.isArray(pathNodeIdsRaw) || pathNodeIdsRaw.length === 0) {
      return inputFailure("PATH_NODE_IDS_INVALID", `${basePath}.pathNodeIds`);
    }
    const pathNodeIds: string[] = [];
    for (let pathIndex = 0; pathIndex < pathNodeIdsRaw.length; pathIndex += 1) {
      const pathId: unknown = pathNodeIdsRaw[pathIndex];
      if (!isNonEmptyString(pathId)) {
        return inputFailure("PATH_NODE_IDS_INVALID", `${basePath}.pathNodeIds`);
      }
      pathNodeIds.push(pathId);
    }
    const ancestry = tree.ancestry.get(nodeId);
    if (
      ancestry === undefined ||
      ancestry.length !== pathNodeIds.length ||
      ancestry.some((expected, pathIndex) => expected !== pathNodeIds[pathIndex])
    ) {
      return inputFailure("PATH_NODE_IDS_INVALID", `${basePath}.pathNodeIds`);
    }

    const pageStartRaw = rawParagraph.pageStart;
    const pageEndRaw = rawParagraph.pageEnd;
    const pageSegmentsRaw = rawParagraph.pageSegments;
    if (pageStartRaw === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.pageStart`);
    }
    if (pageEndRaw === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.pageEnd`);
    }
    if (pageSegmentsRaw === undefined) {
      return inputFailure("MISSING_FIELD", `${basePath}.pageSegments`);
    }
    let pageSegments: PageSegment[] | null = null;
    let pageStart: number | null = null;
    let pageEnd: number | null = null;
    if (pageSegmentsRaw === null) {
      if (pageStartRaw !== null || pageEndRaw !== null) {
        return inputFailure("PAGE_SEGMENTS_INVALID", `${basePath}.pageSegments`);
      }
    } else {
      if (!Array.isArray(pageSegmentsRaw) || pageSegmentsRaw.length === 0) {
        return inputFailure("PAGE_SEGMENTS_INVALID", `${basePath}.pageSegments`);
      }
      if (
        !isInteger(pageStartRaw) ||
        !isInteger(pageEndRaw) ||
        pageStartRaw < 1 ||
        pageEndRaw < pageStartRaw ||
        pageEndRaw > totalPages
      ) {
        return inputFailure("PAGE_SEGMENTS_INVALID", `${basePath}.pageStart`);
      }
      const segments: PageSegment[] = [];
      for (let segIndex = 0; segIndex < pageSegmentsRaw.length; segIndex += 1) {
        const rawSegment: unknown = pageSegmentsRaw[segIndex];
        if (!isRecord(rawSegment)) {
          return inputFailure("PAGE_SEGMENTS_INVALID", `${basePath}.pageSegments`);
        }
        const page = rawSegment.page;
        const segStart = rawSegment.charStart;
        const segEnd = rawSegment.charEnd;
        if (
          !isInteger(page) ||
          page < 1 ||
          page > totalPages ||
          !isInteger(segStart) ||
          !isInteger(segEnd) ||
          segStart >= segEnd
        ) {
          return inputFailure("PAGE_SEGMENTS_INVALID", `${basePath}.pageSegments`);
        }
        if (segIndex === 0) {
          if (segStart !== charStart || page !== pageStartRaw) {
            return inputFailure("PAGE_SEGMENTS_INVALID", `${basePath}.pageSegments`);
          }
        } else {
          const previous = segments[segments.length - 1];
          if (previous === undefined || segStart !== previous.charEnd || page < previous.page) {
            return inputFailure("PAGE_SEGMENTS_INVALID", `${basePath}.pageSegments`);
          }
        }
        segments.push({ page, charStart: segStart, charEnd: segEnd });
      }
      const lastSegment = segments[segments.length - 1];
      if (
        lastSegment === undefined ||
        lastSegment.charEnd !== charEnd ||
        lastSegment.page !== pageEndRaw
      ) {
        return inputFailure("PAGE_SEGMENTS_INVALID", `${basePath}.pageSegments`);
      }
      pageSegments = segments;
      pageStart = pageStartRaw;
      pageEnd = pageEndRaw;
    }
    if (pageSegments === null || pageStart === null || pageEnd === null) {
      previousPageEnd = null;
    } else {
      // 段落跨页映射按阅读顺序不得回退（否则跨段落片段无法生成连续 pageSpans）。
      if (previousPageEnd !== null && pageStart < previousPageEnd) {
        return inputFailure("PAGE_SEGMENTS_INVALID", `${basePath}.pageSegments`);
      }
      previousPageEnd = pageEnd;
    }

    const paragraph = {
      paragraphId,
      nodeId,
      order,
      text,
      pageStart,
      pageEnd,
      pageSegments,
      charStart,
      charEnd,
      pathNodeIds,
    } as NormalizedParagraph;
    paragraphs.push(paragraph);
    paragraphIndexByNodeId.set(nodeId, index);
    previousCharEnd = charEnd;
  }

  // 段落节点与段落序列一一对应 + 顺序 = 结构树 DFS 阅读顺序。
  const treeParagraphNodes: StructureNode[] = [];
  for (const nodeId of tree.preorderIndex.keys()) {
    const node = tree.nodeById.get(nodeId);
    if (node !== undefined && node.nodeType === "paragraph") {
      treeParagraphNodes.push(node);
    }
  }
  if (treeParagraphNodes.length !== paragraphs.length) {
    return inputFailure("PARAGRAPH_NOT_IN_TREE", "paragraphSequence.paragraphs");
  }
  for (let index = 0; index < treeParagraphNodes.length; index += 1) {
    const treeNode = treeParagraphNodes[index];
    const paragraph = paragraphs[index];
    if (treeNode === undefined || paragraph === undefined) {
      return inputFailure("PARAGRAPH_NOT_IN_TREE", "paragraphSequence.paragraphs");
    }
    if (treeNode.nodeId !== paragraph.nodeId) {
      return inputFailure("PARAGRAPH_ORDER_INVALID", "paragraphSequence.paragraphs");
    }
  }

  // 全量正文连接校验（段落文本以单个 "\n" 连接）。
  const joined = paragraphs.map((paragraph) => paragraph.text).join("\n");
  if (joined !== normalizedBodyText) {
    return inputFailure("BODY_TEXT_MISMATCH", "paragraphSequence.normalizedBodyText");
  }

  return {
    ok: true,
    value: {
      raw,
      handoutVersionId,
      structureVersion,
      totalPages,
      pageIndexKind,
      normalizedBodyText,
      normalizedBodyCodePoints: bodyCodePoints,
      paragraphs,
      paragraphIndexByNodeId,
    },
  };
}

// ---------------------------------------------------------------------------
// 契约 schema 兜底闸门
// ---------------------------------------------------------------------------

interface SchemaIssueLike {
  path: readonly PropertyKey[];
  message?: string;
}

function mapSchemaIssue(issues: readonly SchemaIssueLike[]): AppError {
  const first = issues[0];
  if (first === undefined) {
    return makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD");
  }
  const pathString = first.path.map((segment) => String(segment)).join(".");
  const last = first.path.length > 0 ? String(first.path[first.path.length - 1]) : "";
  const message = first.message ?? "";
  if (/received undefined|required/i.test(message)) {
    return makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD", pathString || undefined);
  }
  if (pathString.includes("schemaVersion")) {
    return makeError("CHUNK_INPUT_INVALID", "SCHEMA_VERSION_UNSUPPORTED", pathString);
  }
  if (
    pathString.includes("pageSegments") ||
    last === "pageStart" ||
    last === "pageEnd" ||
    pathString.includes("totalPages") ||
    pathString.includes("pageIndexKind")
  ) {
    return makeError("CHUNK_INPUT_INVALID", "PAGE_SEGMENTS_INVALID", pathString || undefined);
  }
  if (pathString.includes("pathNodeIds")) {
    return makeError("CHUNK_INPUT_INVALID", "PATH_NODE_IDS_INVALID", pathString || undefined);
  }
  if (last === "rootId") {
    return makeError("CHUNK_INPUT_INVALID", "ROOT_MISMATCH", pathString || undefined);
  }
  if (pathString.includes("handoutVersionId")) {
    return makeError("CHUNK_INPUT_INVALID", "HANDOUT_VERSION_MISMATCH", pathString || undefined);
  }
  if (pathString.includes("structureVersion")) {
    return makeError("CHUNK_INPUT_INVALID", "STRUCTURE_VERSION_MISMATCH", pathString || undefined);
  }
  if (pathString.includes("nodeType") || last === "level" || last === "title" || last === "text") {
    return makeError("CHUNK_INPUT_INVALID", "INVALID_NODE_TYPE", pathString || undefined);
  }
  if (pathString.includes("childIds") || pathString.includes("parentId")) {
    return makeError("CHUNK_INPUT_INVALID", "INVALID_PARENT_CHILD", pathString || undefined);
  }
  if (last === "order" || last === "paragraphs") {
    return makeError("CHUNK_INPUT_INVALID", "PARAGRAPH_ORDER_INVALID", pathString || undefined);
  }
  if (last === "paragraphId" || last === "nodeId") {
    return makeError("CHUNK_INPUT_INVALID", "PARAGRAPH_NODE_MISMATCH", pathString || undefined);
  }
  if (last === "charStart" || last === "charEnd") {
    return makeError("CHUNK_INPUT_INVALID", "CHAR_RANGE_INVALID", pathString || undefined);
  }
  if (last === "normalizedBodyText") {
    return makeError("CHUNK_INPUT_INVALID", "BODY_TEXT_MISMATCH", pathString || undefined);
  }
  return makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD", pathString || undefined);
}

function schemaGate(tree: TreeModel, sequence: SequenceModel): AppError | null {
  const treeParsed = structureTreeSchema.safeParse(tree.raw);
  if (!treeParsed.success) {
    return mapSchemaIssue(treeParsed.error.issues);
  }
  const sequenceParsed = normalizedParagraphSequenceSchema.safeParse(sequence.raw);
  if (!sequenceParsed.success) {
    return mapSchemaIssue(sequenceParsed.error.issues);
  }
  return null;
}

// ---------------------------------------------------------------------------
// 引擎主流程
// ---------------------------------------------------------------------------

interface BuiltUnit {
  /** 绝对码点起点（相对 `normalizedBodyText`）。 */
  start: number;
  /** 绝对码点终点（左闭右开）。 */
  end: number;
  /** 可见字符数（`visible-v1`）。 */
  weight: number;
  /** 所属段落在 `paragraphs` 中的下标。 */
  paragraphIndex: number;
  /** 是否来自超长句拆分。 */
  oversizedSplit: boolean;
}

interface BoundaryGroup {
  kind: "node" | "unattached";
  boundaryNodeId: string;
  paragraphIndices: number[];
  units: BuiltUnit[];
  totalVisible: number;
}

function buildBoundaryGroups(tree: TreeModel, sequence: SequenceModel): BoundaryGroup[] {
  const groups: BoundaryGroup[] = [];
  // 根子节点 ID → 所属边界组（章 / 节 / 小节本身；根级段落映射到其连续的 unattached run）。
  const groupByRootChild = new Map<string, BoundaryGroup>();
  let currentUnattached: BoundaryGroup | null = null;
  for (const node of tree.rootChildren) {
    if (node.nodeType === "paragraph") {
      if (currentUnattached === null) {
        currentUnattached = {
          kind: "unattached",
          boundaryNodeId: CHUNK_BOUNDARY_UNATTACHED,
          paragraphIndices: [],
          units: [],
          totalVisible: 0,
        };
        groups.push(currentUnattached);
      }
      groupByRootChild.set(node.nodeId, currentUnattached);
    } else {
      currentUnattached = null;
      const group: BoundaryGroup = {
        kind: "node",
        boundaryNodeId: node.nodeId,
        paragraphIndices: [],
        units: [],
        totalVisible: 0,
      };
      groups.push(group);
      groupByRootChild.set(node.nodeId, group);
    }
  }
  for (let index = 0; index < sequence.paragraphs.length; index += 1) {
    const paragraph = sequence.paragraphs[index];
    const firstPathId = paragraph?.pathNodeIds[0];
    if (firstPathId === undefined) {
      continue;
    }
    const group = groupByRootChild.get(firstPathId);
    if (group !== undefined) {
      group.paragraphIndices.push(index);
    }
  }
  return groups;
}

function buildUnits(
  group: BoundaryGroup,
  sequence: SequenceModel,
  maxChars: number,
): { ok: true } | { ok: false; error: AppError } {
  for (const paragraphIndex of group.paragraphIndices) {
    const paragraph = sequence.paragraphs[paragraphIndex];
    if (paragraph === undefined) {
      continue;
    }
    const codes = toCodePointValues(paragraph.text);
    const pushUnit = (
      range: { start: number; end: number },
      weight: number,
      oversizedSplit: boolean,
    ): void => {
      if (weight <= 0) {
        return;
      }
      group.units.push({
        start: paragraph.charStart + range.start,
        end: paragraph.charStart + range.end,
        weight,
        paragraphIndex,
        oversizedSplit,
      });
      group.totalVisible += weight;
    };
    for (const range of splitSentenceRanges(codes)) {
      const weight = visibleCharCountInRange(codes, range.start, range.end);
      if (weight <= 0) {
        continue;
      }
      if (weight <= maxChars) {
        pushUnit(range, weight, false);
        continue;
      }
      const split = splitOversizeUnit(codes, range.start, range.end, maxChars);
      if (!split.ok) {
        return { ok: false, error: makeError("CHUNK_INPUT_INVALID", split.reasonCode) };
      }
      for (const subRange of split.ranges) {
        pushUnit(subRange, visibleCharCountInRange(codes, subRange.start, subRange.end), true);
      }
    }
  }
  return { ok: true };
}

function buildBinding(
  sequence: SequenceModel,
  structureContentHash: string,
  params: ChunkingParams,
): ChunkingBinding {
  const current = createChunkingCurrent({
    structureVersion: sequence.structureVersion,
    structureContentHash,
    normalizedBodyText: sequence.normalizedBodyText,
    params,
  });
  return { handoutVersionId: sequence.handoutVersionId, ...current };
}

function buildEmptyResult(
  sequence: SequenceModel,
  structureContentHash: string,
  params: ChunkingParams,
): ChunkingResult {
  return {
    schemaVersion: SCHEMA_VERSION,
    binding: buildBinding(sequence, structureContentHash, params),
    status: "succeeded",
    chunks: [],
    stats: computeChunkingStats({ chunks: [], params, emptyChapterCount: 0 }),
    notice: {
      code: "NO_BODY_TEXT",
      message: NO_BODY_TEXT_MESSAGE,
    },
  };
}

function hasVisibleBody(sequence: SequenceModel): boolean {
  return visibleCharCount(sequence.normalizedBodyText) > 0;
}

function validateOptions(options: unknown): Validation<ChunkingParams> {
  if (options === undefined) {
    return { ok: true, value: { ...DEFAULT_CHUNKING_PARAMS } };
  }
  if (!isRecord(options)) {
    return {
      ok: false,
      error: makeError("CHUNK_CONFIG_INVALID", "MIN_CHARS_INVALID", "options"),
    };
  }
  const overlap = options.overlapChars;
  if (overlap !== undefined && overlap !== 0) {
    return {
      ok: false,
      error: makeError("CHUNK_OVERLAP_UNSUPPORTED", "OVERLAP_NOT_ZERO", "overlapChars"),
    };
  }
  const minRaw = options.minChars;
  const maxRaw = options.maxChars;
  const minChars = minRaw === undefined ? DEFAULT_CHUNKING_PARAMS.minChars : minRaw;
  const maxChars = maxRaw === undefined ? DEFAULT_CHUNKING_PARAMS.maxChars : maxRaw;
  if (!isInteger(minChars) || minChars < 1) {
    return {
      ok: false,
      error: makeError("CHUNK_CONFIG_INVALID", "MIN_CHARS_INVALID", "minChars"),
    };
  }
  if (!isInteger(maxChars) || maxChars < 1) {
    return {
      ok: false,
      error: makeError("CHUNK_CONFIG_INVALID", "MAX_CHARS_INVALID", "maxChars"),
    };
  }
  if (minChars > maxChars) {
    return {
      ok: false,
      error: makeError("CHUNK_CONFIG_INVALID", "MIN_GREATER_THAN_MAX", "minChars"),
    };
  }
  return { ok: true, value: { minChars, maxChars, overlapChars: 0 } };
}

/**
 * 结构感知切分入口。
 *
 * @param input `{ handoutVersionId, structureTree, paragraphSequence, structureContentHash, options? }`
 * @param options 可选 `ChunkingParams`（优先于 `input.options`；缺省用 `DEFAULT_CHUNKING_PARAMS`）
 */
export function chunkHandout(input: unknown, options?: unknown): ChunkHandoutOutcome {
  if (!isRecord(input)) {
    return { ok: false, error: makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD", "input") };
  }
  const rawTree = input.structureTree;
  const rawSequence = input.paragraphSequence;
  if (rawTree === undefined) {
    return {
      ok: false,
      error: makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD", "structureTree"),
    };
  }
  if (!isRecord(rawTree)) {
    return {
      ok: false,
      error: makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD", "structureTree"),
    };
  }
  if (rawSequence === undefined) {
    return {
      ok: false,
      error: makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD", "paragraphSequence"),
    };
  }
  if (!isRecord(rawSequence)) {
    return {
      ok: false,
      error: makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD", "paragraphSequence"),
    };
  }

  // 1) schemaVersion（先于 overlapChars 与参数校验）
  const treeSchemaVersion = rawTree.schemaVersion;
  if (treeSchemaVersion === undefined) {
    return {
      ok: false,
      error: makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD", "structureTree.schemaVersion"),
    };
  }
  if (treeSchemaVersion !== SCHEMA_VERSION) {
    return {
      ok: false,
      error: makeError(
        "CHUNK_INPUT_INVALID",
        "SCHEMA_VERSION_UNSUPPORTED",
        "structureTree.schemaVersion",
      ),
    };
  }
  const sequenceSchemaVersion = rawSequence.schemaVersion;
  if (sequenceSchemaVersion === undefined) {
    return {
      ok: false,
      error: makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD", "paragraphSequence.schemaVersion"),
    };
  }
  if (sequenceSchemaVersion !== SCHEMA_VERSION) {
    return {
      ok: false,
      error: makeError(
        "CHUNK_INPUT_INVALID",
        "SCHEMA_VERSION_UNSUPPORTED",
        "paragraphSequence.schemaVersion",
      ),
    };
  }

  // 2) overlapChars 与 ChunkingParams
  const rawOptions = options !== undefined ? options : input.options;
  const optionsResult = validateOptions(rawOptions);
  if (!optionsResult.ok) {
    return { ok: false, error: optionsResult.error };
  }
  const params = optionsResult.value;

  // 3) 顶层字段
  const topHandoutVersionId = input.handoutVersionId;
  if (topHandoutVersionId === undefined || !isNonEmptyString(topHandoutVersionId)) {
    return {
      ok: false,
      error: makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD", "handoutVersionId"),
    };
  }
  const structureContentHash = input.structureContentHash;
  if (structureContentHash === undefined) {
    return {
      ok: false,
      error: makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD", "structureContentHash"),
    };
  }
  if (typeof structureContentHash !== "string" || !SHA256_HEX_PATTERN.test(structureContentHash)) {
    return {
      ok: false,
      error: makeError("CHUNK_INPUT_INVALID", "MISSING_FIELD", "structureContentHash"),
    };
  }

  // 4) 结构树 / 段落序列校验
  const treeResult = validateTree(rawTree, topHandoutVersionId);
  if (!treeResult.ok) {
    return { ok: false, error: treeResult.error };
  }
  const tree = treeResult.value;
  const sequenceResult = validateSequence(rawSequence, topHandoutVersionId, tree);
  if (!sequenceResult.ok) {
    return { ok: false, error: sequenceResult.error };
  }
  const sequence = sequenceResult.value;

  // 5) 契约 schema 兜底闸门
  const gateError = schemaGate(tree, sequence);
  if (gateError !== null) {
    return { ok: false, error: gateError };
  }

  // 6) 无正文快速出口（成功 0 片段 + NO_BODY_TEXT，stats 全 0）
  if (!hasVisibleBody(sequence)) {
    return { ok: true, result: buildEmptyResult(sequence, structureContentHash, params) };
  }

  // 7) 边界组与句段单元
  const groups = buildBoundaryGroups(tree, sequence);
  for (const group of groups) {
    const built = buildUnits(group, sequence, params.maxChars);
    if (!built.ok) {
      return { ok: false, error: built.error };
    }
  }

  // 8) 章内均衡合并 → 片段
  const chunks: Chunk[] = [];
  let emptyChapterCount = 0;
  for (const group of groups) {
    if (group.units.length === 0) {
      if (group.kind === "node") {
        emptyChapterCount += 1;
      }
      continue;
    }
    const weights = group.units.map((unit) => unit.weight);
    const unitGroups = partitionUnits(weights, params.maxChars);
    for (const unitGroup of unitGroups) {
      const firstUnit = group.units[unitGroup.start];
      const lastUnit = group.units[unitGroup.end - 1];
      if (firstUnit === undefined || lastUnit === undefined) {
        continue;
      }
      const charStart = firstUnit.start;
      const charEnd = lastUnit.end;
      const text = sequence.normalizedBodyCodePoints.slice(charStart, charEnd).join("");
      let weightSum = 0;
      let oversizedSplit = false;
      for (let unitIndex = unitGroup.start; unitIndex < unitGroup.end; unitIndex += 1) {
        const unit = group.units[unitIndex];
        if (unit === undefined) {
          continue;
        }
        weightSum += unit.weight;
        if (unit.oversizedSplit) {
          oversizedSplit = true;
        }
      }
      const charCount = weightSum;
      const startParagraphIndex = firstUnit.paragraphIndex;
      const endParagraphIndex = lastUnit.paragraphIndex;
      const startParagraph = sequence.paragraphs[startParagraphIndex];
      const endParagraph = sequence.paragraphs[endParagraphIndex];
      if (startParagraph === undefined || endParagraph === undefined) {
        throw new Error("chunkHandout: paragraph index out of range");
      }
      const coveredParagraphs = sequence.paragraphs.slice(
        startParagraphIndex,
        endParagraphIndex + 1,
      );
      const coveredNodeIds: string[] = [];
      const coveredSet = new Set<string>();
      for (const paragraph of coveredParagraphs) {
        for (const pathNodeId of paragraph.pathNodeIds) {
          if (!coveredSet.has(pathNodeId)) {
            coveredSet.add(pathNodeId);
            coveredNodeIds.push(pathNodeId);
          }
        }
      }
      coveredNodeIds.sort(
        (left, right) =>
          (tree.preorderIndex.get(left) ?? Number.MAX_SAFE_INTEGER) -
          (tree.preorderIndex.get(right) ?? Number.MAX_SAFE_INTEGER),
      );
      const mapPath = (pathNodeIds: readonly string[]): StructurePathEntry[] =>
        pathNodeIds.map((pathNodeId) => {
          const node = tree.nodeById.get(pathNodeId);
          if (node === undefined) {
            throw new Error("chunkHandout: validated path node missing from tree");
          }
          return { nodeId: pathNodeId, nodeType: node.nodeType, title: node.title };
        });
      const pageInfo = computePageSpans({
        paragraphs: sequence.paragraphs,
        startParagraphIndex,
        endParagraphIndex,
        charStart,
        charEnd,
      });
      let shortChunkReason: Chunk["shortChunkReason"] = null;
      if (charCount < params.minChars) {
        if (group.totalVisible < params.minChars) {
          shortChunkReason = "SHORT_CHAPTER";
        } else if (oversizedSplit) {
          shortChunkReason = "OVERSIZED_SENTENCE_SPLIT";
        } else {
          shortChunkReason = "UNSPLITTABLE_SENTENCE";
        }
      }
      chunks.push({
        chunkId: "",
        handoutVersionId: sequence.handoutVersionId,
        orderIndex: chunks.length + 1,
        text,
        charStart,
        charEnd,
        charCount,
        chapterBoundaryKind: group.kind,
        chapterBoundaryNodeId: group.boundaryNodeId,
        startNodeId: startParagraph.nodeId,
        endNodeId: endParagraph.nodeId,
        startParagraphId: startParagraph.nodeId,
        endParagraphId: endParagraph.nodeId,
        startPath: mapPath(startParagraph.pathNodeIds),
        endPath: mapPath(endParagraph.pathNodeIds),
        coveredNodeIds,
        pageStatus: pageInfo.pageStatus,
        pageStart: pageInfo.pageStart,
        pageEnd: pageInfo.pageEnd,
        pageSpans: pageInfo.pageSpans,
        pageUnavailableReason: pageInfo.pageUnavailableReason,
        oversizedSplit,
        shortChunkReason,
        prevChunkId: null,
        nextChunkId: null,
      });
    }
  }

  // 9) 稳定编号与前后指针
  const seeds = chunks.map((chunk) => ({
    handoutVersionId: chunk.handoutVersionId,
    chapterBoundaryKind: chunk.chapterBoundaryKind,
    chapterBoundaryNodeId: chunk.chapterBoundaryNodeId,
    text: chunk.text,
  }));
  const chunkIds = assignChunkIds(seeds);
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    const chunkId = chunkIds[index];
    if (chunk === undefined || chunkId === undefined) {
      continue;
    }
    chunk.chunkId = chunkId;
  }
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    if (chunk === undefined) {
      continue;
    }
    chunk.prevChunkId = index > 0 ? (chunks[index - 1]?.chunkId ?? null) : null;
    chunk.nextChunkId = index + 1 < chunks.length ? (chunks[index + 1]?.chunkId ?? null) : null;
  }

  // 10) 统计与结果
  const stats = computeChunkingStats({ chunks, params, emptyChapterCount });
  const result: ChunkingResult = {
    schemaVersion: SCHEMA_VERSION,
    binding: buildBinding(sequence, structureContentHash, params),
    status: "succeeded",
    chunks,
    stats,
    notice: null,
  };
  return { ok: true, result };
}
