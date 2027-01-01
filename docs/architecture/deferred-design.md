# 留待详细设计清单（Deferred Design）

- 状态：定稿 v1.0（骨架级配套清单）
- 定稿人：小花颜（首领）；定稿日期 2027-01-01
- 关联：`decisions.md`（Q 表）、`business-architecture.md`、`tech-stack-architecture.md`、`glossary.md`
- 用法：本表既是骨架级交付的「留待详细设计清单」，也是后续详细设计 OpenSpec change 与开发任务（tasks / issue）的来源；每条「骨架已定的约束 / 不变量」在细化时不得被推翻，细化结果回写 `decisions.md` / `glossary.md` 与对应 OpenSpec change。

## 一、骨架级 vs 留待详细设计的边界

**骨架级（已入图 / 已在 `docs/architecture/` 定稿）**：分层与模块 / 容器、外部依赖与关键选型、主要数据流向、信任域 / 出域点与隐私边界、确定性 / 模型分界、角色与主链路（五阶段六环节、双泳道）、业务对象及关系、关键异常与降级路径（R1–R4 与统一错误/降级出口，以注记 / 虚线表示，不展开分支条件）、稳定节点简称与术语、每节点一句话说明。

**留待详细设计（只入本表，不画进骨架图）**：接口契约、数据模型与 SQL、算法与参数、提示词与校验细则、指标公式与口径、配置快照与实验字段、安全 / 身份实现、同步协议细节、客户端实现细节、评测实现策略、部署与工程化配置、OpenSpec 工程初始化。

## 二、DD 表

`编号 | 事项 | 骨架已定的约束 / 不变量 | 归属模块 / 层 | 建议负责人 | 计划细化阶段或 issue | 关联 Q / 节点`

| 编号 | 事项 | 骨架已定的约束 / 不变量 | 归属模块 / 层 | 建议负责人 | 计划细化阶段或 issue | 关联 Q / 节点 |
|---|---|---|---|---|---|---|
| DD-01 | 接口与契约：NestJS 路由 / DTO、统一响应结构、错误码与 outcome 枚举及 HTTP 映射 | 统一错误/降级响应；错误码见 `packages/contracts`（含 `HANDOUT_NOT_SYNCED`、`INDEX_NOT_READY`、`MODEL_UNAVAILABLE`、`MODEL_TIMEOUT`、`RATE_LIMITED`、`NO_RETRIEVAL`、`CITATION_CHECK_FAILED`、`SYNC_DISABLED`、`PARSE_FAILED` 等，完整清单留详细设计）；outcome 四值；服务端只认 JWT | 服务端 · 接入层 | 服务端与数据 | 阶段 3（详细设计 issue） | Q-15、Q-23、Q-25；技术图 `ERRF` |
| DD-02 | 客户端受控 IPC 通道白名单与命名、preload 领域方法清单、统一结果封装与错误码透传 | contextIsolation + sandbox + 无 nodeIntegration；只暴露领域级白名单方法，不暴露 raw `ipcRenderer` / 通用 `fs` / 任意路径；分域白名单 + 共享 Zod 契约（IPC 入出参）+ 统一封装；仅接受主窗口调用 | 桌面端 · Preload / 主进程 | 客户端开发 | 阶段 3 | Q-09、Q-21；技术图 `PRELOAD` / `IPCR` |
| DD-03 | 共享 `packages/contracts` 包组织：Zod schema 与类型单一事实来源 | API 入参、模型结构化输出、数据集导入、IPC 入出参、启动期配置共用；统一错误/降级码枚举并入；前后端同源 | 工程与交付层 | 服务端与数据（牵头）+ 客户端开发 + RAG 与评测 | 阶段 3 | Q-12、Q-23、Q-26；技术图 `CONTRACTS` |
| DD-04 | 数据模型：表结构 / 字段 / 类型 / 约束 / 迁移 + RLS 策略 SQL 与测试矩阵 | 隔离粒度 workspace；每请求事务内 `SET LOCAL role authenticated` / `request.jwt.claims` + 应用层显式 workspace 过滤；每张租户表 ENABLE RLS、无 claims 查不到行、跨 workspace 读取 0 行；标注/裁决硬规则不进 RLS | 数据层 · Supabase | 服务端与数据 | 阶段 3 | Q-08、Q-17；技术图 `DB` |
| DD-05 | pgvector：HNSW 参数（m、ef_construction、ef_search）、距离函数（cosine）、embedding 模型版本与重建策略 | 片段向量 1024 维；服务端 `IndexModule` 为唯一写入方；片段记录 embedding 模型版本，版本进配置快照；换模型整库重建并检出旧向量 | 数据层 / 服务端 · Index | 服务端与数据 + RAG 与评测 | 阶段 3 | Q-04；技术图 `VEC` / `M_INDEX` |
| DD-06 | 全文检索：tsvector 生成列 / 触发器、分词器与词典版本锁定、检索权重与 `ts_rank`、版本变更重建策略 | 入库与查询共用同一确定性分词器及同一锁定版本（`simple` 字典 + GIN）；分词器/词典版本进配置快照与索引元数据；版本变更重建 tsvector；具体分词器（bigram vs 词典）与权重以评测集对比确定 | 数据层 / 服务端 · Index & Retrieval | 服务端与数据 + RAG 与评测 | 阶段 3–4 | Q-13、Q-26；技术图 `FTS` |
| DD-07 | 本地工作区：目录布局、文件命名与版本规则、缓存失效与清理、本地索引介质、数据迁移 | 主进程独占；保存原始讲义、解析中间结果、规范化正文段落序列、结构树、片段、校正记录、导出产物、同步状态，以及评测集/配置本地草稿、已同步问答/校验/评测记录的本地缓存；原始讲义默认不出本机 | 桌面端 · 主进程 | 客户端开发 | 阶段 3 | Q-01、Q-22、Q-26；技术图 `LWS` |
| DD-08 | 切分算法：句子边界规则、600～800 字预算合并策略、重叠处理、稳定片段编号格式、前后片段指针 | 叶节点内按段落/句子边界切分；同章节自底向上合并至 600～800 字；不跨章节；确定性共享包 `DET-PKG` 实现；同输入同配置可复现 | 共享确定性包 / 服务端 · Evaluation | RAG 与评测 + 客户端开发 | 阶段 3 | Q-02、Q-06、Q-22；业务图 `CHUNK` |
| DD-09 | 固定长度切分基线（500/800/1000 字、重叠 100 字）配置化 | 在已入库的规范化正文段落序列上重切；配置化并进配置快照；与配置基线（Configuration Baseline）不是同一概念 | 共享确定性包 / 服务端 · Experiment | RAG 与评测 | 阶段 4 | Q-11、Q-22；`glossary.md` `baseline_fixed_chunking` |
| DD-10 | 检索参数：RRF 常数、top-k 与重排截断阈值、章节邻近性打分、无召回阈值、可选查询改写 | RRF 融合与综合排序（相似度 + 章节邻近性）为确定性；可选重排为模型阶段；无召回阈值可配置（含查询改写后判定）；top 5～8 | 服务端 · Retrieval / 确定性核心 | RAG 与评测 + 服务端与数据 | 阶段 3–4 | Q-04、Q-28；技术图 `M_RET` / `D_DET` |
| DD-11 | 模型调用：超时 / 限流 / 重试退避、结构化输出解析失败重试、统一错误提示文案、模型版本标识 | 模型不可用/超时/限流返回统一错误码，不产生无依据引用、不落库半成品答案；与「重生成一次」分属两个框；模型调用五处统一收口模型适配层；可选查询改写 / 查询 embedding 若发生记入 trace | 服务端 · 模型适配层 | RAG 与评测 + 服务端与数据 | 阶段 3 | Q-20、Q-27；技术图 `MODEL` |
| DD-12 | 提示词与校验：提示词模板内容与版本命名、结构化输出 schema、重生成反馈格式、逐条删引用判定标准 | 提示词版本进配置快照；结构化输出 Zod 校验 + 定位校验为在线门控（仅确定性项）；重生成最多 1 次；仍不通过逐条删不通过项，删除后无任何通过项则整答降级为「讲义未覆盖」响应（不返回无引用正文） | 服务端 · Qa | RAG 与评测 | 阶段 3 | Q-16、Q-28；技术图 `M_QA` |
| DD-13 | 支持度判定协议：完全/部分/不支持判定标准、模型初判与人工标注一致性检验、裁决记录字段；在线模型支持度门控（暂不引入，如需另议） | 定位校验为确定性；支持度初判/忠实度属模型环节，写入校验记录但不参与在线门控、不决定删改引用；人工复核/裁决写入标注与裁决记录，报告标注来源；「剩余项不支持整体结论」归评测侧处理 | 服务端 · Evaluation | RAG 与评测 + 文档与论文 | 阶段 4 | Q-14、Q-16、Q-28；业务图 `CITE-EVAL` |
| DD-14 | 指标口径：各指标公式与分母（引用精确率 / 召回率 / F1 / 支持率 / 无依据引用率 / 检索命中率 / MRR / 回答忠实度）、Hit@k 的 k、支持率 vs 无依据引用率、忠实度分母 | 指标名与 `glossary.md` 一致；统计单元为结论—引用对（忠实度按结论/断言，须注明模型初判或人工金标判定）；支持率与无依据引用率分别报告、非简单同义 | 服务端 · 确定性核心 | RAG 与评测 | 阶段 4 | Q-14、Q-15、Q-18；技术图 `D_DET` |
| DD-15 | 统计与归因：置信区间方法、最小样本量、失败案例取样、错误类型判定边界与人工金标映射、未覆盖类题项是否正确拒答的统计口径 | 同评测集 + 同配置可复现；报告含样本量、均值、置信区间、失败案例；错误类型五类；未覆盖类题项另记是否正确拒答 | 服务端 · Evaluation / Report | RAG 与评测 + 测试与质量 | 阶段 4 | Q-15、Q-18；业务图 `REPORT` / `AQ` |
| DD-16 | 配置快照字段清单、基线复制 / 比较规则、版本号规则 | 配置快照不可变、append-only；含模型版本、检索参数、切分参数、提示词版本、embedding 与重排版本、分词器/词典版本；基线复制为新版本行、不改旧行；批次只引用不可变 id | 服务端 · Config | 服务端与数据 + RAG 与评测 | 阶段 3 | Q-02、Q-13、Q-19；业务图 `CFG` |
| DD-17 | 实验变量清单与对比口径、批次并发 / 幂等 / 断点续跑 | 实验 = 1..N 个评测批次，一次只改一个变量（切分预算、重排开关、引用提示）；对比实验 / 消融实验；结果可共享 | 服务端 · Experiment | RAG 与评测 | 阶段 4 | Q-07、Q-03；业务图 `EXP` |
| DD-18 | 评测批次调度：批量回放、创建前校验错误码清单、指标聚合 | 服务端 `ExperimentModule` 批量执行，回放同一问答入口；绑定评测集版本 + 配置快照；所需讲义版本未同步或索引未 ready 时拒绝并返回缺失清单（`HANDOUT_NOT_SYNCED` / `INDEX_NOT_READY`）；同步关闭只停止新出域、不删除云端数据 | 服务端 · Experiment | RAG 与评测 + 服务端与数据 | 阶段 4 | Q-03、Q-07、Q-25；业务图 `EVAL` |
| DD-19 | 身份与权限：身份源（Supabase Auth 签发 vs NestJS 自签 JWT）、登录 / 刷新流程、workspace 成员与邀请、标注人/裁决人身份校验规则 | 统一 Bearer JWT + workspace 隔离；access token 短时、仅内存、经受控 IPC 按需获取；refresh 凭据只存主进程系统凭据库；401 经 IPC 刷新后重试一次；服务端只认 JWT；标注人 ≠ 裁决人、同一题项 ≥2 个独立标注身份为服务层硬规则 | 服务端 · 接入层 / Dataset | 服务端与数据 + 产品经理 | 阶段 3 | Q-09、Q-17；技术图 `AUTH` |
| DD-20 | 安全：密钥读取与轮换、日志字段白名单与禁止字段、保留期、审计表；业务 trace 结构与保留时限 | 系统凭据库仅存本地凭据；Supabase 服务凭据与模型 API Key 只存 Supabase Vault / 服务端运行时；密钥不进渲染进程、日志、代码、本地工作区；运行日志只记脱敏元数据（requestId、userId、route、status、latency、错误码），禁止 Authorization、API Key、连接串、讲义正文、模型原始响应全文；业务 trace 入 Supabase（受 RLS 约束）与日志分离 | 服务端 · 接入层 / 数据层 | 服务端与数据 + 测试与质量 | 阶段 3 | Q-08、Q-23、Q-27；技术图 `REDACT` / `TRACE` / `VAULT` |
| DD-21 | 同步协议：载荷字段、增量 / 全量、幂等键、断点续传、冲突策略、待同步队列持久化、同步状态机、回执与状态回写 | 同步仅由主进程同步协调器在开关开启时发起，复用同一会话凭据、无长期 API Key；同步对象清单见 Q-11（含规范化正文段落序列，不含原始讲义本体、原始版面/坐标、解析临时文件、本地凭据与缓存）；向量不由客户端上传；幂等键 = 讲义版本 + Chunk ID / 结构节点 ID；首次以讲义版本整包上传 | 桌面端 · 主进程 / 服务端 · Sync | 客户端开发 + 服务端与数据 | 阶段 3 | Q-01、Q-11、Q-27；技术图 `SYNC-COORD` / `M_SYNC` |
| DD-22 | 降级与提示：同步关闭 / 未同步 / 索引未 ready 的提示文案与禁用规则、本地无原件引用定位降级展示规则（R4）、离线可用范围边界 | 同步关闭时问答/评测入口禁用并提示「需开启同步并联网」；同步开启但讲义未同步 / 索引未 ready 提示 `HANDOUT_NOT_SYNCED` / `INDEX_NOT_READY`，不静默跳过；本地无原件时只读展示引用原文与定位元数据并标注「未在本地原件中定位（降级展示）」，不得显示为已核对 | 桌面端 · 渲染进程 / 主进程 | 客户端开发 + 产品经理 | 阶段 3 | Q-01、Q-25；业务图 R3 / R4 |
| DD-23 | Electron 承载与解析工作单元：静态导出资源路径与自定义协议、路由 / 代码分割 / 状态管理、工作单元选型（utilityProcess vs worker_threads）、进度 / 取消 / 内存上限、大讲义超时与解析失败分类 | Next.js 静态导出进渲染进程（sandbox、无 Node）；解析仅在主进程解析工作单元，服务端不解析原始文件；扫描版 PDF/损坏文件明确报错、不做 OCR | 桌面端 · 主进程 | 客户端开发 | 阶段 3 | Q-21、Q-22；技术图 `RENDERER` / `PARSE-WORKER` |
| DD-24 | 图表与界面：ECharts 封装 / 图表维度 / 下钻交互、PNG / CSV / PDF 导出实现、结构树虚拟滚动、人工校正撤销 / 回滚粒度、UI 布局与组件拆分 | 图表层只做渲染、下钻与导出，不重复实现指标口径与聚合；PNG/CSV 客户端导出，PDF 经主进程 `printToPDF` 另存；报告可按课程/讲义/章节/问题类型/评测批次汇总并下钻到问题与片段 | 桌面端 · 渲染进程 | 客户端开发 | 阶段 4 | Q-03、Q-21；业务图 `REPORT`；技术图 `UI` / `VIZ` |
| DD-25 | 可观测性与状态端点：健康检查字段 / 鉴权 / 探活方式 / 暴露范围、requestId / runId 生成与透传 | 轻量服务状态检查不触发真实模型调用、不泄露密钥/连接串/模型供应商配置，只返回组件名 + ok/degraded；客户端同步开关状态由本地 IPC 读取、不以云端健康检查为准；可观测锚点统一命名 | 服务端 · 接入层 | 服务端与数据 + 测试与质量 | 阶段 3 | Q-23；技术图 `HEALTH` |
| DD-26 | 测试策略：模型 Mock / 录制回放、测试用例编号规则、CI 门禁与覆盖率、E2E 切入（Playwright for Electron） | 8 条可验证不变量作为验收基线；模型适配层为可替换 provider，集成测试注入 mock / 录制回放驱动问答状态机四条路径；契约测试覆盖 IPC 白名单 + Zod schema；隐私与权限检查（日志不含密钥/原文、外发流量断言原始讲义不出本机、RLS 跨身份越权 0 行） | 测试与质量 | 测试与质量 + 运维（CI） | 阶段 3 | Q-23；技术图 §6 |
| DD-27 | 部署与工程化：托管形态、dev / prod 环境、Turborepo 任务、electron-builder 打包配置、pgvector 扩展启用与备份 | 服务端云端部署、无本地 sidecar；全栈 TypeScript + Turborepo monorepo；`packages/contracts` 与共享确定性包 `DET-PKG`；electron-builder 桌面打包 | 工程与交付层 / 运维 | 运维 + 客户端开发 + 服务端与数据 | 阶段 3 | Q-10、Q-21、Q-26；技术图 `ENG` |
| DD-28 | 同步关闭后云端已同步数据是否提供按讲义版本撤回 / 删除及同步状态回写 | 同步关闭只停止新的数据出域，不删除云端已同步数据；是否提供按讲义版本撤回 / 删除倾向在详细设计提供（产品与隐私边界，需评审确认） | 服务端 · Sync / 桌面端 · 同步协调器 | 服务端与数据 + 产品经理 | 阶段 3–4 | Q-01、Q-11；技术图 `M_SYNC` / `SYNC-COORD` |
| DD-29 | `SyncModule` → `IndexModule` 写入职责、`pendingIndex` → `ready` 状态机、片段变化增量 / 重建与幂等键 | `SyncModule` 只接收与落文本/元数据（`pendingIndex`），`IndexModule` 是索引唯一写入方（预分词 tsvector + 向量、记录版本、置 `ready`）；幂等键 = 讲义版本 + Chunk ID / 结构节点 ID；片段变化触发重建/增量 | 服务端 · Sync / Index | 服务端与数据 | 阶段 3 | Q-05、Q-11、Q-12；技术图 `M_SYNC` / `M_INDEX` |
| DD-30 | OpenSpec 初始化与 change 落盘：`openspec init`、创建 `define-architecture-skeleton`（proposal / design / specs / tasks）、归档并同步 specs | 不手造 `openspec/`；CLI 可用后按 OpenSpec 约定创建 change，specs 精简为跨模块可验收约束（约 4～5 条），不把图结构或模块列表写成 spec；归档后 sync 到 `openspec/specs/architecture-constraints/spec.md` | OpenSpec / 工程与交付层 | OpenSpec 负责人 | CLI 可用后另开 issue | Q-24；`README.md` |
| DD-31 | 模型部署形态：DeepSeek 第三方 API、BGE-M3 / bge-reranker-v2-m3 自部署 vs 托管 API | DeepSeek 为第三方 API（确定出域点）；BGE-M3 / 重排部署形态留详细设计，走托管 API 同属第二出域点 `EGRESS-MODEL`；模型版本进配置快照 | 服务端 · 模型适配层 | RAG 与评测 + 服务端与数据 | 阶段 3 | Q-04、Q-20、Q-27；技术图 `MODEL` / `LLMAPI` |

## 三、后续详细设计 change 建议

- 各组 DD 可按模块拆成后续 OpenSpec change（例如：`desktop-workspace-ipc`、`server-sync-index`、`rag-qa-citation`、`evaluation-experiment-report`、`dataset-config`、`privacy-auth-observability`），每个 change 的 `proposal.md` / `tasks.md` 直接引用本表 DD 编号与 `decisions.md` Q 编号，不重新发明约束。
- 本表条目在详细设计定稿后标注「已细化 → 关联 change / 决策」，不删除历史记录。
