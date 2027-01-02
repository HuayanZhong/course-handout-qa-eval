import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * BFF 路由静态约定断言（FOMA-33 计划 v2 §3.7 / T10）：
 * - `src/app/api/**` 全部 Route Handler 设 `runtime = "nodejs"`、`dynamic = "force-dynamic"`；
 * - BFF 域不 import `components/`、`features/`、`adapters/`、`app/` 页面（与 dependency-cruiser 规则互补）；
 * - 路由文件只导出 HTTP 方法处理函数（不导出额外命名值）。
 */
const webRoot = fileURLToPath(new URL("../..", import.meta.url));
const apiRoot = path.join(webRoot, "src", "app", "api");

function listRouteFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listRouteFiles(fullPath));
    } else if (entry.isFile() && entry.name === "route.ts") {
      files.push(fullPath);
    }
  }
  return files.toSorted();
}

const routeFiles = listRouteFiles(apiRoot);

describe("BFF Route Handler 静态约定", () => {
  it("覆盖全部约定的同源 BFF 路由", () => {
    const relativePaths = routeFiles.map((file) => {
      return path.relative(apiRoot, file).replaceAll(path.sep, "/");
    });
    expect(relativePaths).toEqual(
      expect.arrayContaining([
        "health/route.ts",
        "auth/session/route.ts",
        "auth/login/route.ts",
        "auth/logout/route.ts",
        "qa/ask/route.ts",
        "qa/records/route.ts",
        "evaluation/batches/route.ts",
        "evaluation/batches/events/route.ts",
        "evaluation/options/route.ts",
        "reports/[batchId]/route.ts",
        "reports/[batchId]/dimensions/route.ts",
        "reports/[batchId]/error-types/route.ts",
        "reports/[batchId]/items/route.ts",
        "reports/[batchId]/exports/route.ts",
        "reports/[batchId]/exports/[exportId]/route.ts",
        "knowledge-base/status/route.ts",
      ]),
    );
  });

  it("全部设置 runtime='nodejs'、dynamic='force-dynamic' 且至少导出一个 HTTP 方法", () => {
    expect(routeFiles.length).toBeGreaterThan(0);
    for (const file of routeFiles) {
      const content = fs.readFileSync(file, "utf8");
      const label = path.relative(webRoot, file);
      expect(content, `${label} 缺少 runtime = "nodejs"`).toContain(
        'export const runtime = "nodejs";',
      );
      expect(content, `${label} 缺少 dynamic = "force-dynamic"`).toContain(
        'export const dynamic = "force-dynamic";',
      );
      expect(
        /export (async )?function (GET|POST)\(/.test(content),
        `${label} 未导出 GET / POST 处理函数`,
      ).toBe(true);
      expect(content, `${label} 不得定义 middleware/proxy`).not.toMatch(
        /export (async )?function (middleware|proxy)/,
      );
    }
  });

  it("BFF 域不 import 渲染端目录（components / features / adapters / app 页面）", () => {
    const forbiddenImport =
      /from\s+["'](?:@\/(?:components|features|adapters)\/|\.\.\/(?:components|features|adapters)\/|\.\.\/\.\.\/)/;
    for (const file of routeFiles) {
      const content = fs.readFileSync(file, "utf8");
      const label = path.relative(webRoot, file);
      expect(content, `${label} 出现跨域导入`).not.toMatch(forbiddenImport);
      expect(content, `${label} 不得直接访问 window.desktopAPI`).not.toContain("desktopAPI");
      expect(content, `${label} 不得直接调用 EventSource`).not.toContain("new EventSource");
    }
  });
});
