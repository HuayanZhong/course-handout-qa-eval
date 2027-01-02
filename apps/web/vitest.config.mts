import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * Vitest 配置（FOMA-33 T2 测试基建）：
 * - 默认 Node 环境；组件 / 适配层 DOM 测试在文件顶部用 `// @vitest-environment jsdom` 显式启用
 *   **唯一 DOM 环境 jsdom**（不引入 happy-dom / 其他 DOM 实现）；
 * - `oxc.jsx = "react-jsx"` 使 `.tsx` 测试使用 React 19 自动 JSX 运行时（覆盖 tsconfig 的 `jsx: preserve`），
 *   无需额外 Vite React 插件；
 * - `@/` 别名对齐 `tsconfig.base.json#paths`（`apps/web/src`）；
 * - `e2e/**` 由 Playwright 运行（`pnpm --filter web test:e2e`），不进根 `pnpm test` 门禁（计划 v2 §3.8 / AC-44）。
 */
export default defineConfig({
  oxc: {
    jsx: "react-jsx",
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    environmentOptions: {
      jsdom: {
        url: "http://localhost:3000",
      },
    },
    include: ["src/**/*.{test,spec}.{ts,tsx}", "test/**/*.{test,spec}.{ts,tsx}"],
    exclude: ["node_modules/**", ".next/**", "e2e/**"],
    setupFiles: ["./test/support/setup.ts"],
    clearMocks: true,
    restoreMocks: true,
  },
});
