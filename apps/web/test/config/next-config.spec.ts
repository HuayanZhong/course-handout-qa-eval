import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  SECURITY_RESPONSE_HEADERS,
  createSecurityHeaderRules,
} from "../../src/server/security-headers";

const webRoot = fileURLToPath(new URL("../..", import.meta.url));

/**
 * 安全基线断言（FOMA-33 T10 / B4）：
 * `next.config.ts` 只补非 CSP 安全响应头，**不设第二份 CSP**（CSP 唯一权威在 Electron 主进程）；
 * 同时静态断言 `next.config.ts` 确实接线该配置且未设置 `Content-Security-Policy` / `output`。
 */
describe("next.config 安全响应头（非 CSP）", () => {
  it("为全部路径补充 nosniff / no-referrer / DENY，且不含 CSP", () => {
    const rules = createSecurityHeaderRules();
    expect(rules).toHaveLength(1);
    expect(rules[0]?.source).toBe("/:path*");
    const headers = rules[0]?.headers ?? [];
    expect(headers).toEqual(SECURITY_RESPONSE_HEADERS.map((header) => ({ ...header })));
    expect(headers).toEqual([
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Frame-Options", value: "DENY" },
    ]);
    expect(
      headers.some((header) => header.key.toLowerCase().includes("content-security-policy")),
    ).toBe(false);
  });

  it("next.config.ts 接线安全头且不设置第二份 CSP / output", () => {
    const source = fs.readFileSync(path.join(webRoot, "next.config.ts"), "utf8");
    expect(source).toContain("createSecurityHeaderRules");
    expect(source).toContain("poweredByHeader: false");
    expect(source).toContain("reactStrictMode: true");
    expect(source).not.toContain("Content-Security-Policy");
    expect(source).not.toMatch(/^\s*output\s*:/m);
  });
});
