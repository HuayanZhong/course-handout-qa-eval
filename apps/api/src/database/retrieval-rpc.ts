import { Injectable } from "@nestjs/common";

import type { RlsTransaction, RowData } from "./rls-transaction";

export interface RetrievalMatch {
  chunkId: string;
  /** 1-based 名次（由 RPC 按 score DESC, chunk_id ASC 生成）。 */
  rank: number;
  score: number;
}

export interface VectorMatchParams {
  /** 必须来自请求上下文（`ctx.workspaceId`），不得取自请求体。 */
  workspaceId: string;
  handoutVersionId: string;
  queryEmbedding: readonly number[];
  matchCount: number;
  minSimilarity: number;
}

export interface FtsMatchParams {
  /** 必须来自请求上下文（`ctx.workspaceId`），不得取自请求体。 */
  workspaceId: string;
  handoutVersionId: string;
  /** 由 `@handout/deterministic` 的 `buildTsquery` 生成的合法 tsquery 文本。 */
  queryTsquery: string;
  matchCount: number;
}

function formatVectorLiteral(values: readonly number[]): string {
  if (values.length === 0) {
    throw new Error("queryEmbedding must not be empty");
  }
  for (const value of values) {
    if (!Number.isFinite(value)) {
      throw new Error("queryEmbedding contains a non-finite value");
    }
  }
  return `[${values.join(",")}]`;
}

function parseMatches(rows: RowData[]): RetrievalMatch[] {
  return rows.map((row) => {
    const chunkId = row.chunk_id;
    const rank = row.rank;
    const score = row.score;
    if (typeof chunkId !== "string" || chunkId.length === 0) {
      throw new Error('Unexpected RPC result column "chunk_id"');
    }
    if (typeof rank !== "number" || !Number.isInteger(rank) || rank < 1) {
      throw new Error('Unexpected RPC result column "rank"');
    }
    if (typeof score !== "number" || !Number.isFinite(score)) {
      throw new Error('Unexpected RPC result column "score"');
    }
    return { chunkId, rank, score };
  });
}

/**
 * 受限检索 RPC 调用封装（T4b 迁移依赖 `chunk` 表，仓库暂无 `chunk` 表迁移时仅提供封装，
 * 由 T6 / T9 用 mock RPC 或测试夹具验证）。
 *
 * 约定：
 * - `match_chunks_vector` / `match_chunks_fts` 只做候选召回（`SECURITY INVOKER` + 固定 `search_path`），
 *   SQL 内无 RRF / 综合排序 / 校验；
 * - 排名为 1-based，`ORDER BY score DESC, chunk_id ASC`；
 * - `p_workspace_id` 只取请求上下文。
 */
@Injectable()
export class RetrievalRpcClient {
  async matchChunksVector(
    tx: RlsTransaction,
    params: VectorMatchParams,
  ): Promise<RetrievalMatch[]> {
    const result = await tx.query(
      `select chunk_id, "rank", score
       from public.match_chunks_vector($1, $2, $3::vector, $4, $5)`,
      [
        params.workspaceId,
        params.handoutVersionId,
        formatVectorLiteral(params.queryEmbedding),
        params.matchCount,
        params.minSimilarity,
      ],
    );
    return parseMatches(result.rows);
  }

  async matchChunksFts(tx: RlsTransaction, params: FtsMatchParams): Promise<RetrievalMatch[]> {
    const result = await tx.query(
      `select chunk_id, "rank", score
       from public.match_chunks_fts($1, $2, $3, $4)`,
      [params.workspaceId, params.handoutVersionId, params.queryTsquery, params.matchCount],
    );
    return parseMatches(result.rows);
  }
}
