import { Injectable } from "@nestjs/common";

import {
  qaRecordCreateSchema,
  qaRecordRowSchema,
  qaRecordSchema,
  type QaRecord,
  type QaRecordCreate,
  type QaRecordRow,
  type QaRecordsQuery,
} from "@handout/contracts";

import type { RlsTransaction, RowData } from "./rls-transaction";
import {
  mapFirstRow,
  readJson,
  readNullableString,
  readNumber,
  readString,
  readTimestamp,
  requireInsertedRow,
} from "./row-mapping";

export interface QaRecordProjectionFields {
  id: string;
  createdAt: string;
  handoutVersionId: string;
  question: string;
  outcome: string;
  answer: string | null;
  citations: unknown;
  regeneratedCount: number;
}

/** 读取 `qa_record` 对外白名单列（行级映射与安全投影共用，列名单一维护点）。 */
function readQaRecordProjectionFields(row: RowData): QaRecordProjectionFields {
  return {
    id: readString(row, "id"),
    createdAt: readTimestamp(row, "created_at"),
    handoutVersionId: readString(row, "handout_version_id"),
    question: readString(row, "question"),
    outcome: readString(row, "outcome"),
    answer: readNullableString(row, "answer"),
    citations: readJson(row, "citations"),
    regeneratedCount: readNumber(row, "regenerated_count"),
  };
}

/** 安全投影：白名单字段 → 对外 `QaRecord` 契约（严格校验，内部字段不进入投影）。 */
export function projectQaRecord(fields: QaRecordProjectionFields): QaRecord {
  return qaRecordSchema.parse({
    qaRecordId: fields.id,
    createdAt: fields.createdAt,
    handoutVersionId: fields.handoutVersionId,
    question: fields.question,
    outcome: fields.outcome,
    answer: fields.answer,
    citations: fields.citations,
    regeneratedCount: fields.regeneratedCount,
  });
}

function mapQaRecordRow(row: RowData): QaRecordRow {
  return qaRecordRowSchema.parse({
    ...readQaRecordProjectionFields(row),
    workspaceId: readString(row, "workspace_id"),
    configSnapshotId: readString(row, "config_snapshot_id"),
    requestId: readString(row, "request_id"),
    userId: readString(row, "user_id"),
    source: readString(row, "source"),
    batchId: readNullableString(row, "batch_id"),
    retrievalResult: readJson(row, "retrieval_result"),
    generationCallCount: readNumber(row, "generation_call_count"),
  });
}

function mapQaRecordProjection(row: RowData): QaRecord {
  return projectQaRecord(readQaRecordProjectionFields(row));
}

/** `qa_record` 仓储：调用方传入请求级 RLS 事务，且所有读取显式带 workspace 过滤。 */
@Injectable()
export class QaRecordRepository {
  async insert(tx: RlsTransaction, input: QaRecordCreate): Promise<QaRecordRow> {
    const record = qaRecordCreateSchema.parse(input);
    const result = await tx.query(
      `insert into public.qa_record (
         workspace_id,
         handout_version_id,
         config_snapshot_id,
         request_id,
         user_id,
         question,
         source,
         batch_id,
         retrieval_result,
         outcome,
         answer,
         citations,
         regenerated_count,
         generation_call_count
       ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12::jsonb, $13, $14)
       returning *`,
      [
        record.workspaceId,
        record.handoutVersionId,
        record.configSnapshotId,
        record.requestId,
        record.userId,
        record.question,
        record.source,
        record.batchId,
        JSON.stringify(record.retrievalResult),
        record.outcome,
        record.answer,
        JSON.stringify(record.citations),
        record.regeneratedCount,
        record.generationCallCount,
      ],
    );
    return mapQaRecordRow(requireInsertedRow(result.rows, "qa_record"));
  }

  async findByRequestId(
    tx: RlsTransaction,
    workspaceId: string,
    requestId: string,
  ): Promise<QaRecordRow | null> {
    const result = await tx.query(
      `select * from public.qa_record
       where workspace_id = $1 and request_id = $2
       limit 1`,
      [workspaceId, requestId],
    );
    return mapFirstRow(result.rows, mapQaRecordRow);
  }

  /**
   * `GET /qa/records` 列表查询：限定当前 workspace 与讲义版本，默认只返回 `source = 'online'`
   * （`batch_id IS NULL`）记录，按 `created_at DESC, id DESC` 稳定分页；只选择安全投影列。
   */
  async listOnlineRecords(
    tx: RlsTransaction,
    workspaceId: string,
    query: QaRecordsQuery,
  ): Promise<QaRecord[]> {
    const result = await tx.query(
      `select id, created_at, handout_version_id, question, outcome, answer, citations, regenerated_count
       from public.qa_record
       where workspace_id = $1
         and handout_version_id = $2
         and source = 'online'
         and batch_id is null
       order by created_at desc, id desc
       limit $3 offset $4`,
      [workspaceId, query.handoutVersionId, query.limit, query.offset],
    );
    return result.rows.map(mapQaRecordProjection);
  }
}
