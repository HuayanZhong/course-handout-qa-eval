# 代码地图（Code Map）

- **归属与维护**：代码库管理员（职责 A4）。修改经 PR（标题 `FOMA-<编号>: ...`）。
- **用途**：目录 → 模块 → 负责角色 → 依赖关系的单一映射；查「某能力在哪个目录、归谁负责、能依赖谁、新代码放哪里」。
- **规则正文不重复**：包职责与边界、依赖方向、公共代码下沉、命名、环境变量等规则见 [`docs/conventions.md`](conventions.md)（§2–§8）；本文只做映射与索引。
- **当前状态（2027-01-01，FOMA-24 同步边界检查定稿口径）**：业务脚手架（根 `package.json`、`apps/*`、`packages/*`、`eval/`、`supabase/`）尚未入库。下表中「状态」为**规划**的条目是目标布局（依据架构师 FOMA-13「初始仓库布局与包边界 + 依赖方向」及各栈目录补充，并按 FOMA-14 定稿技术栈口径同步：Node 26、oxlint + oxfmt、Electron Forge、Next.js App Router 本机服务 + Route Handlers BFF、Supabase Auth、MikroORM；边界检查按 FOMA-16 定稿为 dependency-cruiser + `.dependency-cruiser.cjs` 折入根 `pnpm lint`，由 FOMA-25 落地）；**脚手架 PR 合入时由代码库管理员同步更新状态列与文件级入口**。
- **更新触发**：新增 / 移动包或目录；新增公共模块或重要入口；依赖边变化；OpenSpec change 归档前代码组织有变化；脚手架 PR 落位。

---

## 1. 顶层目录总览

| 路径 | 类型 / 包名 | 职责 | 负责角色 | 状态（2027-01-01） |
|---|---|---|---|---|
| `.github/workflows/ci.yml`、`pr-title.yml` | CI 工作流 | `detect` + `lint` / `format` / `typecheck` / `test` / `build`；PR 标题 `check-title` | 运维 | 已入库 |
| `.github/actions/setup-node-deps/` | 复用 Action | Node / pnpm 安装与缓存 | 运维 | 已入库 |
| `.github/pull_request_template.md` | PR 模板 | 四项质量检查结果、验收标准自查、高风险声明 | 运维 | 已入库 |
| `README.md`、`CONTRIBUTING.md` | 根文档 | 仓库说明、分支 / 提交 / PR / 命令与失败判据 | 运维 | 已入库 |
| `turbo.json`、`.editorconfig`、`.gitignore`、`.nvmrc`、`.vscode/` | 根配置 | Turborepo 任务骨架、格式基线、忽略规则、Node 版本 | 运维 | 已入库 |
| `package.json`、`pnpm-workspace.yaml`、`pnpm-lock.yaml`、`tsconfig.base.json`、根 `.oxlintrc.json` / `.oxfmtrc.json` | 根工程基建 | 工作区、根脚本（`lint` / `format:check` / `format` / `typecheck` / `test` / `build`；`lint` 折入边界检查见下行）、共享 TS / oxlint / oxfmt 配置 | 运维 | 规划（脚手架 PR） |
| `.dependency-cruiser.cjs`、根 `lint:boundaries` | 边界检查 | dependency-cruiser 唯一实现（根 devDependency 精确版本 + 根配置，允许清单归运维维护，规则 `name` 对应 `docs/conventions.md` §3 条目）；折入根 `pnpm lint`（`lint` = `turbo run lint && pnpm run lint:boundaries`），不新增 CI 必需检查 | 运维（规则与 §3 同源；允许边变更先经架构师确认） | 规划（FOMA-25，FOMA-23 脚手架后落地） |
| `docs/architecture/` | 架构文档 | 业务 / 技术架构、Q / DD、术语（`glossary.md`） | 架构师（`glossary.md` 由文档与论文维护） | 已入库 |
| `docs/ci/` | CI 文档 | CI 说明、脚手架接入契约、分支保护与合并清单 | 运维 | 已入库 |
| `docs/review-checklist.md`、`docs/review-summary-template.md` | 审查文档 | PR 审查标准、审查摘要固定字段与模板 | 文档与论文 | 已入库 |
| `docs/conventions.md` | 约定文档 | 开发与代码组织约定（A1–A6） | 代码库管理员 | 已入库 |
| `docs/code-map.md` | 代码地图 | 本文（A4） | 代码库管理员 | 已入库 |
| `docs/requirements/` | 需求文档 | 需求与验收口径 | 产品经理 | 规划（按需） |
| `docs/evaluation/`、`docs/guides/`、`docs/thesis/` | 论文 / 指南 / 评测材料 | 论文素材、使用 / 开发指南、评测材料 | 文档与论文 | 规划（按需） |
| `openspec/` | OpenSpec | change、设计与 specs（CLI 可用后落盘，不手造，DD-30） | OpenSpec 负责人 | 规划 |
| `apps/desktop/` | 应用（`desktop`） | Electron 主进程 + preload：本地能力唯一持有者 | 客户端开发 | 规划（首个骨架 PR） |
| `apps/web/` | 应用（`web`） | Next.js App Router 本机服务（页面运行于 Electron 渲染进程 + Route Handlers BFF，随 Electron 在本机运行、不单独部署）+ Shadcn UI + Tailwind CSS + ECharts | 客户端开发 | 规划（首个骨架 PR） |
| `apps/api/` | 应用（`api`） | NestJS + Zod + MikroORM 服务端：接入层 / 业务模块 / 确定性编排 / 模型适配层 | 服务端与数据 | 规划（首个骨架 PR） |
| `packages/contracts/` | 共享包（`@handout/contracts`） | Zod schema、类型、错误码 / outcome 枚举单一事实来源 | 服务端与数据（牵头）+ 客户端开发 + RAG 与评测 | 规划（首个骨架 PR） |
| `packages/deterministic/` | 共享包（`@handout/deterministic`，DET-PKG） | 纯确定性能力：结构建模、切分、编号、定位校验、RRF / 综合排序、指标、归因、快照比对 | RAG 与评测 + 客户端开发（DD-08） | 规划（首个骨架 PR） |
| `eval/` | 非 workspace 目录 | 评测集样例、基线 / 消融配置、评测与对比脚本 | RAG 与评测 | 规划 |
| `supabase/` | 数据层 | `migrations/`（表结构 + RLS + 索引）、`tests/rls_*.sql`、`seed.sql` | 服务端与数据 | 规划 |
| `LICENSE` | 许可 | 仓库许可 | 项目负责人 | 已入库 |

## 2. 应用层模块地图

### 2.1 `apps/desktop`（Electron 主进程 + preload）—— 负责：客户端开发

| 目录 | 架构节点 / 模块 | 职责 | 协作 / 共审 |
|---|---|---|---|
| `src/main/index.ts` | `MAIN` | 应用生命周期、窗口创建、Electron 安全基线（`contextIsolation` / `sandbox` / CSP / 导航拦截） | — |
| `src/main/ipc/` | `IPC` | 受控 IPC：通道注册、按域白名单分发、调用来源校验（仅主窗口）、Zod 入出参校验（契约来自 `@handout/contracts/ipc`） | 契约变更：服务端与数据（牵头） |
| `src/main/import/` | `IMP` | 文件对话框、类型 / 大小 / 内容哈希校验、复制入本地工作区、另存为；扫描版 / 损坏文件明确报错（不做 OCR） | — |
| `src/main/parse/` | `PARSE-WORKER` | 解析工作单元：`pdfjs-dist` / `mammoth` / `officeparser`（解析库仅此目录），产出结构树与规范化正文段落序列 | 与 RAG 与评测对齐切分输入契约 |
| `src/main/structure/` | `STRUCT` | 结构建模与人工校正编排（算法调用 `@handout/deterministic`，不另写一份） | RAG 与评测（共享确定性实现） |
| `src/main/workspace/` | `WORKSPACE` | 本地工作区（DD-07）：路径越界防护、版本 / 内容哈希、缓存失效与清理 | 服务端与数据（同步载荷边界） |
| `src/main/sync/` | `SYNC-COORD` | 同步协调器：同步开关权威状态（默认关闭，首次开启明示上传内容）、待同步变更集、重试、状态回写；关闭时不发起任何同步请求；同步请求统一经本机 BFF → HTTPS REST API（Supabase JWT）→ NestJS 转发 | 服务端与数据（`SyncModule` 接收契约）+ 客户端开发（BFF 转发） |
| `src/main/credentials/` | `CRED-ADAPTER` | 凭据适配器：系统凭据库（仅本地凭据，如有）；Supabase Auth 会话由本机 BFF 经 `@supabase/ssr` 管理，主进程不保存 refresh 凭据；不持 Supabase secret key / 模型密钥 | 服务端与数据（鉴权口径） |
| `src/main/export/` | 导出另存 | 受控另存与 `printToPDF`（PDF 导出由主进程完成） | 客户端开发（`apps/web` 触发） |
| `src/preload/` | `PRELOAD` | `contextBridge` 暴露领域级白名单方法；不暴露 raw `ipcRenderer` / 通用 `fs` / 任意路径；仅依赖 `@handout/contracts` 与 Electron 运行时模块 `electron`（白名单暴露 + schema 校验薄层；不引 `@handout/deterministic` 及其他共享包 / SDK） | 契约：服务端与数据（牵头） |
| `forge.config.*` | 打包配置 | Electron Forge 打包配置（高风险路径） | 运维（构建 / CI）+ 架构师复核 |
| `test/` | — | 主进程 / preload 测试（mock electron；临时目录作工作区） | 测试与质量（策略与验收，DD-26） |

- 目录级依赖收紧：`@handout/deterministic` 仅 `src/main/**`；`src/preload/**` 仅 `@handout/contracts`（Electron 运行时模块 `electron` 除外；不引 `@handout/deterministic` 及其他共享包 / SDK）；解析库仅 `src/main/parse/**`。

### 2.2 `apps/web`（Next.js App Router 本机服务：页面（Electron 渲染进程）+ Route Handlers BFF；Shadcn UI + Tailwind CSS + ECharts）—— 负责：客户端开发

| 目录 | 架构节点 / 模块 | 职责 | 协作 / 共审 |
|---|---|---|---|
| `src/app/` | `RENDERER` | Next.js App Router 页面（渲染端域；运行于 Electron 渲染进程，sandbox、无 Node / 文件权限）；经本地同源请求调用本机 BFF，不直连任何 Supabase 服务；不放 server-only 业务实现 | — |
| `src/app/api/` | `BFF` | Route Handlers（BFF / 服务端域）：随 Electron 在本机 Node 运行时运行、不单独部署；只做请求转发到 NestJS（HTTPS REST API）、Supabase Auth 会话与刷新（`supabase-js` + `@supabase/ssr`，publishable key）、Realtime 私有频道订阅转 SSE；不持 secret key、不做模型调用、不直连 PostgreSQL / Storage | 服务端与数据（API 契约 / 鉴权）+ 运维（打包）+ 架构师复核 |
| `src/server/` | `BFF` 服务端模块 | BFF 服务端专有模块（会话辅助、转发工具等；BFF / 服务端域，仅 Node 运行时）；不得被渲染端域 import，也不 import `components/`、`features/`、`app/` 页面与 `adapters/` | 服务端与数据（API 契约 / 鉴权） |
| `src/middleware.ts` | `BFF` 会话中间件 | Next.js middleware（BFF / 服务端域：Supabase Auth 会话刷新与路由守卫） | 服务端与数据（鉴权） |
| `src/components/` | `UI` | 通用组件与 Shadcn UI + Tailwind CSS（`ui/` 为 shadcn 生成组件；本期不拆 `packages/ui`） | — |
| `src/components/charts/` | `VIZ` | ECharts 封装与图表层：只做渲染、下钻、PNG / CSV 导出，不重算指标口径与聚合 | 服务端与数据 / RAG 与评测（指标口径由 `@handout/deterministic` 产出） |
| `src/features/` | 业务界面 | 按功能组织：`handout`、`structure`、`chunk`、`qa`、`dataset`、`config`、`evaluation`、`report` 等 | 对应服务端模块 owner |
| `src/adapters/` | `CADP` | 客户端适配层：`desktop.ts`（`window.desktopAPI` 经受控 IPC）+ `cloud.ts`（同源请求本机 BFF → NestJS HTTPS REST API，Supabase JWT 由 BFF 会话提供）；页面不裸调 `fetch` / IPC | 服务端与数据（API 契约） |
| `src/lib/` | — | 仅纯前端辅助（格式化、hooks、常量）；不放确定性算法、指标口径或 BFF / 服务端代码 | — |
| `next.config.*` | 打包配置 | Next.js 本机服务配置、CSP 等（高风险路径） | 运维（构建 / CI）+ 架构师复核 |
| `test/` | — | 组件 / 适配层测试（jsdom / happy-dom） | 测试与质量 |

- 域划分：**BFF / 服务端域** = `src/app/api/**` + `src/server/**` + `src/middleware.ts`；**渲染端域** = `src/**` 减去上述；`src/lib/` 仅纯前端。规则双向：渲染端域不得 import BFF 域；BFF 域不得 import `components/`、`features/`、`app/` 页面与 `adapters/`（只依赖 `@handout/contracts` + 服务端 npm 库）；Node 内置与 `@supabase/*` 只出现在 BFF 域；`electron` 与模型 SDK 在 `apps/web` 全域禁止。`'use client'` / `'server-only'` 指令不是 import 边，`server-only` 包 + Next.js 构建对客户端 bundle 的校验 + 评审作第二道防线。

### 2.3 `apps/api`（NestJS + Zod + MikroORM 服务端）—— 负责：服务端与数据

| 目录 | 架构节点 / 模块 | 职责 | 协作 / 共审 |
|---|---|---|---|
| `src/main.ts`、`src/app.module.ts` | 启动 | 应用入口、模块装配 | — |
| `src/access/` | `ACCESS`：`AUTH`、`ZOD`、`LOG-MASK`、`ERR-RESP`、`HEALTH`、`TRACE` | Supabase JWT 守卫（JWKS / getClaims 校验并解析 userId / workspaceId / 角色 claims）、Zod 校验管道、日志脱敏拦截器、统一错误 / 降级响应、`/health`、业务 trace | 鉴权 / 密钥 / 日志脱敏属高风险，需复核签字 |
| `src/modules/course/` | `CourseModule`（`Course`） | 课程、讲义、讲义版本、结构节点与片段元数据 | — |
| `src/modules/dataset/` | `DatasetModule`（`Dataset`） | 评测集版本、评测题项、金标证据、标注与裁决记录、CSV / JSON 导入校验 | RAG 与评测（评测集口径） |
| `src/modules/config/` | `ConfigModule`（`Config`） | 配置快照（不可变、append-only）、提示词版本、基线复制 | RAG 与评测（快照结构 / 提示词版本） |
| `src/modules/sync/` | `SyncModule`（`Sync`） | 同步接收：鉴权、Zod 校验、幂等，写同步记录与状态，落元数据 / 结构树 / 规范化正文段落 / 片段文本（`pendingIndex`）；在线问答与同步写入不走队列 | 客户端开发（同步协议） |
| `src/modules/index/` | `IndexModule`（`Index`） | 索引唯一写入方：确定性预分词 tsvector + BGE-M3 1024 维向量（pgvector），消费 pgmq 索引重建队列，记录版本并置 `ready`；片段变化触发增量 / 重建 | RAG 与评测（检索 / 向量行为） |
| `src/modules/retrieval/` | `RetrievalModule`（`Retrieval`） | 经受限 RPC（`match_chunks_vector` / `match_chunks_fts`）候选召回 → RRF 融合 → 综合排序（相似度 + 章节邻近性）→ 可选模型重排 → top 5～8 | RAG 与评测（检索行为与参数） |
| `src/modules/qa/` | `QaModule`（`Qa`） | 问答编排：结构化输出 + 定位校验门控、重生成 ≤1 次、逐条删引用 / 整答降级、写问答记录与在线校验记录（不含支持度结果） | RAG 与评测（问答状态机与提示词版本） |
| `src/modules/evaluation/` | `EvaluationModule`（`Evaluation`） | 评测批次评估：定位校验 + 支持度初判 / 忠实度（仅评测批次，写入评测批次校验记录）+ 指标统计 + 错误归因 | RAG 与评测（指标口径 / 支持度协议） |
| `src/modules/experiment/` | `ExperimentModule`（`Experiment`） | 评测批次调度：创建前校验同步与索引 ready、绑定评测集版本 + 配置快照、批次记录与 pgmq 入队同事务、消费队列（断点续跑 / 重试）、批量回放同一问答入口、实验对比 | RAG 与评测（实验变量与对比口径） |
| `src/modules/report/` | `ReportModule`（`Report`） | 报告聚合查询（受限 RPC sum / count 聚合）、下钻到问题与片段、导出数据；导出产物上传 Supabase Storage 私有桶（RLS + 短时签名 URL，含引文先脱敏） | 客户端开发（图表数据契约） |
| `src/deterministic/` | `DET-CORE` 编排 | 调用 `@handout/deterministic` 做定位校验、RRF、综合排序、指标、归因、快照比对；只编排不重写 | RAG 与评测（算法口径） |
| `src/model/` | `MODEL-ADAPTER` | 唯一模型调用处：LangChain.js 调用与结构化输出解析；五处模型调用（查询改写可选、Embedding、重排可选、生成、支持度初判 / 忠实度） | RAG 与评测（提示词 / 调用行为） |
| `src/model/prompts/` | 提示词 | 提示词模板与版本注册表（`qa` / `regenerate` / `queryRewrite` / `supportJudge` / `faithfulness`）；版本进配置快照 | RAG 与评测（提示词版本，高风险） |
| `src/config/` | 启动期配置 | 环境变量读取与 Zod 校验（schema 在 `@handout/contracts`） | 运维（变量名与 `.env.example`） |
| `src/database/` | 数据访问 | MikroORM 直连 Supabase PostgreSQL、事务、请求级 RLS 上下文（每请求事务 `SET LOCAL role authenticated` + `request.jwt.claims`）与显式 workspace 过滤；受限 RPC、Storage / pgmq / Realtime 服务端调用 | 服务端与数据（高风险：RLS / 鉴权） |
| `test/` | — | 单测（mock 模型 provider / MikroORM / Supabase 服务）+ 契约测试 | 测试与质量 |

- 目录级依赖收紧：模型 SDK 仅 `src/model/**`；`@supabase/supabase-js`、`@mikro-orm/*`、`pg` 仅 `src/database/**` + `src/access/**`（JWKS / getClaims）；`next`、`react`、`electron`、`@supabase/ssr` 在 `apps/api` 全域禁止。

### 2.4 `packages/contracts`（`@handout/contracts`）—— 牵头：服务端与数据；共建：客户端开发、RAG 与评测

| 目录 | 内容 | 主要消费方 |
|---|---|---|
| `src/api/` | API 入参 / 出参、统一响应结构 | `apps/api`、`apps/web`（经 `adapters/`）、`eval/` |
| `src/model/` | 模型结构化输出 schema（答案 / 引用编号 / 引用原文 / 依据说明等） | `apps/api`（`model/`、`qa/`、`evaluation/`） |
| `src/dataset/` | 评测集导入、评测题项、金标证据、标注与裁决记录 schema | `apps/api`（`dataset/`、`experiment/`）、`eval/`、`apps/web` |
| `src/config/` | 启动期配置与配置快照 schema（split / retrieval / model / prompt / tokenizer / qa / evaluation） | `apps/api`（`src/config/`）、`apps/desktop`、`eval/` |
| `src/ipc/` | 受控 IPC 通道名与入出参 schema | `apps/desktop`（`main/ipc/`、`preload/`）、`apps/web`（`adapters/desktop.ts`） |
| `src/errors/` | 错误码、`outcome` 四值、统一错误 / 降级响应结构 | 全端（桌面 / 渲染 / 服务端 / 评测） |
| `src/index.ts`、`package.json#exports` | 唯一公共出口与显式子路径（如 `@handout/contracts/ipc`） | 所有消费方 |
| `test/` | schema 单测（合法 / 非法样例） | — |

- 契约变更属高风险路径（`docs/review-checklist.md` §4.4），破坏性变更先经架构师确认并在 PR 写明改前 / 改后与影响方。

### 2.5 `packages/deterministic`（`@handout/deterministic`，DET-PKG）—— 负责：RAG 与评测 + 客户端开发（DD-08）

| 目录 | 内容 | 主要使用方 |
|---|---|---|
| `src/structure/` | 结构树模型、父子 / 页码 / 字符区间、人工校正应用 | `apps/desktop`（`main/structure/`）、`apps/api`（`deterministic/`） |
| `src/split/` | 结构感知切分 + 固定长度基线切分（500 / 800 / 1000 字、重叠 100 字；共用接口） | `apps/desktop`（本地切分 / 片段检查）、`apps/api`（同步后重切 / 基线评测）、`eval/` |
| `src/citation/` | 稳定片段编号、定位校验（编号 / 原文 / 页码）、逐条删引用判定 | `apps/api`（`qa/` 在线门控、`evaluation/`）、`apps/desktop`（离线定位校验） |
| `src/retrieval/` | RRF 融合、综合排序（相似度 + 章节邻近性）、确定性预分词与分词器版本接口 | `apps/api`（`index/`、`retrieval/`）、`eval/` |
| `src/metrics/` | 指标函数（引用精确率 / 召回率 / F1、支持率、无依据引用率、检索命中率、MRR、回答忠实度）、错误归因、聚合统计（均值 / 置信区间） | `apps/api`（`evaluation/`、`experiment/`、`report/`）、`apps/desktop`（离线统计）、`eval/` |
| `src/config/` | 确定性默认值、版本常量、配置快照比对（不读环境变量；不含提示词正文） | `apps/api`（`config/`）、`eval/` |
| `src/index.ts` | 唯一公共出口 | 所有消费方 |
| `test/` 或 `src/**/*.spec.ts` | 边界用例 + 手算指标样例（合成 / 脱敏） | — |

- 包名说明：各栈评论中的 `packages/rag-core` / `packages/rag-*` / `packages/det-*` 均指本包；`src/eval/` 子目录在本包内统一为 `src/metrics/`；`prompts/` 不属本包（归 `apps/api/src/model/prompts/`）。
- 纯函数、零 I/O、零模型依赖；算法 / 指标口径变更属高风险路径（需附「同评测集同配置」对比或说明不可比原因）。

### 2.6 `eval/`（评测集、基线 / 消融与实验脚本）—— 负责：RAG 与评测

| 路径 | 内容 |
|---|---|
| `README.md`、`taxonomy.md` | 运行与复现步骤；问题类型、错误类型、指标口径定义（术语遵循 `glossary.md`） |
| `datasets/<version>/manifest.json` | 评测集版本（不可变；合成 / 脱敏样例；`datasetVersion`、`schemaVersion`、计数、文件 sha256） |
| `configs/` | 实验配置快照（固定长度基线 500 / 800 / 1000 字·重叠 100 字；结构感知；切分预算 / 重排开关 / 引用提示消融） |
| `scripts/` | 评测批次、基线对比、消融脚本（独立命令，不进 `pnpm test` 门禁） |
| `fixtures/` | 单测 / 脚本用小样本（合成 / 脱敏） |
| `results/` | 默认忽略；仅脱敏汇总 / 失败案例按 issue 附件或固定路径归档 |

- 非 workspace 包；通过 HTTP 调用 `apps/api`，可 import `@handout/contracts` / `@handout/deterministic`；不复制确定性实现或指标公式；禁止 import `apps/*` 源码、数据库客户端（`pg` / `postgres` / `mikroorm`）与模型 SDK（模型调用只在 `apps/api/src/model/`，`eval/` 走 HTTP 调 `apps/api`）。

### 2.7 `supabase/`（数据层）—— 负责：服务端与数据

| 路径 | 内容 |
|---|---|
| `migrations/<YYYYMMDDHHMMSS>_<snake_case>.sql` | 表结构 + RLS 策略 + 索引同 PR；只前进不回改；不直接改云端 |
| `tests/rls_*.sql` | RLS 与约束校验 SQL（合成数据）：无 claims 查不到行、跨 workspace 0 行、本 workspace 可读写；无凭据时写明「待执行」+ 步骤 + 人工签字 |
| `seed.sql` | 仅合成 / 脱敏小样本 |

- 数据模型与 RLS 属高风险路径（服务端与数据人工复核签字；涉密或跨模块再升级架构师 / 首领）。

## 3. 依赖关系与外部触达点

### 3.1 包依赖（允许边，禁止边见 `docs/conventions.md` §3）

```mermaid
title="包依赖与外部触达（目标布局）"
flowchart LR
  desktop["apps/desktop"] --> contracts["@handout/contracts"]
  desktop --> deterministic["@handout/deterministic"]
  web["apps/web"] --> contracts
  api["apps/api"] --> contracts
  api --> deterministic
  deterministic --> contracts
  ev["eval/ (非 workspace)"] -.-> api
  ev -.-> contracts
  ev -.-> deterministic
  desktop -. "Electron Forge 打包 web 构建产物 + 运行期经本机 BFF 转发（非源码 import）" .-> web
```

| 包 / 目录 | 被本仓库哪些单元依赖 | 是否可被外部直接运行 |
|---|---|---|
| `@handout/contracts` | `apps/desktop`、`apps/web`、`apps/api`、`@handout/deterministic`、`eval/` | 否（纯源码包） |
| `@handout/deterministic` | `apps/desktop`、`apps/api`、`eval/`（**不含 `apps/web`**） | 否（纯源码包） |
| `apps/desktop` / `apps/web` / `apps/api` | 无其他 workspace 包依赖 | 各自应用；`apps/web` 的 Next.js 本机服务构建产物随 Electron Forge 打包进桌面应用（由 `apps/desktop` 打包消费）；运行期主进程同步请求经本机 BFF 转发（HTTP，非源码 import） |

### 3.2 外部系统与出域点（谁可以触达）

| 外部系统 / 出域点 | 唯一触达方（目标落位） | 约束 |
|---|---|---|
| Supabase PostgreSQL（+ pgvector HNSW / 全文 GIN / 受限 RPC）+ Vault（信任域 B） | `apps/api`（`src/database/` 经 MikroORM 直连、各业务模块） | `apps/desktop`、`apps/web`（页面与 BFF）不直连数据库 / Storage；`eval/` 不直连生产库；secret key 与模型密钥仅在服务端运行时 / Vault；不向前端暴露 PostgREST / Data API |
| Supabase Auth（登录 / 会话刷新 / JWT 校验） | 会话与刷新：`apps/web` BFF / 服务端域（`src/app/api/**` + `src/server/**` + `src/middleware.ts`，`supabase-js` + `@supabase/ssr`，publishable key）；JWT 校验：`apps/api/src/access/`（JWKS / getClaims） | 认证唯一入口；渲染进程不直连 Supabase Auth；secret key 仅服务端；Auth 会话不下发至渲染进程页面脚本；旧 anon / service_role key 不再使用 |
| Supabase Storage / Realtime / Queues（pgmq）+ Cron（pg_cron） | `apps/api`（Storage 仅服务端写入、pgmq 消费、更新 Realtime 状态）；Realtime 私有频道订阅转 SSE：`apps/web` BFF / 服务端域 | 渲染进程不直连；Storage 不存原始讲义、含引文导出先脱敏；Cron 只做库内定时维护，不做模型调用、不隐式触发评测 |
| 模型服务（`EGRESS-MODEL`：DeepSeek、BGE-M3、可选 reranker） | `apps/api/src/model/` | 仅模型适配层可引入模型 SDK / 供应商 HTTP；`apps/web`（页面与 BFF）、`apps/desktop`、`@handout/deterministic`、`eval/` 不得直调模型；不接入 LangSmith / Tavily 等外部服务 |
| 本地文件系统 / 原始讲义 | `apps/desktop/src/main/{import,workspace,parse,export}/` | 原始讲义与解析中间结果只落本地工作区，默认不上云；不入仓库 |
| OS 系统凭据库（`CRED-STORE`） | `apps/desktop/src/main/credentials/` | 只存本地凭据（如有）；Supabase Auth 会话由 BFF 管理，不保存 refresh 凭据；Supabase secret key / 模型密钥不存此处 |
| 渲染端 → 本地能力（受控 IPC） | `apps/web/src/adapters/desktop.ts` → `preload/` → `apps/desktop/src/main/ipc/` | 白名单方法 + Zod 契约；不暴露 raw `ipcRenderer` / 通用 `fs`；仅主窗口来源 |
| 渲染端 → 本机 BFF（同源请求） | `apps/web` 页面（经 `src/adapters/cloud.ts` 等）→ `apps/web` BFF / 服务端域（`src/app/api/**` + `src/server/**` + `src/middleware.ts`） | 界面所有后端请求的唯一入口；BFF 只做转发、Supabase Auth 会话与 Realtime SSE；不持 secret key、不做模型调用、不直连数据库 / Storage |
| 界面 / 主进程 → 服务端业务 API（HTTPS REST） | `apps/web` BFF / 服务端域 → `apps/api`（携带 Supabase JWT）；主进程同步与业务请求同样经本机 BFF 转发 | 统一链路：界面 / 主进程经本机 BFF → HTTPS REST API（Supabase JWT）→ NestJS；渲染进程与主进程不直连 NestJS；属受鉴权约束的业务通路，不属同步数据出域 |
| 主进程 → 同步变更集（`EGRESS-SYNC`） | `apps/desktop/src/main/sync/` → 本机 BFF → `apps/api/src/modules/sync/` | 同步开关默认关闭；关闭时不发起任何同步请求；载荷按 Q-11 清单，不含原始讲义本体 / 版面坐标 / 临时文件 / 向量 |
| 评测 / 实验脚本 → `apps/api` | `eval/scripts/` | 独立命令运行，不进 PR 的 `pnpm test` 门禁；不访问真实模型 / 生产库做单测 |

## 4. 核心链路 → 代码落位

| 能力 / 环节（项目核心模块） | 主要落位 |
|---|---|
| 模块 1：讲义解析与结构建模（`PARSE-WORKER`、`STRUCT`、`WORKSPACE`） | 解析与编排：`apps/desktop/src/main/{import,parse,structure,workspace}/`；结构模型与校正纯函数：`packages/deterministic/src/structure/`；契约：`packages/contracts/src/{api,ipc,errors}/` |
| 模块 2：结构感知切分引擎（`split`、`chunk`、稳定编号） | 算法：`packages/deterministic/src/{split,citation}/`；本地执行：`apps/desktop/src/main/structure/`（或专责切分调用域）；服务端同步后重切 / 基线：`apps/api/src/deterministic/` + `modules/config/`、`modules/experiment/` |
| 按需同步与索引（`SYNC-COORD`、`SYNC`、`INDEX`） | 客户端：`apps/desktop/src/main/sync/`（经本机 BFF 转发）；本机 BFF：`apps/web` BFF / 服务端域（`src/app/api/**` + `src/server/**` + `src/middleware.ts`）；服务端：`apps/api/src/modules/{sync,index}/`；数据层：`supabase/migrations/`（表 + RLS + HNSW / GIN 索引）+ pgmq 索引重建队列；契约：`packages/contracts/src/api/` |
| 模块 3：RAG 检索与问答（`Retrieval`、`Qa`、`MODEL-ADAPTER`） | 界面：`apps/web/src/features/qa/`（经 `src/adapters/cloud.ts` → 本机 BFF）；服务端编排：`apps/api/src/modules/{retrieval,qa}/`（RPC 候选召回 + `@handout/deterministic` 融合 / 排序）；确定性：`packages/deterministic/src/{retrieval,citation}/`；模型调用与提示词：`apps/api/src/model/`（含 `prompts/`） |
| 模块 4：引用准确性评估（`Evaluation`、`Experiment`、指标） | 服务端：`apps/api/src/modules/{evaluation,experiment}/`；确定性：`packages/deterministic/src/{citation,metrics}/`；评测集与配置：`apps/api/src/modules/{dataset,config}/` + `eval/{datasets,configs}/` |
| 模块 5：可视化分析报告（`Report`、`VIZ`） | 服务端聚合 / 下钻：`apps/api/src/modules/report/`（受限 RPC 聚合）+ 导出产物上传 Supabase Storage；前端图表与导出：`apps/web/src/features/report/`、`src/components/charts/`（经本机 BFF）、主进程 PDF：`apps/desktop/src/main/export/`；指标口径：`packages/deterministic/src/metrics/` |
| 模块 6：数据集与配置管理（`Dataset`、`Config`、配置快照 / 基线） | 服务端：`apps/api/src/modules/{dataset,config}/`；界面：`apps/web/src/features/{dataset,config}/`；契约：`packages/contracts/src/{dataset,config}/`；评测集样例与配置：`eval/{datasets,configs}/` |
| 模块 7：系统集成与隐私保护（`ACCESS`、`AUTH`、`LOG-MASK`、`CRED-ADAPTER`、`BFF`、RLS） | 服务端：`apps/api/src/access/`、`src/database/`、`supabase/{migrations,tests}/`；客户端：`apps/desktop/src/main/credentials/`、`apps/desktop/src/preload/`、`apps/web/src/adapters/`、`apps/web` BFF / 服务端域（`src/app/api/**` + `src/server/**` + `src/middleware.ts`）；错误码：`packages/contracts/src/errors/` |
| 评测实验闭环（基线 / 消融、可复现记录） | 编排：`apps/api/src/modules/{experiment,config,report}/`；脚本与配置：`eval/{configs,scripts,datasets}/`；统计：`packages/deterministic/src/metrics/` |

## 5. 负责角色索引

| 负责角色 | 主要范围（目录 / 文档） | 说明 |
|---|---|---|
| 架构师 | `docs/architecture/**`；包边界 / 依赖图 / 公共契约与新增包的定稿与复核 | 高风险路径人工复核签字； `glossary.md` 变更按架构决议登记 |
| 服务端与数据 | `apps/api/**`、`supabase/**`、`packages/contracts/**`（牵头） | 鉴权（Supabase Auth / JWT 校验）/ RLS / 迁移 / MikroORM 数据访问 / 模型适配层 / 日志脱敏高风险复核 |
| RAG 与评测 | `packages/deterministic/**`（与客户端开发共有）、`eval/**`、`apps/api` 的 `index/`、`retrieval/`、`qa/`、`evaluation/`、`experiment/` 业务行为、提示词与配置快照结构 | 切分 / 检索 / 问答状态机 / 指标口径 / 支持度协议高风险复核 |
| 客户端开发 | `apps/desktop/**`、`apps/web/**`（页面 + Route Handlers BFF）、`packages/deterministic/**`（本地部分，与 RAG 与评测共有） | IPC 白名单、同步协调器、本地工作区、BFF 会话与转发、图表渲染；打包配置（Electron Forge / Next.js）高风险复核 |
| 测试与质量 | 验收与测试策略（DD-26）；测试代码由各模块 owner 与测试与质量协作维护，随包放 `test/` / `*.spec.ts` | 暂不单设独立目录；E2E 后续另立工作流 |
| 运维 | `.github/**`、`turbo.json`、根 `package.json` / 配置、`.dependency-cruiser.cjs` 与根 `lint:boundaries`（允许清单）、`README.md`、`CONTRIBUTING.md`、`docs/ci/**` | CI、分支保护、工程基建、依赖与安全门禁、边界检查落地（规则与 `docs/conventions.md` §3 同源） |
| 文档与论文 | `docs/review-checklist.md`、`docs/review-summary-template.md`、`docs/thesis/**`、`docs/guides/**`、`docs/evaluation/**`、`docs/architecture/glossary.md`（维护） | 审查标准、论文 / 指南 / 评测材料、术语表维护 |
| 产品经理 | `docs/requirements/**` | 需求与验收口径 |
| OpenSpec 负责人 | `openspec/**` | change / design / specs / tasks 与归档 |
| 代码库管理员 | `docs/conventions.md`、`docs/code-map.md` | 仓库约定、代码地图、依赖治理建议、阶段末巡检（A1–A7） |
| 代码审查机器人 | 无代码目录（只读仓库 + PR 审查 + 审查通过后自动合并） | `in_review` 终审：审查摘要、行内意见；不改业务代码；审查通过且必需检查全绿、审查对话已解决后执行 `gh pr merge <PR号> --squash --auto` 自动 Squash 合并（见 `docs/ci/BRANCH_PROTECTION.md`） |
| 智能体优化师 | 无代码目录 | agent instructions / 技能 / 协作配置（改前 / 改后留档） |
| 项目负责人 / 首领（小花颜） | 范围与流程决策、最终干预权 | 合并由代码审查机器人审查通过后自动 Squash 合并（实现者不得自行合并）；合并被拒或异常由 Mika / 首领 / 运维处理，项目负责人保留最终干预权；首领分派与验收 |

## 6. 未决与后续同步

1. **脚手架 PR**：落位 `apps/*`、`packages/*`、根 `package.json` / `pnpm-workspace.yaml` / `tsconfig.base.json` / `.oxlintrc.json` / `.oxfmtrc.json` 后，由代码库管理员更新本文 §1 状态列与 §2 文件级入口，并核对边界检查允许清单（运维）与本文件一致。
2. **`eval/` 与 `.gitignore`**：`eval/results/` 默认忽略（当前根 `.gitignore` 尚未包含，随工程基建 PR 由运维补充）；`eval/` 脚本执行方式（`tsx` / 独立 `package.json`）由脚手架 PR 与 RAG 与评测定稿。
3. **`packages/deterministic` 内部拆分**：是否拆子包（如 `retrieval` / `metrics`）留到首次出现跨包消费或体量需要时评估（架构师遗留①）。
4. **字段级键名**：`chunkId`、页码 / 字符区间等具体键名以 `packages/contracts` 首个 PR 与阶段 3 详细设计定稿为准（架构师遗留②）；不属本文件范围，定稿后同步更新相关映射。
5. **`docs/` 归属目录**：`docs/requirements/`、`docs/evaluation/`、`docs/guides/`、`docs/thesis/`、`openspec/` 目前尚未入库，属按需创建；首次创建时在本文 §1 更新状态。
6. **文档索引**：`README.md` 的文档索引链接 `docs/conventions.md` 与 `docs/code-map.md` 由运维 / 文档与论文后续 PR 补充（`README.md` 归运维）。
7. **边界检查规则实现方式（已定稿，FOMA-16，2027-01-01）**：dependency-cruiser 作为唯一实现，根 devDependency 精确版本 + 根配置 `.dependency-cruiser.cjs`（允许清单归运维维护，规则 `name` 对应 `docs/conventions.md` §3 条目），折入根 `pnpm lint`（`package.json#scripts.lint` = `turbo run lint && pnpm run lint:boundaries`，保留 `lint:boundaries` 用于局部调试）；`ci.yml`、`turbo.json`、ruleset 与六项必需检查不变。静态检查只判源码 import 边，人工评审 / 高风险复核范围见 `docs/conventions.md` §3 注记。落地由 **FOMA-25** 在 FOMA-23 脚手架后执行；落位后更新本文 §1 边界检查行状态（规划 → 已入库）与允许清单核对。

## 7. 变更记录

| 版本 | 日期 | 变更 | 依据 |
|---|---|---|---|
| v1.0 | 2027-01-01 | 初版：顶层目录总览、三个应用与两个共享包 / `eval/` / `supabase/` 模块地图、依赖与外部触达点、核心链路落位、负责角色索引、未决事项；标注脚手架未落位状态 | FOMA-13；架构师 `01a2d128-8c02-7b1e-a7c9-98f7903d3dac`、服务端与数据 `01a2d127-d8a5-7317-99f8-82426cc7bad9`、客户端开发 `01a2d128-4eb4-7117-9639-0b1aa8837fec`、RAG 与评测 `01a2d128-5543-7c80-90d5-c97b1c949785` |
| v1.1 | 2027-01-01 | 同步 FOMA-14 定稿技术栈口径：oxlint + oxfmt（根 `.oxlintrc.json` / `.oxfmtrc.json`）取代 ESLint + Prettier；Next.js App Router 本机服务 + Route Handlers BFF（随 Electron 本机运行、不单独部署）取代静态导出；Supabase Auth（BFF 会话 / NestJS JWKS / getClaims）取代 Bearer JWT；后端补 MikroORM 与 Supabase 服务清单（RPC / Storage / Realtime / pgmq / pg_cron / Vault）；桌面打包 Electron Forge；Node 26；更新 `apps/desktop` / `apps/web` / `apps/api` 模块地图、依赖与外部触达点；关闭原「Node 22 与 `.nvmrc` 不一致待运维确认」项；新增「边界检查规则实现方式待拍板」 | FOMA-16；FOMA-14 定稿（`docs/architecture/tech-stack-architecture.md` v2、`decisions.md` Q-29 / Q-30、`glossary.md` v1.2）；`CONTRIBUTING.md`、`docs/ci/README.md`（FOMA-15 同步） |
| v1.2 | 2027-01-01 | 同步自动 Squash 合并口径：§5 代码审查机器人改为审查通过且必需检查全绿、对话已解决后自动执行 `gh pr merge <PR号> --squash --auto`；项目负责人 / 首领去掉手动合并，改为流程决策与最终干预权；rebase 到 FOMA-16 合入后的最新文本，保留 v1.1 技术栈新表述 | FOMA-21；FOMA-19；`docs/ci/BRANCH_PROTECTION.md`、`CONTRIBUTING.md` |
| v1.3 | 2027-01-01 | 同步 FOMA-16 边界检查定稿口径：§6 未决第 7 项改为已定稿（dependency-cruiser + `.dependency-cruiser.cjs` 折入根 `pnpm lint`，FOMA-25 落地）；§1 补边界检查行（规划，FOMA-25）并更新根工程基建说明；§2.2 补 `src/server/` 与 `src/middleware.ts`、定义 BFF / 服务端域与渲染端域双向隔离、`src/lib/` 改为仅纯前端；§2.1 / §2.3 / §2.6 / §3.2 / §4 / §5 同步目录收紧（preload 仅 `@handout/contracts` + Electron 运行时模块 `electron`、desktop deterministic 仅 `src/main/**`、解析库仅 `parse/`、api 模型 SDK / Supabase / MikroORM / `pg` 收紧、`eval/` 禁止 `apps/*` 源码 / DB 客户端 / 模型 SDK）与 BFF 域路径、运维边界检查职责 | FOMA-24；FOMA-16 定稿（架构师与运维意见一致，首领拍板）；`docs/conventions.md` v1.3 |
