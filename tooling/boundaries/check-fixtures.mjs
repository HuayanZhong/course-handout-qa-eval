#!/usr/bin/env node
/**
 * 边界检查正反例自检壳（只做 fixture 断言，不是自研检查器）。
 *
 * 把 `__fixtures__/` 复制到临时目录组成一个镜像 monorepo（`apps/`、`packages/`、`eval/`），
 * 并把 `stubs/` 按 pnpm 虚拟存储布局挂载为 `node_modules/`（实体位于
 * `node_modules/.pnpm/<pkg>@0.0.0/node_modules/<pkg>/`，`node_modules/<pkg>` 为 junction /
 * 符号链接，与真实 pnpm 解析结果一致），以仓库根 `.dependency-cruiser.cjs` 真实运行
 * dependency-cruiser，断言：
 * - 所有正例文件（允许边）零违规；
 * - 每条禁止边至少 1 个反例触发预期规则，且配置中的每条规则都被反例触发；
 * - 循环依赖（含 type-only 循环）按 §3-11-no-circular 报错；
 * - `@handout/*` workspace 解析落到 `src` 而非 `dist`，`@/` 别名解析正确；
 * - npm 依赖解析到 pnpm 虚拟存储路径且被 `node_modules/<pkg>/` 路径规则正确识别。
 *
 * 自检不进 tsconfig / typecheck / build（tooling 非 workspace 包、不进各包 tsconfig），
 * 也不进日常 `pnpm lint:boundaries` 扫描范围。
 */

import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../..");
const fixturesDir = path.join(scriptDir, "__fixtures__");
const configPath = path.join(repoRoot, ".dependency-cruiser.cjs");
const expectations = JSON.parse(readFileSync(path.join(scriptDir, "expectations.json"), "utf8"));
const config = createRequire(import.meta.url)(configPath);

const depcruiseEntry = fileURLToPath(import.meta.resolve("dependency-cruiser"));
const depcruiseBin = path.resolve(path.dirname(depcruiseEntry), "../../bin/dependency-cruiser.mjs");

const SOURCE_ROOTS = ["apps/", "packages/", "eval/"];
const isFixtureSource = (source) =>
  SOURCE_ROOTS.some((root) => source.startsWith(root)) && !source.includes("/node_modules/");

function runDepcruise(cwd) {
  const args = [
    depcruiseBin,
    "apps",
    "packages",
    "eval",
    "--config",
    configPath,
    "--output-type",
    "json",
    "--output-to",
    "-",
  ];
  try {
    const stdout = execFileSync(process.execPath, args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return JSON.parse(stdout);
  } catch (error) {
    // dependency-cruiser：2 = 存在 error 级违规，输出仍是完整 JSON；1 = 配置 / 运行错误。
    if (error.status === 2 && typeof error.stdout === "string" && error.stdout.trim() !== "") {
      return JSON.parse(error.stdout);
    }
    throw new Error(
      `dependency-cruiser 非预期退出（status=${String(error.status)}）：${String(error.stderr ?? error.message)}`,
    );
  }
}

/** 把 stubs/ 按 pnpm 虚拟存储布局（.pnpm/<pkg>@<ver>/node_modules/<pkg>）挂载为 node_modules。 */
function materializePnpmNodeModules(stubsDir, nodeModulesDir) {
  const linkType = process.platform === "win32" ? "junction" : "dir";
  const pnpmStoreDir = path.join(nodeModulesDir, ".pnpm");
  const packages = [];
  for (const entry of readdirSync(stubsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const entryPath = path.join(stubsDir, entry.name);
    if (entry.name.startsWith("@")) {
      for (const scopedEntry of readdirSync(entryPath, { withFileTypes: true })) {
        if (!scopedEntry.isDirectory()) {
          continue;
        }
        packages.push({
          name: `${entry.name}/${scopedEntry.name}`,
          sourceDir: path.join(entryPath, scopedEntry.name),
        });
      }
    } else {
      packages.push({ name: entry.name, sourceDir: entryPath });
    }
  }

  for (const { name, sourceDir } of packages) {
    const segments = name.split("/");
    const storeDir = path.join(
      pnpmStoreDir,
      `${segments.join("+")}@0.0.0`,
      "node_modules",
      ...segments,
    );
    cpSync(sourceDir, storeDir, { recursive: true });
    const linkPath = path.join(nodeModulesDir, ...segments);
    mkdirSync(path.dirname(linkPath), { recursive: true });
    symlinkSync(storeDir, linkPath, linkType);
  }
}

const tempDir = mkdtempSync(path.join(tmpdir(), "handout-boundaries-fixtures-"));
try {
  cpSync(path.join(fixturesDir, "tsconfig.base.json"), path.join(tempDir, "tsconfig.base.json"));
  cpSync(path.join(fixturesDir, "package.json"), path.join(tempDir, "package.json"));
  for (const dir of ["apps", "packages", "eval"]) {
    cpSync(path.join(fixturesDir, dir), path.join(tempDir, dir), { recursive: true });
  }
  materializePnpmNodeModules(path.join(fixturesDir, "stubs"), path.join(tempDir, "node_modules"));

  const result = runDepcruise(tempDir);
  const violations = result.summary.violations;
  const rulesByFrom = new Map();
  for (const violation of violations) {
    if (!rulesByFrom.has(violation.from)) {
      rulesByFrom.set(violation.from, new Set());
    }
    rulesByFrom.get(violation.from).add(violation.rule.name);
  }

  const failures = [];
  const expectedViolations = expectations.violations;

  // 1) 反例：预期规则集合必须与实际触发的规则集合完全一致（漏触发 / 多触发都失败）。
  for (const [from, expectedRules] of Object.entries(expectedViolations)) {
    const actualRules = rulesByFrom.get(from) ?? new Set();
    const expectedSet = new Set(expectedRules);
    for (const ruleName of expectedSet) {
      if (!actualRules.has(ruleName)) {
        failures.push(
          `反例 ${from} 未触发预期规则 ${ruleName}（实际：${[...actualRules].join(", ") || "无违规"}）`,
        );
      }
    }
    for (const ruleName of actualRules) {
      if (!expectedSet.has(ruleName)) {
        failures.push(
          `反例 ${from} 触发了未登记的规则 ${ruleName}（请确认规则是否过宽并更新期望）`,
        );
      }
    }
  }

  // 2) 正例：未列入反例清单的 fixture 源码必须零违规。
  const positiveFiles = result.modules
    .map((module) => module.source)
    .filter((source) => isFixtureSource(source))
    .filter((source) => !Object.hasOwn(expectedViolations, source))
    .sort();
  for (const source of positiveFiles) {
    const actualRules = rulesByFrom.get(source);
    if (actualRules && actualRules.size > 0) {
      failures.push(`正例 ${source} 不应有违规，实际触发：${[...actualRules].join(", ")}`);
    }
  }
  if (positiveFiles.length === 0) {
    failures.push("未发现任何正例 fixture 文件");
  }

  // 3) 配置里的每条规则都必须有反例触发（防规则新增后漏 fixture）。
  const triggeredRules = new Set(violations.map((violation) => violation.rule.name));
  for (const rule of config.forbidden) {
    if (!triggeredRules.has(rule.name)) {
      failures.push(`规则 ${rule.name} 未被任何反例 fixture 触发`);
    }
  }
  if (violations.some((violation) => violation.rule.severity !== "error")) {
    failures.push("存在非 error 级别的 fixture 违规，规则 severity 应统一为 error");
  }

  // 4) 循环依赖：正反例覆盖包内普通循环与 type-only 循环。
  for (const cyclePair of expectations.cycles) {
    const found = violations.some(
      (violation) =>
        violation.rule.name === "§3-11-no-circular" &&
        Array.isArray(violation.cycle) &&
        cyclePair.every((file) => violation.cycle.some((entry) => entry.name === file)),
    );
    if (!found) {
      failures.push(`循环依赖 fixture 未按 §3-11-no-circular 报错：${cyclePair.join(" <-> ")}`);
    }
  }

  // 5) workspace / `@/` 别名解析目标（`@handout/*` 必须落到 `src`，不得落到 `dist`）。
  const dependenciesBySource = new Map(
    result.modules.map((module) => [module.source, module.dependencies ?? []]),
  );
  for (const expectation of expectations.expectedResolutions) {
    const dependencies = dependenciesBySource.get(expectation.from) ?? [];
    const dependency = dependencies.find((item) => item.module === expectation.module);
    if (!dependency) {
      failures.push(`解析断言失败：${expectation.from} 缺少导入 ${expectation.module}`);
    } else if (dependency.resolved !== expectation.resolved) {
      failures.push(
        `解析断言失败：${expectation.from} 的 ${expectation.module} 解析为 ${dependency.resolved}，期望 ${expectation.resolved}`,
      );
    } else if (dependency.resolved.includes("/dist/")) {
      failures.push(`解析断言失败：${expectation.from} 的 ${expectation.module} 落到了 dist 产物`);
    }
  }

  if (failures.length > 0) {
    console.error(`✖ 边界检查 fixture 自检失败（${failures.length} 项）：`);
    for (const failure of failures) {
      console.error(`  - ${failure}`);
    }
    process.exitCode = 1;
  } else {
    console.log(
      `✔ 边界检查 fixture 自检通过：${positiveFiles.length} 个正例零违规，` +
        `${Object.keys(expectedViolations).length} 个反例文件触发 ${triggeredRules.size}/${config.forbidden.length} 条规则，` +
        `${expectations.cycles.length} 组循环依赖、${expectations.expectedResolutions.length} 条解析断言通过`,
    );
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
