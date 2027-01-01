import { Injectable } from "@nestjs/common";

import {
  bizTraceCreateSchema,
  bizTraceSchema,
  type BizTrace,
  type BizTraceCreate,
} from "@handout/contracts";

import type { RlsTransaction, RowData } from "./rls-transaction";
import {
  readJson,
  readNullableNumber,
  readNullableString,
  readString,
  readTimestamp,
} from "./row-mapping";

function mapBizTraceRow(row: RowData): BizTrace {
  return bizTraceSchema.parse({
    id: readString(row, "id"),
    requestId: readString(row, "request_id"),
    workspaceId: readString(row, "workspace_id"),
    userId: readNullableString(row, "user_id"),
    qaRecordId: readNullableString(row, "qa_record_id"),
    handoutVersionId: readNullableString(row, "handout_version_id"),
    configSnapshotId: readNullableString(row, "config_snapshot_id"),
    errorCode: readNullableString(row, "error_code"),
    durationMs: readNullableNumber(row, "duration_ms"),
    payload: readJson(row, "payload"),
    createdAt: readTimestamp(row, "created_at"),
  });
}

/** `biz_trace` 仓储（append-only；失败路径仅写本表，可按 `requestId` 回放）。 */
@Injectable()
export class BizTraceRepository {
  async insert(tx: RlsTransaction, input: BizTraceCreate): Promise<BizTrace> {
    const trace = bizTraceCreateSchema.parse(input);
    const result = await tx.query(
      `insert into public.biz_trace (
         request_id,
         workspace_id,
         user_id,
         qa_record_id,
         handout_version_id,
         config_snapshot_id,
         error_code,
         duration_ms,
         payload
       ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       returning *`,
      [
        trace.requestId,
        trace.workspaceId,
        trace.userId,
        trace.qaRecordId,
        trace.handoutVersionId,
        trace.configSnapshotId,
        trace.errorCode,
        trace.durationMs,
        JSON.stringify(trace.payload),
      ],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error("biz_trace insert returned no row");
    }
    return mapBizTraceRow(row);
  }

  async findByRequestId(
    tx: RlsTransaction,
    workspaceId: string,
    requestId: string,
  ): Promise<BizTrace | null> {
    const result = await tx.query(
      `select * from public.biz_trace
       where workspace_id = $1 and request_id = $2
       limit 1`,
      [workspaceId, requestId],
    );
    const row = result.rows[0];
    return row ? mapBizTraceRow(row) : null;
  }
}
