# 分支保护与审查规则配置清单（管理员操作）

目标：`main` 分支只接受经由 PR、通过自动检查、经审查者审查（代码审查机器人；Mika 兜底）的变更；**审查通过且必需检查全绿、审查对话全部解决后，由代码审查机器人自动执行 Squash merge**（不再需要项目负责人手动 Approve / 合并）；禁止直接推送、强制推送和删除；合并方式统一为 **Squash merge**（线性历史）。

> 以下操作需要 **GitHub 仓库管理员权限**（仓库所有者 HuayanZhong 或具备 Admin 权限的成员），在 GitHub 网页完成；配置文件无法替代仓库设置。

## 0. 流程与定稿结论（2027-01-01，FOMA-13；FOMA-19 更新自动合并策略）

- **审查**：`in_review` 由**代码审查机器人**执行审查（核对 CI 与四项质量检查 lint / format / type-checks / tests 结果、PR 模板完整性、正确性 / 安全 / 简化检查、对照 issue 验收标准与项目约束，输出「审查摘要」）；**Mika 作为兜底**负责复审 / 异常与争议处理。
- **合并（FOMA-19 定稿）**：**审查通过后由代码审查机器人自动执行 Squash 合并**——机器人执行 `gh pr merge <PR号> --squash --auto`：已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过后合并（合并前提是必需检查全部通过且所有审查对话已解决），随后 issue 移到 `done`。**不再需要项目负责人手动 Approve / 合并**；实现者不得自行合并 PR；合并被拒或异常由 Mika / 首领 / 运维处理，项目负责人保留最终干预权。
- **合并前先 Resolve 审查对话（FOMA-19）**：ruleset `protect-main` 开启 `required_review_thread_resolution: true`（Require conversation resolution before merging）。审查结论「通过」后仍须先 Resolve 该 PR 上所有未解决的 review 对话线程（GitHub 页面 **Resolve conversation**，或 `gh api graphql` 的 `resolveReviewThread` mutation），否则 `gh pr merge <PR号> --squash --auto` 会被 GitHub 以 `base branch policy prohibits the merge` 拦住。仅可 resolve 已修复且复审已确认的旧线程；仍属未解决阻塞 / 待作者回应的线程不得由机器人自行 resolve，应先退回或提示作者处理。
- **GitHub 侧配置（2027-01-01 实测，Mika 已执行）**：`main` 启用 ruleset `protect-main`（id `31037758`，enforcement `active`，目标 `refs/heads/main`）：禁止删除 / 强推、必需 PR、必需检查 `lint` / `format` / `typecheck` / `test` / `build` / `check-title`、要求对话解决、线性历史、仅允许 Squash merge（`allowed_merge_methods: ["squash"]`）、**`Required approvals: 0`**、无 bypass；仓库设置 `allow_squash_merge: true`、`allow_merge_commit: false`、`allow_rebase_merge: false`、`allow_auto_merge: true`、`delete_branch_on_merge: true`。审查机器人的 GitHub review 仍因同一 `multica-ai` 身份限制为 `COMMENT`（不能 `APPROVE`，见 0.2；`Required approvals: 0` 下不影响自动合并）。
- **合并方式（定稿）**：仅允许 **Squash merge**——PR 标题 `FOMA-<编号>: <摘要>` 成为 `main` 上的最终提交标题，一个 PR 一条线性提交；关闭 Merge commit 与 Rebase merge；开启 Require linear history 与合并后自动删除源分支。
- **必需检查（定稿）**：`lint`、`format`、`typecheck`、`test`、`build`、`check-title`。与 FOMA-10 基线相比**新增 `format`**（对应根脚本 `pnpm format:check`）。若后续改名 job，同步更新本文件与 `docs/ci/README.md`。
- **PR 合入条件（全部满足才可合并 / 自动合并）**：CI 全绿（上述必需检查全部通过） + 审查摘要含四项质量检查结果且全部通过（或运维书面豁免并写明原因） + 审查者无未解决阻塞意见 + 对话全部解决 + 测试与质量验收记录 + issue 验收标准逐条勾选（+ 高风险路径已由架构师 / 服务端与数据人工复核）。

## 0.1 仓库配置操作清单（改前 / 改后；2027-01-01 已配置）

以下为 **2027-01-01 配置前实测**与 **FOMA-19 起生效的终态**。GitHub 侧配置已由 Mika 于 2027-01-01 执行；FOMA-19 只读核对结果：ruleset `protect-main`（id `31037758`）`enforcement: active`、目标 `refs/heads/main`，`required_approving_review_count: 0`、`required_review_thread_resolution: true`、`allowed_merge_methods: ["squash"]`，`required_linear_history` / `non_fast_forward` / `deletion` 均开启，必需检查 `lint`、`format`、`typecheck`、`test`、`build`、`check-title`；仓库设置 `allow_squash_merge: true`、`allow_merge_commit: false`、`allow_rebase_merge: false`、`allow_auto_merge: true`、`delete_branch_on_merge: true`（仓库为公开仓库，可使用 Rulesets / 分支保护）。

| # | 设置项 | 改前（配置前实测） | 改后（已配置 / 生效，2027-01-01） | 操作位置 |
|---|---|---|---|---|
| 1 | `main` 分支保护 | **未启用**（`GET branches/main/protection` 返回 404；rulesets 为空） | **已启用 Ruleset `protect-main`**（id `31037758`，enforcement `active`，目标 `refs/heads/main`；经典分支保护仍为 `Branch not protected`，以 ruleset 为准） | Settings → Rules → Rulesets |
| 2 | 禁止直接推送 | 无 | 已开启 Require a pull request before merging | Ruleset / Branch protection |
| 3 | 必需审批数 | 无 | **`0`**（`required_approving_review_count: 0`；采用 `Required approvals: 0` + auto-merge，不再需要负责人 Approve；机器人审查以 `COMMENT` review 记录结论，见 0.2） | Ruleset → Required approvals |
| 4 | 必需状态检查 | 无 | 已添加 `lint`、`format`、`typecheck`、`test`、`build`、`check-title`（**较旧版文档新增 `format`**） | Ruleset → Require status checks |
| 5 | 新提交撤销旧审批 | 无 | 已开启 Dismiss stale pull request approvals（`dismiss_stale_reviews_on_push: true`） | Ruleset |
| 6 | 处理完所有对话 | 无 | 已开启 Require conversation resolution before merging（`required_review_thread_resolution: true`） | Ruleset |
| 7 | 线性历史 | 无 | 已开启 Require linear history（`required_linear_history`） | Ruleset |
| 8 | 禁止强推 / 禁止删除 | 无 | 已开启 Block force pushes（`non_fast_forward`）、Restrict deletions（`deletion`） | Ruleset |
| 9 | 允许 Squash merge | 允许（默认开启） | **已开启并作为唯一方式**（`allow_squash_merge: true`，ruleset `allowed_merge_methods: ["squash"]`）；Squash commit 默认标题选 PR title（使 `FOMA-<编号>: 摘要` 成为 `main` 提交标题） | Settings → General → Pull Requests |
| 10 | 允许 Merge commit | 允许（默认开启） | **已关闭**（`allow_merge_commit: false`） | 同上 |
| 11 | 允许 Rebase merge | 允许（默认开启） | **已关闭**（`allow_rebase_merge: false`） | 同上 |
| 12 | Allow auto-merge | 关闭（默认） | **已开启**（`allow_auto_merge: true`；供代码审查机器人执行 `gh pr merge <PR号> --squash --auto`） | 同上 |
| 13 | 合并后自动删除源分支 | 关闭（默认） | **已开启**（`delete_branch_on_merge: true`；Automatically delete head branches） | 同上 |
| 14 | 必需检查 `format` 可被搜到 | — | 已出现在检查记录并已加入规则集（脚手架就绪前为 skipped） | Ruleset → Add checks |
| 15 | bot Approve 是否计入必需审批 | **不计入（2027-01-01 实测）**：机器人以同一 `multica-ai` 身份对 PR #9 提交 `APPROVE` 被 GitHub 拒绝（`Review Can not approve your own pull request`），改以 `COMMENT` review 记录结论（见 0.2） | **已实测不计入**；据此采用 **`Required approvals: 0` + auto-merge**：审查通过且必需检查全绿、对话已解决后由机器人自动 Squash 合并，不再需要负责人以本人账号 Approve | 已在首个 PR（FOMA-15 / PR #9）验证 |

### 0.2 关于「代码审查机器人 Approve 是否满足必需审批」的实测项与自动合并口径

- 负责人已授予代码审查机器人 GitHub `APPROVE` / `REQUEST_CHANGES` / `COMMENT` 权限，方案 B 下由机器人作为 `in_review` 审查者。
- **实测结论（2027-01-01，FOMA-15 / PR #9——首个由代码审查机器人审查的 PR）：bot 无法以同一身份提交 `APPROVE`，按「不计入」处理。**
  - 记录位置：issue FOMA-15；PR #9 https://github.com/HuayanZhong/course-handout-qa-eval/pull/9（review `6583425788`，2027-01-01T12:52:47Z，`COMMENTED`；PR 于 2027-01-01T12:56:46Z 由项目负责人以 **Merge commit** 合并（`6009f62`，父提交 `51a6cbb` + `972620d`，非定稿的 Squash merge），见下条）；FOMA-15 审查摘要评论 `01a2d14e-ba00-779d-b8cd-4573561be47c`。
  - 现象与原因：机器人对 PR #9 提交 `APPROVE` 被 GitHub 拒绝，报错 `Review Can not approve your own pull request`——该 PR 与审查均由同一 `multica-ai` GitHub 身份提交，同一身份不能自审自批；机器人改以 `COMMENT` review 记录通过结论（PR #9 现存 3 条 review 均为 `COMMENTED`，无 `APPROVE`）。
  - 记录一致性说明：机器人 2027-01-01T12:52:07Z 在 FOMA-15 的审查摘要中写「已提交 GitHub APPROVE review」，与 PR 实际状态不符；以 PR 侧 `COMMENT` review（12:52:47Z，正文含原因说明）及本条为准。
  - PR #9 合并时点与方式（历史）：PR #9 于 2027-01-01T12:56:46Z 由项目负责人合并，**实际为 Merge commit**（`6009f62` 有 `51a6cbb`、`972620d` 两个父提交，提交信息 `Merge pull request #9 from HuayanZhong/docs/FOMA-15-tech-stack-sync`），**不符合 §0「合并方式统一为 Squash merge（线性历史）」的定稿口径**；当时仓库未强制 Squash-only。FOMA-19 起 ruleset `protect-main` 已限定 `allowed_merge_methods: ["squash"]` 并开启 Require linear history，后续合入均为线性 Squash 提交。未及在合并前修改 PR #9 正文；PR 正文「影响范围与边界声明」中「是否涉及高风险路径…：否」已由 FOMA-18 勘误为「是（`.github/workflows/ci.yml` CI 配置：`detect` 的 Node 缺省回退值 22 → 26，已由架构师 2027-01-01T12:50:58Z 复核签字）」（合并后编辑生效；是否保留由项目负责人决定）。
- **采用口径（FOMA-19，2027-01-01 定稿）：`Required approvals: 0` + auto-merge，审查通过后由代码审查机器人自动 Squash 合并。**
  - 项目负责人指示不再手动 Approve / 合并；Mika 已执行 GitHub 配置：ruleset `protect-main` 采用 `required_approving_review_count: 0`，仓库开启 auto-merge、仅允许 Squash merge（见 §0.1 与 §四）。
  - 机器人审查结论以 GitHub `COMMENT` review（行内意见 + 通过 / 退回结论）+ issue「审查摘要」双落点为准，不以 GitHub `APPROVE` 为通过前提；`Required approvals: 0` 下 `COMMENT` review 不影响自动合并。
  - 合并执行：审查通过后，由代码审查机器人执行 `gh pr merge <PR号> --squash --auto`：已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过后合并（合并前提是必需检查全部通过且所有审查对话已解决）；实现者不得自行合并 PR；合并被拒或异常由 Mika / 首领 / 运维处理，项目负责人保留最终干预权。
  - 独立身份方案：未采用（GitHub 无法通过 API 新建 GitHub App / 机器账号，需在网页手工创建并配置权限 / 私钥）；机器人 GitHub review 仍为 `COMMENT`。如后续需要机器人提交 `APPROVE`，由项目负责人决定后另派落地并回写本节。
  - 历史口径变更：FOMA-18 曾按「不计入」预案拟定「保持 `Required approvals: 1` + 项目负责人本人账号 Approve 后手动合并」；该口径已由 FOMA-19 的 `Required approvals: 0` + 自动合并取代（旧 `v1.1` / `v1.2` 记录保留在 §八 作为历史）。
- **自动合并试运行记录（FOMA-19；2027-01-01 首次实际试运行成功）**：
  - PR #10（FOMA-18，`docs/FOMA-18-bot-approve-record`）：ruleset `protect-main` 生效后首个合入的 PR，于 2027-01-01T14:21:15Z 由 `multica-ai[bot]` 以 **Squash commit** `bdee967`（单父提交 `6009f62`，提交标题 `FOMA-18: 回写审查机器人 APPROVE 试运行实测结论并同步审批口径 (#10)`）合入，源分支已于 14:21:17Z 自动删除（`head_ref_deleted`）。该 PR 属旧 instructions 下由运维手动补合，**不是** `gh pr merge <PR号> --squash --auto` 自动合并试运行；其经验：ruleset 开启 `required_review_thread_resolution: true`，审查通过后仍须先 Resolve 所有未解决 review 对话线程，否则 `gh pr merge <PR号> --squash --auto` 会被 GitHub 以 `base branch policy prohibits the merge` 拦住。
  - 试运行对象：FOMA-19 本轮审查通过的运维 PR #13 与文档与论文 PR #11；**先通过审查并合入者即试运行对象**——实际 PR #13 先合入，PR #11 随后，两者均自动 Squash 合并成功。
  - PR #13（FOMA-19: 同步自动合并策略与分支保护 / 审查文档口径，分支 `docs/FOMA-19-auto-merge-policy`）：2027-01-01T14:44:19Z 代码审查机器人提交 `COMMENT` review 通过结论（head `afcb5785`，review 对话线程 0 条、无未解决线程）；机器人执行 `gh pr merge <PR号> --squash --auto` 于 2027-01-01T14:44:34Z 自动 **Squash 合并**，commit `bba4d0dd`（`bba4d0ddb34400a4cc75c32d2e7922aef0f75914`），合并执行者 `multica-ai[bot]`，无报错，源分支已自动删除；**首次自动 Squash 合并试运行成功**。
  - PR #11（FOMA-19: 同步审查清单与审查摘要模板到机器人自动 Squash 合并口径，分支 `agent/agent/684d0da3b2a3`）：2027-01-01T14:44:21Z 代码审查机器人提交 `COMMENT` review 通过结论（head `0bc18c40`，review 对话线程 0 条、无未解决线程）；机器人自动 **Squash 合并**，时间 2027-01-01T14:44:51Z，commit `a6cf7afe`（`a6cf7afe92a3221eade8ff4c6a069ff86c2e15db`），合并执行者 `multica-ai[bot]`，无报错，源分支已自动删除。
  - 结论：`Required approvals: 0` + ruleset `protect-main` 下，代码审查机器人审查通过 →（确认无未解决 review 对话线程）→ `gh pr merge <PR号> --squash --auto` 可自动完成 Squash 合并，无需项目负责人 Approve / 手动合并；两 PR 合入前 review 对话线程均为 0 条，未触发 `base branch policy prohibits the merge`。

## 一、推荐规则清单

| 规则 | 建议值 | 说明 |
|---|---|---|
| 目标分支 | `main`（默认分支） | 只保护主分支；开发分支不设限 |
| 禁止直接推送 | 开启（Require a pull request before merging） | 所有改动经 PR 进入 `main` |
| 必需审批数 | `0` | 2027-01-01 FOMA-19 起采用 `Required approvals: 0`；默认审查者为代码审查机器人（`in_review` handler），Mika 兜底；bot 无法以同一 `multica-ai` 身份 Approve（实测不计入，见 0.2），审查结论以 `COMMENT` review + 审查摘要为准；审查通过后由机器人执行 `gh pr merge <PR号> --squash --auto` 自动 Squash 合并（已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过；合并前提是必需检查全绿、对话已解决） |
| 新提交后撤销旧审批 | 开启（Dismiss stale pull request approvals when new commits are pushed） | 修改后需重新审查（审查结论以最新 head SHA 为准） |
| 处理完所有对话 | 开启（Require conversation resolution before merging） | 审查意见需逐条解决，未解决时禁止合并 / 自动合并 |
| 必需状态检查（Status checks） | `lint`、`format`、`typecheck`、`test`、`build`、`check-title` | 来自 `CI` 与 `PR Title` 工作流；`detect` 无需设为必需 |
| 分支必须基于最新 `main` | 可选（Require branches to be up to date before merging） | 开启更严格；团队初期可不勾，待 CI 稳定后再开 |
| 禁止强制推送 | 开启（Block force pushes） | 保护历史 |
| 禁止删除分支 | 开启（Restrict deletions） | 防止误删 `main` |
| 线性历史 | 开启（Require linear history） | 与「仅 Squash merge」配套，合并方式定稿见第四节 |
| 绕过名单（Bypass list） | 建议留空 | 留空即管理员也受规则约束；如确需紧急绕过，可仅加入仓库所有者 |
| 审查者代码所有者 | 可选（Require review from Code Owners） | 需要先入库 `.github/CODEOWNERS`（见第五节） |

> 正常审查流程（双落点）：review bot 在 GitHub PR 提交行内意见并以 `COMMENT` review 记录通过 / 退回结论（因与 PR 同为 `multica-ai` 身份，GitHub 拒绝 `APPROVE`，见 0.2；`Required approvals: 0` 下不影响自动合并），同时在 issue 评论输出「审查摘要」（固定字段含「代码质量检查：lint / format / type-checks / tests —— 通过 / 失败及失败项（来源）」）；工作流路由：通过 → 代码审查机器人执行 `gh pr merge <PR号> --squash --auto` 自动 Squash 合并（已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过；合并前提是必需检查全绿、对话已解决），issue → `done`；退回 → `in_progress`（交回小队由首领重派）。

## 二、操作路径 A：Rulesets（推荐，GitHub 当前主推方式）

1. 打开仓库主页 → 顶部 **Settings**（设置）。
2. 左侧 **Rules** → **Rulesets**（规则集）→ 点击 **New ruleset** → **New branch ruleset**。
3. 基本信息：
   - **Ruleset Name**：`protect-main`
   - **Enforcement status**：`Active`（启用）
   - **Bypass list**：留空（如确需，点击 Add bypass 仅加 Repository admin）
4. **Target branches** → Add target → **Include default branch**（确认是 `main`；也可选 Include by pattern 填 `main`）。
5. 勾选以下 **Branch rules**：
   - [x] **Restrict deletions**
   - [x] **Block force pushes**
   - [x] **Require linear history**（与 Squash-only 合并方式配套）
   - [x] **Require a pull request before merging**
     - Required approvals：`0`（2027-01-01 FOMA-19 起采用；见 §0.2）
     - [x] Dismiss stale pull request approvals when new commits are pushed
     - [x] Require conversation resolution before merging
     - [ ] Require review from Code Owners（仅在入库 CODEOWNERS 后勾选）
   - [x] **Require status checks to pass**
     - 点击 **Add checks**，搜索并添加：`lint`、`format`、`typecheck`、`test`、`build`、`check-title`
     > 这些检查名要等对应工作流在仓库里至少运行过一次后才会出现在搜索列表中。首次配置前先让任意一个 PR 触发一次 `CI` 与 `PR Title` 工作流（可直接打开一个测试 PR 或重跑 Actions）。`format` 是 FOMA-13 新增的 job，需先合并 `ci.yml` 的 format 检查并触发一次运行后才可添加；若暂时搜不到，先添加其余五项，待 `format` 运行过一次后回到本规则集补加。
     - [ ] Require branches to be up to date before merging（可选，建议稳定后再开）
6. 点击 **Create** 保存。

### 状态检查名称说明

- `CI` 工作流的 job 名：`lint`、`format`、`typecheck`、`test`、`build`（另有 `detect`，无需设为必需）。
  - `lint` → 根脚本 `pnpm lint`；
  - `format` → 根脚本 `pnpm format:check`（修复命令 `pnpm format`）；
  - `typecheck` → 根脚本 `pnpm typecheck`；
  - `test` → 根脚本 `pnpm test`；
  - `build` → 根脚本 `pnpm build`。
- `PR Title` 工作流的 job 名：`check-title`。
- 当前脚手架未入库时，`lint / format / typecheck / test / build` 会显示 `skipped`；GitHub 将跳过的必需检查视为通过，不会阻塞文档与基建类 PR。脚手架 PR 合并后，五项会自动变为真实检查结果。**不要添加占位 `package.json`**（会让 `detect` 误判脚手架就绪并导致五项检查失败）。
- 如果后续改名 job，需要同步更新规则集中的检查项、`docs/ci/README.md` 与 `CONTRIBUTING.md`。

## 三、操作路径 B：经典 Branch protection rule（旧界面 / 备用）

如果仓库界面没有 **Rules → Rulesets**（例如部分私有仓库套餐限制），使用经典规则：

1. 仓库 **Settings** → 左侧 **Branches**。
2. **Branch protection rules** → **Add branch protection rule**。
3. **Branch name pattern**：`main`。
4. 勾选：
   - [x] Require a pull request before merging
     - Required approvals → `0`（FOMA-19 起；见 §0.2）：**经典分支保护可能无法将审批数设为 `0`**（勾选 Require approvals 后最少为 1）；此时保留 Require a pull request before merging、**不勾选 Require approvals**（等效 `Required approvals: 0`），或改用路径 A 的 Rulesets（明确支持 `0`）
     - [x] Dismiss stale pull request approvals when new commits are pushed
     - [x] Require conversation resolution before merging
   - [x] Require status checks to pass before merging
     - 搜索添加 `lint`、`format`、`typecheck`、`test`、`build`、`check-title`
     - [ ] Require branches to be up to date before merging（可选）
   - [x] Require linear history
   - [x] Block force pushes
   - [x] Restrict deletions（如界面列为 ruleset 选项则在对应的 Ruleset 中开启）
5. **Create** 保存。

## 四、PR 合并方式与仓库设置（2027-01-01 已配置，FOMA-19 定稿）

路径：仓库 **Settings** → **General** → **Pull Requests**。

| 设置项 | 改前（配置前实测） | 改后（已配置 / 生效，2027-01-01） |
|---|---|---|
| Allow squash merging | 开启 | **已开启（唯一允许的合并方式）**（`allow_squash_merge: true`）；Squash commit 默认标题选择 **Pull request title**（使 PR 标题 `FOMA-<编号>: 摘要` 成为 `main` 上最终提交标题），默认描述可选 Pull request title and description |
| Allow merge commits | 开启 | **已关闭**（`allow_merge_commit: false`） |
| Allow rebase merging | 开启 | **已关闭**（`allow_rebase_merge: false`） |
| Allow auto-merge | 关闭 | **已开启**（`allow_auto_merge: true`；代码审查机器人执行 `gh pr merge <PR号> --squash --auto`，未全绿时等待检查通过后自动合并） |
| Automatically delete head branches | 关闭 | **已开启**（`delete_branch_on_merge: true`，合并后删除源分支） |

定稿理由：

- PR 标题 `FOMA-<编号>: <摘要>` 成为 `main` 上最终提交标题，一个 PR 对应一条线性提交，`main` 历史可直接追溯到 issue 与 PR。
- 分支内的 Conventional Commits 在 squash 时合并为一条，不再单独进入 `main` 历史；避免 merge commit 与 rebase 多提交混用导致追溯困难。
- 线性历史 + 禁止强推 + 禁止直接推送组合后，`main` 历史不可改写且每次变更都有对应 PR 审查记录。
- 自动合并执行者与边界（FOMA-19）：审查通过后由**代码审查机器人**执行 `gh pr merge <PR号> --squash --auto`——已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过后合并（合并前提是必需检查全部通过且对话已解决）；**实现者不得自行合并 PR**；不再需要项目负责人手动 Approve / 合并；合并被拒或异常由 Mika / 首领 / 运维处理，项目负责人保留最终干预权。
- 对话解决前置（FOMA-19）：ruleset `protect-main` 开启 `required_review_thread_resolution: true`。代码审查机器人执行 `gh pr merge <PR号> --squash --auto` 前须确认该 PR 无未解决 review 对话线程；审查通过后仍须先 Resolve 所有未解决线程（GitHub 页面 **Resolve conversation** 或 GraphQL `resolveReviewThread` mutation），否则合并会被 GitHub 以 `base branch policy prohibits the merge` 拦住。已修复且复审确认的旧线程由机器人 resolve；仍属未解决阻塞 / 待作者回应的线程不得自行 resolve，先退回或提示作者处理。

## 五、可选：CODEOWNERS

若希望 PR 自动请求审查者，可在确认 GitHub 用户名后新增 `.github/CODEOWNERS`，例如：

```text
# 需要仓库管理员确认真实账号后启用
*       @<仓库维护者账号>
```

未确认账号前不要写入猜测的用户名；配置后在 Rulesets / Branch protection 中勾选 **Require review from Code Owners**。

## 六、套餐限制说明

- 私有仓库使用分支保护 / Rulesets 通常需要 GitHub Pro（个人账号）或 Team / Enterprise，或所在组织套餐支持；公开仓库免费可用。
- 当前仓库（2027-01-01 实测）为**公开仓库**，可直接使用 Rulesets / 分支保护；如果负责人后续将仓库改为私有，且账号套餐不支持，可选方案是（1）升级套餐；（2）保持公开（注意只公开允许公开的内容）；（3）暂以「PR 模板 + `PR Title` 检查 + `CI` 检查 + 审查机器人 / Mika 审查约定」作为流程约束，待套餐可用后补配分支保护。该决策由项目负责人 / 管理员确认。

## 七、配置完成后的验证

1. 打开一个测试 PR（或本仓库任意 PR），确认 `CI / detect`、`lint`、`format`、`typecheck`、`test`、`build` 与 `PR Title / check-title` 运行情况符合预期；脚手架未就绪时 `lint / format / typecheck / test / build` 为 skipped 且工作流绿色。
2. 确认合并按钮在必需检查通过、对话全部解决前处于禁用状态；确认仅出现 **Squash and merge** 一种合并按钮（Merge commit / Rebase 选项消失）；确认 ruleset `protect-main` 采用 `Required approvals: 0`（无需负责人 Approve）且仓库已开启 auto-merge。
3. 尝试在本地对 `main` 执行 `git push --force`（或直接推送提交），应被远端拒绝。
4. 在 PR 上追加提交，确认重新触发 CI；审查结论以最新 head SHA 为准，旧审批 / 旧 review 不替代新提交的复审。
5. 在 PR 中留下一条未解决的审查对话，确认「Merge」被禁用（`required_review_thread_resolution: true`）；Resolve 该线程后合并 / auto-merge 才可继续。未 resolve 即执行 `gh pr merge <PR号> --squash --auto` 时，预期被 GitHub 以 `base branch policy prohibits the merge` 拒绝。
6. 配置核对（2027-01-01 FOMA-19 已完成）：ruleset `protect-main`（id `31037758`）启用、必需检查六项、仅 Squash、线性历史、`Required approvals: 0`、要求对话解决（`required_review_thread_resolution: true`）、仓库开启 auto-merge（见 §0.1）；bot Approve 实测见 §0.2。
7. 自动合并试运行（2027-01-01 已完成，首次实际试运行成功）：PR #10 为 ruleset 生效后首个经 Squash 合入的 PR（`multica-ai[bot]`，`bdee967`），但属旧 instructions 下运维手动补合，不计为自动合并试运行。实际试运行对象为 FOMA-19 本轮审查通过的 PR #13（运维）与 PR #11（文档与论文）——先通过审查并合入者即试运行对象：PR #13 于 2027-01-01T14:44:34Z 自动 Squash 合并（`bba4d0dd`），PR #11 于 2027-01-01T14:44:51Z 自动 Squash 合并（`a6cf7afe`）；两 PR 合入前 review 对话线程均为 0 条、合并执行者均为 `multica-ai[bot]`、无报错、源分支均自动删除。明细与结论见 §0.2 与 §八 v1.4。

## 八、变更记录

> FOMA-18 要求「在 §9 变更记录登记」；本文件原无变更记录节（正文至 §七），故新增本节作为本文件的变更记录，后续修改均在此登记（`docs/review-checklist.md` §9 变更记录属文档与论文维护，不在本文件范围）。

| 版本 | 日期 | 变更 | 依据 |
|---|---|---|---|
| v1.0 | 2027-01-01 | 初版：流程与定稿结论、负责人 / Mika 操作清单（§0.1）、bot Approve 实测项（§0.2）、Rulesets / 经典规则路径、合并方式、CODEOWNERS、套餐说明、验证步骤 | FOMA-13 / FOMA-10 |
| v1.1 | 2027-01-01 | 回写 bot Approve 实测结论：PR #9 上机器人以同一 `multica-ai` 身份提交 `APPROVE` 被拒（`Review Can not approve your own pull request`），结论「不计入」；更新 §0.1 第 3、15 行，§0.2 实测结论 / 记录位置 / 采用口径（项目负责人本人账号 Approve、独立身份方案待定）/ 记录一致性说明 / PR #9 合并时点，§一 审批说明，§七 第 6 项；评审口径同步到 `CONTRIBUTING.md` §1 与 `docs/ci/README.md` | FOMA-18；FOMA-15；PR #9 review `6583425788`（2027-01-01T12:52:47Z）；PR #9 合并 `6009f62`（2027-01-01T12:56:46Z） |
| v1.2 | 2027-01-01 | 按审查阻塞项 1 更正：PR #9 合并提交 `6009f62` 实为 **Merge commit**（父提交 `51a6cbb`、`972620d`，提交信息 `Merge pull request #9 from HuayanZhong/docs/FOMA-15-tech-stack-sync`），非 Squash merge，与 §0 定稿口径不符；§0.2「记录位置」与「PR #9 合并时点与方式」如实改写，补充当前未强制 Squash-only 的说明与按 §0.1 第 7、9、10、11 项落实的建议；v1.1 变更记录同步；同时修正 PR #10 正文中的相关表述 | FOMA-18 审查摘要评论 `01a2d18c-2461-7c25-b775-c26f44ca6e27`（2027-01-01T13:57:16Z）；PR #10 review `6583744916`；PR #9 `6009f62` |
| v1.3 | 2027-01-01 | 同步自动合并策略（FOMA-19）：§0 合并流程改为「审查通过且必需检查全绿、对话已解决后由代码审查机器人执行 `gh pr merge <PR号> --squash --auto` 自动 Squash 合并」，不再需要项目负责人手动 Approve / 合并；新增「合并前先 Resolve 审查对话」要求（ruleset `required_review_thread_resolution: true`，未 resolve 时 `gh pr merge --squash --auto` 被 `base branch policy prohibits the merge` 拦住）；§0.1 改前 / 改后更新为 2027-01-01 已配置实测（ruleset `protect-main` id `31037758`，`Required approvals: 0`、六项必需检查、仅 Squash、线性历史、auto-merge 开、自动删源分支）；§0.2 采用口径由「`Required approvals: 1` + 负责人 Approve / 手动合并」改为「`Required approvals: 0` + auto-merge + 机器人自动 Squash 合并」，保留 PR #9 bot Approve 实测与 Merge commit 历史记录，新增自动合并试运行记录（PR #10 为旧 instructions 下运维手动补合的 Squash 提交 `bdee967`，非自动合并试运行；实际试运行以本轮下一个审查通过的 PR 为准）；§一、§二 路径 A、§三 路径 B 必需审批数改为 `0`，§四合并设置、执行者与对话解决前置、§七验证步骤（含 resolve-thread 实测）同步（取代 v1.1 / v1.2 中「保持 `Required approvals: 1` + 负责人手动 Approve / 合并」口径）；同步 `CONTRIBUTING.md`、`docs/ci/README.md`、`README.md` 与 PR 模板 | FOMA-19；项目负责人指示与 Mika 2027-01-01 GitHub 配置（ruleset `protect-main`、仓库设置）；首领 FOMA-19 评论 `01a2d19e-98f3-73f9-a1cb-ab27b67e4459` 及后续 resolve-thread 指示；PR #10 合并事件（`multica-ai[bot]`，2027-01-01T14:21:15Z，`bdee967`） |
| v1.4 | 2027-01-01 | 回写自动 Squash 合并试运行实测结论并修 PR #13 审查遗留小项：§0.2 更新「自动合并试运行记录」——FOMA-19 本轮审查通过的 PR #13（`docs/FOMA-19-auto-merge-policy`，2027-01-01T14:44:19Z `COMMENT` review 通过，2027-01-01T14:44:34Z 自动 Squash 合并，commit `bba4d0dd`，合并执行者 `multica-ai[bot]`）先通过审查并合入，为首个试运行对象；PR #11（`agent/agent/684d0da3b2a3`，2027-01-01T14:44:21Z `COMMENT` review 通过，2027-01-01T14:44:51Z 自动 Squash 合并，commit `a6cf7afe`，合并执行者 `multica-ai[bot]`）随后自动合并；两 PR 合入前 review 对话线程均为 0 条、无报错、源分支均自动删除，首次试运行成功；调整 §0.2 层级（「记录一致性说明」「PR #9 合并时点与方式（历史）」归回「实测结论」子项，不再挂在「采用口径（FOMA-19）」下）；§0.1 第 14 行 `format` 表述改为「已出现在检查记录并已加入规则集（脚手架就绪前为 skipped）」；§0、§0.2、§四、§七 与 `CONTRIBUTING.md`、`docs/ci/README.md`、`README.md` 统一为「审查通过后执行 `gh pr merge <PR号> --squash --auto`：已全绿立即合并，未全绿开启 auto-merge 等待必需检查通过」；§三路径 B 注明经典分支保护可能无法将 `Required approvals` 设为 `0`（保留 Require a pull request 且不勾 Require approvals，或改用 Rulesets）；§七 与 v1.3「实测试运行」笔误改为「实际试运行」 | FOMA-20；PR #13 审查遗留 Should-fix / Nit（review `PRR_kwDOWp9q2M8AAAABiHAdDg`，2027-01-01T14:44:19Z）；FOMA-19 审查摘要评论 `01a2d1b6-b3da-7211-8737-b335fe73d5fc`；PR #13 合并（`bba4d0dd`，2027-01-01T14:44:34Z）；PR #11 合并（`a6cf7afe`，2027-01-01T14:44:51Z） |
