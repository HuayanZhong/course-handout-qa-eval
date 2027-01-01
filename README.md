# course-handout-qa-eval

基于 LangChain 和 NestJS 的课程讲义问答与评估系统设计与实现（毕业设计）。

面向教师和教研人员，以讲义结构为切分依据、以引用证据为回答约束、以量化指标评估引用质量，形成“讲义解析—结构建模—结构感知切分—检索问答—引用评估—可视化报告”的闭环。系统定位为教学辅助与教研工具，不替代教师对讲义内容和教学结论的判断。

## 技术栈

- **语言 / 仓库**：全栈 TypeScript，Node.js 26（见 `.nvmrc`），pnpm + Turborepo monorepo
- **桌面端**：Electron（主进程负责本地文件选择、解析与缓存，原始讲义不出本机；渲染进程经受控 IPC 调用）
- **前端**：Next.js + Shadcn UI + ECharts
- **后端**：NestJS + Zod
- **数据库与向量检索**：Supabase PostgreSQL + pgvector（HNSW 索引 + 全文检索）
- **RAG**：LangChain.js；默认调用 DeepSeek 的 OpenAI 兼容接口；BGE-M3 向量（1024 维）；可选 bge-reranker-v2-m3 重排
- **解析 / 打包**：pdfjs-dist、mammoth、officeparser；Electron Forge
- **质量工具**：oxlint（Lint）+ oxfmt（格式化）

## 仓库结构（规划）

当前仓库处于工程基建阶段，业务脚手架尚未入库。规划结构如下，脚手架 PR 落地后本节同步更新：

```text
course-handout-qa-eval/
├── apps/
│   ├── desktop/        # Electron 桌面端（主进程：本地解析、缓存、受控 IPC）
│   ├── web/            # Next.js + Shadcn UI + ECharts 前端
│   └── api/            # NestJS 后端（检索问答、评估、报告、数据集管理）
├── packages/           # 共享包（类型、配置、解析 / 切分 / 评估等确定性模块）
├── docs/               # 工程与项目文档（docs/ci 为 CI 与分支保护说明）
├── .github/            # CI 工作流、PR 模板、复用 Actions
├── turbo.json          # Turborepo 任务管线
└── CONTRIBUTING.md     # 分支 / 提交 / PR 约定
```

## 快速开始

> 脚手架（根 `package.json`、Turborepo 工作区、各 `apps/*`）尚未入库。
> 脚手架就绪后，本节替换为实际安装与启动命令，并保证与 CI 使用的根脚本一致。

脚手架就绪后的预期流程（以 pnpm 为例，npm 同理；Node 版本见 `.nvmrc`，当前为 26）：

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm lint
pnpm format:check   # 修复格式：pnpm format
pnpm typecheck
pnpm test
pnpm build
```

| 根脚本 | 作用 |
|---|---|
| `lint` | 全仓 oxlint 检查（`turbo run lint`） |
| `format:check` | 全仓 oxfmt 格式检查（`oxfmt --check .`，修复用 `pnpm format` / `oxfmt --write .`） |
| `typecheck` | 全仓 TypeScript 类型检查（`turbo run typecheck`） |
| `test` | 单元测试（`turbo run test`） |
| `build` | 构建检查（`turbo run build`，不含安装包发布） |
| `dev` | 本地开发服务（脚手架就绪后补充） |

四项质量检查（`pnpm lint` / `pnpm format:check` / `pnpm typecheck` / `pnpm test`）与 `pnpm build` 的命令、各包脚本约定及失败判据见 [`CONTRIBUTING.md` 第 5 节](CONTRIBUTING.md)。

## CI 与质量门禁

- **CI 工作流**：`.github/workflows/ci.yml` —— 自动探测脚手架就绪后运行 `lint`、`format`、`typecheck`、`test`、`build` 五个独立检查；脚手架未就绪时跳过并保持绿色。
- **PR 标题检查**：`.github/workflows/pr-title.yml` —— 要求 PR 标题以 `FOMA-<编号>: ` 开头，或分支名包含 `FOMA-<编号>`。
- **PR 模板**：`.github/pull_request_template.md` —— 提醒关联 issue、改动说明、验证方式（含四项质量检查结果）、验收标准逐条自查、影响范围与边界声明、自查项。
- **审查与合并**：`in_review` 由**代码审查机器人**审查并输出「审查摘要」（含 lint / format / type-checks / tests 四项质量检查结果），**Mika 兜底**复审 / 异常与争议；**审查通过后，由代码审查机器人自动执行 Squash 合并**（`gh pr merge <PR号> --squash --auto`：已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过，合并前提是必需检查全绿且对话已解决；仅 Squash merge、`Required approvals: 0`、auto-merge 已开启），不再需要项目负责人手动 Approve / 合并；实现者不得自行合并 PR；合并被拒或异常由 Mika / 首领 / 运维处理，项目负责人保留最终干预权。
- **分支保护 / 审查规则**：见 [`docs/ci/BRANCH_PROTECTION.md`](docs/ci/BRANCH_PROTECTION.md)（管理员在 GitHub 网页操作的清单、改前 / 改后与步骤；必需检查为 `lint`、`format`、`typecheck`、`test`、`build`、`check-title`）。
- **接入说明与脚手架契约**：见 [`docs/ci/README.md`](docs/ci/README.md)。
- **协作约定**：见 [`CONTRIBUTING.md`](CONTRIBUTING.md)（分支命名、提交信息、PR 规范、四项质量检查命令与失败判据、密钥与隐私约束）。

范围说明：本仓库只配置 **CI**（校验类流水线），**不包含 CD / 部署 / 发布 / 上线流水线**；后续接入点见 `docs/ci/README.md`。

## 环境变量与密钥

- 仓库只提交 `.env.example`（变量名与占位值）；`.env`、`.env.*` 已被 `.gitignore` 忽略。
- 真实密钥存放于本地系统凭据库或 Supabase Vault（CI 场景使用 GitHub Secrets），**不入库、不打印到日志**。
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
