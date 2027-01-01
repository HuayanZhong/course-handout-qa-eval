# 开发与代码组织约定

- **归属与维护**：代码库管理员（职责 A1–A7）。修改经 PR（标题 `FOMA-<编号>: ...`），不直接改业务代码、CI / Turborepo 配置；涉及包边界、依赖方向、新增包或公共契约的调整先经架构师确认（高风险路径，见 [`docs/review-checklist.md`](review-checklist.md) §4.4）。
- **适用范围**：本仓库全部代码与文档目录（`apps/`、`packages/`、`eval/`、`supabase/`、`docs/`、`openspec/`）以及根工程配置的使用方式。
- **当前状态（2027-01-01，FOMA-13 初始版本）**：业务脚手架（根 `package.json`、`apps/*`、`packages/*`）尚未入库。本文是**首个骨架 PR 前生效的初始约定**；目录与包边界以架构师 FOMA-13 定稿的「初始仓库布局与包边界 + 依赖方向」为基础，并入各栈的目录与配置补充。标注「规划」的目录以本文与 [`docs/code-map.md`](code-map.md) 为目标布局，脚手架 PR 合入时同步核对并更新 `docs/code-map.md`。
- **本文只写约定与规则**；目录 → 模块 → 负责角色 → 依赖关系的逐项映射见 [`docs/code-map.md`](code-map.md)。以下内容不在本文重复正文，以对应文档为准：
  - 分支命名、Conventional Commits、PR 标题 / 模板、合并方式、四项质量检查命令与失败判据：`CONTRIBUTING.md`；
  - CI 工作流、脚手架接入契约、分支保护：`docs/ci/README.md`、`docs/ci/BRANCH_PROTECTION.md`；
  - 审查标准、审查摘要固定字段、高风险路径与人工复核签字：`docs/review-checklist.md`、`docs/review-summary-template.md`；
  - 架构决策、边界与取舍、术语：`docs/architecture/`（`tech-stack-architecture.md`、`decisions.md`、`deferred-design.md`、`glossary.md`）。

---

## 1. 仓库目录布局

```text
course-handout-qa-eval/
├── apps/
│   ├── desktop/                 # 包名 desktop：Electron 主进程 + preload（本地能力唯一持有者）
│   ├── web/                     # 包名 web：Next.js 静态导出 + Shadcn UI + ECharts（Electron 渲染进程）
│   └── api/                     # 包名 api：NestJS 服务端（接入层 / 业务模块 / 确定性编排 / 模型适配层）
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
├── turbo.json / package.json / pnpm-workspace.yaml / tsconfig.base.json / eslint / prettier / .prettierignore / .nvmrc  # 工程基建（运维；脚手架 PR 落位）
├── CONTRIBUTING.md / README.md  # 协作约定与仓库说明（运维）
└── LICENSE / .editorconfig / .gitignore
```

- **包管理器与版本**：统一使用 **pnpm**（版本由根 `packageManager` 字段固定，只提交 `pnpm-lock.yaml`）；Node 版本以根 `.nvmrc` 为准（文档中不写死具体版本号，避免与配置漂移）。根命令为 `pnpm lint`、`pnpm format:check`（修复 `pnpm format`）、`pnpm typecheck`、`pnpm test`、`pnpm build`，口径见 `CONTRIBUTING.md` §5 与 `docs/ci/README.md`。
- **包名**：`apps/*` 保持 `desktop` / `web` / `api`（与 `pnpm --filter web`、`--filter api` 等示例一致，不加 scope）；共享包统一 `@handout/*` 作用域。FOMA-12 v2 / 各栈评论中的 `packages/rag-*`、`packages/rag-core` 即 `packages/deterministic`（DET-PKG），`packages/det-*` 同指该包，**不另建 `rag-core` / `det-*`**。
- **不新建的包**：本期不建 `packages/ui`（UI 组件当前只服务 `apps/web`，先放 `apps/web/src/components/`）、不建 `packages/config`（ESLint / Prettier / TS 配置先放仓库根）；出现第二个消费方时按 §5 流程评估。禁止 `shared` / `common` / `utils` 类杂项包。
- **包内目录**按「层 / 域」组织，见 §4；包内子目录名称属于本约定维护的细则，脚手架 PR 或后续 PR 可微调（同步本文与 `docs/code-map.md`）；**包名、包边界与依赖方向变更须经架构师确认**。

## 2. 包职责与边界

| 单元 | 职责（对应架构节点） | 允许依赖 | 禁止 / 不承载 |
|---|---|---|---|
| `apps/desktop` | `MAIN` + `PRELOAD`：受控 IPC、导入与文件服务、解析工作单元（pdfjs-dist / mammoth / officeparser）、结构建模与人工校正编排、本地工作区、同步协调器、凭据适配器（系统凭据库） | `@handout/contracts`、`@handout/deterministic` | 不 import `apps/web` / `apps/api` 源码；主进程不直连 Supabase、不持 Supabase 凭据与模型密钥；不放服务端 / 评测业务；不做模型调用 |
| `apps/web` | `RENDERER`：界面层、图表层（ECharts 渲染 / 下钻 / PNG/CSV 导出）、客户端适配层（桌面适配器 `window.desktopAPI` + 云端适配器 HTTPS → NestJS）；PDF 导出经受控 IPC 由主进程 `printToPDF` | 仅 `@handout/contracts` | 不 import `@handout/deterministic`（渲染端不重算切分 / 定位 / 指标）；不 import Node / Electron 原生模块、`fs`、`ipcRenderer`；不直连 Supabase、不调模型 API；不持任何密钥；不 import `apps/desktop` / `apps/api` |
| `apps/api` | `ACCESS` + `BIZ` + `DET-CORE` 编排 + `MODEL-ADAPTER`：接入层（JWT 守卫、Zod 管道、日志脱敏拦截器、统一错误 / 降级响应、健康检查、业务 trace）、业务模块（Course / Dataset / Config / Sync / Index / Retrieval / Qa / Evaluation / Experiment / Report）、确定性核心编排（调用 `@handout/deterministic`）、模型适配层（唯一模型调用处，LangChain.js 仅调用与结构化输出解析） | `@handout/contracts`、`@handout/deterministic` | 不依赖 `apps/*`；不读本地工作区 / 系统凭据库；不在模块内重写 deterministic 算法；模型调用不散落到模型适配层之外 |
| `packages/contracts`（`@handout/contracts`） | 契约单一事实来源：API 入参 / 出参、模型结构化输出、数据集导入、IPC 入出参、启动期配置 schema、实体 / 编号 / 定位字段、错误 / 降级码枚举与 `outcome` 四值 | 仅 `zod`（与 TS 工具） | 不依赖任何 workspace 包；不 import Node / Electron / DOM / DB / 模型 SDK / Nest / Next；不放业务逻辑、I/O、密钥、提示词正文 |
| `packages/deterministic`（`@handout/deterministic`） | `DET-PKG`：结构建模、结构感知切分、固定长度基线切分（500 / 800 / 1000 字、重叠 100 字）、稳定编号、定位校验、RRF 融合 + 综合排序（相似度 + 章节邻近性）、指标统计、错误归因、配置快照比对；纯函数、确定性、离线可复现 | `@handout/contracts` | 不依赖 `apps/*`；不 import Nest / Electron / React / Supabase / LangChain / 模型 SDK；不做网络 / 文件 / 数据库 I/O；不读环境变量 / 系统时钟 / 未注入随机源；不放提示词或模型调用；不自己访问数据库（数据库召回查询由服务端发起） |
| `eval/` | 评测数据集样例（合成 / 脱敏）、基线 / 消融配置、实验与对比脚本（非 workspace 包） | 通过 HTTP 调用 `apps/api`；可 import `@handout/contracts` / `@handout/deterministic` 做校验与离线统计 | 不复制确定性实现或指标公式；不存原始讲义、学生数据、真实密钥；不直连生产数据库 |

补充落位（评审 / 实现时不要放错位置）：

- **模型调用与提示词**：只放 `apps/api` 模型适配层（`apps/api/src/model/`，提示词模板与版本注册表放 `apps/api/src/model/prompts/`）；提示词版本号与内容哈希进配置快照；`eval/` 脚本如复用模板，import 而非复制。`@handout/deterministic` 不放提示词。
- **启动期配置**：Zod schema 放 `packages/contracts`；环境变量读取与校验在 `apps/api/src/config/` 与 `apps/desktop/src/main/`。
- **确定性核心**：`apps/api` 只做「读库 / 推理调度 / 落库」编排并调用 `@handout/deterministic`；离线定位校验与指标统计在桌面主进程与评测端使用**同一实现**（Q-22 / Q-26）。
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

| 包 | 允许的 workspace / 运行时依赖 | 不允许依赖 |
|---|---|---|
| `apps/desktop` | `@handout/contracts`、`@handout/deterministic`（主进程侧） | `apps/web`、`apps/api` 源码、`@handout/deterministic` 之外的共享包、Supabase 客户端 / 模型 SDK |
| `apps/web` | `@handout/contracts` | `@handout/deterministic`、Node / Electron 原生模块、Supabase 客户端、模型 SDK |
| `apps/api` | `@handout/contracts`、`@handout/deterministic` | `apps/*` 源码、`packages/*` 其他未登记包 |
| `packages/contracts` | 仅 `zod`（与 TS 工具） | 任何 workspace 包、Node / Electron / DOM / DB / 模型 SDK / Nest / Next |
| `packages/deterministic` | `@handout/contracts` | `packages/contracts` 以外的 workspace 包、Nest / Electron / React / Supabase / LangChain / 模型 SDK |
| `eval/`（非 workspace 包） | 通过 HTTP 调用 `apps/api`；可 import `@handout/contracts` / `@handout/deterministic` | 复制确定性实现 / 指标公式；直连生产数据库；任何 `apps/*` 源码 |

**禁止边（边界检查 / CI 应拦截）**：

- `packages/* → apps/*`（任何反向依赖）；
- `apps/web ↔ apps/desktop`、`apps/web ↔ apps/api`、`apps/desktop ↔ apps/api` 的源码 import；
- `apps/web → @handout/deterministic`；
- `apps/web → Node / Electron 原生模块 / fs / ipcRenderer / Supabase / 模型 SDK`；
- `packages/contracts → @handout/deterministic` 或任何业务包；
- 任何循环依赖（含包内模块循环）。

**构建产物边（不算源码依赖）**：`apps/desktop` 打包时消费 `apps/web` 的 Next.js 静态导出产物（turbo 任务级 `dependsOn: ["web#build"]` 或脚本按序构建），不得在 TS 源码中 import `apps/web`；反之亦然。

**执行与同步**：边界 lint 规则（eslint import 边界 / dependency-cruiser）由运维配置并进 CI，允许清单与本文件、[`docs/code-map.md`](code-map.md) 保持同步；新增依赖边先按 §5 第 5 条登记并经架构师确认（包依赖图属高风险路径）。

**公共出口**：每个包以 `src/index.ts` 为唯一公共出口；需要子路径的用 `package.json#exports` 显式声明（如 `@handout/contracts/ipc`）；禁止 `../../packages/...` 深层相对引用；workspace 依赖写 `workspace:*`。

## 4. 各包内部目录与分层（初始骨架）

> 目录名为初始约定，脚手架 PR 落地时可按实际微调并同步 `docs/code-map.md`；分层职责（接入层 / 业务模块 / 确定性编排 / 模型适配层等）与包边界不得改动。

### 4.1 `apps/desktop`（Electron 主进程 + preload）

```text
apps/desktop/
├── src/
│   ├── main/                    # 主进程（MAIN）：本地能力唯一持有者
│   │   ├── index.ts             # 应用生命周期、窗口创建、安全基线（contextIsolation / sandbox / CSP / 导航拦截）
│   │   ├── ipc/                 # 受控 IPC：通道注册、按域白名单分发、调用来源校验（仅主窗口）、Zod 入出参校验
│   │   ├── import/              # 导入与文件服务（IMP）：文件对话框、类型 / 大小 / 内容哈希校验、复制入工作区、另存为
│   │   ├── parse/               # 解析工作单元（PARSE-WORKER）：pdfjs-dist / mammoth / officeparser
│   │   ├── structure/           # 结构建模与人工校正编排（STRUCT；算法调用 @handout/deterministic）
│   │   ├── workspace/           # 本地工作区（WORKSPACE，DD-07）：路径越界防护、版本 / 缓存失效
│   │   ├── sync/                # 同步协调器（SYNC-COORD）：同步开关权威状态（默认关闭）、待同步队列、重试与状态回写
│   │   ├── credentials/         # 凭据适配器（CRED-ADAPTER）：系统凭据库（仅本地凭据，如 refresh 凭据）
│   │   └── export/              # 导出另存与 printToPDF
│   └── preload/                 # Preload 受控桥（PRELOAD）：contextBridge 领域级白名单方法，不暴露 raw ipcRenderer / 通用 fs / 任意路径
├── test/                        # 主进程 / preload 测试（mock electron；临时目录作本地工作区）
└── package.json
```

- 主进程内同样按域分目录：解析、结构建模、切分调用、工作区、同步、凭据各自成域，不把业务逻辑堆在 `main/index.ts` 或 `ipc/`。
- 任何模型调用、Supabase 直连都不得出现在 `apps/desktop`；本地解析 / 校正 / 切分 / 片段检查链路不触网。

### 4.2 `apps/web`（Next.js 静态导出 + Shadcn UI + ECharts）

```text
apps/web/
├── src/
│   ├── app/                     # Next.js App Router 页面（静态导出 output: 'export'；不使用 server-only 能力）
│   ├── components/              # 通用组件与 Shadcn UI（components/ui/ 放 shadcn 生成组件；components/charts/ 放 ECharts 封装）
│   ├── features/                # 按业务功能组织：handout / structure / chunk / qa / dataset / config / evaluation / report 等
│   ├── adapters/                # 客户端适配层（CADP）：desktop.ts（window.desktopAPI 经受控 IPC）+ cloud.ts（HTTPS → NestJS，Bearer JWT）
│   └── lib/                     # 纯前端辅助（格式化、hooks、常量）；不得放确定性算法或指标口径
├── next.config.*                # 静态导出与 CSP 等（涉打包 / 静态导出配置，高风险路径需复核）
├── test/                        # 组件 / 适配层测试（jsdom 或 happy-dom）
└── package.json
```

- 页面与组件只经 `src/adapters/` 访问本地能力或服务端，不散落裸 `fetch` / `window.desktopAPI` / IPC 调用。
- ECharts 只做渲染、下钻与导出（PNG / CSV 客户端导出，PDF 经主进程 `printToPDF`），不重算指标或聚合口径。
- access token 只存内存，不写 `localStorage` / `sessionStorage` / IndexedDB / cookie。

### 4.3 `apps/api`（NestJS 服务端）

```text
apps/api/
├── src/
│   ├── main.ts                  # 启动入口（端口来自启动期配置）
│   ├── app.module.ts
│   ├── access/                  # 接入层（ACCESS）：JWT 守卫（AUTH）、Zod 校验管道、日志脱敏拦截器（LOG-MASK）、统一错误 / 降级过滤器（ERR-RESP）、/health（HEALTH）、业务 trace（TRACE）
│   ├── modules/                 # 业务模块层（BIZ），一模块一子目录：
│   │   ├── course/              # CourseModule
│   │   ├── dataset/             # DatasetModule
│   │   ├── config/              # ConfigModule
│   │   ├── sync/                # SyncModule（只接收与落库，置 pendingIndex）
│   │   ├── index/               # IndexModule（索引唯一写入方：预分词 tsvector + 向量，置 ready）
│   │   ├── retrieval/           # RetrievalModule（混合召回 → RRF → 综合排序 → 可选重排 → top 5～8）
│   │   ├── qa/                  # QaModule（问答编排与确定性门控）
│   │   ├── evaluation/          # EvaluationModule（评测批次评估；支持度初判 / 忠实度仅在此）
│   │   ├── experiment/          # ExperimentModule（评测批次调度与实验对比）
│   │   └── report/              # ReportModule（报告聚合与下钻查询）
│   ├── deterministic/           # 确定性核心编排（DET-CORE）：只做编排与适配，调用 @handout/deterministic，不重写算法
│   ├── model/                   # 模型适配层（MODEL-ADAPTER）：唯一允许引入模型 SDK / 供应商 HTTP 的目录（LangChain.js 仅调用与结构化输出解析）
│   │   └── prompts/             # 提示词模板与版本注册表（qa / regenerate / queryRewrite / supportJudge / faithfulness，版本进配置快照）
│   ├── config/                  # 启动期环境变量读取与 Zod 校验（schema 在 @handout/contracts）
│   └── database/                # 数据访问封装：Supabase 客户端、事务、请求级 RLS claims（SET LOCAL role / request.jwt.claims）
├── test/                        # 单测（mock Supabase client / 模型 provider）+ 契约测试
└── package.json
```

- 模型适配层目录统一为 `src/model/`（`docs/review-checklist.md` §6.3 亦允许 `src/model-adapters/`；本约定选定 `src/model/`，不再并存两个名字）。
- `SyncModule` 只接收与落库（`pendingIndex`），`IndexModule` 是索引唯一写入方；业务模块之间不互相复制 SQL 或业务逻辑。
- 在线 `QaModule` 门控只用确定性项（结构化输出 Zod 校验 + 定位校验），不调用模型做支持度初判 / 忠实度；支持度 / 忠实度只在 `EvaluationModule`（评测批次）。
- 控制器薄、DI 规范；多表写入用事务；数据库查询通过 `src/database/` 与各模块 service 封装，不散落裸 SQL。

### 4.4 `packages/contracts`（`@handout/contracts`）

```text
packages/contracts/
├── src/
│   ├── api/                     # API 入参 / 出参、统一响应结构
│   ├── model/                   # 模型结构化输出 schema（答案 / 引用编号 / 引用原文 / 依据说明等）
│   ├── dataset/                 # 评测集导入、评测题项、金标证据、标注与裁决记录 schema
│   ├── config/                  # 启动期配置与配置快照 schema（切分 / 检索 / 模型 / 提示词版本 / 分词器 / 评测字段）
│   ├── ipc/                     # 受控 IPC 通道名与入出参 schema
│   ├── errors/                  # 错误码、outcome 四值、统一错误 / 降级响应结构
│   └── index.ts                 # 唯一公共出口；子路径经 package.json#exports 显式声明（如 @handout/contracts/ipc）
├── test/                        # schema 单测（合法 / 非法样例）
└── package.json
```

- 环境无关：可同时被渲染进程、preload、主进程、NestJS 与 `eval/` 引用；不导出任何密钥或 `service_role` 相关类型 / 常量。
- 类型一律由 `z.infer` 派生，不手写平行 interface；契约字段变更同步更新本文档相关说明与消费方。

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
- 真实 150 题评测集经数据集版本化接口或受控路径管理，仓库只放 schema、合成样例与脱敏子集；真实讲义原文、学生数据、密钥不入库。
- 基线 / 消融每次只改一个变量，其余配置与模型 / 提示词版本固定；固定长度基线（500 / 800 / 1000 字、重叠 100 字）独立实现，不得用结构感知切分结果伪装。
- 脚本执行方式（如 `tsx` / 独立 `package.json`）由脚手架 PR 与 RAG 与评测定稿，不影响「不复制确定性实现」约束；`.gitignore` 需忽略 `eval/results/`（当前根 `.gitignore` 尚未包含，随脚手架 / 工程基建 PR 由运维补充）。

### 4.7 `supabase/`（数据层迁移与校验）

```text
supabase/
├── migrations/<YYYYMMDDHHMMSS>_<snake_case>.sql  # 按时间戳命名、一次变更一文件、只前进不回改；表结构 + RLS 策略 + 索引同 PR
├── tests/rls_*.sql              # RLS 与约束校验 SQL（合成数据；无真实 Supabase 连接时写「待执行」+ 执行步骤 + 人工签字）
└── seed.sql                     # 仅合成 / 脱敏小样本
```

- 每张新表默认 `ENABLE ROW LEVEL SECURITY` + 策略；策略按 workspace 粒度；迁移文件已合入后前向修复，不改旧文件。
- 表结构 + RLS 策略 + 索引同 PR，按高风险路径由服务端与数据（跨模块时架构师会签）人工复核。

## 5. 公共代码下沉与依赖治理（A5）

1. **两处复用即下沉**：同一段确定性逻辑、schema / 类型 / 枚举或契约常量被 ≥2 个消费方使用（跨 app，或 app + `eval` 脚本），即下沉到 `packages/`；只有单一消费方的留在该 app 内（避免「预防性抽象」）。
2. **按性质定落位**：
   - schema / 类型 / 枚举 / 错误码 / DTO / 实体字段 → `packages/contracts`；
   - 纯确定性算法（结构建模 / 切分 / 编号 / 定位校验 / RRF / 综合排序 / 指标 / 归因 / 快照比对）→ `packages/deterministic`；
   - 模型调用、提示词、框架集成（Nest / Electron / Next / Supabase / LangChain）、I/O、业务编排 → **不下沉**，留在所属 app。
3. **禁止重复实现**：`@handout/contracts` / `@handout/deterministic` 已有实现不得在 app 或 `eval/` 中复制、改写或手写同义类型；同一算法两端必须 import 同一份实现（否则违反可复现与确定性约束）；发现重复实现 / 越层依赖 / 跨包直连 → 在 issue 提下沉或治理建议，由架构师评审。
4. **不建大杂烩包**：禁止 `shared` / `common` / `utils` 类杂项包；`packages/` 每个包单一职责、单一 owner；UI 组件当前留 `apps/web/src/components/`，出现第二个消费方再评估是否建 `packages/ui`。
5. **新增包 / 新增依赖边流程**：先在 issue 或 OpenSpec `design.md` 的「代码落位与依赖影响」写明消费方与边界 → 架构师确认（涉及契约 / 模型 / 编号规则时同步服务端与数据、RAG 与评测、客户端开发）→ 更新 `docs/code-map.md` 与边界 lint 允许清单（运维）→ 搬迁 PR 只搬不改行为，调用方删除旧实现。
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
- 配置：根配置文件名与工具约定一致（`turbo.json`、`pnpm-workspace.yaml`、`tsconfig.base.json`、`.editorconfig`、`.prettierignore` 等），不另造同义文件名。

### 6.2 标识符与术语

- **术语唯一来源**：`docs/architecture/glossary.md`（一物一名）。代码标识、接口、表、字段、文档与图注不得另造同义词；新增 / 改名先按术语表登记规则处理。常见易错：
  - 文本片段用 **Chunk**（`chunk`）；禁用 Segment、分块、文本块；
  - **评测批次**（`eval_batch` / `batchId`）；不用「评测运行」作对象名；
  - **配置快照**（`config_snapshot`）与**配置基线**（`baseline`）分列；不与「固定长度切分基线」（`baseline_fixed_chunking`）混用；
  - **结论—引用对**（`claim_citation_pair`）、**金标证据**（`gold_evidence`，锚定原文位置）、**人工校正 / 人工校正记录**；
  - `outcome` 四值：`answered` / `no_retrieval` / `citation_check_failed` / `model_judged_not_covered`。
- **架构节点简称**（全大写，如 `MAIN`、`PRELOAD`、`DET-PKG`、`EGRESS-MODEL`）只用于架构图与文档注记，不作代码标识；**NestJS 类名**用 PascalCase（`CourseModule`、`QaModule`）；**数据对象 / 字段 / 错误码**用 glossary 的 snake_case 建议标识（如 `chunk_id`、`HANDOUT_NOT_SYNCED`、`INDEX_NOT_READY`）。
- **字段级键名**（`chunkId`、页码 / 字符区间等具体键名及 TS camelCase / DB snake_case 映射）以 `packages/contracts` 首个 PR 与阶段 3 详细设计定稿为准（架构师遗留②）；本文不另造键名，改名前回 `glossary.md` 登记。
- 常量命名、类型命名、导入顺序遵循 ESLint 规则（运维统一配置）；关键参数（切分预算、top-k、重排开关、提示词版本、模型 / embedding / reranker 版本、分词器版本）不硬编码在业务代码中，必须经配置快照传入。

### 6.3 文件归位速查

| 要新增的内容 | 落位 | 负责角色（见 `docs/code-map.md`） |
|---|---|---|
| Zod schema / 类型 / 枚举 / 错误码 / IPC 契约 / DTO | `packages/contracts/src/{api,model,dataset,config,ipc,errors}/` | 服务端与数据（牵头）+ 客户端开发 + RAG 与评测；契约变更经架构师 |
| 纯确定性算法（切分 / 建模 / 编号 / 定位 / 融合 / 指标 / 归因） | `packages/deterministic/src/{structure,split,citation,retrieval,metrics,config}/` | RAG 与评测 + 客户端开发 |
| NestJS 业务模块 / 接入层 / 确定性编排 / 模型适配 / 提示词 | `apps/api/src/` 对应目录 | 服务端与数据（RAG 行为与提示词由 RAG 与评测共审） |
| Electron 主进程 / preload / 本地工作区 / 解析 / 同步协调器 / 凭据适配器 | `apps/desktop/src/main/<域>/`、`src/preload/` | 客户端开发 |
| Next.js 页面 / 组件 / 图表 / 客户端适配层 | `apps/web/src/` 对应目录 | 客户端开发 |
| 评测集样例 / 基线 / 消融配置 / 评测脚本 | `eval/` 对应子目录 | RAG 与评测 |
| 表结构 / RLS 策略 / 索引 / 校验 SQL | `supabase/migrations/`、`supabase/tests/` | 服务端与数据 |
| 文档 | 按 §9 归属目录 | 对应文档 owner |
| CI / 根工程配置 / `turbo.json` / 根 `package.json` | 仓库根 / `.github/` | 运维 |

## 7. 环境变量与配置约定（A6）

- **命名**：环境变量名用 `SCREAMING_SNAKE_CASE`；只有**非敏感**且需内联进渲染端产物的配置才允许 `NEXT_PUBLIC_` 前缀（构建期写入产物，等同公开）。
- **仓库只放 `.env.example`**：仅变量名 + 占位值；`.env` / `.env.*` 已被 `.gitignore` 忽略（`.env.example` 除外），不得入库；真实密钥不写进代码、配置、fixture、日志、截图与错误响应。
- **密钥去向**：本地凭据（如 refresh 凭据）只存系统凭据库（主进程凭据适配器）；Supabase 服务凭据与模型 API Key 只存 Supabase Vault / 服务端运行时（DD-20）；不进渲染进程、preload、本地工作区、`packages/contracts` 与日志。
- **配置来源**：启动期配置 schema 在 `packages/contracts`，读取与校验在 `apps/api/src/config/` 与 `apps/desktop/src/main/`；配置快照不可变、append-only，关键参数与提示词版本全部来自快照（不硬编码、不悄悄改默认值）。
- **已出现的变量名（只登记名称与用途，不记录任何值；最终名以 `.env.example` 与 DD-20 / DD-31 定稿为准）**：

| 变量名 | 用途 | 可见范围 / 约束 |
|---|---|---|
| `SUPABASE_URL` | Supabase 项目地址 | 服务端运行时（及构建占位） |
| `SUPABASE_SERVICE_ROLE_KEY` | 服务端 Supabase 服务角色凭据 | 仅服务端运行时 / Supabase Vault；不进前端、预加载、`packages/contracts`、日志 |
| `DEEPSEEK_API_KEY` | DeepSeek OpenAI 兼容接口 API Key | 仅服务端模型适配层运行时 |
| `BGE_M3_BASE_URL` | BGE-M3 向量服务端点（RAG 与评测 / 服务端提议名） | 仅服务端模型适配层；最终以 DD-31 与 `.env.example` 为准 |
| `PORT` | NestJS 监听端口 | 服务端；本地联调由 `$MULTICA_PORT` 注入，不写死 |
| `NEXT_PUBLIC_*` | 构建期内联到渲染端的公开配置（如 CI 构建占位，见 `docs/ci/README.md` §4） | 仅非敏感值；禁止 key / token / 连接串 |
| `TURBO_TOKEN`、`TURBO_TEAM` | 可选 Turborepo Remote Cache 凭据（当前未启用） | 仅 GitHub Secrets / 本地环境，不入库 |
| `CI`、`NODE_ENV`、`NEXT_TELEMETRY_DISABLED`、`TURBO_TELEMETRY_DISABLED`、`DO_NOT_TRACK` | 工具 / CI 环境变量 | 由工作流或本地工具注入，非业务密钥 |
| `MULTICA_PORT` | Multica 本地环境注入端口（`.multica/environments.toml` 使用） | 仅本地联调，不入应用代码写死 |

- 新增环境变量：在 `.env.example` 登记名称与说明（不写值），同步更新本节与相关文档；涉及密钥 / 环境变量的 PR 属高风险路径，须人工复核。

## 8. 本地开发约定（A6）

- **环境准备**：Node 版本以根 `.nvmrc` 为准；`corepack enable` 启用 pnpm（版本由根 `packageManager` 固定）；从仓库根执行 `pnpm install --frozen-lockfile`。
- **根命令是唯一入口**（本地自测、CI、审查机器人复跑共用）：`pnpm lint`、`pnpm format:check`（修复 `pnpm format`）、`pnpm typecheck`、`pnpm test`、`pnpm build`；命令实现、失败判据与「禁止做绿」见 `CONTRIBUTING.md` §5（§5.3 失败判据、§5.4 口径与禁止事项）。脚手架未就绪前**不要提交占位 `package.json`**（见 `docs/ci/README.md`）。
- **格式基线**：UTF-8、LF 行尾、2 空格缩进、文件末尾换行（Markdown 行尾空白按 `.editorconfig` 保留）；Prettier 在根目录全仓检查（`prettier --check .`），ESLint 不承担格式（`eslint-config-prettier`）；`.prettierignore` 只忽略生成物 / 依赖 / lockfile / 生成资产，不得忽略手写源码、测试、配置与文档（见 `CONTRIBUTING.md` §5.4）。不得把生成物、本地工作区、临时目录提交入库。
- **本地服务**：`.multica/environments.toml` 由运维在脚手架就绪后补充（启动脚本与端口以脚手架 PR 定稿为准，端口一律用 `$MULTICA_PORT` 系列，禁止写死）；`multica env start` 目前仅支持 macOS / Linux，Windows 工作区以本地 dev + 截图 / 可复现命令验证，本机无法运行时在 PR 写明原因交测试与质量补验（见 `docs/review-checklist.md` §6.1 / §6.2）。
- **测试**：单测对模型 provider、Supabase client 与网络做 mock / stub，不依赖真实密钥、真实网络、真实数据库或真实讲义；fixture 只用合成 / 脱敏小样本；真实模型 / DB 集成与评测脚本走独立命令（如 `eval/scripts/*`、`pnpm test:integration`），不进 `pnpm test` 门禁（DD-26）。
- **隐私与出域**：原始讲义与解析中间结果只落本地工作区，默认不出本机；同步开关默认关闭，关闭时不发起任何同步请求；日志只打脱敏元数据，不打印 `Authorization`、API Key、连接串、讲义 / 问题 / 答案原文与模型原始响应全文。
- **提交与 PR**：分支命名 `<type>/FOMA-<编号>-<slug>`（`multica repo checkout` 生成的自动分支名亦允许，PR 标题含 `FOMA-<编号>` 即合规）、Conventional Commits、PR 标题 `FOMA-<编号>: ...`、仅 Squash merge、由项目负责人手动合并；`in_review` 由代码审查机器人终审、Mika 兜底（详见 `CONTRIBUTING.md`）。
- **代码组织变更**：任何新增 / 移动包、目录、公共模块或依赖边的改动，在 issue 或 OpenSpec `design.md` 写明「代码落位与依赖影响」，并同步更新 `docs/code-map.md`（本文件仅在规则变化时更新）；`supabase/migrations/` 只前进不回改；依赖升级单独 PR。

## 9. 文档归属与同步（D1）

仓库 `docs/` 为单一事实来源；工作区文档只做索引、不复刻正文。跨目录修改先与归属人对齐（issue / PR 评论）。

| 路径 | 维护者（归属） | 内容 |
|---|---|---|
| `README.md`、`CONTRIBUTING.md`、`docs/ci/**`、`.github/**`、`turbo.json`、根工程配置 / `package.json` | 运维 | CI、分支保护、工程基建、协作与命令口径 |
| `docs/architecture/**` | 架构师（`glossary.md` 由文档与论文维护，变更按架构决议登记） | 架构决策、Q / DD、术语 |
| `docs/review-checklist.md`、`docs/review-summary-template.md`、`docs/thesis/**`、`docs/guides/**`、`docs/evaluation/**` | 文档与论文 | 审查标准、论文 / 指南 / 评测材料 |
| `docs/requirements/**` | 产品经理 | 需求与验收口径 |
| `openspec/**` | OpenSpec 负责人 | OpenSpec change 与 specs（不手造） |
| `docs/conventions.md`、`docs/code-map.md` | 代码库管理员 | 本文与代码地图 |
| `apps/**`、`packages/**`、`eval/**`、`supabase/**` | 各模块负责角色（见 `docs/code-map.md` §5） | 业务代码、契约、评测、迁移 |

**同步触发**：

- 新增 / 移动包或目录、新增公共模块或重要入口 → 更新 `docs/code-map.md`（及本文件对应小节、边界 lint 允许清单）；
- 新增 / 修改依赖边或包边界 → 先经架构师确认，再同步 `docs/code-map.md`、本文件与边界 lint（运维）；
- 术语、字段、接口、编号、流程变化 → 同步 `docs/architecture/`、`@handout/contracts`、`docs/code-map.md` / 本文件（见 `docs/review-checklist.md` §5 D4）；
- OpenSpec change 归档前检查代码组织是否有变化，有则先更新 `docs/code-map.md`；
- 脚手架 PR → 落位后核对本文目录与包名，并更新 `docs/code-map.md` 的「状态」。

## 10. 变更记录

| 版本 | 日期 | 变更 | 依据 |
|---|---|---|---|
| v1.0 | 2027-01-01 | 初版：并入架构师 FOMA-13 初始仓库布局 / 包边界 / 依赖方向 / 公共代码下沉规则，客户端、服务端与数据、RAG 与评测的包内目录与配置约定，及环境变量、本地开发、文档归属约定；与已合入的 `CONTRIBUTING.md`、`docs/ci/README.md`、`docs/review-checklist.md` 对齐 | FOMA-13；架构师 `01a2d128-8c02-7b1e-a7c9-98f7903d3dac`、服务端与数据 `01a2d127-d8a5-7317-99f8-82426cc7bad9`、客户端开发 `01a2d128-4eb4-7117-9639-0b1aa8837fec`、RAG 与评测 `01a2d128-5543-7c80-90d5-c97b1c949785`；PR #6 / #7 |
