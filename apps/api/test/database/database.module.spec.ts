import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";

import { BizTraceRepository } from "../../src/database/biz-trace.repository";
import { DatabaseModule } from "../../src/database/database.module";
import { PgRlsTransactionRunner } from "../../src/database/pg-rls-transaction-runner";
import { QaPersistenceService } from "../../src/database/qa-persistence.service";
import { QaRecordRepository } from "../../src/database/qa-record.repository";
import { RetrievalRpcClient } from "../../src/database/retrieval-rpc";
import { RLS_TRANSACTION_RUNNER } from "../../src/database/rls-transaction";
import { ValidationRecordRepository } from "../../src/database/validation-record.repository";

describe("DatabaseModule", () => {
  it("provides repositories, RLS runner and retrieval RPC client without touching the database", async () => {
    const previous = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const moduleRef = await Test.createTestingModule({ imports: [DatabaseModule] }).compile();
      expect(moduleRef.get(QaRecordRepository)).toBeInstanceOf(QaRecordRepository);
      expect(moduleRef.get(ValidationRecordRepository)).toBeInstanceOf(ValidationRecordRepository);
      expect(moduleRef.get(BizTraceRepository)).toBeInstanceOf(BizTraceRepository);
      expect(moduleRef.get(QaPersistenceService)).toBeInstanceOf(QaPersistenceService);
      expect(moduleRef.get(RetrievalRpcClient)).toBeInstanceOf(RetrievalRpcClient);
      expect(moduleRef.get(RLS_TRANSACTION_RUNNER)).toBeInstanceOf(PgRlsTransactionRunner);
      await moduleRef.close();
    } finally {
      if (previous !== undefined) {
        process.env.DATABASE_URL = previous;
      }
    }
  });
});
