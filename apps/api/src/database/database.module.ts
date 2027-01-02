import { Module } from "@nestjs/common";

import type { ApiRuntimeConfig } from "@handout/contracts";

import { RUNTIME_CONFIG } from "../config/runtime-config";
import { BizTraceRepository } from "./biz-trace.repository";
import { createDefaultPgPoolFactory, PG_POOL_FACTORY } from "./pg-pool";
import { PgRlsTransactionRunner } from "./pg-rls-transaction-runner";
import { QaPersistenceService } from "./qa-persistence.service";
import { QaRecordRepository } from "./qa-record.repository";
import { RetrievalRpcClient } from "./retrieval-rpc";
import { RLS_TRANSACTION_RUNNER } from "./rls-transaction";
import { ValidationRecordRepository } from "./validation-record.repository";

/**
 * 数据访问模块：三个记录仓储 + 请求级 RLS 事务上下文 + 受限检索 RPC 封装 + 问答持久化服务。
 * 连接串来自注入的运行配置（`RUNTIME_CONFIG` 可缺席：单测直接导入本模块时 optional 注入为 undefined）；
 * 连接池延迟创建（无连接串时不触达 DB，`/health` 可正常启动）。
 */
@Module({
  providers: [
    {
      provide: PG_POOL_FACTORY,
      useFactory: (config: ApiRuntimeConfig | null | undefined) =>
        createDefaultPgPoolFactory(config?.DATABASE_URL ?? null),
      inject: [{ token: RUNTIME_CONFIG, optional: true }],
    },
    PgRlsTransactionRunner,
    {
      provide: RLS_TRANSACTION_RUNNER,
      useExisting: PgRlsTransactionRunner,
    },
    QaRecordRepository,
    ValidationRecordRepository,
    BizTraceRepository,
    QaPersistenceService,
    RetrievalRpcClient,
  ],
  exports: [
    RLS_TRANSACTION_RUNNER,
    QaRecordRepository,
    ValidationRecordRepository,
    BizTraceRepository,
    QaPersistenceService,
    RetrievalRpcClient,
  ],
})
export class DatabaseModule {}
