import { createAppError, AppErrorException } from "../errors.ts";
import type { StructureSnapshot, SnapshotNode } from "@handout/deterministic";
import type { NodeLevel, NodeType, PageIndexKind, PageRun } from "@handout/contracts";

/**
 * 内部快照 `snapshots/v<N>.json` 的轻量运行时校验（内部格式，不属公共契约）。
 * 不手写平行类型：返回值直接复用 `@handout/deterministic` 的 `StructureSnapshot`。
 */

const NODE_TYPES: ReadonlySet<string> = new Set(["chapter", "section", "subsection", "paragraph"]);
const PAGE_INDEX_KINDS: ReadonlySet<string> = new Set([
  "pdf_physical",
  "pptx_slide",
  "docx_logical_page",
]);

function corrupt(): never {
  throw new AppErrorException(
    createAppError({ code: "INTERNAL_ERROR", message: "工作区结构快照损坏" }),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    corrupt();
  }
  return [...value];
}

function asPageRuns(value: unknown): PageRun[] {
  if (!Array.isArray(value)) {
    corrupt();
  }
  return value.map((item) => {
    if (!isRecord(item)) {
      corrupt();
    }
    const { page, start, end } = item;
    if (
      typeof page !== "number" ||
      typeof start !== "number" ||
      typeof end !== "number" ||
      !Number.isInteger(page) ||
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      page < 1 ||
      start < 0 ||
      end <= start
    ) {
      corrupt();
    }
    return { page, start, end };
  });
}

function asSnapshotNode(value: unknown): SnapshotNode {
  if (!isRecord(value)) {
    corrupt();
  }
  const { nodeId, nodeType, level, title, text, parentId, childIds } = value;
  if (
    typeof nodeId !== "string" ||
    nodeId.length === 0 ||
    typeof nodeType !== "string" ||
    !NODE_TYPES.has(nodeType) ||
    typeof level !== "number" ||
    !Number.isInteger(level) ||
    level < 1 ||
    level > 4 ||
    (title !== null && typeof title !== "string") ||
    (text !== null && typeof text !== "string") ||
    typeof parentId !== "string" ||
    parentId.length === 0
  ) {
    corrupt();
  }
  return {
    nodeId,
    nodeType: nodeType as NodeType,
    level: level as NodeLevel,
    title,
    text,
    parentId,
    childIds: asStringArray(childIds),
  };
}

export function parseStructureSnapshot(value: unknown): StructureSnapshot {
  if (!isRecord(value)) {
    corrupt();
  }
  const {
    schemaVersion,
    handoutVersionId,
    structureVersion,
    totalPages,
    pageIndexKind,
    rootChildIds,
    nodes,
    nodePageAnchors,
    nodePageAnchorEnds,
    paragraphPageRuns,
  } = value;
  if (
    schemaVersion !== 1 ||
    typeof handoutVersionId !== "string" ||
    handoutVersionId.length === 0 ||
    typeof structureVersion !== "number" ||
    !Number.isInteger(structureVersion) ||
    structureVersion < 1 ||
    typeof totalPages !== "number" ||
    !Number.isInteger(totalPages) ||
    totalPages < 1 ||
    typeof pageIndexKind !== "string" ||
    !PAGE_INDEX_KINDS.has(pageIndexKind) ||
    !Array.isArray(nodes) ||
    !isRecord(nodePageAnchors) ||
    !isRecord(paragraphPageRuns)
  ) {
    corrupt();
  }

  const anchors: Record<string, number> = {};
  for (const [key, anchor] of Object.entries(nodePageAnchors)) {
    if (typeof anchor !== "number" || !Number.isInteger(anchor) || anchor < 1) {
      corrupt();
    }
    anchors[key] = anchor;
  }

  const runs: Record<string, PageRun[]> = {};
  for (const [key, valueRuns] of Object.entries(paragraphPageRuns)) {
    runs[key] = asPageRuns(valueRuns);
  }

  let anchorEnds: Record<string, number> | undefined;
  if (nodePageAnchorEnds !== undefined) {
    if (!isRecord(nodePageAnchorEnds)) {
      corrupt();
    }
    anchorEnds = {};
    for (const [key, end] of Object.entries(nodePageAnchorEnds)) {
      if (typeof end !== "number" || !Number.isInteger(end) || end < 1) {
        corrupt();
      }
      anchorEnds[key] = end;
    }
  }

  const snapshot: StructureSnapshot = {
    schemaVersion: 1,
    handoutVersionId,
    structureVersion,
    totalPages,
    pageIndexKind: pageIndexKind as PageIndexKind,
    rootChildIds: asStringArray(rootChildIds),
    nodes: nodes.map(asSnapshotNode),
    nodePageAnchors: anchors,
    paragraphPageRuns: runs,
    ...(anchorEnds !== undefined ? { nodePageAnchorEnds: anchorEnds } : {}),
  };
  return snapshot;
}
