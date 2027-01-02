import {
  NODE_LEVEL_BY_TYPE,
  nodeLevelSchema,
  nodeTypeSchema,
  pageIndexKindSchema,
  pageRunSchema,
  schemaVersionSchema,
} from "@handout/contracts";
import type { PageRun } from "@handout/contracts";
import type { SnapshotNode, StructureSnapshot } from "@handout/deterministic";

import { AppErrorException, createAppError } from "../errors.ts";

/**
 * 内部快照 `snapshots/v<N>.json` 的轻量运行时校验（内部格式，不属公共契约）。
 * 枚举 / 基础范围复用 `@handout/contracts` 的 Zod schema；返回值复用 `@handout/deterministic` 的 `StructureSnapshot`。
 */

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

function asNonEmptyString(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    corrupt();
  }
  return value;
}

function asPageRuns(value: unknown): PageRun[] {
  if (!Array.isArray(value)) {
    corrupt();
  }
  return value.map((item) => {
    const parsed = pageRunSchema.safeParse(item);
    if (!parsed.success) {
      corrupt();
    }
    return { page: parsed.data.page, start: parsed.data.start, end: parsed.data.end };
  });
}

function asSnapshotNode(value: unknown): SnapshotNode {
  if (!isRecord(value)) {
    corrupt();
  }
  const nodeType = nodeTypeSchema.safeParse(value.nodeType);
  const level = nodeLevelSchema.safeParse(value.level);
  if (!nodeType.success || !level.success || NODE_LEVEL_BY_TYPE[nodeType.data] !== level.data) {
    corrupt();
  }
  if (
    (value.title !== null && typeof value.title !== "string") ||
    (value.text !== null && typeof value.text !== "string")
  ) {
    corrupt();
  }
  return {
    nodeId: asNonEmptyString(value.nodeId),
    nodeType: nodeType.data,
    level: level.data,
    title: value.title,
    text: value.text,
    parentId: asNonEmptyString(value.parentId),
    childIds: asStringArray(value.childIds),
  };
}

function asAnchorMap(value: unknown): Record<string, number> {
  if (!isRecord(value)) {
    corrupt();
  }
  const result: Record<string, number> = {};
  for (const [key, anchor] of Object.entries(value)) {
    if (typeof anchor !== "number" || !Number.isInteger(anchor) || anchor < 1) {
      corrupt();
    }
    result[key] = anchor;
  }
  return result;
}

export function parseStructureSnapshot(value: unknown): StructureSnapshot {
  if (!isRecord(value)) {
    corrupt();
  }
  const schemaVersion = schemaVersionSchema.safeParse(value.schemaVersion);
  const pageIndexKind = pageIndexKindSchema.safeParse(value.pageIndexKind);
  const { structureVersion, totalPages, nodes, paragraphPageRuns } = value;
  if (
    !schemaVersion.success ||
    !pageIndexKind.success ||
    typeof structureVersion !== "number" ||
    !Number.isInteger(structureVersion) ||
    structureVersion < 1 ||
    typeof totalPages !== "number" ||
    !Number.isInteger(totalPages) ||
    totalPages < 1 ||
    !Array.isArray(nodes) ||
    !isRecord(paragraphPageRuns)
  ) {
    corrupt();
  }

  const runs: Record<string, PageRun[]> = {};
  for (const [key, valueRuns] of Object.entries(paragraphPageRuns)) {
    runs[key] = asPageRuns(valueRuns);
  }

  const snapshot: StructureSnapshot = {
    schemaVersion: schemaVersion.data,
    handoutVersionId: asNonEmptyString(value.handoutVersionId),
    structureVersion,
    totalPages,
    pageIndexKind: pageIndexKind.data,
    rootChildIds: asStringArray(value.rootChildIds),
    nodes: nodes.map(asSnapshotNode),
    nodePageAnchors: asAnchorMap(value.nodePageAnchors),
    paragraphPageRuns: runs,
    ...(value.nodePageAnchorEnds !== undefined
      ? { nodePageAnchorEnds: asAnchorMap(value.nodePageAnchorEnds) }
      : {}),
  };
  return snapshot;
}
