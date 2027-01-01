# 分支保护与审查规则配置清单（管理员操作）

目标：`main` 分支只接受经由 PR、通过自动检查并至少 1 人审查通过的变更；禁止直接推送、强制推送和删除。

> 以下操作需要 **GitHub 仓库管理员权限**（仓库所有者 HuayanZhong 或具备 Admin 权限的成员），在 GitHub 网页完成；配置文件无法替代仓库设置。

## 一、推荐规则清单

| 规则 | 建议值 | 说明 |
|---|---|---|
| 目标分支 | `main`（默认分支） | 只保护主分支；开发分支不设限 |
| 禁止直接推送 | 开启（Require a pull request before merging） | 所有改动经 PR 进入 `main` |
| 必需审批数 | 1 | 由审查者（Mika）Approve；作者不能批准自己的 PR（GitHub 默认行为） |
| 新提交后撤销旧审批 | 开启（Dismiss stale pull request approvals when new commits are pushed） | 修改后需重新审查 |
| 处理完所有对话 | 开启（Require conversation resolution before merging） | 审查意见需逐条解决 |
| 必需状态检查（Status checks） | `lint`、`typecheck`、`test`、`build`、`check-title` | 来自 `CI` 与 `PR Title` 工作流 |
| 分支必须基于最新 `main` | 可选（Require branches to be up to date before merging） | 开启更严格；团队初期可不勾，待 CI 稳定后再开 |
| 禁止强制推送 | 开启（Block force pushes） | 保护历史 |
| 禁止删除分支 | 开启（Restrict deletions） | 防止误删 `main` |
| 线性历史 | 可选（Require linear history） | 若只允许 Squash merge，建议开启 |
| 绕过名单（Bypass list） | 建议留空 | 留空即管理员也受规则约束；如确需紧急绕过，可仅加入仓库所有者 |
| 审查者代码所有者 | 可选（Require review from Code Owners） | 需要先入库 `.github/CODEOWNERS`（见第五节） |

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
   - [x] **Require linear history**（可选）
   - [x] **Require a pull request before merging**
     - Required approvals：`1`
     - [x] Dismiss stale pull request approvals when new commits are pushed
     - [x] Require conversation resolution before merging
     - [ ] Require review from Code Owners（仅在入库 CODEOWNERS 后勾选）
   - [x] **Require status checks to pass**
     - 点击 **Add checks**，搜索并添加：`lint`、`typecheck`、`test`、`build`、`check-title`
     > 这些检查名要等对应工作流在仓库里至少运行过一次后才会出现在搜索列表中。首次配置前先让任意一个 PR 触发一次 `CI` 与 `PR Title` 工作流（可直接打开一个测试 PR 或重跑 Actions）。
     - [ ] Require branches to be up to date before merging（可选，建议稳定后再开）
6. 点击 **Create** 保存。

### 状态检查名称说明

- `CI` 工作流的 job 名：`lint`、`typecheck`、`test`、`build`（另有 `detect`，无需设为必需）。
- `PR Title` 工作流的 job 名：`check-title`。
- 当前脚手架未入库时，`lint / typecheck / test / build` 会显示 `skipped`；GitHub 将跳过的必需检查视为通过，不会阻塞文档与基建类 PR。脚手架 PR 合并后，四项会自动变为真实检查结果。
- 如果后续改名 job，需要同步更新规则集中的检查项。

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
     - 搜索添加 `lint`、`typecheck`、`test`、`build`、`check-title`
     - [ ] Require branches to be up to date before merging（可选）
   - [x] Block force pushes
   - [x] Restrict deletions（如界面列为 ruleset 选项则在对应的 Ruleset 中开启）
5. **Create** 保存。

## 四、PR 合并方式与仓库设置（同页顺带完成）

路径：仓库 **Settings** → **General** → **Pull Requests**。

- [x] Allow squash merging（推荐，PR 标题即最终提交标题，自动带 `FOMA-编号`）
- [ ] Allow merge commits（可按需保留 / 关闭）
- [ ] Allow rebase merging（如启用线性历史可关闭）
- [x] Automatically delete head branches（合并后删除源分支）
- [ ] Allow auto-merge（可选；如启用，仍需人工审批）

## 五、可选：CODEOWNERS

若希望 PR 自动请求审查者，可在确认 GitHub 用户名后新增 `.github/CODEOWNERS`，例如：

```text
# 需要仓库管理员确认真实账号后启用
*       @<仓库维护者账号>
```

未确认账号前不要写入猜测的用户名；配置后在 Rulesets / Branch protection 中勾选 **Require review from Code Owners**。

## 六、套餐限制说明

- 私有仓库使用分支保护 / Rulesets 通常需要 GitHub Pro（个人账号）或 Team / Enterprise，或所在组织套餐支持；公开仓库免费可用。
- 如果当前仓库为私有且账号套餐不支持：可选方案是（1）升级套餐；（2）将仓库设为公开（注意只公开允许公开的内容）；（3）暂以「PR 模板 + `PR Title` 检查 + `CI` 检查 + Mika 审查约定」作为流程约束，待套餐可用后补配分支保护。该决策由项目负责人 / 管理员确认。

## 七、配置完成后的验证

1. 打开一个测试 PR（或本仓库任意 PR），确认合并按钮在获得审批且所有必需检查通过前处于禁用状态。
2. 尝试在本地对 `main` 执行 `git push --force`（或直接推送提交），应被远端拒绝。
3. 新增一个提交后确认旧审批被撤销、需重新 Approve。
4. 在 PR 中留下一条未解决的审查对话，确认「Merge」被禁用。
