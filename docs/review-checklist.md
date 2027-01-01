# 代码审查清单（Review Checklist）

> **用途**：项目专项审查规则，供代码审查机器人（`in_review` 终审）与人类审查者（Mika 兜底复审、项目负责人、领域负责人高风险复核）共同使用。审查结论与过程记录统一写入审查摘要，模板见 [`docs/review-summary-template.md`](review-summary-template.md)。
>
> **状态**：v0.9（2027-01-01，FOMA-27）——同步细化工作流口径（11 状态 / handler 自动交接）：§1 / §2 / §4.2 / §4.3 / §5.1 / §6.8 补「进入 `in_review` 前须已通过测试验收（`testing`）与待验收（`to_verify`）并由首领移交」「作者提交 PR 后、移到「测试验收」前用 Claude Code 内置 `simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review` 对本次 diff 自查并在交付评论留痕」「`in_review` 由代码审查机器人再做独立审查（`code-review --comment` 行内意见 + 审查摘要），两次审查不冲突」；退回统一为 `in_progress`（交首领重派原实现者）；v0.8（2027-01-01，FOMA-26）——边界检查口径同步到 FOMA-16 定稿：dependency-cruiser 为唯一实现（根 `.dependency-cruiser.cjs`，允许清单归运维维护，折入根 `pnpm lint` = `turbo run lint && pnpm run lint:boundaries`，保留 `lint:boundaries` 用于局部调试；不新增 CI 必需检查），替换「实现方式待定稿 / 候选 dependency-cruiser / 独立脚本 / 其他」旧口径；§3.1 / §3.2 / §4.4 / §5.2 A1 / A5 / §5.5 D3 / §6.1 / §6.7 / §6.8 / §8 同步，并按 `docs/conventions.md` §3（FOMA-24）补齐 BFF / 服务端域（`apps/web/src/app/api/**` + `apps/web/src/server/**` + `apps/web/src/middleware.ts`）、`apps/web/src/lib/` 纯前端、`apps/desktop/src/preload/**` 依赖约束与禁止边摘要（细则以 SSOT 为准）；v0.7（2027-01-01，FOMA-17）——技术栈口径同步：按 FOMA-14 定稿后的 `docs/architecture/**`、`CONTRIBUTING.md` / `docs/ci/README.md` 与现行项目描述，将本清单同步到最新口径（Node 26、oxlint + oxfmt、Electron Forge、Next.js App Router 页面 + 本机 Route Handlers BFF、Supabase Auth、MikroORM、publishable key / secret key、apps/web 边界与依赖方向、Q / DD 引用），并按 `docs/conventions.md` / `docs/code-map.md`（FOMA-16）对齐 SSOT；v0.6（2027-01-01，FOMA-22）——处理 PR #11 审查遗留 Should-fix / Nit：§4.2 明示「脚手架未就绪的文档 / CI / 配置类 PR 按 §2 未运行口径放行」并消除与「必需检查全绿」的读法冲突；§1 / §8 区分机器人 review「通过 → `COMMENT`、退回 → `REQUEST_CHANGES`（不可用时回退 `COMMENT`）」；§8 第 4 项恢复「`gh run rerun` 触发细节同样以智能体优化师编写的机器人 instructions 与 workflow step instructions 为准」；各节合并结果统一为「已执行 `gh pr merge <PR号> --squash --auto`：已合并 / 已启用 auto-merge 等待必需检查通过」；v0.5（2027-01-01，FOMA-19）——补充「合并前须先 resolve 未解决 review 对话线程」（ruleset `protect-main` 开启 Require conversation resolution，否则 `gh pr merge` 被 `base branch policy prohibits the merge` 拦住）并对齐 APPROVE / `Required approvals: 0` 口径；v0.4（2027-01-01，FOMA-19）——合并口径同步为「审查通过且必需检查全绿、对话已解决后由代码审查机器人自动执行 `gh pr merge <PR号> --squash --auto` 完成 Squash 合并（未全绿时已开启 auto-merge 等待检查通过）」；v0.3（2027-01-01，FOMA-13）——通用规则、四项质量检查、通用架构 / 契约 / 硬约束清单与各栈章节已整合架构师、客户端开发、服务端与数据、RAG 与评测、运维的 FOMA-13 评论；四项命令与失败判据按运维定稿（PR #7，已合入 main）对齐。后续以 `CONTRIBUTING.md` 第 5 节与 `docs/ci/README.md` 为准。
>
> **依据**：FOMA-12 最终设计方案 v2（`01a2d110-f63d-76a2-b9a0-5838e585e3fe`）§3.1 / §3.4、FOMA-12 原方案（`01a2d10b-c3a1-754f-9562-57fe6df979dc`）§3.2 / §3.3、FOMA-13 分派（`01a2d125-7e11-7daa-b9f0-cdb1e8c3c621`），FOMA-13 各成员评论：架构师 `01a2d128-8c02-7b1e-a7c9-98f7903d3dac`、服务端与数据 `01a2d127-d8a5-7317-99f8-82426cc7bad9`、客户端开发 `01a2d128-4eb4-7117-9639-0b1aa8837fec`、RAG 与评测 `01a2d128-5543-7c80-90d5-c97b1c949785`、运维 `01a2d12b-46a8-705e-9ae2-4c38d5e7bcee`（PR #7）；FOMA-17（`01a2d147-e3d7-7678-9094-ff58b5adae86`）依据 FOMA-14 定稿（`01a2d124-072b-7e73-8ae4-d3877a2d3176`，PR #12）后的 `docs/architecture/**`（v2.0：`tech-stack-architecture.md` / `decisions.md` Q-01～Q-30 / `deferred-design.md` DD-01～DD-32 / `glossary.md` v1.2）、运维 FOMA-15 同步后的 `CONTRIBUTING.md` / `docs/ci/README.md`、现行项目描述；FOMA-26（`01a2d1c7-0ca3-7a20-8c3d-3aabc3e456ef`）依据 FOMA-16 边界检查定稿（dependency-cruiser 唯一实现、根 `.dependency-cruiser.cjs`、折入 `pnpm lint`；运维 FOMA-25 落地）与 FOMA-24 同步后的 `docs/conventions.md` §3 / `docs/code-map.md`（PR #19）。
>
> **维护**：文档与论文（总稿、校对、模板）；各栈章节由对应负责人提供要点并确认合稿；漏报回写与规则调整经 PR 修改本文件。仓库 `docs/` 为单一事实来源（SSOT），工作区文档只做索引、不复刻正文。
>
> **命名说明**：包名以架构师初始布局定稿为准——`apps/desktop`、`apps/web`、`apps/api`、`@handout/contracts`（`packages/contracts`）、`@handout/deterministic`（`packages/deterministic`，即 DET-PKG，FOMA-12 v2 中泛称 `packages/rag-*`）、`eval/`、`supabase/`。

## 1. 使用说明

- **审查流程（FOMA-13 定稿，方案 B；FOMA-27 同步细化工作流）**：项目工作流为 11 状态 / handler 自动交接——`backlog` → `requirements`（需求澄清，产品经理）→ `planning`（计划中，OpenSpec 负责人，架构师把关）→ `todo` → `in_progress`（开发实现 + 作者自查）→ `testing`（测试验收，测试与质量）→ `to_verify`（待验收，首领小花颜）→ `in_review`（代码审查机器人）→ `done`；`blocked` / `cancelled` 兜底；简单任务可由首领直接从 `todo` / `in_progress` 推进（完整规则见 `CONTRIBUTING.md` §1）。**进入 `in_review` 的前置**：关联 issue 已通过「测试验收」（`testing`）与「待验收」（`to_verify`）并由首领移交，且作者已完成自查（提交 PR 后、移到「测试验收」前）并在交付评论留痕（见 §2）。issue 进入 `in_review` 后由**代码审查机器人**终审，固定路由 `next=done` / `back=in_progress`；机器人对 PR 再做一次独立审查（`code-review --comment` 行内意见 + 审查摘要），与作者自查不冲突。**Mika 退为兜底复审 / 异常与争议处理**（机器人不可用、审查结果被反驳、争议裁决、试运行校准）。审查通过且必需检查全绿、review 对话线程全部 resolve 后（脚手架未就绪的文档 / CI / 配置类 PR 按 §2 未运行口径放行，见 §4.2），由**代码审查机器人**执行 `gh pr merge <PR号> --squash --auto`：必需检查全绿且对话已解决时直接完成 Squash 合并；尚未全绿时已启用 auto-merge 等待必需检查通过。ruleset `protect-main` 已开启 **Require conversation resolution**：尚存未解决 review 对话线程时 `gh pr merge` 会被 `base branch policy prohibits the merge` 拦住，须先 Resolve 线程（GitHub 页面 Resolve conversation 或 `gh api graphql resolveReviewThread`）再合并；属已修复且复审已确认的旧线程由审查机器人 resolve 后合并，仍属未解决阻塞 / 待作者回应的线程不得自行 resolve，应退回 `in_progress`（交首领重派原实现者）或提示作者处理。实现者不得自行合并 PR，项目负责人保留最终干预权。测试验收、待验收或 `in_review` 任一环节不通过 → 退回 `in_progress` 并由首领重派原实现者；`planning` 需求不清 / 需补需求 → 退回 `requirements`。
- **审查依据优先级**：issue 正文验收标准与已定稿的 OpenSpec / 设计文档（如 `docs/architecture/*`、`docs/conventions.md`、`docs/code-map.md`、`packages/contracts`）> 本清单 > PR 描述与评论讨论。**未定稿的评论讨论不作审查依据**。
- **双落点**：GitHub PR 行内意见（review 评论，高置信度约 ≤10 条 + 1 条汇总）+ issue 评论「审查摘要」（固定字段，模板见 `review-summary-template.md`）。
- **范围限定**：仅按本 PR diff 与关联 issue 的验收标准审查；与本次改动无关的历史问题不作阻塞项（可记 Nit 或另开 issue），不要求无关重构。
- **权限边界**：机器人只读仓库、只提意见，不改业务代码、不自动修复、不 push、不做 CD、不改 issue 范围与流程配置；唯一例外为首领明确分派小修时单独提交并留痕，以及审查通过且必需检查全绿、review 对话线程 resolve 后自动执行 `gh pr merge <PR号> --squash --auto` 完成 Squash 合并（合并前可 resolve 已修复且复审确认的旧 review 对话线程，`gh api graphql resolveReviewThread`；存在未解决阻塞 / 待作者回应的线程时不得 resolve、不得合并）。机器人在 GitHub 的 review：通过以 `COMMENT` 记录结论，退回以 `REQUEST_CHANGES` 提交（不可用时回退 `COMMENT`），均附行内意见；与 PR 同为 `multica-ai` 身份，GitHub 拒绝 `APPROVE`（报错 `Review Can not approve your own pull request`，见 `docs/ci/BRANCH_PROTECTION.md` §0.2），`Required approvals: 0` 下通过不以 GitHub `APPROVE` 为前提，也不需要项目负责人 Approve；具体以机器人 instructions 为准。

## 2. 进入审查前置条件（缺一不受理 / 退回）

进入 `in_review` 的 PR 须已由「待验收」（`to_verify`，首领小花颜）移交（此前已通过「测试验收」`testing` 与「待验收」`to_verify`）；下列条件缺一不受理 / 退回：

| #   | 前置条件                                                                                                                                                                                                                                                     | 核对方式                                                                        | 不满足时                                                                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1   | **已通过测试验收与待验收**：关联 issue 已走完 `testing`（测试与质量）→ `to_verify`（首领）并移交 `in_review`，留存测试与质量验收记录与首领待验收结论                                                                                                         | issue 状态 / 评论流                                                             | 阻塞项：退回 `in_progress` 交首领重派原实现者补验，不进入审查                                        |
| 2   | **作者自查已完成并留痕**：提交 PR 后、移到「测试验收」前已用 Claude Code 内置 `simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review` 对本次 diff 自查，修复已推送到同一 PR 分支，交付评论写明自查结果（用了哪些 skill、处理了哪些问题 / 无发现） | PR / issue 评论                                                                 | 阻塞项：退回补做自查并在交付评论留痕                                                                 |
| 3   | **CI 全绿**：lint / format / typecheck / test（及 build、PR 标题检查）全部运行并通过                                                                                                                                                                         | PR Checks / `gh pr checks` / Actions run（记录 job 名 + run URL + PR head SHA） | 打回 `in_progress` 并写明失败项 / 原因，或写明「等待重跑 / 修复后复审」；**CI 失败或无结果不得放行** |
| 4   | PR 标题以 `FOMA-<编号>: ` 开头，或分支可追溯至 issue                                                                                                                                                                                                         | PR 标题 / `check-title`                                                         | 阻塞项：按「PR 未关联 issue / 标题不规范」记录                                                       |
| 5   | PR 模板完整：对应 issue、改动说明、验证方式、影响范围（含是否触及隐私 / 数据迁移 / 配置边界）、自查清单                                                                                                                                                      | PR 正文                                                                         | 阻塞项：列出缺失字段，退回补全                                                                       |
| 6   | 作者自测证据：本地 `lint / format:check / typecheck / test`（及 build）执行命令与结果（或说明不适用原因）                                                                                                                                                    | PR「验证方式」                                                                  | 阻塞项：退回补全自测证据                                                                             |

- CI 由运维书面豁免特定检查的，须在审查摘要写明豁免项、原因与记录位置；无书面豁免的「跳过 / 未运行」不视为通过。
- **脚手架未就绪阶段**（无根 `package.json`，CI `detect` 输出 `ready=false`）：四项 job 为 `skipped`，**不视为通过**，不得写成「通过」；此类 PR 仅限文档 / CI / 配置类，须在审查摘要写明「未运行（不适用：脚手架未就绪，来源：CI skipped）」及运维书面豁免 + 原因；脚手架 PR 合并后立即转为硬门禁（分支保护必需检查已含 `format`，见 `docs/ci/BRANCH_PROTECTION.md`）。

## 3. 四项质量检查（lint / format / type-checks / tests）

### 3.1 命令

命令名与失败判据已由**运维牵头、结合客户端开发 / 服务端与数据 / RAG 与评测意见定稿**（运维 FOMA-13 PR #7，已合入 main），写入 `CONTRIBUTING.md` 第 5 节、`docs/ci/README.md`、根 `package.json` scripts 与 `turbo.json`，并由 CI、审查机器人本地复跑与作者自测共用。**根命令是唯一入口**；子包按需定义同名脚本供本地迭代（`pnpm --filter <pkg> <script>`），验收以根命令为准；统一使用 pnpm（版本由根 `packageManager` 固定），Node 版本见 `.nvmrc`（26）。

| 检查项        | 根目录命令                                                    | 推荐实现（脚手架就绪时）                                                                                                                      | 对应 CI 检查  | 备注                                                                                                                                                                                                                                                                         |
| ------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| lint          | `pnpm lint`（= `turbo run lint && pnpm run lint:boundaries`） | `turbo run lint`（oxlint）+ `pnpm run lint:boundaries`（dependency-cruiser，根 `.dependency-cruiser.cjs`，运维维护；边界检查不进 turbo 缓存） | `lint`        | oxlint 静态检查（规则与 `ignorePatterns` 以根 `.oxlintrc.json` 为准）只管代码质量，不与 oxfmt 重复报格式问题；边界检查折入同一 `lint` job，**不新增 CI 必需检查**（`ci.yml`、`turbo.json`、ruleset 与六项必需检查不变；保留 `lint:boundaries` 子脚本用于局部调试与失败定位） |
| format        | `pnpm format:check`（修复：`pnpm format`）                    | 根目录 `oxfmt --check .`（修复：`oxfmt --write .`）                                                                                           | `format`      | 根目录 oxfmt 全仓执行，覆盖根文档、`docs/` 与所有包；**不新增 Turbo format 任务**；检查只读不改写                                                                                                                                                                            |
| type-checks   | `pnpm typecheck`                                              | `turbo run typecheck`（各包 `tsc --noEmit` 或 `tsc -b`）                                                                                      | `typecheck`   | `packages/contracts` 通过 `^typecheck` 优先通过；客户端拆 main/preload 与 DOM 两套 tsconfig                                                                                                                                                                                  |
| tests         | `pnpm test`                                                   | `turbo run test`（非 watch 模式）                                                                                                             | `test`        | 单测 mock 数据库（MikroORM）/ Supabase 与模型 provider，不依赖真实网络 / 密钥 / 数据库 / 本机讲义                                                                                                                                                                            |
| （补充）build | `pnpm build`                                                  | `turbo run build`                                                                                                                             | `build`       | FOMA-10 CI 基线保留的附加必需检查，失败或无结果同样不得放行                                                                                                                                                                                                                  |
| PR 标题       | —                                                             | `.github/workflows/pr-title.yml`                                                                                                              | `check-title` | 标题 `FOMA-<编号>: 摘要`（半角 / 全角冒号均可）或分支名含 `FOMA-<编号>`                                                                                                                                                                                                      |

**各包脚本约定（`apps/*`、`packages/*`）**：`lint` 与 `typecheck` 每包必须定义（含 TS / JS 源码的包）；`test` 有测试的包必须定义（非 watch，实际运行用例），没有测试的包**不定义** `test`（Turbo 跳过），**不得定义恒返回 0 的占位 `test`**；`format:check` / `format` 由根目录 oxfmt 全仓执行，包内可选（`oxfmt --check .` / `oxfmt --write .`）；`build` 由 `apps/*` 与可构建 / 可发布包定义。

### 3.2 失败判据与本地修复（运维定稿，PR #7）

| 检查                | 失败判据（任一命中即该项失败）                                                                                                                                                                                                                                                                             | 通过判据 / 本地修复 / 说明                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lint`              | 退出码非 0：任一包存在 oxlint error 级诊断、oxlint 配置 / 解析错误、脚本缺失或执行异常；或边界检查（`pnpm run lint:boundaries` / dependency-cruiser）失败——命中禁止边、循环依赖、未解析本地导入（`../../packages/...` 深层相对引用 / 未声明子路径导入等）或 `.dependency-cruiser.cjs` 配置错误，退出码非 0 | 全部包与边界检查退出码 0；warning 不单独判失败，但新增 warning 应修复或在 PR 说明；`pnpm lint` 按提示改；CI 禁止 `--fix`；边界检查口径与 `CONTRIBUTING.md` §5.1 / §5.3、`docs/ci/README.md`（运维在 FOMA-25 同步）一致——边界检查失败即 `pnpm lint` 失败，不新增 CI 必需检查；`lint:boundaries` 可单独复跑定位失败规则（规则 `name` 对应 `docs/conventions.md` §3 条目）                                                                                                                                                                                                                   |
| `pnpm format:check` | 退出码非 0：任一未被 `.oxfmtrc.json` 的 `ignorePatterns`（及 `.gitignore` 等忽略规则）忽略的文件不符合 oxfmt 格式、oxfmt 配置错误或脚本缺失                                                                                                                                                                | 全部匹配文件格式检查通过；本地先运行 `pnpm format` 再提交；CI 禁止 `--write`；`.oxfmtrc.json` 的 `ignorePatterns`（`.gitignore` 语法；oxfmt 同时遵循 `.gitignore` 并默认忽略 lockfile 与 `.git` 等）仅放行生成物 / 构建产物 / lockfile / 第三方依赖 / 生成资产（至少 `node_modules`、`dist`、`build`、`out`、`.next`、`coverage`、`.turbo`、lockfile（`pnpm-lock.yaml` 等）、`docs/architecture/assets/**`），**不得忽略手写源码、测试、配置与文档**，其变更按高风险路径审查；格式基线 UTF-8、LF 行尾、2 空格缩进、文件末尾换行、去除行尾空白（Markdown 行尾空白按 `.editorconfig` 保留） |
| `pnpm typecheck`    | 退出码非 0：任一包出现 TypeScript 诊断错误、tsconfig 错误或脚本缺失                                                                                                                                                                                                                                        | 全部包退出码 0，无 TS 诊断错误；不得用 `next build` / `pnpm test` 代替 typecheck；不得靠无说明的 `@ts-ignore` / `@ts-expect-error` / 扩大 `skipLibCheck` 掩盖自身代码错误（确需单处豁免须带理由注释并在 PR 说明）                                                                                                                                                                                                                                                                                                                                                                         |
| `pnpm test`         | 退出码非 0：任一用例失败 / 断言或快照失败；定义了 `test` 的包**未收集到任何用例**（禁止 `--passWithNoTests` 等方式绕过）；存在 `.only`；测试依赖真实网络、真实密钥、真实讲义或非确定性因素（超时 / 随机 / 当前时间未固定）                                                                                 | 全部包退出码 0 且确有测试执行；临时 `.skip` 须在 PR 说明并开 issue 跟踪；不允许靠 retry 掩盖 flaky；`coverage` 本期不作硬门禁（覆盖不足列 Should-fix）                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `pnpm build`        | 退出码非 0：任一可构建包构建失败、构建依赖真实密钥 / 外部网络或脚本缺失                                                                                                                                                                                                                                    | 全部可构建包退出码 0；如需环境变量，在 CI 中使用无敏感信息的占位值                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `check-title`       | PR 标题不以 `FOMA-<编号>: ` 开头且分支名不含 `FOMA-<编号>`                                                                                                                                                                                                                                                 | 二者满足其一；推荐标题以 `FOMA-<编号>: ` 开头                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

- **口径与禁止事项**：不得通过放宽规则、扩大 ignore、加 `--passWithNoTests`、`|| true`、注释掉检查、跳过测试等方式「做绿」；确需单处豁免（如 `// oxlint-disable-next-line <rule>`、`@ts-expect-error`）必须带理由注释并在 PR 说明，由审查者判断是否可接受。
- **共同判据**：四项任一退出码 ≠ 0 即失败；以 CI job 结果（job 名 + run URL + PR head SHA）为准，机器人本地复跑注明「本地复跑」。
- **「无结果」判定**：job 未运行、被取消、超时、长时间 pending、或脚手架已就绪却仍为 `skipped` —— 一律不得视为通过。
- 脚手架落地后根命令缺失（`Missing script`）本身即失败，不能以「尚未接入」放行。
- 四项结果必须是**实际运行结果**；作者在 PR 中的自述不能替代 CI / 本地复跑结果。
- **运维书面豁免**：特定检查因基础设施故障等确需临时豁免时，由运维在 PR 与 issue 写明豁免项、原因与补跑计划，并写入审查摘要；**豁免不替代最终通过**，补跑通过后方可合并。

### 3.3 结果来源与复跑路径

审查摘要中每项质量检查都必须注明来源（`CI` / `本地复跑` / `触发重跑`）：

| 情形                                         | 处理                                                                                                                                                                                                   | 来源写法        |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| CI 已运行且通过                              | 以 CI 结果为准，不重复批量本地复跑                                                                                                                                                                     | `CI`            |
| CI 无结果（未触发 / 取消 / pending）或需核对 | 机器人在本地按约定命令**只读复跑**（`lint` / `format:check` / `typecheck` / `test`），不改工作树、不自动修复；`coverage/`、`.turbo/`、`*.tsbuildinfo` 等写入物须已在 `.gitignore` 中，保证不污染工作树 | `本地复跑`      |
| CI 失败需重跑                                | 机器人可按负责人授权的 `actions:write` 权限触发 `gh run rerun`；默认也可由 PR 作者或运维触发；重跑仍失败或无法触发时记为失败并退回 / 写明「等待修复后复审」                                            | `触发重跑`      |
| 运维书面豁免（仅限基础设施故障等）           | 运维在 PR 与 issue 写明豁免项、原因与补跑计划，并写入审查摘要；豁免项不计为通过，**不替代最终通过**（补跑通过后方可合并）                                                                              | `书面豁免`      |
| 脚手架未就绪（仅文档 / CI / 配置类 PR）      | 记「未运行（不适用：脚手架未就绪）」，不得写「通过」                                                                                                                                                   | `CI（skipped）` |

### 3.4 CI 对齐落实情况（运维 FOMA-13 PR #7，已合入 main）

四栈提出的 CI 缺口已由运维在 PR #7 落实，审查时核对以下事项与 `CONTRIBUTING.md` 第 5 节、`docs/ci/README.md`、`docs/ci/BRANCH_PROTECTION.md`、PR 模板保持一致：

1. `ci.yml` 新增 `format` job（`run: $PM run format:check`），与 `lint / typecheck / test / build` 并列；`detect` 必需根脚本清单更新为 `lint, format:check, typecheck, test, build`；
2. 分支保护必需检查更新为 `lint`、`format`、`typecheck`、`test`、`build`、`check-title`（`format` 需在仓库中至少有一次运行记录后才能在规则集中勾选）；
3. PR 模板新增四项质量检查与 `build` 的本地结果表 / 勾选项、关联 issue 验收标准逐条自查、隐私 / 数据迁移 / 配置边界与高风险路径声明；`CONTRIBUTING.md` 本地检查补 `pnpm format:check`；
4. **不加会让 `detect` 误判脚手架就绪的占位 `package.json` / lockfile**，保持脚手架未就绪时 5 个 job skipped 且工作流绿色（已在 PR #7 实测）；
5. CI 任务无 Secrets、`permissions: contents: read`，沿用 `docs/ci/README.md` §4 约束；真实模型 / DB 集成与评测脚本走独立命令（如 `eval/scripts/*`、`pnpm test:integration`），不进 PR 的 `pnpm test` 门禁；
6. 合并方式定稿：**仅 Squash merge**（Squash commit 默认标题取 PR title），审查通过且必需检查全绿、review 对话线程 resolve 后由代码审查机器人执行 `gh pr merge <PR号> --squash --auto`：已全绿且对话已解决时完成 Squash 合并，尚未全绿时已启用 auto-merge 等待必需检查通过（`Required approvals: 0`，无需负责人 Approve / 手动合并）；ruleset `protect-main` 已开启 Require conversation resolution，存在未解决 review 对话线程时先 Resolve（GitHub 页面 Resolve conversation 或 `gh api graphql resolveReviewThread`；已修复且复审确认的旧线程由机器人 resolve，未解决阻塞 / 待作者回应的线程不得自行 resolve）再合并，否则 `gh pr merge` 会被 `base branch policy prohibits the merge` 拦住；合并后自动删除源分支；合并提交 / Rebase 合并关闭（需管理员在 GitHub 设置，见 `BRANCH_PROTECTION.md` §0.1）；
7. 根 `package.json` 脚本、根 `oxlint` / `oxfmt` devDependency 与根 `.oxlintrc.json` / `.oxfmtrc.json`（含 oxfmt `ignorePatterns`）随脚手架 PR 落位（本 issue 不加占位文件），口径与 `CONTRIBUTING.md` §5 及 `docs/ci/README.md` 一致。

### 3.5 失败项记录要求

每条失败项须包含：执行的命令、失败用例或 `文件:行号`、错误摘要（脱敏后）、来源。**不得粘贴密钥、Token、完整讲义原文或原始日志全文**。示例格式见 `review-summary-template.md` 第 4 节。

## 4. 意见分级与通过 / 退回规则

### 4.1 意见分级

| 级别                   | 定义               | 典型情形                                            | 是否阻塞       |
| ---------------------- | ------------------ | --------------------------------------------------- | -------------- |
| **阻塞（Blocker）**    | 必须修复后才能通过 | 见下方 Blocker 清单                                 | 是             |
| **建议（Should-fix）** | 值得改进但不阻塞   | 可简化 / 复用、测试覆盖不足、命名与注释、小性能问题 | 否，记为遗留项 |
| **提示（Nit）**        | 风格类             | 格式细节、措辞、局部可读性                          | 否，记为遗留项 |

**Blocker 清单**（通用，来自 FOMA-12 v2 §3.1；各栈具体 Blocker 见第 6 节）：

1. 代码质量检查 lint / format / type-checks / tests（及 build）任一项失败，或 CI 失败 / 无结果（无运维书面豁免并写明原因）；
2. 正确性 bug（含解析失败、检索为空、引用校验不通过、模型超时等降级路径缺失或错误）；
3. 安全 / 隐私硬约束被破坏：密钥进代码或日志、原始讲义上传云端、绕过受控 IPC 或 RLS、日志打印敏感文本；
4. 破坏确定性环节 / 模型环节分离；
5. 提示词 / 配置未版本化或硬编码关键参数；
6. 评测不可复现或评测集污染；
7. 指标口径错误（与定稿口径 / OpenSpec evaluation spec 不一致）；
8. 缺必要测试，或实现与 issue 验收标准不符；
9. 超出 issue 范围的无关改动；
10. PR 未关联 issue / 标题不规范 / PR 模板缺失关键项。

**证据要求**：每条阻塞项必须带 `文件:行号` + 触发条件 / 证据 + 建议改法；质量检查失败项需带命令、失败用例或 `文件:行` 与错误摘要；**无证据不得升级为阻塞**。

### 4.2 通过（→ `done`）

同时满足以下条件才可判「通过」：

- 已通过测试验收（`testing`）与待验收（`to_verify`）并由首领移交 `in_review`，作者自查已完成并留痕（§2 第 1、2 项）；
- 0 个未解决阻塞项；
- CI 绿；
- 审查摘要含 **lint / format / type-checks / tests 四项结果且全部通过**（或运维书面豁免并写明原因）；
- **脚手架未就绪例外口径**：脚手架未就绪的文档 / CI / 配置类 PR 按 §2 未运行口径放行——无根 `package.json`、CI `detect` 输出 `ready=false` 时四项 job 为 `skipped`，记为「未运行（不适用：脚手架未就绪，来源：CI skipped）」，不得写成「通过」，不视为违反上一条「必需检查全绿」；此例外仅限文档 / CI / 配置类 PR，脚手架就绪后立即失效并转为硬门禁；
- issue 验收标准逐条有证据；
- PR 模板完整；
- 如触及高风险路径（§4.4），已完成人工复核签字。

仅 Should-fix / Nit 遗留时不阻塞，记录为遗留项。通过后：在 issue 写入审查摘要（结论：通过），PR 侧按机器人 instructions 以 `COMMENT` review 记录结论（退回场景以 `REQUEST_CHANGES`，不可用时回退 `COMMENT`），workflow 路由 `next=done`；**审查通过后由代码审查机器人执行 `gh pr merge <PR号> --squash --auto`：已全绿且对话已解决时完成 Squash 合并，尚未全绿时已启用 auto-merge 等待必需检查通过（`Required approvals: 0`，无需负责人 Approve / 手动合并）**。合并前须先确认 PR 无未解决 review 对话线程：ruleset `protect-main` 已开启 Require conversation resolution，存在未解决线程时 `gh pr merge` 会被 `base branch policy prohibits the merge` 拦住，须先 Resolve（GitHub 页面 Resolve conversation 或 `gh api graphql resolveReviewThread`；已修复且复审确认的旧线程由机器人 resolve，未解决阻塞 / 待作者回应的线程不得自行 resolve，改退回 `in_progress` 或提示作者处理）；因未解决线程导致合并被拒时，先排查并 resolve 后重试。PR 合入条件（FOMA-12 v2 / `CONTRIBUTING.md`）：CI 绿 + 审查摘要含四项结果且全部通过（或运维书面豁免并写明原因；或脚手架未就绪的文档 / CI / 配置类 PR 按 §2 / §4.2 未运行口径放行并写明）+ 无阻塞意见 / 对话已解决 + 测试与质量验收记录 + issue 验收标准逐条勾选 + 高风险路径人工复核；仅 Squash merge。

### 4.3 退回（→ `in_progress`）

满足任一条件即退回：

- ≥1 个未解决阻塞项（含 lint / format / type-checks / tests 任一项失败、CI 失败或无结果）；
- 未通过测试验收 / 待验收，或作者自查未完成 / 未留痕；
- 测试与质量「验收不通过」；
- 兜底复审（Mika）不通过。

退回评论必须列出**带编号的阻塞项清单**（位置 + 证据 + 期望 / 建议改法；质量检查含失败项与命令）与待补项，**禁止模糊退回**。退回后交回小队（`multica issue assign <id> --to-id 8b38b1fb-09c3-42fb-af85-35fa123d5606`），由首领重派原实现者，不靠猜 PR 作者。

### 4.4 高风险路径升级

涉及以下路径的 PR，**机器人不得自行判定通过**：需标红并在审查摘要写明需人工复核，由对应领域负责人签字确认后（在审查摘要「高风险路径升级」字段记录复核人、时间与结论）方可判「通过」：

| 路径 / 变动                                                                                                                                                                                                                                                            | 需人工复核（签字）                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `supabase/migrations/**`、RLS 策略 / 校验 SQL、鉴权（Supabase Auth / JWT 校验守卫 / Custom Access Token Hook）、密钥 / 环境变量                                                                                                                                        | 服务端与数据（跨模块时架构师会签）                                                                                           |
| `packages/contracts`（`@handout/contracts`）契约、表结构、包依赖图（`package.json` / workspace / `turbo.json` 依赖边）、新增包 / 包边界                                                                                                                                | 架构师（契约/数据时服务端与数据会签）                                                                                        |
| 模型适配层、RAG 提示词模板 / 版本、配置快照结构、切分算法、指标口径                                                                                                                                                                                                    | 架构师 + RAG 与评测（涉及服务端实现时 + 服务端与数据）；指标口径或切分算法变更还须附「同评测集同配置」对比，或写明不可比原因 |
| 依赖版本升级、打包配置（Electron Forge）、`next.config.*` / 本机 Next.js BFF（Route Handlers）配置 / CSP、`.oxfmtrc.json` / `.oxlintrc.json`（`ignorePatterns` / 规则）与边界检查规则（dependency-cruiser 根 `.dependency-cruiser.cjs` / 允许清单）、CI / 分支保护配置 | 运维 + 架构师                                                                                                                |
| 涉密或跨模块契约                                                                                                                                                                                                                                                       | 再升级首领 / 项目负责人                                                                                                      |

### 4.5 误报 / 漏报 / 返工

- 作者可在 PR 行内给出理由反驳，由 Mika / 对应领域负责人裁决并留记录；判为误报的同类意见不再阻塞，并反馈智能体优化师迭代 instructions（同类误报 ≥2 次触发校准）。
- 漏报由 CI、测试与质量、Mika 兜底；典型漏报回写本清单对应章节或 CI 规则。
- 同一 PR 默认 **1 次初审 + 1 次修复后复审**（按 head SHA 去重，复审只重跑未解决项）；行内意见限高置信度（约 ≤10 条 + 1 条汇总）。
- 同一 issue 连续退回 ≥2 次由首领介入，判断需求不清还是实现问题。

## 5. 通用审查清单（所有 PR 必查）

### 5.1 流程与 PR 规范

- [ ] PR 关联 issue，标题以 `FOMA-<编号>: ` 开头或分支可追溯至 issue；一个 issue 通常对应一个 PR，拆分时说明依赖关系。
- [ ] PR 模板完整：对应 issue、改动说明、验证方式（实际执行过的命令与结果）、影响范围（模块、破坏性变更、数据库 / Supabase 变更含回滚或前向修复方式、配置 / 环境变量变更只列变量名）、自查清单逐条勾选。
- [ ] 改动聚焦，不夹带无关重构、纯格式化噪音或依赖升级（依赖升级单独 PR）。
- [ ] issue 验收标准逐条有对应实现或证据（测试、截图、录屏、可复现命令、记录文件）；界面改动附截图 / 录屏或可复现命令，本机无法运行时写明原因交测试与质量补验（**不作为退回理由本身**）。
- [ ] 新增 / 修改逻辑有对应测试，覆盖边界与降级路径；修复缺陷时有回归测试。
- [ ] 全栈 TypeScript：新增业务代码为 TypeScript，类型清晰；不用无理由 `any` / `@ts-ignore` / 类型断言绕过运行时校验。
- [ ] 保持项目范围边界（非目标）：不做扫描版 PDF OCR、手写批注、图片公式识别；不做学生端和移动端；不做 CD / 部署；不接 MCP；RAG 不接入 LangSmith、Tavily 等项目配置之外的外部服务（详见 §6.2、§6.5）。
- [ ] 接口 / 使用方式 / 配置 / 流程变更已同步更新 `README.md`、`CONTRIBUTING.md`、`docs/` 或 OpenSpec 计划；OpenSpec change 的 `design.md` 含「代码落位与依赖影响」。
- [ ] 作者自查已完成并留痕：提交 PR 后、移到「测试验收」前已用 Claude Code 内置 `simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review` 对本次 diff 自查，修复已推送到同一 PR 分支，交付评论写明自查结果（skill 与处理的问题，或无发现）；`in_review` 的独立审查（`code-review --comment` 行内意见 + 审查摘要）与作者自查不冲突。
- [ ] 可简化 / 重复实现点已检查（`simplify` 建议仅作 Should-fix / Nit）。

### 5.2 架构与依赖方向（架构师提供，A1–A5）

> 审查基准：issue 验收标准 + 已定稿 `docs/architecture/*` + `packages/contracts` + `docs/conventions.md` / `docs/code-map.md`，不以未定稿评论为准。`【阻塞】` = Blocker，`【建议】` = Should-fix / Nit。

- **A1【阻塞】依赖方向**：`apps/* → packages/*` 单向；`packages/deterministic → packages/contracts`；`@handout/contracts` 仅依赖 zod；无 `packages → apps`、无 apps 间源码 import、无循环依赖。证据：依赖图 / 边界检查通过（dependency-cruiser，根 `.dependency-cruiser.cjs`，允许清单归运维维护，折入 `pnpm lint` / `pnpm lint:boundaries`，按 `docs/conventions.md` §3）。
- **A2【阻塞】渲染进程与 BFF 边界**：`apps/web` 页面不直接使用 `ipcRenderer` / `fs` / Node / Electron 原生模块、Supabase 客户端，本地能力只经 preload `window.desktopAPI` 白名单方法 + Zod 契约；页面不直连任何 Supabase 服务、不持任何 Supabase key / 密钥（publishable key 仅由 BFF 服务端使用，属公开值）；本机 BFF（Route Handlers）仅服务端对接 Supabase Auth / Realtime（`supabase-js` + `@supabase/ssr`，publishable key）、不持 secret key、不做模型调用、不直连 PostgreSQL / Storage / PostgREST（Data API）、不重算确定性算法；BFF 服务端代码与渲染端隔离（`server-only` / 仅 Route Handlers 引用）；页面不 import `@handout/deterministic` 在渲染端重算切分 / 定位 / 指标。
- **A3【阻塞】主进程与服务端边界**：原始文件解析只在 `apps/desktop` 主进程（服务端不解析原始文件）；主进程不直连 Supabase、不持 Supabase secret key / Auth 会话 / 模型密钥；界面与主进程的云端请求统一经 **本机 Next.js BFF → HTTPS REST API（Supabase JWT）→ NestJS**；同步只由主进程同步协调器在开关开启时经本机 BFF 发起。
- **A4【阻塞】NestJS 模块边界**：`SyncModule` 只接收与落库（`pendingIndex`），`IndexModule` 是索引唯一写入方（确定性预分词 tsvector + BGE-M3 向量 → `ready`）；`Course` / `Dataset` / `Config` / `Retrieval` / `Qa` / `Evaluation` / `Experiment` / `Report` 不越界、不互相复制 SQL 或业务逻辑；模型调用只在模型适配层。
- **A5【建议】包与目录治理**：新包 / 新依赖边已写入 `docs/code-map.md` / `docs/conventions.md`（SSOT）并同步边界检查允许清单（dependency-cruiser 根 `.dependency-cruiser.cjs`，运维维护，见 `docs/conventions.md` §3）；无 `shared` / `utils` 杂项包；无 `../../packages/...` 深层引用；新目录未违反 `docs/conventions.md`。

### 5.3 契约、数据模型与编号 / 定位规则（架构师提供，B1–B5）

- **B1【阻塞】契约单一事实来源**：schema / 类型 / 错误码 / `outcome` 枚举只在 `@handout/contracts` 定义；API 入参、模型结构化输出、数据集导入、启动期配置、IPC 入出参五处均以共享 Zod schema 校验；三端不复制或手写同义类型；错误响应统一结构，错误码与枚举一致（含 `HANDOUT_NOT_SYNCED` / `INDEX_NOT_READY` 等）。
- **B2【阻塞】片段编号与定位可追溯**：片段保留稳定 `chunkId`（同输入同配置可复现）、`handoutVersionId`、所属结构节点、页码、字符区间、前后片段指针 / 顺序；同步 / 定位校验 / 引用卡片 / 评测口径一致；金标证据锚定原文位置（页码 + 字符区间）而非片段编号；在线与离线定位校验使用同一实现。
- **B3【阻塞】切分硬约束**：叶节点内按段落与句子边界切分；同章节内自底向上合并到 600～800 字；不跨章节合并；固定长度基线（500/800/1000 字、重叠 100 字）独立实现且参数配置化并进配置快照；不把固定长度基线与「配置基线」混用。
- **B4【阻塞】术语与字段命名**：遵循 `glossary.md`——文本片段用 Chunk（禁 Segment / 文本块）、评测批次（禁评测运行）、配置快照 vs 配置基线、人工校正 / 人工校正记录、结论—引用对、金标证据、`outcome` 四值（`answered` / `no_retrieval` / `citation_check_failed` / `model_judged_not_covered`）；接口、表、代码标识不得另造同义词。
- **B5【建议】迁移与接口变更**：`supabase/migrations/` 按时间戳命名、一次变更一文件、只前进不回改；表结构 + RLS 策略 + 索引同 PR；接口变更同步更新 `@handout/contracts`；`.env` / 凭证不入库；依赖升级单独 PR。

### 5.4 项目硬约束（架构师提供，C1–C7；对应 FOMA-12 v2 硬约束逐条落到可检查项）

- **C1【阻塞】确定性环节与模型环节分离**：解析、切分、编号、定位校验、RRF、综合排序（相似度 + 章节邻近性）、指标统计、错误归因为确定性代码（`@handout/deterministic` 或服务端确定性编排），不调用模型、不依赖系统时钟 / 随机 / 环境变量（需显式注入）；模型调用只在服务端模型适配层五处——查询改写（可选）、embedding、重排（可选）、生成、评测批次支持度初判 / 忠实度；LangChain.js 仅做调用与结构化输出解析，不承担状态机 / RRF / 重排打分 / 定位校验 / 统计。
- **C2【阻塞】在线门控只走确定性**：在线问答（`QaModule`）门控 = 结构化输出 Zod 校验 + 定位校验；在线不做支持度初判 / 忠实度；支持度初判 / 忠实度只在评测批次 `EvaluationModule` 执行并写入评测批次校验记录；在线校验记录只含定位校验结果 + `outcome`（含重生成记录）。
- **C3【阻塞】密钥与日志**：密钥只存系统凭据库（本地凭据，如有）/ Supabase Vault / 服务端运行时；Supabase Auth 会话由本机 Next.js BFF 服务端经 `@supabase/ssr` / `supabase-js` 管理（publishable key），secret key 与模型 API Key 仅服务端（NestJS / Supabase Vault）；不进代码、渲染进程、日志、仓库（`.env.example` 仅变量名 + 占位）与本地工作区；运行日志仅脱敏元数据（`requestId` / `userId` / `route` / `status` / `latency` / `errorCode`），不打印 Authorization、API Key、连接串、讲义正文、模型原始响应全文；业务 trace 入 Supabase（受 RLS 约束）并与运行日志分离；健康检查不触发真实模型调用、不泄露密钥 / 连接串 / 模型供应商配置。
- **C4【阻塞】原始讲义默认不上云**：同步载荷仅限 Q-11 清单（讲义元数据 + 结构树 + 规范化正文段落序列 + 文本片段 + 评测集 / 配置快照 / 评测记录 / 问答记录 / 同步记录），不含原始讲义文件本体、原始版面坐标、解析临时文件、本地凭据与缓存；向量只由服务端 `IndexModule` 生成，客户端不上传；同步开关默认关闭，关闭时不发起同步请求、问答 / 评测入口禁用；仓库、测试 fixture 不含真实讲义、学生数据与未脱敏样本。
- **C5【阻塞】RLS 与请求级身份校验**：服务端只认 Supabase Auth 签发的 JWT（NestJS 经 JWKS / getClaims 校验），不信任客户端自报 `userId` / `workspaceId`；workspace / 角色 claims 来自 Supabase Auth JWT（Custom Access Token Hook 注入，来源限 `workspace_members` / `raw_app_meta_data`，不得用 `user_metadata`）；每张租户表 ENABLE RLS；每请求事务内 `SET LOCAL role authenticated` + `request.jwt.claims`，应用层同时显式 workspace 过滤；无 claims 查不到任何行、跨 workspace 读 0 行；标注 / 裁决硬规则在服务层（`annotator_id ≠ arbitrator_id`、同题项 ≥2 个独立标注身份）；access token / refresh token 由本机 Next.js BFF 管理会话与刷新，不下发至渲染进程页面脚本、不进日志；secret key 仅服务端（NestJS / Supabase Vault），不进渲染进程、日志、代码与本地工作区。
- **C6【阻塞】可复现与配置 / 提示词版本化**：同评测集 + 同配置快照可复现（无隐式随机 / 时间 / 网络依赖；模型与外部资源可 mock / 录制回放）；配置快照不可变、append-only，含生成 / embedding / 重排模型版本、检索参数、切分参数、提示词版本、分词器 / 词典版本；配置基线复制为新版本行、不改旧行；评测批次绑定 `datasetVersion + configSnapshotId`；关键参数与提示词版本不得硬编码在业务代码里而不进快照。
- **C7【阻塞】评测集不污染**：评测集版本化、不可变；导入经 Zod 校验；标注与裁决记录留痕；评测 / 实验不写回污染原版本；同一实验一次只改一个变量；指标名与口径按 `glossary.md` 与 DD-14（支持率与无依据引用率分别报告）；报告含样本量、均值、置信区间、失败案例。

### 5.5 失败路径、可验证性与记录（架构师提供，D1–D5）

- **D1【阻塞】问答状态机与降级路径（R1–R4）**：无召回不调用答案生成模型（`outcome=no_retrieval`）；校验不通过重生成最多 1 次，仍不通过逐条删除不通过引用，删后无任何通过项则整答降级为「讲义未覆盖」响应（`outcome=citation_check_failed`，不返回无依据断言与无引用正文）；模型不可用 / 超时 / 限流返回统一错误码、不产生无依据引用、不落库半成品；同步关闭 / 未同步 / 索引未 ready 不静默跳过（`HANDOUT_NOT_SYNCED` / `INDEX_NOT_READY`）；本地无原件按 R4 降级展示、不得显示为已核对；扫描版 PDF / 损坏文件明确报错、不做 OCR。
- **D2【阻塞】测试与可验证不变量**：新增 / 变更逻辑有对应单测；覆盖与本次 diff 相关的 FOMA-12 v2 可验证不变量（同输入同配置可复现、无召回生成调用次数为 0、重生成 ≤1、同步关闭不触网、模型故障不落半成品、日志脱敏、RLS 越权 0 行、批次绑定版本）；测试不依赖真实密钥 / 真实模型 / 真实数据库。
- **D3【阻塞】高风险路径升级**：涉及 `supabase/migrations/`、RLS、鉴权（Supabase Auth / JWT 校验守卫 / Custom Access Token Hook）、密钥 / 环境变量、依赖版本升级、打包配置（Electron Forge）、`.oxfmtrc.json` / `.oxlintrc.json`（`ignorePatterns` / 规则）与边界检查规则（`.dependency-cruiser.cjs` / 允许清单）、`@handout/contracts` 契约、RAG 提示词 / 配置结构、包依赖图（`package.json` / workspace / `turbo.json` 依赖边）的 PR，须标红并要求架构师 / 服务端与数据人工复核签字，审查机器人不得自行判定通过（详见 §4.4）。
- **D4【阻塞】记录与文档同步**：PR 模板完整、关联 issue、验收标准逐条有证据；接口 / 字段 / 编号 / 流程变化同步更新 `docs/architecture/`、`@handout/contracts`、`docs/code-map.md`、`docs/conventions.md`；OpenSpec change 的 `design.md` 含「代码落位与依赖影响」；新包 / 新目录 / 新公共模块已登记。
- **D5【建议】范围控制**：PR 聚焦本 issue；无关重构、纯格式化噪音、顺手依赖升级不混入。

## 6. 栈分区审查清单

> 各栈章节由对应负责人提供并经合稿；栈章节与 §5 通用清单叠加适用（不重复 §5 内容）。

### 6.1 `apps/web`（Next.js App Router：渲染进程页面 + 本机 Route Handlers BFF；Shadcn UI + Tailwind CSS + ECharts）—— 负责：客户端开发

**适用范围**：`apps/web/**`（页面、Route Handlers BFF、客户端适配层；含 `packages/ui` 若后续拆分）。

**审阅重点**

1. **运行形态（Q-09、Q-21、Q-30；DD-23）**：Next.js App Router 本机服务随 Electron 在本机运行（本地边界、不单独部署）——页面运行在 Electron 渲染进程（sandbox、无 Node / 文件权限），只加载本地 Next.js 界面；**Route Handlers 作 BFF**（BFF / 服务端域 = `src/app/api/**` + `src/server/**` + `src/middleware.ts`；`src/lib/` 仅纯前端，不属 BFF 域）在本机 Node 运行时运行，只做请求转发、Supabase Auth 会话管理（`supabase-js` + `@supabase/ssr`，publishable key）与 Realtime 私有频道订阅转 SSE，**不持 secret key、不做模型调用、不直连 PostgreSQL / Storage / PostgREST（Data API）、不重算确定性算法、不承载业务逻辑**；BFF 服务端代码须与渲染端页面 / 组件隔离（仅 Route Handlers 与服务端模块引用，渲染端不得 import，建议以 `server-only` 约束，见 `docs/conventions.md` §2 / §4.2）；不得使用已废弃的静态导出形态（`output: 'export'`）。`NEXT_PUBLIC_*` 会内联进渲染端产物，只能放非敏感配置（CI 构建只用占位值）；页面不得引入 `electron`、Node 内置模块、`child_process`、`pdfjs-dist` / `mammoth` / `officeparser` 等只在主进程可用的依赖，不 import `@handout/deterministic`。
2. **网络边界与适配层（Q-09、Q-21、Q-27、Q-30）**：页面只经受客户端适配层走本地同源请求调用本机 BFF，由 BFF 统一转发到 NestJS（HTTPS REST API + Supabase JWT）；渲染进程不直连 NestJS、不直连任何 Supabase 服务（Auth / Realtime 经本机 BFF 服务端对接；数据库 / Storage / RPC 只经 NestJS）、不持任何 Supabase key / 密钥（publishable key 仅由 BFF 服务端使用，属公开值）、不调模型 API；BFF 不持 secret key、不做模型调用、不直连 PostgreSQL / Storage / PostgREST（Data API）、不重算确定性算法，且 BFF 服务端代码与渲染端隔离（`server-only` / 仅 Route Handlers 引用）；桌面适配器（`window.desktopAPI`）与云端适配器分离，不在页面组件内散落裸 `fetch` / IPC 调用。
3. **鉴权状态（Q-09、DD-19）**：Supabase Auth 会话由本机 BFF 服务端经 `@supabase/ssr` / `supabase-js` 管理（publishable key）；access token / refresh token 不下发至渲染进程页面脚本，不写 `localStorage` / `sessionStorage` / IndexedDB / 页面可读 cookie、不进日志；登出或切换 workspace 时清理内存态与本地缓存并刷新会话。
4. **契约与类型（DD-03）**：API / IPC 入出参、错误码、outcome、引用 / 片段 / 配置字段复用 `packages/contracts` 的 Zod schema 与推导类型；不手写重复 interface，不用 `any` / 类型断言绕过运行时校验；校验失败走统一错误展示。
5. **降级与提示（Q-01、Q-25、DD-22）**：同步关闭时问答 / 评测入口禁用并提示「需开启同步并联网」，不静默发请求；`HANDOUT_NOT_SYNCED` / `INDEX_NOT_READY` 明确提示，不静默跳过；无本地原件的引用只读展示引用原文与定位元数据，并标注「未在本地原件中定位（降级展示）」，不得显示为已核对。
6. **引用与编号展示**：片段编号、页码、字符区间、前后片段指针按服务端 / 共享包输出原样展示，不在前端重排、重编或自行推算页码映射；定位点击使用记录中的页码 / 字符区间，不做模糊匹配。
7. **图表层（Q-03、DD-24）**：ECharts 只做渲染、下钻与导出，指标口径与聚合来自服务端 / 共享确定性包，不在前端重算或另立口径；实例在卸载 / 切换时 `dispose()`，resize 用 `ResizeObserver` 且防抖，避免每次 render 重建；支持按需引入控制体积；PNG / CSV 客户端导出，PDF 经主进程 `printToPDF` 另存。
8. **数据集与配置面板（阶段 4，预告）**：导入走 `packages/contracts` 的 Zod 校验并展示数据集版本；配置 / 提示词版本由接口提供，不在 UI 硬编码默认提示词或关键参数（切分预算、top-k、重排开关等）。
9. **隐私与日志**：`console` / 埋点 / 错误上报不打印 token、讲义正文、问题全文、用户信息；错误边界只展示错误码与友好文案；不把本地绝对路径或用户名带到界面或服务端。
10. **界面验证**：对照 issue 验收标准逐条有证据；受影响页面附截图 / 录屏或可复现命令；本机无法运行时写明原因交测试与质量补验（**不作为退回理由本身**）；术语与状态枚举沿用 `docs/architecture/glossary.md`（建议项）。

**常见阻塞项（Blocker）**

- 页面直连 NestJS 或任何 Supabase 服务（数据库、Auth、Storage、Realtime）、调模型 API，或出现 secret key / 模型 Key 硬编码、`NEXT_PUBLIC_*` 注入敏感值。
- `apps/web` 页面 / `packages/ui` 引入 Node 内置模块、`electron`、解析库、Supabase 客户端、`@handout/deterministic` 或服务端框架代码，越过受控 IPC。
- BFF 直连 PostgreSQL / Storage / PostgREST（Data API），或 BFF 越界承载业务逻辑、模型调用、重算确定性算法、持 secret key。
- BFF 服务端代码未与渲染端隔离（被页面 / 组件 import，未以 `server-only` 或等价约束隔离）。
- access token / refresh token 写入页面可读的持久存储或日志；敏感数据进入 `console` / 错误上报。
- 前端自行实现切分、评测或指标计算并用于结论展示，与服务端 / 共享包口径不一致。
- 降级 / 未同步 / 未覆盖状态被吞掉或误标为「已回答 / 已核对」；无证据仍渲染为已定位。
- API / IPC 字段与 `packages/contracts` 脱节，或用类型断言跳过 Zod 校验导致契约漂移。
- 页面 / 图表改动无任何验证证据（截图、可复现命令或测试）且未说明原因。
- 引入破坏本机 Next.js 服务 / BFF 运行形态的配置改动（如退回静态导出、BFF 依赖缺失或越界）未说明。
- 触及高风险路径（契约、鉴权、依赖升级、`next.config.*` / 本机 BFF 配置 / CSP、包依赖图）未转人工复核。

**非阻塞项（Should-fix / Nit）**：组件拆分与复用、重复逻辑下沉 `packages/ui` / `utils`、无障碍与键盘操作、文案与术语一致性、图表按需加载与 bundle 体积优化、命名与注释。

### 6.2 `apps/desktop`（Electron 主进程 / preload / 本地工作区 / 解析工作单元）—— 负责：客户端开发

**适用范围**：`apps/desktop/**`。

**审阅重点**

1. **Electron 安全基线（electron-best-practices）**：`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`，不得 `webSecurity: false` 或启用 `remote`；拦截 `will-navigate` / `setWindowOpenHandler`（只允许本机 Next.js 界面与受控外链）；只加载本机 Next.js 界面（本机服务 / 自定义协议）与打包内静态资源，不加载远程页面；配置 CSP。
2. **受控 IPC（Q-21、DD-02）**：preload 只经 `contextBridge` 暴露领域级白名单方法，不暴露 raw `ipcRenderer` / 通用 `fs` / 任意路径；主进程注册处校验来源（仅主窗口）并用 `packages/contracts` 的 Zod schema 校验入出参，统一结果封装与错误码透传；新增通道同步更新白名单清单与契约测试。
3. **本地工作区（Q-01、DD-07）**：主进程独占；所有路径基于工作区根解析并做越界校验（防路径穿越）；文件类型 / 大小校验（PDF / PPTX / DOCX；扫描版或损坏文件显式报错，不做 OCR）；原始讲义与解析中间结果只落本地工作区，不写入仓库目录、不进日志；内容哈希 / 版本与缓存失效可追溯。
4. **解析与确定性边界（Q-22、Q-26、DD-23）**：解析只在主进程解析工作单元（`PARSE-WORKER`），服务端不解析原始文件；结构建模、结构感知切分、固定长度基线切分、编号、定位校验、指标统计复用共享确定性包（`@handout/deterministic`，桌面本地部分与服务端同一实现），不在 `apps/desktop` 另写一份；客户端不得出现任何模型调用。
5. **同步与出域（Q-01、Q-11、Q-27、DD-21）**：同步开关默认关闭、状态以本地 IPC 为准；仅主进程同步协调器在开关开启时发起同步；开关关闭时不发起任何同步请求；首次开启明示上传内容；同步载荷严格按 Q-11 清单（不含原始讲义本体、原始版面 / 坐标、解析临时文件、本地凭据与缓存；向量不由客户端上传）；幂等键（讲义版本 + Chunk / 结构节点 ID）、重试、回执与状态回写可追溯；复用同一会话凭据，不新增长期 API Key。
6. **凭据与鉴权（Q-09、DD-19 / 20）**：主进程业务请求统一经本机 BFF 转发（由 BFF 携带 Supabase JWT → HTTPS REST API → NestJS）；Supabase Auth 会话由 BFF 服务端经 `@supabase/ssr` 管理，主进程不保存 / 不刷新 Supabase Auth 凭据；系统凭据库仅存本地凭据（如有）；主进程不持 Supabase secret key 与模型密钥；渲染进程不接触任何密钥。
7. **日志与错误**：运行日志仅脱敏元数据；禁止打印 `Authorization`、API Key、secret key、连接串、讲义正文 / 问题原文全文、模型原始响应全文；错误码统一来自 `packages/contracts`，异常不得把本机绝对路径 / 栈信息透传给渲染进程。
8. **打包与配置（DD-27）**：**Electron Forge** 配置（`forge.config.*`）、入口与静态资源路径同本机 Next.js 服务（`apps/web` 构建产物，含 Route Handlers BFF）一致；打包产物包含本机 Node 运行时所需 BFF 构建与启动；配置中不写密钥、不写本机绝对路径；不新增发布 / 签名 / 部署流水线（不做 CD）。

**常见阻塞项（Blocker）**

- 渲染进程或共享包可直接触达 Node / 文件系统 / Electron 原生能力（`nodeIntegration`、暴露 raw `ipcRenderer`、通用 `fs`、任意路径入口、IPC 未校验来源）。
- IPC 入出参未经共享 Zod 契约校验，或客户端另写一份与服务端漂移的字段定义。
- 密钥、token、secret key、模型 Key 出现在渲染进程 / preload / 代码 / 日志 / 本地工作区明文 / 仓库。
- 同步开关关闭时仍上传数据，或同步载荷超出 Q-11 清单（含原始讲义本体、版面坐标、解析临时文件、向量）。
- 原始讲义、未脱敏样本、学生数据进入仓库或测试 fixture。
- 确定性算法（切分 / 编号 / 定位 / 统计）在客户端另写一份与共享包不一致；客户端直调模型 API。
- 扫描版 / 损坏讲义静默失败或尝试 OCR（超出项目边界）。
- 引用定位在无本地原件时仍展示为「已核对」（违反 R4 降级口径「未在本地原件中定位（降级展示）」）。
- 触及高风险路径（`packages/contracts`、鉴权 / IPC 白名单、密钥 / 环境变量、依赖升级、Electron Forge 等打包配置、包依赖图）未按 v2 转架构师 / 服务端与数据人工复核。

**非阻塞项（Should-fix / Nit）**：preload 方法命名与分组、窗口状态与快捷入口、解析进度 / 取消的体验细节、日志字段收敛建议、注释与 README 补充。

**客户端补充（评审 / 验证口径）**：不在 PR CI 跑 Electron E2E / Playwright（需显示服务或 xvfb），另立工作流，不作为 PR 阻塞项，也不要求附 Electron 安装包或打包截图（不做 CD）；当前工作区为 Windows 11，客户端页面验证以本地 dev + 截图 / 可复现命令为准，无法运行时写明原因交测试与质量补验。包名 / 目录若按架构师定稿改名，需同步替换路径与 dependency-cruiser 边界规则 / 允许清单（根 `.dependency-cruiser.cjs`，运维维护，折入 `pnpm lint`；见 `docs/conventions.md` §3）。

### 6.3 `apps/api`（NestJS 服务端）—— 负责：服务端与数据

**适用范围**：`apps/api/**`（接入层 `src/access/`、业务模块 `src/modules/<course|dataset|config|sync|index|retrieval|qa|evaluation|experiment|report>/`、模型适配层 `src/model-adapters/`（或 `src/model/`，唯一允许引入模型 SDK / 供应商 HTTP 的目录）、`src/config/`、`test/`）。`packages/contracts/**`、`supabase/**` 与共享确定性包见 §6.4。

**审阅重点**

1. **鉴权与请求级身份（Q-08、Q-09、Q-29；DD-19、DD-20）**：业务路由默认受 Supabase Auth JWT 守卫保护（JWKS / getClaims 校验，解析 `userId` / `workspaceId` / 角色 claims；claims 由 Custom Access Token Hook 注入，来源限 `workspace_members` / `raw_app_meta_data`，不得用 `user_metadata`）；健康检查按白名单放行且只返回组件名 + ok/degraded（不触发真实模型调用、不泄露密钥 / 连接串 / 供应商配置）；服务端只认已验签 JWT，**不信任**客户端自报的 `userId` / `workspaceId`（来自 body / query 的一律忽略或拒绝）；workspace 隔离由 JWT claims 推导；BFF → NestJS 为服务端 HTTPS REST 调用（不依赖浏览器跨域；如启用 CORS 仅必要来源、仅 HTTPS，不用通配）；secret key 只出现在服务端运行时环境变量 / Supabase Vault，不进前端、不进 `packages/contracts`、不进日志与错误响应；NestJS 经 **MikroORM** 直连 Supabase PostgreSQL，租户表请求链路走请求事务内 `SET LOCAL role authenticated` + `request.jwt.claims`（RLS 兜底），**应用层同时显式带 workspace 过滤**；不得用 secret key 或高权限连接绕过 RLS 读写用户数据（Q-08 选项 C / Q-09）。
2. **确定性与模型环节分离 / 可复现**：在线问答（`QaModule`）门控只用确定性项——结构化输出 Zod 校验 + 定位校验；**在线不调用模型做支持度初判 / 忠实度**（支持度 / 忠实度只在评测批次 `EvaluationModule`）；重生成最多 1 次；仍不通过逐条删引用；删后无通过项则整答降级为「讲义未覆盖」，**不返回无引用正文**；`IndexModule` 是索引列唯一写入方（预分词 `tsvector` + 向量，记录 embedding 模型版本与分词器版本）；`SyncModule` 只落文本与元数据（`pendingIndex`）；Index 与 Retrieval 共用同一确定性分词器及锁定版本；模型 SDK / 供应商 HTTP 调用只允许出现在模型适配层，其余模块不得直接引用；模型适配层为可替换 provider（测试可 mock / 录制回放）；配置快照不可变、append-only，模型 / 提示词 / 检索 / 切分 / embedding / 重排 / 分词器版本全部来自快照，不硬编码关键参数；基线复制生成新版本行不改旧行；评测批次绑定 `dataset_version` + 配置快照 id + 批次号；批次创建前校验所需讲义版本已同步且索引 ready，否则拒绝并返回缺失清单（`HANDOUT_NOT_SYNCED` / `INDEX_NOT_READY`），不静默跳过；同步关闭只停新出域，不删除云端已同步数据；指标公式按定稿口径实现（引用精确率 / 召回率 / F1、支持率、无依据引用率、检索命中率、MRR、忠实度），有固定样例的统计单测；报告给出样本量、均值、置信区间与失败案例；评测集版本不可变、不被测试 / seed 污染。
3. **NestJS 工程与测试**：模块边界符合技术架构：接入层横切（JWT 守卫、Zod 校验管道、日志脱敏拦截器、统一错误 / 降级过滤器、健康检查、业务 trace）+ 业务模块 + 确定性核心 + 模型适配层；控制器薄、DI 规范；多表写入用事务；`SyncModule` 幂等（重试 / 重复推送不产生重复片段）；查询避免 `select('*')`、缺失分页上限、N+1；单测对数据库（MikroORM）/ Supabase 与模型 provider 做 mock，**不依赖真实网络 / 真实密钥 / 真实数据库**；契约 schema 单测（合法 / 非法样例）；四条问答路径（正常、重生成通过、删引用、整答降级）与定位校验、指标公式有单测；全栈 TS 边界：`apps/*` → `packages/*` 单向依赖、无循环；`packages/contracts` 不反向依赖 `apps/*`；新依赖有理由、lockfile 同 PR 更新、不与无关重构 / 依赖升级混提。
4. **密钥、隐私与日志脱敏**：代码、测试、fixture、`.env.example`（仅变量名 + 占位值）、日志、错误响应中均无真实密钥；真实密钥只来自 Supabase Vault / 服务端运行时环境变量（DD-20）；运行日志只记脱敏元数据（requestId、userId、route、status、latency、错误码）；禁止 Authorization、apikey、secret key、连接串、讲义原文、模型原始响应全文；上游 DB / 模型原始错误不透传给客户端（统一错误过滤器转成 `contracts` 错误码）；业务 trace 入 Supabase（受 RLS 约束）并与运行日志分离，不写入日志文件。

**常见阻塞项（Blocker；每条须带 `文件:行号` + 证据 + 建议改法）**

| #   | 判据                                                                                                                                                                        | 对应约束                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| B1  | lint / format / type-checks / tests 任一项失败，或 CI 失败 / 无结果仍放行（无运维书面豁免并写明原因）                                                                       | FOMA-12 v2 §3.1 前置条件 / 通过规则 |
| B2  | 契约未进 `packages/contracts`、控制器内重复手写 schema、破坏性契约变更未同步共享包且未写改前 / 改后 + 影响方                                                                | 契约唯一来源；项目协作约定          |
| B3  | 迁移缺 RLS、缺策略或缺校验 SQL；策略 `USING (true)` / 未校验 workspace / 支路过宽；跨 workspace 可读；无 claims 能查到行；视图 / `SECURITY DEFINER` 绕过 RLS                | Q-08；DD-04                         |
| B4  | 密钥（含 secret key、模型 API Key、连接串）进代码 / fixture / 日志 / 错误响应 / 前端可导入包                                                                                | 密钥边界；DD-20                     |
| B5  | 日志或错误响应含 Authorization / apikey / 讲义原文 / 模型原始响应 / 上游 DB 原始错误                                                                                        | 日志脱敏；DD-20                     |
| B6  | 业务路由缺 Supabase Auth JWT 守卫（JWKS / getClaims 校验）、信任客户端自报 `userId` / `workspaceId`、CORS 通配、请求链路用 secret key / 高权限连接绕过 RLS                  | Q-08；Q-09                          |
| B7  | 在线问答调用模型做支持度初判 / 忠实度；重生成超 1 次；删引用后无通过项仍返回无引用正文；在线校验记录混入支持度结果                                                          | Q-14；Q-16；Q-28                    |
| B8  | 索引列不只由 `IndexModule` 写、接受客户端上传向量、Index / Retrieval 分词器版本不一致、未记录 embedding / 分词器版本                                                        | Q-04；Q-05；Q-13；DD-29             |
| B9  | 硬编码模型 / 提示词 / 关键参数；批次未绑定数据集版本 + 配置快照 id；快照可变或旧行被改；未同步 / 未 ready 仍创建批次；同步关闭仍发起出域；同步载荷含原始讲义文件 / 版面坐标 | Q-01；Q-07；Q-11；Q-25；DD-16       |
| B10 | 同步写入不幂等导致重复片段；评测集版本被原地修改；测试 / seed 污染评测集；指标口径与定稿不一致                                                                              | Q-11；DD-29；项目约束               |
| B11 | 缺失必要测试（门控 / 定位校验 / 指标 / RLS 校验），或测试依赖真实网络 / 密钥 / 生产库                                                                                       | FOMA-12 v2 Blocker 清单；DD-26      |
| B12 | 超范围无关改动 / 夹带依赖升级 / PR 未关联 issue 或标题不规范                                                                                                                | FOMA-12 v2 Blocker 清单             |

**Should-fix（不阻塞）**：缺外键 / 状态列索引、查询缺分页、控制器过厚、错误码复用不当、日志级别误用、边界用例覆盖不足、TODO 未关联 issue、可合并的重复校验。
**Nit（不阻塞）**：命名、注释、导入顺序、未用代码、魔法数字未抽常量（关键参数硬编码仍按 B9 阻塞）。
**高风险升级**：见 §4.4（`supabase/migrations/**`、RLS 策略 / 校验 SQL、Supabase Auth / JWT 校验守卫 / Custom Access Token Hook、密钥与环境变量、依赖版本升级、`packages/contracts` 契约、模型适配层 / 提示词与配置结构、包依赖图 → 架构师 / 服务端与数据人工复核签字；涉密或跨模块契约再升级首领 / 负责人）。
**PR 模板 / 审查摘要补充要求（服务端侧）**：PR 必须如实勾选「是否涉及数据库 / Supabase 变更（含回滚或前向修复方式）」「是否涉及配置 / 环境变量变更（只列变量名）」「契约变更改前 / 改后与影响方」；审查摘要的质量检查字段与阻塞项清单含 `文件:行号`、失败命令与失败用例 / 错误摘要、需人工复核的签字项。

### 6.4 数据与契约（`packages/contracts/**`、`supabase/**`、共享确定性包共审）—— 负责：服务端与数据（`packages/contracts` 牵头；共享确定性包与 RAG 与评测 + 客户端开发共审）

**适用范围**：`packages/contracts/**`（Zod schema 与类型唯一来源；服务端与数据牵头、客户端开发 / RAG 与评测共建）、`supabase/**`（`migrations/*.sql`、`tests/rls_*.sql` RLS 与约束校验 SQL、`seed.sql`）、共享确定性包（`packages/deterministic`，定位校验 / 指标统计等，与服务端确定性核心共用实现）、根 `package.json` / `turbo.json` / `.env.example` 中与服务端相关的部分。

**审阅重点**

1. **契约与 Zod（唯一事实来源）**：接口入参 / 响应、模型结构化输出、数据集导入、启动期配置（以及复用给 IPC 的）schema 集中在 `packages/contracts`；控制器 / 服务里无重复手写 schema 或平行 interface；类型用 `z.infer` 派生；契约变更同 PR 更新共享包，并在 issue 写清「改前 / 改后 + 影响方（客户端 / RAG）」；破坏性变更先经架构师 / 首领确认；边界处一律 Zod 校验（`safeParse` → 统一错误响应）；不透传未知字段（对象 schema 默认 strict 或显式声明）；错误码与 outcome 枚举来自 `contracts`，不散落字符串字面量；`packages/contracts` 保持环境无关：不依赖 NestJS / DB / Electron / Node 专有 API，可同时被渲染进程、preload、主进程、BFF（Route Handlers 服务端）、NestJS 与 `eval/` 引用；不得导出任何密钥或 secret key 相关类型 / 常量（publishable key 属公开配置，见 `docs/conventions.md` §4.4）。
2. **迁移、表结构与 RLS（高风险）**：表 / 索引 / 策略变更全部以 `supabase/migrations/<时间戳>_<snake_case>.sql` 入库，不直接改云端；不修改已合入的迁移文件（前向修复）；破坏性变更写明回滚 / 前向修复方式；**每张新表默认 `ENABLE ROW LEVEL SECURITY` + 策略**，确不需要的须在 PR 写明原因；策略按 workspace 粒度，覆盖 SELECT / INSERT / UPDATE / DELETE（注意 `USING` 与 `WITH CHECK` 均需正确）；同一 PR 附 **RLS 校验 SQL**（建议放 `supabase/tests/`）：无 claims 连接查不到任何行、跨 workspace 读取 0 行、本 workspace 可读写；无真实 Supabase 连接时 PR 必须写明「待执行」及执行步骤，**不得声称已验证**，由服务端与数据人工复核签字；常见策略陷阱逐项查：`USING (true)` / 只校验 `auth.uid()` 不校验 workspace、视图未设 `security_invoker`（绕过 RLS）、`SECURITY DEFINER` 函数未固定 `search_path` 且未 `REVOKE EXECUTE FROM PUBLIC/anon`、Supabase 默认给 `anon` / `authenticated` 的过宽 GRANT 未回收、租户表对 `anon` 可读（此处 `anon` / `authenticated` 指 Postgres 数据库角色，与已停用的旧 `anon` / `service_role` API Key 不是同一概念；旧 API Key 不再使用，客户端用 publishable key、服务端用 secret key）。
3. **索引与数据模型**：`pgvector` 列维度 = 1024（BGE-M3），HNSW 索引（算子类 / `m` / `ef_construction` 写明）；全文检索 `tsvector` + GIN，分词器 / 词典版本随索引元数据记录；外键与状态列（`pendingIndex` / `ready`）必要索引；幂等键（讲义版本 + Chunk ID / 结构节点 ID）有唯一约束；标注 / 裁决硬规则（标注人 ≠ 裁决人、同题项 ≥2 独立标注身份）在服务层校验，不进 RLS。
4. **同步落库数据边界**：同步落库只收 Q-11 允许的字段：讲义元数据、结构树、规范化正文段落序列、片段文本与定位信息；**不收原始讲义文件本体、原始版面 / 坐标、解析临时文件、本地凭据**；**不接受客户端上传的向量**（向量只由 `IndexModule` 生成）；不存敏感凭据列；测试 seed / fixture 只用合成或脱敏小样本。
5. **配置命令与变量名**：根 `package.json` / `turbo.json` 中与服务端相关的脚本、变量名以运维定稿为准；`.env.example` 仅变量名 + 占位值（如 `SUPABASE_URL`、`SUPABASE_PUBLISHABLE_KEY`（BFF Supabase Auth 会话与 Realtime 订阅，公开值）、`SUPABASE_SECRET_KEY`（服务端 secret key，对应旧 `SUPABASE_SERVICE_ROLE_KEY`）、`DATABASE_URL`（候选名）、`DEEPSEEK_API_KEY`、`PORT`；变量名与可见范围以 `docs/conventions.md` §7 与 DD 定稿为准）。

**常见阻塞项**：适用 §6.3 的 Blocker 表（B2–B5、B9–B10 为本节重点）；另：契约包含密钥字段、`packages/contracts` 依赖 Node / DB / Electron / NestJS 等环境专有 API 或反向依赖业务包、迁移文件被回改、同步载荷含原始讲义或客户端上传向量、`.env` 或真实密钥入库。

**待定 / 遗留（交运维与架构师拍板，服务端与数据提出；运维 FOMA-13 PR #7 已定稿部分标注于后）**：① lint warnings 是否统一 `--max-warnings=0` —— 运维定稿：warning 不单独判失败，但新增 warning 应修复或在 PR 说明；② `format:check` 采用根级 oxfmt 还是 Turbo 子包任务 —— 运维定稿：根级 `oxfmt --check .` 全仓执行，不新增 Turbo format 任务；③ `build` 是否继续作为分支保护必需检查 —— 运维定稿：保留，与新增 `format` 并列；④ 测试覆盖率是否设门禁（本期建议不设硬门禁，只在 checklist 列为 Should-fix；待 DD-26 定稿）；⑤ `supabase/tests/rls_*.sql` 的执行环境（本地 Supabase CLI 还是开发项目）无凭据时以「待执行 + 执行步骤 + 人工签字」交付，需运维在 `docs/ci/README.md` 写明本仓库不跑真实 DB 的边界（运维 PR #7 未覆盖，仍待确认）。

### 6.5 共享确定性核心与 RAG 行为（`packages/deterministic` / DET-PKG、`apps/api` 的 `IndexModule` / `RetrievalModule` / `QaModule` / `EvaluationModule` / `ExperimentModule`）—— 负责：RAG 与评测

**适用范围**：`packages/deterministic/`（共享确定性核心，对应架构图 `DET-PKG`；FOMA-12 v2 中泛称 `packages/rag-*`，按架构师 Q-26 / DD-08 定稿为 `packages/deterministic`）、`packages/contracts/` 中 RAG / 评测相关 schema（契约归架构师 / 服务端，此处只给审阅要点）、`apps/api` 的 `IndexModule` / `RetrievalModule` / `QaModule` / `EvaluationModule` / `ExperimentModule` 的 RAG 行为（模块归服务端与数据）、`eval/`（见 §6.6）。

**审阅重点**

1. **确定性 / 模型环节分离**：解析、结构建模、结构感知切分、固定长度基线切分、稳定编号、定位校验、RRF 融合、综合排序、指标统计、错误归因必须是**纯确定性函数**：不 import LangChain / 模型 SDK，不做网络 / DB / 文件 IO，不读环境变量，不依赖 `Date.now()` / `Math.random()` / 未排序集合迭代等非确定输入；相同输入输出逐字节一致（顺序确定）；LangChain.js 只允许出现在服务端模型适配层（`apps/api` 的模型适配模块），只承担模型调用与结构化输出解析，**不得**承担切分 / RRF / 重排打分 / 定位校验 / 统计；在线 `QaModule` 只做确定性门控（结构化输出 Zod 校验 + 定位校验），**不做支持度初判 / 忠实度**；支持度初判 / 忠实度只在评测批次 `EvaluationModule` 计算并写入评测批次校验记录（Q-14 定稿）。
2. **结构建模与切分**：结构树保留父节点、页码 / 字符区间；人工校正记录（校正人、类型、前后版本）可追溯；页眉页脚删除后不进入正文段落序列；结构感知切分：叶节点内按段落 / 句子边界切，同章节内自底向上合并到 **600～800 字**预算，**不跨章节合并**；片段编号稳定可复现；页码 / 字符区间与前后片段指针完整正确；固定长度基线（**500 / 800 / 1000 字、重叠 100 字**）独立实现、与结构感知切分共用接口，不得用结构感知切分结果「伪装」基线；边界用例：超长单段 / 无标点长文本、超预算叶节点、空叶 / 空节、超短节、重复标题、页眉页脚、Unicode / 全角 / 换行归一化；字符区间与页码的 0-based / 1-based 约定写清并测试，防 off-by-one。
3. **检索与问答（Q-04 / Q-11 / Q-13 / Q-15 / Q-16）**：pgvector HNSW 向量召回 ∥ tsvector + GIN 全文召回；`IndexModule` 与 `RetrievalModule` 共用同一确定性分词器及锁定版本，入库侧与查询侧必须同分词、同版本；分词器 / 词典版本进配置快照；RRF 融合、综合排序（相似度 + 章节邻近性）确定性、参数可配置进快照；模型重排（`bge-reranker-v2-m3`）是独立可选阶段、开关可配置；最终 top 5～8 由配置固定；重排分与召回 / 融合分不混用；结果顺序确定、去重；无召回（含可选查询改写后仍无召回）→ 不调用答案生成模型，`outcome=no_retrieval`；同步关闭 / 离线 / 讲义未同步 / 索引未 ready 返回 `HANDOUT_NOT_SYNCED` / `INDEX_NOT_READY`，不静默降级（Q-01 / Q-15）；问答状态机：结构化输出 Zod 校验 + 定位校验（引用编号 ∈ 候选片段、引用原文逐字定位、页码一致）不通过 → 带反馈重生成**仅一次** → 仍不通过 → 按引用条目逐条删除不通过项 → 仍有通过项返回 `answered`（记录已删项），删后无任何通过项整答降级「讲义未覆盖」`outcome=citation_check_failed`；用户侧统一「讲义未覆盖」，数据侧以 `outcome` / 错误类型区分来源；提示词约束：只依据片段回答并标注片段编号，结构化输出含答案 / 引用编号 / 引用原文 / 依据说明；引用原文必须逐字来自片段，不允许模型改写、拼接或编造；提示词版本化进配置快照；模型调用范围：只走项目配置的 DeepSeek 兼容接口与内部 BGE-M3 / bge-reranker；**不接入** LangSmith、Tavily 等外部服务；不把讲义 / 片段 / 提示词发往上述之外的第三方；模型超时 / 限流 / 不可用映射统一错误码，不落库半成品答案、不产生无依据引用。
4. **引用评估与指标（Q-14 / Q-15 / Q-16）**：指标口径必须写清公式与分子分母：引用精确率、引用召回率、引用 F1、支持率、无依据引用率、检索命中率（Hit@k）、MRR、回答忠实度；明确微 / 宏平均、多引用 / 多结论、部分支持如何计分、未覆盖题与拒答题如何计分；指标函数为确定性纯函数，并有手算样例单测；指标口径以 OpenSpec evaluation spec 为唯一出处，发现实现、spec 与论文不一致时提 issue，不自行改口径；定位校验三要素（编号 / 原文 / 页码）为确定性；支持度（完全 / 部分 / 不支持）为评测批次模型初判 + 人工复核 / 裁决，记录来源（模型初判 / 人工复核 / 裁决），不得把模型初判当金标；标注与裁决：每人题项两人以上标注并保留裁决记录（标注人、裁决人、翻案 / 分歧记录）；数据集 schema 与导入校验（Zod）覆盖必填字段与计数约束；错误类型归因必须区分：未检索到证据、检索到但未引用、引用页码错误、引用片段不支持结论、回答遗漏证据；金标证据锚定**原文位置**（`handoutId` + 内容哈希 + 页码 + 字符区间 / 原文引文），不锚定片段编号，保证切分变更后仍可映射（Q-11）。
5. **评测与实验**：数据集版本化、不可变；题项含课程 / 讲义版本、问题、问题类型（事实查询 / 概念定义 / 过程解释 / 对比分析 / 跨章节综合 / 讲义未覆盖）、金标证据、标准答案或要点、标注与裁决记录；**150 题、3 门课（数据结构 / 计算机网络 / 数据库原理）、12～18 份讲义**的结构约束可脚本校验，不硬编码进业务代码；实验可复现：固定评测集版本 + 配置快照 + commit / 模型版本 / 提示词版本 / 分词器版本；报告给出样本量 n、均值、置信区间（方法与置信水平写清，如 bootstrap / t 区间）、脱敏失败案例；同一评测集与配置下结果可重复；基线对比（固定长度 500 / 800 / 1000 字、重叠 100 字 vs 结构感知切分）与消融（切分预算、重排开关、引用提示）每次只变一个变量，其余配置固化；评测批次绑定评测集版本 + 配置快照、批量回放同一在线问答链路（Q-07），创建前校验所需讲义已同步且索引 ready，缺失返回清单；评测、实验与真实模型 / DB 集成脚本走独立命令（如 `eval/scripts/*`、`pnpm test:integration`），不进 PR 的 `pnpm test` 门禁；`eval/` 与测试样例只放合成 / 脱敏样本。

**常见阻塞项（Blocker 判定参考，对应 FOMA-12 v2 §3.1 分级）**

- 确定性包 / 函数中混入模型调用、网络 / DB / 文件 IO、环境变量、时间 / 随机数或非确定顺序，导致同输入不同输出。
- LangChain.js 越过模型适配层，用于切分 / RRF / 重排打分 / 定位校验 / 指标统计。
- 在线问答加入支持度模型初判 / 忠实度作为门控（违反 Q-14）；重生成超过 1 次；无召回仍调用生成模型；删引用规则与 Q-16 不符（未逐条删、删后仍有通过项却整答丢弃、无通过项仍返回无引用断言）。
- 切分跨章节合并；片段越出 600～800 字预算且无配置说明；稳定编号依赖随机 / 时间 / 数组顺序；页码或字符区间 off-by-one；前后片段指针缺失或错链。
- 引用定位只查编号不查原文与页码；引用原文非逐字来自片段仍放行；页码不一致被忽略。
- 指标分子分母 / 口径不清，改动未同步文档与手算样例单测；把「未覆盖」题误算为答对（或反之）；支持率与无依据引用率口径混用。
- 金标证据以片段编号锚定而非原文位置；评测集 / 失败案例含真实讲义原文、密钥、个人信息或日志原文未脱敏；真实讲义或学生数据进入仓库。
- 关键参数（切分预算、top-k、重排开关、提示词版本、模型 / embedding / reranker 版本、分词器版本）硬编码、不可配置、未进配置快照，或默认值被悄悄改变；提示词未版本化或原地改旧版本。
- 评测批次未绑定评测集版本 + 配置快照、未复用线上问答入口、绕过同步 / 索引 ready 校验；基线或消融同时改变多个变量。
- 模型密钥出现在客户端（渲染进程 / 主进程）、进代码 / 日志 / 仓库；把讲义 / 片段 / 提示词发往 DeepSeek 兼容接口与内部 BGE / 重排服务之外的服务，或接入 LangSmith / Tavily 等外部服务；运行日志打印问题原文 / 片段原文 / 答案原文（违反日志脱敏）。
- 缺必要单测（纯函数边界、问答状态机三分支、指标手算样例），或测试依赖真实模型 / DB / 网络 / 密钥；用跳过 / 禁用测试、降低断言过 CI。
- 跨范围改动夹带：RAG PR 中改 `supabase/migrations/`、RLS、鉴权、`contracts` 契约、依赖版本、打包配置或包依赖图而未升级人工复核。

**高风险升级**：涉及 RAG 提示词模板 / 版本、配置快照结构、切分算法、指标口径、`packages/contracts` 中 RAG 相关 schema，以及 `supabase/migrations/`、RLS、鉴权、密钥 / 环境变量、依赖版本升级、打包配置、包依赖图的 PR，机器人标红并要求架构师 + 服务端与数据（相关时）人工复核签字，不自行判定通过；指标口径或切分算法变更还须附「同评测集同配置」对比，或写明不可比原因（见 §4.4）。

### 6.6 `eval/`（引用评估、评测集、基线 / 消融配置与实验脚本）—— 负责：RAG 与评测

**适用范围**：`eval/**`（非 workspace 包；通过 HTTP 调用 `apps/api`，可 import `@handout/contracts` / `@handout/deterministic` 做校验与离线统计）。

**审阅重点**

1. **目录与版本化**：`eval/datasets/<version>/manifest.json` 为评测集版本（不可变；合成 / 脱敏样例；manifest 记 `datasetVersion`、`schemaVersion`、按课程 / 题型计数、文件 sha256）；`configs/` 放实验配置快照（固定长度基线 / 结构感知 / 消融）；`scripts/` 放评测批次、基线对比、消融脚本（独立命令）；`fixtures/` 放单测 / 脚本用小样本；`results/` 默认 `.gitignore`，仅脱敏汇总 / 失败案例按 issue 附件或固定路径归档；`README.md` / `taxonomy.md` 说明运行与复现步骤、问题类型、错误类型、指标口径定义。
2. **题项字段**：`id`、`course`、`handoutId` / 版本哈希、`question`、`questionType`（事实查询 / 概念定义 / 过程解释 / 对比分析 / 跨章节综合 / 讲义未覆盖）、`goldEvidence[]`（原文锚点 + 引文）、`goldAnswer` / 要点、`annotations[]`（标注人 ≥ 2）与裁决记录；`outcome` 枚举：`answered` / `no_retrieval` / `citation_check_failed` / `model_judged_not_covered`。
3. **配置与提示词版本**：配置类型与校验 schema 放 `packages/contracts`；默认值与版本常量放共享确定性包配置目录；关键参数不能硬编码在业务逻辑中，必须由配置快照传入；提示词模板文本一旦用于已报告的实验 / 批次即冻结，任何修改新建版本号、不原地改旧版本，快照记录版本号与内容哈希，旧版本保留；默认值变更视为行为变更，须新版本号 + 更新单测 + PR 说明（是否影响既有实验可比性）；配置快照至少覆盖 split（`mode` / `budget` 600～800 / `fixedLength` 500·800·1000 重叠 100）、retrieval（`topK` 5～8、`vectorTopK`、`ftsTopK`、`rrfK`、章节邻近性权重 / 窗口、`rerank`）、model（生成 / embedding `bge-m3` 1024 维 / reranker 版本）、prompt（`qa` / `regenerate` / `queryRewrite` / `supportJudge` / `faithfulness` 版本号 + 内容哈希）、tokenizer（名称 + 版本）、qa（`maxRegenerate: 1`）、evaluation（`ciMethod` bootstrap / t、`confidenceLevel` 0.95、`seed`、`resamples`）。
4. **可复现记录**：每次实验 / 批次输出 `commit SHA + configVersion + prompt 版本 + 模型 / embedding / reranker 版本 + 分词器版本 + datasetVersion`；指标汇总含样本量 n、均值、置信区间（方法与置信水平）与脱敏失败案例；输入与配置相同则结果可重复（不含时间戳等非确定输入）；基线 / 消融每次只变一个变量。
5. **边界**：`eval/` 不复制确定性实现或指标公式；不存原始讲义、学生数据、真实密钥；不直连生产数据库；真实 150 题评测集经数据集版本化接口或受控路径管理，仓库只放 schema、合成样例与脱敏子集；`eval/` 中的 `test` 只校验合成 fixture 与 schema，不访问真实模型 / DB / 网络。

**常见阻塞项**：见 §6.5 中与评测集、配置快照、指标口径、金标锚定、脱敏相关的 Blocker；另：基线 / 消融同时改变多个变量、`results/` 含未脱敏原文或密钥、真实讲义入库、`eval/` 复制确定性实现或指标公式。

### 6.7 架构 / 包边界 / 骨架 PR 检查点 —— 负责：架构师

**包边界（SSOT：`docs/conventions.md` §2 / §3 与 `docs/code-map.md`；本表为审查对照副本，如有出入以 SSOT 为准）**

| 单元                                                 | 职责                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 允许依赖                                                                                                                                                     | 禁止 / 不承载                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop`                                       | `MAIN` + `PRELOAD`：受控 IPC、导入与文件服务、解析工作单元（pdfjs-dist / mammoth / officeparser）、结构建模与人工校正编排、本地工作区、同步协调器（变更集经本机 BFF → HTTPS REST API → NestJS 转发）、凭据适配器（系统凭据库，仅本地凭据，如有）。`src/preload/**` 只做白名单方法暴露与校验，只依赖 `@handout/contracts`（Electron 运行时模块 `electron` 除外；不引 `@handout/deterministic` 及其他共享包 / SDK）；`@handout/deterministic` 仅 `src/main/**` 可用，解析库仅 `src/main/parse/**` 可用                          | `@handout/contracts`、`@handout/deterministic`（仅 `src/main/**`）；`src/preload/**` 仅 `@handout/contracts`（+ `electron`）                                 | 不 import `apps/web` / `apps/api` 源码；主进程不直连 Supabase（数据库 / Storage / Auth / Realtime）、不持 Supabase secret key / Auth 会话与模型密钥；不放服务端 / 评测业务；不做模型调用                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `apps/web`                                           | `RENDERER` + `BFF`：界面层（页面运行于 Electron 渲染进程，sandbox、无 Node / 文件权限）、图表层（ECharts 渲染 / 下钻 / PNG/CSV 导出）、客户端适配层（`desktop.ts` 受控 IPC + `cloud.ts` 同源请求本机 BFF）、本机 Next.js 服务 Route Handlers（BFF / 服务端域 = `src/app/api/**` + `src/server/**` + `src/middleware.ts`：转发至 NestJS HTTPS REST API、Supabase Auth 会话与刷新、Realtime 私有频道订阅转 SSE；随 Electron 在本机 Node 运行时运行、不单独部署）；PDF 导出经受控 IPC 由主进程 `printToPDF`；`src/lib/` 仅纯前端 | `@handout/contracts`；BFF Route Handlers（仅 Node 运行时）另可使用 `supabase-js` + `@supabase/ssr`（publishable key，仅 Supabase Auth 会话与 Realtime 订阅） | 渲染端不 import `@handout/deterministic`（不重算切分 / 定位 / 指标）；渲染端不 import Node / Electron 原生模块、`fs`、`ipcRenderer`、Supabase 客户端、模型 SDK；不直连任何 Supabase 服务（数据库 / Storage / Auth / Realtime）；BFF 不持 secret key、不做模型调用、不直连 PostgreSQL / Storage / PostgREST（Data API）、不重算确定性算法；BFF 服务端域与渲染端域互相不得 import（BFF 域不得引 `components/`、`features/`、`app/` 页面、`adapters/`，渲染端不得引 BFF 域，`server-only` 约束）；Node 内置与 `@supabase/*` 不得出现在 BFF / 服务端域之外；`electron` 与模型 SDK 不得出现在 `apps/web` 任何位置；不 import `apps/desktop` / `apps/api` 源码；不向前端暴露 PostgREST / Data API |
| `apps/api`                                           | `ACCESS` + `BIZ` + `DET-CORE` 编排 + `MODEL-ADAPTER`：接入层（Supabase JWT 校验 JWKS / getClaims、Zod 校验、日志脱敏、统一错误 / 降级）、业务模块（经 MikroORM 直连 Supabase PostgreSQL + 请求级 RLS 上下文、受限 RPC、Storage / pgmq / Realtime 服务端调用）、确定性核心编排（调用 deterministic 包）、模型适配层（唯一模型调用处，LangChain.js 仅调用与结构化输出解析）                                                                                                                                                     | `@handout/contracts`、`@handout/deterministic`；运行时服务端依赖：MikroORM、Supabase secret key（仅服务端 / Vault）、LangChain.js（仅模型适配层）            | 不依赖 `apps/*`；不读本地工作区 / 系统凭据库；不在模块内重写 deterministic 算法；模型调用不散落到模型适配层之外；不向前端暴露 PostgREST / Data API                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `packages/contracts`（`@handout/contracts`）         | 契约单一事实来源：API 入参 / 出参、模型结构化输出、数据集导入、IPC 入出参、启动期配置 schema、实体 / 编号 / 定位字段、错误 / 降级码枚举与 `outcome` 四值                                                                                                                                                                                                                                                                                                                                                                      | 仅 `zod`（与 TS 工具）                                                                                                                                       | 不依赖任何 workspace 包；不 import Node / Electron / DOM / DB / 模型 SDK / Nest / Next；不放业务逻辑、I/O、密钥、提示词正文                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `packages/deterministic`（`@handout/deterministic`） | `DET-PKG`：结构建模、结构感知切分、固定长度基线切分、稳定编号、定位校验、RRF 融合 + 综合排序、指标统计、错误归因、配置快照比对；纯函数、确定性、离线可复现                                                                                                                                                                                                                                                                                                                                                                    | `@handout/contracts`                                                                                                                                         | 不依赖 `apps/*`；不 import Nest / Electron / React / Supabase / LangChain / 模型 SDK；不做网络 / 文件 / 数据库 I/O；不读环境变量 / 系统时钟 / 未注入随机源；不放提示词或模型调用；不自己访问数据库（数据库召回查询由服务端发起）                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `eval/`                                              | 评测数据集样例（合成 / 脱敏）、基线 / 消融配置、实验与对比脚本（非 workspace 包）                                                                                                                                                                                                                                                                                                                                                                                                                                             | 通过 HTTP 调用 `apps/api`；可 import `@handout/contracts` / `@handout/deterministic`                                                                         | 不复制确定性实现或指标公式；不存原始讲义、学生数据、真实密钥；不直连生产数据库                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

**依赖方向（允许边）与禁止边**：`apps/desktop → contracts`、`apps/desktop → deterministic`（仅 `src/main/**`）、`apps/web → contracts`、`apps/api → contracts`、`apps/api → deterministic`、`deterministic → contracts`。禁止边（边界检查由 dependency-cruiser 拦截，规则与 `docs/conventions.md` §3 一一对应，本段为审查对照摘要，细则以 SSOT 为准）：`packages/* → apps/*`；apps 间源码 import（`web ↔ desktop`、`web ↔ api`、`desktop ↔ api`）；`apps/web → @handout/deterministic`（含渲染端与 BFF）；**`apps/web` 渲染端域 ↔ BFF / 服务端域互相 import**（BFF 域 → `components/`、`features/`、`app/` 页面、`adapters/`；`src/lib/` 仅纯前端）；Node 内置与 `@supabase/*` 出现在 BFF / 服务端域之外；`electron` 与模型 SDK 出现在 `apps/web` 任何位置；**`apps/web` BFF 域** → PostgreSQL / Storage 直连、PostgREST / Data API、模型 SDK、secret key、重算确定性算法；`apps/desktop` → 任何 Supabase 服务直连 / 模型 SDK / secret key；`src/preload/**` → `@handout/contracts` / `electron` 之外的任何包；`src/main/**` 之外 → `@handout/deterministic`；`src/main/parse/**` 之外 → 解析库；`apps/api` → 模型 SDK 出现在 `src/model/**` 之外、`@supabase/supabase-js` / `@mikro-orm/*` / `pg` 出现在 `src/database/**` + `src/access/**` 之外、`next` / `react` / `electron` / `@supabase/ssr` 出现在任何位置；`packages/contracts → @handout/deterministic` 或任何业务包；任何循环依赖（含包内模块循环）与 `../../packages/...` 深层相对引用 / 未声明子路径导入。`apps/desktop` 打包消费 `apps/web` 的 Next.js 本机服务（页面 + Route Handlers BFF）构建产物属构建产物边（如 `web#build`），不得在 TS 源码中 import。静态检查只判源码 import 边，密钥 / 运行期出域语义、模型调用面、确定性纯净性、只经 `adapters/` 访问、安全基线与 SQL 语义等仍靠人工评审 / 高风险复核（见 `docs/conventions.md` §3 注记，本文件不重复展开）。

**公共代码下沉规则**：① 两处复用即下沉（跨 app 或 app + `eval` 脚本），单一消费方留在 app 内；② 按性质定落位——schema / 类型 / 枚举 / 错误码 / DTO → `packages/contracts`，纯确定性算法 → `packages/deterministic`，模型调用 / 提示词 / 框架集成 / I/O / 业务编排不下沉；③ 禁止重复实现，已有实现不得复制、改写或手写同义类型；④ 不建 `shared` / `common` / `utils` 杂项包，UI 组件当前先留 `apps/web/src/components/`；⑤ 新增包 / 新依赖边须先在 issue 或 OpenSpec `design.md`「代码落位与依赖影响」写明消费方与边界 → 架构师确认 → 更新 `docs/code-map.md` + 边界检查允许清单（dependency-cruiser 根 `.dependency-cruiser.cjs`，运维维护，见 `docs/conventions.md` §3）→ 搬迁 PR 只搬不改行为；⑥ 每个包以 `src/index.ts` 为唯一公共出口，子路径用 `package.json#exports` 显式声明，禁止 `../../packages/...` 深层相对引用，workspace 依赖写 `workspace:*`。

**首个骨架 PR 最小落地检查点（评审时直接核对）**

- 根 `package.json`、`pnpm-workspace.yaml`（或 workspaces）、`turbo.json` 任务（`lint` / `typecheck` / `test` / `build`）；`format` / `format:check` 由根目录 oxfmt 直接执行（不新增 Turbo format 任务），与 `docs/ci/README.md` 契约一致（命令名以运维定稿为准）；
- `apps/desktop`、`apps/web`、`apps/api`、`packages/contracts`、`packages/deterministic` 五个单元就位，包名与上表一致；
- 依赖边检查：dependency-cruiser（根 `.dependency-cruiser.cjs`，允许清单归运维维护，折入根 `pnpm lint` = `turbo run lint && pnpm run lint:boundaries`，规则 `name` 对应 `docs/conventions.md` §3 条目）至少拦截上列禁止边并进 CI；不新增 CI 必需检查；
- `.env.example` 仅变量名与占位值；无真实密钥、无原始讲义 / 真实样本入库；
- 边界检查规则 / 允许清单、`docs/code-map.md` 与骨架目录同步提交（或同 PR）。

**遗留（架构师）**：① `packages/deterministic` 内部是否进一步拆分子包（如 `retrieval` / `metrics`）留到首次出现跨包消费或体量需要时评估；② 字段级命名（`chunkId`、页码 / 字符区间等具体键名）在阶段 3 详细设计与 `packages/contracts` 首个 PR 定稿；③ `eval/` 的具体配置格式由 RAG 与评测定稿。

### 6.8 CI / 工程配置 / 依赖与安全（`.github/`、`turbo.json`、根配置、依赖升级）—— 负责：运维

**适用范围**：`.github/workflows/**`、`.github/actions/**`、`.github/pull_request_template.md`、`turbo.json`、根 `package.json` / `pnpm-workspace.yaml` / `.oxlintrc.json` / `.oxfmtrc.json` / `.editorconfig` / `.nvmrc`、`docs/ci/**`、依赖升级与 lockfile。业务命令与失败判据见 §3，本节为 CI / 工程配置自身的审阅要点。

**审阅重点**

1. **CI 职责边界（只做 CI，不做 CD）**：CI 只做校验（lint / format / typecheck / test / build / PR 标题 / 边界检查），不新增部署、发布、签名、制品上传、Supabase 迁移部署流水线；后续接入点按 `docs/ci/README.md` 独立工作流评估。
2. **工作流最小权限与密钥**：`permissions: contents: read`（`pr-title.yml` 额外 `pull-requests: read`），不引入 Secrets；不使用 `pull_request_target` 等会暴露 Secrets 给 fork PR 的触发方式；工作流日志不打印密钥或完整环境变量。
3. **脚手架探测与契约**：`detect` 必需根脚本清单含 `lint, format:check, typecheck, test, build`；不提交占位 `package.json` / lockfile；只保留一个 lockfile（pnpm）；`setup-node-deps` 与 `ci.yml` 的包管理器 / Node 版本探测逻辑一致（Node 26，按 `.nvmrc`，`ci.yml` 缺省回退值同为 26）；新增 / 重命名 job 时同步 `docs/ci/BRANCH_PROTECTION.md` 必需检查名与 `docs/ci/README.md` 工作流清单。
4. **边界与门禁**：`docs/conventions.md` §3 禁止边（见 §6.7：`packages → apps`、apps 间互引、`apps/web → deterministic`、`apps/web` 渲染端域 ↔ BFF / 服务端域互引、渲染端 / BFF 域外的 Node 内置与 Supabase 客户端、`apps/web` 任何位置的 `electron` / 模型 SDK、`apps/web` BFF 域 → PostgreSQL / Storage 直连 / PostgREST（Data API）/ 模型 SDK / secret key、`apps/desktop` → Supabase 服务直连 / 模型 SDK / secret key、`src/preload/**` 越界依赖、`apps/api` 模型 SDK / DB 客户端越界、`eval/` 禁止边、循环依赖与深层相对引用）由 **dependency-cruiser** 边界检查拦截并进 CI：唯一实现为根 devDependency（精确版本）+ 根配置 `.dependency-cruiser.cjs`（允许清单归运维维护，规则 `name` 对应 `docs/conventions.md` §3 条目），折入根 `pnpm lint`（`lint` = `turbo run lint && pnpm run lint:boundaries`，保留 `lint:boundaries` 用于局部调试；边界检查不进 turbo 缓存）；**不新增 CI 必需检查**（`ci.yml`、`turbo.json`、ruleset 与六项必需检查不变）。失败判据与 `CONTRIBUTING.md` §5.1 / §5.3、`docs/ci/README.md`（运维在 FOMA-25 同步）一致——边界检查失败即 `pnpm lint` 失败（禁止边 / 循环依赖 / 未解析本地导入 / 配置错误 / 退出码非 0）；落地由运维在 FOMA-25 于脚手架后执行。命令、失败判据、分支保护名在 `CONTRIBUTING.md`、`docs/ci/README.md`、`docs/ci/BRANCH_PROTECTION.md`、PR 模板、`README.md` 之间一致。
5. **格式与忽略规则**：`.oxfmtrc.json` / `.oxlintrc.json` 的 ignore 规则只放行生成物 / 构建产物 / lockfile / 第三方依赖 / 生成资产（含 `docs/architecture/assets/**`），不忽略手写源码、测试、配置与文档；`.oxfmtrc.json`、`.oxlintrc.json` 与边界检查规则变更按高风险路径审查；格式基线与 `.editorconfig` 一致。
6. **依赖与安全**：依赖升级单独 PR 并说明动机、破坏性与验证；新增依赖有理由并同步 lockfile；不在工作流或脚本中使用 `curl | bash` 类不可校验安装方式；Gitleaks 等敏感信息 / 大文件误入库兜底若引入，单独 PR 说明。
7. **PR 模板与流程文档**：模板包含四项质量检查结果、验收标准逐条自查、隐私 / 数据迁移 / 配置边界、高风险路径声明与作者自查项；流程表述与细化工作流一致（11 状态链：`requirements` 产品经理 → `planning` OpenSpec 负责人（架构师把关）→ `todo` → `in_progress`（作者自查 `simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review`）→ `testing` 测试与质量 → `to_verify` 首领小花颜 → `in_review` 代码审查机器人 → `done`；简单任务可由首领直接从 `todo` / `in_progress` 推进；任一环节不通过退回 `in_progress` 并由首领重派原实现者）；审查流程表述为「代码审查机器人（`in_review`）默认审查 + Mika 兜底复审 / 异常与争议」「审查通过且必需检查全绿（或脚手架未就绪按 §2 未运行口径放行）、对话已解决后由代码审查机器人执行 `gh pr merge <PR号> --squash --auto`：已全绿且对话已解决时完成 Squash 合并，尚未全绿时已启用 auto-merge 等待必需检查通过，仅 Squash merge」。
8. **分支保护与合并方式（管理员操作项）**：`BRANCH_PROTECTION.md` 写明改前 / 改后与回滚；必需检查含 `lint`、`format`、`typecheck`、`test`、`build`、`check-title`；仅允许 Squash merge、合并后自动删源分支、Bypass list 留空；需仓库管理员在 GitHub 网页执行的项不混入代码 PR。

**常见阻塞项（Blocker）**

- 以放宽规则、扩大 ignore、`--passWithNoTests`、`|| true`、注释 / 跳过检查、占位 `package.json` 等方式让 CI「做绿」或误判脚手架就绪。
- 工作流引入真实密钥 / Secrets、打印敏感变量、使用暴露 Secrets 的触发方式，或超出 `contents: read` 的最小权限。
- `.oxfmtrc.json` / `.oxlintrc.json` 忽略手写源码、测试、配置或文档；`.oxfmtrc.json`、`.oxlintrc.json` 或边界检查规则（`.dependency-cruiser.cjs` / 允许清单）变更未按高风险路径人工复核。
- 新增 CD / 部署 / 发布流水线，或停留在 PR CI 中运行 Electron 打包 / 真实模型 / 真实 DB 集成。
- job 名、必需检查名、根脚本名或失败判据在不同文档 / 工作流之间不一致。
- 夹带无关依赖升级或重构；升级未说明动机 / 破坏性 / 验证；多 lockfile 或 lockfile 与 `package.json` 不一致。
- 触及高风险路径（CI / 分支保护配置、打包配置、依赖版本升级、`.oxfmtrc.json` / `.oxlintrc.json` 与边界检查规则（`.dependency-cruiser.cjs` / 允许清单）、`package.json` / workspace / `turbo.json` 依赖边）未转架构师 + 运维人工复核签字（见 §4.4）。

**非阻塞项（Should-fix / Nit）**：工作流步骤命名与注释、缓存 key 细化、Summary 可读性、文档措辞与交叉引用。

**分支保护与仓库设置现状（2027-01-01 已配置）**：`main` 已启用 Ruleset `protect-main`（`Required approvals: 0`、必需检查 `lint` / `format` / `typecheck` / `test` / `build` / `check-title`、Require conversation resolution、Require linear history、仅 Squash merge、合并后自动删除源分支、Bypass 留空；仓库设置仅允许 Squash merge、auto-merge 已开启），改前 / 改后见 `docs/ci/BRANCH_PROTECTION.md` §0.1，不再属于「待负责人操作」。bot `APPROVE` 已于 FOMA-15 / PR #9 实测：机器人以同一 `multica-ai` 身份提交 `APPROVE` 被 GitHub 拒绝（`Review Can not approve your own pull request`），实际以 `COMMENT`（通过）/ `REQUEST_CHANGES`（退回，不可用时回退 `COMMENT`）review 记录结论，不计入 `Required approvals`；采用口径为 `Required approvals: 0` + 审查通过后代码审查机器人执行 `gh pr merge <PR号> --squash --auto`：已全绿且对话已解决时完成 Squash 合并，尚未全绿时已启用 auto-merge 等待必需检查通过，**不再需要项目负责人 Approve / 手动合并**（见 `docs/ci/BRANCH_PROTECTION.md` §0.2）。合并前须先 resolve 未解决 review 对话线程（Require conversation resolution）。自动 Squash 合并试运行结论由首领跟踪并回写 `docs/ci/BRANCH_PROTECTION.md`。

### 6.9 文档与论文沉淀（`docs/`、OpenSpec、图表与数据引用）—— 负责：文档与论文

- **归属**：仓库 `docs/` 为 SSOT；工作区文档仅作索引不复刻正文；论文引用结论与统计而非仓库正文。
- **术语**：遵循 [`docs/architecture/glossary.md`](architecture/glossary.md)（术语唯一来源，所有权文档与论文）；新增 / 变更术语同步登记（与 §5.3 B4 一致）。
- **数据与引用可追溯**：论文与报告中的每个指标 / 数字标注来源（issue 编号 + 评测批次 + 样本量 + 置信区间 + 结果文件路径），拿不到标注「未获取」；不编造结果。指标口径以 OpenSpec evaluation spec 为唯一出处。
- **图表**：标题注明数据来源与评测配置版本；图 / 表编号与交叉引用规则统一。
- **同步**：流程、接口、配置、CI 变更同步更新 `README.md` / `CONTRIBUTING.md` / `docs/ci/` / `docs/architecture/`；文档类 PR 同样走审查与 CI 标题检查。
- **阻塞示例**：文档中把未获取的数据写成实测值；改变指标口径未提 issue；术语与 glossary 冲突且未登记；图表缺少来源 / 配置版本。

## 7. 漏报回写与清单维护

- 典型漏报（CI / 测试与质量 / Mika 兜底发现的）回写本清单对应章节，并说明来源 issue 与场景。
- 同类误报 ≥2 次：由智能体优化师评估调整机器人 instructions，必要时修订本清单条目（删除、限定条件或降低级别）。
- 本清单的每次修改走 PR（标题 `FOMA-<编号>: ...`），在下方变更记录登记；涉及阻塞规则变化时同步智能体优化师更新机器人 instructions 与 workflow step instructions。
- 栈章节的维护 owner 与 §6 各节标题一致；跨栈内容改动需对应 owner 确认。

## 8. 待整合 / 待确认事项

1. **四项命令与失败判据**：已按运维定稿（FOMA-13 PR #7，已合入 main）对齐；以 `CONTRIBUTING.md` 第 5 节、`docs/ci/README.md` 与 `.github/workflows/ci.yml` 为最终依据；如运维后续调整，本清单同步更新。
2. **仍未定稿的工程项**：测试覆盖率是否设硬门禁（本期建议不设，列 Should-fix）；`supabase/tests/rls_*.sql` 无凭据时的执行 / 签字口径（需运维在 `docs/ci/README.md` 写明边界）；测试运行器（Vitest + Playwright，FOMA-14 已定）与 `next typegen` 在脚手架 PR 实测确认。（bot `APPROVE` 是否计入 `Required approvals` 已于 FOMA-15 / PR #9 实测为不计入；`protect-main` 采用 `Required approvals: 0` + auto-merge，见 `docs/ci/BRANCH_PROTECTION.md` §0.2，不再待定。）边界检查实现方式已定稿（FOMA-16）：dependency-cruiser 为唯一实现，根 `.dependency-cruiser.cjs`（允许清单归运维维护）折入根 `pnpm lint`（`lint` = `turbo run lint && pnpm run lint:boundaries`），不新增 CI 必需检查；由运维在 FOMA-25 落地并同步 `CONTRIBUTING.md` §5.1 / §5.3 与 `docs/ci/README.md`。
3. **脚手架未就绪时 `skipped` 口径**：已与运维定稿一致（不视为通过；不得写成「通过」；仅文档 / CI / 配置类 PR 可放行）。
4. **PR 侧 review 动作**：机器人通过以 `COMMENT` review 记录结论、退回以 `REQUEST_CHANGES` 提交（不可用时回退 `COMMENT`），均附行内意见（与 PR 同为 `multica-ai` 身份，GitHub 拒绝 `APPROVE`；`Required approvals: 0` 下不需 `APPROVE`）；审查通过后合并前，可 resolve 已修复且复审确认的旧 review 对话线程（`gh api graphql resolveReviewThread`；未解决阻塞 / 待作者回应的线程不得自行 resolve）；`gh run rerun` 触发细节同样以智能体优化师编写的机器人 instructions 与 workflow step instructions 为准。
5. **交接代码库管理员**：架构师初始布局、公共代码下沉规则与 RAG 与评测的 `eval/` 目录 / 配置约定并入 `docs/conventions.md` / `docs/code-map.md`（不在本 PR 范围）。
6. **README 文档索引**：`README.md` 的文档索引链接本清单与模板因运维 PR #7 同改该文件，留待 #7 合并后由文档与论文补充（或由运维并入）。

## 9. 变更记录

| 版本 | 日期       | 变更                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 依据                                                                                                                                                                                                                                                         |
| ---- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| v0.1 | 2027-01-01 | 初稿：审查流程（方案 B）、前置条件、四项质量检查与复跑路径、意见分级与通过 / 退回、通用硬约束清单、栈章节占位、维护规则；配套 `docs/review-summary-template.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | FOMA-13；FOMA-12 v2 §3.1 / §3.4；FOMA-12 §3.2 / §3.3                                                                                                                                                                                                         |
| v0.2 | 2027-01-01 | 整合各栈评论：§3.2 失败判据与本地修复（四栈共识）、§3.4 CI 对齐要求；§4.4 高风险升级签字表；§5 通用清单升级为架构师 A1–A5 / B1–B5 / C1–C7 / D1–D5；§6.1–§6.7 填入客户端、服务端与数据、RAG 与评测、架构师章节；§6.8 保留待运维补充                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | FOMA-13 评论：架构师 `01a2d128-8c02-7b1e-a7c9-98f7903d3dac`、服务端与数据 `01a2d127-d8a5-7317-99f8-82426cc7bad9`、客户端开发 `01a2d128-4eb4-7117-9639-0b1aa8837fec`、RAG 与评测 `01a2d128-5543-7c80-90d5-c97b1c949785`                                       |
| v0.3 | 2027-01-01 | 对齐运维定稿：§3.1–§3.4 四项命令、失败判据、书面豁免与 CI 对齐落实情况更新；§4.2 补 PR 合入条件与仅 Squash merge；§6.8 填入 CI / 工程配置章节；§6.4、§8 更新待定项；移除 README 改动以避免与运维 PR #7 同文件冲突                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 运维 FOMA-13 评论 `01a2d12b-46a8-705e-9ae2-4c38d5e7bcee`（PR #7）                                                                                                                                                                                            |
| v0.4 | 2027-01-01 | 同步自动合并口径：§1 审查流程与权限边界、§3.4 第 6 条、§4.2 通过规则、§6.8 第 7 条中「由项目负责人手动合并 / 提醒负责人决定合并 / 机器人不合并 PR」统一改为「审查通过且必需检查全绿、对话已解决后由代码审查机器人自动执行 `gh pr merge <PR号> --squash --auto` 完成 Squash 合并（未全绿时已开启 auto-merge 等待检查通过）」；其余规则与字段不变                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | FOMA-19 分派（首领 `01a2d19e-98f3-73f9-a1cb-ab27b67e4459`）；FOMA-19 项目描述（`protect-main`：`Required approvals: 0` + auto-merge 已开启）；运维侧 `docs/ci/BRANCH_PROTECTION.md` / `CONTRIBUTING.md` / `docs/ci/README.md` 同步口径以运维 FOMA-19 PR 为准 |
| v0.5 | 2027-01-01 | 同 PR 追加两点：① §1 审查流程 / 权限边界、§3.4 第 6 条、§4.2 通过规则补「合并前须先 resolve 未解决 review 对话线程」（ruleset `protect-main` 开启 Require conversation resolution，否则 `gh pr merge` 被 `base branch policy prohibits the merge` 拦住；已修复且复审确认的旧线程由机器人 resolve，未解决阻塞 / 待作者回应的线程不得自行 resolve）；② 对齐 APPROVE / `Required approvals` 口径：§1 权限边界改为机器人以 `COMMENT` review 记录结论（同 `multica-ai` 身份被 GitHub 拒绝 `APPROVE`），§6.8「遗留 / 待负责人操作」改为 branch protection 已配置现状与 `Required approvals: 0` + auto-merge（不再需要负责人 Approve / 手动合并），§8 第 2 / 4 项同步                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | FOMA-19 追加分派（首领 `01a2d1a5-5a4c-7973-a488-73051ecbc333`）；Mika PR #10 实测记录（评论 `01a2d1a1-58d4-73ff-abef-71be65bd58d4`，`main` `bdee967`）；FOMA-18 实测（`docs/ci/BRANCH_PROTECTION.md` §0.2）；`protect-main` 实际设置                         |
| v0.6 | 2027-01-01 | 处理 PR #11 审查遗留 Should-fix / Nit：① §4.2 明示「脚手架未就绪的文档 / CI / 配置类 PR 按 §2 未运行口径放行」，并在 §1、§4.2 合入条件、§6.8 第 7 条同步该例外口径，消除与「审查通过且必需检查全绿」的读法冲突；② §1 权限边界、§4.2、§6.8 现状、§8 第 4 项区分机器人 review「通过 → `COMMENT`、退回 → `REQUEST_CHANGES`（不可用时回退 `COMMENT`）」；③ §8 第 4 项恢复「`gh run rerun` 触发细节同样以智能体优化师编写的机器人 instructions 与 workflow step instructions 为准」；④ §1、§3.4 第 6 条、§4.2、§6.8 第 7 条与现状的合并结果表述统一为「执行 `gh pr merge <PR号> --squash --auto`：已全绿且对话已解决时完成 Squash 合并，尚未全绿时已启用 auto-merge 等待必需检查通过」                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | FOMA-22；PR #11 审查意见（代码审查机器人 review，FOMA-19 审查摘要评论 `01a2d1b6-b3da-7211-8737-b335fe73d5fc`）；`docs/review-summary-template.md` 同步                                                                                                       |
| v0.7 | 2027-01-01 | 同步最新技术栈口径并对照 `docs/conventions.md` / `docs/code-map.md`（FOMA-16）对齐 SSOT（FOMA-17）：§3.1–§3.2 改 Node 26、oxlint + oxfmt、根 `.oxlintrc.json` / `.oxfmtrc.json`（`ignorePatterns`）与失败判据；§3.4 / §8 去掉 PR #7「尚未合入」旧表述；§4.4 / §5.2 A1–A5 / §5.4 C3 / C5 / §5.5 D3 / §6.3 / §6.4 改 Supabase Auth（JWKS / getClaims）、publishable key / secret key、MikroORM、Custom Access Token Hook、`.oxfmtrc.json` / `.oxlintrc.json` 与边界检查规则高风险项；§6.1 改 Next.js App Router 页面 + 本机 Route Handlers BFF 运行形态、网络边界（Auth / Realtime 经 BFF，数据库 / Storage / RPC 只经 NestJS）、会话管理与 Blocker（BFF 直连 DB / Storage / PostgREST、BFF 未隔离）；§6.2 改 Electron Forge、本机 Next.js 界面加载、主进程请求统一经 BFF；§6.7 包边界表与禁止边按 `docs/conventions.md` §2 / §3 拆分渲染端与 BFF 并注明 SSOT；边界检查实现方式写「待定稿」；§6.8 CI 配置改 oxlint / oxfmt 忽略规则与 Node 26；§8 测试运行器口径；合并流程表述沿用 v0.6                                                                                                                                                                                                           | FOMA-14 定稿后的 `docs/architecture/**`（v2.0）、`CONTRIBUTING.md` / `docs/ci/README.md`（FOMA-15）、`docs/conventions.md` / `docs/code-map.md`（FOMA-16，PR #14）、项目描述；FOMA-17                                                                        |
| v0.8 | 2027-01-01 | 边界检查口径同步到 FOMA-16 定稿（FOMA-26）：全篇清除「实现方式待定稿 / 候选 dependency-cruiser / 独立脚本 / 其他」，改为 dependency-cruiser 唯一实现（根 devDependency 精确版本 + 根 `.dependency-cruiser.cjs`，允许清单归运维维护，规则 `name` 对应 `docs/conventions.md` §3 条目）并折入根 `pnpm lint`（`lint` = `turbo run lint && pnpm run lint:boundaries`，保留 `lint:boundaries` 用于局部调试；不新增 CI 必需检查）；§3.1 lint 行、§3.2 `lint` 失败判据（边界检查失败即 `pnpm lint` 失败：禁止边 / 循环依赖 / 未解析本地导入 / 配置错误 / 退出码非 0，与 `CONTRIBUTING.md` §5.1 / §5.3、`docs/ci/README.md`（运维 FOMA-25 同步）一致）；§4.4 / §5.5 D3 / §6.8 高风险项补 `.dependency-cruiser.cjs` / 允许清单；§5.2 A1 / A5、§6.1 客户端补充、§6.7 公共代码下沉 ⑤ 与骨架 PR 检查点改定稿口径；§6.1 运行形态与 §6.7 包边界表 / 禁止边摘要按 `docs/conventions.md` §3（FOMA-24）补 BFF / 服务端域（`src/app/api/**` + `src/server/**` + `src/middleware.ts`）、`src/lib/` 纯前端、`apps/desktop/src/preload/**` 只依赖 `@handout/contracts`（+ `electron`）与完整禁止边摘要（细则仍以 SSOT 为准，不重复展开）；§6.8 第 4 条改边界与门禁定稿并写明 FOMA-25 落地；§8 第 2 项补边界检查已定稿 | FOMA-26；FOMA-16 定稿（dependency-cruiser 唯一实现，折入 `pnpm lint`，见 FOMA-16 线程）；FOMA-24 同步后的 `docs/conventions.md` §3 / `docs/code-map.md`（PR #19）；`docs/review-checklist.md` FOMA-17（v0.7）/ FOMA-22（v0.6）                               |
| v0.9 | 2027-01-01 | 同步细化工作流口径（FOMA-27）：§1 审查流程补 11 状态链与 handler、进入 `in_review` 前置（已通过 `testing` 测试验收与 `to_verify` 待验收并由首领移交）与作者自查、机器人独立审查（`code-review --comment` 行内意见 + 审查摘要）与作者自查不冲突、退回 `in_progress` 交首领重派原实现者；§2 前置条件新增第 1 项「已通过测试验收与待验收」与第 2 项「作者自查已完成并留痕（`simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review`）」，原 CI / 标题 / 模板 / 自测证据顺延为第 3–6 项；§4.2 通过条件与 §4.3 退回条件补前置与自查；§5.1 流程清单补作者自查项；§6.8 第 7 条 PR 模板与流程文档口径同步                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | FOMA-27；FOMA-27 描述与首领分派评论 `01a2d222-1e59-7a27-b09b-39e4d6ff925e`；`CONTRIBUTING.md` §1（FOMA-27 同步）                                                                                                                                             |
