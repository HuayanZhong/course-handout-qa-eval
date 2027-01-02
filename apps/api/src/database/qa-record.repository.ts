import { Injectable } from "@nestjs/common";

import {
  qaRecordCreateSchema,
  qaRecordRowSchema,
  type QaRecordCreate,
  type QaRecordRow,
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

function mapQaRecordRow(row: RowData): QaRecordRow {
  return qaRecordRowSchema.parse({
    id: readString(row, "id"),
    workspaceId: readString(row, "workspace_id"),
    handoutVersionId: readString(row, "handout_version_id"),
    configSnapshotId: readString(row, "config_snapshot_id"),
    requestId: readString(row, "request_id"),
    userId: readString(row, "user_id"),
    question: readString(row, "question"),
    source: readString(row, "source"),
    batchId: readNullableString(row, "batch_id"),
    retrievalResult: readJson(row, "retrieval_result"),
    outcome: readString(row, "outcome"),
    answer: readNullableString(row, "answer"),
    citations: readJson(row, "citations"),
    regeneratedCount: readNumber(row, "regenerated_count"),
    generationCallCount: readNumber(row, "generation_call_count"),
    createdAt: readTimestamp(row, "created_at"),
  });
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
}
