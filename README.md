# course-handout-qa-eval

基于 LangChain 和 NestJS 的课程讲义问答与评估系统设计与实现（毕业设计）。

面向教师和教研人员，以讲义结构为切分依据、以引用证据为回答约束、以量化指标评估引用质量，形成“讲义解析—结构建模—结构感知切分—检索问答—引用评估—可视化报告”的闭环。系统定位为教学辅助与教研工具，不替代教师对讲义内容和教学结论的判断。

## 技术栈

- **语言 / 仓库**：全栈 TypeScript，Node.js 26（见 `.nvmrc`），pnpm + Turborepo monorepo
- **桌面端**：Electron（主进程负责本地文件选择、解析与缓存，原始讲义不出本机；渲染进程经受控 IPC 调用）
- **前端**：Next.js + Shadcn UI + ECharts
- **后端**：NestJS + Zod
- **数据库与向量检索**：Supabase PostgreSQL + pgvector（HNSW 索引 + 全文检索）
- **RAG**：LangChain.js；生成 `deepseek-v4.1-flash`（OpenCode Go 的 OpenAI 兼容接口，chat 请求须带 `x-opencode-session` 与自定义非通用 User-Agent）；向量 `Qwen3-Embedding-8B`（1024 维，`dimensions: 1024`，OpenCode Go 托管 API）；可选 `bge-reranker-v2-m3` 重排（默认关闭，Go 套餐未含该模型，真实来源待启用时确认）
- **解析 / 打包**：pdfjs-dist、mammoth、officeparser；Electron Forge
- **质量工具**：oxlint（Lint）+ oxfmt（格式化）

## 仓库结构

```text
course-handout-qa-eval/
├── apps/
│   ├── desktop/        # Electron 主进程 + preload（本地解析、缓存、受控 IPC；Electron Forge）
│   ├── web/            # Next.js App Router 本机服务（页面 + Route Handlers BFF）+ Shadcn UI + Tailwind CSS
│   └── api/            # NestJS + Zod 服务端（检索问答、评估、报告、数据集管理）
├── packages/
│   ├── contracts/      # @handout/contracts：Zod schema、类型、错误码与 outcome 枚举
│   └── deterministic/  # @handout/deterministic：纯确定性能力（切分 / 建模 / 定位 / 融合 / 指标）
├── eval/               # 评测集样例、基线 / 消融配置与实验脚本（非 workspace 包）
├── supabase/           # 数据库迁移（时间戳命名）与 RLS / 约束校验 SQL
├── docs/               # 工程与项目文档（docs/ci 为 CI 与分支保护说明）
├── .github/            # CI 工作流、PR 模板、复用 Actions
├── turbo.json          # Turborepo 任务管线
├── package.json / pnpm-workspace.yaml / pnpm-lock.yaml / tsconfig.base.json
├── .oxlintrc.json / .oxfmtrc.json   # oxlint / oxfmt 根配置
└── CONTRIBUTING.md     # 分支 / 提交 / PR 约定
```

当前 `apps/*` 与 `packages/*` 为最小可运行骨架（不含业务逻辑与真实外部依赖），业务实现由各负责成员按 issue 分步落地；目录归属与依赖边界见 [`docs/conventions.md`](docs/conventions.md) 与 [`docs/code-map.md`](docs/code-map.md)。

## 快速开始

环境要求：Node.js 26（见 `.nvmrc`）；pnpm 版本由根 `package.json#packageManager` 固定（如本地尚未安装 pnpm，可用 `npm install -g pnpm@12.14.0`）。

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm format:check   # 修复格式：pnpm format
pnpm typecheck
pnpm test
pnpm build
```

| 根脚本         | 作用                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------ |
| `lint`         | 全仓 oxlint 检查 + dependency-cruiser 包边界检查（`turbo run lint && pnpm run lint:boundaries`） |
| `format:check` | 全仓 oxfmt 格式检查（`oxfmt --check .`，修复用 `pnpm format` / `oxfmt --write .`）               |
| `typecheck`    | 全仓 TypeScript 类型检查（`turbo run typecheck`）                                                |
| `test`         | 单元测试（`turbo run test`）                                                                     |
| `build`        | 构建检查（`turbo run build`，不含安装包发布）                                                    |
| `dev`          | 本地开发服务（`turbo run dev`，当前由 `apps/web` 的 `next dev` 提供）                            |

四项质量检查（`pnpm lint` / `pnpm format:check` / `pnpm typecheck` / `pnpm test`）与 `pnpm build` 的命令、各包脚本约定及失败判据见 [`CONTRIBUTING.md` 第 5 节](CONTRIBUTING.md)。

`pnpm build` 覆盖范围：`packages/*` 与 `apps/api` 的 `tsc` 编译（输出 `dist/`）、`apps/web` 的 `next build`（App Router 本机服务，非静态导出，输出 `.next/`）、`apps/desktop` 用 esbuild 打包主进程与 preload（输出 `dist/`）；不包含 Electron Forge 安装包构建与发布（`pnpm --filter desktop package` 为本地按需打包入口）。

## CI 与质量门禁

- **CI 工作流**：`.github/workflows/ci.yml` —— 自动探测脚手架就绪后运行 `lint`、`format`、`typecheck`、`test`、`build` 五个独立检查；脚手架已入库，五项按真实结果运行（探测逻辑保留）。
- **PR 标题检查**：`.github/workflows/pr-title.yml` —— 要求 PR 标题以 `FOMA-<编号>: ` 开头，或分支名包含 `FOMA-<编号>`。
- **PR 模板**：`.github/pull_request_template.md` —— 提醒关联 issue、改动说明、验证方式（含四项质量检查结果）、验收标准逐条自查、影响范围与边界声明、自查项（含作者自查 `simplify` / `code-review` / 必要时 `security-review`）。
- **协作流程（11 状态，handler 自动交接）**：`backlog` → `requirements`（需求澄清，产品经理）→ `planning`（计划中，OpenSpec 负责人，架构师把关）→ `todo` → `in_progress`（开发实现 + 作者自查 `simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review`）→ `testing`（测试验收，测试与质量）→ `to_verify`（待验收，首领小花颜）→ `in_review`（代码审查机器人）→ `done`；`blocked` / `cancelled` 兜底。简单任务可由首领直接从 `todo` / `in_progress` 推进（按 `to_verify` handler 说明可直接推进到 `to_verify`，跳过需求澄清 / 计划中、不经 `testing`；常规路径仍为 `in_progress` → `testing` → `to_verify` → `in_review`）；测试验收通过 → 待验收，待验收通过 → `in_review`，任一环节不通过 → 退回 `in_progress` 并由首领重派原实现者。详见 [`CONTRIBUTING.md` §1](CONTRIBUTING.md)。
- **审查与合并**：进入 `in_review` 前须已通过测试验收与待验收并完成作者自查；`in_review` 由**代码审查机器人**终审并输出「审查摘要」（含 lint / format / type-checks / tests 四项质量检查结果），**Mika 兜底**复审 / 异常与争议；**审查通过后，由代码审查机器人自动执行 Squash 合并**（`gh pr merge <PR号> --squash --auto`：已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过，合并前提是必需检查全绿且对话已解决；仅 Squash merge、`Required approvals: 0`、auto-merge 已开启），不再需要项目负责人手动 Approve / 合并；实现者不得自行合并 PR；合并被拒或异常由 Mika / 首领 / 运维处理，项目负责人保留最终干预权。
- **分支保护 / 审查规则**：见 [`docs/ci/BRANCH_PROTECTION.md`](docs/ci/BRANCH_PROTECTION.md)（管理员在 GitHub 网页操作的清单、改前 / 改后与步骤；必需检查为 `lint`、`format`、`typecheck`、`test`、`build`、`check-title`）。
- **接入说明与脚手架契约**：见 [`docs/ci/README.md`](docs/ci/README.md)。
- **协作约定**：见 [`CONTRIBUTING.md`](CONTRIBUTING.md)（分支命名、提交信息、PR 规范、四项质量检查命令与失败判据、密钥与隐私约束）。

范围说明：本仓库只配置 **CI**（校验类流水线），**不包含 CD / 部署 / 发布 / 上线流水线**；后续接入点见 `docs/ci/README.md`。

## 环境变量与密钥

- 仓库只提交 `.env.example`（变量名与占位值）；`.env`、`.env.*` 已被 `.gitignore` 忽略。
- 真实密钥存放于本地系统凭据库或 Supabase Vault（CI 场景使用 GitHub Secrets），**不入库、不打印到日志**。
- 模型 API Key（OpenCode Go）只在真实联调 / 真实评测阶段私密注入运行环境；开发、CI、单测与契约联调一律使用 mock / stub，不真实调用模型、不配置真实 Key。
- 原始讲义与解析中间结果默认仅保存在本地工作区，按需同步 Supabase 且可关闭。

## 测试样例与数据

- 评测集与测试样例使用合成或脱敏的小样本，不提交真实课程讲义、学生数据或版权受限材料。
- 评测脚本要求同一评测集、同一配置下结果可重复，报告需包含样本量、均值、置信区间与失败案例（详见项目 OpenSpec 计划与毕业论文）。

## 文档索引

- [`CONTRIBUTING.md`](CONTRIBUTING.md)：协作与提交约定（含四项质量检查命令与失败判据、PR 合入条件、合并方式）
- [`docs/ci/README.md`](docs/ci/README.md)：CI 流水线、脚手架接入契约、质量检查契约、缓存、环境配置与未做 CD 的说明
- [`docs/ci/BRANCH_PROTECTION.md`](docs/ci/BRANCH_PROTECTION.md)：分支保护 / 审查规则配置清单、改前 / 改后与管理员步骤
- `.github/pull_request_template.md`：PR 模板

## 许可

见 [`LICENSE`](LICENSE)。
