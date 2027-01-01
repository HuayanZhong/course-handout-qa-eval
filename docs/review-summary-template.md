# 审查摘要模板（Review Summary Template）

> **用途**：统一代码审查机器人（`in_review` 终审）与人类审查者（Mika 兜底复审 / 项目负责人 / 领域负责人高风险复核）在 issue 与 PR 上输出审查结论的固定格式。配套规则见 [`docs/review-checklist.md`](review-checklist.md)。
>
> **状态**：v0.6（2027-01-01，FOMA-27）：同步细化工作流口径（11 状态 / handler 自动交接）——§1 新增规则 10 与 §3 模板前置核对行，写明进入 `in_review` 的前置（已通过「测试验收」`testing` 与「待验收」`to_verify` 并由首领移交）与作者自查口径（提交 PR 后、移到「测试验收」前用 Claude Code 内置 `simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review` 对本次 diff 自查，交付评论写明结果；无代码 diff 的纯文档 / 配置类 PR 可改为人工核对并写明「无代码 diff，未运行（skill 名），已人工核对」，同样视为已留痕；**简单任务例外**：按 `to_verify` handler 说明，简单任务可由首领直接从 `todo` / `in_progress` 推进到 `to_verify`（不经 `testing`），以首领待验收结论为准；`in_review` 的 `code-review --comment` 独立审查与作者自查不冲突）；退回统一为 `in_progress`（交首领重派原实现者）；v0.5（2027-01-01，FOMA-22）：处理 PR #11 审查遗留 Should-fix / Nit——§1 规则第 7 条、§2「下一步」字段、§3 模板占位与 §5 示例 A 补齐「仅可 resolve 已修复且复审确认的旧线程；未解决阻塞 / 待作者回应的线程不得自行 resolve，应退回或提示作者处理」；合并结果表述统一为「已执行 `gh pr merge <PR号> --squash --auto`：已合并 / 已启用 auto-merge 等待必需检查通过」；review 记录区分「通过 → `COMMENT`、退回 → `REQUEST_CHANGES`（不可用时回退 `COMMENT`）」；脚手架未就绪的文档 / CI / 配置类 PR 按 `review-checklist.md` §2 / §4.2 未运行口径放行并与「必需检查全绿」消歧；v0.4（2027-01-01，FOMA-19）：补充「合并前须先 resolve 未解决 review 对话线程」（ruleset `protect-main` 开启 Require conversation resolution，否则 `gh pr merge` 被 `base branch policy prohibits the merge` 拦住）并对齐 `COMMENT` review / `Required approvals: 0` 口径；v0.3（2027-01-01，FOMA-19）：合并口径同步为「审查通过且必需检查全绿、对话已解决后由代码审查机器人自动执行 `gh pr merge <PR号> --squash --auto` 完成 Squash 合并（未全绿时已开启 auto-merge 等待检查通过）」；v0.2（2027-01-01，FOMA-13）。固定字段与字段名按 FOMA-12 v2 §3.1「审查摘要模板（固定字段）」与 FOMA-13 分派写入；已对齐各栈 FOMA-13 评论中的审查摘要补充要求（服务端：契约变更改前 / 改后与影响方、数据库回滚或前向修复、列变量名不含值；客户端 / RAG：高风险路径签字项）；同步对象：代码审查机器人 instructions 与 workflow step instructions（智能体优化师）、Mika、小花颜、测试与质量、运维。
>
> **依据**：FOMA-12 最终设计方案 v2（`01a2d110-f63d-76a2-b9a0-5838e585e3fe`）§3.1 / §3.4、FOMA-13 分派（`01a2d125-7e11-7daa-b9f0-cdb1e8c3c621`）。
>
> **维护**：文档与论文（模板与校对）；机器人 instructions 中的字段表述须与本模板逐项对齐，变更时同步更新。

## 1. 使用规则

1. **标题前缀统一为「审查摘要」**：
   - 初审：`审查摘要｜FOMA-<编号> PR #<PR号> @<head SHA 前 7 位> — <通过|需修改>`
   - 复审：`审查摘要（复审）｜FOMA-<编号> PR #<PR号> @<新 head SHA 前 7 位> — <通过|需修改>`
   - 同一 PR 按 head SHA 去重，复审只需写明未阻塞项与更新后的四项质量检查结果，固定字段仍需齐全。
2. **双落点**：issue 评论（带「审查摘要」标题前缀，按触发线程 `--parent` 回复）+ GitHub PR 行内意见（高置信度约 ≤10 条 + 1 条汇总）。两处结论必须一致。
3. **固定字段必填**：第 2 节表格中的字段全部出现，缺项视为摘要不完整（不得放行通过）。
4. **四项质量检查**必须逐个写明 `lint / format / type-checks / tests` 的结果（通过 / 失败及失败项）与来源（`CI` / `本地复跑` / `触发重跑` / `书面豁免` / `CI（skipped）`）。
5. **失败项必须可定位**：带命令、失败用例或 `文件:行号`、错误摘要（脱敏后）；不得只写「测试失败」「lint 不通过」。
6. **不贴敏感原文**：不粘贴密钥、Token、完整讲义原文、原始日志全文；错误摘要须脱敏。
7. **自动合并口径**：结论为「通过」后，由代码审查机器人执行 `gh pr merge <PR号> --squash --auto`：必需检查已全绿、review 对话线程全部 resolve 时完成 Squash 合并；尚未全绿时已启用 auto-merge 等待必需检查通过（脚手架未就绪的文档 / CI / 配置类 PR 按 `review-checklist.md` §2 / §4.2 未运行口径放行，须在审查摘要写明「未运行（不适用：脚手架未就绪）」，不得写成「通过」）。合并前须先确认无未解决 review 对话线程（ruleset `protect-main` 开启 Require conversation resolution，存在未解决线程时 `gh pr merge` 会被 `base branch policy prohibits the merge` 拦住），须先 Resolve（GitHub 页面 Resolve conversation 或 `gh api graphql resolveReviewThread`）：**仅可 resolve 已修复且复审确认的旧线程；未解决阻塞 / 待作者回应的线程不得自行 resolve，应退回 `in_progress` 或提示作者处理**；因未解决线程被拒时先排查并 resolve 后重试。机器人在 GitHub 的 review：通过以 `COMMENT` 记录结论，退回以 `REQUEST_CHANGES` 提交（不可用时回退 `COMMENT`）（`Required approvals: 0`，无需负责人 Approve / 手动合并）；实现者不得自行合并 PR，审查者 / 机器人不得修改 issue 范围或流程配置。
8. **不使用本模板的虚构示例作为真实审查结论**：第 5 节示例中的数据均为虚构占位，仅演示格式。
9. **风险与变更声明**：涉及 `supabase/migrations/`、RLS、契约、配置 / 环境变量的 PR，必须在「高风险路径升级」写明复核签字状态，并在「未覆盖范围 / 残余风险」写明：契约变更改前 / 改后与影响方、数据库回滚或前向修复方式、环境变量只列变量名不写值、RLS 校验 SQL 执行状态（已执行 / 待执行及步骤）。
10. **进入 `in_review` 的前置（FOMA-27 细化工作流）**：审查摘要仅在关联 issue 已走完 `in_progress`（开发实现 + 作者自查）→ `testing`（测试验收，测试与质量）→ `to_verify`（待验收，首领小花颜）并由首领移交 `in_review` 后输出；**简单任务例外**：按工作流 `to_verify` handler 说明，简单任务可由首领直接从 `todo` / `in_progress` 推进到 `to_verify`（跳过需求澄清 / 计划中，不经 `testing`），以首领待验收结论为准后再移交 `in_review`（常规路径仍为 `in_progress` → `testing` → `to_verify` → `in_review`）；**作者自查口径**：提交 PR 后、移到「测试验收」前，作者已用 Claude Code 内置 `simplify` / `code-review`（可 `--fix`）/ 必要时 `security-review` 对本次 diff 自查，修复已推送到同一 PR 分支，并在交付评论写明自查结果（skill 与处理的问题 / 无发现）；无代码 diff 的纯文档 / 配置类 PR 可不运行上述 skills，改为人工核对本次 diff，并在交付评论写明「无代码 diff，未运行（skill 名），已人工核对」，同样视为已留痕。缺失任一前置（未通过测试验收 / 待验收、作者自查未留痕）判「需修改」并退回 `in_progress`（交首领重派原实现者）。`in_review` 由代码审查机器人对 PR 再做一次独立审查（`code-review --comment` 行内意见 + 本摘要），两次审查不冲突。

## 2. 固定字段

| 字段                                                                                 | 必填 | 填写要求                                                                                                                                                                                                                                                                                                                                                                                                                      | 示例                                                                        |
| ------------------------------------------------------------------------------------ | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 审查者与版本                                                                         | 是   | 审查主体（代码审查机器人 / 人工兜底复审者）+ instructions 或 checklist 版本                                                                                                                                                                                                                                                                                                                                                   | 代码审查机器人（checklist v0.1）                                            |
| PR 链接                                                                              | 是   | PR 编号与链接                                                                                                                                                                                                                                                                                                                                                                                                                 | #12（https://github.com/.../pull/12）                                       |
| commit SHA                                                                           | 是   | 本次审查的 head SHA（建议至少 12 位）；复审填新 head SHA                                                                                                                                                                                                                                                                                                                                                                      | `a1b2c3d4e5f6`                                                              |
| 时间                                                                                 | 是   | UTC，ISO 8601                                                                                                                                                                                                                                                                                                                                                                                                                 | `2027-01-01T12:30:00Z`                                                      |
| 使用技能                                                                             | 是   | 内置 `code-review` / `security-review` / `simplify`；按 diff 涉栈列引用的工作区技能；未用写「无」                                                                                                                                                                                                                                                                                                                             | `code-review`、`security-review`、`simplify`；按需：`nestjs-best-practices` |
| **代码质量检查：lint / format / type-checks / tests —— 通过 / 失败及失败项（来源）** | 是   | 四项逐一写明结果与来源；失败项含命令、失败用例或 `文件:行`、脱敏错误摘要；豁免写原因；脚手架未就绪写「未运行（不适用：脚手架未就绪）」                                                                                                                                                                                                                                                                                        | 见第 4 节                                                                   |
| 结论                                                                                 | 是   | 仅「通过」或「需修改」二选一                                                                                                                                                                                                                                                                                                                                                                                                  | 通过                                                                        |
| 阻塞项分级清单                                                                       | 是   | 分 Blocker / Should-fix / Nit 三组；每条含 `文件:行号` + 触发条件 / 证据 + 建议改法；无则写「无」                                                                                                                                                                                                                                                                                                                             | 见第 3 节                                                                   |
| 高风险路径升级                                                                       | 是   | 是否触发；涉及的路径；需谁人工复核签字；状态（不适用 / 待复核 / 已签字 + 时间）                                                                                                                                                                                                                                                                                                                                               | 未触发                                                                      |
| 豁免                                                                                 | 是   | 无 / 运维书面豁免的检查项、原因、补跑计划与记录位置（豁免不替代最终通过）                                                                                                                                                                                                                                                                                                                                                     | 无                                                                          |
| 未覆盖范围 / 残余风险                                                                | 是   | 未审查的范围、需人工确认的点                                                                                                                                                                                                                                                                                                                                                                                                  | 未运行真实模型联调                                                          |
| 遗留项                                                                               | 是   | Should-fix / Nit 清单（不阻塞合入，记录跟踪）                                                                                                                                                                                                                                                                                                                                                                                 | 无                                                                          |
| 下一步                                                                               | 是   | 通过：审查通过后已执行 `gh pr merge <PR号> --squash --auto`：已合并 / 已启用 auto-merge 等待必需检查通过；合并前须确认无未解决 review 对话线程，仅可 resolve 已修复且复审确认的旧线程，未解决阻塞 / 待作者回应的线程不得自行 resolve，应退回或提示作者处理，并写明线程 resolve 状态；脚手架未就绪的文档 / CI / 配置类 PR 按 `review-checklist.md` §2 / §4.2 未运行口径放行；需修改：退回 `in_progress` 并交回小队重派原实现者 | 见第 3 节                                                                   |

## 3. 正文模板（复制使用）

```markdown
## 审查摘要｜FOMA-<编号> PR #<PR号> @<head SHA 前 7 位> — <通过|需修改>

> 前置核对（进入 `in_review` 前）：测试验收（`testing`）通过 / 待验收（`to_verify`）通过并由首领移交（简单任务例外：首领直接从 `todo` / `in_progress` 推进到 `to_verify`，不经 `testing`）；作者自查已留痕（skill 与处理结果 / 无发现 / 无代码 diff 未运行并人工核对）。

- **审查者与版本**：代码审查机器人（checklist v0.1）
- **PR 链接**：#<PR号>（<PR URL>）
- **commit SHA**：`<head SHA>`
- **时间**：<YYYY-MM-DDTHH:MM:SSZ>
- **使用技能**：`code-review`、`security-review`、`simplify`；按需：<无 / 栈技能名>
- **代码质量检查：lint / format / type-checks / tests —— 通过 / 失败及失败项（来源）**：lint <通过/失败>（<CI/本地复跑/触发重跑>，<失败项或「无」>）；format <…>；type-checks <…>；tests <…>
- **结论**：<通过|需修改>

### 阻塞项（Blocker）

- 无

<!-- 或编号列表：
1. `path/to/file.ts:42` — 触发条件 / 证据 — 建议改法
2. 质量检查失败项：`pnpm test` 失败（来源：CI / 本地复跑 / 触发重跑）— 失败用例 `foo.spec.ts › should ...`，`src/foo.ts:42`，错误摘要：<脱敏后一句话>
-->

### 建议（Should-fix）

- 无

### 提示（Nit）

- 无

### 高风险路径升级

- 是否触发：<否|是>；涉及路径：<`supabase/migrations/...` 等>；需复核：<架构师 / 服务端与数据 / 运维 / RAG 与评测>；状态：<不适用|待复核|已签字（复核人，时间）>

### 豁免

- 无

### 未覆盖范围 / 残余风险

- <未审查范围、需人工确认的点>

### 遗留项

- <Should-fix / Nit 跟踪项；无则写「无」>

### 下一步

- <通过：审查通过后已执行 `gh pr merge <PR号> --squash --auto`：已合并 / 已启用 auto-merge 等待必需检查通过（脚手架未就绪的文档 / CI / 配置类 PR 按 `review-checklist.md` §2 / §4.2 未运行口径放行）；合并前须确认无未解决 review 对话线程：存在未解决线程时须先 resolve（GitHub 页面 Resolve conversation 或 `gh api graphql resolveReviewThread`）——仅可 resolve 已修复且复审确认的旧线程，未解决阻塞 / 待作者回应的线程不得自行 resolve，应退回 `in_progress` 或提示作者处理；写明线程 resolve 状态。>
- <需修改：已退回 in_progress，交回小队（由首领重派原实现者）按阻塞项清单修改后重新提交审查。>
```

## 4. 四项质量检查的写法

### 4.1 固定字段单行写法

```text
代码质量检查：lint / format / type-checks / tests ——
  lint 通过（CI）；
  format 通过（CI）；
  type-checks 失败（本地复跑；失败项：apps/api/src/foo.ts:42 TS2345 类型不匹配）；
  tests 失败（触发重跑；失败项：foo.spec.ts › returns citation list，2 failed / 15 passed）
```

- 脚手架就绪前的文档 / 配置类 PR 示例：`lint / format / type-checks / tests —— 未运行（不适用：脚手架未就绪，来源：CI skipped）；build 未运行（同左）`；**不得写成「通过」**。
- 运维书面豁免示例：`format 书面豁免（运维书面豁免：原因 xxx，补跑计划 xxx，仅在基础设施故障等情形；记录位置：PR 评论 <链接>）`；**豁免不替代最终通过**，补跑通过后方可合并。

### 4.2 表格写法（可与单行写法同时使用，便于阅读）

| 检查项      | 命令（约定）        | 结果 | 失败项（用例 / 文件:行 / 错误摘要）                                   | 来源     |
| ----------- | ------------------- | ---- | --------------------------------------------------------------------- | -------- |
| lint        | `pnpm lint`         | 通过 | —                                                                     | CI       |
| format      | `pnpm format:check` | 通过 | —                                                                     | CI       |
| type-checks | `pnpm typecheck`    | 失败 | `apps/api/src/foo.ts:42` TS2345：类型不匹配（脱敏）                   | 本地复跑 |
| tests       | `pnpm test`         | 失败 | `foo.spec.ts › returns citation list`：断言失败，2 failed / 15 passed | 触发重跑 |

> 命令名以运维定稿（`CONTRIBUTING.md`、`docs/ci/README.md`）为准；CI 检查名以 `.github/workflows/ci.yml` 实际 job 名为准。

## 5. 完整示例（**虚构占位数据，仅演示格式，禁止作为真实审查结论引用**）

### 示例 A：文档类 PR（脚手架就绪前，通过）

```markdown
## 审查摘要｜FOMA-13 PR #99 @abc1234 — 通过

- **审查者与版本**：代码审查机器人（checklist v0.1）
- **PR 链接**：#99（https://github.com/HuayanZhong/course-handout-qa-eval/pull/99）
- **commit SHA**：`abc1234567890abcdef1234567890abcdef12345`
- **时间**：2027-01-01T12:30:00Z
- **使用技能**：`code-review`、`simplify`；按需：无
- **代码质量检查：lint / format / type-checks / tests —— 通过 / 失败及失败项（来源）**：lint / format / type-checks / tests —— 未运行（不适用：脚手架未就绪，来源：CI skipped）；build 未运行（同左）
- **结论**：通过

### 阻塞项（Blocker）

- 无

### 建议（Should-fix）

1. `docs/conventions.md:12` — 建议补充术语链接 — 可选改进

### 提示（Nit）

- 无

### 高风险路径升级

- 是否触发：否；状态：不适用

### 豁免

- 无

### 未覆盖范围 / 残余风险

- 脚手架未就绪，四项质量检查未运行；本 PR 仅修改 `docs/` 文档。

### 遗留项

- `docs/conventions.md:12`（Should-fix，不阻塞）

### 下一步

- 审查通过后已执行 `gh pr merge <PR号> --squash --auto`：已合并（脚手架未就绪，必需检查 skipped，按 `review-checklist.md` §2 / §4.2 未运行口径放行）/ 已启用 auto-merge 等待必需检查通过；未解决 review 对话线程 0 条。
```

### 示例 B：代码类 PR（含失败项，需修改）

```markdown
## 审查摘要｜FOMA-27 PR #101 @def5678 — 需修改

- **审查者与版本**：代码审查机器人（checklist v0.1）
- **PR 链接**：#101（https://github.com/HuayanZhong/course-handout-qa-eval/pull/101）
- **commit SHA**：`def5678901234abcdef5678901234abcdef567890`
- **时间**：2027-01-01T13:05:00Z
- **使用技能**：`code-review`、`security-review`；按需：`nestjs-best-practices`、`supabase-postgres-best-practices`
- **代码质量检查：lint / format / type-checks / tests —— 通过 / 失败及失败项（来源）**：lint 通过（CI）；format 失败（本地复跑；失败项：`apps/api/src/handout.service.ts` 未格式化）；type-checks 通过（CI）；tests 失败（CI；失败项：`handout.service.spec.ts › merges chunks within one section`，1 failed / 28 passed）
- **结论**：需修改

### 阻塞项（Blocker）

1. `apps/api/src/handout.service.ts:88` — 切分合并会跨越章节边界（违反「不跨章节合并」）— 建议在合并前比较章节 ID，并补充跨章节用例 `merges chunks within one section`
2. 质量检查失败项：`pnpm format:check` 失败（来源：本地复跑）— `apps/api/src/handout.service.ts` 未格式化；`pnpm test` 失败（来源：CI）— `handout.service.spec.ts › merges chunks within one section`，`apps/api/src/handout.service.ts:88`，断言失败 1 failed / 28 passed

### 建议（Should-fix）

1. `apps/api/src/handout.service.ts:120` — 合并循环可提取为独立函数，便于测试

### 提示（Nit）

- 无

### 高风险路径升级

- 是否触发：是；涉及路径：`supabase/migrations/20270101000000_add_chunks.sql`（新增表与 RLS 策略）；需复核：服务端与数据；状态：待复核

### 豁免

- 无

### 未覆盖范围 / 残余风险

- 本 PR 涉及新迁移与 RLS 策略，需服务端与数据人工复核签字后方可判定通过。

### 遗留项

- `apps/api/src/handout.service.ts:120`（Should-fix，不阻塞；随修复提交一并处理）

### 下一步

- 已退回 `in_progress`，交回小队（由首领重派原实现者）按阻塞项清单修改并重新提交审查；4 项质量检查全部通过且高风险路径复核签字后再判定通过。
```

## 6. 常见错误写法（避免）

| 错误写法                                                    | 问题                                                          | 正确写法                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 「CI 通过」一句带过，未列四项                               | 缺固定字段，无法证明 lint / format / type-checks / tests 结果 | 四项逐一写明结果与来源                                                                            |
| 「测试失败」无定位信息                                      | 失败项不可复现、无法定位                                      | 命令 + 失败用例或 `文件:行` + 脱敏错误摘要                                                        |
| 未写来源                                                    | 无法区分 CI 结果与本地复跑 / 触发重跑                         | 每项注明 `CI` / `本地复跑` / `触发重跑`                                                           |
| 脚手架未就绪把 skipped 写成「通过」                         | 虚报质量检查结果                                              | 写「未运行（不适用：脚手架未就绪，来源：CI skipped）」                                            |
| 把 Should-fix / Nit 写进 Blocker，或无证据升级为 Blocker    | 分级失真，造成无效退回                                        | 按 `review-checklist.md` §4.1 分级；Blocker 须有 `文件:行号` + 证据                               |
| 标题缺少「审查摘要」前缀                                    | 不满足统一前缀与检索要求                                      | `审查摘要｜FOMA-… @SHA — 结论`                                                                    |
| 复审未更新 commit SHA                                       | 无法按 head SHA 去重                                          | 复审使用新 head SHA                                                                               |
| 摘要里贴出密钥、Token、原始日志或讲义原文                   | 违反隐私与脱敏硬约束                                          | 脱敏；只保留必要的错误摘要                                                                        |
| 结论为「通过」但四项中有失败 / 未运行未说明                 | 违反「失败或无结果不放行」                                    | 有失败或无结果即「需修改」或写明豁免 / 脚手架口径                                                 |
| 未核对进入 `in_review` 前置（测试验收 / 待验收 / 作者自查） | 跳过测试验收或作者自查，流程前置缺失                          | 在前置核对行写明 `testing` / `to_verify` 结果与作者自查留痕；缺失判「需修改」并退回 `in_progress` |
