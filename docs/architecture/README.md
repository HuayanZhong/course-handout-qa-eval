# 项目架构文档（可读版定稿）

基于 LangChain 和 NestJS 的课程讲义问答与评估系统——**业务架构图**与**技术栈架构图**的骨架级定稿文档。

- 状态：v2.0（**可读版定稿**，2027-01-01，FOMA-14）——业务架构图（可读版 v0.1）+ 技术栈架构图（可读版 v2 定稿）；经项目负责人确认按此推进（「能看懂」确认）。历史 v1.1 骨架版结论与议题（业务规则、数据对象、Q-01～Q-28、DD 表）继续有效，正文口径已按最新技术栈口径同步。
- 定稿人：小花颜（首领）；项目负责人口径确认（技术栈 8 题 + 补充更正 + Supabase 服务要求 + Q1–Q3 + 可读版定稿确认）；业务架构图：产品经理（草稿 v0.1）；技术栈架构图：架构师（v2 定稿）；讨论载体：FOMA-14
- 来源与取代关系：FOMA-8 issue 已取消、其 PR #1 已关闭（2027-01-01T11:28:53Z）；FOMA-9 PR #3 建立 `docs/architecture/`（v1.1 骨架版），FOMA-14 将两张主图重做为可读版（v2.0）并同步正文旧口径。旧骨架版双泳道 / 分层节点图见 git 历史与文末修订记录；旧草案口径（`tech-architecture.md`、六步串联、LangChain RAG 链路层等）不再使用。
- 骨架级边界：本目录只到「骨架级」——分层、边界、主链路、业务对象、主要数据流与关键降级路径；接口、表结构、算法参数、类设计等见 `deferred-design.md`。

## 文件清单

| 文件 | 内容 | 对应图 / 用途 |
|---|---|---|
| `README.md` | 索引、状态、修订记录、论文对照表、OpenSpec change 说明 | 本文件 |
| `business-architecture.md` | 业务定位与「30 秒怎么讲清」、业务架构图（可读版 v0.1：核心闭环 Mermaid）、支撑能力（Mermaid）、关键业务规则、本期不做 / 非目标、与旧骨架版对照 | 图 4-1 业务架构图 Business Architecture Diagram |
| `tech-stack-architecture.md` | 技术栈架构图（可读版 v2 定稿：六层全栈 + Supabase 云服务清单 Mermaid）、问答状态机 / 降级路径（子图）、节点一句话说明、本地 / 云端边界与密钥边界、同步对象清单、确定性 / 模型分界、Supabase 云服务清单与边界、主要数据流、横切可观测性与可验证不变量、工程与交付层 | 图 4-2 技术栈架构图 Tech Stack Architecture Diagram；子图 图 4-2a（随图 4-2 排版） |
| `glossary.md` | 中英文术语表（中文主名 / 英文名 / 稳定简称或代码标识 / 定义 / 易混与禁用词 / 来源）、枚举值、§3.1 骨架级节点简称登记（供 decisions / DD / 详细设计引用）、§3.2 可读版主图 Mermaid id 登记、T1–T10 术语裁决记录 | 术语与节点简称唯一来源（所有权：文档与论文） |
| `decisions.md` | 记录口径、各视角意见摘要、Q 表（Q-01～Q-30，含选项 / 依据 / 推荐 / 状态 / 定稿结论与取舍理由 / 负责人 / 关联）、修订记录 | 关键设计决策与取舍 |
| `deferred-design.md` | 骨架级 vs 留待详细设计边界、DD 表（DD-01～DD-32）、后续详细设计 change 建议 | 详细设计输入清单 |
| `assets/` | 旧 archify 渲染件已随可读版定稿移除（旧 HTML / SVG 对应骨架版图源且含已废弃口径：electron-builder、Next.js 静态导出、自研 Bearer JWT 等）；**权威源仍是各 md 内的 Mermaid 源码**；后续如需 PNG / SVG 渲染件，按新图源另出 | 附件（已移除；权威源见各 md） |

## 图例与命名约定

- **编号约定**：阶段一律写「阶段N」（阶段一～五：讲义结构化 / 结构感知切分 / 检索问答 / 引用评估 / 可视化分析报告）；环节一律写「环节N」（环节① 讲义解析、② 结构建模、③ 结构感知切分、④ 检索问答、⑤ 引用评估、⑥ 可视化分析报告）；在 `decisions.md` / `deferred-design.md` / 详细设计中引用环节与节点时优先用稳定简称（`RAG` / `CVAL` / `CITE-EVAL` / `REPORT` / `INDEX` 等），避免用裸圈号指代阶段；两张可读版主图以中文主名为标签、不把内部缩写当主标签。
- 节点文字：「中文主名（English）」首现双语，其后可只写中文；可读版主图以中文动宾短语为主名；稳定简称与图内 Mermaid id 的完整登记见 `glossary.md` §3.1（骨架级稳定简称，供跨文档引用）与 §3.2（可读版主图 Mermaid id）。
  - 业务图（可读版 v0.1）：谁在用 `WHO`（`T` / `R`）；核心闭环节点 `C1`–`C8` 与 `NC`；评测闭环 `E1`–`E6`；支撑能力 `P1`–`P3`。
  - 技术图（可读版 v2 定稿）：前端 `UI`、`ECH`；桌面端 `BFF`、`IPC`、`MAIN`、`PARSE`、`LWS`；后端 `API`；AI / RAG `LC`、`DS`、`EMB`、`RR`；数据与云服务 `AUTH`、`PG`、`VEC`、`FTS`、`RPC`、`STORAGE`、`RT`、`QUEUE`、`VAULT`；工程化 `TS`、`NODE`、`PNPM`、`TURBO`、`OXC`、`TEST`、`CI`、`FORGE`、`CLI`、`OBS`；状态机子图局部 id 见 `glossary.md` §3.1。
  - 历史骨架版节点 id（`ENTRY` / `PARSE` / `STRUCT` / `RENDERER` / `CADP` / `EGRESS-SYNC` 等）已随可读版重做退出主图，仅作为稳定简称保留在 `glossary.md` §3.1 供 `decisions.md` / `deferred-design.md` / 详细设计引用，不再作为主图 Mermaid id；其中 `AUTH` 在可读版主图指 Supabase Auth（骨架版 `AUTH` 指请求级身份校验，现由 NestJS 校验 Supabase JWT 承担）。
  - 一义化约定：`SYNC` 只指业务「按需同步（可关闭）」，技术图与正文同步协调器只用 `SYNC-COORD`；`PARSE` 只指业务讲义解析环节，主进程解析只用 `PARSE-WORKER` / `PARSE`；`DS-CFG` 只指支撑域 A，评测集版本节点用 `DS` / `eval_dataset_version`；`ERR-RESP` 为统一错误 / 降级响应唯一显示简称。
- 业务架构图不出现实现词（LangChain / NestJS / Supabase / pgvector 等）与内部缩写主标签；技术栈架构图以分层标注区分确定性环节（桌面主进程、后端确定性编排 / `@handout/deterministic`）与模型环节（AI / RAG 层，仅服务端调用），并标注本地 / 云端边界与 Supabase 云服务清单。
- 图内禁用词（见 `glossary.md` §10）：Segment、分块、文本块、结构校正、结构校正记录、评测运行（作对象名）、评测实验（作对象名）、回答—引用对、金标片段、配置版本（作对象名）、评测配置、检索候选（作主名）、引用准确率、handout not covered、引用定位（作校验名，UI 动作用「定位原文 Locate Source」）。
- Mermaid 源码直接写在 Markdown 中（图题只写图名、不写论文图号），GitHub 与 Multica 可直接渲染；图号只在下方对照表维护。

## 与论文的对应关系（论文章节 / 图号对照）

> 本表是仓库文档与毕业论文之间图号、表号与章节归属的单一对照；论文图号如有调整，先改本表再改论文，图源内不写死论文图号。

| 仓库文档 / 图 | 论文位置 | 图号 / 表号 | 使用说明 |
| --- | --- | --- | --- |
| `business-architecture.md`（业务架构图 · 可读版 v0.1：核心闭环 + 支撑能力） | 第 3 章需求分析（角色、业务流程、业务规则 R1–R4）；第 4 章系统设计「总体架构」 | 图 4-1 业务架构图 Business Architecture Diagram | 第 4 章正文图；第 3 章复用核心闭环简化流程，不重复画全图 |
| `tech-stack-architecture.md`（技术栈架构图 · 可读版 v2 定稿） | 第 2 章相关技术与理论基础（选型依据，按层引用）；第 4 章系统设计「技术架构」 | 图 4-2 技术栈架构图 Tech Stack Architecture Diagram | 第 4 章正文图；第 2 章不贴图，只引分层与选型论证 |
| `tech-stack-architecture.md` 子图（问答状态机与降级路径） | 第 4 章系统设计「检索问答与引用校验流程」或第 5 章系统实现 | 图 4-2a 问答状态机与降级路径 QA State Machine and Degradation Paths（随图 4-2 排版的子图；若论文独立成图，先改本表再改论文） | 与 R1／R2／R3 对应；图内不写图号，编号以本表为准 |
| `glossary.md` | 第 1 章／第 2 章术语与符号约定；附录 | 表 A-1 中英文术语对照表 | 全文首现「中文主名（English）」；正文不另造译名 |
| `decisions.md` | 第 4 章系统设计「关键设计决策与取舍」 | 表 4-1 关键架构决策与取舍（可选） | 只取与设计相关的结论与取舍理由，不照搬讨论过程 |
| `deferred-design.md` | 第 4 章各详细设计小节、第 5 章系统实现的写作提纲 | —（不入正文） | 防正文越界；写作时逐条对照 |
| `README.md`（本表） | 全文图号／表号映射 | — | 图号变更只改本表与论文，保持双向同步 |

**写作约定**

1. 图题格式：「图 4-1 业务架构图 Business Architecture Diagram」；表题同理，中文主标题 + 英文副题。
2. 图内节点文字与 `glossary.md` 中文主名一致，首次出现用「中文主名（English）」；论文正文首现同样双语。
3. 指标名、错误类型、状态枚举（outcome、支持度、问题类型）一律取 `glossary.md` 的中文主名与英文名，不写别名与禁用词。
4. 图 4-1、图 4-2 为骨架级正文图；状态机与细节以 `deferred-design.md` 为详细设计输入。

## OpenSpec change 说明

- 约定 change 名：`define-architecture-skeleton`（来源：`decisions.md` Q-24）。
- **当前状态**：本仓库尚未初始化 OpenSpec 工程（无 `openspec/` 目录），且执行环境无 `openspec` CLI。按首领决定：**不手造 `openspec/` 目录**；change 的完整文本（`proposal.md`、`design.md`、`specs/architecture-constraints/spec.md` 草案、`tasks.md` 草案）留存于 FOMA-9 定稿记录评论（2027-01-01），由本 README 引用。
- **后续落盘**：OpenSpec CLI 可用后另开后续 issue（见 `deferred-design.md` DD-30）：`openspec init` → `openspec new change "define-architecture-skeleton"` → 按草案落盘 `proposal.md` / `design.md` / `specs/`（仅跨模块可验收约束：确定性/模型分界、密钥不进代码与日志、原始讲义默认不上传、评测固定模型/提示词/参数版本、引用校验降级）/ `tasks.md` → 验证 → 归档至 `openspec/changes/archive/YYYY-MM-DD-define-architecture-skeleton/`，并同步 specs 到 `openspec/specs/architecture-constraints/spec.md`。
- **双轨分工**：`docs/architecture/` 是结果态基线（最后长什么样）；OpenSpec change 是过程与规范增量（为什么这么定、可验收约束、后续入口）；二者用 Q / DD 编号与路径互链。

## 修订记录

| 版本 | 日期 | 修订人 | 内容 | 来源 |
|---|---|---|---|---|
| v0.1 | 2027-01-01 | 小花颜 / 小队 | 讨论起点：两份草案（问题域与初始骨架） | FOMA-9 正文 |
| v1.0 | 2027-01-01 | 小花颜（定稿）；OpenSpec 负责人（落盘） | 第一轮 7 视角讨论与交叉问答后定稿：业务架构图（双泳道）、技术栈架构图（分层 + 状态机子图）、术语 T1–T10、Q-01～Q-24、DD 表、归档双轨 | FOMA-9 首领定稿评论 |
| v1.0（更正 1） | 2027-01-01 | 小花颜 | 同步载荷纳入规范化正文段落序列；服务端拆 `SyncModule` / `IndexModule`；评测批次创建前校验与错误码；鉴权口径（Bearer JWT / access token 仅内存 / refresh 仅主进程）；标注裁决硬规则属服务层；新增 DD（云端已同步数据撤回/删除） | FOMA-9 首领确认 |
| v1.0（更正 2） | 2027-01-01 | 小花颜 | 采纳架构师复核：工程与交付层 + 共享确定性包 `DET-PKG` + 本地工作区缓存（Q-26）；同步开关语义限定与第二出域点 `EGRESS-MODEL`（Q-27）；在线门控仅确定性项、R1/R2 措辞收窄、检索综合排序与可选重排分层（Q-28） | FOMA-9 首领回复架构师复核 |
| v1.0（并入） | 2027-01-01 | OpenSpec 负责人 | 并入 `glossary.md` 终稿（文档与论文）与论文对照表，按最新裁定更正 6 处；统一六份文件命名 | FOMA-9 首领回复文档与论文 |
| v1.1 | 2027-01-01 | 小花颜（定稿）；OpenSpec 负责人（落盘） | 图源复核修正（后续 PR `foma-9-review-fix`）：在线支持度口径选 A（在线校验记录只含定位校验结果 + outcome；支持度初判/忠实度在评测批次由 `EvaluationModule` 计算并写入评测批次校验记录）；校验记录粒度统一为回答 1—1；阶段/环节编号口径统一；`SYNC` / `PARSE` / `DS-CFG` / `ERR-RESP` / `FEEDBACK` / `EVAL` / `EXP` 等简称统一并入 glossary §3.1 登记；`CREDSTORE` 移回信任域 A；图题去除论文图号、子图统一为图 4-2a；骨架结论不变 | 首领采纳架构师复核与文档与论文术语复核 |
| v2.0 | 2027-01-01 | 架构师（绘制 / 落库）；产品经理（业务图草稿 v0.1）；小花颜（首领，归档）；项目负责人（口径确认） | 可读版重做（FOMA-14）：`business-architecture.md` 主图改为业务架构图（可读版 v0.1：30 秒说明 + 核心闭环 + 支撑能力）；`tech-stack-architecture.md` 主图改为技术栈架构图（可读版 v2 定稿：六层全栈 + Supabase 云服务清单）；正文旧口径同步（Electron Forge、Next.js 本机服务 + Route Handlers BFF、界面与主进程统一经 BFF → HTTPS REST API → NestJS、Supabase Auth 取代自研 Bearer JWT、publishable / secret key、MikroORM、Node 26、oxlint + oxfmt、Supabase 服务清单）；移除 `assets/` 旧 archify 渲染件；新增 Q-29 / Q-30 与 DD-32 | FOMA-14；负责人技术栈口径 + Supabase 服务要求 + Q1–Q3 答复；首领 12:32 Supabase 汇总裁定 |

## 校验与复核

- 定稿记录（意见摘要表 + Q 表 + DD 表 + OpenSpec change 草案）见 FOMA-9 定稿评论。
- 架构师复核：PR 开出后按复核清单（工程与交付层 / 同步开关语义 / 在线门控边界 / R1–R3 措辞 / 检索分层 / 信任域与出域点 / 业务图术语 / 模块与 DD）逐项确认图源。
- 文档与论文复核：按 `glossary.md` §10 与术语核对清单逐节点确认图源术语；如发现出入在 PR 评论或 FOMA-9 线程指出。
