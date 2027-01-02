# 开发与代码组织约定

- **归属与维护**：代码库管理员（职责 A1–A7）。修改经 PR（标题 `FOMA-<编号>: ...`），不直接改业务代码、CI / Turborepo 配置；涉及包边界、依赖方向、新增包或公共契约的调整先经架构师确认（高风险路径，见 [`docs/review-checklist.md`](review-checklist.md) §4.4）。
- **适用范围**：本仓库全部代码与文档目录（`apps/`、`packages/`、`eval/`、`supabase/`、`docs/`、`openspec/`）以及根工程配置的使用方式。
- **当前状态（2027-01-02，FOMA-37 同步边界与变量登记）**：业务脚手架（根工程配置、`apps/*`、`packages/*`、`eval/`、`supabase/`）已随 FOMA-29～32 等 PR 入库；本文初始约定持续有效，并按 FOMA-37（模块 7 系统集成与隐私保护）计划 v2 补登**启动期运行配置变量（§7）**、模块 7 新增目录（§4.3 / §4.4）与**数据访问层口径（§3、§4.3：`pg` + `PgRlsTransactionRunner` 取代 MikroORM，Q-32）**；并按架构裁决 `01a2d5cc` 同步 `index_status` / `indexStatus` 规范名与 T1 契约复用口径。目录与包边界以架构师 FOMA-13 定稿的「初始仓库布局与包边界 + 依赖方向」为基础，并入各栈的目录与配置补充，并按 FOMA-14 定稿技术栈口径同步（Node 26、oxlint + oxfmt、Electron Forge、Next.js App Router 本机服务 + Route Handlers BFF、Supabase Auth），边界检查按 FOMA-16 定稿口径同步为 **dependency-cruiser 折入根 `pnpm lint`**。标注「规划」的目录以本文与 [`docs/code-map.md`](code-map.md) 为目标布局，PR 合入时由代码库管理员同步核对并更新 `docs/code-map.md`。
- **本文只写约定与规则**；目录 → 模块 → 负责角色 → 依赖关系的逐项映射见 [`docs/code-map.md`](code-map.md)。以下内容不在本文重复正文，以对应文档为准：
  - 分支命名、Conventional Commits、PR 标题 / 模板、合并方式、四项质量检查命令与失败判据：`CONTRIBUTING.md`；
  - 工作流状态链（11 状态）、各 handler 与流转规则、作者提交 PR 后 / 移到「测试验收」前自查：`CONTRIBUTING.md` §1；
  - CI 工作流、脚手架接入契约、分支保护：`docs/ci/README.md`、`docs/ci/BRANCH_PROTECTION.md`；
  - 审查标准、审查摘要固定字段、高风险路径与人工复核签字：`docs/review-checklist.md`、`docs/review-summary-template.md`；
  - 架构决策、边界与取舍、术语：`docs/architecture/`（`tech-stack-architecture.md`、`decisions.md`、`deferred-design.md`、`glossary.md`）。

---

## 1. 仓库目录布局

```text
course-handout-qa-eval/
├── apps/
│   ├── desktop/                 # 包名 desktop：Electron 主进程 + preload（本地能力唯一持有者）
│   ├── web/                     # 包名 web：Next.js App Router 本机服务（页面运行于 Electron 渲染进程 + Route Handlers BFF，随 Electron 本机运行、不单独部署）+ Shadcn UI + Tailwind CSS + ECharts
│   └── api/                     # 包名 api：NestJS + Zod 服务端（数据访问：pg + PgRlsTransactionRunner，取代 MikroORM；接入层 / 业务模块 / 确定性编排 / 模型适配层）
├── packages/
│   ├── contracts/               # @handout/contracts：Zod schema、类型、错误码 / outcome 枚举（单一事实来源）
│   └── deterministic/           # @handout/deterministic：DET-PKG，纯确定性能力（切分 / 建模 / 定位 / 融合 / 指标 / 归因）
├── eval/                        # 评测集样例（合成 / 脱敏）、基线 / 消融配置、实验脚本（非 workspace 包）
├── supabase/
│   ├── migrations/              # 时间戳命名、只前进；表结构 + RLS 策略 + 索引同 PR
│   ├── tests/                   # RLS 与约束校验 SQL（合成数据）
│   └── seed.sql                 # 仅合成 / 脱敏小样本
├── docs/
│   ├── architecture/            # 架构文档、决策与术语（架构师；glossary.md 由文档与论文维护）
│   ├── ci/                      # CI 与分支保护说明（运维）
│   ├── requirements/            # 需求文档（产品经理，按需）
│   ├── evaluation/              # 评测材料（文档与论文，按需）
│   ├── guides/                  # 使用 / 开发指南（文档与论文，按需）
│   ├── thesis/                  # 论文素材（文档与论文，按需）
│   ├── review-checklist.md      # PR 审查清单（文档与论文）
│   ├── review-summary-template.md  # 审查摘要模板（文档与论文）
│   ├── conventions.md           # 本文：开发与代码组织约定（代码库管理员）
│   └── code-map.md              # 代码地图（代码库管理员）
├── openspec/                    # OpenSpec change 与 specs（OpenSpec 负责人；CLI 可用后按约定落盘，不手造，DD-30）
├── .github/                     # CI 工作流、PR 模板、复用 Actions（运维）
├── turbo.json / package.json / pnpm-workspace.yaml / tsconfig.base.json / .oxlintrc.json / .oxfmtrc.json / .dependency-cruiser.cjs / .nvmrc  # 工程基建（运维；脚手架 PR 落位，边界检查配置随 FOMA-25 落位）
├── CONTRIBUTING.md / README.md  # 协作约定与仓库说明（运维）
└── LICENSE / .editorconfig / .gitignore
```

- **包管理器与版本**：统一使用 **pnpm**（版本由根 `packageManager` 字段固定，只提交 `pnpm-lock.yaml`）；Node 版本以根 `.nvmrc` 为准（文档中不写死具体版本号，避免与配置漂移）。根命令为 `pnpm lint`、`pnpm format:check`（修复 `pnpm format`）、`pnpm typecheck`、`pnpm test`、`pnpm build`，口径见 `CONTRIBUTING.md` §5 与 `docs/ci/README.md`。
- **包名**：`apps/*` 保持 `desktop` / `web` / `api`（与 `pnpm --filter web`、`--filter api` 等示例一致，不加 scope）；共享包统一 `@handout/*` 作用域。FOMA-12 v2 / 各栈评论中的 `packages/rag-*`、`packages/rag-core` 即 `packages/deterministic`（DET-PKG），`packages/det-*` 同指该包，**不另建 `rag-core` / `det-*`**。
- **不新建的包**：本期不建 `packages/ui`（UI 组件当前只服务 `apps/web`，先放 `apps/web/src/components/`）、不建 `packages/config`（oxlint / oxfmt / TS 配置先放仓库根）；出现第二个消费方时按 §5 流程评估。禁止 `shared` / `common` / `utils` 类杂项包。
- **包内目录**按「层 / 域」组织，见 §4；包内子目录名称属于本约定维护的细则，脚手架 PR 或后续 PR 可微调（同步本文与 `docs/code-map.md`）；**包名、包边界与依赖方向变更须经架构师确认**。

## 2. 包职责与边界

| 单元                                                 | 职责（对应架构节点）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 允许依赖                                                                                                                                                                          | 禁止 / 不承载                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop`                                       | `MAIN` + `PRELOAD`：受控 IPC、导入与文件服务、解析工作单元（pdfjs-dist / mammoth / officeparser）、结构建模与人工校正编排、本地工作区、同步协调器（变更集经本机 BFF → HTTPS REST API → NestJS 转发）、凭据适配器（系统凭据库，仅本地凭据，如有）                                                                                                                                                                                                                                                                                                                                                                                                                | `@handout/contracts`、`@handout/deterministic`                                                                                                                                    | 不 import `apps/web` / `apps/api` 源码；主进程不直连 Supabase（数据库 / Storage / Auth / Realtime）、不持 Supabase secret key / Auth 会话与模型密钥；不放服务端 / 评测业务；不做模型调用                                                                                                                                                                                              |
| `apps/web`                                           | `RENDERER` + `BFF`：界面层（页面运行于 Electron 渲染进程，sandbox、无 Node / 文件权限）、图表层（ECharts 渲染 / 下钻 / PNG/CSV 导出）、客户端适配层（`desktop.ts` 受控 IPC + `cloud.ts` 同源请求本机 BFF）、本机 Next.js 服务 Route Handlers（BFF：转发至 NestJS HTTPS REST API、Supabase Auth 会话与刷新、Realtime 私有频道订阅转 SSE；随 Electron 在本机 Node 运行时运行、不单独部署）；PDF 导出经受控 IPC 由主进程 `printToPDF`                                                                                                                                                                                                                              | `@handout/contracts`；BFF Route Handlers（仅 Node 运行时）另可使用 `supabase-js` + `@supabase/ssr`（publishable key）                                                             | 渲染端不 import `@handout/deterministic`（不重算切分 / 定位 / 指标）；渲染端不 import Node / Electron 原生模块、`fs`、`ipcRenderer`、Supabase 客户端；不直连任何 Supabase 服务（数据库 / Storage / Auth / Realtime）；BFF 不持 secret key、不做模型调用、不直连 PostgreSQL / Storage、不重算确定性算法；不 import `apps/desktop` / `apps/api` 源码；不向前端暴露 PostgREST / Data API |
| `apps/api`                                           | `ACCESS` + `BIZ` + `DET-CORE` 编排 + `MODEL-ADAPTER`：NestJS + Zod（数据访问：`pg` 参数化 SQL + `PgRlsTransactionRunner`，取代 MikroORM，**Q-32**，见 §3 注记 9）；接入层（Supabase JWT 校验（JWKS / getClaims）、Zod 管道、日志脱敏拦截器、统一错误 / 降级响应、健康检查、业务 trace）、业务模块（Course / Dataset / Config / Sync / Index / Retrieval / Qa / Evaluation / Experiment / Report）、确定性核心编排（调用 `@handout/deterministic`）、模型适配层（唯一模型调用处，LangChain.js 仅调用与结构化输出解析）、数据访问（`pg` + `PgRlsTransactionRunner` 直连 Supabase PostgreSQL + 请求级 RLS 上下文、受限 RPC、Storage / pgmq / Realtime 服务端调用） | `@handout/contracts`、`@handout/deterministic`；运行时服务端依赖：`pg`（不引入 `@mikro-orm/*`）、Supabase 服务端凭据（secret key 仅服务端 / Vault）、LangChain.js（仅模型适配层） | 不依赖 `apps/*`；不读本地工作区 / 系统凭据库；不在模块内重写 deterministic 算法；模型调用不散落到模型适配层之外；pgmq / pg_cron / RPC 内不做模型调用、SQL 内不重写 RRF / 重排 / 指标                                                                                                                                                                                                  |
| `packages/contracts`（`@handout/contracts`）         | 契约单一事实来源：API 入参 / 出参、模型结构化输出、数据集导入、IPC 入出参、启动期配置 schema、实体 / 编号 / 定位字段、错误 / 降级码枚举与 `outcome` 四值                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 仅 `zod`（与 TS 工具）                                                                                                                                                            | 不依赖任何 workspace 包；不 import Node / Electron / DOM / DB / 模型 SDK / Nest / Next；不放业务逻辑、I/O、密钥、提示词正文                                                                                                                                                                                                                                                           |
| `packages/deterministic`（`@handout/deterministic`） | `DET-PKG`：结构建模、结构感知切分、固定长度基线切分（500 / 800 / 1000 字、重叠 100 字）、稳定编号、定位校验、RRF 融合 + 综合排序（相似度 + 章节邻近性）、指标统计、错误归因、配置快照比对；纯函数、确定性、离线可复现                                                                                                                                                                                                                                                                                                                                                                                                                                           | `@handout/contracts`                                                                                                                                                              | 不依赖 `apps/*`；不 import Nest / Electron / React / Supabase / LangChain / 模型 SDK；不做网络 / 文件 / 数据库 I/O；不读环境变量 / 系统时钟 / 未注入随机源；不放提示词或模型调用；不自己访问数据库（数据库召回查询由服务端发起）                                                                                                                                                      |
| `eval/`                                              | 评测数据集样例（合成 / 脱敏）、基线 / 消融配置、实验与对比脚本（非 workspace 包）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 通过 HTTP 调用 `apps/api`；可 import `@handout/contracts` / `@handout/deterministic` 做校验与离线统计                                                                             | 不复制确定性实现或指标公式；不存原始讲义、学生数据、真实密钥；不直连生产数据库                                                                                                                                                                                                                                                                                                        |

补充落位（评审 / 实现时不要放错位置）：

- **模型调用与提示词**：只放 `apps/api` 模型适配层（`apps/api/src/model/`，提示词模板与版本注册表放 `apps/api/src/model/prompts/`）；提示词版本号与内容哈希进配置快照；`eval/` 脚本如复用模板，import 而非复制。`@handout/deterministic` 不放提示词。模型调用五处 = 查询改写（可选）、embedding、重排（可选）、生成、评测批次的支持度初判 / 忠实度；BFF、pgmq / pg_cron / RPC 不做模型调用。
- **启动期配置**：Zod schema 放 `packages/contracts`（运行配置 `src/config/runtime.ts`，三端 schema + `parseRuntimeConfig`）；环境变量读取与校验只在 `apps/api/src/config/`、`apps/desktop/src/main/config/` 与 BFF 服务端 `apps/web/src/server/config.ts`（Route Handler 首次调用时懒校验，`next build` 不因缺 env 失败）；`AppModule` / `ConfigModule` 不直接读 `process.env`、不因缺配置抛错，fail-fast 仅在进程入口（`apps/api/src/main.ts`、desktop 入口）；BFF 的 Supabase Auth 会话配置（publishable key）只在 `apps/web` 的 BFF 服务端读取，不进入渲染端页面脚本。详见 §7。
- **数据访问层（Q-32，FOMA-37 架构决策）**：`apps/api` 统一使用 `pg` 参数化 SQL + `PgRlsTransactionRunner`，**取代 MikroORM、不引入 `@mikro-orm/*`**（`docs/architecture/decisions.md` Q-32 定稿，选项 A；原「NestJS 经 MikroORM 直连 Postgres」口径废止）。约束：① 用户数据请求一律经 `PgRlsTransactionRunner`（每请求事务 `SET LOCAL role authenticated` + `set_config('request.jwt.claims', …, true)`，`workspace_ids` 收敛为选中单值，回滚 / 异常销毁连接不残留上下文）；② 仓储显式 `workspace_id` 过滤；③ 全部 SQL 参数化，禁止字符串拼接 / 模板插值用户输入；④ `pg` / `@supabase/supabase-js` 仅允许 `apps/api/src/{database,access}`；⑤ 后台索引写入按方案 B 走专用 NOLOGIN 角色 `handout_indexer`（列级 GRANT + RLS 显式策略 + 触发器，不绕过 RLS），不得以 secret key / 高权限连接绕过 RLS 写用户数据；⑥ verifier / `pg-pool` 由启动配置注入并保持延迟建连；⑦ 后续模块新增表与仓储沿用同一封装，不另建 ORM 路径。详见 §3 注记 9 与 `docs/code-map.md` §2.7。
- **认证与会话**：**Supabase Auth** 是唯一认证入口（不再使用自研 Bearer JWT / access token 仅内存 / refresh 仅主进程）。本机 BFF 用 `supabase-js` + `@supabase/ssr`（publishable key）管理会话与刷新，转发业务请求时携带 Supabase JWT；`apps/api` 用 JWKS / getClaims 校验并解析 userId / workspaceId / 角色 claims。secret key 仅服务端，渲染进程不直连任何 Supabase 服务（数据库 / Storage / Auth / Realtime）。
- **BFF 与渲染端隔离**：`apps/web` 内 **BFF / 服务端域** = `src/app/api/**` + `src/server/**` + `src/middleware.ts`；`src/lib/` 仅纯前端；渲染端域 = `src/**` 减去上述。BFF 域只在 Node 运行时执行，只依赖 `@handout/contracts` + 服务端 npm 库，不得 import `components/`、`features/`、`app/` 页面与 `adapters/`；渲染端不得 import BFF 域；Node 内置与 `@supabase/*` 只出现在 BFF 域。`'use client'` / `'server-only'` 指令不是 import 边，`server-only` 包 + Next.js 构建对客户端 bundle 的校验 + 评审作第二道防线。BFF 只做请求转发、Supabase Auth 会话、Realtime 私有频道订阅转 SSE，不持 secret key、不做模型调用、不直连 PostgreSQL / Storage、不重算确定性算法。界面 + 主进程所有后端请求统一经本机 BFF → HTTPS REST API（Supabase JWT）→ NestJS；本地能力仍只走受控 IPC；主进程调用本机 BFF 属运行期 HTTP 调用，非源码 import。
- **确定性核心**：`apps/api` 只做「读库 / 推理调度 / 落库」编排并调用 `@handout/deterministic`；离线定位校验与指标统计在桌面主进程与评测端使用**同一实现**（Q-22 / Q-26）。混合检索候选召回与评测 sum / count 聚合走受限 RPC（`SECURITY INVOKER` + 固定 `search_path`）；RRF 重排与指标仍在 `@handout/deterministic`。
- **IPC 契约**：通道名、入参 / 出参 schema 放 `@handout/contracts`（`ipc` 子模块），`preload` 只做白名单方法暴露与 schema 校验。
- **原始讲义与解析**：解析库（pdfjs-dist / mammoth / officeparser）只在 `apps/desktop` 主进程；服务端不解析原始文件；`@handout/deterministic` 只接收规范化正文段落序列（含页码 / 字符区间）。

## 3. 依赖方向（apps → packages 单向不循环）

**允许边**：

```mermaid
title="包依赖方向（允许边）"
flowchart LR
  desktop["apps/desktop"] --> contracts["@handout/contracts"]
  desktop --> deterministic["@handout/deterministic"]
  web["apps/web"] --> contracts
  api["apps/api"] --> contracts
  api --> deterministic
  deterministic --> contracts
```

| 包                         | 允许的 workspace / 运行时依赖                                                                                                                                                                                                                                                                                                            | 不允许依赖                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop`             | `@handout/contracts`；`@handout/deterministic` **仅 `src/main/**`**；`src/preload/**` **仅 `@handout/contracts`**（Electron 运行时模块 `electron` 除外；preload 是白名单暴露 + schema 校验薄层）；解析库 `pdfjs-dist` / `mammoth` / `officeparser` **仅 `src/main/parse/**`**；运行期经本机 BFF（HTTP，非源码 import）转发同步与业务请求 | `apps/web`、`apps/api` 源码、`@handout/deterministic` 之外的共享包；`src/preload/**` 使用 `@handout/deterministic` 或 `@handout/contracts` / `electron` 之外的任何包（不引其他共享包 / SDK）；`src/main/**` 之外使用 `@handout/deterministic`；`src/main/parse/**` 之外使用解析库；Supabase 客户端 / Auth 会话 / 模型 SDK                                         |
| `apps/web`                 | `@handout/contracts`；BFF / 服务端域（`src/app/api/**` + `src/server/**` + `src/middleware.ts`，仅 Node 运行时）另可用 `supabase-js` + `@supabase/ssr`（publishable key，仅 Supabase Auth 会话与 Realtime 订阅）及服务端 npm 库                                                                                                          | `@handout/deterministic`（渲染端与 BFF 均不重算确定性算法 / 指标）；渲染端域 import BFF 域；BFF 域 import `components/`、`features/`、`app/` 页面与 `adapters/`；渲染端域使用 Node 内置 / Electron 原生模块、`@supabase/*`；BFF 域直连 PostgreSQL / Storage / PostgREST（Data API）、持 secret key；`electron` 与模型 SDK 在 `apps/web` 全域禁止                  |
| `apps/api`                 | `@handout/contracts`、`@handout/deterministic`；运行时服务端依赖：`@supabase/supabase-js`、`pg`（**仅 `src/database/**` + `src/access/**`**；`src/access/**` 用于 JWKS / getClaims）、LangChain.js 及模型 SDK（**仅 `src/model/**`**）                                                                                                   | `apps/*` 源码、`packages/*` 其他未登记包；`src/model/**` 之外使用模型 SDK；`src/database/**` + `src/access/**` 之外使用 `@supabase/supabase-js`、`pg`；`@mikro-orm/*` 在 `apps/api` 全域不使用（Q-32 数据访问为 `pg` + `PgRlsTransactionRunner`）；`next`、`react`、`electron`、`@supabase/ssr` 在 `apps/api` 全域禁止；不依赖 BFF / 渲染端的 node / browser 模块 |
| `packages/contracts`       | 仅 `zod`（与 TS 工具）                                                                                                                                                                                                                                                                                                                   | 任何 workspace 包、Node / Electron / DOM / DB / 模型 SDK / Nest / Next                                                                                                                                                                                                                                                                                            |
| `packages/deterministic`   | `@handout/contracts`                                                                                                                                                                                                                                                                                                                     | `packages/contracts` 以外的 workspace 包、Nest / Electron / React / Supabase / LangChain / 模型 SDK                                                                                                                                                                                                                                                               |
| `eval/`（非 workspace 包） | 通过 HTTP 调用 `apps/api`；可 import `@handout/contracts` / `@handout/deterministic`                                                                                                                                                                                                                                                     | import `apps/*` 源码；数据库客户端（`pg` / `postgres` / `mikroorm`）；模型 SDK（`eval/` 走 HTTP 调 `apps/api`）；复制确定性实现 / 指标公式；直连生产数据库                                                                                                                                                                                                        |

**禁止边（边界检查 / CI 应拦截）**：

- `packages/* → apps/*`（任何反向依赖）；
- `apps/web ↔ apps/desktop`、`apps/web ↔ apps/api`、`apps/desktop ↔ apps/api` 的源码 import；
- `apps/web → @handout/deterministic`（含渲染端与 BFF）；
- `apps/web` 渲染端域 ↔ BFF / 服务端域互相 import；BFF 域 → `components/`、`features/`、`app/` 页面、`adapters/`；
- Node 内置与 `@supabase/*` 出现在 BFF / 服务端域之外；`electron` 与模型 SDK 出现在 `apps/web` 任何位置；
- `apps/web` BFF 域 → PostgreSQL / Storage 直连、PostgREST / Data API、模型 SDK、secret key；
- `apps/desktop` → 任何 Supabase 服务直连 / 模型 SDK / secret key；`src/preload/**` → `@handout/contracts` / `electron` 之外的任何包（Electron 运行时模块 `electron` 除外；不引 `@handout/deterministic` 及其他共享包 / SDK）；`src/main/**` 之外 → `@handout/deterministic`；`src/main/parse/**` 之外 → 解析库（`pdfjs-dist` / `mammoth` / `officeparser`）；
- `apps/api` → 模型 SDK 出现在 `src/model/**` 之外；`@supabase/supabase-js` / `pg` 出现在 `src/database/**` + `src/access/**` 之外；`@mikro-orm/*` 出现在 `apps/api` 任何位置（FOMA-37 数据访问口径）；`next` / `react` / `electron` / `@supabase/ssr` 出现在 `apps/api` 任何位置；
- `eval/` → `apps/*` 源码、数据库客户端（`pg` / `postgres` / `mikroorm`）、模型 SDK；
- `packages/contracts → @handout/deterministic` 或任何业务包；
- 任何循环依赖（含包内模块循环）与 `../../packages/...` 深层相对引用 / 未声明子路径导入。

**打包与运行期边（不算源码依赖）**：Electron Forge 打包时将 `apps/web` 的 Next.js 本机服务构建产物随桌面应用一并打包（由 `apps/desktop` 的 Electron Forge 打包消费，turbo 任务级 `dependsOn: ["web#build"]` 或脚本按序构建），不得在 TS 源码中 import `apps/web`；反之亦然。运行期主进程经本机 BFF（HTTP，同机）转发同步与业务请求，同样不属源码依赖。

**执行与同步**：边界检查唯一实现为 **dependency-cruiser**，根 devDependency（精确版本，升级单独 PR）+ 根配置 **`.dependency-cruiser.cjs`**（允许清单归运维维护，每条规则 `name` 对应本节 §3 条目）；折入根 `pnpm lint`：`lint` = `turbo run lint && pnpm run lint:boundaries`（保留 `lint:boundaries` 子脚本用于局部调试与失败定位；边界检查不进 turbo 缓存；`ci.yml`、`turbo.json`、ruleset 与六项必需检查不变，本地 / CI / 审查机器人复跑同一入口）。落地由 FOMA-25 在脚手架（FOMA-23）后执行；规则开 `tsPreCompilationDeps: true`（type-only `import type` / `export type` 计入依赖边），npm 模块禁用边用 `to.module` + `dependencyTypes`、Node 内置用 `dependencyTypes: ['core']`、本地未解析导入与循环依赖设 error；dev/test 依赖豁免（`dependencyTypesNot: ['npm-dev', 'type-only']`，或「仅 `zod` / 仅 `@handout/contracts`」类规则 `from.path` 限定到 `src/**`，避免 `vitest` / `@types/*` 误报）；模型 SDK 名单（`langchain`、`@langchain/*`、`openai`、`@ai-sdk/*` 及后续新增）集中在根配置中维护。上述允许边 / 禁止边继续有效，规则与之一一对应；允许边变更先经架构师确认（包依赖图属高风险路径），运维不单方放宽，并按 §5 第 5 条登记、同步本节与 `docs/code-map.md`。

**注记：静态检查只判源码 import 边，以下需人工评审 / 高风险复核**：

1. **密钥与运行期出域语义**：BFF 不持 secret key、不直连 PostgreSQL / Storage / PostgREST（Data API）；主进程不持 secret key / Auth 会话；本地解析链路不触网；`fetch` / `net` / 环境变量读取语义无法由 import 图判定。
2. **模型调用面**：直接 `fetch` 模型端点、在 `src/model/` 之外拼提示词正文、提示词版本未进配置快照、pgmq / pg_cron / RPC 内触发模型调用。
3. **`@handout/deterministic` 的确定性 / 纯净性**：`Date.now()` / `Math.random()` / `crypto.randomUUID()` / `process.env` 等全局与未注入输入不是 import 边（可选 oxlint `no-restricted-globals` / `no-restricted-properties` 另议）；「只接收规范化段落序列、不做 I/O」靠单测（同输入逐字节一致）+ 评审。
4. **不复制 / 不重写确定性实现**：渲染端自写指标公式、`apps/api` 模块内重算 RRF / 指标、RPC / SQL 重写 RRF / 重排 / 指标、`contracts` 夹带提示词或业务逻辑——静态检查只能证明「没有 import `@handout/deterministic`」，自实现只能评审。
5. **只经 `adapters/` 访问**：裸 `fetch`、`window.desktopAPI` 属性访问是全局 / 运行期对象，import 图看不到（能拦 `electron` import，不能拦 preload 暴露到 `window` 的调用），靠评审（或另行 oxlint 限制 `fetch` 调用位置）。
6. **安全基线、打包与 SQL 语义**：`contextIsolation` / `sandbox` / CSP / 导航拦截（`apps/desktop/src/main/index.ts`、`next.config.*`、`forge.config.*`）、Electron Forge 消费 web 构建产物（按本节本就不算源码依赖）、`supabase/migrations/` 的 RLS / `SECURITY INVOKER` / `search_path` / SQL 内不做模型调用——不在 import 图范围，由高风险路径人工复核与 RLS 测试覆盖。
7. **manifest 层约定**：`package.json` 的 `workspace:*`、`exports` 唯一出口白名单，以及「声明了但未 import 的越界 devDependency」，不在 import 图内，靠评审或后续 manifest 检查。
8. **非字面量动态 import 兜底**：`import(expr)` / `require(expr)` 的依赖边无法静态解析，规则禁止（如可行）或评审逐处核查。
9. **数据访问层口径（Q-32，取代 MikroORM）**：`apps/api` 数据访问统一为 **`pg` 参数化 SQL + `PgRlsTransactionRunner`**，不引入 `@mikro-orm/*`（正式决策见 `docs/architecture/decisions.md` Q-32；项目描述 / 论文口径由文档与论文 / 产品经理另行对齐）。约束：① 用户数据请求一律经 `PgRlsTransactionRunner`（`SET LOCAL role authenticated` + `set_config('request.jwt.claims', …, true)`，`workspace_ids` 收敛为选中单值，回滚 / 异常销毁连接不残留上下文）；② 每条 SQL 显式 `workspace_id` 过滤；③ 只允许参数化 SQL、**禁止字符串拼接 / 模板插值用户输入**；④ `pg` / `@supabase/supabase-js` 仅允许出现在 `src/database/**` + `src/access/**`（依赖边层面可静态检查，是否真的经 runner 与显式过滤靠评审 + RLS 测试）；⑤ 后续模块新增表与仓储沿用同一封装，不另建 ORM 路径。索引列（`tsvector` / `embedding` / 版本列等）与 `index_status='ready'` 写入不经过 `authenticated` 用户路径：迁移先 `revoke all on table ... from public, anon, authenticated`（回收 Supabase 默认授权）再对 `authenticated` 做定向列级 GRANT（不含索引列与 `index_status`）；索引写入由 NOLOGIN 角色 `handout_indexer`（非表 owner、无 `BYPASSRLS`、**无 INSERT**、仅列级 UPDATE 索引列 + `index_status` / `index_error_code` / `indexed_at`）在 `SET LOCAL ROLE handout_indexer` + `set_config('app.index_workspace_id', …, true)` 事务内经 RLS 显式策略 + 列级 GRANT + `BEFORE INSERT` / `BEFORE UPDATE` 双触发器写（方案 B；触发器按 `current_user` 校验可改列集合与 `index_status` 取值，封堵 `authenticated` 直接 INSERT `ready` / 伪造索引列；`authenticator` 角色存在时 `grant handout_indexer to authenticator`，迁移注释写明 `DATABASE_URL` 连接角色须为 `authenticator` 成员或 superuser；细节以架构裁决 `01a2d5ca` / `01a2d5cc` A-6 为准），不伪造用户 claims；不得以 secret key / 高权限连接绕过 RLS 写用户数据。索引状态唯一规范名：DB 列 `index_status`、契约字段 `indexStatus`（`SyncStatusView.indexStatus`，取值 `absent | pendingIndex | ready | failed`；不用 `indexState` / `index_state`）。

**公共出口**：每个包以 `src/index.ts` 为唯一公共出口；需要子路径的用 `package.json#exports` 显式声明（如 `@handout/contracts/ipc`）；禁止 `../../packages/...` 深层相对引用；workspace 依赖写 `workspace:*`。

## 4. 各包内部目录与分层（初始骨架）

> 目录名为初始约定，脚手架 PR 落地时可按实际微调并同步 `docs/code-map.md`；分层职责（接入层 / 业务模块 / 确定性编排 / 模型适配层等）与包边界不得改动。

### 4.1 `apps/desktop`（Electron 主进程 + preload）

```text
apps/desktop/
├── src/
│   ├── main/                    # 主进程（MAIN）：本地能力唯一持有者
│   │   ├── index.ts             # 应用生命周期、窗口创建、安全基线（contextIsolation / sandbox / CSP / 导航拦截）
│   │   ├── config/              # 启动期运行配置：runtime-config.ts（BFF_BASE_URL 回环校验，失败不建窗口；FOMA-37 规划）
│   │   ├── ipc/                 # 受控 IPC：通道注册、按域白名单分发、调用来源校验（仅主窗口）、Zod 入出参校验；FOMA-37 增 register-sync-ipc.ts（SYNC_IPC_CHANNELS 取 FOMA-33 既有 getState / setEnabled / getVersionStatus 与 T1 新增 getUploadDisclosure / trigger / getPendingSummary / progress 的并集共 7 键，以 T1 定稿为准；聚合经现有 ALL_IPC_CHANNEL_NAMES + PR #41 ALL_CONTROLLED_IPC_CHANNEL_NAMES，不另建第二份名单；全部过 isTrustedIpcSender + strict Zod）
│   │   ├── import/              # 导入与文件服务（IMP）：文件对话框、类型 / 大小 / 内容哈希校验、复制入工作区、另存为
│   │   ├── parse/               # 解析工作单元（PARSE-WORKER）：pdfjs-dist / mammoth / officeparser（解析库仅此目录）
│   │   ├── structure/           # 结构建模与人工校正编排（STRUCT；算法调用 @handout/deterministic）
│   │   ├── workspace/           # 本地工作区（WORKSPACE，DD-07）：路径越界防护、版本 / 缓存失效
│   │   ├── sync/                # 同步协调器（SYNC-COORD）：同步开关权威状态（默认关闭）、待同步队列、重试与状态回写；经本机 BFF 转发；FOMA-37 规划 sync-switch-store / upload-disclosure / sync-payload-builder / sync-queue-store / sync-coordinator / sync-transport（Electron net.fetch 绑定应用 session，不落盘 cookie/token）
│   │   ├── credentials/         # 凭据适配器（CRED-ADAPTER）：系统凭据库（仅本地凭据，如有）；Supabase Auth 会话由 BFF 管理，不保存 refresh 凭据；FOMA-37 规划 credential-adapter.ts（接口 + 白名单 + OS 后端，拒绝 Supabase / 模型 Key / refresh 键名）
│   │   └── export/              # 导出另存与 printToPDF
│   └── preload/                 # Preload 受控桥（PRELOAD）：contextBridge 领域级白名单方法，不暴露 raw ipcRenderer / 通用 fs / 任意路径；仅依赖 @handout/contracts 与 Electron 运行时模块 electron（白名单暴露 + schema 校验薄层）
├── forge.config.*               # Electron Forge 打包配置（高风险路径需复核）
├── test/                        # 主进程 / preload 测试（mock electron；临时目录作本地工作区）
└── package.json
```

- 主进程内同样按域分目录：解析、结构建模、切分调用、工作区、同步、凭据各自成域，不把业务逻辑堆在 `main/index.ts` 或 `ipc/`。
- 目录级依赖收紧：`@handout/deterministic` 仅 `src/main/**`；`src/preload/**` 仅允许 `@handout/contracts`（Electron 运行时模块 `electron` 除外；不引 `@handout/deterministic` 及其他共享包 / SDK）；解析库 `pdfjs-dist` / `mammoth` / `officeparser` 仅 `src/main/parse/**`。
- 任何模型调用、Supabase 服务直连都不得出现在 `apps/desktop`；主进程不持 Supabase secret key / Auth 会话；本地解析 / 校正 / 切分 / 片段检查链路不触网；按需同步开启后经本机 BFF → HTTPS REST API（Supabase JWT）→ NestJS 出域。

### 4.2 `apps/web`（Next.js App Router 本机服务：页面（Electron 渲染进程）+ Route Handlers BFF；Shadcn UI + Tailwind CSS + ECharts）

```text
apps/web/
├── src/
│   ├── app/                     # Next.js App Router 页面（渲染端域；运行于 Electron 渲染进程，sandbox、无 Node / 文件权限；不含 server-only 业务实现）
│   │   └── api/                 # Route Handlers（BFF / 服务端域）：随 Electron 在本机 Node 运行时运行、不单独部署；转发到 NestJS、Supabase Auth 会话与刷新（supabase-js + @supabase/ssr，publishable key）、Realtime 私有频道订阅转 SSE；FOMA-37 规划 /api/auth/{login,logout,session}、/api/sync/{batches,status,records,events}（同源 + x-handout-client 防护）
│   ├── server/                  # BFF 服务端专有模块（BFF / 服务端域，仅 Node 运行时；不得被渲染端域 import）；FOMA-37 规划 config.ts（懒校验 getBffConfig）、auth/session.ts（@supabase/ssr + supabase-js，httpOnly cookie）、forward.ts（方法 + 路径显式白名单、剥 Cookie/Host、x-handout-client、x-workspace-id UUID 校验、超时 / 体积上限、错误归一）、sse/realtime-bridge.ts（/api/sync/events 断开有明确状态）
│   ├── middleware.ts            # Next.js middleware（BFF / 服务端域：Supabase Auth 会话刷新与路由守卫；不日志 / 回显 token）
│   ├── components/              # 通用组件与 Shadcn UI（components/ui/ 放 shadcn 生成组件；components/charts/ 放 ECharts 封装）
│   ├── features/                # 按业务功能组织：handout / structure / chunk / qa / dataset / config / evaluation / report 等
│   ├── adapters/                # 客户端适配层（CADP）：desktop.ts（window.desktopAPI 经受控 IPC）+ cloud.ts（同源请求本机 BFF → NestJS HTTPS REST API，Supabase JWT 由 BFF 会话提供）
│   └── lib/                     # 纯前端辅助（格式化、hooks、常量）；不得放确定性算法、指标口径或 BFF / 服务端代码
├── next.config.*                # Next.js 本机服务配置、CSP 等（涉打包 / 服务配置，高风险路径需复核）
├── test/                        # 组件 / 适配层测试（jsdom 或 happy-dom）
└── package.json
```

- **域划分与双向隔离**：**BFF / 服务端域** = `src/app/api/**` + `src/server/**` + `src/middleware.ts`；**渲染端域** = `src/**` 减去上述；`src/lib/` 仅纯前端。渲染端域不得 import BFF 域；BFF 域不得 import `components/`、`features/`、`app/` 页面与 `adapters/`（只依赖 `@handout/contracts` + 服务端 npm 库）；Node 内置与 `@supabase/*` 只出现在 BFF 域；`electron` 与模型 SDK 在 `apps/web` 全域禁止。`'use client'` / `'server-only'` 指令不是 import 边，`server-only` 包 + Next.js 构建对客户端 bundle 的校验 + 评审作第二道防线。
- 页面与组件只经 `src/adapters/` 访问本地能力或服务端，不散落裸 `fetch` / `window.desktopAPI` / IPC 调用。
- BFF（Route Handlers + `src/server/` + `src/middleware.ts`）只做三件事：请求转发到 NestJS（HTTPS REST API，携带 Supabase JWT）、Supabase Auth 会话与刷新（`supabase-js` + `@supabase/ssr`，publishable key）、Realtime 私有频道订阅并转 SSE 给界面；不持 secret key、不做模型调用、不直连 PostgreSQL / Storage、不重算确定性算法；BFF 服务端代码须与渲染端代码双向隔离，不得被页面 / 组件 import，也不 import 渲染端页面 / 组件 / 适配层。
- 界面 + 主进程所有后端请求统一经本机 BFF → HTTPS REST API（Supabase JWT）→ NestJS；本地能力只走受控 IPC；渲染进程 sandbox、不直连任何 Supabase 服务（数据库 / Storage / Auth / Realtime）、不使用 Node / Electron 原生模块。
- ECharts 只做渲染、下钻与导出（PNG / CSV 客户端导出，PDF 经主进程 `printToPDF`），不重算指标或聚合口径。
- 认证会话与 refresh 凭据由 BFF 服务端经 `@supabase/ssr` 管理，不下发至渲染进程页面脚本；页面不接触 access / refresh token。

### 4.3 `apps/api`（NestJS + Zod 服务端；数据访问 `pg` + `PgRlsTransactionRunner`）

```text
apps/api/
├── src/
│   ├── main.ts                  # 启动入口：NestFactory.create 前调用 loadApiRuntimeConfig(process.env)，失败仅输出 { field, reason } 并退出（不监听）；成功后以已校验配置创建应用（FOMA-37 T2）
│   ├── app.module.ts            # AppModule（forRoot(config) / RUNTIME_CONFIG 可空默认；不读 process.env、不因缺配置抛错，保留无 env 的集成测试）
│   ├── access/                  # 接入层（ACCESS）：Supabase JWT 校验守卫（AUTH，JWKS / getClaims 校验并解析 userId / workspaceId / 角色 claims）、Zod 校验管道、日志脱敏拦截器（LOG-MASK）、统一错误 / 降级过滤器（ERR-RESP）、/health（HEALTH）、业务 trace（TRACE）；FOMA-37 规划增量：public-routes.ts（@Public 白名单 + 理由）、trace-sanitizer.ts、failure-trace.writer.ts、annotation-policy.ts（职责分离纯策略）
│   ├── modules/                 # 业务模块层（BIZ），一模块一子目录：
│   │   ├── course/              # CourseModule
│   │   ├── dataset/             # DatasetModule
│   │   ├── config/              # ConfigModule
│   │   ├── sync/                # SyncModule（只接收与落库，置 pendingIndex；FOMA-37 规划 sync.module/controller/service.ts + handlers/：POST /sync/batches、GET /sync/status、GET /sync/records；SYNC_SERVER_ENABLED 仅门控写路径；payload_hash 预像来自契约、哈希重放 / 冲突校验（同 key 不同哈希 → CONFLICT + IDEMPOTENCY_KEY_REUSED）；需重算哈希的完整性校验失败 → VALIDATION_ERROR + SYNC_PAYLOAD_INCONSISTENT；批次上限校验；索引任务服务端派生并同事务入队；sync_record 一批一行（部分唯一索引 where status='succeeded'；回执字段 pending_index_count / index_task_enqueued 落库；失败事务外短写 status='failed')、走统一错误封套）
│   │   ├── index/               # IndexModule（索引唯一写入方：预分词 tsvector + 向量，消费 pgmq 索引重建队列，置 index_status='ready'；FOMA-37 规划 index.module/service.ts、index-queue.consumer.ts、handout-status.provider.ts：consumer 事务内 SET LOCAL ROLE handout_indexer + set_config('app.index_workspace_id', …)，经 RLS + 显式过滤（含 is_active）写索引列；失败写 index_error_code 不置 ready（DB 只存 pendingIndex|ready；failed = pendingIndex 且 index_error_code is not null 为派生值）；HandoutStatusPort.pendingIndexCount 计 is_active and index_status='pendingIndex'（T8）；embedding_model_version / tokenizer_version 取自 deterministic 常量）
│   │   ├── retrieval/           # RetrievalModule（受限 RPC 候选召回 → RRF → 综合排序 → 可选重排 → top 5～8）
│   │   ├── qa/                  # QaModule（问答编排与确定性门控）
│   │   ├── evaluation/          # EvaluationModule（评测批次评估；支持度初判 / 忠实度仅在此）
│   │   ├── experiment/          # ExperimentModule（评测批次调度、pgmq 入队与消费、实验对比）
│   │   └── report/              # ReportModule（报告聚合与下钻查询、导出数据）
│   ├── deterministic/           # 确定性核心编排（DET-CORE）：只做编排与适配，调用 @handout/deterministic，不重写算法
│   ├── model/                   # 模型适配层（MODEL-ADAPTER）：唯一允许引入模型 SDK / 供应商 HTTP 的目录（LangChain.js 仅调用与结构化输出解析）；ModelModule 按 MODEL_MODE=mock|real 装配（FOMA-37 T2：mock 不要求 Key 且零真实出网；real 需 OPENCODE_GO_API_KEY 或 EMBEDDING_API_KEY 至少其一；RERANK_ENABLED 默认 false，true 时要求 RERANK_*（可回退旧别名），RERANK_* / 旧别名非空须为 true）
│   │   └── prompts/             # 提示词模板与版本注册表（qa / regenerate / queryRewrite / supportJudge / faithfulness，版本进配置快照）
│   ├── config/                  # 启动期配置（唯一读取 process.env 处）：runtime-config.ts（白名单抽取 → apiRuntimeConfigSchema，错误仅 { field, reason } 不回显值）、config.module.ts（RUNTIME_CONFIG）；FOMA-37 T2
│   └── database/                # 数据访问封装：pg 参数化查询 + PgRlsTransactionRunner 直连 Supabase PostgreSQL、事务、请求级 RLS 上下文（每请求事务 SET LOCAL role authenticated + request.jwt.claims）、受限 RPC / Storage / pgmq / Realtime 服务端调用；FOMA-37 规划增量：sync-record.repository.ts、handout.repository.ts、chunk.repository.ts、index-task.repository.ts、pgmq.ts、realtime-publisher.ts、storage.service.ts（putReportExport 强制 redacted: true、workspace 前缀、签名 URL ≤ 300s）
├── test/                        # 单测（mock 模型 provider / pg / Supabase 服务；注入 RUNTIME_CONFIG 夹具）+ 契约测试
└── package.json
```

- 模型适配层目录统一为 `src/model/`（`docs/review-checklist.md` §6.3 亦允许 `src/model-adapters/`；本约定选定 `src/model/`，不再并存两个名字）。
- 目录级依赖收紧：模型 SDK 仅 `src/model/**`；`@supabase/supabase-js`、`pg` 仅 `src/database/**` + `src/access/**`（JWKS / getClaims）；`@mikro-orm/*` 全域不使用；`next`、`react`、`electron`、`@supabase/ssr` 在 `apps/api` 全域禁止。
- 启动期配置：`loadApiRuntimeConfig` / `loadModelConfig` 接受 env 对象参数（不直接读 `process.env`）；`auth-token-verifier` / `pg-pool` 只校验存在性与格式并保持延迟建连 / 建客户端；缺 Key 启动失败只报变量名，不回显值（详见 §7）。
- `SyncModule` 只接收与落库（`pendingIndex`），不写索引列、不接受客户端向量；`IndexModule` 是索引列唯一写入方（经 `handout_indexer` 角色 + RLS），业务模块之间不互相复制 SQL 或业务逻辑。
- 在线 `QaModule` 门控只用确定性项（结构化输出 Zod 校验 + 定位校验），不调用模型做支持度初判 / 忠实度；支持度 / 忠实度只在 `EvaluationModule`（评测批次）。
- 控制器薄、DI 规范；多表写入用事务；数据库查询通过 `src/database/`（`pg` + `PgRlsTransactionRunner`）与各模块 service 封装，参数化 SQL、显式 `workspace_id` 过滤、禁止字符串拼接、不散落裸 SQL；不向前端暴露 PostgREST / Data API。
- 混合检索候选召回（`match_chunks_vector` / `match_chunks_fts`）与评测 sum / count 聚合走受限 Postgres RPC（`SECURITY INVOKER` + 固定 `search_path`）；RRF 融合、重排打分、指标统计、引用定位校验仍在 `@handout/deterministic` TS 包。
- 评测批次（`ExperimentModule`）与索引重建（`IndexModule`）经 Supabase Queues（pgmq）异步执行，批次记录与入队同事务；pg_cron 只做库内定时维护，不做模型调用、不隐式触发评测。
- Supabase secret key 与模型 API Key 只从服务端运行时 / Supabase Vault 读取，不进代码、日志与前端；Storage 仅服务端写入，不存原始讲义，含引文导出先脱敏。

### 4.4 `packages/contracts`（`@handout/contracts`）

```text
packages/contracts/
├── src/
│   ├── api/                     # API 入参 / 出参、统一响应结构；FOMA-37 规划 sync.ts / auth.ts（AuthSession 以 PR #41 三态形状为准并收紧 .strict()，不含 token）/ realtime.ts（载荷仅计数 / 状态；索引状态字段 indexStatus）
│   ├── canonical/               # FOMA-37 B-2 / B49-4 方案 A：规范 JSON 与码点比较器单一实现（src/canonical/json.ts：canonicalJson / compareCodePoints；@handout/deterministic 改为 re-export（structure/canonicalize.ts re-export canonicalJson、text/code-point.ts re-export compareCodePoints），补跨包逐字节对照测试 deterministic/test/canonical-parity.spec.ts）
│   ├── sync/                    # FOMA-37 规划（同步契约）：sync-state.ts（SyncState 同步状态六态枚举 + 转换表；IndexStatus 索引状态枚举 absent|pendingIndex|ready|failed 单一来源，契约字段 indexStatus，不用 indexState；SyncStatusView.indexStatus；DB 列 chunk.index_status 只存 pendingIndex|ready；absent（无活跃片段 / 未同步）与 failed（pendingIndex 且 index_error_code is not null）为派生值）、sync-objects.ts（Q-11 对象 + 禁止字段，删 index_task_meta，复用 structure/chunk/qa-records，其余对象入枚举、P0 未接入返回 UNSUPPORTED_OBJECT_TYPE；mapSyncValidationIssues 统一内层 unrecognized_keys 为 FORBIDDEN_FIELD）、sync-batch.ts（SyncBatchRequest/SyncBatchReceipt 无 status / buildSyncPayloadHashPreimage 预像 / stringifySyncPayloadHashPreimage / 上限常量；sha256Hex 留 deterministic，契约不实现 SHA-256）、reason-codes.ts（SYNC_REASON_CODES 冻结常量 12 项，含 SYNC_PAYLOAD_INCONSISTENT，+ 单测冻结）
│   ├── model/                   # 模型结构化输出 schema（答案 / 引用编号 / 引用原文 / 依据说明等）
│   ├── dataset/                 # 评测集导入、评测题项、金标证据、标注与裁决记录 schema
│   ├── config/                  # 启动期配置与配置快照 schema（split / retrieval / model / prompt / tokenizer / qa / evaluation）；FOMA-37 规划 runtime.ts：modelModeSchema（mock|real）、api/bff/desktopRuntimeConfigSchema、parseRuntimeConfig(schema, env)（只读白名单键，错误仅 { field, reason }，不回显值）
│   ├── ipc/                     # 受控 IPC 通道名与出参 schema；FOMA-37 规划 sync.ts：SYNC_IPC_CHANNELS 以 T1 定稿为准，与 FOMA-33 既有通道取并集（保留 getState / setEnabled / getVersionStatus，追加 getUploadDisclosure / trigger / getPendingSummary / progress，共 7 键，不得删除 sync:getVersionStatus）；main 的 ALL_IPC_CHANNEL_NAMES 仅含 app/handout/chunk，PR #41 新增的 ALL_CONTROLLED_IPC_CHANNEL_NAMES 负责聚合，不另建第二份名单；trace payload 白名单 / 禁止键
│   ├── errors/                  # 错误码、`outcome` 四值、统一错误 / 降级响应结构（FOMA-37 不新增 ERROR_CODES，细分原因进 detail.reasonCode）
│   └── index.ts                 # 唯一公共出口；子路径经 package.json#exports 显式声明（如 @handout/contracts/ipc）
├── test/                        # schema 单测（合法 / 非法样例）
└── package.json
```

- 环境无关：可同时被渲染进程、preload、主进程、NestJS、BFF 与 `eval/` 引用；不导出任何密钥或服务端凭据相关类型 / 常量（Supabase publishable key 属公开配置，secret key 仅服务端；不再使用旧 anon / service_role key 口径）。
- 类型一律由 `z.infer` 派生，不手写平行 interface；契约字段变更同步更新本文档相关说明与消费方。
- FOMA-37 新增契约与 FOMA-33 前端契约重叠文件（`api/{auth,sync,realtime}.ts`、`ipc/sync.ts`、desktop `config/runtime.ts`）：**同名文件先合入者为准，后合入者只做增量、不重复定义**（见 FOMA-37 分派）。

### 4.5 `packages/deterministic`（`@handout/deterministic`，DET-PKG）

```text
packages/deterministic/
├── src/
│   ├── structure/               # 结构树模型、父子 / 页码 / 字符区间、人工校正应用（纯函数）
│   ├── split/                   # 结构感知切分 + 固定长度基线切分（500 / 800 / 1000 字、重叠 100 字；共用接口，基线独立实现）
│   ├── citation/                # 稳定片段编号、定位校验（引用编号 ∈ 候选片段、引用原文逐字定位、页码一致）、逐条删引用判定
│   ├── retrieval/               # RRF 融合、综合排序（相似度 + 章节邻近性）、确定性预分词与分词器版本接口
│   ├── metrics/                 # 指标函数（引用精确率 / 召回率 / F1、支持率、无依据引用率、检索命中率、MRR、回答忠实度）、错误归因、聚合统计（均值 / 置信区间）
│   ├── config/                  # 确定性默认值、版本常量、配置快照比对（纯常量 / 纯函数，不读环境变量；schema 在 @handout/contracts）
│   └── index.ts
├── test/ 或 src/**/*.spec.ts    # 边界用例 + 手算指标样例（合成 / 脱敏）
└── package.json
```

- 与 RAG 与评测评论（`packages/rag-core/src/{structure,split,citation,retrieval,eval,config,prompts}`）的对应：包名统一为 `packages/deterministic`；`eval/` 子目录在本包内称 `metrics/`（避免与仓库顶层 `eval/` 混淆）；`prompts/` **不在本包**，归 `apps/api/src/model/prompts/`；`config/` 只放纯常量与快照比对，不读环境变量。
- 纯函数、确定性、离线可复现：不依赖系统时钟 / 随机源 / 未注入输入 / 未排序集合迭代；相同输入输出逐字节一致；同输入同配置必须可复现。
- 服务端确定性核心、桌面主进程、`eval/` 必须复用同一实现（Q-22 / Q-26）；方向允许 `apps/desktop`、`apps/api`、`eval/` → `@handout/deterministic`、`@handout/deterministic` → `@handout/contracts`。
- 内部是否拆分子包（如 `retrieval` / `metrics`）留待首次出现跨包消费或体量需要时评估（架构师遗留①），当前单包。

### 4.6 `eval/`（评测集、基线 / 消融与实验脚本；非 workspace 包）

```text
eval/
├── README.md                    # 运行与复现步骤
├── taxonomy.md                  # 问题类型、错误类型、指标口径定义（术语遵循 docs/architecture/glossary.md）
├── datasets/<version>/manifest.json  # 不可变评测集版本（合成 / 脱敏样例；记录 datasetVersion、schemaVersion、按课程 / 题型计数、文件 sha256）
├── configs/                     # 实验配置快照（固定长度基线 500 / 800 / 1000 字·重叠 100 字；结构感知；切分预算 / 重排开关 / 引用提示消融）
├── scripts/                     # 评测批次、基线对比、消融脚本（独立命令，不进 pnpm test / PR CI 门禁）
├── fixtures/                    # 单测 / 脚本用小样本（合成 / 脱敏）
└── results/                     # 默认 .gitignore；仅脱敏汇总 / 失败案例按 issue 附件或固定路径归档
```

- 评测集版本不可变：改题 / 金标 / 裁决新建版本；金标证据锚定原文位置（`handoutId` + 内容哈希 + 页码 + 字符区间 + 短引文），不绑定片段编号（Q-11）。
- 配置类型与校验 schema 放 `@handout/contracts`；默认值与版本常量放 `@handout/deterministic` 的 `config/`；提示词模板与版本在 `apps/api/src/model/prompts/`；配置快照至少覆盖 split / retrieval / model / prompt / tokenizer / qa / evaluation 分组（具体字段以 DD-16 与配置 schema 首个 PR 定稿为准）。
- 依赖收紧：禁止 import `apps/*` 源码、数据库客户端（`pg` / `postgres` / `mikroorm`）与模型 SDK（模型调用只在 `apps/api/src/model/`，`eval/` 走 HTTP 调 `apps/api`）。
- 真实 150 题评测集经数据集版本化接口或受控路径管理，仓库只放 schema、合成样例与脱敏子集；真实讲义原文、学生数据、密钥不入库。
- 基线 / 消融每次只改一个变量，其余配置与模型 / 提示词版本固定；固定长度基线（500 / 800 / 1000 字、重叠 100 字）独立实现，不得用结构感知切分结果伪装。
- 脚本执行方式（如 `tsx` / 独立 `package.json`）由脚手架 PR 与 RAG 与评测定稿，不影响「不复制确定性实现」约束；`.gitignore` 需忽略 `eval/results/`（当前根 `.gitignore` 尚未包含，随脚手架 / 工程基建 PR 由运维补充）。

### 4.7 `supabase/`（数据层迁移与校验）

```text
supabase/
├── migrations/<YYYYMMDDHHMMSS>_<snake_case>.sql  # 按时间戳命名、一次变更一文件、只前进不回改；表结构 + RLS 策略 + 索引同 PR
├── tests/rls_*.sql              # RLS 与约束校验 SQL（合成数据；无真实 Supabase 连接时写「待执行」+ 执行步骤 + 人工签字）
├── README.md                    # FOMA-37 规划：SECURITY DEFINER 登记表（用途 / owner / 固定 search_path / 撤销授权 / 复核人）、Hook 启用步骤与 P0 旧 token TTL 限制说明
└── seed.sql                     # 仅合成 / 脱敏小样本
```

- 每张新表默认 `ENABLE ROW LEVEL SECURITY` + 策略；策略按 workspace 粒度；迁移文件已合入后前向修复，不改旧文件。
- 表结构 + RLS 策略 + 索引同 PR，按高风险路径由服务端与数据（跨模块时架构师会签）人工复核。
- FOMA-37 切片 2（T4–T6，PR #51；按架构裁决 `01a2d5cc` A-1～A-7）共 5 个迁移：`workspace_members_auth_hook`（`workspace` / `workspace_members` + 默认工作区触发器 + `custom_access_token_hook`，仅 `grant execute` 给 `supabase_auth_admin`）、`sync_index_tables`（`handout` / `handout_version` / `structure_node` / `normalized_paragraph` / `chunk` / `sync_record` / `idempotency_key` + NOLOGIN 角色 `handout_indexer`（非 owner、`NOBYPASSRLS`、无 INSERT、仅列级 UPDATE 索引列 + `index_status` / `index_error_code` / `indexed_at`）+ `current_index_workspace_id()` + `BEFORE INSERT` / `BEFORE UPDATE` 双触发器 + GIN / HNSW；迁移先 `revoke all ... from public, anon, authenticated` 再定向列级 GRANT，`authenticator` 存在时 `grant handout_indexer to authenticator`；`chunk` 列含 `index_status`（DB 只存 `pendingIndex` | `ready`，唯一规范名；`absent`（无活跃片段 / 未同步）与 `failed`（`pendingIndex` 且 `index_error_code is not null`）为派生值；替代 v2 的 `index_state`）、`is_active`、`tsvector`、`embedding vector(1024)`、`embedding_model_version` / `tokenizer_version` / `index_error_code`、`page_start` / `page_end` / `page_spans` / `page_status`、`heading_path` / `chapter_id` / `section_id` / `subsection_id` / `chapter_boundary_node_id`；`sync_record` 一批一行 + `payload_hash`（成功行必填）+ 部分唯一索引 `(workspace_id, client_batch_key) where status='succeeded'` + `pending_index_count` / `index_task_enqueued`）、`*_retrieval_rpc.sql`（`match_chunks_vector` / `match_chunks_fts`，`SECURITY INVOKER` + `search_path = ''`，过滤 `is_active and index_status='ready'`，随 T5 同 PR）、`queue_cron`（pgmq `index_rebuild`、`maintenance_policy` 90/30/30 默认、pg_cron 清理）、`storage_realtime_policies`（私有桶 `report-exports`、`storage.objects` / `realtime.messages` 仅 `authenticated` SELECT 本 workspace，无客户端写策略）及对应 5 份 `tests/rls_{workspace_members,sync_tables,retrieval_rpc,pgmq_cron,storage_realtime}.sql` + `supabase/README.md`（SECURITY DEFINER 登记表 / RPC / Hook 启用步骤 / P0 旧 token TTL 限制）；迁移 / 校验 SQL 未在真实项目执行前如实标注「待执行 + 步骤 + 人工签字」。

## 5. 公共代码下沉与依赖治理（A5）

1. **两处复用即下沉**：同一段确定性逻辑、schema / 类型 / 枚举或契约常量被 ≥2 个消费方使用（跨 app，或 app + `eval` 脚本），即下沉到 `packages/`；只有单一消费方的留在该 app 内（避免「预防性抽象」）。
2. **按性质定落位**：
   - schema / 类型 / 枚举 / 错误码 / DTO / 实体字段 → `packages/contracts`；
   - 纯确定性算法（结构建模 / 切分 / 编号 / 定位校验 / RRF / 综合排序 / 指标 / 归因 / 快照比对）→ `packages/deterministic`；
   - 模型调用、提示词、框架集成（Nest / Electron / Next / Supabase / LangChain）、I/O、业务编排 → **不下沉**，留在所属 app。
3. **禁止重复实现**：`@handout/contracts` / `@handout/deterministic` 已有实现不得在 app 或 `eval/` 中复制、改写或手写同义类型；同一算法两端必须 import 同一份实现（否则违反可复现与确定性约束）；发现重复实现 / 越层依赖 / 跨包直连 → 在 issue 提下沉或治理建议，由架构师评审。
4. **不建大杂烩包**：禁止 `shared` / `common` / `utils` 类杂项包；`packages/` 每个包单一职责、单一 owner；UI 组件当前留 `apps/web/src/components/`，出现第二个消费方再评估是否建 `packages/ui`。
5. **新增包 / 新增依赖边流程**：先在 issue 或 OpenSpec `design.md` 的「代码落位与依赖影响」写明消费方与边界 → 架构师确认（涉及契约 / 模型 / 编号规则时同步服务端与数据、RAG 与评测、客户端开发）→ 更新 `docs/code-map.md` 与边界检查规则 / 允许清单（`.dependency-cruiser.cjs`，运维；见 §3）→ 搬迁 PR 只搬不改行为，调用方删除旧实现。
6. **依赖版本治理**：依赖升级单独开 PR（不夹带在功能 / 文档 PR 中），属高风险路径需人工复核；新增第三方依赖需说明理由与消费方，lockfile 同 PR 更新；共享包的依赖尽量收敛（`packages/contracts` 仅 `zod`，`packages/deterministic` 仅 `@handout/contracts`）。
7. **公共出口**：每个包以 `src/index.ts` 为唯一公共出口；子路径经 `package.json#exports` 显式声明；禁止 `../../packages/...` 深层相对引用；workspace 依赖写 `workspace:*`。

## 6. 命名与文件组织（A2）

### 6.1 目录与文件命名

- 目录、包内源码文件：**kebab-case**（如 `report-chart.tsx`、`citation-check.ts`）；包目录名小写单词（`contracts`、`deterministic`）。
- NestJS 文件后缀固定：`<domain>.module.ts`、`<domain>.controller.ts`、`<domain>.service.ts`、`*.guard.ts`、`*.interceptor.ts`、`*.pipe.ts`、`*.filter.ts`；业务模块目录用模块名单数小写（`course/`、`dataset/`）。
- React 组件文件：PascalCase `.tsx`（如 `ReportChart.tsx`）；`components/ui/` 下沿用 shadcn 生成文件名（小写）；hooks 用 `use-*.ts` 并导出 `useXxx`。
- 测试文件：`*.spec.ts` / `*.spec.tsx`（与被测代码同域，或放包内 `test/`）；fixture 放 `test/fixtures/` 或 `eval/fixtures/`，仅合成 / 脱敏小样本。
- SQL 迁移：`supabase/migrations/<YYYYMMDDHHMMSS>_<snake_case>.sql`（时间戳，保证单调递增；一次变更一文件，只前进不回改）；RLS / 约束校验 SQL：`supabase/tests/rls_<scope>.sql`。
- 文档：`docs/` 下 kebab-case Markdown（`README.md` 与既有固定名为例外）；新增文档先确认归属目录（§9）。
- 配置：根配置文件名与工具约定一致（`turbo.json`、`pnpm-workspace.yaml`、`tsconfig.base.json`、`.editorconfig`、`.oxlintrc.json`、`.oxfmtrc.json` 等），不另造同义文件名。

### 6.2 标识符与术语

- **术语唯一来源**：`docs/architecture/glossary.md`（一物一名）。代码标识、接口、表、字段、文档与图注不得另造同义词；新增 / 改名先按术语表登记规则处理。常见易错：
  - 文本片段用 **Chunk**（`chunk`）；禁用 Segment、分块、文本块；
  - **评测批次**（`eval_batch` / `batchId`）；不用「评测运行」作对象名；
  - **配置快照**（`config_snapshot`）与**配置基线**（`baseline`）分列；不与「固定长度切分基线」（`baseline_fixed_chunking`）混用；
  - **结论—引用对**（`claim_citation_pair`）、**金标证据**（`gold_evidence`，锚定原文位置）、**人工校正 / 人工校正记录**；
  - `outcome` 四值：`answered` / `no_retrieval` / `citation_check_failed` / `model_judged_not_covered`。
- **架构节点简称**（全大写，如 `MAIN`、`PRELOAD`、`DET-PKG`、`EGRESS-MODEL`）只用于架构图与文档注记，不作代码标识；**NestJS 类名**用 PascalCase（`CourseModule`、`QaModule`）；**数据对象 / 字段 / 错误码**用 glossary 的 snake_case 建议标识（如 `chunk_id`、`HANDOUT_NOT_SYNCED`、`INDEX_NOT_READY`）。
- **字段级键名**（`chunkId`、页码 / 字符区间等具体键名及 TS camelCase / DB snake_case 映射）以 `packages/contracts` 首个 PR 与阶段 3 详细设计定稿为准（架构师遗留②）；本文不另造键名，改名前回 `glossary.md` 登记。
- 常量命名、类型命名、导入顺序遵循 oxlint 规则（运维统一配置，根 `.oxlintrc.json`）；格式化遵循 oxfmt（根 `.oxfmtrc.json`，见 §8 格式基线）；关键参数（切分预算、top-k、重排开关、提示词版本、模型 / embedding / reranker 版本、分词器版本）不硬编码在业务代码中，必须经配置快照传入。

### 6.3 文件归位速查

| 要新增的内容                                                            | 落位                                                                              | 负责角色（见 `docs/code-map.md`）                               |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Zod schema / 类型 / 枚举 / 错误码 / IPC 契约 / DTO                      | `packages/contracts/src/{api,model,dataset,config,ipc,errors}/`                   | 服务端与数据（牵头）+ 客户端开发 + RAG 与评测；契约变更经架构师 |
| 纯确定性算法（切分 / 建模 / 编号 / 定位 / 融合 / 指标 / 归因）          | `packages/deterministic/src/{structure,split,citation,retrieval,metrics,config}/` | RAG 与评测 + 客户端开发                                         |
| NestJS 业务模块 / 接入层 / 确定性编排 / 模型适配 / 提示词               | `apps/api/src/` 对应目录                                                          | 服务端与数据（RAG 行为与提示词由 RAG 与评测共审）               |
| Electron 主进程 / preload / 本地工作区 / 解析 / 同步协调器 / 凭据适配器 | `apps/desktop/src/main/<域>/`、`src/preload/`                                     | 客户端开发                                                      |
| Next.js 页面 / 组件 / 图表 / 客户端适配层 / Route Handlers（BFF）       | `apps/web/src/` 对应目录                                                          | 客户端开发                                                      |
| 评测集样例 / 基线 / 消融配置 / 评测脚本                                 | `eval/` 对应子目录                                                                | RAG 与评测                                                      |
| 表结构 / RLS 策略 / 索引 / 校验 SQL                                     | `supabase/migrations/`、`supabase/tests/`                                         | 服务端与数据                                                    |
| 文档                                                                    | 按 §9 归属目录                                                                    | 对应文档 owner                                                  |
| CI / 根工程配置 / `turbo.json` / 根 `package.json`                      | 仓库根 / `.github/`                                                               | 运维                                                            |

## 7. 环境变量与配置约定（A6）

- **命名**：环境变量名用 `SCREAMING_SNAKE_CASE`；只有**非敏感**且需内联进渲染端产物的配置才允许 `NEXT_PUBLIC_` 前缀（构建期写入渲染端产物，等同公开）。
- **仓库只放 `.env.example`**：仅变量名 + 占位值；`.env` / `.env.*` 已被 `.gitignore` 忽略（`.env.example` 除外），不得入库；真实密钥不写进代码、配置、fixture、日志、截图与错误响应。
- **密钥去向**：**认证唯一入口为 Supabase Auth**，BFF 经 `@supabase/ssr` / `supabase-js`（publishable key，公开值）管理会话与刷新，Auth 会话不下发至渲染进程页面脚本；**Supabase secret key 与模型 API Key 只存 Supabase Vault / 服务端运行时**（DD-20），不进渲染进程、BFF、preload、本地工作区、`packages/contracts` 与日志；旧 anon / service_role key 不再使用。本地凭据（如有）只存系统凭据库（主进程凭据适配器）。
- **配置来源**：启动期配置 schema 在 `packages/contracts`（运行配置 `src/config/runtime.ts`），读取与校验只在 `apps/api/src/config/`、`apps/desktop/src/main/config/` 与 BFF 服务端 `apps/web/src/server/config.ts`（Route Handler 首次调用时懒校验）；配置快照不可变、append-only，关键参数与提示词版本全部来自快照（不硬编码、不悄悄改默认值）。
- **已出现的变量名（只登记名称与用途，不记录任何值；根 `.env.example`（运维：PR #47 三端运行配置 + FOMA-56 PR #53 `REPORT_*` 5 项，合并后全量 27 个变量名）与本表对齐——API 15 项（含 `RERANK_ENABLED`）+ 模块 5 报告配置覆盖 `REPORT_*` 5 项、BFF 2 项（`SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` 与 API 共用）、Desktop 1 项、弃用别名 4 项；最终名仍以 T1 `packages/contracts/src/config/runtime.ts` 定稿为准）**：

| 变量名                                                                                  | 用途                                                                                                                                    | 可见范围 / 约束                                                                                                                                                                            |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SUPABASE_URL`                                                                          | Supabase 项目地址                                                                                                                       | API 与 BFF 必填 URL（只校验存在与格式，不建连 / 不建客户端）；构建占位可用                                                                                                                 |
| `SUPABASE_PUBLISHABLE_KEY`                                                              | Supabase 新版 publishable key（BFF 管理 Supabase Auth 会话与 Realtime 订阅；API 侧 JWKS / getClaims 校验）                              | 公开值（等价客户端 key）；API 与 BFF 必填非空；仅用于 Supabase Auth 会话 / Realtime；严禁放 secret key；不进 `packages/contracts`                                                          |
| `SUPABASE_SECRET_KEY`                                                                   | Supabase 新版 secret key（服务端 Supabase 服务凭据：Storage / Realtime 发布 / 管理，取代旧 service_role key）                           | 可选；仅 NestJS 服务端运行时 / Supabase Vault；不进渲染端、BFF、preload、`packages/contracts`、日志与本地工作区                                                                            |
| `DATABASE_URL`                                                                          | NestJS 经 `pg` + `PgRlsTransactionRunner`（Q-32）直连 Supabase PostgreSQL 的连接串（`postgres(ql)://`）                                 | API 必填 URL（只校验存在与格式，延迟建连）；仅服务端运行时 / Supabase Vault；不进渲染端、BFF、日志                                                                                         |
| `OPENCODE_GO_API_KEY`                                                                   | OpenCode Go 模型 API Key（生成 `deepseek-v4.1-flash` 与向量 `Qwen3-Embedding-8B` 共用）                                                 | `MODEL_MODE=real` 时与 `EMBEDDING_API_KEY` 至少其一存在（契约 `superRefine`）；仅服务端模型适配层运行时 / Supabase Vault；不进仓库、日志、前端与测试夹具                                   |
| `OPENCODE_GO_BASE_URL`                                                                  | OpenCode Go OpenAI 兼容网关基址（可选，默认 `https://opencode.ai/inference/go/openai/v1`；生成与向量共用）                              | 仅服务端模型适配层；原「BGE-M3 向量服务端点」口径已废止                                                                                                                                    |
| `OPENCODE_SESSION_ID`                                                                   | 生成 chat 请求 `x-opencode-session` 的每会话稳定标识（不含用户身份 / 密钥；缺省每进程稳定生成）                                         | 可选；仅服务端模型适配层；不进日志 / trace / fixture                                                                                                                                       |
| `EMBEDDING_BASE_URL`                                                                    | 向量模型端点覆盖（可选；未设时用 `OPENCODE_GO_BASE_URL`）                                                                               | 仅服务端模型适配层                                                                                                                                                                         |
| `EMBEDDING_API_KEY`                                                                     | 向量模型 Key 覆盖（可选）                                                                                                               | 仅服务端模型适配层 / Supabase Vault；与 `OPENCODE_GO_API_KEY` 至少其一满足 `MODEL_MODE=real`                                                                                               |
| `RERANK_ENABLED`                                                                        | 重排开关（布尔串，默认 `false`）                                                                                                        | API 服务端；`true` 时要求 `RERANK_BASE_URL` 与 `RERANK_API_KEY`（各可回退旧别名 `BGE_RERANKER_*`）；`RERANK_*` / `BGE_RERANKER_*` 任一非空时必须为 `true`，否则启动校验失败；默认关闭重排  |
| `RERANK_BASE_URL`                                                                       | 重排模型端点（可选；`RERANK_ENABLED=true` 时必填，可回退旧别名 `BGE_RERANKER_BASE_URL`）                                                | 仅服务端模型适配层；`RERANK_ENABLED=false` 时非空则启动校验失败                                                                                                                            |
| `RERANK_API_KEY`                                                                        | 重排模型 Key（可选；`RERANK_ENABLED=true` 时必填，可回退旧别名 `BGE_RERANKER_API_KEY`）                                                 | 仅服务端模型适配层 / Supabase Vault；`RERANK_ENABLED=false` 时非空则启动校验失败                                                                                                           |
| `MODEL_MODE`                                                                            | 模型模式 `mock` / `real`（默认 `mock`）                                                                                                 | API 服务端；`mock` 不要求任何模型 Key 且禁止真实出网；`real` 要求 `OPENCODE_GO_API_KEY` 或 `EMBEDDING_API_KEY` 至少其一**非空**（空串按未提供处理），缺 Key 启动失败只报变量名             |
| `SYNC_SERVER_ENABLED`                                                                   | 服务端同步写路径开关（布尔串，默认 `true`）                                                                                             | API 服务端；仅门控写路径（`POST /sync/batches`、P1 `withdraw`），关闭 → `SYNC_DISABLED` + `reasonCode=SYNC_DISABLED_SERVER` 且零写入；只读 `GET /sync/status` / `GET /sync/records` 不门控 |
| `PORT`                                                                                  | NestJS 监听端口                                                                                                                         | API 必填整数 1..65535（不默认 3000）；本地联调由 `$MULTICA_PORT` 注入，不写死                                                                                                              |
| `API_BASE_URL`                                                                          | BFF 转发的 NestJS REST API 基址（必填 URL；本地回环允许 `http`，托管形态为 HTTPS）                                                      | BFF 必填 URL；Route Handler 首次调用时懒校验（`next build` 无 env 不失败）                                                                                                                 |
| `BFF_BASE_URL`                                                                          | 主进程访问本机 BFF 的地址                                                                                                               | Desktop 必填合法回环 URL（`127.0.0.1` / `localhost`；禁外网地址，无路径或仅根路径 `/`，与 `.env.example` 模板口径一致）；校验失败不建窗口                                                  |
| `REPORT_MIN_SAMPLE_SIZE`                                                                | 模块 5 报告「样本不足」展示阈值（默认 `10`；与模块 4 CI 可算性阈值 `minSampleSizeForCi` 分离，不得混用）                                | 仅 API 服务端 `report-config.ts` 启动校验（非法即启动失败）；不进配置快照                                                                                                                  |
| `REPORT_EXPORT_RETENTION_DAYS`                                                          | 服务端导出产物保留天数（默认 `7`；过期由 `pg_cron` 标记 + 服务端维护任务物理删除）                                                      | 仅 API 服务端 `report-config.ts` 启动校验（非法即启动失败）；不进配置快照                                                                                                                  |
| `REPORT_SIGNED_URL_TTL_SECONDS`                                                         | 导出记录签名 URL 有效期（秒，默认 `300`；仍记入导出记录以满足 AC-29）                                                                   | 仅 API 服务端 `report-config.ts` 启动校验（非法即启动失败）；不进配置快照                                                                                                                  |
| `REPORT_CONFIDENCE_LEVEL`                                                               | 可选；置信水平覆盖（0–1，如 `0.95`）；覆盖时须按新值重算汇总与五维行 CI（不得只改元数据）                                               | 仅 API 服务端 `report-config.ts` 启动校验（非法即启动失败）；未设置取批次配置快照值                                                                                                        |
| `REPORT_DRILLDOWN_PAGE_SIZE`                                                            | 下钻列表默认分页大小（可选，整数 1..100，默认 `20`）                                                                                    | 仅 API 服务端 `report-config.ts` 启动校验（非法即启动失败）；不进配置快照                                                                                                                  |
| `NEXT_PUBLIC_*`（含 `NEXT_PUBLIC_SUPABASE_URL`）                                        | 构建期内联到渲染端产物的公开配置（如 CI 构建占位 `NEXT_PUBLIC_SUPABASE_URL`，见 `docs/ci/README.md` §4）                                | 仅非敏感值；禁止 secret key / 模型 API Key / token / 连接串                                                                                                                                |
| `MODEL_BASE_URL`、`MODEL_API_KEY`、`BGE_RERANKER_BASE_URL`、`BGE_RERANKER_API_KEY`      | 旧别名（**deprecated**，仅兼容保留；规范名优先：`OPENCODE_GO_BASE_URL` / `OPENCODE_GO_API_KEY` / `RERANK_BASE_URL` / `RERANK_API_KEY`） | 不得用于新增配置；新代码只读规范名                                                                                                                                                         |
| `TURBO_TOKEN`、`TURBO_TEAM`                                                             | 可选 Turborepo Remote Cache 凭据（当前未启用）                                                                                          | 仅 GitHub Secrets / 本地环境，不入库                                                                                                                                                       |
| `CI`、`NODE_ENV`、`NEXT_TELEMETRY_DISABLED`、`TURBO_TELEMETRY_DISABLED`、`DO_NOT_TRACK` | 工具 / CI 环境变量                                                                                                                      | 由工作流或本地工具注入，非业务密钥                                                                                                                                                         |
| `MULTICA_PORT`                                                                          | Multica 本地环境注入端口（`.multica/environments.toml` 使用）                                                                           | 仅本地联调，不入应用代码写死                                                                                                                                                               |

- **报告配置覆盖（FOMA-35 / 模块 5，C8；FOMA-56）**：`REPORT_*` 5 项仅用于服务端覆盖 `REPORT_DEFAULTS`（`minSampleSize` / `exportRetentionDays` / `signedUrlTtlSeconds` / `confidenceLevel` / `drilldownPageSize`），只在 `apps/api/src/config/report-config.ts` 启动时读取并校验（非法即启动失败）；生效值写入报告 / 导出记录元数据；不做 workspace 级设置、不进配置快照。`REPORT_CONFIDENCE_LEVEL` 覆盖时须按新值重算汇总与五维行 CI（不得只改元数据）；`REPORT_MIN_SAMPLE_SIZE` 与模块 4 CI 可算性阈值 `minSampleSizeForCi`（默认 2）分离，不得混用；变量名与根 `.env.example` 对齐（运维，FOMA-56）。
- **启动期运行配置约定（FOMA-37）**：
  - **schema 与解析**：`packages/contracts/src/config/runtime.ts` 导出 `modelModeSchema`（`mock` / `real`）、`apiRuntimeConfigSchema` / `bffRuntimeConfigSchema` / `desktopRuntimeConfigSchema` 与 `parseRuntimeConfig(schema, env)`（只读白名单键，不因 `PATH` 等系统变量报错；错误只输出 `{ field, reason }`，**不回显值**）。
  - **fail-fast 仅在进程入口**：`apps/api/src/main.ts` 在 `NestFactory.create` 前调用 `loadApiRuntimeConfig(process.env)`，失败即退出（不监听）；Desktop 校验失败不建窗口；`AppModule` / `ConfigModule` 不读 `process.env`、不因缺配置抛错（`RUNTIME_CONFIG` 可空默认 / `AppModule.forRoot(config)`，保留 `Test.createTestingModule({ imports: [AppModule] })` 无 env 集成测试）；BFF 运行时配置在 Route Handler 首次调用时懒校验（`getBffConfig()`，保证无 env 下 `pnpm build` 通过）。
  - **延迟创建**：`auth-token-verifier` / `pg-pool` 只校验存在性与格式，保持延迟建连 / 建客户端；「未配置时 throw」语义保留（单测通过注入配置对象触发，不依赖 `process.env` 或删 env 凑测试）。
  - **空串与必填（与 `.env.example` 模板一致）**：模板中可选变量均为空值（`SUPABASE_SECRET_KEY=`、`OPENCODE_GO_API_KEY=`、`EMBEDDING_*=`、`RERANK_*=`、`OPENCODE_SESSION_ID=`），**空串按「未提供」处理**；只有必填项空串或非法格式才 fail-fast（`PORT` 1..65535、`DATABASE_URL` `postgres(ql)://`、`SUPABASE_URL` URL、`SUPABASE_PUBLISHABLE_KEY` 非空）；`MODEL_MODE=real` 判据为 `OPENCODE_GO_API_KEY` 或 `EMBEDDING_API_KEY` 至少其一非空；`RERANK_ENABLED`（默认 `false`）为 `true` 时要求 `RERANK_BASE_URL` / `RERANK_API_KEY` 非空（各可回退旧别名 `BGE_RERANKER_*`），为 `false` 时 `RERANK_*` / `BGE_RERANKER_*` 任一非空则启动校验失败；`SYNC_SERVER_ENABLED=false` 只门控写路径；`BFF_BASE_URL` 仅 `127.0.0.1` / `localhost`，禁外网地址，无路径或仅根路径 `/`（与 `.env.example` 模板注释一致）。
  - **变量名单一来源**：以 T1 `packages/contracts/src/config/runtime.ts` 与根 `.env.example`（运维，T13 / PR #47）定稿为准；新增 / 改名先改契约再同步 `.env.example` 与本节（涉及密钥 / 环境变量的 PR 属高风险路径）。

- **模型来源与请求形态（DD-31 定稿，2027-01-02 模型来源核验）**：模型来源为 OpenCode Go 托管 API（不自部署）——生成 `deepseek-v4.1-flash`、向量 `Qwen3-Embedding-8B`（`dimensions: 1024`，1024 维，与 pgvector HNSW 一致）、可选重排 `bge-reranker-v2-m3`（默认关闭；Go 套餐未含该模型，真实来源待启用重排时确认）；生成 chat 请求必须带 `x-opencode-session`（每会话稳定 ID）与自定义非通用 `User-Agent`。供应商请求头 / `dimensions` 等请求形态只在 `apps/api/src/model/**` 适配器内实现，`x-opencode-session` 不含用户身份 / 密钥，相关头值不进日志 / trace / fixture；配置快照模型版本种子为 `retrieval.embeddingModelVersion=qwen3-embedding-8b`、`qa.generationModelVersion=deepseek-v4.1-flash`。开发 / CI / 单测 / 契约联调一律使用 mock / stub，模型 API Key 仅真实联调 / 真实评测阶段由负责人私密注入。
- 新增环境变量：在 `.env.example` 登记名称与说明（不写值），同步更新本节与相关文档；涉及密钥 / 环境变量的 PR 属高风险路径，须人工复核。

## 8. 本地开发约定（A6）

- **环境准备**：Node 版本以根 `.nvmrc` 为准；`corepack enable` 启用 pnpm（版本由根 `packageManager` 固定）；从仓库根执行 `pnpm install --frozen-lockfile`。
- **根命令是唯一入口**（本地自测、CI、审查机器人复跑共用）：`pnpm lint`、`pnpm format:check`（修复 `pnpm format`）、`pnpm typecheck`、`pnpm test`、`pnpm build`；命令实现、失败判据与「禁止做绿」见 `CONTRIBUTING.md` §5（§5.3 失败判据、§5.4 口径与禁止事项）。脚手架未就绪前**不要提交占位 `package.json`**（见 `docs/ci/README.md`）。
- **格式基线**：UTF-8、LF 行尾、2 空格缩进、文件末尾换行（Markdown 行尾空白按 `.editorconfig` 保留）；oxfmt 在根目录全仓检查（`oxfmt --check .`，修复 `oxfmt --write .` / `pnpm format`），oxlint 不承担格式；`.oxfmtrc.json` 的 `ignorePatterns` 只忽略生成物 / 依赖 / lockfile / 生成资产，不得忽略手写源码、测试、配置与文档（见 `CONTRIBUTING.md` §5.4）。不得把生成物、本地工作区、临时目录提交入库。
- **本地服务**：`.multica/environments.toml` 由运维在脚手架就绪后补充（启动脚本与端口以脚手架 PR 定稿为准，端口一律用 `$MULTICA_PORT` 系列，禁止写死）；`apps/web` 的 Next.js 本机服务（页面 + Route Handlers BFF）随 Electron 在本机运行、不单独部署（开发期可单独起 Next.js dev 联调，端口用 `$MULTICA_PORT` 系列）；`multica env start` 目前仅支持 macOS / Linux，Windows 工作区以本地 dev + 截图 / 可复现命令验证，本机无法运行时在 PR 写明原因交测试与质量补验（见 `docs/review-checklist.md` §6.1 / §6.2）。
- **测试**：单测对模型 provider、`pg` / `PgRlsTransactionRunner` / Supabase 服务与网络做 mock / stub，不依赖真实密钥、真实网络、真实数据库或真实讲义；启动期配置单测通过注入 `RUNTIME_CONFIG` 夹具（不删 env 凑测试）；fixture 只用合成 / 脱敏小样本；真实模型 / DB 集成与评测脚本走独立命令（如 `eval/scripts/*`、`pnpm test:integration`），不进 `pnpm test` 门禁（DD-26）。
- **隐私与出域**：原始讲义与解析中间结果只落本地工作区，默认不出本机；同步开关默认关闭，关闭时不发起任何同步请求；渲染进程不直连任何 Supabase 服务；界面与主进程后端请求统一经本机 BFF → HTTPS REST API（Supabase JWT）→ NestJS；日志只打脱敏元数据，不打印 `Authorization`、API Key、secret key、连接串、讲义 / 问题 / 答案原文与模型原始响应全文。
- **提交与 PR**：分支命名 `<type>/FOMA-<编号>-<slug>`（`multica repo checkout` 生成的自动分支名亦允许，PR 标题含 `FOMA-<编号>` 即合规）、Conventional Commits、PR 标题 `FOMA-<编号>: ...`、仅 Squash merge、审查通过且必需检查全绿、审查对话已解决后由代码审查机器人执行 `gh pr merge <PR号> --squash --auto` 自动 Squash 合并（不再需要项目负责人手动 Approve / 合并，实现者不得自行合并 PR；合并被拒或异常由 Mika / 首领 / 运维处理，项目负责人保留最终干预权）；`in_review` 由代码审查机器人终审、Mika 兜底（详见 `CONTRIBUTING.md`、`docs/ci/BRANCH_PROTECTION.md`）。
- **工作流与作者自查**：项目工作流 11 状态 / handler 自动交接——`backlog` → `requirements`（需求澄清，产品经理）→ `planning`（计划中，OpenSpec 负责人，架构师把关）→ `todo` → `in_progress`（开发实现 + 作者自查）→ `testing`（测试验收，测试与质量）→ `to_verify`（待验收，首领小花颜）→ `in_review`（代码审查机器人）→ `done`；`blocked` / `cancelled` 兜底；简单任务可由首领直接从 `todo` / `in_progress` 推进（按 `to_verify` handler 说明可直接推进到 `to_verify`，跳过需求澄清 / 计划中、不经 `testing`）；常规路径 `in_progress` → `testing` → `to_verify` → `in_review`：测试验收通过 → 待验收，待验收通过 → `in_review`，任一环节不通过 → 退回 `in_progress` 并由首领重派原实现者（`planning` 需求不清退回 `requirements`）。作者提交 PR 后、把 issue 移到「测试验收」前，用 Claude Code 内置 `simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review` 对本次 diff 自查，修复推送到同一 PR 分支并在交付评论写明结果；`in_review` 的独立审查（`code-review --comment` 行内意见 + 审查摘要）与作者自查不冲突（详见 `CONTRIBUTING.md` §1）。
- **代码组织变更**：任何新增 / 移动包、目录、公共模块或依赖边的改动，在 issue 或 OpenSpec `design.md` 写明「代码落位与依赖影响」，并同步更新 `docs/code-map.md`（本文件仅在规则变化时更新）；`supabase/migrations/` 只前进不回改；依赖升级单独 PR。

## 9. 文档归属与同步（D1）

仓库 `docs/` 为单一事实来源；工作区文档只做索引、不复刻正文。跨目录修改先与归属人对齐（issue / PR 评论）。

| 路径                                                                                                                    | 维护者（归属）                                               | 内容                                   |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------- |
| `README.md`、`CONTRIBUTING.md`、`docs/ci/**`、`.github/**`、`turbo.json`、根工程配置 / `package.json`                   | 运维                                                         | CI、分支保护、工程基建、协作与命令口径 |
| `docs/architecture/**`                                                                                                  | 架构师（`glossary.md` 由文档与论文维护，变更按架构决议登记） | 架构决策、Q / DD、术语                 |
| `docs/review-checklist.md`、`docs/review-summary-template.md`、`docs/thesis/**`、`docs/guides/**`、`docs/evaluation/**` | 文档与论文                                                   | 审查标准、论文 / 指南 / 评测材料       |
| `docs/requirements/**`                                                                                                  | 产品经理                                                     | 需求与验收口径                         |
| `openspec/**`                                                                                                           | OpenSpec 负责人                                              | OpenSpec change 与 specs（不手造）     |
| `docs/conventions.md`、`docs/code-map.md`                                                                               | 代码库管理员                                                 | 本文与代码地图                         |
| `apps/**`、`packages/**`、`eval/**`、`supabase/**`                                                                      | 各模块负责角色（见 `docs/code-map.md` §5）                   | 业务代码、契约、评测、迁移             |

**同步触发**：

- 新增 / 移动包或目录、新增公共模块或重要入口 → 更新 `docs/code-map.md`（及本文件对应小节、边界检查允许清单）；
- 新增 / 修改依赖边或包边界 → 先经架构师确认，再同步 `docs/code-map.md`、本文件与边界检查规则 / 允许清单（运维）；
- 术语、字段、接口、编号、流程变化 → 同步 `docs/architecture/`、`@handout/contracts`、`docs/code-map.md` / 本文件（见 `docs/review-checklist.md` §5 D4）；
- OpenSpec change 归档前检查代码组织是否有变化，有则先更新 `docs/code-map.md`；
- 脚手架 PR → 落位后核对本文目录与包名，并更新 `docs/code-map.md` 的「状态」。

## 10. 变更记录

| 版本 | 日期       | 变更                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 依据                                                                                                                                                                                                                                                                                                                    |
| ---- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v1.0 | 2027-01-01 | 初版：并入架构师 FOMA-13 初始仓库布局 / 包边界 / 依赖方向 / 公共代码下沉规则，客户端、服务端与数据、RAG 与评测的包内目录与配置约定，及环境变量、本地开发、文档归属约定；与已合入的 `CONTRIBUTING.md`、`docs/ci/README.md`、`docs/review-checklist.md` 对齐                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | FOMA-13；架构师 `01a2d128-8c02-7b1e-a7c9-98f7903d3dac`、服务端与数据 `01a2d127-d8a5-7317-99f8-82426cc7bad9`、客户端开发 `01a2d128-4eb4-7117-9639-0b1aa8837fec`、RAG 与评测 `01a2d128-5543-7c80-90d5-c97b1c949785`；PR #6 / #7                                                                                           |
| v1.1 | 2027-01-01 | 同步 FOMA-14 定稿技术栈口径：oxlint + oxfmt（`.oxlintrc.json` / `.oxfmtrc.json`）取代 ESLint + Prettier；Next.js App Router 本机服务 + Route Handlers BFF 取代静态导出（渲染端隔离、BFF 只转发 + Supabase Auth 会话 + Realtime SSE）；Supabase Auth 取代自研 Bearer JWT；后端 MikroORM 直连 + 受限 RPC / Storage / pgmq / pg_cron；Electron Forge；Node 26；更新 `apps/web` / `apps/api` / `apps/desktop` 内部目录、包边界、依赖方向、环境变量与本地开发约定；边界检查规则实现方式登记为待拍板（不自行假设）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | FOMA-16；FOMA-14 定稿（`docs/architecture/tech-stack-architecture.md` v2、`decisions.md` 定稿口径、`glossary.md` v1.2）；FOMA-15 同步后的 `CONTRIBUTING.md` / `docs/ci/README.md`                                                                                                                                       |
| v1.2 | 2027-01-01 | §8 提交与 PR 同步自动 Squash 合并口径：审查通过且必需检查全绿、对话已解决后由代码审查机器人执行 `gh pr merge <PR号> --squash --auto` 自动 Squash 合并，不再需要项目负责人手动 Approve / 合并；实现者不得自行合并，异常由 Mika / 首领 / 运维处理，项目负责人保留最终干预权；rebase 到 FOMA-16 合入后的最新文本，保留 v1.1 技术栈新表述                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | FOMA-21；FOMA-19；`docs/ci/BRANCH_PROTECTION.md`、`CONTRIBUTING.md`                                                                                                                                                                                                                                                     |
| v1.3 | 2027-01-01 | §3「执行与同步」改为定稿：dependency-cruiser 唯一实现，根配置 `.dependency-cruiser.cjs`（允许清单归运维），折入根 `pnpm lint`（`lint` = `turbo run lint && pnpm run lint:boundaries`，保留 `lint:boundaries`），不新增 CI 必需检查；补充 dev/test 依赖豁免与模型 SDK 名单集中配置口径；定名 BFF / 服务端域（`src/app/api/**` + `src/server/**` + `src/middleware.ts`，`src/lib/` 仅纯前端）与双向隔离规则并同步 §4.2 目录树；§3 表格与 §4 对应小节补目录收紧（desktop preload 仅 `@handout/contracts` + Electron 运行时模块 `electron`、deterministic 仅 `src/main/**`、解析库仅 `parse/`；api 模型 SDK 与 Supabase / MikroORM / `pg`；`eval/` 禁止 `apps/*` 源码 / DB 客户端 / 模型 SDK）；新增 §3 注记（7 类人工评审 + 非字面量动态 import 兜底）；清掉旧版未定稿表述与易过期 issue 出处                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | FOMA-24；FOMA-16 定稿（架构师与运维意见一致，首领拍板）；`docs/code-map.md` v1.3                                                                                                                                                                                                                                        |
| v1.4 | 2027-01-01 | 同步细化工作流口径（FOMA-27）：开头「不在本文重复正文」列表补「工作流状态链（11 状态）、各 handler 与流转规则、作者提交 PR 后 / 移到「测试验收」前自查：`CONTRIBUTING.md` §1」；§8 新增「工作流与作者自查」约定（`requirements` 需求澄清=产品经理 → `planning` 计划中=OpenSpec 负责人（架构师把关）→ `todo` → `in_progress`（作者自查 `simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review`）→ `testing` 测试验收=测试与质量 → `to_verify` 待验收=首领小花颜 → `in_review` 终审=代码审查机器人 → `done`；简单任务可由首领直接从 `todo` / `in_progress` 推进到 `to_verify`（跳过需求澄清 / 计划中、不经 `testing`），常规路径仍为 `in_progress` → `testing` → `to_verify` → `in_review`；任一环节不通过退回 `in_progress` 交首领重派原实现者（`planning` 需求不清退回 `requirements`）；`in_review` 独立审查与作者自查不冲突）                                                                                                                                                                                                                                                                                                                                                                                                                      | FOMA-27；FOMA-27 描述与首领分派评论 `01a2d222-1e59-7a27-b09b-39e4d6ff925e`；`CONTRIBUTING.md` §1（FOMA-27 同步）                                                                                                                                                                                                        |
| v1.5 | 2027-01-02 | §7 同步模型来源核验口径（OpenCode Go 托管 API，DD-31 定稿）：环境变量候选名 `DEEPSEEK_API_KEY` / `BGE_M3_BASE_URL` 更新为 `OPENCODE_GO_API_KEY` / `OPENCODE_GO_BASE_URL`（生成 `deepseek-v4.1-flash` 与向量 `Qwen3-Embedding-8B` 共用，最终以 `.env.example` 与 DD-31 定稿为准）；补充模型来源与请求形态约定（`x-opencode-session`、自定义非通用 `User-Agent`、`dimensions: 1024` 仅在 `apps/api/src/model/**` 适配器内实现，不进日志 / trace / fixture；配置快照模型版本种子 `qwen3-embedding-8b` / `deepseek-v4.1-flash`；开发 / CI / 单测 / 契约联调 mock / stub）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | FOMA-32；模型来源核验评论 `01a2d28f-e229-710d-945c-d78725073aec`、架构师同步评论 `01a2d293-994b-77c3-ab93-d5f10ecd201f`；`docs/architecture/deferred-design.md` DD-31 / `decisions.md` Q-31（PR #31）                                                                                                                   |
| v1.6 | 2027-01-02 | §7 登记模块 5 报告服务端配置覆盖 5 个环境变量（`REPORT_MIN_SAMPLE_SIZE` 默认 10、`REPORT_EXPORT_RETENTION_DAYS` 默认 7、`REPORT_SIGNED_URL_TTL_SECONDS` 默认 300、`REPORT_CONFIDENCE_LEVEL` 可选（覆盖时重算 CI）、`REPORT_DRILLDOWN_PAGE_SIZE` 可选 1..100 默认 20），并补「报告配置覆盖」约定（仅 `apps/api/src/config/report-config.ts` 启动时读取校验、生效值写入报告 / 导出记录元数据、不做 workspace 级设置、不进配置快照）；新建根 `.env.example`（首版登记 `REPORT_*` 5 项，仅变量名 + 默认值 / 占位与说明，无任何真实值）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | FOMA-56；FOMA-35 计划定稿 v2 §3.2 / §3.4 C8（`01a2d5e0`）；架构师 C8 裁定（`01a2d5b9`）                                                                                                                                                                                                                                 |
| v1.7 | 2027-01-02 | 按架构师 PR #49 / #51 高风险复核交接（评论 `01a2d604-4607-7583-a000-faad5501d787`）同步：① §7 补登架构师确认的新增变量 **`RERANK_ENABLED`**（API 服务端，布尔串默认 `false`；`true` 时要求 `RERANK_BASE_URL` / `RERANK_API_KEY`（各可回退旧别名 `BGE_RERANKER_*`），`false` 时 `RERANK_*` / `BGE_RERANKER_*` 任一非空则启动校验失败），更新 `RERANK_BASE_URL` / `RERANK_API_KEY` 约束、§4.3 `ModelModule` 与启动期约定「空串与必填」；根 `.env.example` API 段由 14 项扩为 15 项（运维已在 PR #47 @ `b69a70e` 补登，架构师复核通过）；② §4.4 新增 `src/canonical/` 并校准 `canonicalJson` 表述（B-2 / B49-4 **方案 A**：单一实现落 `@handout/contracts/src/canonical/json.ts`（`canonicalJson` / `compareCodePoints`），`deterministic/src/structure/canonicalize.ts` 改 re-export，补跨包逐字节对照测试；`sha256Hex` 留 deterministic，契约不实现 SHA-256；deterministic 内两处 `sha256Hex` 去重列紧随 PR）；③ §4.3 / §4.7 补 `index_status` 口径（初版按复核意见写显式 `failed`；后经 PR #51 最终 head 校准为 DB 只存 `pendingIndex`                                                                                                                                                                                                                          | `ready`、`failed` / `absent` 为派生值，`pendingIndexCount` 计 `is_active and index_status='pendingIndex'`，见 v1.8）；④ §4.4 `AuthSession`/`realtime.ts`/`SYNC_REASON_CODES`（12 项）与 `sync-state.ts`口径同步；⑤`BFF_BASE_URL`保持「无路径或仅根路径`/`」，与 T1 `desktopRuntimeConfigSchema`（`root path only`）一致 | FOMA-37；架构师 PR #49 / #51 复核交接 `01a2d604-4607-7583-a000-faad5501d787`；PR #49（B-2 / B49-2 / B49-4 / B49-5、`RERANK_ENABLED`）、PR #51（B51-1 显式 `failed` 接受）、`01a2d5ca` / `01a2d5cc` |
| v1.8 | 2027-01-02 | rebase 到最新 main（`1edbe71`，含 FOMA-56 `REPORT_*` 5 项并入 §7 变量表与「报告配置覆盖」说明、`v1.6` 变更记录保留），并与 PR #49 @ `72e4f6a` / PR #51 @ `d30febf` 最终 head 实际口径对齐：① `chunk.index_status` DB 只存 `pendingIndex \| ready`（`failed` = `pendingIndex` 且 `index_error_code is not null`、`absent` = 无活跃片段 / 未同步，均为派生 / 契约侧值）；`HandoutStatusPort.pendingIndexCount` 计 `is_active and index_status='pendingIndex'`（T8）；② 切片 2 迁移共 5 个（`workspace_members_auth_hook` / `sync_index_tables` / `retrieval_rpc` / `queue_cron` / `storage_realtime_policies`）+ 5 份 `supabase/tests/rls_*.sql`（含 `rls_retrieval_rpc.sql`）+ 更新 `supabase/README.md`；③ `canonicalJson` / `compareCodePoints` 单一实现 `packages/contracts/src/canonical/json.ts`，`deterministic/src/structure/canonicalize.ts` re-export `canonicalJson`、`deterministic/src/text/code-point.ts` re-export `compareCodePoints`，跨包逐字节对照测试 `deterministic/test/canonical-parity.spec.ts`；`sha256Hex` 留 deterministic、契约不实现 SHA-256；④ `SYNC_REASON_CODES` 12 项（含 `SYNC_PAYLOAD_INCONSISTENT`）、`sync_record` 一批一行 + `pending_index_count` / `index_task_enqueued`、`RERANK_ENABLED`（API 15 项）均与最终 head 一致 | FOMA-37；rebase 解决与 PR #53（FOMA-56）冲突（保留双方内容）；PR #49 @ `72e4f6a`、PR #51 @ `d30febf`、`supabase/README.md` 与迁移注释；首领 `01a2d637-2e80-7da2-b108-aa507c4047db`；`docs/conventions.md` v1.7                                                                                                          |
