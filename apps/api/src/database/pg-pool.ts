import { Logger } from "@nestjs/common";
import { Pool } from "pg";

export interface PgQueryResultLike {
  rows: Record<string, unknown>[];
  rowCount: number | null;
}

export interface PgClientLike {
  query(text: string, values?: unknown[]): Promise<PgQueryResultLike>;
  on?(event: "error", listener: (error: Error) => void): unknown;
  release(err?: Error | boolean): void;
}

export interface PgPoolLike {
  connect(): Promise<PgClientLike>;
  end(): Promise<void>;
}

export type PgPoolFactory = () => PgPoolLike;

export const PG_POOL_FACTORY = Symbol("PG_POOL_FACTORY");

/**
 * 延迟创建连接池：连接串由调用方（`DatabaseModule` 注入的运行配置）传入，本函数不读 `process.env`；
 * 仅在首次实际访问数据库时创建 `Pool`，使 `/health` 与无数据库用例在无连接串时可启动且不触达 DB。
 * 未提供连接串时调用工厂抛「DATABASE_URL is not configured」（保留延迟创建 + 显式失败语义）。
 * 连接池实例的复用与关闭由 `PgRlsTransactionRunner` 负责；挂载 error listener 防空闲连接
 * 被服务端断开时触发未捕获异常导致进程退出（只记录脱敏错误类型，不记录连接串 / 原始错误消息）。
 */
export function createDefaultPgPoolFactory(connectionString?: string | null): PgPoolFactory {
  return () => {
    if (!connectionString) {
      throw new Error("DATABASE_URL is not configured");
    }
    const pool = new Pool({ connectionString });
    const logger = new Logger("DatabasePool");
    pool.on("error", (error: Error) => {
      logger.error(JSON.stringify({ event: "pg_pool_error", errorName: error.name }));
    });
    return pool as unknown as PgPoolLike;
  };
}
