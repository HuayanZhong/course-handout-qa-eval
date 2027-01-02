/**
 * 非 CSP 安全响应头（FOMA-33 计划 v2 §3.7 / B4）。
 *
 * CSP 的唯一权威在 `apps/desktop/src/main/index.ts`（主进程 `onHeadersReceived`），本机 BFF 的
 * `next.config.ts` **不设第二份 CSP**，只补以下非 CSP 头，避免双策略取交集导致页面无法渲染 / hydration。
 */
export const SECURITY_RESPONSE_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Frame-Options", value: "DENY" },
] as const;

export type SecurityResponseHeader = (typeof SECURITY_RESPONSE_HEADERS)[number];

export interface SecurityHeaderRule {
  source: string;
  headers: Array<{ key: string; value: string }>;
}

/** 生成 next.config `headers()` 的规则（全部路径补非 CSP 安全头）。 */
export function createSecurityHeaderRules(): SecurityHeaderRule[] {
  return [
    {
      source: "/:path*",
      headers: SECURITY_RESPONSE_HEADERS.map((header) => ({
        key: header.key,
        value: header.value,
      })),
    },
  ];
}
