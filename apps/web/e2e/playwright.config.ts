import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright E2E 配置（FOMA-33 计划 v2 §3.8 / AC-44）。
 *
 * - 默认不进根 `pnpm test` 门禁；由 `pnpm --filter web test:e2e` 单独运行，测试与质量按 AC-44 复跑。
 * - `webServer` 以渲染端 fixture 标志启动本机 Next.js（`NEXT_PUBLIC_HANDOUT_FIXTURE_MODE=1` +
 *   `HANDOUT_FIXTURE_MODE=1`，均仅在 E2E 进程环境显式设置，不写入 `.env` / 打包产物）。
 * - 端口优先读取 `$MULTICA_PORT` / `$E2E_PORT` 避免与本机其它服务冲突；`E2E_BASE_URL` 可指向已启动的服务。
 * - 仅 Chromium 参考视口 1280×800（REQ-FE-001 AC-02）。
 */

// Playwright 以 CommonJS 方式加载 TS 配置，故使用 __dirname（不用 import.meta）。
const e2eDir = __dirname;
const appDir = path.resolve(e2eDir, "..");
// 空字符串 / 非数字 / 越界端口一律回退默认值（避免 Number("") === 0 导致 port 0 与 baseURL 失配）。
const rawPort = process.env.MULTICA_PORT || process.env.E2E_PORT || "3100";
const parsedPort = Number(rawPort);
const port =
  Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65_536 ? parsedPort : 3100;
const externalBaseUrl = process.env.E2E_BASE_URL;
const baseURL = externalBaseUrl ?? `http://127.0.0.1:${port}`;
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: e2eDir,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: externalBaseUrl
    ? undefined
    : {
        command: `pnpm exec next dev --hostname 127.0.0.1 --port ${port}`,
        cwd: appDir,
        url: baseURL,
        reuseExistingServer: !isCI,
        timeout: 120_000,
        env: {
          NEXT_PUBLIC_HANDOUT_FIXTURE_MODE: "1",
          HANDOUT_FIXTURE_MODE: "1",
          NEXT_TELEMETRY_DISABLED: "1",
        },
      },
});
