# 贡献与协作约定

适用对象：课程讲义问答与评估小队全体成员及项目负责人。目标是让每次改动可追溯（issue → 分支 → PR → 审查 → 合并）、可验证、可复现。

## 1. 工作流

1. 每个需求 / 缺陷对应一个 issue（编号形如 `FOMA-12`）。
2. 从最新 `main` 建分支完成改动，**不要直接向 `main` 推送**（`main` 受分支保护）。
3. 提交 PR，标题以 issue 编号开头；正文按 PR 模板填写改动说明、验证方式、影响范围与自查清单。
4. CI 自动运行 `lint`、`typecheck`、`test`、`build` 与 `PR Title` 检查，全部通过后由审查者（Mika）审查。
5. 审查通过后由负责人 / 发起人合并；**实现者不要自行合并 PR**。合并后删除源分支。

## 2. 分支命名

格式：`<type>/FOMA-<issue编号>-<简短英文或拼音slug>`。分支名必须包含 `FOMA-<编号>`，便于关联 issue 与通过 `PR Title` 检查。

| type | 用途 | 示例 |
|---|---|---|
| `feat` | 新功能 | `feat/FOMA-12-handout-parser` |
| `fix` | 缺陷修复 | `fix/FOMA-18-citation-offset` |
| `docs` | 文档 / 论文素材 | `docs/FOMA-21-readme-guide` |
| `test` | 测试补充 | `test/FOMA-30-eval-fixtures` |
| `ci` | CI 与工程基建 | `ci/FOMA-10-repo-ci-baseline` |
| `refactor` | 不改变行为的重构 | `refactor/FOMA-14-splitter-module` |
| `chore` | 依赖、配置等杂项 | `chore/FOMA-16-bump-deps` |

- 一个 issue 通常对应一个 PR；确需拆分时保证每个 PR 可独立合并与验证，并在描述里说明依赖关系。
- 完成或废弃后及时清理远端分支。

## 3. 提交信息（Conventional Commits）

格式：`<type>(<scope>): <摘要>`，必要时在正文写动机与影响，并在正文或页脚引用 issue：

```text
ci(FOMA-10): add CI workflow skeleton and branch protection docs

- CI auto-detects the monorepo scaffold via root package.json
- PR title check enforces FOMA-<n> reference

Refs: FOMA-10
```

- `type`：`feat` / `fix` / `docs` / `test` / `ci` / `refactor` / `chore` / `perf` / `build`。
- `scope` 建议：`desktop`（Electron 主进程 / 本地解析 / 缓存）、`web`（Next.js 渲染端）、`api`（NestJS 服务端）、`rag`（检索与问答）、`eval`（引用评估与评测）、`report`（可视化报告）、`ci`、`docs`。
- 摘要使用祈使句，说明「做了什么」；正文说明「为什么」和需要注意的影响。
- 合并方式推荐 Squash merge：PR 标题需同样符合 `FOMA-编号: 摘要`，它会成为 `main` 上的最终提交标题。

## 4. PR 规范

- 标题：`FOMA-<编号>: <一句话摘要>`（如 `FOMA-10: 仓库工程基建与 CI 流水线`）；至少保证分支名含 `FOMA-<编号>`。
- 正文：使用 `.github/pull_request_template.md`，如实填写「验证方式」，写明实际执行过的命令与结果；未执行的检查要注明原因。
- 保持 PR 聚焦：不夹带无关重构或依赖升级；依赖升级单独开 PR。
- 草稿：未完成时可用 Draft PR 提前获得反馈，就绪后再标记 Ready for review。
- 审查：回应每条评论；修改后重新触发 CI，必要时请审查者重新 Approve。对话需全部解决才能合并。
- 合并：由负责人 / 发起人执行，实现者不自行合并。

## 5. 提交前本地检查（脚手架就绪后）

```bash
# Node 版本见 .nvmrc（22）
pnpm install --frozen-lockfile   # 或 npm ci
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

以根目录脚本为准（详见 [`docs/ci/README.md`](docs/ci/README.md)）；脚手架落地前，文档 / CI 配置类改动至少自查 YAML 语法与 `PR Title` 规则。

## 6. 数据、密钥与隐私约束

- **密钥不入库、不进日志**：API Key、Supabase Key、服务角色 Key 等只放在本地系统凭据库或 GitHub Secrets / Supabase Vault；仓库只保留 `.env.example`（变量名与占位值）。禁止在截图中暴露密钥。
- **原始讲义默认不上传云端**：原始讲义与解析中间结果保存在本地工作区；按需同步 Supabase 的能力必须可关闭。不要将真实讲义、学生数据或未脱敏样本提交到仓库，测试样例使用合成或脱敏的小样本。
- **确定性环节与模型环节分离**：解析、切分、编号、定位、统计等确定性逻辑不要依赖模型输出；模型调用（查询改写、生成、支持度初判）有独立边界与可替换实现。
- **可复现**：同一评测集、同一配置下结果可重复；涉及切分预算、检索参数、提示词等变更时，说明版本与默认值，并避免悄悄改变默认行为。
- **日志脱敏**：日志中不打印完整讲义原文、密钥或个人信息。

## 7. 文档同步

- 影响使用方式、接口、配置或流程的改动，同步更新 `README.md`、相关 `docs/` 或 OpenSpec 计划。
- CI / 分支保护 / 环境的变更同步更新 `docs/ci/`。
