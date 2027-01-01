# CI 与工程基建说明

本目录说明仓库的 CI 流水线、脚手架接入契约、质量检查命令与失败判据、缓存与密钥约定，以及「未做 CD」的边界。范围：**只做 CI 与仓库 / 环境配置，不做 CD（部署、发布、上线）**。

## 当前状态（2027-01-01，FOMA-23 脚手架入库；FOMA-19 同步自动合并口径；FOMA-27 同步细化工作流口径）

- 业务脚手架（Turborepo monorepo、根 `package.json` / `pnpm-workspace.yaml` / `pnpm-lock.yaml` / `tsconfig.base.json` / `.oxlintrc.json` / `.oxfmtrc.json`、`apps/*`、`packages/*`、`eval/`、`supabase/`）由 FOMA-23 落位，当前为**最小可运行骨架**，不含业务逻辑与真实外部依赖（模型 / 数据库 / 网络 / 密钥）。
- `.github/workflows/ci.yml` 仍保留「自动探测」设计，但因根 `package.json` + `pnpm-lock.yaml` + 根脚本已存在，`lint`、`format`、`typecheck`、`test`、`build` 五个 job **不再 skipped，按真实结果运行**；`detect` Summary 应显示 `Root package.json: present`、包管理器 `pnpm`、Node 版本（`.nvmrc`）与 `Missing root scripts: none`；根脚本缺失时对应 job 失败并提示。
- `.github/workflows/pr-title.yml` 不依赖脚手架，**从第一个 PR 起即生效**：校验 PR 标题以 `FOMA-<编号>: ` 开头，或分支名包含 `FOMA-<编号>`。
- **协作流程（2027-01-01 细化，11 状态 / handler 自动交接）**：`backlog` → `requirements`（需求澄清，产品经理）→ `planning`（计划中，OpenSpec 负责人，架构师把关）→ `todo` → `in_progress`（开发实现 + 作者自查 `simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review`）→ `testing`（测试验收，测试与质量）→ `to_verify`（待验收，首领小花颜）→ `in_review`（代码审查机器人）→ `done`；`blocked` / `cancelled` 兜底。简单任务可由首领直接从 `todo` / `in_progress` 推进（按 `to_verify` handler 说明可直接推进到 `to_verify`，跳过需求澄清 / 计划中、不经 `testing`；常规路径仍为 `in_progress` → `testing` → `to_verify` → `in_review`）；测试验收通过 → 待验收，待验收通过 → `in_review`，任一环节不通过 → 退回 `in_progress` 并由首领重派原实现者。完整 handler 与流转规则见 [`CONTRIBUTING.md` §1](../../CONTRIBUTING.md)。
- PR 审查由**代码审查机器人**执行（`in_review` handler；进入 `in_review` 前须已通过测试验收与待验收并完成作者自查），**Mika 兜底复审 / 异常与争议处理**；**审查通过后，代码审查机器人自动执行 `gh pr merge <PR号> --squash --auto` 完成 Squash merge**——已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过后合并（合并前提是必需检查全绿、审查对话已解决；ruleset `protect-main`：`Required approvals: 0`、必需检查六项、要求对话解决、仅 Squash、线性历史；仓库开启 auto-merge、合并后自动删除源分支），不再需要项目负责人手动 Approve / 合并；实现者不得自行合并 PR；合并被拒或异常由 Mika / 首领 / 运维处理，项目负责人保留最终干预权。**合并前须先 Resolve 所有未解决的 review 对话线程**（GitHub 页面 Resolve conversation 或 `gh api graphql` 的 `resolveReviewThread` mutation），否则 `gh pr merge <PR号> --squash --auto` 会被 `base branch policy prohibits the merge` 拦住；仅可 resolve 已修复且复审确认的旧线程，未解决阻塞 / 待作者回应的线程不得自行 resolve。代码审查机器人在 GitHub 的 review 为 `COMMENT`（与 PR 同为 `multica-ai` 身份，GitHub 拒绝 `APPROVE`，实测见 [`BRANCH_PROTECTION.md`](./BRANCH_PROTECTION.md) §0.2；`Required approvals: 0` 下不影响自动合并）。详见 [`CONTRIBUTING.md`](../../CONTRIBUTING.md) 与 [`BRANCH_PROTECTION.md`](./BRANCH_PROTECTION.md)。

### 骨架落位说明（FOMA-23）

- **包与脚本**：`@handout/contracts`、`@handout/deterministic`、`apps/desktop`、`apps/web`、`apps/api` 均为最小可运行骨架，各自定义 `lint`、`typecheck`、`build`、`test`（均有真实断言，无占位 `test` / 无 `--passWithNoTests`）。
- **共享包导出**：`@handout/contracts`（`.`、`./ipc`）与 `@handout/deterministic`（`.`）为 `"type": "module"`，`tsc` 输出 ESM `dist/`；`package.json#exports` 的 `types` 指向 `src/`、默认条件指向 `dist/`；根 `tsconfig.base.json` 的 `paths` 把 `@handout/contracts`、`@handout/contracts/ipc`、`@handout/deterministic` 与 `@/*` 指向源码（不解析到 `dist/`，供类型检查与后续边界检查使用）。`apps/api` / `apps/desktop` 的构建配置（`tsconfig.build.json`）各自把 `@handout/*` 类型指向已构建的 `dist/*.d.ts` 并依赖 Turbo `^build` 顺序。
- **构建语义（PR CI 的 `pnpm build`）**：`packages/*` 与 `apps/api` 用 `tsc -p tsconfig.build.json` 编译到 `dist/`；`apps/web` 用 `next build`（App Router 本机服务，**非静态导出**，产物 `.next/`）；`apps/desktop` 用 esbuild 把主进程与 preload 打包为单文件 CJS 到 `dist/`（`electron` 保持 external，preload 内联 `@handout/contracts` 以适配 `sandbox: true`）。**不执行 Electron Forge 打包 / maker / 发布**（`pnpm --filter desktop package` 仅本地按需使用），不做 CD。
- **测试覆盖（骨架）**：全部为 Node 环境 Vitest 单测，不依赖真实网络 / 数据库 / 模型 / 密钥。`@handout/contracts` 覆盖 `outcome` / `healthResponseSchema` / IPC schema；`@handout/deterministic` 覆盖纯函数样例 `summarizeOutcomes`；`apps/api` 用 `@nestjs/testing` + supertest 覆盖 `GET /health` 与 `ZodValidationPipe`；`apps/web` 覆盖 `GET /api/health` Route Handler 与 `cn()`；`apps/desktop` mock `electron`，覆盖窗口安全基线（`contextIsolation` / `sandbox` / `nodeIntegration: false` / CSP / 导航拦截 / 受控 IPC 白名单）与 preload 响应 schema 校验。
- **格式基线**：`pnpm format:check` 覆盖全仓手写文件（`apps/web/next-env.d.ts` 为 Next.js 生成物，由 `.oxfmtrc.json` 忽略）；FOMA-23 含一笔**仅由 `oxfmt` 产生**的既有文档 / 配置格式化提交（表格对齐、分隔行等，无语义改动），以便全仓格式门禁从首个骨架 PR 起即通过。根 `.gitattributes` 固定 `* text=auto eol=lf`，与 `.editorconfig` / `.oxfmtrc.json` 的 LF 基线一致。
- **与后续单的衔接**：边界检查（dependency-cruiser 18.9.1 精确版本 + 根 `.dependency-cruiser.cjs`，`lint` = `turbo run lint && pnpm run lint:boundaries`，不进 turbo 缓存）已由 FOMA-25 落位：规则逐条映射 `docs/conventions.md` §3 定稿（规则名 `§3-...`），正反例 fixture 自检入口 `pnpm run lint:boundaries:fixtures`（`tooling/boundaries/check-fixtures.mjs`）；`ci.yml`、`turbo.json`、ruleset 与六项必需检查不变；`apps/web/src/server/` 按 BFF / 服务端域口径预留目录。

## 工作流清单

| 文件                                         | 触发                                               | 作用                                                                                                                                                                                                                                      |
| -------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/ci.yml`                   | PR → `main`、push `main`、手动 `workflow_dispatch` | `detect` 探测脚手架 / 包管理器 / Node 版本与缺失的根脚本；`lint`、`format`、`typecheck`、`test`、`build` 五个独立 job，便于在分支保护中逐项设为必需检查                                                                                   |
| `.github/workflows/pr-title.yml`             | PR 打开 / 编辑 / 同步 / 重开 / 就绪                | `check-title`：PR 标题形如 `FOMA-10: ...`（半角或全角冒号均可），或分支名含 `FOMA-<编号>`                                                                                                                                                 |
| `.github/actions/setup-node-deps/action.yml` | 被 `ci.yml` 的五个 job 复用                        | 安装 `.nvmrc` 指定的 Node.js，恢复依赖缓存与 Turborepo 本地缓存，按 lockfile 执行 `pnpm install --frozen-lockfile` 或 `npm ci`（Node 26 不再内置 Corepack，pnpm 版本由 `pnpm/action-setup@v4` 读取根 `package.json#packageManager` 安装） |

共同约定：

- 权限最小化：`permissions: contents: read`（`pr-title.yml` 额外 `pull-requests: read`），不需要任何 Secrets。
- 同一 PR 的旧运行会被 `concurrency` 自动取消。
- 环境变量 `CI=true`、`NEXT_TELEMETRY_DISABLED=1`、`TURBO_TELEMETRY_DISABLED=1`、`DO_NOT_TRACK=1`，关闭遥测。
- 运行环境 `ubuntu-latest`；如需 Windows 构建矩阵（Electron 打包相关）在后续单独评估，目前不启用。

## 质量检查：四项命令（+ build）与失败判据

本地自测、CI 与审查机器人复跑**共用根目录脚本**，统一使用 pnpm（版本由根 `packageManager` 字段固定）。完整口径见 [`CONTRIBUTING.md` 第 5 节](../../CONTRIBUTING.md)，此处为 CI 视角摘要：

| 检查      | 根目录命令                                 | 推荐实现                                     | CI job / 必需检查名 | 失败判据（任一即失败）                                                                                                                                                                                           |
| --------- | ------------------------------------------ | -------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| lint      | `pnpm lint`                                | `turbo run lint && pnpm run lint:boundaries` | `lint`              | 退出码非 0：任一包 oxlint error 级诊断、oxlint 配置 / 解析错误、脚本缺失或执行异常；或边界检查（dependency-cruiser）发现禁止边、循环依赖、深层相对引用 / 未声明子路径导入、本地未解析导入，或配置错误 / 执行异常 |
| format    | `pnpm format:check`（修复：`pnpm format`） | `oxfmt --check .`（修复：`oxfmt --write .`） | `format`            | 退出码非 0：任一未被 `.oxfmtrc.json` 的 `ignorePatterns` 等忽略规则忽略的文件格式不符合 oxfmt、配置错误或脚本缺失                                                                                                |
| typecheck | `pnpm typecheck`                           | `turbo run typecheck`                        | `typecheck`         | 退出码非 0：任一包 TypeScript 诊断错误、tsconfig 错误或脚本缺失                                                                                                                                                  |
| test      | `pnpm test`                                | `turbo run test`                             | `test`              | 退出码非 0：用例失败 / 断言或快照失败；定义了 `test` 的包未收集到用例（禁止 `--passWithNoTests` 绕过）；存在 `.only`；测试依赖真实网络 / 密钥 / 讲义或非确定性因素                                               |
| build     | `pnpm build`                               | `turbo run build`                            | `build`             | 退出码非 0：任一可构建包构建失败、依赖真实密钥 / 外部网络或脚本缺失                                                                                                                                              |
| PR 标题   | —                                          | `.github/workflows/pr-title.yml`             | `check-title`       | 标题不以 `FOMA-<编号>: ` 开头且分支名不含 `FOMA-<编号>`                                                                                                                                                          |

口径要点：

- **四项质量检查 = lint / format / type-checks / tests**（`build` 为 FOMA-10 CI 基线保留的附加必需检查）；审查摘要必须写入四项结果（通过 / 失败及失败项，注明来源：CI / 本地复跑 / 触发重跑）。
- 格式检查由**根目录 oxfmt 全仓执行**（覆盖根文档、`docs/` 与所有包）；仓库根目录需提交 `.oxfmtrc.json`，在 `ignorePatterns`（`.gitignore` 语法）中至少忽略 `node_modules`、`dist`、`build`、`out`、`.next`、`coverage`、`.turbo`、lockfile、`docs/architecture/assets/**` 等生成物（oxfmt 同时遵循 `.gitignore`，并默认忽略 lockfile 与 `.git` 等）；**不得忽略手写源码、测试、配置与文档**。
- 不得以放宽规则、扩大 ignore、`--passWithNoTests`、`|| true`、跳过/注释检查等方式「做绿」；确需单处豁免必须带理由注释并在 PR 说明。
- 脚手架未就绪时上述 5 个 job 自动 skipped 且工作流绿色；脚手架就绪后自动生效。**不要加占位 `package.json`**。
- 运维书面豁免（仅限基础设施故障等）：须在 PR 与 issue 写明豁免项、原因与补跑计划，并写入审查摘要；豁免不替代最终通过。

## 脚手架接入契约（脚手架 PR 必须满足）

CI 直接调用根目录脚本，**不在工作流里猜子包命令**。脚手架 PR 需要满足：

### 1. 仓库形态

- Turborepo monorepo；根目录有 `package.json`，声明 `workspaces`（npm）或配套 `pnpm-workspace.yaml`（pnpm）。
- `package.json` 含 `packageManager` 字段（如 `"packageManager": "pnpm@12.x.x"`），用于固定 pnpm 版本（CI 由 `pnpm/action-setup@v4` 读取安装；Node.js 26 不再内置 Corepack）。
- **只提交一个 lockfile**：脚手架定稿使用 **pnpm**，提交 `pnpm-lock.yaml`（根 `packageManager` 固定 pnpm 版本，CI 通过 `pnpm/action-setup@v4` 启用）。工作流为兼容保留了 `npm`（`package-lock.json`）的自动探测，但脚手架 PR 应按 pnpm 提交，以保证本地与 CI 命令均为 `pnpm lint` / `pnpm format:check` / `pnpm typecheck` / `pnpm test` / `pnpm build`；若改用 yarn，需要同步更新 `.github/actions/setup-node-deps/action.yml` 与 `ci.yml` 的 `detect` 步骤，并在本文档说明。
- 根目录 `turbo` 作为 devDependency 固定到 2.x，schema 与根目录 `turbo.json` 对齐（`tasks` 字段）。
- 根目录 `oxlint` 与 `oxfmt` 作为 devDependency 固定版本，并提交根 `.oxlintrc.json`（规则与 `ignorePatterns`）与 `.oxfmtrc.json`（含 `ignorePatterns`，见上节）。
- `.nvmrc` 当前为 `26`（Node.js 26）；升级 Node 版本只改 `.nvmrc`，CI 自动读取（`ci.yml` 的缺省回退值同为 `26`）。

### 2. 根 `package.json` 脚本（必需）

| 根脚本         | 推荐实现                                     | CI 检查名       |
| -------------- | -------------------------------------------- | --------------- |
| `lint`         | `turbo run lint && pnpm run lint:boundaries` | `lint`          |
| `format:check` | `oxfmt --check .`                            | `format`        |
| `format`       | `oxfmt --write .`                            | —（本地修复用） |
| `typecheck`    | `turbo run typecheck`                        | `typecheck`     |
| `test`         | `turbo run test`                             | `test`          |
| `build`        | `turbo run build`                            | `build`         |

- 每个子包（`apps/*`、`packages/*`）按需定义同名脚本；缺失某个任务的子包可不定义，Turbo 只调度存在的任务。其中：
  - `lint`、`typecheck`：含 TS / JS 源码的包必须定义；
  - 根 `lint:boundaries` 为根级脚本（`depcruise apps packages eval --config .dependency-cruiser.cjs`），不在 Turbo 任务管线内、不进缓存；`lint:boundaries:fixtures` 为 fixture 自检壳（本地 / 审查复跑用，不是 CI 必需检查）；
  - `test`：有测试的包必须定义（非 watch 模式，实际运行用例）；无测试的包不定义，**不得写恒返回 0 的占位 `test`**；
  - `format:check` / `format`：由根目录 oxfmt 统一执行，包内可选定义便于局部运行，不强制；
  - `build`：`apps/*` 与可构建 / 可发布包定义。
- 根脚本是本地与 CI 的唯一入口，避免「本地能跑、CI 命令不同」。
- 若骨架阶段个别脚本暂缺，对应 CI job 会失败并提示 `Missing script: <task>`；补齐脚本即可，不要用跳过检查绕过。
- `detect` job 会在 Summary 中列出缺失的根脚本（`lint, format:check, typecheck, test, build`），方便定位。

### 3. Turborepo 配置

根目录 `turbo.json` 已入库任务管线骨架：

- `build`：`dependsOn: ["^build"]`，输出 `dist/**`、`build/**`、`out/**`、`.next/**`（排除 `.next/cache/**`），`env` 透传 `NEXT_PUBLIC_*`、`NODE_ENV`。
- `lint`：`dependsOn: ["^lint"]`，无缓存产物。
- `typecheck`：`dependsOn: ["^typecheck"]`，各包 `tsc --noEmit` 开启 `incremental`，缓存 `**/*.tsbuildinfo`。
- `test`：`dependsOn: ["^build"]`，当前测试不产出覆盖率目录，`outputs` 为空；后续启用覆盖率后再缓存 `coverage/**`。
- `dev`：`cache: false`、`persistent: true`；`clean`：`cache: false`。
- `globalPassThroughEnv` 透传 `CI`、`NEXT_TELEMETRY_DISABLED`、`TURBO_TELEMETRY_DISABLED`、`DO_NOT_TRACK`（不参与缓存哈希）；如在严格模式下新增需要透传的环境变量，按任务补到 `env` / `passThroughEnv`。
- 格式检查不进 Turborepo 任务管线：`format:check` / `format` 在根目录直接调用 oxfmt（覆盖根文档、`docs/` 与所有包），无需为每个包重复配置；如后续需要按包过滤 / 缓存再评估新增任务，但根命令语义不变。

脚手架落地后按实际包名 / 产物目录微调 `outputs` 与 `env`；`ci.yml` 会把 `.turbo/cache` 通过 `actions/cache` 在 job 间复用（key 含 lockfile 与 `turbo.json` 哈希）。若后续启用 Turborepo Remote Cache，属于可选演进，需要在仓库 Secrets 配置 `TURBO_TOKEN` / `TURBO_TEAM`，并注意 fork PR 拿不到 Secrets，不影响当前离线缓存方案。

### 4. 确定性与密钥约束

- `lint / format / typecheck / test / build` 五个任务**不得依赖真实密钥**，不得访问真实模型 API（OpenCode Go 模型端点，如 `deepseek-v4.1-flash` / `Qwen3-Embedding-8B`）、Supabase、网络或本机讲义：
  - 单元测试对模型与数据库调用做 mock / stub；
  - 需要真实凭据的集成测试 / 评测脚本放到独立命令或独立工作流，默认不在 PR 上运行；
  - `build` 若因 Next.js / NestJS 配置需要环境变量，在 `ci.yml` 的 `env` 中使用**无敏感信息的占位值**（如 `NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321`）。
- 任何真实密钥（OpenCode Go 模型 API Key、Supabase Key、服务角色 Key 等）不得写入工作流、`.env.example` 以外的任何入库文件，也不得在 CI 日志中打印；评测 / 联调所需密钥只在本地凭据库或 GitHub Secrets 中管理，且不通过 `pull_request` 事件暴露给 fork PR。
- 原始讲义、解析中间结果默认只留在本地工作区；测试样例使用脱敏的小样本或合成样例，不上传真实讲义。

### 5. 脚手架就绪后的接入步骤

> FOMA-23 已落位第 1、2 步所需的仓库侧内容（根 `package.json` / lockfile / 根脚本 / 根配置 / 五个骨架包），第 2 步的 CI 实跑结果以脚手架 PR 的 Actions 为准；第 3、7 步由仓库管理员在 GitHub 网页核对。

1. 脚手架 PR 合并后，确认根目录存在 `package.json`、lockfile、根脚本（`lint`、`format:check`、`format`、`typecheck`、`test`、`build`）、根 `.oxlintrc.json` / `.oxfmtrc.json` 与 `turbo`、`oxlint`、`oxfmt` 依赖。
2. 在任意 PR 的 Actions 页面确认 `CI / detect` Summary 显示 `Root package.json: present`、包管理器、Node 版本、`Missing root scripts: none`，且 `lint / format / typecheck / test / build` 五项均实际运行并通过。
3. 按 [`BRANCH_PROTECTION.md`](./BRANCH_PROTECTION.md) 由仓库管理员在 GitHub 网页上配置分支保护，把 `lint`、`format`、`typecheck`、`test`、`build`、`check-title` 加为必需检查；同时按定稿设置仅允许 Squash merge、开启 auto-merge（`Required approvals: 0`），由代码审查机器人审查通过后自动执行 Squash 合并（`gh pr merge <PR号> --squash --auto`）。
4. 如果脚手架使用了不同的根脚本名或需要额外构建步骤，同步修改 `.github/workflows/ci.yml`、`CONTRIBUTING.md` 与本文档（保持单一入口），并同步 `docs/ci/BRANCH_PROTECTION.md` 的必需检查名。
5. 按需补充 `.multica/environments.toml`（见下节）。
6. 若脚手架目录结构与 `turbo.json` 假设不一致（输出目录、环境变量），更新 `turbo.json` 并回归一次 CI 缓存与构建。
7. 首次运行后核对仓库设置中的必需检查名是否出现 `format`（GitHub 只允许把已运行过的检查加入规则集）。

## 开发环境（`.multica/environments.toml`）

**当前未入库该文件**，原因：

- 启动脚本与端口尚未全部确定（脚手架已入库：`apps/web` 提供 `dev` = `next dev`，`apps/api` / `apps/desktop` 的开发启动脚本由对应成员在后续 issue 补充）；
- Multica 的本地环境（`multica env start`）目前仅在 macOS / Linux 上可用，而当前工作区运行在 Windows。

脚手架就绪后可按实际脚本补充，模板（以 pnpm 与 Turborepo 为例，端口一律用 `$MULTICA_PORT` 系列，禁止写死）：

```toml
# 待前端 / 后端开发脚本与端口确认后启用；名称与端口按联调需要调整
[environments.web]
label = "前端（Next.js）"
start = "pnpm install --frozen-lockfile && pnpm --filter web dev --port $MULTICA_PORT"

[environments.api]
label = "后端（NestJS）"
start = "pnpm install --frozen-lockfile && PORT=$MULTICA_PORT pnpm --filter api start:dev"
ready = "http://localhost:$MULTICA_PORT/health"
```

加入后需在 macOS / Linux 环境执行 `multica env start <name>` → 打开 URL 或确认 ready → 查看日志 → `multica env stop <name>` 验证一次，再走 PR 入库。

## 未做 CD 与后续接入点

本仓库**不包含**任何部署、发布、上线、打包分发流水线：

- 不配置 Electron 安装包构建 / 签名 / 自动更新发布；
- 不配置 Vercel、容器镜像、云服务器、Supabase 迁移部署；
- 不配置版本标签发布与制品上传。

后续如需接入，建议以独立工作流（如 `.github/workflows/release.yml`）承载，触发条件使用 `push: tags: ['v*']` 或 `workflow_dispatch`，并配合 GitHub Environments 的保护规则；与服务端 / 客户端确认打包命令、签名凭据和发布渠道后再实施，不在 PR CI 中执行。
