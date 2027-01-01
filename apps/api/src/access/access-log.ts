import { Logger } from "@nestjs/common";

import type { ErrorCode } from "@handout/contracts";

import {
  type HttpRequestLike,
  getRequestContext,
  getRequestId,
  getRequestStartedAt,
} from "./request-context";

export interface AccessLogInput {
  request: object;
  status: number;
  errorCode?: ErrorCode;
}

export function resolveRoute(request: object): string {
  const candidate = request as HttpRequestLike;
  const routePath = candidate.route?.path;
  if (typeof routePath === "string" && routePath.length > 0) {
    return routePath;
  }
  if (typeof candidate.path === "string" && candidate.path.length > 0) {
    return candidate.path;
  }
  return "unknown";
}

/**
 * 运行日志白名单（AC-28 / LOG-MASK）：只写 requestId、userId、route、status、latency、errorCode；
 * 不写问题 / 答案 / 片段 / 引用原文 / 提示词 / 模型原始响应 / Authorization / JWT / 密钥 / 连接串。
 */
export function writeAccessLog(logger: Logger, input: AccessLogInput): void {
  const { request, status, errorCode } = input;
  const requestId = getRequestId(request);
  const context = getRequestContext(request);
  const entry: Record<string, string | number> = {
    requestId,
    route: resolveRoute(request),
    status,
    latency: Math.max(0, Date.now() - getRequestStartedAt(request)),
  };
  if (context !== undefined) {
    entry.userId = context.userId;
  }
  if (errorCode !== undefined) {
    entry.errorCode = errorCode;
  }
  logger.log(JSON.stringify(entry));
}
