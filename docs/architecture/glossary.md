# 术语表（Glossary）

- 版本：v1.2（定稿日期 2027-01-01；v1.2 为 FOMA-14 可读版定稿口径同步：Supabase Auth、Next.js 本机服务 + Route Handlers BFF、MikroORM、Electron Forge、Node 26、oxlint + oxfmt、Supabase 服务清单（Auth Hook / RPC / Storage / Realtime / pgmq / pg_cron / Logs & Advisors / CLI）入表；§3.1 改为「骨架级节点简称登记」、新增 §3.2「可读版主图 Mermaid id 登记」）
- 所有权：文档与论文维护；任何新增、改名或废弃须经架构决议并在本表登记，未登记名称不得进入图、文档、论文与代码标识。
- 使用约定：
  1. 一物一名：同一概念只使用本表「中文主名」；禁用词列出的写法不得出现在图、正文与接口命名中。
  2. 图内节点首次出现写「中文主名（English）」，其后可只写中文主名；图题双语（如「图 4-1 业务架构图 Business Architecture Diagram」）。
  3. 论文正文首次出现写「中文主名（English）」，其后用中文主名。
  4. 标识约定：全大写短横／全大写为架构节点简称（如 `CITE-EVAL`）；首字母大写单词为 NestJS 模块（如 `IndexModule`、`SyncModule`）；snake_case 为数据对象、字段、错误码建议标识（以 `contracts` 包与详细设计为准，改名须回本表登记）。
  5. 来源代号：`P-概况`＝项目描述概况；`P-模块n`＝项目描述核心模块 n；`P-技术栈`；`P-约束`＝关键约束；`P-验证`＝验证方案；`D1-业务`／`D1-技术`／`D1-术语`＝首领定稿（2027-01-01）业务架构／技术栈／分歧与取舍；`D2-同步`／`D2-模块`／`D2-鉴权`／`D2-批次`＝首领更正（2027-01-01）；`D3-复核`＝首领回复架构师复核意见的定稿口径更正（2027-01-01）；`T1–T10`＝文档与论文第二轮术语裁决（首领定稿全部采纳）。
  6. 标注「口径留待详细设计」的指标只给方向性说明，不改主名。

## 1. 角色、定位与泳道

| 中文主名 | 英文名 | 稳定简称/代码标识 | 定义 | 易混/禁用词 | 来源 |
|---|---|---|---|---|---|
| 教学辅助与教研工具 | Teaching Assistance & Research Tool | `POSITIONING` | 系统定位：面向教师和教研人员的教学辅助与教研工具，不替代教师对讲义内容与教学结论的判断 | 不写「教学系统／自动判分／自动教学」 | P-概况；D1-业务 |
| 教师 | Teacher | `ROLE-TEACHER` | 使用者之一：导入与校正讲义、提问、核对引用定位、查看报告 | 不区分教师与教研账号权限（统一身份 + workspace 隔离） | P-概况；D1-业务 |
| 教研人员 | Teaching Researcher | `ROLE-RESEARCHER` | 使用者之一：建设评测集、组织评测与实验、查看报告 | 英文固定 Teaching Researcher | D1-业务；T1–T10 |
| 标注人 | Annotator | `ANNOTATOR` | 业务职责（非独立系统角色）：同一评测题项须有 ≥2 个独立标注身份 | 不新增系统用户角色；不得自标自裁 | P-约束；D1-业务 |
| 裁决人 | Adjudicator | `ADJUDICATOR` | 业务职责：对标注分歧作最终裁决，且 ≠ 标注人 | 英文固定 Adjudicator；标注／裁决硬规则属服务层，不进 RLS | P-约束；D1-业务；D2-鉴权 |
| 泳道一 · 日常问答 | Lane 1 · Daily Q&A | `LANE-QA` | 教师侧链路（按环节编号）：入口 → 环节① 讲义解析 → 环节② 结构建模（含人工校正）→ 环节③ 结构感知切分 → 按需同步（可关闭）→ 索引构建 → 环节④ 检索问答 → 核对引用定位 | 不用「在线链路」等别名 | D1-业务；v1.1 |
| 泳道二 · 评测与实验（横切验证） | Lane 2 · Evaluation & Experiments (Cross-cutting Validation) | `LANE-EVAL` | 教研侧链路（按环节编号）：评测集版本 + 配置快照 → 评测批次 → 环节⑤ 引用评估 → 环节⑥ 可视化分析报告 → 改进反馈闭环 | 不用「评测运行」「评测实验」作对象名 | D1-业务；T4；v1.1 |
| 质量与可追溯 | Quality & Traceability | `QUALITY` | 支撑域 A 的子项／注记：同评测集 + 同配置可复现；报告含样本量、均值、置信区间、失败案例 | 不单列为支撑域 C | D1-业务 |

## 2. 业务对象

| 中文主名 | 英文名 | 稳定简称/代码标识 | 定义 | 易混/禁用词 | 来源 |
|---|---|---|---|---|---|
| 课程 | Course | `course` | 课程目录与归属实体 | — | P-模块1 |
| 讲义 | Handout | `handout` | 一门课程下的一份教学讲义（逻辑实体，文件维度） | 不用「文档／教材／资料」指代讲义 | P-模块1；P-概况 |
| 讲义版本 | Handout Version | `handout_version` | 一次导入与解析产生的版本；同时版本化原始文件与解析产物（结构树 + 文本片段），是解析产物与评测的挂载点 | 与「讲义」不同层，不混用 | D1-业务 |
| 规范化正文段落序列 | Normalized Paragraph Sequence | `normalized_paragraph_sequence` | 同步载荷之一：段落文本 + 页码／字符区间 + 所属结构节点（已去页眉页脚）；供云端重切（固定长度基线切分、金标证据按原文位置映射） | 不含原始版面／坐标；段落 ≠ 片段，不与「文本片段」混用 | D2-同步；RAG 与评测意见 |
| 规范化正文段落 | Normalized Paragraph | `normalized_paragraph` | 规范化正文段落序列的单条段落 | 同上 | D2-同步 |
| 结构树 | Structure Tree | `structure_tree` | 讲义版本的结构层级：课程—讲义—章—节—小节—段落 | — | P-模块1 |
| 结构节点 | Structure Node | `structure_node` | 结构树节点，类型：章 Chapter／节 Section／小节 Subsection／段落 Paragraph；保留页码、字符区间、父节点 | 不叫「标题节点」 | P-模块1 |
| 人工校正 | Manual Correction | `manual_correction` | 校正层级、合并误判节点、删除页眉页脚；结构建模内的显式子环节，非每次必经 | 不写「结构校正」 | P-模块1；D1-业务；T2 |
| 人工校正记录 | Manual Correction Record | `correction_record` | 记录校正前后的结构变动；可简称「校正记录」 | 不写「结构校正记录」 | D1-业务；T2 |
| 文本片段（简称片段） | Chunk | `chunk`、`chunk_id` | 结构感知切分产物单元；带稳定片段编号（Chunk ID）、页码／字符区间、前后片段指针 | 不写 Segment、分块、文本块；全称 Text Chunk 可注 | P-模块2；T1 |
| 稳定片段编号 | Chunk ID | `chunk_id` | 片段的稳定编号，是回答中引用所指向的对象 | 与「引用编号 Citation ID」区分：前者是片段标识，后者是回答里的标注 | P-模块2；P-模块3 |
| 评测集版本 | Evaluation Dataset Version | `eval_dataset_version` | 评测集的版本化快照（评测题项、金标证据、标注与裁决记录）；行文可简称「评测集」 | 不写「数据集版本」「评测数据集版本」 | D1-业务；T9 |
| 评测题项 | Evaluation Item | `eval_item` | 评测集版本下的一道题：问题 + 标准答案 + 金标证据 + 问题类型标注 | 不叫「评测问题」作对象名 | D1-业务；T5 |
| 标准答案 | Reference Answer | `reference_answer` | 评测题项的参考回答 | 与「回答 Answer」区分 | P-模块6 |
| 金标证据 | Gold Evidence | `gold_evidence` | 指向某一讲义版本原文位置的证据标注（页码 + 字符区间，可附结构节点路径与要点说明）；评测时按当前切分配置映射为候选片段集合 | 弃用「金标片段」；不绑死片段编号 | D1-业务；RAG 与评测意见 |
| 问题类型 | Question Type | `question_type` | 评测题项分类，取值见 §6.1 | — | P-验证；D1-业务 |
| 标注与裁决记录 | Annotation & Adjudication Record | `annotation_adjudication_record` | 两人以上独立标注、裁决人裁决后的最终标签、裁决人、时间与争议说明 | 不拆成两个对象名 | P-约束；D1-业务 |
| 交互提问 | Interactive Query | `interactive_query` | 在线问答中的用户输入问题 | 不与评测题项混用「问题」一词 | D1-业务；T5 |
| 问答记录 | QA Record | `qa_record` | 一次在线问答记录：问题、检索结果、回答、结论—引用对、校验记录 | 「会话」只作界面历史分组，不入骨架对象 | D1-业务；T5 |
| 回答 | Answer | `answer` | 一次问答的输出正文（可含多条结论—引用对） | 不与「结论」互换 | D1-业务；T1–T10 |
| 结论—引用对 | Claim–Citation Pair | `claim_citation_pair` | 引用评估最小单元：结论（主张）+ 引用编号 + 引用原文 + 页码 + 依据说明 + 支持度判定；引用类指标均按此单元统计 | 不写「回答—引用对」 | 草案；D1-术语 |
| 引用编号 | Citation ID | `citation_id` | 回答中标注的片段编号，必须 ∈ 检索结果候选片段集合 | 不是数据库主键；与 Chunk ID 区分 | P-模块3；P-模块4 |
| 引用原文 | Quoted Text | `quoted_text` | 引用在片段中的原文，定位校验需逐字定位 | — | P-模块3；P-模块4 |
| 引用页码 | Cited Page | `cited_page` | 引用对应的讲义页码，定位校验需一致 | — | P-模块4 |
| 依据说明 | Rationale | `rationale` | 模型给出的引用依据说明 | — | P-模块3 |
| 检索结果（候选片段集） | Retrieval Result (Candidate Chunks) | `retrieval_result` | 召回、融合、重排后的候选片段集合（top 5～8） | 「检索候选」不单独作主名 | D1-业务 |
| 校验记录 | Validation Record | `validation_record` | 回答 1—1 校验记录（内含逐条结论—引用对明细；若详细设计拆明细表，则为 1 份主记录 + 1—N 校验明细）。**在线校验记录**：定位校验结果 + outcome（含重生成记录），不调用模型做支持度初判/忠实度；**评测批次校验记录**：定位校验结果 + 支持度初判／忠实度结果 + 错误类型 + outcome（批量评测产生 N 份） | 不叫「校验结果」；不把在线记录写成含支持度结果 | D1-业务；D3-复核；v1.1（首领选 A） |
| 评估结果 | Evaluation Result | `evaluation_result` | 评测批次的逐题项结果集合（含校验记录与错误类型） | 与「指标」区分（结果明细 vs 聚合统计） | D1-业务 |
| 指标 | Metrics | `metric` | 聚合统计：引用精确率、引用召回率、引用 F1、支持率、无依据引用率、检索命中率、MRR、回答忠实度，另含样本量、均值、置信区间 | 指标名见 §5，不得改字 | P-模块4；P-约束 |
| 配置快照 | Configuration Snapshot | `config_snapshot` | 一次固化的参数集合：模型版本、检索参数、切分参数（含切分预算等）、提示词版本、embedding 与重排版本、分词器／词典版本 | 主名「配置快照」；「配置版本」仅作版本标识 | P-模块6；D1-术语；T3 |
| 配置基线 | Configuration Baseline | `baseline`（`is_baseline` 标记） | 被标记为对照基准（或被复制为对照）的配置快照角色，不是另一类对象 | 不与「固定长度切分基线」混淆 | D1-术语；T3 |
| 配置版本 | Configuration Version | `config_version` | 配置快照的版本标识字段 | 不单立对象 | T3 |
| 评测批次 | Evaluation Batch | `eval_batch`（批次主标识 `batch_id`、可观测锚点 `batchId`；运行标识 `run_id` 为别名） | 一次在固定「评测集版本 × 配置快照」上的批量评测执行；服务端 `ExperimentModule` 执行，批量回放同一问答链路 | 唯一主名；不用「评测运行」作对象名 | D1-业务；D1-术语；T4；v1.1 |
| 实验 | Experiment | `experiment` | 由 1..N 个评测批次组成的对照实验组，一次只改一个变量：对比实验 Comparative Experiment、消融实验 Ablation Study | 「评测实验」不作独立主名 | D1-术语；P-验证；T4 |
| 报告（可视化分析报告） | Report (Visual Analytics Report) | `report` | 按课程／讲义／章节／问题类型／评测批次汇总、下钻、对比实验、导出 PNG／CSV／PDF | — | P-模块5 |
| 同步记录 | Sync Record | `sync_record` | 同步批次、对象、状态与回执记录，支撑「按需同步（可关闭）」可追溯 | — | D1-业务；D2-同步 |
| 索引状态 | Index Status | `index_status` | 同步后的索引状态：`pendingIndex` → `ready`；片段变化触发增量／重建；片段文本由 `SyncModule` 落库（`pendingIndex`），索引列由 `IndexModule` 写入（`ready`） | 完整状态机留详细设计 | D2-模块；v1.1 |
| 同步状态 | Sync Status | `sync_state`（可观测锚点 `syncState`） | 讲义版本、片段等对象的同步状态（未同步 / 待同步 / 已同步等，枚举留详细设计）；客户端同步开关状态由渲染进程经受控 IPC 读取本地状态，不以云端健康检查为准 | 与「索引状态」「同步记录」区分 | T10；D3-复核；v1.1 |

## 3. 主链路、活动与业务节点（稳定简称）

| 中文主名 | 英文名 | 稳定简称/代码标识 | 定义 | 易混/禁用词 | 来源 |
|---|---|---|---|---|---|
| 课程与讲义管理（入口活动） | Course & Handout Management | `ENTRY` | 课程 → 讲义 → 讲义版本导入与管理；不计入五阶段 | — | D1-业务 |
| 讲义解析 | Handout Parsing | `PARSE` | 模块 1 前段：PDF／PPTX／DOCX → 文本 + 页码／字符区间（仅本地主进程执行） | 业务图不写解析库名；服务端不解析原始文件 | P-模块1；D1-业务 |
| 结构建模 | Structural Modeling | `STRUCT` | 模块 1 后段：组织课程—讲义—章—节—小节—段落结构树，含人工校正子环节 | 活动与对象「结构树」区分 | P-模块1；D1-业务 |
| 人工校正（子环节） | Manual Correction | `CORRECT`（`STRUCT` 内） | 见 §2；作为结构建模内显式子环节，不单列阶段 | 不单列阶段 | D1-业务 |
| 结构感知切分 | Structure-aware Chunking | `CHUNK` | 模块 2：叶节点内按段落／句子边界切分，同章节内自底向上合并至 600～800 字预算，不跨章节 | 不写「语义切分」 | P-模块2 |
| 按需同步（可关闭） | On-demand Sync (Toggleable) | `SYNC`（开关 `sync_toggle`） | 同步开关门控本地解析产物（结构树、规范化正文段落序列、片段等）出域及依赖云端的能力；默认关闭，首次开启明示上传内容；同步关闭只停止新的数据出域，不删除云端已同步数据；渲染进程 → NestJS 业务 API 属受鉴权约束的业务通路，不属同步数据出域；同步关闭时评测集／配置可在本地编辑草稿，云端提交与同步需开启同步 | 不是默认实时双向同步；不等同于全部网络出域 | P-模块7；D1-业务；D2-同步；D3-复核 |
| 索引构建（检索数据就绪） | Indexing (Retrieval Data Ready) | `INDEX` | 环节③ 与环节④ 之间（阶段二与阶段三之间）的支撑性活动（不占阶段名）：确定性预分词 + BGE-M3 向量 + 全文索引；由按需同步（可关闭）开启时触发；服务端由 `SyncModule` → `IndexModule` 完成 | 业务图不写实现库名；位置不写「②与③之间」 | D1-业务；D2-模块；v1.1 |
| 检索问答 | Retrieval QA (RAG) | `RAG` | 模块 3：混合召回 → RRF 融合 → 综合排序／可选重排取 top 5～8 → 依据片段生成 → 结构化输出；连接单条引用校验门控与降级出口 | 不用「问答／智能问答」作主名 | P-模块3 |
| 引用校验（在线单条） | Citation Validation | `citation_validation` | 环节④ 内在线门控总称：**在线门控仅确定性项**（结构化输出 Schema 校验 + 定位校验）；不通过触发重生成一次；在线不调用模型做支持度初判／忠实度，支持度不参与在线门控、不决定删改引用 | 与「定位校验」分层；不叫「引用验证」 | D1-术语；T6；D3-复核；v1.1（首领选 A） |
| 引用评估（全称：引用准确性评估） | Citation Evaluation | `CITE-EVAL` | 模块 4：定位校验 + 支持度判定；批量评估计算指标与错误归因 | 不得写成「引用精确率」；与指标「引用精确率 Citation Precision」区分 | P-模块4 |
| 可视化分析报告 | Visual Analytics Report | `REPORT` | 模块 5：汇总、下钻、对比、导出 | — | P-模块5 |
| 评测批次活动（含实验） | Evaluation Batch Activity (with Experiments) | `EVAL` | 泳道二中的批量评测执行与实验对比活动节点（图内节点 id 与显示简称均为 `EVAL`） | 对象主名为「评测批次」 | D1-业务；v1.1 |
| 实验（泳道二节点） | Experiment Node | `EXP` | 泳道二中的实验对比活动节点：组织 1..N 个评测批次做对比实验 / 消融实验 | 对象主名为「实验」；「评测实验」不作主名 | D1-术语；v1.1 |
| 改进反馈闭环 | Improvement Feedback Loop | `FEEDBACK` | 报告下钻错误类型 → 复核 → 调整切分预算／检索参数／提示词版本 → 复制为新配置快照 → 重新评测 | — | D1-业务 |
| 数据集与配置管理（支撑域 A） | Dataset & Configuration Management | `DS-CFG` | 支撑域 A | — | P-模块6；D1-业务 |
| 系统集成与隐私保护（支撑域 B） | Integration & Privacy Protection | `PRIV` | 横切支撑域 B：本地工作区、按需同步（可关闭）、凭据与日志边界 | — | P-模块7 |

### 3.1 骨架级节点简称登记（稳定简称，供 decisions / DD / 详细设计引用）

> 跨文档引用的稳定简称以本表为准。FOMA-14 可读版定稿后，以下骨架版节点 id 不再出现在两张主图中（主图 Mermaid id 见 §3.2），但作为稳定简称继续供 `decisions.md` / `deferred-design.md` 与详细设计交叉引用；其中 `AUTH` 在可读版主图指 Supabase Auth（骨架版 `AUTH` 指请求级身份校验，现由 NestJS 校验 Supabase JWT 承担，见 §3.2 / §7）。
> `SYNC` 只指业务「按需同步（可关闭）」节点，技术图同步协调器只用 `SYNC-COORD`；`DS-CFG` 只指支撑域 A，评测集版本节点用 `eval_dataset_version` / 图内 id `DS`。

| 显示简称 | 图内 Mermaid id | 所在图 | 对应术语 / 说明 |
|---|---|---|---|
| ENTRY | `ENTRY` | 业务图 | 课程与讲义管理（入口活动） |
| PARSE | `PARSE` | 业务图 | 讲义解析（环节①） |
| STRUCT | `STRUCT` | 业务图 / 技术图 | 结构建模（技术图为结构建模与人工校正） |
| CORRECT | `CORRECT` | 业务图 | 人工校正（结构建模内子环节） |
| CHUNK | `CHUNK` | 业务图 | 结构感知切分（环节③） |
| SYNC | `SYNC` | 业务图 | 按需同步（可关闭）业务节点（技术图不使用此 id） |
| INDEX | `INDEX` | 业务图 | 索引构建（检索数据就绪），环节③ 与环节④ 之间 |
| RAG | `RAG` | 业务图 | 检索问答（环节④） |
| CVAL | `CVAL` | 业务图 | 单条引用校验（环节④ 内 · 在线门控） |
| REGEN | `REGEN` | 业务图 | 重生成一次（仅一次） |
| ANSWER | `ANSWER` | 业务图 | 回答 + 结论—引用对 |
| VR | `VR` | 业务图 | 校验记录（回答 1—1，含逐条结论—引用对明细） |
| NOTCOV | `NOTCOV` | 业务图 | 讲义未覆盖 |
| LOCATE | `LOCATE` | 业务图 | 教师核对引用（定位原文 Locate Source） |
| ERR-RESP | `ERRRESP`（技术图 `ERRF`） | 业务图 / 技术图 | 统一错误 / 降级响应 |
| DS | `DS` | 业务图 | 评测集版本（`eval_dataset_version`） |
| CFG | `CFG` | 业务图 | 配置快照（基线） |
| EVAL | `EVAL` | 业务图 | 评测批次（泳道二活动节点） |
| EXP | `EXP` | 业务图 | 实验（泳道二节点） |
| CITE-EVAL | `CITE` | 业务图 | 引用评估（环节⑤） |
| REPORT | `REPORT` | 业务图 | 可视化分析报告（环节⑥） |
| FEEDBACK | `FEEDBACK` | 业务图 | 改进反馈闭环 |
| DS-CFG | `A` | 业务图 | 支撑域 A 数据集与配置管理（`DS-CFG` 仅用于此处） |
| QUALITY | `AQ` | 业务图 | 质量与可追溯（支撑域 A 子项 / 注记） |
| PRIV | `B` | 业务图 | 支撑域 B 系统集成与隐私保护 |
| R1–R4 | `R3` / `R4`（R1/R2 为虚线边标签） | 业务图 | 降级出口与业务规则 |
| OUTN | `OUTN` | 业务图 | 范围外 / 非目标 |
| RENDERER | `RENDERER` | 技术图 | 渲染进程 Renderer Process |
| UI / VIZ | `UI` / `VIZ` | 技术图 | 界面与图表层（界面层 / 图表层 ECharts） |
| CADP | `CADP` | 技术图 | 客户端适配层 Client Adapter |
| PRELOAD | `PRELOAD` | 技术图 | Preload 受控桥 Preload Bridge |
| IPC | `IPCR` | 技术图 | 受控 IPC Controlled IPC |
| MAIN | `MAIN` | 技术图 | Electron 主进程 Main Process |
| IMP | `IMP` | 技术图 | 导入与文件服务 |
| PARSE-WORKER | `PARSEWORKER` | 技术图 | 解析工作单元 Parse Worker |
| DET-PKG | `DETPKG`（桌面）/ `DETPKG_ENG`（工程底栏） | 技术图 | 共享确定性包 Shared Deterministic Package |
| WORKSPACE | `LWS` | 技术图 | 本地工作区 Local Workspace |
| SYNC-COORD | `SYNCCOORD` | 技术图 | 同步协调器 Sync Coordinator |
| CRED-ADAPTER | `CREDADP` | 技术图 | 凭据适配器 Credential Adapter |
| CRED-STORE | `CREDSTORE` | 技术图 | 系统凭据库（本机 · 信任域 A 内，非出域点） |
| ACCESS | `ACCESS` | 技术图 | 接入层 Access Layer |
| AUTH | `AUTH` | 技术图 | 请求级身份校验 Request-level Authentication |
| ZOD | `ZOD` | 技术图 | Zod 校验 Zod Validation |
| LOG-MASK | `REDACT` | 技术图 | 日志脱敏拦截器 Log Redaction |
| ERR-RESP | `ERRF` | 技术图 | 统一错误 / 降级响应（见上） |
| HEALTH | `HEALTH` | 技术图 | 服务状态检查 Service Health Check |
| TRACE | `TRACE` | 技术图 | 业务 trace 拦截器 |
| BIZ | `BIZ` | 技术图 | 业务模块层 Business Module Layer |
| Course / Dataset / Config / Sync / Index / Retrieval / Qa / Evaluation / Experiment / Report | `M_COURSE` … `M_REPORT` | 技术图 | NestJS 业务模块（定义见 §7） |
| DET-CORE | `D_LOC` / `D_DET` | 技术图 | 确定性核心（定位校验 / 确定性领域服务） |
| MODEL-ADAPTER | `M_DS` / `M_EMB` / `M_RR` | 技术图 | 模型适配层（DeepSeek / BGE-M3 / bge-reranker-v2-m3） |
| SUPA | `SUPA`（`DB` / `VEC` / `FTS` / `VAULT`） | 技术图 | Supabase PostgreSQL + pgvector（受管云数据服务） |
| EGRESS-SYNC | 边标签（`SYNCCOORD` → `AUTH`） | 技术图 | 同步出域（离开信任域 A） |
| EGRESS-MODEL | `LLMAPI` | 技术图 | 模型调用出域（离开信任域 B） |
| ENG-DELIVERY | `ENG` | 技术图 | 工程与交付层 Engineering & Delivery Layer |
| SYNC-HINT | `SYNCHINT` | 技术图 · 状态机子图 | 同步关闭 / 未同步 / 索引未 ready 的提示节点 |
| S0 / G1 / G2 / V1 / V2 / DEL / OK1–OK3 / NC1 / NC2 / ERR / VREC | 同左 | 技术图 · 状态机子图 | 状态机子图局部 id（不作跨文档稳定简称） |

### 3.2 可读版主图 Mermaid id 登记（FOMA-14，v1.2 新增）

| 图内 Mermaid id | 所在图 | 节点 / 含义 |
|---|---|---|
| WHO / T / R | 业务图（可读版 v0.1） | 谁在用：教师 `T` / 教研人员 `R` |
| QA / C1–C8 / NC | 业务图（可读版 v0.1） | 核心闭环（日常问答）步骤：导入讲义 → 解析并建立结构 → 校正结构 → 切分片段 → 按需同步并建立索引 → 检索并生成带引用的回答 → 校验引用 → 核对引用原文；`NC` 讲义未覆盖 |
| EV / E1–E6 | 业务图（可读版 v0.1） | 评测闭环（评测与实验）步骤：建评测集 → 固化配置 → 跑评测批次 → 评估引用质量 → 查看分析报告 → 调整后再评测 |
| SUP / P1–P3 | 业务图（可读版 v0.1） | 支撑能力：数据集与配置管理 `P1`、隐私与同步保护 `P2`、质量与可追溯 `P3` |
| FE / UI / ECH | 技术图（可读版 v2 定稿） | 前端层：界面（Next.js 页面 + Shadcn UI + Tailwind CSS）、图表（ECharts） |
| DESK / BFF / IPC / MAIN / PARSE / LWS | 技术图（可读版 v2 定稿） | 桌面端（本地边界）：本机 Next.js 服务 Route Handlers BFF、受控 IPC、Electron 主进程、文档解析、本地工作区 |
| BE / API | 技术图（可读版 v2 定稿） | 后端服务层：NestJS + Zod + MikroORM |
| AI / LC / DS / EMB / RR | 技术图（可读版 v2 定稿） | AI / RAG 层（模型环节，仅服务端调用）：LangChain.js、DeepSeek、BGE-M3、bge-reranker-v2-m3（可选） |
| DATA / AUTH / PG / VEC / FTS / RPC / STORAGE / RT / QUEUE / VAULT | 技术图（可读版 v2 定稿） | 数据与云服务层（Supabase 云端托管）：`AUTH` Supabase Auth、`PG` PostgreSQL + RLS、`VEC` pgvector HNSW、`FTS` 全文检索 GIN、`RPC` RPC / Database Functions、`STORAGE` Storage、`RT` Realtime、`QUEUE` Queues（pgmq）+ Cron（pg_cron）、`VAULT` Vault |
| ENG / ENG1 / ENG2 / TS / NODE / PNPM / TURBO / OXC / TEST / CI / FORGE / CLI / OBS | 技术图（可读版 v2 定稿） | 工程化与工具：TypeScript、Node.js 26、pnpm、Turborepo、oxc（oxlint + oxfmt）、Vitest + Playwright、GitHub Actions CI、Electron Forge、Supabase CLI、Supabase Logs & Advisors |

## 4. 校验、规则与降级出口

| 中文主名 | 英文名 | 稳定简称/代码标识 | 定义 | 易混/禁用词 | 来源 |
|---|---|---|---|---|---|
| 定位校验 | Localization Check | `localization_check` | 确定性校验：引用编号 ∈ 候选片段集合、引用原文逐字定位、页码一致 | 不含支持度判定 | P-模块4；T6 |
| 支持度判定 | Support Judgment | `support_judgment` | 判断结论是否被引用片段支持：完全支持 Fully Supported／部分支持 Partially Supported／不支持 Not Supported；模型初判／忠实度在**评测批次由 EvaluationModule 计算并写入评测批次校验记录**，**不参与在线门控、不决定删改引用**（在线问答不调用该模型环节）；评测人工复核写标注与裁决记录 | 不属于定位校验；不参与在线门控；不写进在线校验记录 | P-模块4；D1-业务；T6；D3-复核；v1.1（首领选 A） |
| 重生成一次 | Regenerate Once | `regenerate_once`（计数 `regenerated_count`） | 引用校验不通过时带反馈重生成一次 | 与模型超时／不可用重试分开（后者属模型适配层策略） | P-模块3；D1-业务 |
| 结果状态 | Outcome | `outcome` | 一次问答的结果状态，取值见 §6.4 | 完整枚举留详细设计；用户文案统一「讲义未覆盖」 | D1-业务；T8 |
| 讲义未覆盖 | Not Covered by Handout | `not_covered_by_handout` | 用户可见兜底文案与问题类型名；用于 R1、R2 及模型判定不覆盖 | 英文不用 handout not covered；只作用户文案，不作错误类型名 | P-模块3；D1-术语；T7 |
| R1 无召回 | No Retrieval | `R1` | 无召回 → 不调用**答案生成模型**，直接返回「讲义未覆盖」（outcome=`no_retrieval`）；可选查询改写、查询 embedding 若发生属模型调用并记入 trace | — | D1-业务；D1-技术；D3-复核 |
| R2 引用校验不通过 | Citation Check Failed | `R2` | 环节④ 内引用校验不通过 → 重生成一次（仅一次）；仍不通过 → 按引用条目逐条删除不通过项；**删除后无任何通过项** → 整答降级为「讲义未覆盖」响应（outcome=`citation_check_failed`），不返回无依据断言与无引用正文；「剩余项不支持整体结论」归评测侧支持度判定（模型初判 + 人工复核／裁决）处理，不参与在线门控 | 在线门控只走确定性项；不是「全部删除」；不返回无引用正文 | D1-业务；D3-复核；v1.1 |
| R3 同步关闭／离线 | Sync Off / Offline | `R3` | 本地确定性链路可用；索引构建、检索问答、评测批次、报告生成不可用并提示「需开启同步并联网」；不做本地检索兜底；同步开启但讲义未同步／索引未 ready → 问答不可用并提示（`HANDOUT_NOT_SYNCED`／`INDEX_NOT_READY`），不静默跳过 | 不等于完全离线仍可问答 | D1-业务；D1-技术；D2-批次；D3-复核 |
| R4 引用定位降级 | Citation Locate Degraded | `R4` | 本地无原件时只读展示引用原文与定位元数据，必须标注「未在本地原件中定位（降级展示）」，不得显示为已核对 | — | D1-业务 |
| 模型不可用／超时／限流 | Model Unavailable / Timeout / Rate Limited | `model_unavailable` | 统一错误码，不产生无依据引用，不落库半成品答案 | 与重生成一次分开 | D1-业务 |
| 批次创建前校验 | Pre-batch Validation | `HANDOUT_NOT_SYNCED`、`INDEX_NOT_READY` | 所需讲义版本未同步或索引未 ready 时拒绝创建评测批次并返回缺失清单；纳入 `contracts` 统一错误／降级码枚举 | 完整码表留详细设计 | D2-批次 |

## 5. 评估指标与判定

| 中文主名 | 英文名 | 稳定简称/代码标识 | 定义 | 易混/禁用词 | 来源 |
|---|---|---|---|---|---|
| 引用精确率 | Citation Precision | `citation_precision` | 引用准确性指标，统计单元为结论—引用对；公式与口径留详细设计 | 不写「引用准确率」 | P-模块4；T1–T10 |
| 引用召回率 | Citation Recall | `citation_recall` | 同上；公式与口径留详细设计 | — | P-模块4 |
| 引用 F1 | Citation F1 | `citation_f1` | 引用精确率与引用召回率的调和平均；公式留详细设计 | 不写「F1 值」作主名 | P-模块4 |
| 支持率 | Support Rate | `support_rate` | 按结论—引用对统计的支持比例；方向性口径：完全支持／部分支持计入主口径的方式留详细设计 | 与「回答忠实度」不可互换；与「无依据引用率」分别报告、非简单同义 | P-模块4；RAG 与评测意见；T1–T10 |
| 无依据引用率 | Unsupported Citation Rate | `unsupported_citation_rate` | 按结论—引用对统计的不支持比例；与支持率共用统计单元的细节留详细设计 | 不作「支持率」的同义词 | P-模块4；RAG 与评测意见 |
| 无依据引用 | Unsupported Citation | `unsupported_citation` | 单条被判为不支持的引用（结论—引用对中的引用项） | 单条概念与比率指标区分 | D1-术语；T7 |
| 检索命中率 | Retrieval Hit Rate (Hit@k) | `retrieval_hit_rate` | 金标证据映射片段是否被检索命中；k 取值留详细设计 | — | P-模块4；P-验证 |
| MRR | Mean Reciprocal Rank | `mrr` | 金标证据命中片段的平均倒数排名；口径留详细设计 | 保持缩写 MRR | P-模块4 |
| 回答忠实度 | Answer Faithfulness | `answer_faithfulness` | 按回答中的结论／断言统计是否被证据支持；须注明模型初判或人工金标判定；公式留详细设计 | 与「支持率」「无依据引用率」分母口径不同，不可互换 | P-模块4；RAG 与评测意见；D3-复核 |
| 错误类型 | Error Type | `error_type` | 评测错误归因分类，取值见 §6.3 | — | P-模块5；D1-业务 |

## 6. 枚举值

### 6.1 问题类型（`question_type`）

| 中文主名 | 英文名 | 稳定简称/代码标识 | 定义 | 易混/禁用词 | 来源 |
|---|---|---|---|---|---|
| 事实查询 | Factual Query | `factual_query` | 评测题项问题类型 | — | P-验证；D1-业务 |
| 概念定义 | Concept Definition | `concept_definition` | 同上 | — | 同上 |
| 过程解释 | Process Explanation | `process_explanation` | 同上 | — | 同上 |
| 对比分析 | Comparative Analysis | `comparative_analysis` | 同上 | — | 同上 |
| 跨章节综合 | Cross-chapter Synthesis | `cross_chapter_synthesis` | 同上 | — | 同上 |
| 讲义未覆盖 | Not Covered by Handout | `not_covered_by_handout` | 同上；未覆盖类题项另记是否正确拒答 | 与兜底文案同一中文串 | P-验证；D1-业务 |

### 6.2 支持度（`support_level`）

| 中文主名 | 英文名 | 稳定简称/代码标识 | 定义 | 易混/禁用词 | 来源 |
|---|---|---|---|---|---|
| 完全支持 | Fully Supported | `fully_supported` | 引用片段完全支持结论 | — | P-模块4 |
| 部分支持 | Partially Supported | `partially_supported` | 引用片段部分支持结论；主口径是否计入留详细设计 | — | P-模块4；RAG 与评测意见 |
| 不支持 | Not Supported | `not_supported` | 引用片段不支持结论 | — | P-模块4 |

### 6.3 错误类型（`error_type`）

| 中文主名 | 英文名 | 稳定简称/代码标识 | 定义 | 易混/禁用词 | 来源 |
|---|---|---|---|---|---|
| 未检索到证据 | Evidence Not Retrieved | `evidence_not_retrieved` | 错误类型：无召回或未检索到支撑证据 | — | P-模块5 |
| 检索到但未引用 | Retrieved but Not Cited | `retrieved_not_cited` | 错误类型：检索到证据但回答未引用 | — | P-模块5 |
| 引用页码错误 | Wrong Page Citation | `wrong_page_citation` | 错误类型：引用页码与原文不符 | — | P-模块5 |
| 引用片段不支持结论 | Cited Chunk Does Not Support Claim | `cited_chunk_does_not_support` | 错误类型：引用片段不支持所引结论 | — | P-模块5 |
| 回答遗漏证据 | Answer Omits Evidence | `answer_omits_evidence` | 错误类型：回答遗漏已检索到的证据 | — | P-模块5 |

### 6.4 结果状态（`outcome`）

| 中文主名 | 英文名 | 稳定简称/代码标识 | 定义 | 易混/禁用词 | 来源 |
|---|---|---|---|---|---|
| 已作答 | Answered | `answered` | 正常通过校验并返回带引用答案 | — | D1-业务；D1-术语 |
| 无召回 | No Retrieval | `no_retrieval` | 无召回，未调用答案生成模型，返回「讲义未覆盖」 | — | D1-业务；D3-复核 |
| 引用校验失败 | Citation Check Failed | `citation_check_failed` | 重生成一次仍不通过，逐条删引用；删除后无任何通过项则整答降级为「讲义未覆盖」响应，不返回无引用正文 | — | D1-业务；D3-复核 |
| 模型判定未覆盖 | Model Judged Not Covered | `model_judged_not_covered` | 生成或支持度判定认为片段不覆盖问题 | — | D1-业务；RAG 与评测意见 |

## 7. 技术栈：桌面端、前端、服务端与模型

| 中文主名 | 英文名 | 稳定简称/代码标识 | 定义 | 易混/禁用词 | 来源 |
|---|---|---|---|---|---|
| 信任域 A（本地） | Trust Domain A (Local) | `TRUST-A` | 本地边界：界面渲染进程（sandbox、无 Node / 文件权限）、本机 Next.js 服务（App Router + Route Handlers BFF，本机 Node 运行时，随 Electron 运行、不单独部署）、Preload / 受控 IPC、Electron 主进程、本地工作区（原始讲义、解析中间结果、片段、校正记录、导出产物、同步状态、评测集／配置本地草稿与已同步记录缓存）与系统凭据库（本地凭据，如有） | — | D1-技术；D3-复核；FOMA-14 |
| 信任域 B（云端） | Trust Domain B (Cloud) | `TRUST-B` | NestJS + Supabase（受管云服务：PostgreSQL + pgvector、Auth、Vault、Storage、Realtime、Queues、Cron、RPC 等）所在云端信任域 | — | D1-技术；D3-复核；FOMA-14 |
| 出域点（同步 / 模型调用） | Egress Point (Sync / Model Call) | `EGRESS-SYNC`、`EGRESS-MODEL` | 两处数据出域：① `EGRESS-SYNC` 按需同步（同步开关门控本地解析产物出域及依赖云端的能力；主进程经本机 BFF → HTTPS REST API → NestJS 推送变更集）；② `EGRESS-MODEL` 模型调用出域——发送问题文本、提示词、检索候选（重排）、片段与结论／引用原文（支持度／忠实度评判）；DeepSeek 为第三方 API（确定出域点）；BGE-M3／重排部署形态（信任域 B 自部署 vs 托管 API）留详细设计，走托管 API 同属第二出域点 | 本机 BFF → NestJS 业务 API 属受鉴权约束的业务通路，不属同步数据出域；模型调用不等同于出域到 Supabase | D1-技术；D3-复核；FOMA-14 |
| 本机 Next.js 服务（BFF） | Local Next.js Server (BFF, Route Handlers) | `BFF` | 随 Electron 在本机运行（本地边界、不单独部署）：承载界面、统一转发界面与主进程的后端请求到 NestJS（HTTPS REST API + Supabase JWT）、管理 Supabase Auth 会话（`supabase-js` + `@supabase/ssr`，publishable key）、订阅 Realtime 私有频道并转 SSE 给界面 | 不做模型调用；不持 secret key；渲染进程不直连任何 Supabase 服务 | FOMA-14；负责人 Q1 / Q2 答复 |
| Electron 主进程 | Electron Main Process | `MAIN` | 唯一本地权限持有者：本地文件导入、解析工作单元、结构建模与人工校正、共享确定性包（本地部分）、本地工作区、同步协调器（按需同步经本机 BFF 转发）、凭据适配器 | 不简称「后端」 | D1-技术；D3-复核；FOMA-14 |
| preload 受控桥 | Preload Bridge (contextBridge) | `PRELOAD` | 领域级白名单方法，不暴露 raw ipcRenderer、通用 fs、任意路径 | 与「受控 IPC」区分（桥 vs 通道机制） | 客户端意见；D1-技术 |
| 受控 IPC | Controlled IPC | `IPC` | 渲染进程 → preload → 主进程的受控调用机制：分域白名单通道 + Zod 契约 + 统一结果封装 | — | P-技术栈；D1-技术 |
| 渲染进程 | Renderer Process | `RENDERER` | Next.js 页面（App Router）+ Shadcn UI + Tailwind CSS + ECharts；sandbox、无 Node / 文件权限；经本地同源请求调用本机 BFF，不直连任何 Supabase 服务（数据库、Storage、Auth、Realtime 均不直连） | 不再使用「Next.js 静态导出 / 渲染进程直连 NestJS」旧口径 | D1-技术；FOMA-14 |
| Next.js（App Router，本机服务） | Next.js (App Router, Local Server) | `NEXT` | 前端框架 + 本机 BFF 载体：Next.js 页面（App Router）+ Route Handlers 做 BFF 转发；随 Electron 在本机运行（本地边界、不单独部署） | 不再写「静态导出」；旧口径 `NEXT` 静态导出归档 | D1-技术；FOMA-14 |
| Shadcn UI | Shadcn UI | `SHADCN` | 界面组件库 | — | P-技术栈 |
| Tailwind CSS | Tailwind CSS | `TAILWIND` | 样式基础（与 Shadcn UI 配合） | — | FOMA-14；负责人技术栈口径 |
| ECharts | ECharts | `ECHARTS` | 图表渲染；PNG／CSV 客户端导出，PDF 经主进程 printToPDF 另存；指标口径与聚合不在客户端重复实现 | — | P-技术栈；D1-技术 |
| 本地工作区 | Local Workspace | `WORKSPACE` | 主进程独占：原始讲义、解析中间结果、规范化正文段落序列、片段、校正记录、导出产物、同步状态，并增列「评测集／配置本地草稿、已同步问答／校验／评测记录的本地缓存」（支撑 R3 离线定位校验与统计） | — | P-模块7；D1-技术；D3-复核 |
| 解析工作单元 | Parse Worker | `PARSE-WORKER` | 主进程内运行 pdfjs-dist、mammoth、officeparser | 服务端不解析原始文件 | D1-技术；客户端意见 |
| 同步协调器 | Sync Coordinator | `SYNC-COORD` | 主进程内：持同步开关权威状态（默认关闭）、维护待同步变更集、经本机 BFF 推送／重试／回写同步状态；开关关闭时不发起任何同步请求 | — | D1-技术；客户端意见；D3-复核；FOMA-14 |
| 凭据适配器 | Credential Adapter | `CRED-ADAPTER` | 主进程内访问本机系统凭据库（仅本地凭据，如有）；Supabase Auth 会话由本机 BFF 经 `@supabase/ssr` 管理，不再由主进程保存 refresh 凭据 | — | D1-技术；FOMA-14 |
| 系统凭据库 | OS Credential Store | `CRED-STORE` | 本地凭据存储（仅本地凭据，如有）；Supabase Auth 会话由 BFF 服务端管理，Supabase secret key 与模型 API Key 只存 Supabase Vault／服务端运行时，不进本地工作区、渲染进程、日志与代码 | 与 Supabase Vault 分列 | P-模块7；D1-技术；D3-复核；FOMA-14 |
| 访问令牌 | Access Token | `access_token` | Supabase Auth 签发的 JWT access token（非对称签名）；BFF 转发业务请求时携带，NestJS 经 JWKS / getClaims 校验；不下发至渲染进程页面脚本 | 与刷新凭据区分；旧「access token 仅内存、经受控 IPC 按需获取」口径已废弃 | D2-鉴权；FOMA-14 |
| 刷新凭据 | Refresh Credential | `refresh_credential` | Supabase Auth 签发的 refresh token（凭据）；由本机 Next.js BFF 经 `@supabase/ssr` / `supabase-js` 管理会话与刷新，不下发至渲染进程页面脚本、不进日志 | 旧「仅存主进程系统凭据库、401 经 IPC 刷新」口径已废弃 | D2-鉴权；FOMA-14 |
| 接入层 | Access Layer | `ACCESS` | NestJS 接入层：校验 Supabase JWT（JWKS / getClaims）、Zod 校验、日志脱敏拦截器、统一异常／降级响应、服务状态检查、业务 trace | — | D1-技术；FOMA-14 |
| 请求级身份校验 | Request-level Authentication | `JWT-VERIFY`（可读版主图并入 `API`；骨架版 id `AUTH` 已归档） | NestJS 校验 Supabase Auth 签发的 JWT（JWKS / getClaims）→ userId／workspaceId／角色 claims；服务端只认 JWT，不信任客户端自报身份；workspace 成员／邀请留详细设计 | 与 RLS 并列两道防线；可读版主图 `AUTH` 指 Supabase Auth（§3.2） | P-模块7；D1-技术；D2-鉴权；D3-复核；FOMA-14 |
| Zod 校验 | Zod Validation | `ZOD` | 四处：API 入参、模型结构化输出、数据集导入、启动期配置；schema 与类型在共享 `contracts` 包同源（IPC 入出参亦复用） | — | D1-技术；D3-复核 |
| 日志脱敏拦截器 | Log Redaction Interceptor | `LOG-MASK` | 横切所有请求；运行日志只记脱敏元数据，不含密钥与讲义正文 | — | D1-技术 |
| 统一异常／降级响应 | Unified Error / Degradation Response | `ERR-RESP` | 统一错误码与降级响应；如 `HANDOUT_NOT_SYNCED`、`INDEX_NOT_READY` | 完整错误码枚举留详细设计 | D1-技术；D2-批次 |
| 服务状态检查 | Service Health Check | `HEALTH` | 轻量检查节点：不触发真实模型调用、不泄露密钥／连接串／模型供应商配置 | — | D1-技术 |
| 业务模块层 | Business Module Layer | `BIZ` | NestJS 业务模块层，模块见下 | — | D1-技术 |
| Course 模块 | Course Module | `Course` | 课程、讲义、讲义版本 | — | D1-技术；D2-模块 |
| Dataset 模块 | Dataset Module | `Dataset` | 评测集版本、评测题项、标注与裁决记录 | — | D1-技术 |
| Config 模块 | Config Module | `Config` | 配置快照、基线复制、提示词版本 | — | D1-技术 |
| Report 模块 | Report Module | `Report` | 报告聚合查询与下钻 | — | D1-技术 |
| Sync 模块 | Sync Module | `Sync`（`SyncModule`） | 同步接收：变更集接收、鉴权、Zod 校验、幂等，写同步记录与状态；落元数据／结构树／规范化正文段落／片段文本，状态 `pendingIndex` | 与 Index 模块区分：Sync 只接收，Index 是索引唯一写入方 | D2-模块 |
| Index 模块 | Index Module | `Index`（`IndexModule`） | 索引唯一写入方：确定性预分词生成 tsvector + BGE-M3 1024 维向量，记录 embedding 模型版本与分词器版本，置 `ready`；片段变化触发增量／重建 | — | D2-模块 |
| Retrieval 模块 | Retrieval Module | `Retrieval` | 混合召回、RRF 融合、确定性综合排序（相似度 + 章节邻近性）、可选模型重排、top 5～8；与 Index 共用同一确定性分词器及同一锁定版本 | — | D1-技术；D3-复核 |
| Qa 模块 | Qa Module | `Qa` | 问答编排：提示（绑定配置快照／提示词版本）→ 生成 → 结构化输出 → 确定性引用校验门控 → 重生成一次／降级 → 写问答记录与在线校验记录（定位校验结果 + outcome，含重生成记录）；不调用模型做支持度初判／忠实度 | 在线门控不含模型支持度；在线校验记录不含支持度结果 | D1-技术；D3-复核；v1.1（首领选 A） |
| Evaluation 模块 | Evaluation Module | `Evaluation` | 评测批次评估：与问答共享确定性定位校验 + 模型支持度初判／忠实度（写入评测批次校验记录，不参与在线门控）；指标统计、错误归因；「剩余项不支持整体结论」等支持度判定在此处理（不属在线门控） | — | D1-技术；D3-复核；v1.1 |
| Experiment 模块 | Experiment Module | `Experiment` | 评测批次执行、配置快照绑定、实验对比（切分预算／重排开关／引用提示）、失败案例归因 | — | D1-技术 |
| 确定性核心 | Deterministic Core | `DET-CORE` | 服务端自研 TS 领域服务：定位校验、RRF 融合、相似度 + 章节邻近性综合排序、指标统计、错误归因、配置快照比对；数据库召回查询本身也是确定性查询 | 不属于模型环节 | D1-技术；D3-复核 |
| 共享确定性包 | Shared Deterministic Package | `DET-PKG` | Turborepo 内共享 TS 包：结构建模、结构感知切分 + 固定长度基线切分、稳定编号，以及定位校验 + 指标统计／错误归因等离线可用确定性能力；桌面主进程执行本地部分，服务端确定性核心与评测链路复用同一实现 | 共享纯函数逻辑，不是原始文件解析 | D1-技术；D3-复核 |
| 固定长度切分基线 | Fixed-length Chunking Baseline | `baseline_fixed_chunking` | 基线切分器：500／800／1000 字、重叠 100 字；在已入库规范化正文段落序列上重切 | 不与「配置基线 Configuration Baseline」混淆 | P-验证；D2-同步 |
| 模型适配层 | Model Adapter | `MODEL-ADAPTER` | 唯一模型调用处：LangChain.js 做调用与结构化输出解析；五处模型调用：查询改写（可选）、向量化 Embedding、可选重排 Rerank、生成、支持度初判／忠实度 | 不承担 RRF、定位校验、指标统计 | D1-技术；T1–T10 |
| 查询改写（可选） | Query Rewriting (Optional) | `query_rewriting` | 模型环节（可选）；改写后仍无召回才返回「讲义未覆盖」；发生即记入 trace | — | P-约束；D1-技术；D3-复核 |
| 向量化 | Embedding | `embedding` | BGE-M3 1024 维；入库时对片段、查询时对问题各一次；记录 embedding 模型版本 | 中文主名不用「嵌入」 | P-技术栈；D1-技术 |
| 综合排序（确定性） | Deterministic Composite Ranking | `composite_ranking` | 按相似度 + 章节邻近性综合排序（确定性） | 与可选模型重排 Rerank 分开标注 | P-模块3；D3-复核 |
| 重排（可选） | Rerank (Optional) | `rerank` | bge-reranker-v2-m3，可选（模型环节）；开关与版本进配置快照 | — | P-技术栈；D1-技术 |
| 生成 | Generation | `generation` | DeepSeek（OpenAI 兼容接口）生成答案 | — | P-模块3 |
| 支持度初判／忠实度评判 | Support Pre-judgment / Faithfulness Judgment | `support_prejudgment` | 模型环节（归 EvaluationModule）：在评测批次计算并写入评测批次校验记录；不参与在线门控、不决定删改引用；评测可由人工复核／裁决 | 在线问答不调用；仍属模型调用五处之一，不新增第六处 | D1-技术；D1-业务；D3-复核；v1.1（首领选 A） |
| LangChain.js | LangChain.js | `LANGCHAIN` | 服务端模型适配层内的模型调用与结构化输出解析库 | 不承担切分、RRF、重排打分、定位校验与统计 | P-技术栈；RAG 与评测意见 |
| DeepSeek | DeepSeek | `DEEPSEEK` | 默认大模型，OpenAI 兼容接口；第三方 API（确定出域点） | — | P-技术栈；D3-复核 |
| BGE-M3 | BGE-M3 | `BGE-M3` | 向量模型，1024 维；部署形态（信任域 B 自部署 vs 托管 API）留详细设计，托管 API 同属第二出域点 | — | P-技术栈；D3-复核 |
| bge-reranker-v2-m3 | bge-reranker-v2-m3 | `RERANKER` | 可选重排模型；部署形态留详细设计，托管 API 同属第二出域点 | — | P-技术栈；D3-复核 |
| 全栈 TypeScript | Full-stack TypeScript | `TYPESCRIPT` | 全栈语言；工程化内容以图注标注，不占业务主链路 | — | P-技术栈 |
| 工程化与工具 | Engineering & Tooling | `ENG-DELIVERY` | 贯穿各层、不占业务主链路：TypeScript、Node.js 26（按 `.nvmrc`）、pnpm、Turborepo monorepo、oxc（oxlint + oxfmt）、Vitest + Playwright、GitHub Actions CI、Electron Forge、Supabase CLI、Supabase Logs & Advisors；`packages/contracts`、共享确定性包 `@handout/deterministic`（DET-PKG） | 不占架构主层；不做部署 / CD | D1-技术；D3-复核；FOMA-14 |
| Turborepo | Turborepo | `TURBOREPO` | monorepo 任务编排（共享确定性包、contracts 包） | 同上 | 草案；D1-技术 |
| Node.js 26 | Node.js 26 | `NODE26` | 运行时版本，按仓库 `.nvmrc`（26）定稿；README / CONTRIBUTING / docs/ci 的旧 22 口径由 FOMA-15 同步 | 不再写「版本待确认」 | FOMA-14；负责人确认 |
| pnpm | pnpm | `PNPM` | 包管理 | — | FOMA-14；负责人确认 |
| oxc（oxlint + oxfmt） | oxc (oxlint + oxfmt) | `OXC` | Lint（`oxlint`）与格式化（`oxfmt`）；替代旧 ESLint + Prettier 口径 | 不再写 ESLint + Prettier 为实现选型 | FOMA-14；负责人确认 |
| Vitest | Vitest | `VITEST` | 单元 / 集成测试框架 | — | FOMA-14；负责人确认 |
| Playwright | Playwright | `PLAYWRIGHT` | E2E 测试（Electron E2E） | — | FOMA-14；负责人确认 |
| Electron Forge | Electron Forge | `FORGE` | 桌面应用打包（替代旧 electron-builder 口径） | 弃用 electron-builder | FOMA-14；负责人确认 |
| MikroORM | MikroORM | `MIKROORM` | NestJS + PostgreSQL / Supabase 的 ORM（`@mikro-orm/core` / `@mikro-orm/nestjs` / `@mikro-orm/postgresql`）；NestJS 经 MikroORM 直连 Postgres | 不向前端暴露 PostgREST / Data API | FOMA-14；负责人确认 |
| Supabase CLI | Supabase CLI | `SUPABASE-CLI` | 本地开发栈（`supabase start`）、迁移生成、类型生成（`gen types`）；不做 `db push` 类自动上线 / CD；迁移走 `supabase/migrations/` 只前进不回改 | — | FOMA-14；Q-29 |
| Supabase Logs & Advisors | Supabase Logs & Advisors | `OBS` | Dashboard Logs（API / Postgres / Auth / Storage / Realtime）+ Advisors（RLS、索引、函数 `search_path` 建议）；用于排障与安全检查，不替代应用脱敏日志 | 严禁讲义正文 / 提示词 / 密钥进日志 | FOMA-14；Q-29 |
| contracts 共享包 | Contracts Package | `contracts`（`packages/contracts`） | Zod schema 与类型的单一事实来源：API 入参、模型结构化输出、数据集导入、IPC 入出参、启动期配置共用；统一错误／降级码枚举并入其中 | — | 定稿；D2-批次；D3-复核 |

## 8. 数据、检索与安全

| 中文主名 | 英文名 | 稳定简称/代码标识 | 定义 | 易混/禁用词 | 来源 |
|---|---|---|---|---|---|
| Supabase PostgreSQL + pgvector | Supabase PostgreSQL + pgvector | `SUPA`（技术图 `PG` / `VEC` / `FTS`） | 云端托管数据层（信任域 B 内的受管云服务）：PostgreSQL 业务表 + RLS、pgvector HNSW 向量索引、全文检索（tsvector + GIN） | 不是自建内网；不向前端暴露 PostgREST / Data API | P-技术栈；D3-复核；FOMA-14 |
| Supabase Auth | Supabase Auth | `SUPABASE-AUTH`（技术图 id `AUTH`） | 唯一认证入口：注册登录、签发 / 刷新 JWT（access token + refresh token，非对称签名）；BFF 经 `@supabase/ssr` / `supabase-js` 管会话与刷新；NestJS 经 JWKS / getClaims 校验 | 取代自研「统一 Bearer JWT（access token 仅内存 / refresh 仅主进程）」方案；不使用旧 anon / service_role key | FOMA-14；负责人口径 |
| Custom Access Token Hook | Custom Access Token Hook（自定义 claims） | `CLAIMS-HOOK` | 签发 JWT 时注入 `workspace_ids`、角色等自定义 claims，供 RLS 与 NestJS 请求级校验共用；claims 来源限 `workspace_members` / `raw_app_meta_data`，**不得用 `user_metadata`**；hook 函数只授权 `supabase_auth_admin`，撤销 anon / authenticated / public 权限 | claims 不放密钥、不放大段个人信息 | FOMA-14；Q-29 |
| publishable key / secret key | Publishable Key / Secret Key | `publishable_key`、`secret_key` | Supabase 新版 API Key：publishable key 用于 BFF 客户端（Auth 会话），secret key 仅服务端（NestJS / 服务器运行时）；旧 `anon` / `service_role` key 不再使用（官方计划 2027 年初弃用） | secret key 不进渲染进程、日志、代码与本地工作区 | FOMA-14；负责人口径 |
| Postgres RPC / Database Functions | Postgres RPC / Database Functions | `RPC` | 混合检索候选召回（`match_chunks_vector` / `match_chunks_fts`）+ 评测 sum / count 聚合；一律 `SECURITY INVOKER` + 固定 `search_path`，不经 PostgREST 暴露；RRF 融合、重排打分、指标统计、引用定位校验仍在 `@handout/deterministic` TS 包（不双实现） | 不在 SQL 里再实现一份确定性逻辑；不经 Data API 暴露 | FOMA-14；Q-29 |
| Supabase Storage | Supabase Storage | `STORAGE` | 私有桶存报告导出产物（PNG / CSV / PDF）与非敏感共享文件（含用户主动导入、经服务端校验不含原始讲义本体的评测集 CSV / JSON 原件）；Storage RLS + 短时签名 URL；含引文先由服务端脱敏；仅服务端写入、不提供通用上传接口 | **绝不上传原始讲义文件、原始版面 / 坐标、解析临时文件、片段原文**；同步关闭零上传 | FOMA-14；Q-29 |
| Supabase Realtime | Supabase Realtime | `RT` | 私有频道 Broadcast 推送评测批次进度 / 同步状态（只读通知，只推计数状态，不推问题、答案、讲义原文）；由 BFF 服务端以用户 JWT 订阅后转 SSE 给界面；不可用时降级轮询 / 手动刷新；不承载问答流式输出 | `realtime.messages` 按 workspace + topic 写 RLS | FOMA-14；Q-29 |
| Supabase Queues（pgmq） | Supabase Queues (pgmq) | `QUEUE` | 评测批次与索引重建的持久队列（至少一次投递、可见性超时、归档）；NestJS `ExperimentModule` / `IndexModule` 为唯一消费者；批次记录与入队同事务；幂等键 `(batch_id, item_id)`；在线问答与同步写入不走队列 | pgmq 相关 schema 不对 anon / authenticated 开放；不做模型调用 | FOMA-14；Q-29 |
| Supabase Cron（pg_cron） | Supabase Cron (pg_cron) | `CRON`（技术图与 pgmq 合并节点 `QUEUE`） | 库内定时维护：过期业务 trace / 导出产物 / 幂等键清理、超时 `pendingIndex` 扫描、汇总刷新 | 不做业务评测调度、不隐式触发评测、不发外部 HTTP、不调模型 | FOMA-14；Q-29 |
| PostgREST / Data API | PostgREST / Data API | —（不采用） | 不向前端暴露业务表 Data API；NestJS 用 MikroORM 直连 Postgres 并调用函数 | 唯一数据访问入口为 NestJS（BFF 转发业务请求） | FOMA-14；Q-29 |
| Edge Functions | Edge Functions | —（本期不采用） | 本期不用于承载业务：避免在 NestJS 主服务外出现第二个服务端入口；后续如出现真实 webhook 场景再由负责人指定后评估 | 不采用 | FOMA-14；Q-29 |
| 向量索引（HNSW） | HNSW Vector Index | `PGVEC` | pgvector HNSW 索引；参数与距离函数（cosine）留详细设计 | — | P-技术栈；D1-技术 |
| 全文检索（GIN + tsvector） | Full-text Search (GIN + tsvector) | `FTS` | 入库时确定性预分词写入 tsvector 列 + GIN 索引，检索用 simple 字典 + ts_rank；Index 与 Retrieval 共用同一分词器及同一锁定版本 | 具体分词器（bigram vs 词典）与权重留详细设计 | P-技术栈；D1-技术；D3-复核 |
| 预分词 | Pre-tokenization | `pre_tokenization` | 入库与查询侧使用同一分词器、同一版本做确定性预分词 | 不能入库一种、查询走库默认解析器 | D1-技术；RAG／服务端意见 |
| 分词器版本 | Tokenizer Version | `tokenizer_version` | 分词器名称 + 词典／规则版本，写入配置快照与索引元数据；版本变化全量重建 tsvector | — | D1-技术；D3-复核 |
| 混合检索 | Hybrid Retrieval | `hybrid_retrieval` | pgvector 向量召回 ∥ PostgreSQL 全文召回 | — | P-模块3 |
| RRF 融合 | Reciprocal Rank Fusion (RRF) | `rrf` | 确定性按排名融合；常数 k 留详细设计 | 不是模型调用 | P-模块3；D1-技术 |
| 章节邻近性重排 | Section-proximity Reranking | `section_proximity` | 确定性打分，按相似度与章节邻近性综合排序；公式留详细设计 | 与模型重排 Rerank 区分 | P-模块3；D1-技术；D3-复核 |
| 行级安全 | Row-Level Security (RLS) | `RLS` | Supabase 每请求事务内 `SET LOCAL role/claims` + 应用层显式 workspace 过滤（纵深防御）；隔离粒度 workspace | 「RLS 兜底」是注记；标注／裁决硬规则不进 RLS | P-模块7；D1-技术；D2-鉴权 |
| Supabase Vault | Supabase Vault | `VAULT` | 云端服务端密钥的运行时来源（Supabase 服务凭据、模型 API Key） | 与系统凭据库分列；密钥不进渲染进程、日志、代码、本地工作区 | P-模块7；D1-技术；D3-复核 |
| 幂等写入 | Idempotent Upsert | `idempotent_upsert` | Sync 模块按幂等键写入云端；幂等键（讲义版本 + Chunk ID／结构节点 ID）、增量／全量策略留详细设计 | — | D1-技术；D2-模块；D3-复核 |
| 业务 trace | Business Trace | `biz_trace` | 入 Supabase 的可回放记录（受 RLS 约束）：配置快照 id、检索结果、生成结果、校验结果、重生成标记、outcome、批次 id | 与运行日志分开：日志只记脱敏元数据 | D1-技术；D3-复核 |
| 可观测锚点 | Observability Anchors | `requestId`、`workspaceId`、`datasetVersion`、`configSnapshotId`、`batchId`、`outcome`、`regeneratedCount`、`syncState`、`errorCode` | 统一命名的可观测字段 | — | D1-技术 |

## 9. 范围外／非目标

| 中文主名 | 英文名 | 稳定简称/代码标识 | 定义 | 易混/禁用词 | 来源 |
|---|---|---|---|---|---|
| 扫描版 PDF OCR | OCR for Scanned PDF | `out_of_scope:ocr` | 不做；导入时明确报错 | 不是待办 | P-约束；D1-业务 |
| 手写批注 | Handwritten Annotation | `out_of_scope:handwriting` | 不做 | — | P-约束；D1-业务 |
| 图片公式识别 | Image Formula Recognition | `out_of_scope:formula_ocr` | 不做 | — | P-约束；D1-业务 |
| 学生端 | Student Client | `out_of_scope:student` | 不做 | — | P-约束 |
| 移动端 | Mobile Client | `out_of_scope:mobile` | 不做 | — | P-约束 |
| 管理员后台 | Admin Console | `out_of_scope:admin` | 本期不设管理员 | — | D1-业务 |
| 多租户组织管理 | Multi-tenant Organization Management | `out_of_scope:multitenant` | 不做 | — | D1-业务 |
| 原始讲义文件上传 | Raw Handout File Upload | `out_of_scope:raw_upload` | 同步对象不含原始讲义文件本体，列为非目标 | 与「规范化正文段落序列」区分 | D1-业务；D2-同步 |

## 10. 术语裁决记录（T1–T10）

| 编号 | 冲突点 | 定稿主名 | 依据／禁用词 |
|---|---|---|---|
| T1 | 片段英文：Segment（客户端）vs Chunk | 文本片段 **Chunk**；片段检查 Chunk Inspection；代码 `chunk` | 与「结构感知切分 Chunking」「Chunk ID」成体系；停用 Segment / Fragment / 分块 / 文本块。 |
| T2 | 人工校正 / 结构校正 / 结构人工校正 | **人工校正 Manual Correction**（动作）；**人工校正记录 Manual Correction Record**（对象，可简称校正记录） | 对齐项目描述原文；停用「结构校正」「结构校正记录」。 |
| T3 | 配置版本 / 配置快照 / 配置基线 / 评测配置 | **配置快照 Configuration Snapshot**（对象）；**配置基线 Configuration Baseline**（快照角色）；`config_version` 仅版本标识 | 固化产物是快照，基线是被标为对照基准的快照角色；停用「评测配置」。 |
| T4 | 评测运行 / 评测批次 / 实验 / 评测实验 | **评测批次 Evaluation Batch** 唯一；**实验 Experiment**（对比 / 消融） | 与草案主名一致；停用「评测运行」「评测实验」。 |
| T5 | 问题 / 评测题项 / 交互提问 / 问答记录 / 会话 | **评测题项 Evaluation Item**、**交互提问 Interactive Query**、**问答记录 QA Record** | 避免「问题」一词双义；「会话」只作界面历史分组概念。 |
| T6 | 引用校验 / 定位校验 / 支持度判定 / 引用定位 | **引用校验 Citation Validation**（在线门控仅确定性项）⊃ **定位校验 Localization Check**（确定性）；**支持度判定 Support Judgment**；界面按钮「定位原文 Locate Source」 | 对齐项目描述；「引用校验不通过」是重生成触发条件，与定位校验分层；支持度不参与在线门控。 |
| T7 | 讲义未覆盖 / 无依据引用 / 重生成一次 | **讲义未覆盖 Not Covered by Handout**；**无依据引用 Unsupported Citation**；**无依据引用率 Unsupported Citation Rate**；**重生成一次 Regenerate Once**；**校验记录 Validation Record** | 对齐项目描述与测试建议；英文不用 `handout not covered`。 |
| T8 | 结果状态 outcome | **结果状态 Outcome**（字段 `outcome`：`answered` / `no_retrieval` / `citation_check_failed` / `model_judged_not_covered`） | 用户文案统一「讲义未覆盖」，数据侧按 outcome 归因；枚举维护留详细设计。 |
| T9 | 评测集 / 数据集 / 评测数据集版本 / 数据集版本 | 支撑域名保留 **数据集与配置管理**；被版本化与评测的对象主名 **评测集版本 Evaluation Dataset Version**（可简称评测集） | 对齐验证方案「150 题评测集」。 |
| T10 | 其余客户端术语 | 接受入表：解析工作单元 Parse Worker、Preload 桥 Preload Bridge、受控 IPC Controlled IPC、结构树 Structure Tree、同步状态 Sync Status；界面名不列入术语表（见 `tech-stack-architecture.md` 节点说明） | 业务架构图不出现实现词与界面细节。 |

**2027-01-01 首领确认更正与复核补充**：新增术语 **规范化正文段落序列 Normalized Paragraph Sequence**（代码标识 `normalized_paragraph_sequence`）；复核「评测批次」为唯一主名、对象主名用「实验」、「评测实验」不作独立主名；并入 `docs/architecture/` 时已按首领「架构师复核意见采纳与定稿口径更正」更新 R1、R2、引用校验、支持度判定、共享确定性包、本地工作区、出域点、按需同步与 R3（来源代号 `D3-复核`）。

**2027-01-01 FOMA-14 可读版定稿口径同步（v1.2）**：认证由自研 Bearer JWT 改为 **Supabase Auth**（BFF 经 `@supabase/ssr` / `supabase-js` 管会话与刷新，NestJS 经 JWKS / getClaims 校验；publishable key 客户端 / secret key 仅服务端；旧 anon / service_role key 与「access token 仅内存 / refresh 仅主进程」口径废弃）；前端由「Next.js 静态导出」改为 **Next.js App Router 本机服务 + Route Handlers BFF**（随 Electron 本地运行、不单独部署；界面与主进程请求统一经本机 BFF → HTTPS REST API → NestJS）；后端补 **MikroORM**；桌面打包由 electron-builder 改为 **Electron Forge**；Node 26、pnpm、oxc（oxlint + oxfmt）、Vitest + Playwright 入表；Supabase 服务清单（Auth + Custom Access Token Hook、RPC、Storage、Realtime、Queues / pgmq、Cron / pg_cron、Logs & Advisors、CLI）入表，**Edge Functions 本期不采用、不向前端暴露 PostgREST / Data API**；§3.1 骨架版节点 id 保留为跨文档稳定简称，可读版主图 id 见 §3.2（来源代号：FOMA-14 / Q-29 / Q-30）。
