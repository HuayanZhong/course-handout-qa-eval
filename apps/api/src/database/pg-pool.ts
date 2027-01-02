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
 * 延迟创建连接池：仅在首次实际访问数据库时读取 `DATABASE_URL`（仅在服务端运行时），
 * 使 `/health` 与无数据库用例在无连接串时可启动且不触达 DB。
 * 连接池实例的复用与关闭由 `PgRlsTransactionRunner` 负责；挂载 error listener 防空闲连接
 * 被服务端断开时触发未捕获异常导致进程退出（只记录脱敏错误类型，不记录连接串 / 原始错误消息）。
 */
export function createDefaultPgPoolFactory(): PgPoolFactory {
  return () => {
    const connectionString = process.env.DATABASE_URL;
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
