import { defineConfig } from "vitest/config";

/**
 * Vitest 最小配置（FOMA-33 T2 测试基建）：
 * - `e2e/**` 由 Playwright 运行（`pnpm --filter web test:e2e`），不进根 `pnpm test` 门禁（计划 v2 §3.8 / AC-44）；
 * - 现有单测沿用 Node 环境；组件测试的 jsdom 唯一 DOM 环境与 setup 由 T2 牵头按需补充。
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.{test,spec}.{ts,tsx}", "test/**/*.{test,spec}.{ts,tsx}"],
    exclude: ["node_modules/**", ".next/**", "e2e/**"],
  },
});
