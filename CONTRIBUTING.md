# 贡献与协作约定

适用对象：课程讲义问答与评估小队全体成员及项目负责人。目标是让每次改动可追溯（issue → 分支 → PR → 审查 → 合并）、可验证、可复现。

## 1. 工作流

项目工作流（2027-01-01 细化）共 11 个状态并配置 handler 自动交接：进入某状态即自动移交给对应 handler 接手；简单任务可由首领直接从 `todo` / `in_progress` 入口推进（跳过需求澄清 / 计划中）。**简单任务例外**：按当前工作流 `to_verify` handler 说明，简单任务可由首领直接从 `todo` / `in_progress` 推进到 `to_verify`（跳过需求澄清 / 计划中，不经 `testing`）；常规路径仍为 `in_progress` → `testing` → `to_verify` → `in_review`，`testing` 通过是进入 `to_verify` 的常规前置。

**状态链**：`backlog` → `requirements`（需求澄清，产品经理）→ `planning`（计划中，OpenSpec 负责人，架构师把关）→ `todo` → `in_progress`（开发实现 + 作者自查）→ `testing`（测试验收，测试与质量）→ `to_verify`（待验收，首领小花颜）→ `in_review`（代码审查机器人）→ `done`；`blocked` / `cancelled` 兜底。

| 状态                    | 名称        | handler（进入后自动接手）         | 职责与流转                                                                                                                                       |
| ----------------------- | ----------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `backlog`               | 待排期      | —（由首领决定推进）               | 排期后 → `requirements`，简单任务可直接 → `todo`                                                                                                 |
| `requirements`          | 需求澄清    | 产品经理                          | 写成可验收的需求（目标 / 场景 / 验收标准 / 优先级 / 非目标）；完成后 next → `planning`                                                           |
| `planning`              | 计划中      | OpenSpec 负责人（架构师把关契约） | 写变更计划（proposal / specs / design / tasks）；完成后 next → `todo`；需求不清 / 需补需求 back → `requirements`                                 |
| `todo`                  | 待开始      | —（由首领分派实现者）             | 分派后 → `in_progress`                                                                                                                           |
| `in_progress`           | 实现中      | 被分派的实现者                    | 开发实现 + 作者自查；完成自查后实现者把 issue 移到 `testing`                                                                                     |
| `testing`               | 测试验收    | 测试与质量                        | 按验收标准验证交付物（联调、E2E、回归、隐私边界）；通过 next → `to_verify`；不通过 back → `in_progress`（交首领重派原实现者）                    |
| `to_verify`             | 待验收      | 首领（小花颜）                    | 核对验收标准、PR / CI、高风险签字、验收记录与作者自查结果；通过 next → `in_review`；不通过 back → `in_progress`                                  |
| `in_review`             | 审查中      | 代码审查机器人                    | 终审：CI 全绿前置 + 四项质量检查 + 审查摘要 + 行内意见；通过 next → `done` 并自动 Squash 合并；需修改 back → `in_progress`（交首领重派原实现者） |
| `done`                  | 已完成      | —                                 | 验收与审查均通过                                                                                                                                 |
| `blocked` / `cancelled` | 阻塞 / 关闭 | —                                 | 兜底状态；重复 issue 用 `cancelled --duplicate-of <原 issue>` 标记                                                                               |

- **流转规则**：常规路径 `in_progress` → `testing` → `to_verify` → `in_review`：测试验收通过 → 待验收；待验收通过 → `in_review`；任一环节不通过 → 退回 `in_progress` 并由首领重派原实现者（不靠猜 PR 作者）；`planning` 需求不清 → 退回 `requirements`。**简单任务例外**：可由首领直接从 `todo` / `in_progress` 推进到 `to_verify`（跳过需求澄清 / 计划中，不经 `testing`），再由首领移交给 `in_review`。
- **进入 `in_review` 的前置**：常规路径已通过「测试验收」（`testing`）与「待验收」（`to_verify`），由首领（待验收 handler）移交 `in_review`（简单任务可由首领直接从 `todo` / `in_progress` 推进到 `to_verify` 后移交，不经 `testing`）；且 PR 侧 CI 全绿、必需检查全部通过。

具体步骤：

1. 每个需求 / 缺陷对应一个 issue（编号形如 `FOMA-12`），按上述状态链推进（需求澄清 → 计划中 → `todo` → `in_progress`；简单任务可由首领直接从 `todo` / `in_progress` 推进）。
2. 从最新 `main` 建分支完成改动，**不要直接向 `main` 推送**（`main` 受分支保护）。
3. 提交 PR，标题以 issue 编号开头；正文按 PR 模板填写改动说明、验证方式（含四项质量检查结果）、验收标准逐条自查、影响范围与边界声明。
4. CI 自动运行 `lint`、`format`、`typecheck`、`test`、`build` 与 `PR Title`（`check-title`）检查。**CI 全绿是进入审查的前置条件**；CI 失败或无结果时不放行（详见第 4 节合入条件）。
5. **作者自查（写完代码 / 提交 PR 后、把 issue 移到「测试验收」前）**：对本次 diff 先用 Claude Code 内置审查 skills 自查一遍并处理发现，修完的问题推送到同一 PR 分支，并在交付评论写明「已自查（用了哪些 skill、处理了哪些问题 / 无发现）」：
   - `simplify`：审查改动代码的复用 / 简化 / 效率 / 层次问题并直接应用修复（只做质量清理，不找 bug）；
   - `code-review`：审查 current diff 的正确性 bug 与简化 / 复用 / 效率问题，可用 `--fix` 应用修复；
   - 涉及鉴权 / 密钥 / RLS / 日志 / 依赖等安全面时跑 `security-review`。
   - 无代码 diff 的纯文档 / 配置类 PR 可不运行上述 skills，改为人工核对本次 diff，并在交付评论写明「无代码 diff，未运行（skill 名），已人工核对」，同样视为已留痕。
   - 作者自查完成后把 issue 移到「测试验收」（`testing`，handler=测试与质量），通过后自动移交「待验收」（`to_verify`，handler=首领小花颜），待验收通过后由首领移到 `in_review`。
6. 审查：**代码审查机器人**是 `in_review` 环节的默认审查者——核对 CI 与四项质量检查结果（lint / format / type-checks / tests）、PR 模板完整性、正确性 / 安全 / 简化检查，并对照 issue 验收标准、项目硬约束与代码组织约定；`in_review` 是进入审查后的独立审查（`code-review --comment` 行内意见 + 审查摘要），与作者自查不冲突。审查结论以「审查摘要」写入 issue 评论，并在 GitHub PR 留行内意见。机器人在 GitHub 以 `COMMENT` review 记录意见与结论（与 PR 同为 `multica-ai` 身份，GitHub 拒绝 `APPROVE`；ruleset `protect-main` 已采用 `Required approvals: 0`，不影响自动合并，见 `docs/ci/BRANCH_PROTECTION.md` §0.2）。
   - 通过 → issue 进入 `done`；代码审查机器人执行 `gh pr merge <PR号> --squash --auto`：已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过后合并（合并前提是必需检查全部通过且所有审查对话已解决），完成 Squash 合并；不再需要项目负责人手动 Approve / 合并。
   - **合并前先 Resolve 审查对话**：ruleset `protect-main` 开启 Require conversation resolution；审查通过后仍须先 Resolve 该 PR 上所有未解决的 review 对话线程（GitHub 页面 Resolve conversation，或 `gh api graphql` 的 `resolveReviewThread` mutation），否则 `gh pr merge <PR号> --squash --auto` 会被 GitHub 以 `base branch policy prohibits the merge` 拦住。仅可 resolve 已修复且复审已确认的旧线程；仍属未解决阻塞 / 待作者回应的线程不得由机器人自行 resolve，应先退回或提示作者处理。
   - 存在阻塞项（Blocker）→ 退回 `in_progress`（交首领重派原实现者）并列出带位置与证据的阻塞项清单，禁止模糊退回。
   - **Mika 作为兜底**：负责复审 / 异常与争议处理（误报争议裁决、高风险路径人工复核、机器人异常等）；合并被拒或异常由 Mika / 首领 / 运维处理，项目负责人保留最终干预权。
7. 合并：**PR 由代码审查机器人在审查通过后自动执行 Squash 合并**——执行 `gh pr merge <PR号> --squash --auto`：已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过后合并（合并前提是必需检查全部通过且审查对话已解决）；实现者不得自行合并 PR。合并方式仅允许 **Squash merge**，合并后自动删除源分支（见第 3 节）。

### PR 合入条件（全部满足才可合并 / 自动合并）

- 关联 issue 已通过测试验收（`testing`）与待验收（`to_verify`），由首领移交 `in_review`；
- 作者已完成自查（提交 PR 后、移到「测试验收」前；无代码 diff 的纯文档 / 配置类 PR 可改为人工核对并在交付评论写明「无代码 diff，未运行（skill 名），已人工核对」）并在交付评论留痕（`simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review`）；
- CI 全绿：必需检查 `lint`、`format`、`typecheck`、`test`、`build`、`check-title` 全部通过；
- 审查摘要包含固定字段「代码质量检查：lint / format / type-checks / tests —— 通过 / 失败及失败项（来源）」，且四项结果全部通过（或运维书面豁免并写明豁免原因）；
- 审查者（默认代码审查机器人；兜底为 Mika）无未解决阻塞意见，PR 中所有审查对话已解决；
- 测试与质量验收记录已在关联 issue 中留存；
- 关联 issue 的验收标准逐条勾选并附证据；
- 涉及高风险路径（见第 4 节）时，已完成架构师 / 服务端与数据的人工复核。

## 2. 分支命名

格式：`<type>/FOMA-<issue编号>-<简短英文或拼音slug>`。分支名必须包含 `FOMA-<编号>`，便于关联 issue 与通过 `PR Title` 检查。

| type       | 用途             | 示例                               |
| ---------- | ---------------- | ---------------------------------- |
| `feat`     | 新功能           | `feat/FOMA-12-handout-parser`      |
| `fix`      | 缺陷修复         | `fix/FOMA-18-citation-offset`      |
| `docs`     | 文档 / 论文素材  | `docs/FOMA-21-readme-guide`        |
| `test`     | 测试补充         | `test/FOMA-30-eval-fixtures`       |
| `ci`       | CI 与工程基建    | `ci/FOMA-10-repo-ci-baseline`      |
| `refactor` | 不改变行为的重构 | `refactor/FOMA-14-splitter-module` |
| `chore`    | 依赖、配置等杂项 | `chore/FOMA-16-bump-deps`          |

- 一个 issue 通常对应一个 PR；确需拆分时保证每个 PR 可独立合并与验证，并在描述里说明依赖关系。
- 完成或废弃后及时清理远端分支。

## 3. 提交信息（Conventional Commits）与合并方式

分支内提交格式：`<type>(<scope>): <摘要>`，必要时在正文写动机与影响，并在正文或页脚引用 issue：

```text
ci(FOMA-10): add CI workflow skeleton and branch protection docs

- CI auto-detects the monorepo scaffold via root package.json
- PR title check enforces FOMA-<n> reference

Refs: FOMA-10
```

- `type`：`feat` / `fix` / `docs` / `test` / `ci` / `refactor` / `chore` / `perf` / `build`。
- `scope` 建议：`desktop`（Electron 主进程 / 本地解析 / 缓存）、`web`（Next.js 渲染端）、`api`（NestJS 服务端）、`rag`（检索与问答）、`eval`（引用评估与评测）、`report`（可视化报告）、`ci`、`docs`。
- 摘要使用祈使句，说明「做了什么」；正文说明「为什么」和需要注意的影响。

### 合并方式（定稿：仅 Squash merge）

- **仅允许 Squash merge**：仓库设置中启用 Allow squash merging，关闭 Allow merge commits 与 Allow rebase merging，并在分支保护中开启 Require linear history。
- PR 标题即 `main` 上的最终提交标题，必须按 `FOMA-<编号>: <一句话摘要>` 填写（如 `FOMA-10: 仓库工程基建与 CI 流水线`）；分支内的 Conventional Commits 在 squash 时合并为一条，不再单独进入 `main` 历史。
- 一个 PR 对应 `main` 上一条线性提交，便于从 `main` 历史直接追溯到 issue 与 PR；合并后自动删除源分支。
- 合并操作仅由代码审查机器人在审查通过后自动执行（`gh pr merge <PR号> --squash --auto`：已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过后合并）；实现者不得自行合并 PR；合并前确认满足第 1 节的 PR 合入条件；合并被拒或异常由 Mika / 首领 / 运维处理，项目负责人保留最终干预权。

## 4. PR 规范

- 标题：`FOMA-<编号>: <一句话摘要>`（如 `FOMA-10: 仓库工程基建与 CI 流水线`）；至少保证分支名含 `FOMA-<编号>`。
- 正文：使用 `.github/pull_request_template.md`，如实填写：
  - 关联 issue、改动说明；
  - 验证方式与实际执行过的命令 / 结果，并逐项填写四项质量检查（`lint` / `format:check` / `typecheck` / `test`，另附 `build`）的本地结果；
  - 验收标准逐条自查勾选并附证据；
  - 影响范围，以及破坏性变更、数据库 / Supabase 变更、隐私与敏感数据处理变更、配置 / 环境变量变更（只列变量名，不写值）、高风险路径声明。
- 保持 PR 聚焦：不夹带无关重构或依赖升级；依赖升级单独开 PR。
- 草稿：未完成时可用 Draft PR 提前获得反馈，就绪后再标记 Ready for review。
- 作者自查：提交 PR 后、把 issue 移到「测试验收」前，按第 1 节第 5 步对本次 diff 跑 Claude Code 内置 `simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review`，处理发现并推送到同一 PR 分支，在交付评论写明自查结果（skill 与处理的问题，或无发现；无代码 diff 的纯文档 / 配置类 PR 改为人工核对并写明「无代码 diff，未运行（skill 名），已人工核对」）；`in_review` 的独立审查与此不冲突。
- 高风险路径（机器人标红并要求架构师 / 服务端与数据人工复核，不得由机器人单独判定通过）：`supabase/migrations/`、RLS、鉴权、密钥 / 环境变量、依赖版本升级、打包配置、`contracts` 契约、RAG 提示词 / 配置结构、包依赖图。
- 审查：回应每条行内评论；修改后推送新提交会重新触发 CI，旧审批按分支保护设置作废，审查结论以最新 head SHA 为准；同一 PR 默认 1 次初审 + 1 次修复后复审（按 head SHA 去重）。作者对误报可在 PR 行内给出理由，由 Mika / 领域负责人裁决。
- 合并：审查通过后，由代码审查机器人执行 `gh pr merge <PR号> --squash --auto`：已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过后合并（合并前须满足第 1 节合入条件：必需检查全绿、审查对话已解决）；实现者不得自行合并 PR；合并被拒或异常由 Mika / 首领 / 运维处理，项目负责人保留最终干预权。

## 5. 四项质量检查命令与失败判据（脚手架就绪后以根脚本为准）

**根目录脚本是本地自测、CI 与审查机器人复跑的唯一入口**——避免「本地能跑、CI 命令不同」。统一使用 pnpm（版本由根 `packageManager` 字段固定），Node 版本见 `.nvmrc`（26）。

### 5.1 根目录命令（唯一入口）

| 检查              | 根目录命令                                 | 推荐实现                                     | CI job / 必需检查名 | 说明                                                                       |
| ----------------- | ------------------------------------------ | -------------------------------------------- | ------------------- | -------------------------------------------------------------------------- |
| lint              | `pnpm lint`                                | `turbo run lint && pnpm run lint:boundaries` | `lint`              | 各包 oxlint 静态检查 + 根 dependency-cruiser 包边界检查（不进 turbo 缓存） |
| format            | `pnpm format:check`（修复：`pnpm format`） | `oxfmt --check .`（修复：`oxfmt --write .`） | `format`            | oxfmt 格式检查（根目录全仓执行，覆盖根文档、`docs/` 与所有包）             |
| typecheck         | `pnpm typecheck`                           | `turbo run typecheck`                        | `typecheck`         | TypeScript 类型检查                                                        |
| test              | `pnpm test`                                | `turbo run test`                             | `test`              | 单元测试（非 watch 模式）                                                  |
| build（基线附加） | `pnpm build`                               | `turbo run build`                            | `build`             | 构建检查（不含安装包发布）                                                 |
| PR 标题           | —                                          | `.github/workflows/pr-title.yml`             | `check-title`       | 标题 `FOMA-<编号>: 摘要` 或分支名含 `FOMA-<编号>`                          |

> 脚手架 PR 需在根 `package.json` 提供 `lint`、`format:check`、`format`、`typecheck`、`test`、`build` 脚本，并提交唯一 lockfile（`pnpm-lock.yaml`）、根 `.oxlintrc.json` 与根 `.oxfmtrc.json`（含 `ignorePatterns`，见 5.4）。补 `format:check` 之前不得以占位 `package.json` 让 CI 误判脚手架就绪。

**包边界检查（dependency-cruiser，FOMA-25 落位）**：

- 唯一实现为根 devDependency `dependency-cruiser`（精确版本）+ 根配置 `.dependency-cruiser.cjs`；规则与 `docs/conventions.md` §3 定稿一一对应（规则名 `§3-...` 标明来源条目），允许清单归运维维护，允许边 / 包依赖图变更属高风险路径须先经架构师确认并同步 `docs/conventions.md` §3 与 `docs/code-map.md`。
- 折入根 `pnpm lint`：`lint` = `turbo run lint && pnpm run lint:boundaries`；`lint:boundaries` 子脚本（`depcruise apps packages eval --config .dependency-cruiser.cjs`）用于局部调试与失败定位；**边界检查不进 turbo 缓存（每次真跑）**，不新增 CI 必需检查、不改 `ci.yml` job 数与 ruleset。
- 依赖根 `tsconfig.base.json#paths` 把 `@handout/*` / `@/` 解析到源码（`packages/*/src`、`apps/web/src`）；`pnpm install` 先于 lint。
- 正反例 fixture 自检：`pnpm run lint:boundaries:fixtures`（`tooling/boundaries/check-fixtures.mjs`，只做 fixture 断言壳，不是自研检查器；fixture 为非 workspace 的 `tooling/boundaries/__fixtures__/`，不进 tsconfig / typecheck / build，也不在 `lint:boundaries` 扫描范围）；覆盖允许边正例、每条禁止边反例、循环依赖（含 type-only）、深层相对引用、未声明子路径、本地未解析导入、`@/` 别名与 `@handout/*` 落到 `src` 而非 `dist`；npm 依赖按 pnpm 虚拟存储布局（`.pnpm/<pkg>@<ver>/node_modules/<pkg>/...` + junction / 符号链接）挂载并断言解析，含相对路径穿越进 `node_modules` 与 preload 不得引 `apps/desktop` 其他目录源码等反例。

### 5.2 各包（`apps/*`、`packages/*`）脚本约定

- 包内脚本与根同名，根命令通过 Turbo 调度全仓；包内命令用于局部开发与调试。
- `lint`：含 TS / JS 源码的包**必须**定义（调用 oxlint，如 `oxlint .`；规则配置以根 `.oxlintrc.json` 为准）。
- `typecheck`：每个 TS 包**必须**定义（`tsc --noEmit` 或 project references 的 `tsc -b`）。
- `test`：有测试的包**必须**定义（运行器务必非 watch，如 `vitest run` / `jest --ci`）；没有测试的包**不定义** `test`（Turbo 会跳过），**不得定义恒返回 0 的占位 `test`**。
- `format:check` / `format`：由根目录 oxfmt 全仓执行；包内可选定义同名脚本（`oxfmt --check .` / `oxfmt --write .`）便于局部运行，不强制，CI 不单独调用。如需过滤 / 缓存再评估是否加 Turbo 任务，但根命令语义不变。
- `build`：`apps/*` 与可构建 / 可发布包定义；纯源码共享包不强求独立构建。

### 5.3 失败判据

| 检查        | 失败判据（任一即失败）                                                                                                                                                                                                                         | 通过判据                                                                                                                |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| lint        | `pnpm lint` 退出码非 0：任一包存在 oxlint error 级诊断、oxlint 配置 / 解析错误、脚本缺失或执行异常；或边界检查（dependency-cruiser）发现禁止边、循环依赖、深层相对引用 / 未声明子路径导入、本地未解析导入，或配置错误 / 执行异常（退出码非 0） | 全部包 oxlint 与边界检查退出码 0；oxlint warning 不单独判失败，但新增 warning 应修复或在 PR 说明                        |
| format      | `pnpm format:check` 退出码非 0：任一未被维护在 `.oxfmtrc.json` 的 `ignorePatterns`（及 `.gitignore` 等忽略规则）中的文件不符合 oxfmt 格式、oxfmt 配置错误或脚本缺失                                                                            | 全部匹配文件格式检查通过；本地先运行 `pnpm format` 再提交                                                               |
| typecheck   | `pnpm typecheck` 退出码非 0：任一包出现 TypeScript 诊断错误、tsconfig 错误或脚本缺失                                                                                                                                                           | 全部包退出码 0，无 TS 诊断错误                                                                                          |
| test        | `pnpm test` 退出码非 0：任一用例失败 / 断言或快照失败；定义了 `test` 的包未收集到任何用例（不得用 `--passWithNoTests` 等方式绕过）；存在 `.only`；测试依赖真实网络、真实密钥、真实讲义或非确定性因素（超时 / 随机 / 当前时间未固定）           | 全部包退出码 0 且确有测试执行；单元测试对模型、数据库与网络调用做 mock / stub；临时 `.skip` 须在 PR 说明并开 issue 跟踪 |
| build       | `pnpm build` 退出码非 0：任一可构建包构建失败、构建依赖真实密钥 / 外部网络或脚本缺失                                                                                                                                                           | 全部可构建包退出码 0；如需环境变量，在 CI 中使用无敏感信息的占位值                                                      |
| check-title | PR 标题不以 `FOMA-<编号>: `（半角 / 全角冒号均可）开头，且分支名不含 `FOMA-<编号>`                                                                                                                                                             | 二者满足其一；推荐标题以 `FOMA-<编号>: ` 开头                                                                           |

### 5.4 口径与禁止事项

- 不得通过放宽规则、扩大 ignore、加 `--passWithNoTests`、`|| true`、注释掉检查等方式「做绿」；确需单处豁免（如 `// oxlint-disable-next-line <rule>`、`@ts-expect-error`）必须带理由注释并在 PR 说明，由审查者判断是否可接受。
- `.oxfmtrc.json` 的 `ignorePatterns`（`.gitignore` 语法；oxfmt 同时遵循 `.gitignore` 且默认忽略 lockfile 与 `.git` 等）仅放行生成物 / 构建产物 / lockfile / 第三方依赖 / 生成资产，至少包含：`node_modules`、`dist`、`build`、`out`、`.next`、`coverage`、`.turbo`、lockfile（`pnpm-lock.yaml` 等）、`docs/architecture/assets/**`（由架构图工具生成）；**不得忽略手写源码、测试、配置与文档**；其变更按高风险路径审查。
- 格式基线：UTF-8、LF 行尾、2 空格缩进、文件末尾换行、去除行尾空白（Markdown 行尾空白按 `.editorconfig` 保留），与 `.editorconfig` 一致。
- 脚手架未就绪（根 `package.json` 不存在）时，CI 的 `lint / format / typecheck / test / build` 自动跳过并保持绿色；脚手架就绪后自动生效。根脚本缺失时对应 job 失败（`Missing script`），提示补齐。
- **运维书面豁免**：特定检查因基础设施故障等确需临时豁免时，由运维在 PR 与 issue 写明豁免项、原因与补跑计划；豁免不替代最终通过，补跑通过后方可合并。
- **审查机器人复跑**：CI 已通过时以 CI 结果为准；CI 无结果或需核对时，按上述根命令在本地只读复跑并在审查摘要注明来源（CI / 本地复跑 / 触发重跑）。

## 6. 数据、密钥与隐私约束

- **密钥不入库、不进日志**：API Key、Supabase Key、服务角色 Key 等只放在本地系统凭据库或 GitHub Secrets / Supabase Vault；仓库只保留 `.env.example`（变量名与占位值）。禁止在截图中暴露密钥。
- **原始讲义默认不上传云端**：原始讲义与解析中间结果保存在本地工作区；按需同步 Supabase 的能力必须可关闭。不要将真实讲义、学生数据或未脱敏样本提交到仓库，测试样例使用合成或脱敏的小样本。
- **确定性环节与模型环节分离**：解析、切分、编号、定位、统计等确定性逻辑不要依赖模型输出；模型调用（查询改写、生成、支持度初判）有独立边界与可替换实现。
- **可复现**：同一评测集、同一配置下结果可重复；涉及切分预算、检索参数、提示词等变更时，说明版本与默认值，并避免悄悄改变默认行为。
- **日志脱敏**：日志中不打印完整讲义原文、密钥或个人信息。

## 7. 文档同步

- 影响使用方式、接口、配置或流程的改动，同步更新 `README.md`、相关 `docs/` 或 OpenSpec 计划。
- 工作流状态 / 流转规则 / 作者自查口径变化时，同步更新本文件第 1 节、`README.md`、`docs/ci/` 与 `docs/review-checklist.md` / `docs/review-summary-template.md`（后者由文档与论文维护）。
- CI / 分支保护 / 环境 / 质量检查命令与失败判据的变更同步更新 `docs/ci/`。
- 审查清单与审查摘要模板见 `docs/review-checklist.md`（由文档与论文维护）；栈相关审阅要点以该文件为准。
