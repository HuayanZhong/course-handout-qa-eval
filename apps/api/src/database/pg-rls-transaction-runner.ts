import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";

import { PG_POOL_FACTORY, type PgPoolFactory, type PgPoolLike } from "./pg-pool";
import type { RlsContext, RlsTransaction, RlsTransactionRunner } from "./rls-transaction";

/**
 * PostgreSQL 请求级 RLS 事务上下文（Q-08 方案 C）：
 * - 每请求事务 `BEGIN` 后 `SET LOCAL role authenticated`；
 * - 以 `set_config('request.jwt.claims', <已验证 claims JSON>, true)` 注入请求级 claims
 *   （仅事务内生效，仅传已验证 JWT payload，不传原始 token）；
 * - claims 的 `workspace_ids` 在边界收敛为本次选定的单个 `workspaceId`，使 RLS 按选中
 *   workspace 强制隔离（多 workspace 身份不会在本次请求内读到他选 workspace 行）；
 * - 仓储查询同时显式带 `workspace_id = ctx.workspaceId` 过滤（纵深防御）；
 * - 回滚失败或连接异常时以 `release(true)` 销毁连接，避免把损坏 / 仍在事务中的连接放回池。
 */
@Injectable()
export class PgRlsTransactionRunner implements RlsTransactionRunner, OnModuleDestroy {
  private pool: PgPoolLike | null = null;

  constructor(@Inject(PG_POOL_FACTORY) private readonly poolFactory: PgPoolFactory) {}

  private getPool(): PgPoolLike {
    if (this.pool === null) {
      this.pool = this.poolFactory();
    }
    return this.pool;
  }

  async run<T>(ctx: RlsContext, work: (tx: RlsTransaction) => Promise<T>): Promise<T> {
    const pool = this.getPool();
    const client = await pool.connect();
    const scopedClaims = { ...ctx.claims, workspace_ids: [ctx.workspaceId] };
    let clientBroken = false;
    client.on?.("error", () => {
      clientBroken = true;
    });
    try {
      await client.query("begin; set local role authenticated");
      await client.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(scopedClaims),
      ]);
      const tx: RlsTransaction = {
        query: async (text, values) => {
          const result = await client.query(text, values === undefined ? undefined : [...values]);
          return { rows: result.rows, rowCount: result.rowCount };
        },
      };
      const result = await work(tx);
      await client.query("commit");
      return result;
    } catch (error) {
      try {
        await client.query("rollback");
      } catch {
        clientBroken = true;
      }
      throw error;
    } finally {
      if (clientBroken) {
        client.release(true);
      } else {
        client.release();
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool !== null) {
      const pool = this.pool;
      this.pool = null;
      await pool.end();
    }
  }
}
