/**
 * 包边界检查配置（唯一实现：dependency-cruiser）。
 *
 * 规则与 `docs/conventions.md` §3「依赖方向（apps → packages 单向不循环）」定稿一一对应，
 * 规则名 `§3-...` 标明来源条目；允许清单归运维维护。允许边 / 包依赖图属高风险路径：
 * 增删允许边须先经架构师确认，并同步 `docs/conventions.md` §3 与 `docs/code-map.md`。
 *
 * 实现说明（与 FOMA-16 / FOMA-25 定稿的技术要点对齐）：
 * - `tsPreCompilationDeps: true`：`import type` / `export type ... from` 计入依赖边与循环依赖。
 * - dependency-cruiser 18.9.1 的 rule `to` 限制字段不支持 `module`（配置 schema 会拒绝），
 *   因此 npm 模块禁用边统一用 `to.path` 匹配解析后的 node_modules 路径：同时覆盖平铺
 *   `node_modules/<pkg>/...` 与 pnpm 虚拟存储 `node_modules/.pnpm/<pkg>@<ver>/node_modules/<pkg>/...`；
 *   未解析的 bare specifier 由 `§3-11-no-unresolvable` 拦截（error）。
 * - 「仅 X」类规则（contracts 仅 zod、deterministic 仅 contracts）把 `from.path` 限定到
 *   `src/**`，测试目录（`test/**`）不在规则范围内，避免 `vitest` / `@types/*` 误报；
 *   `src/**` 内则把 `npm-dev` 一并计入，防止把禁用依赖挪到 devDependencies 绕过。
 * - 模型 SDK 名单集中在 `MODEL_SDKS`，新增 SDK 时在列表中维护。
 * - 依赖边路径分两类：workspace 包经根 `tsconfig.base.json#paths` 解析到 `packages/<pkg>/src`
 *   （`@/` 别名解析到 `apps/web/src`）；本地未解析导入由 `§3-11-no-unresolvable` 拦截，
 *   防 tsconfig `paths` / 别名失效导致漏检。
 * - 仅统计源码 import 边；密钥 / 运行期出域、模型调用面、deterministic 纯净性、SQL / RLS
 *   等能力边界见 `docs/conventions.md` §3 注记，由人工评审与高风险路径复核覆盖。
 */

/**
 * 所有 npm 依赖类型（含 devDependencies 与未在 package.json 声明的 node_modules 依赖）。
 * 「仅 X」类规则已把 `from.path` 限定到 `src/**`，`npm-dev` 不会造成测试误报，
 * 同时防止把禁用依赖挪到 devDependencies 绕过。
 */
const NPM_DEP_TYPES = [
  "npm",
  "npm-dev",
  "npm-optional",
  "npm-peer",
  "npm-bundled",
  "npm-no-pkg",
  "npm-unknown",
];

/** 模型 SDK 名单（集中维护；新增 SDK 同步更新此处）。 */
const MODEL_SDKS = ["langchain", "@langchain/*", "openai", "@ai-sdk/*"];

/** 解析库（仅 apps/desktop/src/main/parse/**）。 */
const PARSE_LIBS = ["pdfjs-dist", "mammoth", "officeparser"];

/** apps/api 仅 src/database/** + src/access/** 可用的数据访问依赖。 */
const API_DB_DEPS = ["@supabase/supabase-js", "@mikro-orm/*", "pg"];

/** apps/api 全域禁止的 Web / 客户端依赖。 */
const API_FORBIDDEN_WEB_DEPS = ["next", "react", "react-dom", "electron", "@supabase/ssr"];

/** DB 客户端（apps/web 全域、eval/ 全域禁止）。 */
const DB_CLIENTS = ["pg", "postgres", "mikroorm", "@mikro-orm/*"];

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 把包名 / 通配符（`@scope/*`）转为正则片段。 */
const specPattern = (spec) => escapeRegExp(spec).replace(/\\\*/g, "[^/]+");

/**
 * 匹配 node_modules 中指定 npm 包的解析路径。
 * pnpm 虚拟存储的解析路径形如 `node_modules/.pnpm/<pkg>@<ver>/node_modules/<pkg>/...`，
 * 其中后段必定包含未编码的 `node_modules/<pkg>/`，故无需显式匹配 `.pnpm` 前缀，
 * 同时兼容平铺 `node_modules/<pkg>/...` 与嵌套 `.../node_modules/<pkg>/...`。
 */
const npmPackagePath = (specs) =>
  `(?:^|/)node_modules/(?:${specs.map(specPattern).join("|")})(?=/|$)`;

const NODE_MODULES_PATH = "(?:^|/)node_modules/";

const WEB_SRC = "^apps/web/src/";
/** BFF / 服务端域：src/app/api/** + src/server/** + src/middleware.ts。 */
const WEB_BFF = "^(?:apps/web/src/app/api/|apps/web/src/server/|apps/web/src/middleware\\.ts$)";
const WEB_RENDERER = { path: WEB_SRC, pathNot: WEB_BFF };

/** 各 workspace 包的公共出口（`src/index.ts` 与 `package.json#exports` 显式声明的子路径）。 */
const PACKAGE_PUBLIC_ENTRIES =
  "^(?:packages/contracts/src/index\\.ts|packages/contracts/src/ipc/index\\.ts|packages/deterministic/src/index\\.ts)$";

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: {
      path: ["(^|/)(dist|build|out|\\.next|coverage|\\.turbo)(/|$)", "^tooling/", "^supabase/"],
    },
    tsConfig: { fileName: "tsconfig.base.json" },
    tsPreCompilationDeps: true,
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
  forbidden: [
    // ---- §3 禁止边 1：packages/* → apps/*（任何反向依赖） ----
    {
      name: "§3-1-packages-to-apps",
      comment: "packages/* 不得依赖 apps/*（apps → packages 单向）。",
      severity: "error",
      from: { path: "^packages/" },
      to: { path: "^apps/" },
    },

    // ---- §3 禁止边 2：apps 间源码互引 ----
    {
      name: "§3-2-cross-app-imports",
      comment: "apps 之间禁止源码互引（web↔desktop、web↔api、desktop↔api）。",
      severity: "error",
      from: { path: "^apps/([^/]+)/" },
      to: { path: "^apps/(?!$1/)" },
    },

    // ---- §3 禁止边 3：apps/web → @handout/deterministic（渲染端与 BFF 均禁） ----
    {
      name: "§3-3-web-no-deterministic",
      comment: "apps/web（渲染端与 BFF）不得依赖 @handout/deterministic。",
      severity: "error",
      from: { path: "^apps/web/" },
      to: { path: "^packages/deterministic/" },
    },

    // ---- §3 禁止边 4：apps/web 渲染端域 ↔ BFF / 服务端域 ----
    {
      name: "§3-4-web-renderer-no-bff",
      comment:
        "apps/web 渲染端域不得 import BFF / 服务端域（src/app/api/**、src/server/**、src/middleware.ts）。",
      severity: "error",
      from: WEB_RENDERER,
      to: { path: WEB_BFF },
    },
    {
      name: "§3-4-web-bff-no-renderer-dirs",
      comment:
        "apps/web BFF 域不得 import components/、features/、app/ 页面与 adapters/（仅 @handout/contracts + 服务端 npm 库）。",
      severity: "error",
      from: { path: WEB_BFF },
      to: {
        path: "^(?:apps/web/src/(?:components|features|adapters)/|apps/web/src/app/)",
        pathNot: "^apps/web/src/app/api/",
      },
    },

    // ---- §3 禁止边 5：apps/web 的 Node 内置 / @supabase/* / electron / 模型 SDK ----
    {
      name: "§3-5-web-renderer-no-node-builtins",
      comment: "Node 内置模块只允许出现在 apps/web BFF 域；渲染端域禁止。",
      severity: "error",
      from: WEB_RENDERER,
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "§3-5-web-renderer-no-supabase",
      comment: "@supabase/* 只允许出现在 apps/web BFF 域；渲染端域禁止。",
      severity: "error",
      from: WEB_RENDERER,
      to: { path: npmPackagePath(["@supabase/*"]), dependencyTypes: NPM_DEP_TYPES },
    },
    {
      name: "§3-5-web-no-electron",
      comment: "electron 在 apps/web 全域禁止。",
      severity: "error",
      from: { path: "^apps/web/" },
      to: { path: npmPackagePath(["electron"]), dependencyTypes: NPM_DEP_TYPES },
    },
    {
      name: "§3-5-web-no-model-sdk",
      comment: "模型 SDK 在 apps/web 全域禁止（渲染端与 BFF 均不做模型调用）。",
      severity: "error",
      from: { path: "^apps/web/" },
      to: { path: npmPackagePath(MODEL_SDKS), dependencyTypes: NPM_DEP_TYPES },
    },

    // ---- §3 禁止边 6：apps/web BFF 域 → PostgreSQL / Storage 直连 ----
    {
      name: "§3-6-web-no-db-clients",
      comment:
        "apps/web 全域（含 BFF）禁止直连 PostgreSQL 的数据库客户端；BFF 只经 NestJS HTTPS REST API。",
      severity: "error",
      from: { path: "^apps/web/" },
      to: { path: npmPackagePath(DB_CLIENTS), dependencyTypes: NPM_DEP_TYPES },
    },

    // ---- §3 禁止边 7：apps/desktop 依赖收紧 ----
    {
      name: "§3-7-desktop-no-supabase",
      comment: "apps/desktop 不得直连任何 Supabase 服务（@supabase/*）。",
      severity: "error",
      from: { path: "^apps/desktop/" },
      to: { path: npmPackagePath(["@supabase/*"]), dependencyTypes: NPM_DEP_TYPES },
    },
    {
      name: "§3-7-desktop-no-model-sdk",
      comment: "apps/desktop 不做模型调用，不得依赖模型 SDK。",
      severity: "error",
      from: { path: "^apps/desktop/" },
      to: { path: npmPackagePath(MODEL_SDKS), dependencyTypes: NPM_DEP_TYPES },
    },
    {
      name: "§3-7-desktop-preload-only-contracts",
      comment:
        "apps/desktop/src/preload/** 仅允许 @handout/contracts（不得引 @handout/deterministic 及其他共享包）。",
      severity: "error",
      from: { path: "^apps/desktop/src/preload/" },
      to: { path: "^packages/", pathNot: "^packages/contracts/" },
    },
    {
      name: "§3-7-desktop-preload-only-electron-npm",
      comment: "apps/desktop/src/preload/** 的 npm 依赖仅允许 Electron 运行时模块 electron。",
      severity: "error",
      from: { path: "^apps/desktop/src/preload/" },
      to: {
        path: NODE_MODULES_PATH,
        pathNot: npmPackagePath(["electron"]),
        dependencyTypes: NPM_DEP_TYPES,
      },
    },
    {
      name: "§3-7-desktop-preload-no-node-builtins",
      comment:
        "apps/desktop/src/preload/** 不直接使用 Node 内置模块（sandbox 下仅经 @handout/contracts 与 electron）。",
      severity: "error",
      from: { path: "^apps/desktop/src/preload/" },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "§3-7-desktop-deterministic-only-main",
      comment:
        "@handout/deterministic 仅允许在 apps/desktop/src/main/** 使用（preload 等目录禁止）。",
      severity: "error",
      from: { path: "^apps/desktop/", pathNot: "^apps/desktop/src/main/" },
      to: { path: "^packages/deterministic/" },
    },
    {
      name: "§3-7-desktop-parse-libs-only-parse-dir",
      comment:
        "解析库 pdfjs-dist / mammoth / officeparser 仅允许在 apps/desktop/src/main/parse/** 使用。",
      severity: "error",
      from: { path: "^apps/desktop/", pathNot: "^apps/desktop/src/main/parse/" },
      to: { path: npmPackagePath(PARSE_LIBS), dependencyTypes: NPM_DEP_TYPES },
    },

    // ---- §3 禁止边 8：apps/api 依赖收紧 ----
    {
      name: "§3-8-api-model-sdk-only-model-dir",
      comment: "模型 SDK 仅允许在 apps/api/src/model/** 使用（模型适配层是唯一模型调用处）。",
      severity: "error",
      from: { path: "^apps/api/", pathNot: "^apps/api/src/model/" },
      to: { path: npmPackagePath(MODEL_SDKS), dependencyTypes: NPM_DEP_TYPES },
    },
    {
      name: "§3-8-api-db-deps-only-database-access",
      comment:
        "@supabase/supabase-js、@mikro-orm/*、pg 仅允许在 apps/api/src/database/** + src/access/** 使用。",
      severity: "error",
      from: { path: "^apps/api/", pathNot: "^(?:apps/api/src/database/|apps/api/src/access/)" },
      to: { path: npmPackagePath(API_DB_DEPS), dependencyTypes: NPM_DEP_TYPES },
    },
    {
      name: "§3-8-api-forbidden-web-deps",
      comment: "next、react、electron、@supabase/ssr 在 apps/api 全域禁止。",
      severity: "error",
      from: { path: "^apps/api/" },
      to: { path: npmPackagePath(API_FORBIDDEN_WEB_DEPS), dependencyTypes: NPM_DEP_TYPES },
    },

    // ---- §3 禁止边 9：eval/ 依赖收紧 ----
    {
      name: "§3-9-eval-no-apps-source",
      comment: "eval/ 禁止 import apps/* 源码（走 HTTP 调 apps/api）。",
      severity: "error",
      from: { path: "^eval/" },
      to: { path: "^apps/" },
    },
    {
      name: "§3-9-eval-no-db-clients",
      comment: "eval/ 禁止数据库客户端（pg / postgres / mikroorm / @mikro-orm/*）。",
      severity: "error",
      from: { path: "^eval/" },
      to: { path: npmPackagePath(DB_CLIENTS), dependencyTypes: NPM_DEP_TYPES },
    },
    {
      name: "§3-9-eval-no-model-sdk",
      comment: "eval/ 禁止模型 SDK（走 HTTP 调 apps/api 的模型适配层）。",
      severity: "error",
      from: { path: "^eval/" },
      to: { path: npmPackagePath(MODEL_SDKS), dependencyTypes: NPM_DEP_TYPES },
    },

    // ---- §3 禁止边 10 + 允许边表：packages/contracts 与 packages/deterministic ----
    {
      name: "§3-10-contracts-no-workspace-deps",
      comment: "packages/contracts 不依赖任何 workspace 包（仅 zod）。",
      severity: "error",
      from: { path: "^packages/contracts/src/" },
      to: { path: "^packages/", pathNot: "^packages/contracts/" },
    },
    {
      name: "§3-table-contracts-only-zod",
      comment: "packages/contracts/src/** 的 npm 依赖仅允许 zod。",
      severity: "error",
      from: { path: "^packages/contracts/src/" },
      to: {
        path: NODE_MODULES_PATH,
        pathNot: npmPackagePath(["zod"]),
        dependencyTypes: NPM_DEP_TYPES,
      },
    },
    {
      name: "§3-table-contracts-no-node-builtins",
      comment:
        "packages/contracts 不 import Node 内置模块（环境无关：可被渲染进程、preload、服务端与 eval 引用）。",
      severity: "error",
      from: { path: "^packages/contracts/src/" },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "§3-10-deterministic-workspace-only-contracts",
      comment:
        "packages/deterministic 只允许依赖 @handout/contracts（及包内模块）；其他 workspace 包禁止。",
      severity: "error",
      from: { path: "^packages/deterministic/src/" },
      to: { path: "^packages/", pathNot: "^packages/(?:contracts|deterministic)/" },
    },
    {
      name: "§3-table-deterministic-only-contracts",
      comment:
        "packages/deterministic/src/** 禁止任何 npm 依赖（纯函数、无 I/O、无模型 / Nest / Electron / React / Supabase）。",
      severity: "error",
      from: { path: "^packages/deterministic/src/" },
      to: { path: NODE_MODULES_PATH, dependencyTypes: NPM_DEP_TYPES },
    },
    {
      name: "§3-table-deterministic-no-node-builtins",
      comment: "packages/deterministic 不做网络 / 文件 / 数据库 I/O，不 import Node 内置模块。",
      severity: "error",
      from: { path: "^packages/deterministic/src/" },
      to: { dependencyTypes: ["core"] },
    },

    // ---- §3 允许边（apps/* 只依赖登记过的 workspace 包） ----
    {
      name: "§3-1-web-only-allowed-workspace-packages",
      comment:
        "apps/web 只允许依赖 @handout/contracts（@handout/deterministic 由 §3-3 单独拦截）。",
      severity: "error",
      from: { path: "^apps/web/" },
      to: { path: "^packages/", pathNot: "^packages/(?:contracts|deterministic)/" },
    },
    {
      name: "§3-1-desktop-only-allowed-workspace-packages",
      comment: "apps/desktop 只允许依赖 @handout/contracts、@handout/deterministic。",
      severity: "error",
      from: { path: "^apps/desktop/" },
      to: { path: "^packages/", pathNot: "^packages/(?:contracts|deterministic)/" },
    },
    {
      name: "§3-1-api-only-allowed-workspace-packages",
      comment: "apps/api 只允许依赖 @handout/contracts、@handout/deterministic。",
      severity: "error",
      from: { path: "^apps/api/" },
      to: { path: "^packages/", pathNot: "^packages/(?:contracts|deterministic)/" },
    },

    // ---- §3 禁止边 11：循环依赖 / 深层相对引用 / 未声明子路径导入 / 本地未解析导入 ----
    {
      name: "§3-11-no-circular",
      comment: "禁止任何循环依赖（含包内模块循环；type-only import 计入）。",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "§3-11-no-deep-relative-package-import-external",
      comment:
        "apps/*、eval/ 禁止以相对路径（如 ../../packages/...）跨包引用 packages/*；须经 @handout/* 公共出口。",
      severity: "error",
      from: { path: "^(?:apps|eval)/" },
      to: { path: "^packages/", dependencyTypes: ["local"], dependencyTypesNot: ["aliased"] },
    },
    {
      name: "§3-11-no-deep-relative-package-import-internal",
      comment: "packages/* 之间禁止以相对路径跨包引用；须经 @handout/* 公共出口。",
      severity: "error",
      from: { path: "^packages/([^/]+)/" },
      to: {
        path: "^packages/(?!$1/)",
        dependencyTypes: ["local"],
        dependencyTypesNot: ["aliased"],
      },
    },
    {
      name: "§3-11-no-deep-package-subpath-external",
      comment:
        "apps/*、eval/ 只能经 packages 公共出口（src/index.ts 或 package.json#exports 声明的子路径）引用 workspace 包。",
      severity: "error",
      from: { path: "^(?:apps|eval)/" },
      to: { path: "^packages/", pathNot: PACKAGE_PUBLIC_ENTRIES },
    },
    {
      name: "§3-11-no-deep-package-subpath-internal",
      comment: "packages/* 之间只能经公共出口引用其他 workspace 包。",
      severity: "error",
      from: { path: "^packages/([^/]+)/" },
      to: { path: "^packages/(?!$1/)", pathNot: PACKAGE_PUBLIC_ENTRIES },
    },
    {
      name: "§3-11-no-undeclared-handout-subpath",
      comment:
        "禁止未声明子路径导入（如 @handout/<pkg>/src/... 或 @handout/<pkg>/dist/...）；子路径须经 package.json#exports 声明。",
      severity: "error",
      from: {},
      to: {
        path: "(?:^|/)node_modules/@handout/[^/]+/(?:src|dist)/|^@handout/[^/]+/(?:src|dist)/",
      },
    },
    {
      name: "§3-11-no-unresolvable",
      comment:
        "本地导入必须可解析（防 tsconfig paths / @/ 别名失效导致漏检）；npm 依赖须已安装并在 package.json 声明。",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
  ],
};
