/**
 * 请求 / 链路标识生成（BFF 错误响应必带 `requestId`；日志脱敏元数据只引用该标识）。
 * 使用运行时 Web Crypto（Node 26 / 浏览器均内置），不引入额外依赖，不带任何业务信息。
 */
export function createRequestId(): string {
  return globalThis.crypto.randomUUID();
}
