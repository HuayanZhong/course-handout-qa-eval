import { z } from "zod";

import { pageIndexKindSchema, schemaVersionSchema } from "./primitives.ts";
import { structureNodeSchema, type StructureNode } from "./structure-node.ts";

function collectDescendantParagraphs(
  nodeId: string,
  byId: ReadonlyMap<string, StructureNode>,
): StructureNode[] {
  const paragraphs: StructureNode[] = [];
  const stack: string[] = (byId.get(nodeId)?.childIds ?? []).toReversed();
  const visited = new Set<string>();
  while (stack.length > 0) {
    const currentId = stack.pop();
    if (currentId === undefined || visited.has(currentId)) {
      continue;
    }
    visited.add(currentId);
    const current = byId.get(currentId);
    if (current === undefined) {
      continue;
    }
    if (current.nodeType === "paragraph") {
      paragraphs.push(current);
    }
    for (let index = current.childIds.length - 1; index >= 0; index -= 1) {
      const childId = current.childIds[index];
      if (childId !== undefined) {
        stack.push(childId);
      }
    }
  }
  return paragraphs;
}

/**
 * 结构树（计划 v3 §二）。
 *
 * `nodes` 为深度优先前序（根 / 顶层节点顺序 = 其在 `nodes` 中的出现顺序，其余按 `childIds` 顺序）；
 * `rootId = handoutVersionId` 为虚拟讲义版本根（不在 `nodes` 中）。空树 `nodes: []` 合法（供模块 2
 * 契约与 AC-11 夹具）；模块 1 解析运行时不产出空树。
 */
export const structureTreeSchema = z
  .object({
    schemaVersion: schemaVersionSchema,
    handoutVersionId: z.string().min(1),
    structureVersion: z.number().int().min(1),
    rootId: z.string().min(1),
    totalPages: z.number().int().min(1),
    pageIndexKind: pageIndexKindSchema,
    nodes: z.array(structureNodeSchema),
  })
  .superRefine((tree, ctx) => {
    if (tree.rootId !== tree.handoutVersionId) {
      ctx.addIssue({
        code: "custom",
        path: ["rootId"],
        message: "rootId must equal handoutVersionId",
      });
    }

    const byId = new Map<string, StructureNode>();
    tree.nodes.forEach((node, index) => {
      if (node.nodeId === tree.rootId) {
        ctx.addIssue({
          code: "custom",
          path: ["nodes", index, "nodeId"],
          message: "nodeId must not equal rootId",
        });
      }
      if (byId.has(node.nodeId)) {
        ctx.addIssue({
          code: "custom",
          path: ["nodes", index, "nodeId"],
          message: `duplicate nodeId: ${node.nodeId}`,
        });
      }
      byId.set(node.nodeId, node);
      if (node.pageEnd > tree.totalPages) {
        ctx.addIssue({
          code: "custom",
          path: ["nodes", index, "pageEnd"],
          message: "pageEnd must not exceed totalPages",
        });
      }
    });

    // 父节点合法性（存在、非段落、层级严格小于子节点）
    tree.nodes.forEach((node, index) => {
      if (node.parentId === tree.rootId) {
        return;
      }
      const parent = byId.get(node.parentId);
      if (parent === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["nodes", index, "parentId"],
          message: `parent node not found: ${node.parentId}`,
        });
        return;
      }
      if (parent.nodeType === "paragraph") {
        ctx.addIssue({
          code: "custom",
          path: ["nodes", index, "parentId"],
          message: "paragraph node cannot be a parent",
        });
      } else if (parent.level >= node.level) {
        ctx.addIssue({
          code: "custom",
          path: ["nodes", index, "parentId"],
          message: "parent level must be strictly less than child level",
        });
      }
    });

    // 子节点引用合法性（存在、parentId 一致）与父子双向一致
    const listedAsChild = new Set<string>();
    tree.nodes.forEach((node, index) => {
      node.childIds.forEach((childId, childIndex) => {
        listedAsChild.add(childId);
        if (childId === node.nodeId) {
          ctx.addIssue({
            code: "custom",
            path: ["nodes", index, "childIds", childIndex],
            message: "node must not list itself as a child",
          });
          return;
        }
        const child = byId.get(childId);
        if (child === undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["nodes", index, "childIds", childIndex],
            message: `child node not found: ${childId}`,
          });
          return;
        }
        if (child.parentId !== node.nodeId) {
          ctx.addIssue({
            code: "custom",
            path: ["nodes", index, "childIds", childIndex],
            message: "child parentId does not point back to this node",
          });
        }
      });
    });
    tree.nodes.forEach((node, index) => {
      if (node.parentId === tree.rootId) {
        if (listedAsChild.has(node.nodeId)) {
          ctx.addIssue({
            code: "custom",
            path: ["nodes", index, "nodeId"],
            message: "root-level node must not also be listed in a parent's childIds",
          });
        }
        return;
      }
      const parent = byId.get(node.parentId);
      if (parent !== undefined && !parent.childIds.includes(node.nodeId)) {
        ctx.addIssue({
          code: "custom",
          path: ["nodes", index, "parentId"],
          message: "node must be listed in its parent's childIds",
        });
      }
    });

    // DFS 前序与节点数组顺序一致（同时兜住环 / 不可达 / 重复访问）
    const rootChildIds = tree.nodes
      .filter((node) => node.parentId === tree.rootId)
      .map((node) => node.nodeId);
    const traversal: string[] = [];
    const visited = new Set<string>();
    const stack: string[] = rootChildIds.toReversed();
    while (stack.length > 0) {
      const currentId = stack.pop();
      if (currentId === undefined) {
        continue;
      }
      if (visited.has(currentId)) {
        ctx.addIssue({
          code: "custom",
          path: ["nodes"],
          message: `cycle or shared child detected at node ${currentId}`,
        });
        continue;
      }
      visited.add(currentId);
      const current = byId.get(currentId);
      if (current === undefined) {
        continue;
      }
      traversal.push(currentId);
      for (let index = current.childIds.length - 1; index >= 0; index -= 1) {
        const childId = current.childIds[index];
        if (childId !== undefined) {
          stack.push(childId);
        }
      }
    }
    if (
      traversal.length !== tree.nodes.length ||
      traversal.some((nodeId, index) => tree.nodes[index]?.nodeId !== nodeId)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["nodes"],
        message: "nodes must be in depth-first preorder (no cycles, orphans or misordered nodes)",
      });
    }

    // 章 / 节 / 小节区间 = 后代段落跨度（A2）；无后代段落时必须为 null
    tree.nodes.forEach((node, index) => {
      if (node.nodeType === "paragraph") {
        return;
      }
      const descendants = collectDescendantParagraphs(node.nodeId, byId);
      const first = descendants[0];
      const last = descendants[descendants.length - 1];
      if (first === undefined || last === undefined) {
        if (node.charStart !== null || node.charEnd !== null) {
          ctx.addIssue({
            code: "custom",
            path: ["nodes", index, "charStart"],
            message: "heading node without descendant paragraphs must have null charStart/charEnd",
          });
        }
        return;
      }
      if (node.charStart !== first.charStart) {
        ctx.addIssue({
          code: "custom",
          path: ["nodes", index, "charStart"],
          message: "heading charStart must equal the first descendant paragraph charStart",
        });
      }
      if (node.charEnd !== last.charEnd) {
        ctx.addIssue({
          code: "custom",
          path: ["nodes", index, "charEnd"],
          message: "heading charEnd must equal the last descendant paragraph charEnd",
        });
      }
    });
  });

export type StructureTree = z.infer<typeof structureTreeSchema>;
