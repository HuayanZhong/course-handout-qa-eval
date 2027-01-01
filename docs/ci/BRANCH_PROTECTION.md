# 分支保护与审查规则配置清单（管理员操作）

目标：`main` 分支只接受经由 PR、通过自动检查、经审查者审查（代码审查机器人；Mika 兜底）并由**项目负责人**手动合并的变更；禁止直接推送、强制推送和删除；合并方式统一为 **Squash merge**（线性历史）。

> 以下操作需要 **GitHub 仓库管理员权限**（仓库所有者 HuayanZhong 或具备 Admin 权限的成员），在 GitHub 网页完成；配置文件无法替代仓库设置。

## 0. 流程与定稿结论（2027-01-01，FOMA-13）

- **审查**：`in_review` 由**代码审查机器人**执行审查（核对 CI 与四项质量检查 lint / format / type-checks / tests 结果、PR 模板完整性、正确性 / 安全 / 简化检查、对照 issue 验收标准与项目约束，输出「审查摘要」）；**Mika 作为兜底**负责复审 / 异常与争议处理。
- **合并**：**由项目负责人决定并手动合并**；实现者与任何 agent（含代码审查机器人）不得自行合并。
- **合并方式（定稿）**：仅允许 **Squash merge**——PR 标题 `FOMA-<编号>: <摘要>` 成为 `main` 上的最终提交标题，一个 PR 一条线性提交；关闭 Merge commit 与 Rebase merge；开启 Require linear history 与合并后自动删除源分支。
- **必需检查（定稿）**：`lint`、`format`、`typecheck`、`test`、`build`、`check-title`。与 FOMA-10 基线相比**新增 `format`**（对应根脚本 `pnpm format:check`）。若后续改名 job，同步更新本文件与 `docs/ci/README.md`。
- **PR 合入条件（全部满足才可合并）**：CI 全绿（上述必需检查全部通过） + 审查摘要含四项质量检查结果且全部通过（或运维书面豁免并写明原因） + 审查者无未解决阻塞意见 + 对话全部解决 + 测试与质量验收记录 + issue 验收标准逐条勾选（+ 高风险路径已由架构师 / 服务端与数据人工复核）。

## 0.1 需负责人 / Mika 执行的操作清单（改前 / 改后）

以下为 **2027-01-01 实测**的仓库状态与建议终态（只读查询所得：`main` 未受保护、rulesets 为空；merge commit / rebase / squash 均允许，auto-merge 关闭，合并后不自动删分支；仓库当前为公开仓库，可使用 Rulesets / 分支保护）：

| # | 设置项 | 改前（实测） | 改后（定稿 / 建议） | 操作位置 |
|---|---|---|---|---|
| 1 | `main` 分支保护 | **未启用**（`GET branches/main/protection` 返回 404；rulesets 为空） | 启用 Ruleset `protect-main`（路径 A，推荐）或经典规则（路径 B） | Settings → Rules → Rulesets |
| 2 | 禁止直接推送 | 无 | 开启 Require a pull request before merging | Ruleset / Branch protection |
| 3 | 必需审批数 | 无 | `1`（审查者为代码审查机器人；见 0.2 关于 bot Approve 的实测项） | Ruleset → Required approvals |
| 4 | 必需状态检查 | 无 | `lint`、`format`、`typecheck`、`test`、`build`、`check-title`（**较旧版文档新增 `format`**） | Ruleset → Require status checks |
| 5 | 新提交撤销旧审批 | 无 | 开启 Dismiss stale pull request approvals | Ruleset |
| 6 | 处理完所有对话 | 无 | 开启 Require conversation resolution before merging | Ruleset |
| 7 | 线性历史 | 无 | 开启 Require linear history | Ruleset |
| 8 | 禁止强推 / 禁止删除 | 无 | 开启 Block force pushes、Restrict deletions | Ruleset |
| 9 | 允许 Squash merge | 允许（默认开启） | **保持开启并作为唯一方式**；Squash commit 默认标题选 PR title（使 `FOMA-<编号>: 摘要` 成为 `main` 提交标题） | Settings → General → Pull Requests |
| 10 | 允许 Merge commit | 允许（默认开启） | **关闭** | 同上 |
| 11 | 允许 Rebase merge | 允许（默认开启） | **关闭** | 同上 |
| 12 | Allow auto-merge | 关闭（默认） | 保持关闭（合并由项目负责人手动执行） | 同上 |
| 13 | 合并后自动删除源分支 | 关闭（默认） | **开启** Automatically delete head branches | 同上 |
| 14 | 必需检查 `format` 可被搜到 | — | 先让任意 PR 触发一次新版 `CI` 工作流（出现 `format` job 运行记录），再在规则集中添加 | Ruleset → Add checks |
| 15 | bot Approve 是否计入必需审批 | 未验证 | 首个机器人审查的 PR 上实测（见 0.2）；不计入时保持 `Required approvals: 1` 并由项目负责人在合并前以本人账号 Approve | 首个 PR 验证 |

### 0.2 关于「代码审查机器人 Approve 是否满足必需审批」的实测项

- 负责人已授予代码审查机器人 GitHub `APPROVE` / `REQUEST_CHANGES` / `COMMENT` 权限，方案 B 下由机器人作为 `in_review` 审查者。
- **注意**：GitHub 分支保护 / Rulesets 的 `Required approvals` 通常只计入拥有写权限的用户账号审批；GitHub App / bot 身份提交的 Approve 是否计入需实测。建议在首个由机器人审查的 PR 上确认：
  - 若计入：直接采用 `Required approvals: 1`，机器人通过即满足审批（项目负责人仍需手动点合并）。
  - 若不计入：保持 `Required approvals: 1`，由**项目负责人在合并前以本人 GitHub 账号提交 Approve 并手动合并**（与「合并由项目负责人决定」一致；Mika 兜底复审同样需可计入的审批账号）；如项目负责人明确接受 GitHub 层不做人工审批、仅靠 CI + 工作流审查摘要把关，再由管理员把 `Required approvals` 调整为 `0`（**默认不推荐**）。
- 该实测结果确定后，请负责人 / Mika 在本文件更新结论。

## 一、推荐规则清单

| 规则 | 建议值 | 说明 |
|---|---|---|
| 目标分支 | `main`（默认分支） | 只保护主分支；开发分支不设限 |
| 禁止直接推送 | 开启（Require a pull request before merging） | 所有改动经 PR 进入 `main` |
| 必需审批数 | 1 | 默认审查者为代码审查机器人（`in_review` handler），Mika 兜底；作者不能批准自己的 PR（GitHub 默认行为）；bot 审批计入问题见 0.2 |
| 新提交后撤销旧审批 | 开启（Dismiss stale pull request approvals when new commits are pushed） | 修改后需重新审查 |
| 处理完所有对话 | 开启（Require conversation resolution before merging） | 审查意见需逐条解决 |
| 必需状态检查（Status checks） | `lint`、`format`、`typecheck`、`test`、`build`、`check-title` | 来自 `CI` 与 `PR Title` 工作流；`detect` 无需设为必需 |
| 分支必须基于最新 `main` | 可选（Require branches to be up to date before merging） | 开启更严格；团队初期可不勾，待 CI 稳定后再开 |
| 禁止强制推送 | 开启（Block force pushes） | 保护历史 |
| 禁止删除分支 | 开启（Restrict deletions） | 防止误删 `main` |
| 线性历史 | 开启（Require linear history） | 与「仅 Squash merge」配套，合并方式定稿见第四节 |
| 绕过名单（Bypass list） | 建议留空 | 留空即管理员也受规则约束；如确需紧急绕过，可仅加入仓库所有者 |
| 审查者代码所有者 | 可选（Require review from Code Owners） | 需要先入库 `.github/CODEOWNERS`（见第五节） |

> 正常审查流程（双落点）：review bot 在 GitHub PR 提交行内意见与 Approve / Request changes，同时在 issue 评论输出「审查摘要」（固定字段含「代码质量检查：lint / format / type-checks / tests —— 通过 / 失败及失败项（来源）」）；工作流路由：通过 → `done`，退回 → `in_progress`（交回小队由首领重派）。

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
     - Required approvals：`1`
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
     - [x] Require approvals → `1`
     - [x] Dismiss stale pull request approvals when new commits are pushed
     - [x] Require conversation resolution before merging
   - [x] Require status checks to pass before merging
     - 搜索添加 `lint`、`format`、`typecheck`、`test`、`build`、`check-title`
     - [ ] Require branches to be up to date before merging（可选）
   - [x] Require linear history
   - [x] Block force pushes
   - [x] Restrict deletions（如界面列为 ruleset 选项则在对应的 Ruleset 中开启）
5. **Create** 保存。

## 四、PR 合并方式与仓库设置（同页顺带完成；合并方式已定稿）

路径：仓库 **Settings** → **General** → **Pull Requests**。

| 设置项 | 改前（实测） | 改后（定稿） |
|---|---|---|
| Allow squash merging | 开启 | **保持开启（唯一允许的合并方式）**；Squash commit 默认标题选择 **Pull request title**（使 PR 标题 `FOMA-<编号>: 摘要` 成为 `main` 上最终提交标题），默认描述可选 Pull request title and description |
| Allow merge commits | 开启 | **关闭** |
| Allow rebase merging | 开启 | **关闭** |
| Allow auto-merge | 关闭 | **保持关闭**（由项目负责人手动合并，任何 agent 不得自动合并） |
| Automatically delete head branches | 关闭 | **开启**（合并后删除源分支） |

定稿理由：

- PR 标题 `FOMA-<编号>: <摘要>` 成为 `main` 上最终提交标题，一个 PR 对应一条线性提交，`main` 历史可直接追溯到 issue 与 PR。
- 分支内的 Conventional Commits 在 squash 时合并为一条，不再单独进入 `main` 历史；避免 merge commit 与 rebase 多提交混用导致追溯困难。
- 线性历史 + 禁止强推 + 禁止直接推送组合后，`main` 历史不可改写且每次变更都有对应 PR 审查记录。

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
2. 确认合并按钮在必需检查通过、对话全部解决、审批满足前处于禁用状态；确认仅出现 **Squash and merge** 一种合并按钮（Merge commit / Rebase 选项消失）。
3. 尝试在本地对 `main` 执行 `git push --force`（或直接推送提交），应被远端拒绝。
4. 新增一个提交后确认旧审批被撤销、需重新审查。
5. 在 PR 中留下一条未解决的审查对话，确认「Merge」被禁用。
6. 在首个由代码审查机器人审查的 PR 上验证 0.2 的「bot Approve 是否计入必需审批」，并把结论回写到本节与 0.2。
