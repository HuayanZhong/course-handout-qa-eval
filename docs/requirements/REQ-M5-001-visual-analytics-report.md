# 需求规格：模块 5 · 可视化分析报告（REQ-M5-001）

- 需求编号：**REQ-M5-001**
- 名称：模块 5 · 可视化分析报告（报告汇总 → 维度下钻 → 多批次对比 → 导出 PNG / CSV / PDF）
- 状态：**定稿**（2027-01-02；需求澄清 issue：FOMA-35；待 OpenSpec 负责人写变更计划细化接口与实现）
- 作者：产品经理
- 对应范围：核心模块 5「可视化分析报告」；环节⑥ 可视化分析报告（`REPORT`）；泳道二「评测与实验」的「⑤ 看分析报告」与「⑥ 调优复测」的对比展示面
- 口径依据（单一事实来源，本需求不得推翻其已定约束）：`docs/architecture/glossary.md`（`report`、`metric`、`error_type`、`outcome`、`evaluation_result`、`validation_record`、`support_judgment`、`eval_batch`、`config_snapshot`、`baseline`、`gold_evidence` 等）、`docs/architecture/decisions.md`（Q-01、Q-03、Q-07、Q-11、Q-14、Q-15、Q-16、Q-17、Q-18、Q-19、Q-21、Q-25、Q-27、Q-28、Q-29、Q-30、Q-31）、`docs/architecture/deferred-design.md`（DD-05、DD-07、DD-13、DD-14、DD-15、DD-16、DD-17、DD-20、DD-22、DD-24、DD-26、DD-29、DD-32）、`docs/architecture/tech-stack-architecture.md`（§1 前端层 `UI` / `ECH`、§3 节点说明 `API` / `STORAGE` / `RT` / `QUEUE`、§4.1 边界、§4.3 确定性 / 模型分界、§4.4 Supabase 云服务清单、§5 数据流 7、§6 可验证不变量 8）、`docs/architecture/business-architecture.md`（图 B ⑤「看分析报告」、口径补充「错误归因 / 离线边界」）、`packages/contracts/src/errors/codes.ts`（错误码 `REPORT_NOT_READY` / `REPORT_NOT_FOUND` / `EXPORT_FAILED` / `EXPORT_UNAVAILABLE` 等）、`packages/contracts/src/errors/outcome.ts`、`docs/requirements/REQ-M3-001-rag-qa.md`（FOMA-32 定稿）、`docs/requirements/module-2-structure-aware-chunking.md`（FOMA-31 定稿）、前端需求 `REQ-FE-001`（FOMA-33 定稿，报告页与导出基线）
- 术语：严格遵循 `docs/architecture/glossary.md` 中文主名（可视化分析报告 `report`、评测批次 `eval_batch`、评测集版本 `eval_dataset_version`、配置快照 `config_snapshot`、配置基线 `baseline`、金标证据 `gold_evidence`、评测题项 `eval_item`、结论—引用对 `claim_citation_pair`、指标 `metric`、错误类型 `error_type`、结果状态 `outcome`、支持度判定 `support_judgment`、校验记录 `validation_record`、失败案例、样本量 / 均值 / 置信区间等）；本需求不新增架构术语，报告记录字段名、路由名均为语义占位，最终以 `@handout/contracts` 与 OpenSpec 计划为准。
- 模型口径：**本模块执行链路零模型调用**——报告生成、查询、聚合、对比、导出全部为确定性计算，不调用生成 / 向量 / 重排模型，不访问模型服务（`EGRESS-MODEL` 与本模块无关）；评测批次的支持度判定 / 忠实度模型初判归模块 4（`EvaluationModule`），本模块只读其落库的评估结果与评测批次校验记录，并复用 `@handout/deterministic` 的同一套指标 / 统计 / 错误归因实现。

**结论先行**：本模块 P0 交付云端 `ReportModule` 的**只读、确定性**报告能力与前端报告页数据契约：对**已完成**（`completed`）的评测批次固化 1 份不可变报告，给出 **8 项核心指标**（引用精确率、引用召回率、引用 F1、支持率、无依据引用率、检索命中率、MRR、回答忠实度）的**样本量 / 均值 / 置信区间**（默认 95%）、四值 `outcome` 分布、未覆盖类题项正确拒答统计、支持度判定**来源标注**（模型初判 / 人工金标 / 混合 / 来源未知）、**五类错误类型**计数与占比；按**课程 / 讲义 / 章节 / 问题类型 / 评测批次**五维度汇总；**下钻**到评测题项、结论—引用对与片段定位元数据；**失败案例**入口；**PNG / CSV 客户端本地导出**（P0）与**本地 PDF（主进程 `printToPDF`）**（P1）。P1 交付**多批次 / 实验对比**（服务端）与**服务端导出产物**（CSV / PDF，入 Supabase Storage 私有桶，**含引文强制脱敏**，经本机 BFF 同源下载，短时签名 URL 不下发渲染进程）。报告链路零模型调用、零随机；同步关闭 / 离线时报告不可用并提示「需开启同步并联网」（R3，本地已另存导出产物可离线只读打开）；原始讲义永不上云。**无未决 P0 待确认项**。

---

## 1. 用户与场景

### 1.1 目标用户

- **教研人员（`ROLE-RESEARCHER`，主要用户）**：在评测批次完成后查看可视化分析报告，按课程 / 讲义 / 章节 / 问题类型 / 评测批次维度定位引用质量薄弱环节，查看错误类型与失败案例，下钻到具体评测题项、结论—引用对与片段并核对定位信息，对比多个批次（对比实验 / 消融实验）定位改进效果，导出 PNG / CSV / PDF 留档与分享。
- **教师（`ROLE-TEACHER`，次要用户）**：在同一 workspace 内只读查看报告，了解讲义问答的引用质量与未覆盖情况；不参与评测集标注与实验编排（标注 / 裁决归模块 4 / 6）。
- **定位**：教学辅助与教研工具，报告用于定位问题与支持改进决策，不替代教师对讲义内容和教学结论的判断；报告不自动给出「教学质量结论」，只呈现可核对的数据与失败案例。
- **身份与隔离**：统一身份 + workspace 数据域隔离（RLS 粒度 workspace + 应用层显式 workspace 过滤）；不按教师 / 教研人员拆分系统权限，不设管理员后台（Q-17）；报告、下钻、对比、导出产物一律限定在请求者 workspace。

### 1.2 典型使用场景

| 编号 | 场景                                                                                 | 期望结果                                                                                                                                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1   | 评测批次运行完成后，教研人员打开该批次报告                                           | 报告可用，展示批次元数据（评测集版本、配置快照及是否基线、样本量、生成时间、口径版本）与 8 项指标的样本量 / 均值 / 置信区间；数值与接口逐项一致，前端不重算                                                                               |
| S2   | 批次仍在排队 / 运行中，或失败 / 取消                                                 | 不生成部分报告；报告查询返回 `REPORT_NOT_READY`（409），界面显示「报告尚未生成」并引导回到批改进度；批次进度经 Realtime → 本机 BFF SSE 推送（只推计数状态），不可用时降级轮询 / 手动刷新                                                  |
| S3   | 教研人员按课程 / 讲义 / 章节 / 问题类型 / 评测批次维度查看汇总                       | 返回对应维度行：每行含样本量、8 项指标（含样本量 / 均值 / 置信区间）与五类错误类型计数 / 占比；空维度返回空数组并显示「暂无数据」；章节维度明示跨章题项重复计入、各行不可直接相加                                                         |
| S4   | 教研人员查看五类错误类型与失败案例                                                   | 五类错误类型（未检索到证据、检索到但未引用、引用页码错误、引用片段不支持结论、回答遗漏证据）分别给出命中题项数与占比；可按错误类型筛选失败案例并下钻到题项详情                                                                            |
| S5   | 教研人员从图表 / 表格下钻到评测题项，再查看某题详情与关联片段                        | 题项列表按维度 / 维度键 / 错误类型筛选、分页；详情含问题、标准答案、回答、`outcome`、结论—引用对、支持度及来源、校验记录引用、错误类型、关联片段与定位元数据；可据定位元数据定位本地原文（本地无原件按 R4 降级展示）                      |
| S6   | 教研人员对比两个或多个评测批次（如基线 vs 结构感知切分、重排开关、引用提示版本消融） | 同评测集版本批次并排展示 8 项指标（含样本量与置信区间）、错误类型计数与相对基线差值；展示配置快照之间**不同**的字段（仅列差异，便于「一次只改一个变量」核对）；跨评测集版本对比被拒绝（`VALIDATION_ERROR`）                               |
| S7   | 教研人员导出 PNG / CSV（本地）与 PDF（本地或服务端）                                 | PNG 来自当前图表渲染；CSV 内容与当前筛选表格一致、UTF-8 带 BOM、中文表头、转义正确、防 CSV 注入；本地导出标注「含讲义原文，仅本机保存」；服务端导出（CSV / PDF）先脱敏、入 Supabase Storage 私有桶，经本机 BFF 同源下载，过期后可重新生成 |
| S8   | 同步关闭、离线、同步状态未知或未登录                                                 | 报告入口与报告页禁用并提示「需开启同步并联网」/ 请登录，零业务请求；本地已另存的导出产物可离线只读打开；同步关闭不删除云端已有报告与批次，重新开启后可访问（R3）                                                                          |
| S9   | 样本量不足或某指标无定义（如批次内 0 条引用）                                        | 样本量 0 显示「暂无数据」，`mean` / 置信区间为 `null` 显示「未提供」，不伪造 0，不绘制误导性 0 值图；`0 < 样本量 < 最小样本量阈值` 标注「样本不足」并保留样本量与均值                                                                     |
| S10  | 未覆盖类题项与支持度来源                                                             | 未覆盖类题项（`not_covered_by_handout`）另记是否正确拒答（`outcome` 非 `answered` 计为正确拒答）；依赖支持度判定的指标与错误类型标注判定来源（模型初判 / 人工金标 / 混合 / 来源未知）                                                     |
| S11  | 越权或异常调用                                                                       | 未认证 → `UNAUTHENTICATED`（401）；跨 workspace 批次 / 报告 / 导出 → `FORBIDDEN`（403，不暴露资源存在性）；本 workspace 内不存在或已过期清理 → `REPORT_NOT_FOUND`（404）；存储不可用 → `EXPORT_UNAVAILABLE`（503）                        |

### 1.3 模块边界

- 本模块负责：云端 `ReportModule` 的只读报告能力——已完成评测批次的报告固化与可用性、8 项核心指标及统计量（样本量 / 均值 / 置信区间）呈现、`outcome` 分布与未覆盖类题项正确拒答统计、支持度判定来源标注、五类错误类型统计、五维度汇总、评测题项 / 片段下钻、失败案例入口、多批次 / 实验对比（P1）、客户端本地导出（PNG / CSV，P0；本地 PDF，P1）的数据与内容要求、服务端导出产物（CSV / PDF 入 Supabase Storage 私有桶、强制脱敏、同源下载与过期清理，P1）；报告相关契约（`@handout/contracts`）与报告页 BFF / API 消费基线对齐（与 REQ-FE-001）。
- 不归本模块：评测批次创建、调度、队列消费与断点续跑（`ExperimentModule`）；逐题回放、定位校验、支持度判定 / 忠实度模型初判、指标公式与错误归因规则本身的定义与计算（`EvaluationModule` + `@handout/deterministic`，模块 4）；评测集版本与标注 / 裁决、配置快照与基线复制、实验编排（`DatasetModule` / `ConfigModule`，模块 4 / 6）；在线问答与在线引用校验（`QaModule`，模块 3）；同步与索引（`SyncModule` / `IndexModule`，模块 7）；前端页面布局 / 组件 / 图表封装 / 导出交互实现（客户端开发，REQ-FE-001）；主进程 `printToPDF` IPC 通道实现（客户端开发，主进程）。

---

## 2. 要解决的问题

| 编号 | 问题                                                                                                                                       | 本需求的目标与约束                                                                                                                                                                                                                                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P-1  | 评测批次只沉淀逐题评估结果与校验记录，缺少按课程 / 讲义 / 章节 / 问题类型 / 评测批次的汇总视图，教研人员无法快速判断整体引用质量与薄弱环节 | 服务端 `ReportModule` 对已完成批次固化 1 份只读报告，提供 8 项核心指标汇总 + 五维度汇总 + 五类错误类型统计，全部来自模块 4 同一套评估结果与确定性指标实现                                                                                                                                                                                            |
| P-2  | 指标口径若在报告端或前端二次实现会漂移，导致报告与评测结果不一致、不可复现                                                                 | 指标公式、统计量（样本量 / 均值 / 置信区间）、错误归因与排序全部在 `@handout/deterministic` 唯一实现并由模块 4 / 报告共用；`ReportModule` 只做读取与编排，RPC 只做 sum / count；前端 / ECharts 只渲染与下钻，不重算；同输入同口径版本输出逐项一致                                                                                                    |
| P-3  | 只给均值不给出样本量与不确定性，容易把少量样本的结果误读为稳定结论；缺失值被伪造成 0 会误导决策                                            | 每项指标必须同时给出样本量、均值、置信区间（默认 95%）与口径版本；样本量 0 用 `null` + 「暂无数据 / 未提供」，不伪造 0、不绘制 0 值图；低于最小样本量阈值（默认 10）标注「样本不足」                                                                                                                                                                 |
| P-4  | 错误不可归因、不可下钻：知道「有错误」但不知道错在哪类题、哪道题、哪条引用、哪个片段                                                       | 五类错误类型固定口径（未检索到证据、检索到但未引用、引用页码错误、引用片段不支持结论、回答遗漏证据）；支持下钻到评测题项详情、结论—引用对与片段定位元数据；提供失败案例入口（按错误类型筛选）                                                                                                                                                        |
| P-5  | 未覆盖类题项是否「该不答时不答」没有单独统计；支持度判定由模型初判还是人工金标不清楚，报告结论来源不可核                                   | 未覆盖类题项另记是否正确拒答（`outcome` 非 `answered` 记正确拒答）；依赖支持度判定的指标与错误类型必须标注判定来源（模型初判 / 人工金标 / 混合 / 来源未知），混合时给出来源分解                                                                                                                                                                      |
| P-6  | 报告需要按维度对比多批次（基线 vs 结构感知切分、重排开关、引用提示版本消融），并核对「一次只改一个变量」                                   | P1 提供多批次 / 实验对比：同评测集版本批次并排展示 8 项指标、错误类型与相对基线差值，并列出配置快照之间不同的字段；跨评测集版本或未完成批次拒绝，不默默拼数                                                                                                                                                                                          |
| P-7  | 报告要能导出留档与分享，但导出物可能含讲义原文 / 引文 / 回答正文，直接上云违反「原始讲义不上云、Storage 不存片段原文」                     | 本地导出（PNG / CSV / PDF）标注「含讲义原文，仅本机保存」；服务端导出产物（CSV / PDF，P1）在**上传前强制脱敏**（不落引用原文 / 回答正文 / 结论原文 / 片段原文，仅保留长度、摘要与定位元数据），入 Supabase Storage 私有桶（workspace 路径 + Storage RLS + 短时签名 URL，仅服务端写入）；经本机 BFF 同源下载，签名 URL 不下发渲染进程；同步关闭零上传 |
| P-8  | 报告与导出是云端能力，但离线 / 同步关闭 / 未登录时的边界必须明确，不能白屏、静默失败或本地兜底造假                                         | R3：同步关闭 / 离线 / 同步状态未知 / 未登录时报告与导出入口禁用并提示，零业务请求；本地已另存的导出产物可离线只读打开；不做本地报告聚合兜底；同步关闭不删除云端已有报告；批次进度经 Realtime 只推计数状态，不可用时降级轮询 / 手动刷新                                                                                                               |
| P-9  | 报告链路若引入模型调用或随机 / 时钟依赖，将破坏「同评测集 + 同配置可复现」；越权或日志泄露会触碰隐私底线                                   | 报告生成 / 查询 / 聚合 / 对比 / 导出**零模型调用**、零随机；指标值不依赖时钟（仅 `generatedAt` / `createdAt` / `expiresAt` 元数据）；JWT 校验 + 每请求 RLS 上下文 + 显式 workspace 过滤；运行日志只记脱敏元数据，不含问题 / 回答 / 引用原文 / 片段 / 密钥 / 签名 URL                                                                                 |

---

## 3. 功能清单

> 编号 F-xx 为功能项；优先级见第 6 节。接口路径、DTO 字段名与 schema 以 OpenSpec 计划与 `@handout/contracts` 定稿为准；前端消费基线沿用 `REQ-FE-001` §3.5.3（`ReportSummary` / `ReportMetric` / `DimensionRow` / `ErrorTypeStat` / `EvalItemResult`），本需求只在其上补充语义，不改变已用字段含义。所有 HTTP 接口经本机 BFF → HTTPS REST API（携带 Supabase JWT）→ NestJS，渲染进程不直连任何 Supabase 服务、不持 secret key。

### A. 报告范围、可用性与权限

- **F-01 报告与评测批次绑定及可用性（P0）**
  - 每份可视化分析报告（`report`）与 1 个评测批次（`batchId`）1—1 绑定；报告只在批次进入 `completed` 终态后生成并可用。
  - 批次处于 `queued` / `running` / `failed` / `cancelled` 时不生成报告，**不提供部分报告**；报告查询返回 `REPORT_NOT_READY`（409，附可读说明与批次状态），界面显示「报告尚未生成」并引导到批改进度；失败 / 取消批次经断点续跑或重跑（模块 4 / 6 流程）进入 `completed` 后再生成。
  - 本 workspace 内不存在的 `batchId` → `REPORT_NOT_FOUND`（404）；跨 workspace 或越权 → `FORBIDDEN`（403，不暴露资源存在性）。
  - 批次进入 `completed` 后报告应在 5 秒内可查询，不引入额外人工步骤。

- **F-02 报告列表与批次状态联动（P0）**
  - 提供当前 workspace 的报告列表（前端 `/reports` 页消费）：按评测批次展示 `batchId`、评测集版本、配置快照（含是否配置基线 `isBaseline`）、批次状态、`processed / total`、报告可用性 `reportAvailable`、报告生成时间 `generatedAt`（不可用为 `null`）、创建时间；支持按课程 / 讲义版本 / 评测集版本筛选（可选），分页 `limit` 默认 20 / 上限 100、`offset`，按创建时间降序、同时间按 `batchId` 字典序（确定性）。
  - 批次进度经 Supabase Realtime 私有频道 → 本机 BFF 服务端订阅转 SSE 推送（只推计数状态：`batchId`、`state`、`processed` / `total`），**不推问题、答案、引用原文、片段原文**；SSE 不可用 / 断开时降级轮询或手动刷新，进度以服务端返回为准、不回退；完成事件后报告可用性随之更新。
  - 非 `completed` 批次仍在列表中显示（`reportAvailable=false`），不伪造报告行。

- **F-03 报告生成与快照固化（P0）**
  - 报告生成基于该批次已固化的评测结果与评测批次校验记录，按固定口径确定性聚合并固化为**不可变报告记录**；同一批次仅 1 份报告（1—1），重复访问 / 重复生成返回同一结果（幂等），不产生重复报告或数值漂移。
  - 报告记录元数据至少含：`reportId`、`batchId`、`workspaceId`、`evalDatasetVersionId`、`configSnapshotId`、`reportSchemaVersion`、`metricDefinitionVersion`、`statsMethodVersion`、`confidenceLevel`、`minSampleSize`、`sampleSize`（评测题项数）、`generatedAt`、`generatedBy`（系统）；报告只读，不随查询变化；批次不可重跑；口径版本变化时旧报告保留并标注其版本，不静默改写。
  - 报告调用不触发任何模型调用、不触发评测回放、不发起评测批次。

- **F-04 身份认证、workspace 隔离与只读约束（P0）**
  - NestJS 接入层校验 BFF 转发的 Supabase JWT（JWKS / getClaims），解析 `userId` / `workspaceId` / 角色 claims；每请求事务内 `SET LOCAL role authenticated` + `request.jwt.claims` 并同时做应用层显式 workspace 过滤；`workspaceId` 取自已验证 claims，不信任客户端自报。
  - 未认证 / JWT 无效 → 统一错误封套 `{ error: AppError }` + `UNAUTHENTICATED`（401）；跨 workspace 批次 / 报告 / 导出 → `FORBIDDEN`（403）；列表、维度、下钻、对比、导出产物一律限定在请求者 workspace；RLS 跨 workspace 读取 0 行。
  - 报告链路**只读**：不修改、不删除 `evaluation_result`、评测批次校验记录、问答记录 / 在线校验记录、评测集版本、配置快照；报告查询无副作用；仅导出动作写入导出记录与 Storage 对象。
  - 统一异常过滤器输出 `{ error: AppError }`（`errorEnvelopeSchema` strict，`code` / `message` / `guidance?` / `retryable` / `detail?` / `requestId`）并回填服务端生成的 `requestId`；`message` / `guidance` 为可读中文，不含讲义正文、绝对路径、密钥或原始错误堆栈。

### B. 汇总与统计

- **F-05 报告汇总与 8 项核心指标（P0）**
  - 报告汇总返回固定 8 项核心指标（`MetricKey` 与中文主名固定，不得改字）：

    | 序  | `MetricKey`                 | 中文主名     |
    | --- | --------------------------- | ------------ |
    | 1   | `citation_precision`        | 引用精确率   |
    | 2   | `citation_recall`           | 引用召回率   |
    | 3   | `citation_f1`               | 引用 F1      |
    | 4   | `support_rate`              | 支持率       |
    | 5   | `unsupported_citation_rate` | 无依据引用率 |
    | 6   | `retrieval_hit_rate`        | 检索命中率   |
    | 7   | `mrr`                       | MRR          |
    | 8   | `answer_faithfulness`       | 回答忠实度   |

  - 每项指标至少含：`key`、`name`（中文主名）、`mean`（`number | null`，均值）、`sampleSize`（`number | null`）、`confidenceInterval`（`{ lower, upper, confidenceLevel } | null`）、`insufficientSample`（boolean）、`judgmentSource`（见 F-08，不适用为 `null`）；缺失 / 无定义一律 `null`，**不伪造 0**。
  - 指标公式、统计单元（结论—引用对 / 评测题项 / 检索单元）与分母以模块 4 需求（`REQ-M4`）及 `@handout/deterministic` 为唯一来源；本报告直接复用同一实现与同一评估结果，**不新增、不重算、不改写口径**；批次汇总是对整批统计单元的计算，不是维度行之间的算术平均。
  - 批次汇总同时包含五类错误类型统计（F-09）、`outcome` 分布与未覆盖类题项正确拒答（F-07）、维度入口与失败案例入口（F-13）。

- **F-06 样本量、置信区间与样本不足提示（P0）**
  - 每项指标给出该指标的样本量（统计单元数）与置信区间；置信水平默认 `0.95`（可配置），置信区间方法与最小样本量阈值来自模块 4 的确定性统计实现，`statsMethodVersion` 记入报告元数据；无法计算（如 `sampleSize=0`、分母为 0 或样本量不足以估计）时 `confidenceInterval=null`，界面显示「未提供」。
  - 样本不足判定：`sampleSize=0` → `mean=null`，界面显示「暂无数据 / 未提供」，不绘制误导性 0 值图；`0 < sampleSize < minSampleSize`（默认 `10`）→ `insufficientSample=true`，界面标注「样本不足」，仍展示样本量与均值（置信区间若可计算则保留，否则「未提供」）；`sampleSize ≥ minSampleSize` → 正常展示。
  - 报告元数据与每行数据返回 `minSampleSize`、`confidenceLevel`，前端按接口返回值展示，不自行硬编码阈值或臆造置信区间。

- **F-07 结果状态（`outcome`）分布与未覆盖类题项正确拒答（P0）**
  - `outcomeDistribution`：按 `OUTCOMES` 固定四值（`answered` / `no_retrieval` / `citation_check_failed` / `model_judged_not_covered`）给出评测题项数与占比（分母为该范围全部评测题项数 `sampleSize`；`sampleSize=0` 时占比 `null`）；四值计数之和等于 `sampleSize`。
  - 未覆盖类题项正确拒答（`notCoveredRefusal`）：范围限定为 `questionType = not_covered_by_handout` 的评测题项，给出 `total`、`correctRefusalCount`（`outcome` ∈ {`no_retrieval`, `citation_check_failed`, `model_judged_not_covered`} 的题项数）、`incorrectAnswerCount`（`outcome = answered` 的误答题项数）、`refusalRate`（`correctRefusalCount / total`，`total=0` 时为 `null`）；`correctRefusalCount + incorrectAnswerCount = total`。
  - 未覆盖类题项提示单独展示，不替换 8 项核心指标中的任何一项；正常类题项（其余五种问题类型）不参与该统计。

- **F-08 支持度判定来源标注（P0）**
  - 凡依赖支持度判定 / 忠实度评判的指标与错误类型——至少 `support_rate`、`unsupported_citation_rate`、`answer_faithfulness` 以及错误类型 `cited_chunk_does_not_support`——必须标注判定来源 `judgmentSource`，取值：`model_prejudgment`（模型初判）、`human_gold`（人工金标 / 复核裁决）、`mixed`（同范围混合）、`unknown`（来源缺失）。
  - `mixed` 时必须给出 `sourceBreakdown[]`（各来源的 `source`、`sampleSize` 与该指标均值 / 计数），不得只给合并值；`unknown` 必须在界面标注「来源未知」，**不得默认为模型初判或人工金标**。
  - 其余确定性指标（如引用精确率、引用召回率、引用 F1、检索命中率、MRR）与不依赖支持度的错误类型（`evidence_not_retrieved`、`retrieved_not_cited`、`wrong_page_citation`、`answer_omits_evidence`）不适用时 `judgmentSource=null`。
  - 判定来源取自模块 4 评测批次校验记录 / 标注与裁决记录；报告只读取与展示，不改写来源。

- **F-09 五类错误类型统计（P0）**
  - 固定五类错误类型（`error_type`，`ErrorType` 码与中文主名固定）：

    | `error_type`                   | 中文主名           |
    | ------------------------------ | ------------------ |
    | `evidence_not_retrieved`       | 未检索到证据       |
    | `retrieved_not_cited`          | 检索到但未引用     |
    | `wrong_page_citation`          | 引用页码错误       |
    | `cited_chunk_does_not_support` | 引用片段不支持结论 |
    | `answer_omits_evidence`        | 回答遗漏证据       |

  - 统计口径：`count` = 该范围内带有该错误类型的**评测题项数**（同一题项同一错误类型只计 1 次；同一题项命中多个错误类型时分别计入各类）；`ratio` = `count / 该范围评测题项数`（`sampleSize=0` 时 `null`）；接口固定返回全部 5 个键（顺序固定），无命中时 `count=0`。
  - 因一题可命中多类错误，各 `ratio` 之和可大于 100%；报告与界面必须表述为「命中题项数与占比（按题项、可多选）」，**不得**当作互斥占比，也不得把各 `ratio` 归一化。
  - 错误类型判定本身由模块 4 的确定性归因 + 支持度判定完成（`cited_chunk_does_not_support` 依赖支持度判定，按 F-08 标注来源）；本模块只按评估结果中已落库的 `error_type` 计数 / 聚合，不重新判定。
  - 五类错误类型同时按维度行返回（F-10），批次汇总与维度行的 `count` / `ratio` 使用同一口径。

### C. 维度与下钻

- **F-10 五维度汇总（P0）**
  - 固定五个汇总维度：`course`（课程）、`handout`（讲义）、`chapter`（章节）、`question_type`（问题类型）、`batch`（评测批次）；维度值枚举固定、不可自定义（P2 另议）。
  - 维度查询返回 `{ dimension, rows[] }`，每行含 `dimensionKey`、`label`、`sampleSize`、`metrics[]`（8 项，结构同 F-05 / F-06，含来源标注）、`errorTypes[]`（5 类）、`outcomeDistribution`、`notCoveredRefusal`、可选 `flags`（如跨章、未归属章节）。行内指标与批次汇总使用同一 `@handout/deterministic` 指标实现与同一口径，不使用行间算术平均。
  - **归属规则（默认口径，计划阶段可细化但须保持可测）**：
    - `course`：评测题项所属讲义版本 → 讲义 → 课程；每个题项恰好归属 1 行，各行 `sampleSize` 之和等于批次 `sampleSize`。
    - `handout`：评测题项所属讲义（`handoutId`）；每个题项恰好归属 1 行，各行之和等于批次 `sampleSize`。
    - `question_type`：评测题项 `questionType`（六值：`factual_query` / `concept_definition` / `process_explanation` / `comparative_analysis` / `cross_chapter_synthesis` / `not_covered_by_handout`）；每个题项恰好归属 1 行，各行之和等于批次 `sampleSize`。
    - `batch`：评测题项所属评测批次（单批次报告仅 1 行；多批次对照见 F-14）。
    - `chapter`：以评测题项为单位，归属到该题项**金标证据映射到的章节**（结构树中章级节点 / 章节路径的章级标题）；跨多章题项在相关每个章行各计一次并带跨章标记；无金标证据（如未覆盖类题项）或无法映射章节（如讲义无章层）的题项归入「未归属章节」行（固定 key `unassigned`）；行内纳入归属该章题项的全部统计单元。**章节维度各行 `sampleSize` 之和可大于批次 `sampleSize`，报告与界面须明示「跨章题项在多章重复计入，各行不可直接相加」，不得将行间相加当作批次总量。**
  - 行顺序确定性：`chapter` 按结构树阅读顺序（章级节点顺序）；`question_type` 按 glossary §6.1 固定顺序；`batch` 按批次创建时间升序 + `batchId`；`course` / `handout` 按创建时间 / 业务顺序 + 标识字典序；同输入同口径顺序一致。
  - 空维度或该范围无题项：返回空数组 `rows: []`（不返回填充 0 的行）；非法维度值 → `VALIDATION_ERROR`。

- **F-11 下钻到评测题项列表（P0）**
  - 下钻查询支持按 `dimension` + `dimensionKey`（维度行）、`errorType`（五类之一）、组合（如「章节=第 2 章 + 错误类型=引用页码错误」）筛选；也允许不带维度筛选（批次全部题项 / 全部失败案例）。
  - 返回 `{ total, limit, offset, items[] }`；分页 `limit` 默认 20 / 上限 100、`offset` 默认 0；排序确定性：按评测题项在评测集版本中的原始顺序升序，再按 `itemId` 升序；相同筛选与分页重复查询结果逐项一致。
  - 列表项沿用 `EvalItemResult` 基线语义：`itemId`、`questionText`、`questionType`、`outcome`、`answer`（非 `answered` 为 `null`）、`claimCitationPairs`（或摘要字段）、`supportLevel`（`null` 表示不适用）、`errorTypes[]`、`validationRecords` 引用、`chunks[]` 定位摘要（`chunkId`、`handoutVersionId`、`citedPage`、可选 `charStart` / `charEnd`）。
  - 筛选结果与维度行 / 错误类型统计一致：某维度行的 `sampleSize` 等于该维度键筛选下的 `total`（`chapter` 跨章重复按各项归属一致）；某错误类型的 `count` 等于该 `errorType` 筛选下的 `total`；无结果时返回 `total=0, items: []`，不报错、不伪造数据。
  - 维度键不存在 / 无记录：返回空列表（`total=0`）；`dimension` / `errorType` / 分页参数非法 → `VALIDATION_ERROR`（`detail.field` 仅字段路径）。

- **F-12 题项详情与片段定位（P0）**
  - 题项详情返回：评测题项基础信息（`itemId`、`questionText`、`questionType`、`referenceAnswer`、标准答案 / 要点说明）、回答（`answer`，非 `answered` 为 `null`）、`outcome`、`regeneratedCount`、结论—引用对列表（`claimId`、`claimText`、`citationId`、`quotedText`、`citedPage`、`rationale`、`supportLevel`、`supportSource`、`errorTypes[]`）、评测批次校验记录引用（含定位校验结果、支持度判定与来源、错误类型、`droppedItems` 等，字段以模块 4 契约为准）、关联片段（`chunkId`、`handoutVersionId`、`headingPath`、`pageRange`、`citedPage`、可选 `chunkCharRange`、可选 `locator`（`page` / `charStart` / `charEnd`，相对 `normalizedBodyText` 码点，做不出换算时省略））。
  - 定位元数据必须足以供前端经受控 IPC 调主进程定位本地原文（与模块 3 引用定位口径一致：优先 `locator`；无 `locator` 时按 `page + quotedText` 定位）；本地无原件时按 R4 降级展示——只读展示引用原文与定位元数据并标注「未在本地原件中定位（降级展示）」，不得显示为已核对（展示逻辑由前端 / 主进程实现，本模块保证元数据完整）。
  - 详情接口只读：不修改任何记录；不返回原始讲义文件本体、原始版面 / 坐标、解析临时文件、密钥、连接串、模型提示词 / 原始响应；`quotedText` / `claimText` / `answer` 仅作为已落库评估结果返回给已认证的 workspace 成员（服务端导出产物另行脱敏，见 F-18）。

- **F-13 失败案例入口（P0）**
  - 失败案例语义：带有至少一个错误类型（F-09 五类之一）的评测题项；按错误类型筛选可得到对应失败案例（`errorType` 参数等价于下钻筛选）；确定性排序（同 F-11）与分页（F-11）。
  - 报告汇总须能给出各错误类型对应的失败案例（计数至少等于 F-09 的 `count`；存在错误类型即至少可下钻到 1 条案例）；无失败案例时返回空列表并明确显示「无失败案例」，不伪造案例。
  - 失败案例可进入题项详情（F-12）核对引用、校验记录、支持度与片段定位；失败案例只读，不做在线修正或重新标注入口（修正 / 裁决走模块 4 / 6 流程）。

### D. 多批次 / 实验对比（P1）

- **F-14 多批次 / 实验对比（P1）**
  - 输入 2～10 个当前 workspace 内、**均已 `completed`** 且**评测集版本相同**的 `batchId`；可选 `baselineBatchId`（缺省取其中配置快照 `isBaseline=true` 的批次；若无或有多个则取 `batchIds[0]`，并在响应中返回生效的 `baselineBatchId`）。
  - 拒绝规则：`batchIds` 少于 2 个、多于 10 个、含重复或非法值 → `VALIDATION_ERROR`（400）；存在非 `completed` 批次 → `REPORT_NOT_READY`（409）；存在本 workspace 不存在批次 → `REPORT_NOT_FOUND`（404）；跨 workspace → `FORBIDDEN`（403）；评测集版本不一致 → `VALIDATION_ERROR`（400，`detail.field` 指向 `batchIds`）。
  - 返回：各批次的 `batchId`、标签（配置快照标识 / 是否基线）、`configSnapshotId`、`isBaseline`、8 项指标（含 `sampleSize`、`mean`、`confidenceInterval`、`judgmentSource`）、五类错误类型计数 / 占比、`outcomeDistribution`、`notCoveredRefusal`；相对基线的差值 `deltas`（指标均值差、错误类型计数差，保留正负号，仅作描述性差值，不做显著性结论）；`configDiff`：基线批次与各批次配置快照之间**不同**的字段清单（字段路径、基线值、对比值；相同字段不列，仅列差异；无差异返回空数组）；若全部批次属于同一实验则返回 `experimentId`，否则 `null`。
  - 对比只使用各批次已固化报告 / 评估结果，不重跑评测、不调用模型；同输入重复请求结果逐项一致；不提供显著性检验 / 因果推断（P2 另议）。

### E. 导出

- **F-15 客户端本地导出 PNG / CSV（P0，与 `REQ-FE-001` AC-33 一致）**
  - PNG：由界面基于当前 ECharts 图表渲染结果导出（客户端完成、不发起网络请求）；文件名含 `batchId`、图表维度 / 范围标识与 UTC 时间戳。
  - CSV：导出当前表格 / 当前筛选数据（与页面展示逐行一致、与接口返回值一致，不重算指标）；编码 UTF-8（带 BOM，便于表格软件正确识别中文）、首行中文表头、逗号分隔、双引号转义、字段内换行 / 逗号 / 引号正确处理；空值显式留空或标注「未提供」；**CSV 注入防护**：以 `=`、`+`、`-`、`@`、制表符或回车开头的单元格前置单引号转义；文件名含 `batchId`、范围标识、`local` 与 UTC 时间戳。
  - 本地导出若含讲义原文 / 引文原文 / 回答正文，必须在文件名（`local` 标识）与界面提示中标注「含讲义原文，仅本机保存」，**不自动上传云端**，不触发服务端导出或 Storage 写入。
  - 导出失败有可读提示；不产出半截损坏文件；导出过程零网络请求。

- **F-16 本地 PDF 导出（主进程 `printToPDF`，P1，与 `REQ-FE-001` AC-35 一致）**
  - PDF 由主进程经受控 IPC（`export.printToPdf` 类通道）以 `printToPDF` 生成并另存到本地工作区导出产物目录，返回保存路径给界面；渲染进程不自行打印、不拼装 PDF、不绕过受控 IPC。
  - 版式与内容：A4；页眉含报告标题、`batchId`、评测集版本、配置快照（含基线标记）、`generatedAt`、口径版本（`metricDefinitionVersion` / `statsMethodVersion` / `confidenceLevel` / `minSampleSize`）；正文含 8 项指标（样本量 / 均值 / 置信区间 / 来源标注）、`outcome` 分布与未覆盖正确拒答、五类错误类型、维度汇总（全部或当前筛选）、失败案例；含讲义原文 / 引文时页眉标注「本地导出 · 含讲义原文，仅本机保存」。
  - IPC 未接入 / 不可用 / 失败时按钮禁用并说明原因，不留下半成品文件；本地导出零云端上传。

- **F-17 服务端导出产物（CSV / PDF 入 Supabase Storage 私有桶，P1）**
  - 对已完成批次的报告发起导出：`format ∈ { csv, pdf }`；服务端 `ReportModule` 以报告快照为输入**同步生成**导出文件（默认导出完整报告：元数据、8 项指标、`outcome` 分布与未覆盖正确拒答、五类错误类型、五维度汇总、失败案例脱敏清单）；不支持的格式（如 `png`、未知格式）→ `VALIDATION_ERROR`（400）。
  - 文件生成后先按 F-18 脱敏，再由服务端（仅服务端）上传到 Supabase Storage **私有桶**的 workspace 作用域路径（建议 `reports/{workspaceId}/{batchId}/{exportId}.{ext}`，最终路径由 OpenSpec 固定）；不提供通用上传接口；渲染进程不直连 Storage、不上传、不读取。
  - 写入导出记录（审计元数据）：`exportId`、`workspaceId`、`batchId`、`reportId`、`format`、`redacted=true`、`status`（`ready` / `failed` / `expired`）、`sizeBytes`、`createdBy`（`userId`）、`createdAt`、`expiresAt`、内容摘要（可选 `sha256`）；响应返回 `{ exportId, format, status: "ready", redacted: true, sizeBytes, createdAt, expiresAt, downloadPath }`（`downloadPath` 为本机 BFF 同源下载路径，不是 Storage URL）。
  - 失败语义：报告未就绪 → `REPORT_NOT_READY`（409）；Storage 未配置 / 不可用 → `EXPORT_UNAVAILABLE`（503）；生成或上传失败 → `EXPORT_FAILED`（500），不保留 `ready` 导出记录、不遗留可下载的残件；未认证 → `UNAUTHENTICATED`（401）；跨 workspace → `FORBIDDEN`（403）。
  - 导出产物只包含脱敏后的数据与定位元数据，不含任何密钥、原始讲义、解析临时文件、版面坐标、完整引用 / 回答原文。

- **F-18 服务端导出脱敏规则（P1，与 F-17 绑定）**
  - 服务端导出产物（存 Supabase Storage，含 PDF 文本层与 CSV 单元格）**不得包含**：引用原文 `quotedText`、片段正文、回答正文 `answer`、结论断言原文 `claimText`、模型原始输出 / 提示词；上述内容以 `{ textLength, textHash }`（SHA-256 摘要前缀，如 16 位十六进制）与定位元数据（`chunkId`、`handoutVersionId`、`headingPath`、`citedPage`、`pageRange`、`chunkCharRange`）替代。
  - 可保留：评测题项标识与问题文本、问题类型、标准答案（属评测集标注内容；若其包含与片段正文重合的长子串，须按同一规则脱敏并以子串断言兜底）、`outcome`、指标、错误类型、支持度及来源、评测定量统计、章节路径与定位元数据。
  - 导出文件页眉 / 表头标注「已脱敏」与导出时间、`batchId`、格式标识；文件名含 `redacted` 标识、`batchId` 与 UTC 时间戳。
  - 脱敏为服务端确定性步骤（`@handout/deterministic` 或服务端确定性工具唯一实现，哈希算法 / 截断规则固定并记入导出元数据），同输入同导出结果一致；脱敏在文件写入 / 上传之前完成，不允许「先上传原文再处理」。

- **F-19 导出产物下载、过期清理与审计（P1）**
  - 下载只经本机 BFF 同源路由（`GET /api/reports/[batchId]/exports/[exportId]` 类路径）：BFF 校验已登录会话并携带 Supabase JWT 调 NestJS 获取短时签名下载地址（或由服务端代理流式转发），以 `Content-Disposition` 同源响应文件流；**短时签名 URL 仅在服务端 / BFF 内使用，不下发渲染进程、不进日志**；签名 URL 默认有效期 `300` 秒（可配置，记入导出记录）。
  - 导出产物默认保留 `7` 天（可配置），由 Supabase Cron（`pg_cron`）清理过期 Storage 对象并将导出记录置 `expired`；导出记录元数据保留用于审计（不随文件删除而删除）。
  - 下载时 `exportId` 不存在、不属于该 `batchId` / workspace 或已过期清理 → `REPORT_NOT_FOUND`（404，附「请重新生成导出」指引）；跨 workspace → `FORBIDDEN`（403）；未认证 → `UNAUTHENTICATED`（401）。
  - 提供当前批次导出记录列表（仅审计元数据：`exportId`、`format`、`status`、`redacted`、`sizeBytes`、`createdAt`、`expiresAt`，不含内容、不含 Storage 路径 / 签名 URL）。

### F. 横向：确定性、性能、隐私与契约

- **F-20 确定性聚合、零模型调用与单一实现（P0）**
  - 报告生成、查询、维度汇总、下钻、对比、导出的指标值、统计量、错误类型计数、排序与脱敏结果全部为确定性计算：不调用任何模型、不访问模型服务、不使用随机数、不依赖运行环境 locale / 文件系统顺序；指标值不依赖时钟（仅 `generatedAt` / `createdAt` / `expiresAt` 等元数据字段使用时间）。
  - 指标公式、统计量（均值 / 置信区间）、错误归因、聚合分组在 `@handout/deterministic`（`src/metrics/**` 及模块 4 共用实现）唯一实现，与模块 4 评测批次、桌面端离线统计共用同一实现与版本；`ReportModule` 只做读取、编排与响应组装；Postgres RPC 只允许 `sum` / `count` 聚合（如评测聚合函数），**不得在 SQL 里再实现一份指标公式 / 置信区间 / 错误归因**。
  - 同批次 + 同口径版本 + 同数据，重复查询 / 重算 / 跨进程执行得到逐项一致的结果（规范化序列化后一致）；口径版本或数据版本变化时输出随之变化且记录在报告元数据中。

- **F-21 性能与分页（P1）**
  - 在约定基准环境（OpenSpec 与测试与质量确认）下，对 150 题评测集 / 3 门课程 / 12～18 份讲义的典型批次：报告汇总查询 ≤ 2 秒、维度查询 ≤ 2 秒、下钻分页（20 题 / 页）≤ 1 秒、多批次对比（≤ 10 批次）≤ 3 秒、服务端导出生成（CSV ≤ 5 秒、PDF ≤ 10 秒），均为 P95 目标（具体阈值随 OpenSpec 与基准环境确认）。
  - 报告列表、下钻列表、失败案例列表全部分页（默认 20 / 上限 100）；前端长列表分页或虚拟化，不阻塞交互（前端性能见 `REQ-FE-001` AC-50）。

- **F-22 日志脱敏、隐私与边界（P0）**
  - 运行日志只记脱敏元数据（`requestId`、`userId`、`route`、`status`、`latency`、`errorCode`、`batchId`、`exportId`、`format`）；**不得**包含问题文本、标准答案、回答正文、引用原文、片段正文、模型原始响应、提示词、`Authorization` / JWT、API Key、连接串、本地路径、Storage 签名 URL / 对象 URL。
  - 导出失败 / 错误响应的 `message` / `guidance` / `detail` 不含正文或密钥；`detail` 仅允许字段路径 / 分类码 / 缺失清单。
  - 原始讲义文件本体、原始版面 / 坐标、解析临时文件不上云、不进报告、不进导出；报告与导出不提供原始讲义下载；同步关闭时零上传；渲染进程不直连任何 Supabase 服务（数据库、Storage、Auth、Realtime 均由 BFF 服务端或 NestJS 对接），不向前端暴露 PostgREST / Data API。
  - 依赖边界：`apps/web` 页面不引 Node / Electron 原生模块、不引 `@handout/deterministic`；报告服务端不引模型 SDK；`@handout/contracts` 为报告 DTO 与枚举单一来源（`pnpm lint` 含 dependency-cruiser 边界检查通过）。

- **F-23 契约同源、错误封套与默认参数（P0）**
  - 报告 API 入出参、维度 / 指标 / 错误类型 / `outcome` 枚举、导出记录 schema 统一落 `@handout/contracts`（如 `api/report.ts`），服务端、本机 BFF 与前端共用；复用现有错误码与错误封套：`UNAUTHENTICATED`（401）、`FORBIDDEN`（403）、`VALIDATION_ERROR`（400）、`REPORT_NOT_READY`（409）、`REPORT_NOT_FOUND`（404）、`EXPORT_FAILED`（500）、`EXPORT_UNAVAILABLE`（503）、`INTERNAL_ERROR`（500）；如需新增错误码，必须同步更新 `ERROR_CODES` / HTTP 映射 / 默认文案 / `retryable` 映射表与契约测试（单一来源）。
  - 所有错误响应为 `{ error: AppError }` 封套（`.strict()`），带服务端生成的 `requestId`、`retryable` 取自 `ERROR_CODE_RETRYABLE`；未预期异常统一兜底 `INTERNAL_ERROR`（500），不透传原始错误。
  - 报告默认参数（§6.2）可由服务端配置覆盖并记入报告 / 导出元数据（`confidenceLevel`、`minSampleSize`、`signedUrlTtlSeconds`、`exportRetentionDays`、`drilldownPageSize` 等）；前端按接口返回值展示，不硬编码假设；前端消费基线字段 `ReportSummary` / `ReportMetric` / `DimensionRow` / `ErrorTypeStat` / `EvalItemResult` 语义不变，本需求新增字段为增量字段。

- **F-24 同步关闭 / 离线 / 未登录门控（R3，P0）**
  - 客户端：同步开关关闭、离线、同步状态未知或未登录时，报告入口与报告页 / 导出操作禁用并显示对应提示（「需开启同步并联网」/「请先登录」/「同步状态未知」），**不向报告与评测相关业务 BFF 路由发起请求（零请求）**；不做本地检索或本地聚合兜底。
  - 本地已另存的导出产物（PNG / CSV / PDF 文件）保存在本地工作区，离线可只读打开查看，不重新生成报告、不请求云端。
  - 同步关闭只停止新的数据出域，不删除云端已同步批次、报告与导出记录；重新开启同步并联网后可继续访问已有报告。服务端不持有本地同步开关状态；导出产物仅在显式导出请求成功后写入 Storage，不存在后台自动上传。

---

## 4. 验收标准（逐条可测）

> 验证方式：服务端使用测试项目数据库（RLS 用例使用不同 workspace 身份），评估结果 / 批次 / 配置快照 / 校验记录使用合成或脱敏小样本夹具，模型调用全部 mock / stub（本模块理应零调用）；确定性指标 / 统计 / 归因以 `@handout/deterministic` 单测 + 报告服务集成测试断言；前端导出以组件测试 / E2E + 文件内容断言验证；导出产物以 CSV 字节 / PDF 文本层与原始字节断言脱敏。

| 编号  | 验收标准（逐条可测）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-01 | **未认证拒绝（P0）**：不带有效 Supabase JWT 调用报告汇总 / 列表 / 维度 / 错误类型 / 下钻 / 题项详情 / 对比 / 导出创建 / 导出下载任一接口 → 返回统一错误封套 `{ error: AppError }`（`errorEnvelopeSchema` strict）与 `UNAUTHENTICATED`（HTTP 401，`retryable=false`，带服务端生成的 `requestId`）；不返回任何报告数据，不创建导出记录，不调用任何模型。                                                                                                                                                                                                                                                                                                                                                              |
| AC-02 | **workspace 隔离与越权（P0）**：workspace A 身份请求 workspace B 的批次报告 / 维度 / 下钻 / 题项详情 / 对比 / 导出创建或下载 → 返回统一错误封套与 `FORBIDDEN`（HTTP 403，不暴露资源存在性）；报告列表只返回 A 的批次；RLS 跨 workspace 读取 0 行；导出产物按 workspace 路径隔离，A 无法下载 B 的 `exportId`；应用层显式 workspace 过滤与 RLS 两道防线均有用例。                                                                                                                                                                                                                                                                                                                                                     |
| AC-03 | **入参校验（P0）**：`dimension` 非法值、`errorType` 非法值、`format` 非 `csv` / `pdf`、`limit` 越界（≤0 或 >100）、`offset` 负数、未知查询字段、对比 `batchIds` 少于 2 / 多于 10 / 含重复 / 含非法 uuid → 返回 `{ error: AppError }` 与 `VALIDATION_ERROR`（HTTP 400，`detail.field` 仅字段路径、不回显入参）；不进入查询 / 不创建导出、不写任何记录。                                                                                                                                                                                                                                                                                                                                                              |
| AC-04 | **报告可用性与批次状态（P0）**：批次为 `queued` / `running` / `failed` / `cancelled` 时查询报告 → `REPORT_NOT_READY`（HTTP 409，`retryable=false`，带 `requestId` 与可读说明），不返回部分报告、不返回伪造空报告；批次为 `completed` 时报告可用；本 workspace 内不存在的 `batchId` → `REPORT_NOT_FOUND`（HTTP 404）；批次进入 `completed` 后 5 秒内报告可查询；失败 / 取消批次经重跑进入 `completed` 后生成报告。                                                                                                                                                                                                                                                                                                   |
| AC-05 | **报告列表与批次进度联动（P0）**：报告列表仅返回当前 workspace；每行含 `batchId`、评测集版本、配置快照（含 `isBaseline`）、批次状态、`processed/total`、`reportAvailable`、`generatedAt`（不可用为 `null`）、创建时间；分页参数默认 `limit=20`、上限 100，排序确定性；运行中批次经 BFF SSE 只收到计数状态（`batchId`、`state`、`processed`、`total`），事件中不含问题、答案、引用原文、片段原文；SSE 断开 / 不可用时降级轮询或手动刷新且进度不回退；完成事件后 `reportAvailable` 变为 `true`。                                                                                                                                                                                                                      |
| AC-06 | **报告快照固化与幂等（P0）**：批次 `completed` 后恰好存在 1 份报告（与 `batchId` 1—1）；报告元数据含 `reportId`、`batchId`、`evalDatasetVersionId`、`configSnapshotId`、`reportSchemaVersion`、`metricDefinitionVersion`、`statsMethodVersion`、`confidenceLevel`、`minSampleSize`、`sampleSize`、`generatedAt`；重复查询 N 次与重复生成调用（如可触发）返回逐项一致的数据，不产生第二份报告；报告记录不可变，不随查询或其它报告变化。                                                                                                                                                                                                                                                                              |
| AC-07 | **8 项核心指标契约（P0）**：报告汇总返回固定 8 个 `key`（`citation_precision` / `citation_recall` / `citation_f1` / `support_rate` / `unsupported_citation_rate` / `retrieval_hit_rate` / `mrr` / `answer_faithfulness`）及固定中文主名（引用精确率 / 引用召回率 / 引用 F1 / 支持率 / 无依据引用率 / 检索命中率 / MRR / 回答忠实度）；每项含 `sampleSize`、`mean`、`confidenceInterval`（`lower` / `upper` / `confidenceLevel`）与 `insufficientSample`、`judgmentSource`；顺序与名称固定，不缺项、不改字、不新增第 9 项核心指标。                                                                                                                                                                                  |
| AC-08 | **指标口径复用、不重算、不伪造 0（P0）**：对同一夹具批次的评估结果，报告汇总与维度行的指标值与直接调用 `@handout/deterministic` 指标函数（模块 4 同一实现）的计算结果逐项相等；`apps/api` 报告服务与 SQL / RPC 中不存在第二份指标公式 / 置信区间 / 错误归因实现（RPC 仅 `sum` / `count`）；某指标无定义或有定义但样本量为 0 时返回 `mean=null`（不返回 0），界面显示「未提供 / 暂无数据」；前端展示值与接口返回值逐项一致、不重算。                                                                                                                                                                                                                                                                                 |
| AC-09 | **置信区间与样本不足（P0）**：默认 `confidenceLevel=0.95`、`minSampleSize=10` 并记入报告元数据；`sampleSize=0` → `mean=null`、`confidenceInterval=null`、`insufficientSample=false`；`0 < sampleSize < minSampleSize`（夹具 n=3）→ `insufficientSample=true`，保留 `sampleSize` 与 `mean`，界面标注「样本不足」且不绘制误导性 0 值图；`sampleSize ≥ minSampleSize` → `insufficientSample=false` 且给出可计算的置信区间；覆盖配置 `confidenceLevel` / `minSampleSize` 后新报告元数据与判定行为随之变化（旧报告保留原值）；置信区间无法计算（如分母为 0 / 有效样本不足）时 `confidenceInterval=null` 并显示「未提供」。                                                                                               |
| AC-10 | **outcome 分布与未覆盖类题项正确拒答（P0）**：`outcomeDistribution` 固定四值（`answered` / `no_retrieval` / `citation_check_failed` / `model_judged_not_covered`），四值计数之和等于 `sampleSize`，占比分母为 `sampleSize`（`sampleSize=0` 时占比 `null`）；`notCoveredRefusal` 只统计 `questionType=not_covered_by_handout` 题项：`outcome` 为 `no_retrieval` / `citation_check_failed` / `model_judged_not_covered` 计入 `correctRefusalCount`，`outcome=answered` 计入 `incorrectAnswerCount`，`correctRefusalCount + incorrectAnswerCount = total`，`refusalRate = correctRefusalCount / total`（`total=0` 为 `null`）；夹具（含 2 正确拒答 + 1 误答 + 正常题）断言统计值正确且其余五种问题类型不计入拒答统计。 |
| AC-11 | **支持度判定来源标注（P0）**：夹具含仅模型初判、仅人工金标、两者混合、来源缺失四类记录；`support_rate`、`unsupported_citation_rate`、`answer_faithfulness` 与错误类型 `cited_chunk_does_not_support` 相应返回 `judgmentSource` = `model_prejudgment` / `human_gold` / `mixed` / `unknown`；`mixed` 时返回 `sourceBreakdown[]`（各来源 `sampleSize` 与值，分解与合并值一致）；`unknown` 在界面显示「来源未知」且不被默认归类为模型初判或人工金标；确定性指标（如引用精确率、检索命中率、MRR）`judgmentSource=null`。                                                                                                                                                                                                 |
| AC-12 | **五类错误类型统计（P0）**：报告汇总与维度行固定返回 5 个 `error_type`（`evidence_not_retrieved` / `retrieved_not_cited` / `wrong_page_citation` / `cited_chunk_does_not_support` / `answer_omits_evidence`）及固定中文主名；`count` 为命中该类型的评测题项数（同一题项同类只计 1 次，同一题项多类各计 1 次），`ratio = count / sampleSize`（`sampleSize=0` 时 `null`）；夹具构造「1 题命中 2 类错误 + 1 题命中 1 类 + 1 题无错误」→ 两类 `count` 分别正确、对应 `ratio` 之和可 > 1 且不被归一化；各类 `count` 等于按该 `errorType` 下钻筛选的 `total`；无命中类型返回 `count=0`。                                                                                                                                  |
| AC-13 | **五维度覆盖与归属规则（P0）**：`course`、`handout`、`question_type`、`batch` 四个维度中每个评测题项恰好归属 1 行且各行 `sampleSize` 之和等于批次 `sampleSize`；`question_type` 覆盖 glossary 六值；`chapter` 维度按题项金标证据映射章节归属：夹具含「单章题」「跨两章题（带跨章标记）」「无金标证据的未覆盖题项」→ 单章题进对应章行、跨章题同时计入两个章行、未覆盖题归入 `unassigned`「未归属章节」行，章行 `sampleSize` 之和大于批次 `sampleSize` 且响应 / 界面明示「跨章题项在多章重复计入，各行不可直接相加」；行内指标与批次汇总使用同一实现（同 Fixture 可核对）；空维度返回 `rows: []` 而非 0 填充行。                                                                                                      |
| AC-14 | **维度顺序确定性与标签（P0）**：五种维度重复查询结果顺序与内容逐项一致；`chapter` 按结构树阅读顺序、`question_type` 按 glossary §6.1 固定顺序、`batch` 按创建时间 + `batchId`；每行含 `dimensionKey`、`label`（中文可读）、`sampleSize`、`metrics[]`（8 项）、`errorTypes[]`（5 类）、`outcomeDistribution`、`notCoveredRefusal`；同输入重复执行顺序不变，不依赖对象键顺序 / 字典遍历顺序 / 当前时间。                                                                                                                                                                                                                                                                                                              |
| AC-15 | **下钻题项列表与筛选分页（P0）**：按维度 + 维度键筛选的 `total` 等于对应维度行 `sampleSize`（`chapter` 按同一归属口径）；按 `errorType` 筛选的 `total` 等于 F-09 对应 `count`；组合筛选（维度键 + `errorType`）结果正确；分页 `limit` 默认 20 / 上限 100、`offset` 生效，`total` 与跨页合并结果一致；排序按评测题项原始顺序 + `itemId` 升序且确定性；无结果返回 `total=0, items=[]`；合法但不存在的维度键返回空列表而非错误；列表项字段符合 `EvalItemResult` 语义（`itemId`、`questionText`、`questionType`、`outcome`、`answer`、`supportLevel`、`errorTypes`、`chunks[]` 定位摘要等）。                                                                                                                           |
| AC-16 | **题项详情与片段定位元数据（P0）**：详情返回问题、标准答案、回答、`outcome`、`regeneratedCount`、结论—引用对（`claimId` / `claimText` / `citationId` / `quotedText` / `citedPage` / `rationale` / `supportLevel` / `supportSource` / `errorTypes`）、评测批次校验记录引用、关联片段（`chunkId` / `handoutVersionId` / `headingPath` / `pageRange` / `citedPage` / 可选 `chunkCharRange` / 可选 `locator`）；每条引用至少具备 `locator` 或 `page + quotedText` 之一供本地原文定位（本地无原件时前端按 R4 标注「未在本地原件中定位（降级展示）」）；详情接口只读（不产生任何数据写入）；不返回原始讲义文件、原始版面 / 坐标、解析临时文件、密钥、提示词或模型原始响应。                                               |
| AC-17 | **失败案例入口（P0）**：失败案例列表仅返回带 ≥1 个错误类型的评测题项；按各 `errorType` 筛选分别得到 F-09 对应 `count` 条案例；排序确定性与分页同 AC-15；无任何错误类型的夹具返回 `total=0` 空列表且界面显示「无失败案例」、不伪造案例；失败案例可进入题项详情（AC-16）核对校验记录、支持度与片段定位；提供只读入口，不提供在线改写错误类型 / 支持度 / 标注的写接口。                                                                                                                                                                                                                                                                                                                                                |
| AC-18 | **多批次对比（P1）**：对比 2～10 个同 workspace、均 `completed`、同评测集版本的批次 → 返回各批次 8 项指标（含 `sampleSize` / `mean` / `confidenceInterval` / `judgmentSource`）、五类错误类型、`outcomeDistribution`、`notCoveredRefusal`，以及相对 `baselineBatchId` 的 `deltas` 与 `configDiff`（仅列不同字段及基线值 / 对比值；无差异为空数组）；`baselineBatchId` 缺省取配置基线批次，否则 `batchIds[0]` 并回传生效值；跨评测集版本 → `VALIDATION_ERROR`（400）；含非 `completed` 批次 → `REPORT_NOT_READY`（409）；`batchIds` 少于 2 / 多于 10 / 重复 → `VALIDATION_ERROR`；跨 workspace → `FORBIDDEN`；同实验批次返回 `experimentId`，否则 `null`；重复请求结果逐项一致，零模型调用。                         |
| AC-19 | **客户端本地 PNG / CSV 导出（P0）**：PNG 源自当前 ECharts 图表渲染结果，文件名含 `batchId`、范围标识与 UTC 时间戳；CSV 列 / 行 / 单元格与当前筛选表格及接口返回值逐项一致（不重算指标），UTF-8 带 BOM、首行中文表头、逗号分隔、引号 / 逗号 / 换行转义正确；以 `=` / `+` / `-` / `@` 开头的单元格被前置单引号转义（CSV 注入用例断言）；空值留空或标注「未提供」不伪造 0；导出过程零网络请求；含引文的本地导出在文件名（`local` 标识）与界面提示「含讲义原文，仅本机保存」，不触发服务端导出 / Storage 上传；导出失败有可读提示、无损坏半成品。                                                                                                                                                                       |
| AC-20 | **本地 PDF 导出（P1）**：PDF 仅经受控 IPC 交主进程 `printToPDF` 生成并另存到本地工作区导出产物目录（渲染端代码不出现直接打印 / 自行拼 PDF / 绕过 IPC 的路径）；PDF 含页眉（报告标题、`batchId`、评测集版本、配置快照、`generatedAt`、口径版本）与正文（8 项指标及样本量 / 均值 / 置信区间 / 来源标注、`outcome` 分布与正确拒答、五类错误类型、维度汇总、失败案例）；含引文时页眉标注「本地导出 · 含讲义原文，仅本机保存」；IPC 未接入 / 失败时按钮禁用并说明原因、不留下半成品文件；导出零云端上传。                                                                                                                                                                                                                |
| AC-21 | **服务端导出生成与存储（P1）**：对 `completed` 批次报告发起 `format=csv                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | pdf`导出 → 同步返回`{ exportId, format, status: "ready", redacted: true, sizeBytes, createdAt, expiresAt, downloadPath }`；`downloadPath` 为 BFF 同源路径（非 Storage / 签名 URL）；导出记录落库（`exportId`、`batchId`、`reportId`、`format`、`redacted=true`、`status`、`sizeBytes`、`createdBy`、`createdAt`、`expiresAt`）；文件存在于 Supabase Storage 私有桶的 workspace 作用域路径，仅服务端可写、无通用上传接口；`format=png`/ 未知格式 →`VALIDATION_ERROR`；报告未就绪 → `REPORT_NOT_READY`；Storage 不可用 → `EXPORT_UNAVAILABLE`；生成 / 上传失败 → `EXPORT_FAILED`且无`ready` 记录、无残留可下载对象；未认证 / 跨 workspace 按 AC-01 / AC-02。 |
| AC-22 | **服务端导出强制脱敏（P1）**：夹具在片段正文、`quotedText`、`answer`、`claimText` 中放入唯一标记串（长度 ≥ 20 字符）；断言服务端导出的 CSV 字节与 PDF 文本层 / 原始字节中不出现该标记串，也不出现其中长度 ≥ 10 的连续子串；导出中保留 `chunkId`、`handoutVersionId`、`headingPath`、`citedPage` / `pageRange`、`chunkCharRange`、`quotedTextHash`（摘要前缀）、`quotedTextLength` 等替代字段；PDF / CSV 页眉 / 表头标注「已脱敏」与导出时间、`batchId`；文件名含 `redacted`；脱敏在上传前完成（先脱敏后写 Storage；断言 Storage 对象与下载内容均为脱敏版本，无未脱敏中间对象）；脱敏结果确定性可重复（同输入同输出摘要一致）。                                                                                      |
| AC-23 | **导出产物下载、过期与清理（P1）**：下载仅经 BFF 同源路由并校验登录会话与 workspace；响应带 `Content-Disposition` 且文件名含 `batchId` / 格式 / `redacted` / UTC 时间戳；渲染进程网络记录中无任何对 Supabase Storage / 签名 URL 域名的请求，响应 / 前端状态不含签名 URL；签名 URL 默认有效期 300 秒且仅服务端 / BFF 内使用、不进日志；`exportId` 不存在、不属于该 `batchId` / workspace 或已过期清理 → `REPORT_NOT_FOUND`（404，附重新生成指引）；默认保留 7 天后由 `pg_cron` 清理对象并将导出记录置 `expired`（记录元数据保留）；导出记录列表只返回审计元数据（不含内容、Storage 路径、签名 URL）。                                                                                                                |
| AC-24 | **同步关闭 / 离线 / 未登录门控（R3，P0）**：同步关闭 / 离线 / 同步状态未知 / 未登录四类状态下，报告入口与报告页禁用并显示对应提示，对 `/api/reports/**` 与报告相关业务路由的网络请求数 = 0；已另存到本地工作区的 PNG / CSV / PDF 导出文件在断网 / 同步关闭时仍可只读打开，不触发云端请求、不重新生成报告；同步关闭前后云端已有批次 / 报告 / 导出记录不被删除，重新开启同步后可继续查询与下载；服务端不存在后台自动上传导出产物的定时任务或隐式上传路径（仅显式导出请求才写 Storage）。                                                                                                                                                                                                                              |
| AC-25 | **确定性、零模型调用与可复现（P0）**：报告生成、查询、维度、下钻、对比、导出全流程对生成 / 向量 / 重排模型适配层的调用次数 = 0（桩 / 间谍断言零调用），不产生对模型服务的网络请求；指标值、统计量、错误类型计数、排序不依赖时钟 / 随机 / locale / 文件系统顺序（仅 `generatedAt` / `createdAt` / `expiresAt` 元数据使用时间）；固定夹具 + 固定 `metricDefinitionVersion` / `statsMethodVersion` 重复执行与独立新进程执行，规范化序列化后的报告数据逐项一致。                                                                                                                                                                                                                                                        |
| AC-26 | **分层与包边界（P0）**：指标公式、置信区间、错误归因、聚合分组在 `@handout/deterministic` 有唯一实现（模块 4 评测批次、报告服务、桌面端离线统计共用）；`apps/api/src/modules/report/` 只做读取、编排与响应组装；Postgres RPC 仅 `sum` / `count`，SQL 内无指标公式 / 置信区间 / 错误归因 / 排序重复实现；`apps/web` 页面不引 `@handout/deterministic`、不引 Node / Electron 原生模块、不直连 Supabase；`pnpm lint`（含 dependency-cruiser 边界检查）通过。                                                                                                                                                                                                                                                           |
| AC-27 | **日志脱敏与隐私边界（P0）**：成功 / 空数据 / 错误 / 导出各路径的运行日志只含 `requestId`、`userId`、`route`、`status`、`latency`、`errorCode`、`batchId`、`exportId`、`format` 等脱敏字段；不含问题文本、标准答案、回答正文、引用原文、片段正文、提示词、模型原始响应、`Authorization` / JWT、API Key、连接串、本地绝对路径、Storage 签名 URL / 对象 URL；错误响应 `message` / `guidance` / `detail` 不含正文与密钥；报告与导出不提供原始讲义下载，不返回原始版面 / 坐标；渲染进程不直连任何 Supabase 服务。                                                                                                                                                                                                       |
| AC-28 | **只读不篡改与导出审计可追溯（P0）**：调用报告 / 维度 / 下钻 / 详情 / 对比接口前后，`evaluation_result`、评测批次校验记录、问答记录 / 在线校验记录、评测集版本、配置快照的行内容与行数完全不变（只读断言）；报告接口不提供修改错误类型 / 支持度 / 标注 / 配置的写接口；导出动作留下导出记录（`exportId`、`batchId`、`reportId`、`format`、`redacted`、`status`、`createdBy`、`createdAt`、`expiresAt`），记录不含正文内容与 Storage 路径泄漏（对外列表仅审计元数据）。                                                                                                                                                                                                                                              |
| AC-29 | **契约同源与默认参数生效（P0）**：报告 API DTO、枚举（8 指标 key、5 错误类型、4 outcome、6 问题类型、3 支持度、5 维度）与导出记录 schema 在 `@handout/contracts` 有唯一定义并被 `apps/api`、BFF、`apps/web` 引用（无重复定义）；复用现有错误码与枚举；报告元数据记录生效的 `confidenceLevel=0.95`、`minSampleSize=10`、`metricDefinitionVersion`、`statsMethodVersion`、`reportSchemaVersion`；导出记录记录默认 `signedUrlTtlSeconds=300`、`exportRetentionDays=7`；覆盖配置后新报告 / 新导出记录值随之变化且行为可断言；前端消费的 `ReportSummary` / `ReportMetric` / `DimensionRow` / `ErrorTypeStat` / `EvalItemResult` 语义与 REQ-FE-001 基线一致。                                                             |
| AC-30 | **统一错误封套与错误可区分（P0）**：未认证 / 越权 / 入参非法 / 报告未就绪 / 资源不存在 / 导出失败 / 导出不可用 / 内部异常分别返回 `{ error: AppError }` 封套与对应错误码（`UNAUTHENTICATED` 401、`FORBIDDEN` 403、`VALIDATION_ERROR` 400、`REPORT_NOT_READY` 409、`REPORT_NOT_FOUND` 404、`EXPORT_FAILED` 500、`EXPORT_UNAVAILABLE` 503、`INTERNAL_ERROR` 500），含服务端生成的 `requestId`、可读 `message`、`retryable`（取自 `ERROR_CODE_RETRYABLE`）；客户端可据此区分「批次未完成 / 报告未生成」与「资源不存在」「导出不可用」「无权限」，不把错误当正常数据；响应不含堆栈、上游原始错误或敏感正文。                                                                                                            |
| AC-31 | **性能与分页（P1）**：在约定基准环境对 150 题 / 3 课程 / 12～18 份讲义夹具批次做性能测试：报告汇总与维度查询 P95 ≤ 2 秒、下钻 20 题分页 ≤ 1 秒、10 批次对比 ≤ 3 秒、CSV 导出 ≤ 5 秒、PDF 导出 ≤ 10 秒（阈值以 OpenSpec 与测试与质量确认为准）；报告列表 / 下钻 / 失败案例列表均分页且默认 20 / 上限 100；长列表不阻塞界面（前端按 REQ-FE-001 AC-50 验证）。                                                                                                                                                                                                                                                                                                                                                         |

---

## 5. 非目标（本期不做）

1. **指标公式、统计口径与错误归因规则的定义**：8 项指标公式与分母、置信区间方法、五类错误类型判定边界、支持度判定协议、未覆盖类题项判定等归模块 4（`REQ-M4`）与 `@handout/deterministic`；本模块只复用其实现与已落库结果，不重新定义、不另写第二套口径。
2. **评测批次创建、调度、回放与断点续跑**：属 `ExperimentModule`（模块 4 / 6）；本模块不创建批次、不触发评测、不重跑问答，只读取已完成批次的评估结果。
3. **评测集版本、标注 / 裁决与配置快照管理**：CSV / JSON 导入、金标证据维护、多人标注与裁决、配置快照固化 / 基线复制 / 实验编排属 `DatasetModule` / `ConfigModule`（模块 6）；本模块只读引用并在对比中展示配置差异。
4. **在线问答、在线引用校验与在线支持度展示**：属 `QaModule`（模块 3）；本模块不提供问答入口、不调用模型做支持度判定。
5. **未完成 / 失败 / 取消批次的部分报告**：只对 `completed` 批次生成报告；不提供部分结果报告、不推算未完成批次的指标。
6. **离线报告生成与本地聚合兜底**：R3——同步关闭 / 离线时报告与导出不可用并提示「需开启同步并联网」，不做本地报告聚合、不做本地检索兜底；本地仅可只读打开已另存的导出文件（不重新生成报告）。
7. **本地缓存记录的离线定位校验与统计**：属模块 4 / 共享确定性包的离线能力（Q-01），不在本模块报告链路内；本模块报告为云端能力。
8. **自定义报告 / 自助分析**：不支持用户自定义维度、自定义指标公式、任意筛选组合报表、SQL 查询、数据透视表、临时拖拽图表；维度（5 个）、指标（8 项）、错误类型（5 类）固定；P2 另议。
9. **模型解读与 AI 生成报告**：不调用任何模型生成自然语言解读、摘要、改进建议或问答式报告分析（保持零模型调用与可复现）；不接入外部 BI / 分析服务。
10. **服务端 PNG 渲染与云端 PNG 归档**：PNG 由客户端 ECharts 导出并本地另存，不上传 Storage；服务端导出产物（P1）仅支持 CSV / PDF；如需服务端 PNG 归档另立需求。
11. **按维度筛选的服务端导出与批量导出**：服务端导出默认完整报告快照；按当前筛选导出由客户端 CSV 承担；服务端定时 / 批量导出、订阅推送、邮件分发不做。
12. **跨 workspace 共享、公开链接与匿名访问**：导出产物仅限 workspace 成员经本机 BFF 短时签名 URL 同源下载，不提供公开分享链接、跨 workspace 共享或匿名下载；不做报告评论 / 协作编辑。
13. **显著性检验与因果推断**：多批次对比只给描述性差值（`deltas`），不做显著性检验、置信区间重叠判定或因果结论；P2 另议。
14. **实验结论 / 论文图表自动排版**：不生成论文图号 / 章节排版稿；导出仅提供数据文件与报告版式。
15. **原始讲义与版面数据上云**：不上传原始讲义文件本体、原始版面 / 坐标、解析临时文件、片段原文到 Storage 导出产物；导出产物不含引用 / 回答 / 结论原文（强制脱敏）；同步关闭零上传。
16. **扫描版 PDF OCR、手写批注、图片公式识别；学生端、移动端；管理员后台 / 多租户组织管理**：沿用项目整体非目标。
17. **前端页面布局 / 组件 / 图表封装实现**：报告页布局、ECharts 封装、交互与状态实现归客户端开发（`REQ-FE-001`）；本需求只定义数据、口径、导出内容与边界要求。

---

## 6. 优先级（P0/P1/P2）与待确认项

### 6.1 优先级

| 优先级 | 功能项                                                                                                     | 说明                                                                                                                                                                                                                                          |
| ------ | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0     | F-01、F-02、F-03、F-04、F-05、F-06、F-07、F-08、F-09、F-10、F-11、F-12、F-13、F-15、F-20、F-22、F-23、F-24 | 报告只读闭环必需：已完成批次报告固化 → 8 项指标（样本量 / 均值 / 置信区间 / 来源）→ `outcome` 分布与正确拒答 → 五类错误类型 → 五维度汇总 → 下钻题项详情与片段定位 → 失败案例 → 客户端 PNG / CSV 本地导出 → 权限 / 只读 / 确定性 / 隐私 / 门控 |
| P1     | F-14、F-16、F-17、F-18、F-19、F-21                                                                         | 阶段 4 对比实验与归档增强：多批次 / 实验对比（服务端）、本地 PDF（主进程 `printToPDF`）、服务端导出产物（CSV / PDF 入 Storage 私有桶 + 强制脱敏 + 同源下载 + 过期清理）、性能目标                                                             |
| P2     | 自定义维度 / 指标 / 报表、显著性检验、服务端 PNG 归档、报告评论协作、AI 解读、定时 / 批量导出分发          | 本期不做，不阻塞 P0 / P1；如后续需要另立需求评估（涉及口径、隐私与高风险路径）                                                                                                                                                                |

- 验收标准 AC-01～AC-31 覆盖 P0 功能与 P1 增强：F-14 对应 AC-18；F-16 对应 AC-20；F-17～F-19 对应 AC-21～AC-23；F-21 对应 AC-31；其余 AC 对应 P0 功能。
- 交付拆分说明（供 OpenSpec / 分派参考，不改变优先级）：服务端 `ReportModule` 承担 F-01～F-14、F-17～F-20、F-22、F-23、F-24 中服务端部分；客户端 / 前端承担 F-02 页面消费、F-15（与 `REQ-FE-001` 同源）、F-16 主进程 `printToPDF`、F-17～F-19 的 BFF 同源转发与下载交互；存储 / 运维承担 Storage 私有桶 + Storage RLS + 签名 URL 策略 + `pg_cron` 过期清理；账号 / 数据承担 JWT 校验、RLS 与导出记录表。

### 6.2 默认参数与口径（可测默认值；可经服务端配置覆盖并记录）

以下默认值作为验收基线（AC-06 / AC-09 / AC-19 / AC-21～AC-23 / AC-29）；报告相关默认值唯一来源在报告配置（`@handout/deterministic/src/config/**` 或等价的确定性默认常量，契约 schema 不写默认值字面量）；覆盖后记录在报告元数据 / 导出记录中。

| 参数 / 口径                   | 默认值 / 口径                                                                                                                                                                       | 可配置 / 校验                                                                                                               | 说明                                                                                                                                                             |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 报告可用条件                  | 仅评测批次 `completed` 后生成 / 可用；1 批次 1 报告                                                                                                                                 | 不可配置                                                                                                                    | `queued` / `running` / `failed` / `cancelled` → `REPORT_NOT_READY`（409）；不提供部分报告；`completed` 后 5 秒内可查询                                           |
| 核心指标集合                  | 固定 8 项：`citation_precision` / `citation_recall` / `citation_f1` / `support_rate` / `unsupported_citation_rate` / `retrieval_hit_rate` / `mrr` / `answer_faithfulness`           | 不可配置；顺序与中文主名固定                                                                                                | 公式 / 统计单元 / 分母由模块 4 与 `@handout/deterministic` 定义；报告不新增第 9 项                                                                               |
| 错误类型集合                  | 固定 5 类：`evidence_not_retrieved` / `retrieved_not_cited` / `wrong_page_citation` / `cited_chunk_does_not_support` / `answer_omits_evidence`                                      | 不可配置；顺序与中文主名固定                                                                                                | `count` 按评测题项去重计数；`ratio = count / sampleSize`（`sampleSize=0` 为 `null`）；多错之和可 > 100%（命中率，非互斥占比）                                    |
| 汇总维度                      | 固定 5 个：`course` / `handout` / `chapter` / `question_type` / `batch`                                                                                                             | 不可配置；维度值枚举固定                                                                                                    | `chapter` 按题项金标证据映射章级节点；跨章题项多章重复计入（带标记）；无金标证据归 `unassigned`「未归属章节」；各行不可简单相加                                  |
| `confidenceLevel`（置信水平） | `0.95`                                                                                                                                                                              | （0, 1）内浮点；记录于报告元数据                                                                                            | 置信区间方法由模块 4 确定性统计实现提供；`statsMethodVersion` 记入报告元数据                                                                                     |
| `minSampleSize`（最小样本量） | `10`                                                                                                                                                                                | 正整数；记录于报告元数据                                                                                                    | `0 < sampleSize < minSampleSize` → `insufficientSample=true`（标注「样本不足」）；`sampleSize=0` → `mean=null`（「暂无数据 / 未提供」）；与模块 4 在计划阶段对齐 |
| `outcome` 分布                | 固定 4 值：`answered` / `no_retrieval` / `citation_check_failed` / `model_judged_not_covered`                                                                                       | 不可配置                                                                                                                    | 计数之和 = `sampleSize`；占比分母 = `sampleSize`（0 时为 `null`）                                                                                                |
| 未覆盖类题项正确拒答          | `outcome` ∈ {`no_retrieval`, `citation_check_failed`, `model_judged_not_covered`} 记正确拒答；`answered` 记误答；`refusalRate = correctRefusalCount / total`（`total=0` 为 `null`） | 不可配置；范围固定 `questionType=not_covered_by_handout`                                                                    | 单独展示，不替换 8 项核心指标                                                                                                                                    |
| `judgmentSource`              | `model_prejudgment` / `human_gold` / `mixed` / `unknown`                                                                                                                            | 不可配置                                                                                                                    | `mixed` 必带 `sourceBreakdown[]`；`unknown` 标注「来源未知」，不得默认归类；仅用于支持度 / 忠实度相关指标与 `cited_chunk_does_not_support`                       |
| 下钻 / 列表分页               | `limit` 默认 `20`，上限 `100`；`offset` 默认 `0`                                                                                                                                    | 整数，1 ≤ `limit` ≤ 100，`offset` ≥ 0；越界 → `VALIDATION_ERROR`                                                            | 排序：评测题项原始顺序 + `itemId` 升序；报告列表按创建时间降序 + `batchId` 字典序                                                                                |
| 多批次对比规模                | `2`～`10` 个批次；须同 workspace、均 `completed`、同评测集版本                                                                                                                      | 超出范围 / 重复 / 跨评测集版本 → `VALIDATION_ERROR`；未完成 → `REPORT_NOT_READY`                                            | `baselineBatchId` 缺省取配置基线批次，否则 `batchIds[0]` 并回传；`deltas` 仅描述性差值                                                                           |
| 客户端本地导出格式            | PNG（当前图表）、CSV（当前筛选表格）；文件名含 `batchId`、范围标识、`local`、UTC 时间戳                                                                                             | CSV：UTF-8 带 BOM、中文表头、逗号分隔、双引号转义、`=` / `+` / `-` / `@` 开头前置 `'`（CSV 注入防护）；空值留空或「未提供」 | 零网络、不重算指标；含引文时文件名与界面标注「含讲义原文，仅本机保存」；不上传云端                                                                               |
| 本地 PDF 导出                 | 主进程 `printToPDF`；A4；含页眉（标题 / `batchId` / 评测集版本 / 配置快照 / `generatedAt` / 口径版本）与正文（F-16 清单）                                                           | 页面版式细节由 OpenSpec 与客户端开发在 IPC 契约中确定                                                                       | 含引文时页眉标注「本地导出 · 含讲义原文，仅本机保存」；无半成品；不经主进程 IPC 外途径生成                                                                       |
| 服务端导出格式                | `csv` / `pdf`（P1）；默认导出完整报告快照（元数据 + 8 指标 + `outcome` / 拒答 + 5 错误类型 + 维度 + 失败案例脱敏清单）                                                              | `format` 仅允许 `csv` / `pdf`，其它 → `VALIDATION_ERROR`                                                                    | 同步生成；仅服务端写 Storage 私有桶 workspace 路径；命名含 `batchId`、格式、`redacted`、UTC 时间戳                                                               |
| 服务端导出脱敏规则            | 不输出 `quotedText`、片段正文、`answer`、`claimText` 原文；以 `textLength` + `textHash`（SHA-256 前缀 16 位）+ 定位元数据替代；页眉 / 表头标「已脱敏」                              | 不可配置；脱敏在上传前完成，确定性可重复                                                                                    | 自动化断言：导出 CSV 字节 / PDF 文本层与原始字节不含标记串及其中 ≥10 字符连续子串；标准答案若与片段正文重合长子串同样脱敏                                        |
| 签名 URL 有效期               | `signedUrlTtlSeconds = 300` 秒                                                                                                                                                      | 正整数；记入导出记录                                                                                                        | 仅服务端 / BFF 内使用，不下发渲染进程、不进日志                                                                                                                  |
| 导出产物保留期                | `exportRetentionDays = 7` 天                                                                                                                                                        | 正整数；记入导出记录                                                                                                        | `pg_cron` 清理过期对象并将记录置 `expired`；导出记录元数据保留用于审计                                                                                           |
| 导出记录状态                  | `ready` / `failed` / `expired`                                                                                                                                                      | 不可配置                                                                                                                    | 失败不保留 `ready` 记录；过期记录保留审计元数据                                                                                                                  |

### 6.3 依赖

- **上游模块与需求**：
  - 模块 4 引用准确性评估（`REQ-M4`，FOMA-34，并行定稿中）：评估结果（`evaluation_result`）、评测批次校验记录（定位校验结果、支持度判定与来源、错误类型、`outcome`、`droppedItems`）、8 项指标的确定性实现、错误归因规则、统计量与置信区间实现（`@handout/deterministic/src/metrics/**`）、评测批次状态机（`queued` / `running` / `completed` / `failed` / `cancelled`）与完成通知。**本需求与模块 4 重叠口径（指标公式、统计单元、错误归因、最小样本量、置信区间方法）以 `REQ-M4` 与 `@handout/deterministic` 为准，计划阶段对齐。**
  - 模块 6 数据集与配置管理（`REQ-M6`，FOMA-36）：评测集版本（题项顺序、问题类型、标准答案、金标证据）、配置快照（`isBaseline`、配置差异比对）、实验（`experimentId`、批次归属）；报告对比展示配置差异与实验关联。
  - 模块 3 RAG 检索与问答（`REQ-M3-001`，已定稿）：问答记录 / 在线校验记录（`outcome`、引用条目 `claimId` / `citationId` / `quotedText` / `citedPage` / `locator` / `chunkCharRange`）、引用定位元数据口径；报告题项详情与片段定位沿用同一口径。
  - 模块 1 / 2（已定稿）：结构树章级节点 / 章节路径、片段编号、页码 / 字符区间，用于 `chapter` 维度归属与片段定位元数据。
  - 前端页面与交互（`REQ-FE-001`，FOMA-33 定稿，§3.5.3 报告消费契约与 `/reports`、`/reports/[batchId]` 路由、ECharts、PNG / CSV 导出、PDF 经主进程 `printToPDF`、BFF `/api/reports/**` 路由、同步 / 登录门控）：本需求与之一致；模块 5 计划冻结最终 API 路径与 DTO 字段后同步后端到端。
- **数据与服务**：`ReportModule`（`apps/api/src/modules/report/`）；Supabase Storage 私有桶 + Storage RLS + 短时签名 URL（DD-32）；Supabase Realtime 私有频道（批次进度计数）→ BFF SSE；`pg_cron`（过期导出产物清理）；受限 RPC `sum` / `count` 评测聚合函数（不在 SQL 重写指标）；业务 trace / 运行日志脱敏。
- **契约与确定性包**：`@handout/contracts` 扩展报告 DTO / schema（`api/report.ts` 基线：`ReportSummary` / `ReportMetric` / `DimensionRow` / `ErrorTypeStat` / `EvalItemResult` / 导出记录 / 对比响应）；复用 `errors/codes.ts`、`errors/app.ts`、`errors/outcome.ts`；`@handout/deterministic` 复用模块 4 指标 / 统计 / 错误归因实现，新增报告脱敏确定性工具（如需要）。
- **模型适配层**：**无依赖**（本模块零模型调用）；模型 `deepseek-v4.1-flash` / `qwen3-embedding-8b` 仅归模块 4 评测批次使用。
- **基础设施与工程**：本机 BFF 同源转发与同源导出下载；Supabase JWT 校验（JWKS / getClaims）；RLS；Vitest + Playwright；CI 四项质量检查。

### 6.4 风险与应对

| 风险                                                                                            | 应对                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 与模块 4 / 前端并行定稿导致指标口径、字段命名、路由约定冲突（FOMA-34 / FOMA-33 / FOMA-36 并行） | 以 `REQ-M4` 与 `@handout/deterministic` 为指标唯一来源；本需求沿用 `REQ-FE-001` §3.5.3 消费基线字段；OpenSpec 计划阶段与模块 4 / 6 / 前端对齐并写入 `@handout/contracts`，架构师复核；口径差异不得在报告端另写一套 |
| `chapter` 维度跨章题项重复计入，读者误把各行相加当总量                                          | 行 `sampleSize` 必带、跨章标记 `flags`、`unassigned` 行显式存在、报告 / 界面文案明示「不可直接相加」；AC-13 夹具断言与界面提示测试                                                                                 |
| 置信区间在样本不足时被误读为稳定结论                                                            | `minSampleSize` 默认 10 + `insufficientSample` 标记 + `confidenceInterval=null` 处理 + 「样本不足」文案；`statsMethodVersion` 记入元数据；AC-09 夹具覆盖 n=0 / n=3 / n≥10                                          |
| 导出脱敏遗漏，导致讲义原文 / 引文 / 回答正文进入 Supabase Storage                               | 脱敏字段白名单（仅输出元数据 + 长度 + 摘要 + 定位）+ 上传前脱敏单测 + AC-22 标记串子串断言 + 高风险路径（Storage / 脱敏 / RLS）架构师 / 安全人工复核签字                                                           |
| 签名 URL / Storage 路径泄露或渲染进程直连 Storage                                               | BFF 同源代理下载，签名 URL 仅服务端 / BFF 内使用、短时 300 秒、不下发渲染进程、不进日志；网络断言无 Supabase 域请求（AC-23）；Storage RLS + workspace 路径；高风险路径人工复核                                     |
| 报告链路误引入模型调用或时钟依赖，破坏可复现                                                    | 设计上 `ReportModule` 不依赖模型适配层（dependency-cruiser 边界 + 单测桩零调用断言 AC-25）；指标值不依赖时钟；确定性实现唯一在 `@handout/deterministic`；报告固化快照与口径版本元数据                              |
| 大报告 / 多批次对比 / 导出超时或阻塞界面                                                        | 报告与维度查询走受限 RPC `sum` / `count` + 必要索引；列表全部分页；P1 性能目标与基准测试（AC-31）；导出同步生成限制单批次范围；失败返回 `EXPORT_FAILED` 且无残件                                                   |
| 同步关闭 / 离线 / 未登录时仍发出报告请求或误上传导出                                            | 客户端统一门控（零请求，沿用 `REQ-FE-001` 门控表）；服务端导出仅在显式请求时写 Storage，无后台自动上传；AC-24 网络计数断言；导出产物与报告记录在同步关闭时不删除                                                   |
| 失败 / 取消 / 重跑批次边界不清导致读到半成品报告                                                | 报告仅对 `completed` 批次生成，未完成一律 `REPORT_NOT_READY`；失败 / 取消批次经重跑进入 `completed` 后再生成；AC-04 覆盖各状态                                                                                     |
| 前端长列表 / 大报告数据量导致卡顿                                                               | 分页（默认 20 / 上限 100）；前端虚拟滚动 / 分页（`REQ-FE-001` AC-50）；性能目标在计划阶段确认                                                                                                                      |

### 6.5 待确认项（仅列需项目负责人 / 首领决策的范围问题；不阻塞 P0 定稿）

1. **服务端导出是否需要支持 PNG 云端归档**：本需求按「PNG 由客户端 ECharts 导出并本地另存、不上传 Storage；服务端导出产物（P1）仅 CSV / PDF（入 Storage 私有桶且强制脱敏）；本地 PDF 经主进程 `printToPDF`」定稿。Q-29 提到 Storage 私有桶可存报告导出产物（PNG / CSV / PDF），如项目负责人 / 首领要求 PNG 也云端归档，需另定服务端渲染方案与脱敏规则（不阻塞本需求 P0，建议维持当前口径）。
2. **多批次 / 实验对比的前端展示是否纳入本期阶段 4 验收**：本需求将服务端对比能力（F-14 / AC-18）定为 P1；`REQ-FE-001` 目前将多批次对比视图列为 P2 占位（阶段 4 细化）。建议首领在阶段 4 排期时确认是否同步排入前端对比视图（不阻塞本需求 P0 定稿）。

> 说明：指标公式 / 统计单元 / 错误归因 / 支持度判定 / 置信区间方法与最小样本量等属模块 4 定稿与 `@handout/deterministic` 唯一实现，计划阶段由 OpenSpec 负责人 / 架构师与模块 4 对齐后写入契约，不在本节重复列为待确认项；报告路由路径、DTO 字段名、Storage 路径与签名 URL 细节、本地 PDF IPC 通道等属 OpenSpec / 架构师在计划阶段细化事项；`chapter` 维度归属口径、脱敏字段白名单与默认参数（§6.2）已在本需求锁定为可测默认值。

---

## 附：需求追溯

| 需求来源                                                                                                              | 覆盖条目                                                                                  |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 项目描述核心模块 5、关键约束、验证方案                                                                                | F-05～F-10、F-12～F-15、F-20；AC-07～AC-17、AC-19、AC-25、AC-27                           |
| 技术栈架构图 §1 / §3（`UI` / `ECH` / `API` / `STORAGE` / `RT` / `QUEUE`）、§4.1、§4.3、§4.4、§5 数据流 7、§6 不变量 8 | F-01～F-04、F-17～F-20、F-22～F-24；AC-01～AC-06、AC-21～AC-26、AC-28～AC-30              |
| 业务架构图 图 B ⑤「看分析报告」、口径补充「错误归因 / 离线边界」                                                      | F-02、F-05～F-13、F-24；AC-05、AC-07～AC-17、AC-24                                        |
| decisions Q-01 / Q-25 / Q-27（R3、同步边界、隐私）                                                                    | F-04、F-22、F-24；AC-02、AC-24、AC-27                                                     |
| decisions Q-14 / Q-15 / Q-16 / Q-28（支持度判定来源、未覆盖归类、离线 / 在线确定性边界）                              | F-07、F-08、F-09、F-20；AC-10～AC-12、AC-25                                               |
| decisions Q-17 / Q-29 / Q-31（workspace 隔离、Supabase 服务边界、零模型调用）                                         | F-04、F-17～F-19、F-22；AC-02、AC-21～AC-23、AC-27                                        |
| DD-07 / DD-13 / DD-14 / DD-15 / DD-16 / DD-17（报告 / 统计与归因、配置 / 实验）                                       | F-03、F-05～F-09、F-14；AC-06～AC-12、AC-18                                               |
| DD-24 / DD-32（ECharts 图表与导出、Storage / Realtime / 脱敏 / 清理）                                                 | F-10～F-19、F-21；AC-13～AC-23、AC-31                                                     |
| REQ-FE-001（FOMA-33 定稿：报告页、导出、门控、消费契约基线）                                                          | F-02、F-10～F-12、F-15、F-16、F-23、F-24；AC-05、AC-13～AC-16、AC-19、AC-20、AC-24、AC-29 |
| REQ-M3-001（FOMA-32 定稿）/ REQ-M2-001（FOMA-31 定稿：片段 / 页码 / 定位元数据口径）                                  | F-10、F-12；AC-13、AC-16                                                                  |
| 模块 4 / 6 待定稿对齐（FOMA-34 / FOMA-36）                                                                            | F-03、F-05～F-09、F-14；AC-04、AC-06～AC-12、AC-18                                        |
