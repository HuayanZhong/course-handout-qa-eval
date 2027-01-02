import { Inject, Injectable } from "@nestjs/common";

import type { PageSpan } from "@handout/deterministic";

import type { RequestContext } from "../../access/request-context";
import { RetrievalRpcClient } from "../../database/retrieval-rpc";
import { readJson, readNullableString, readNumber, readString } from "../../database/row-mapping";
import {
  RLS_TRANSACTION_RUNNER,
  type RlsTransaction,
  type RlsTransactionRunner,
  type RowData,
} from "../../database/rls-transaction";
import type {
  FtsCandidateInput,
  FindChunksInput,
  RetrievalChunkRecord,
  RetrievalDataSourcePort,
  RetrievalRpcHit,
  VectorCandidateInput,
} from "./retrieval.ports";

function parsePageSpans(parsed: unknown): PageSpan[] {
  if (!Array.isArray(parsed)) {
    throw new Error("chunk.page_spans is not an array");
  }
  const spans: PageSpan[] = [];
  for (const entry of parsed) {
    if (entry === null || typeof entry !== "object") {
      throw new Error("chunk.page_spans item is not an object");
    }
    const record = entry as Record<string, unknown>;
    const page = record.page;
    const charStart = record.charStart;
    const charEnd = record.charEnd;
    if (
      typeof page !== "number" ||
      typeof charStart !== "number" ||
      typeof charEnd !== "number" ||
      !Number.isFinite(page) ||
      !Number.isFinite(charStart) ||
      !Number.isFinite(charEnd)
    ) {
      throw new Error("chunk.page_spans item missing page/charStart/charEnd");
    }
    spans.push({ page, charStart, charEnd });
  }
  return spans;
}

function parseHeadingPath(parsed: unknown): string[] {
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.filter((entry): entry is string => typeof entry === "string");
}

function mapChunkRow(row: RowData): RetrievalChunkRecord {
  return {
    chunkId: readString(row, "chunk_id"),
    text: readString(row, "text"),
    headingPath: parseHeadingPath(readJson(row, "heading_path")),
    pageStart: readNumber(row, "page_start"),
    pageEnd: readNumber(row, "page_end"),
    charStart: readNumber(row, "char_start"),
    charEnd: readNumber(row, "char_end"),
    pageSpans: parsePageSpans(readJson(row, "page_spans")),
    chapterId: readNullableString(row, "chapter_id"),
    sectionId: readNullableString(row, "section_id"),
    subsectionId: readNullableString(row, "subsection_id"),
  };
}

/**
 * 数据库支撑的检索数据源：经请求级 RLS 事务调用 `match_chunks_vector` / `match_chunks_fts`
 * 受限 RPC，并按 `chunk` 表读取片段文本与定位元数据（字段沿用计划 §3.5 假设清单）。
 * 说明：`chunk` 表与检索 RPC 迁移归模块 2 / 同步索引变更（T4b 待 `chunk` 表落表后合入）；
 * 在它们合入前，T6 / T9 使用 mock / 测试夹具，不触达本适配器。
 */
@Injectable()
export class DatabaseRetrievalDataSource implements RetrievalDataSourcePort {
  constructor(
    @Inject(RLS_TRANSACTION_RUNNER) private readonly runner: RlsTransactionRunner,
    private readonly rpc: RetrievalRpcClient,
  ) {}

  async matchChunksVector(
    ctx: RequestContext,
    input: VectorCandidateInput,
  ): Promise<RetrievalRpcHit[]> {
    return this.runner.run(ctx, (tx) =>
      this.rpc.matchChunksVector(tx, {
        workspaceId: ctx.workspaceId,
        handoutVersionId: input.handoutVersionId,
        queryEmbedding: input.queryEmbedding,
        matchCount: input.matchCount,
        minSimilarity: input.minSimilarity,
      }),
    );
  }

  async matchChunksFts(ctx: RequestContext, input: FtsCandidateInput): Promise<RetrievalRpcHit[]> {
    return this.runner.run(ctx, (tx) =>
      this.rpc.matchChunksFts(tx, {
        workspaceId: ctx.workspaceId,
        handoutVersionId: input.handoutVersionId,
        queryTsquery: input.queryTsquery,
        matchCount: input.matchCount,
      }),
    );
  }

  async findChunks(ctx: RequestContext, input: FindChunksInput): Promise<RetrievalChunkRecord[]> {
    const rows = await this.runner.run(ctx, (tx) => this.selectChunks(tx, ctx, input));
    return rows.map(mapChunkRow);
  }

  private async selectChunks(
    tx: RlsTransaction,
    ctx: RequestContext,
    input: FindChunksInput,
  ): Promise<RowData[]> {
    if (input.chunkIds.length === 0) {
      return [];
    }
    const result = await tx.query(
      `select chunk_id, text, heading_path, page_start, page_end, char_start, char_end,
              page_spans, chapter_id, section_id, subsection_id
       from public.chunk
       where workspace_id = $1
         and handout_version_id = $2
         and index_status = 'ready'
         and chunk_id = any($3::text[])`,
      [ctx.workspaceId, input.handoutVersionId, [...input.chunkIds]],
    );
    return result.rows;
  }
}
