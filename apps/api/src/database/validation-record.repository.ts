import { Injectable } from "@nestjs/common";

import {
  validationRecordCreateSchema,
  validationRecordSchema,
  type ValidationRecord,
  type ValidationRecordCreate,
} from "@handout/contracts";

import type { RlsTransaction, RowData } from "./rls-transaction";
import {
  mapFirstRow,
  readJson,
  readNumber,
  readString,
  readTimestamp,
  requireInsertedRow,
} from "./row-mapping";

function mapValidationRecordRow(row: RowData): ValidationRecord {
  return validationRecordSchema.parse({
    id: readString(row, "id"),
    workspaceId: readString(row, "workspace_id"),
    qaRecordId: readString(row, "qa_record_id"),
    outcome: readString(row, "outcome"),
    regeneratedCount: readNumber(row, "regenerated_count"),
    generationCallCount: readNumber(row, "generation_call_count"),
    schemaChecks: readJson(row, "schema_checks"),
    citationChecks: readJson(row, "citation_checks"),
    droppedItems: readJson(row, "dropped_items"),
    createdAt: readTimestamp(row, "created_at"),
  });
}

/** `validation_record` 仓储（与 `qa_record` 1—1，同事务写入）。 */
@Injectable()
export class ValidationRecordRepository {
  async insert(tx: RlsTransaction, input: ValidationRecordCreate): Promise<ValidationRecord> {
    const record = validationRecordCreateSchema.parse(input);
    const result = await tx.query(
      `insert into public.validation_record (
         workspace_id,
         qa_record_id,
         outcome,
         regenerated_count,
         generation_call_count,
         schema_checks,
         citation_checks,
         dropped_items
       ) values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb)
       returning *`,
      [
        record.workspaceId,
        record.qaRecordId,
        record.outcome,
        record.regeneratedCount,
        record.generationCallCount,
        JSON.stringify(record.schemaChecks),
        JSON.stringify(record.citationChecks),
        JSON.stringify(record.droppedItems),
      ],
    );
    return mapValidationRecordRow(requireInsertedRow(result.rows, "validation_record"));
  }

  async findByQaRecordId(
    tx: RlsTransaction,
    workspaceId: string,
    qaRecordId: string,
  ): Promise<ValidationRecord | null> {
    const result = await tx.query(
      `select * from public.validation_record
       where workspace_id = $1 and qa_record_id = $2
       limit 1`,
      [workspaceId, qaRecordId],
    );
    return mapFirstRow(result.rows, mapValidationRecordRow);
  }
}
