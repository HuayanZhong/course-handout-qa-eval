/**
 * BFF 脱敏日志（FOMA-33 计划 v2 §3.7 / AC-42）。
 *
 * 只记录白名单元数据：`requestId` / HTTP 方法 / 路由模板（不含查询值）/ 状态码 / 耗时 / 错误码。
 * 绝不记录：请求体（问题正文）、讲义正文、回答正文、Authorization / Cookie / token / 密钥、本地绝对路径。
 */
export interface BffLogEntry {
  requestId: string;
  method: string;
  route: string;
  status: number;
  durationMs: number;
  errorCode?: string;
}

export interface BffLogRecord {
  event: "bff.request";
  requestId: string;
  method: string;
  route: string;
  status: number;
  durationMs: number;
  errorCode?: string;
}

export function formatBffLogRecord(entry: BffLogEntry): BffLogRecord {
  return {
    event: "bff.request",
    requestId: entry.requestId,
    method: entry.method,
    route: entry.route,
    status: entry.status,
    durationMs: entry.durationMs,
    ...(entry.errorCode === undefined ? {} : { errorCode: entry.errorCode }),
  };
}

export function logBffRequest(entry: BffLogEntry): void {
  const line = JSON.stringify(formatBffLogRecord(entry));
  if (entry.status >= 500) {
    console.error(line);
  } else if (entry.status >= 400) {
    console.warn(line);
  } else {
    console.info(line);
  }
}
