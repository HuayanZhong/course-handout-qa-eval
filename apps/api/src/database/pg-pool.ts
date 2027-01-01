import { Pool } from "pg";

export interface PgQueryResultLike {
  rows: Record<string, unknown>[];
  rowCount: number | null;
}

export interface PgClientLike {
  query(text: string, values?: unknown[]): Promise<PgQueryResultLike>;
  release(): void;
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
 */
export function createDefaultPgPoolFactory(): PgPoolFactory {
  let pool: Pool | null = null;
  return () => {
    if (pool === null) {
      const connectionString = process.env.DATABASE_URL;
      if (!connectionString) {
        throw new Error("DATABASE_URL is not configured");
      }
      pool = new Pool({ connectionString });
    }
    return pool as unknown as PgPoolLike;
  };
}
