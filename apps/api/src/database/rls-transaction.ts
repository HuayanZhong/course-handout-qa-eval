export type RowData = Record<string, unknown>;

export interface QueryResultLike {
  rows: RowData[];
  rowCount: number | null;
}

/** 请求级 RLS 事务所需的最小上下文（不依赖接入层类型）。 */
export interface RlsContext {
  /** 本次请求选定的 workspace；事务内 RLS claims 收敛为该单值。 */
  workspaceId: string;
  /** 已验证的 JWT claims（不含原始 token）。 */
  claims: Record<string, unknown>;
}

/** 请求级 RLS 事务内可用的最小查询接口（由 `RlsTransactionRunner` 提供）。 */
export interface RlsTransaction {
  query(text: string, values?: readonly unknown[]): Promise<QueryResultLike>;
}

/** 每请求事务：`SET LOCAL role authenticated` + `request.jwt.claims`，结束提交或回滚。 */
export interface RlsTransactionRunner {
  run<T>(ctx: RlsContext, work: (tx: RlsTransaction) => Promise<T>): Promise<T>;
}

export const RLS_TRANSACTION_RUNNER = Symbol("RLS_TRANSACTION_RUNNER");
