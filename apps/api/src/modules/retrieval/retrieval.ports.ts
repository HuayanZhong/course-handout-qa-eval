import type { PageSpan } from "@handout/deterministic";

import type { RequestContext } from "../../access/request-context";
import type { RetrievalMatch } from "../../database/retrieval-rpc";

/** 片段与定位元数据（字段沿用计划 §3.5 `chunk` 字段假设清单，归属模块 2 / 同步索引变更）。 */
export interface RetrievalChunkRecord {
  chunkId: string;
  text: string;
  headingPath: string[];
  pageStart: number;
  pageEnd: number;
  charStart: number;
  charEnd: number;
  /** 逐页字符区间（相对片段文本，半开区间）；AC-16 必需。 */
  pageSpans: PageSpan[];
  /** 稳定结构节点 id（可空；AC-07 邻近性必需，不用标题文本）。 */
  chapterId: string | null;
  sectionId: string | null;
  subsectionId: string | null;
}

/** RPC 候选命中（复用数据库层 `RetrievalMatch` 形状：1-based 名次 + 分数）。 */
export type RetrievalRpcHit = RetrievalMatch;

export interface VectorCandidateInput {
  handoutVersionId: string;
  queryEmbedding: readonly number[];
  matchCount: number;
  minSimilarity: number;
}

export interface FtsCandidateInput {
  handoutVersionId: string;
  queryTsquery: string;
  matchCount: number;
}

export interface FindChunksInput {
  handoutVersionId: string;
  chunkIds: readonly string[];
}

/**
 * 检索数据源端口（T6 编排只依赖该接口；T9 用 mock / 测试夹具注入）。
 * `workspaceId` 一律取自 `ctx.workspaceId`（不取自请求体）。
 */
export interface RetrievalDataSourcePort {
  matchChunksVector(ctx: RequestContext, input: VectorCandidateInput): Promise<RetrievalRpcHit[]>;
  matchChunksFts(ctx: RequestContext, input: FtsCandidateInput): Promise<RetrievalRpcHit[]>;
  findChunks(ctx: RequestContext, input: FindChunksInput): Promise<RetrievalChunkRecord[]>;
}

export const RETRIEVAL_DATA_SOURCE = "HANDOUT_RETRIEVAL_DATA_SOURCE";
