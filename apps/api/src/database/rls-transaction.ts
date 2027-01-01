import type { RequestContext } from "../access/request-context";

export type RowData = Record<string, unknown>;

export interface QueryResultLike<T extends RowData = RowData> {
  rows: T[];
  rowCount: number | null;
}

/** 请求级 RLS 事务内可用的最小查询接口（由 `RlsTransactionRunner` 提供）。 */
export interface RlsTransaction {
  query(text: string, values?: readonly unknown[]): Promise<QueryResultLike>;
}

/** 每请求事务：`SET LOCAL role authenticated` + `request.jwt.claims`，结束提交或回滚。 */
export interface RlsTransactionRunner {
  run<T>(ctx: RequestContext, work: (tx: RlsTransaction) => Promise<T>): Promise<T>;
}

export const RLS_TRANSACTION_RUNNER = Symbol("RLS_TRANSACTION_RUNNER");
