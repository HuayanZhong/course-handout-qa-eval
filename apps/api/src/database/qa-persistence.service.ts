import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";

import type {
  BizTrace,
  BizTraceCreate,
  QaRecord,
  QaRecordCreate,
  QaRecordRow,
  QaRecordsQuery,
  ValidationRecord,
  ValidationRecordCreate,
} from "@handout/contracts";

import { BizTraceRepository } from "./biz-trace.repository";
import { QaRecordRepository } from "./qa-record.repository";
import type { RlsContext, RlsTransactionRunner } from "./rls-transaction";
import { RLS_TRANSACTION_RUNNER } from "./rls-transaction";
import { ValidationRecordRepository } from "./validation-record.repository";

/** 问答持久化所需的最小请求上下文（`RequestContext` 结构兼容，不反向依赖接入层）。 */
export interface QaPersistenceContext extends RlsContext {
  requestId: string;
  userId: string;
}

export type QaOutcomeQaRecordInput = Omit<QaRecordCreate, "workspaceId" | "requestId" | "userId">;
export type QaOutcomeValidationInput = Omit<ValidationRecordCreate, "workspaceId" | "qaRecordId">;
export type QaOutcomeTraceInput = Omit<
  BizTraceCreate,
  "workspaceId" | "requestId" | "userId" | "qaRecordId"
>;
export type FailureTraceInput = QaOutcomeTraceInput;

export interface SaveQaOutcomeInput {
  qaRecord: QaOutcomeQaRecordInput;
  validationRecord: QaOutcomeValidationInput;
  trace: QaOutcomeTraceInput;
}

export interface SavedQaOutcome {
  qaRecord: QaRecordRow;
  validationRecord: ValidationRecord;
  trace: BizTrace;
}

export interface QaOutcomeLookup {
  qaRecord: QaRecordRow | null;
  validationRecord: ValidationRecord | null;
  trace: BizTrace | null;
}

const requestIdSchema = z.string().uuid();

function assertOutcomeMetadataConsistent(input: SaveQaOutcomeInput): void {
  const { qaRecord, validationRecord } = input;
  if (
    qaRecord.outcome !== validationRecord.outcome ||
    qaRecord.regeneratedCount !== validationRecord.regeneratedCount ||
    qaRecord.generationCallCount !== validationRecord.generationCallCount
  ) {
    throw new Error("qa_record and validation_record outcome metadata mismatch");
  }
}

/**
 * 问答持久化接口（T7 接入与持久化部分，供 `QaService.runQa` 注入使用）：
 * - `saveOutcome`：同一请求级 RLS 事务内写 1 条 `qa_record` + 1 条 `validation_record`（1—1）
 *   + 1 条 `biz_trace`；`workspaceId` / `requestId` / `userId` 只取自 `RequestContext`
 *   （不取自请求体 / 业务参数）；
 * - `saveFailureTrace`：模型异常 / 预检失败路径另起短事务只写失败 `biz_trace`，
 *   不写 `qa_record` / `validation_record`（不落半成品）；
 * - `findByRequestId`：按 `requestId` 回放同一请求的记录 / 校验记录 / trace（受 RLS 约束）；
 * - `listOnlineRecords`：按讲义版本列出当前 workspace 的在线问答记录（安全投影，分页）。
 */
@Injectable()
export class QaPersistenceService {
  constructor(
    @Inject(RLS_TRANSACTION_RUNNER) private readonly runner: RlsTransactionRunner,
    private readonly qaRecords: QaRecordRepository,
    private readonly validationRecords: ValidationRecordRepository,
    private readonly traces: BizTraceRepository,
  ) {}

  async saveOutcome(ctx: QaPersistenceContext, input: SaveQaOutcomeInput): Promise<SavedQaOutcome> {
    assertOutcomeMetadataConsistent(input);
    return this.runner.run(ctx, async (tx) => {
      const qaRecord = await this.qaRecords.insert(tx, {
        ...input.qaRecord,
        workspaceId: ctx.workspaceId,
        requestId: ctx.requestId,
        userId: ctx.userId,
      });
      const validationRecord = await this.validationRecords.insert(tx, {
        ...input.validationRecord,
        workspaceId: ctx.workspaceId,
        qaRecordId: qaRecord.id,
      });
      const trace = await this.traces.insert(tx, {
        ...input.trace,
        workspaceId: ctx.workspaceId,
        requestId: ctx.requestId,
        userId: ctx.userId,
        qaRecordId: qaRecord.id,
      });
      return { qaRecord, validationRecord, trace };
    });
  }

  async saveFailureTrace(ctx: QaPersistenceContext, input: FailureTraceInput): Promise<BizTrace> {
    return this.runner.run(ctx, async (tx) =>
      this.traces.insert(tx, {
        ...input,
        workspaceId: ctx.workspaceId,
        requestId: ctx.requestId,
        userId: ctx.userId,
        qaRecordId: null,
      }),
    );
  }

  async findByRequestId(ctx: QaPersistenceContext, requestId: string): Promise<QaOutcomeLookup> {
    if (!requestIdSchema.safeParse(requestId).success) {
      return { qaRecord: null, validationRecord: null, trace: null };
    }
    return this.runner.run(ctx, async (tx) => {
      const qaRecord = await this.qaRecords.findByRequestId(tx, ctx.workspaceId, requestId);
      const validationRecord =
        qaRecord === null
          ? null
          : await this.validationRecords.findByQaRecordId(tx, ctx.workspaceId, qaRecord.id);
      const trace = await this.traces.findByRequestId(tx, ctx.workspaceId, requestId);
      return { qaRecord, validationRecord, trace };
    });
  }

  async listOnlineRecords(ctx: QaPersistenceContext, query: QaRecordsQuery): Promise<QaRecord[]> {
    return this.runner.run(ctx, (tx) =>
      this.qaRecords.listOnlineRecords(tx, ctx.workspaceId, query),
    );
  }
}
