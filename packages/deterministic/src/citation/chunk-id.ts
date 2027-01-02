import type { Chunk } from "@handout/contracts";

import { CHUNK_ID_RULE_VERSION } from "../config/chunking.ts";
import { canonicalJson } from "../structure/canonicalize.ts";
import { sha256Hex } from "./sha256.ts";

/**
 * 稳定片段编号 `chunkid-v1`（模块 2，C-4 / D-07 / AC-06）。
 *
 * - 哈希输入：`canonicalJson({ v: "chunkid-v1", handoutVersionId, boundary, text, occurrence })`；
 *   `boundary` = `node:<chapterBoundaryNodeId>` 或 `unattached`（`unattached` 跨该讲义全部 unattached run 连续）；
 *   `occurrence` = 同一讲义版本、同一 `boundary`、同一 `text` 按阅读顺序从 1 起的出现序号；
 * - `chunkId = "chk_" + sha256Hex(utf8(preimage)).slice(0, 16)`（基础 20 字符）；
 * - 碰撞时按阅读顺序第一个保留，后续追加 `_2`、`_3`…（确定性）；
 * - 哈希输入不含偏移、页码、时间、随机、全局序号；正文或所属边界变化 → 编号变化。
 *
 * 纯函数、零 I/O、不读时钟 / 随机 / 环境变量 / locale。
 */

/** 生成 `chunkId` 所需的片段信息（阅读顺序）。 */
export interface ChunkIdSeed {
  handoutVersionId: string;
  chapterBoundaryKind: Chunk["chapterBoundaryKind"];
  chapterBoundaryNodeId: string;
  text: string;
}

/** 计算哈希输入中的 `boundary` 字段。 */
export function chunkBoundaryKey(
  chapterBoundaryKind: Chunk["chapterBoundaryKind"],
  chapterBoundaryNodeId: string,
): string {
  return chapterBoundaryKind === "node" ? `node:${chapterBoundaryNodeId}` : "unattached";
}

/** 计算不含碰撞后缀的基础编号（`chk_` + 16 hex）。 */
export function computeChunkIdBase(input: {
  handoutVersionId: string;
  boundary: string;
  text: string;
  occurrence: number;
}): string {
  const preimage = canonicalJson({
    v: CHUNK_ID_RULE_VERSION,
    handoutVersionId: input.handoutVersionId,
    boundary: input.boundary,
    text: input.text,
    occurrence: input.occurrence,
  });
  return `chk_${sha256Hex(preimage).slice(0, 16)}`;
}

/**
 * 按阅读顺序为全部片段生成稳定编号，处理 `occurrence` 计数与碰撞后缀。
 * 返回值与 `seeds` 一一对应、顺序一致。
 */
export function assignChunkIds(seeds: readonly ChunkIdSeed[]): string[] {
  // occurrence 作用域 = (handoutVersionId, boundary, text)：跨讲义版本不共享计数。
  const occurrenceByVersion = new Map<string, Map<string, Map<string, number>>>();
  const usedIds = new Set<string>();
  const ids: string[] = [];
  for (const seed of seeds) {
    const boundary = chunkBoundaryKey(seed.chapterBoundaryKind, seed.chapterBoundaryNodeId);
    let boundaryCounts = occurrenceByVersion.get(seed.handoutVersionId);
    if (boundaryCounts === undefined) {
      boundaryCounts = new Map<string, Map<string, number>>();
      occurrenceByVersion.set(seed.handoutVersionId, boundaryCounts);
    }
    let textCounts = boundaryCounts.get(boundary);
    if (textCounts === undefined) {
      textCounts = new Map<string, number>();
      boundaryCounts.set(boundary, textCounts);
    }
    const occurrence = (textCounts.get(seed.text) ?? 0) + 1;
    textCounts.set(seed.text, occurrence);
    const base = computeChunkIdBase({
      handoutVersionId: seed.handoutVersionId,
      boundary,
      text: seed.text,
      occurrence,
    });
    let id = base;
    if (usedIds.has(id)) {
      let suffix = 2;
      while (usedIds.has(`${base}_${suffix}`)) {
        suffix += 1;
      }
      id = `${base}_${suffix}`;
    }
    usedIds.add(id);
    ids.push(id);
  }
  return ids;
}
