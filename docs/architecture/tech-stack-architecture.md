# 技术栈架构图 Tech Stack Architecture（骨架版）

- 状态：定稿 v1.1（骨架级；v1.1 为图源复核修正：术语 / 简称 / 编号口径 / 信任域与出域点标注 / 在线与评测批次校验记录口径，骨架结论不变）
- 定稿人：小花颜（首领）；讨论载体：FOMA-9 第一轮多角色讨论与首领定稿（2027-01-01）
- 关联：`decisions.md`（Q-01～Q-28）、`deferred-design.md`（DD 表）、`glossary.md`（节点简称登记见 §3）、OpenSpec change `define-architecture-skeleton`
- 编号约定：阶段一律写「阶段N」、环节一律写「环节N」，引用节点优先用稳定简称；图内不写论文图号（图号见 `README.md` 对照表）
- 论文对应：第 2 章相关技术（选型依据）→ 第 4 章 图 4-2 技术栈架构图（子图 图 4-2a 随图 4-2 排版）

图例：`[确定性]` 确定性环节 / 确定性代码（含共享确定性包 `DET-PKG`）；`[模型]` 模型适配层（唯一模型调用处）；`[信任域 A]` 本地（渲染进程 + preload + Electron 主进程 + 本地工作区 + 本机系统凭据库）；`[信任域 B]` 云端（NestJS + Supabase）；`[出域点]` 数据离开所属信任域 / 受信边界的通道：`EGRESS-SYNC`（本地 → 云端，离开信任域 A）与 `EGRESS-MODEL`（服务端模型适配层 → 模型服务，离开信任域 B）。

## 1. 技术栈架构图（分层）

```mermaid title="技术栈架构图（骨架版）"
flowchart TB
  subgraph DESKTOP["桌面端 · 本地（信任域 A）"]
    subgraph RENDERER["渲染进程 Renderer（sandbox，无 Node / 文件系统权限；Next.js 静态导出 + Shadcn UI + ECharts）"]
      UI["界面与图表层 UI & Chart Layer<br/>界面层 Shadcn UI：讲义工作台 / 结构树校正 / 片段检查 / 问答与引用卡片 / 数据集与配置面板 / 评测面板 / 报告视图"]
      VIZ["图表层 ECharts<br/>指标图 · 分布图 · 基线对比 · 下钻 · PNG/CSV/PDF 导出"]
      CADP["客户端适配层 Client Adapter<br/>桌面适配器（window.desktopAPI）+ 云端适配器（HTTPS → NestJS）"]
      UI --> VIZ
      UI --> CADP
    end

    PRELOAD["Preload 受控桥 Preload Bridge<br/>contextBridge · 领域级白名单方法 + Zod 契约校验<br/>不暴露 raw ipcRenderer / 通用 fs / 任意路径"]

    subgraph MAIN["Electron 主进程 Main Process（唯一本地权限持有者）[确定性]"]
      IPCR["受控 IPC 路由<br/>分域白名单 · 来源校验 · 统一结果封装（含错误码）"]
      IMP["导入与文件服务<br/>选择 · 类型校验 · 内容哈希 · 入库 · 另存为"]
      PARSEWORKER["解析工作单元 Parse Worker<br/>PARSE-WORKER（对应业务环节 PARSE）<br/>pdfjs-dist / mammoth / officeparser"]
      STRUCT["结构建模与人工校正<br/>Structure Tree · Manual Correction"]
      DETPKG["共享确定性包 DET-PKG（桌面执行本地部分）[确定性]<br/>结构建模 · 结构感知切分 · 固定长度基线切分 · 稳定编号<br/>定位校验 · 指标统计 / 错误归因（离线可用确定性能力）"]
      LWS[("本地工作区 Local Workspace<br/>原始讲义 · 解析中间结果 · 规范化正文段落序列<br/>结构树 · 文本片段 · 校正记录 · 导出产物 · 同步状态<br/>评测集/配置本地草稿 · 已同步问答/校验/评测记录的本地缓存")]
      SYNCCOORD["同步协调器 Sync Coordinator<br/>SYNC-COORD · 同步开关权威状态（默认关闭、首次开启明示上传内容）<br/>待同步变更集 · 推送 / 回执 / 重试（开关关闭时不发起同步请求）"]
      CREDADP["凭据适配器 Credential Adapter<br/>CRED-ADAPTER → 系统凭据库（仅本地凭据，refresh 凭据只存此处，不回传明文）"]
    end

    CREDSTORE["系统凭据库 OS Credential Store<br/>CRED-STORE · 本机 · 信任域 A 内（非出域点）<br/>仅本地凭据（refresh 凭据等）"]
  end

  subgraph SERVER["服务端 NestJS（云端 · 信任域 B）"]
    subgraph ACCESS["接入层 Access Layer（横切）"]
      AUTH["请求级身份校验 Request-level Authentication<br/>仅认 Bearer JWT → userId / workspaceId / 职责标签<br/>不信任客户端自报身份；CORS 仅桌面端应用源 + HTTPS"]
      ZOD["Zod 校验 Zod Validation<br/>四处：API 入参 · 模型结构化输出 · 数据集导入 · 启动期配置<br/>schema 与类型来自共享 packages/contracts（IPC 入出参亦复用）"]
      REDACT["日志脱敏拦截器 Log Redaction<br/>LOG-MASK · 运行日志仅脱敏元数据：requestId / userId / route / status / latency / 错误码"]
      ERRF["统一错误 / 降级响应<br/>ERR-RESP · 错误码见 packages/contracts；含 HANDOUT_NOT_SYNCED / INDEX_NOT_READY"]
      HEALTH["服务状态检查<br/>HEALTH · 轻量探活：不触发真实模型调用、不泄露密钥/连接串/模型供应商配置"]
      TRACE["业务 trace 拦截器<br/>可回放记录入 Supabase（受 RLS 约束，与运行日志分离）"]
    end

    subgraph BIZ["业务模块层 Business Module Layer"]
      M_COURSE["CourseModule 课程与讲义<br/>片段文本由 SyncModule 落库（pendingIndex），索引列由 IndexModule 写入（ready）"]
      M_DATASET["DatasetModule 数据集"]
      M_CONFIG["ConfigModule 配置快照"]
      M_SYNC["SyncModule 同步接收<br/>变更集接收 · 鉴权 · Zod · 幂等 · 写同步记录<br/>落元数据 / 结构树 / 正文段落 / 片段文本（pendingIndex）"]
      M_INDEX["IndexModule 索引构建（索引唯一写入方）<br/>确定性预分词生成 tsvector + BGE-M3 1024 维向量<br/>记录 embedding 模型版本与分词器版本 → ready<br/>与 Retrieval 共用同一确定性分词器及锁定版本"]
      M_RET["RetrievalModule 检索<br/>向量召回 ∥ 全文召回 → RRF → 综合排序 → 可选重排 → top 5～8"]
      M_QA["QaModule 问答编排<br/>提示词版本绑定 · 结构化输出 Zod 校验 · 确定性引用校验门控<br/>重生成一次 / 逐条删引用 / 降级；在线校验记录只含定位校验结果 + outcome"]
      M_EVAL["EvaluationModule 引用评估<br/>单题定位校验 + 支持度初判 / 忠实度（写入评测批次校验记录，不参与在线门控）+ 指标函数 + 错误归因"]
      M_EXP["ExperimentModule 评测批次 / 实验<br/>批量回放 · 绑定评测集版本 + 配置快照 · 聚合 / 对比"]
      M_REPORT["ReportModule 报告与分析"]
    end

    subgraph DET["确定性核心 Deterministic Core（领域服务，自研 TS）[确定性]"]
      D_LOC["定位校验 Localization Check<br/>引用编号 ∈ 候选片段 · 引用原文逐字定位 · 页码一致"]
      D_DET["RRF 融合 · 综合排序（相似度 + 章节邻近性，确定性）<br/>指标统计 · 错误归因 · 配置快照比对"]
    end

    subgraph MODEL["模型适配层 Model Adapter（唯一模型调用处；LangChain.js 仅做调用与结构化输出解析）[模型]"]
      M_DS["DeepSeek（OpenAI 兼容）<br/>生成 · 可选查询改写 · 支持度初判 / 忠实度（评测批次）"]
      M_EMB["BGE-M3<br/>embedding 1024 维"]
      M_RR["bge-reranker-v2-m3<br/>可选重排（模型阶段）"]
    end
  end

  subgraph DATA["数据层"]
    subgraph SUPA["Supabase PostgreSQL（信任域 B 内的受管云数据服务）"]
      DB[("业务表 + RLS（workspace 粒度）<br/>每请求事务内 SET LOCAL role / claims + 应用层显式过滤")]
      VEC[("pgvector · HNSW 向量索引")]
      FTS[("GIN 全文索引 tsvector<br/>入库确定性预分词 + simple 字典；分词器 / 词典版本锁定进配置快照")]
      VAULT[("Supabase Vault<br/>Supabase 服务凭据 · 模型 API Key（仅服务端运行时）")]
    end
  end

  subgraph EXT["出域点（离开信任域 B）"]
    LLMAPI["模型服务 EGRESS-MODEL · 模型调用出域<br/>发送：问题文本 · 提示词 · 检索候选（重排）· 片段与结论/引用原文（支持度/忠实度评判）<br/>DeepSeek 为第三方 API（确定出域点）；BGE-M3 / 重排部署形态留 DD（托管 API 同属第二出域点）"]
  end

  subgraph ENG["工程与交付层 Engineering & Delivery Layer（底栏 / 图注，不占架构主层）"]
    LANG["全栈 TypeScript"]
    TURBO["Turborepo monorepo"]
    CONTRACTS["packages/contracts<br/>Zod schema 与类型单一事实来源<br/>API 入参 · 模型结构化输出 · 数据集导入 · IPC 入出参 · 启动期配置"]
    DETPKG_ENG["共享确定性包 DET-PKG<br/>桌面本地部分 + 服务端确定性核心 / 评测链路复用同一实现"]
    BUILDER["electron-builder"]
  end

  CADP -->|"受控 IPC"| PRELOAD
  PRELOAD --> IPCR
  IPCR --> IMP & PARSEWORKER & STRUCT & DETPKG & SYNCCOORD & CREDADP
  IPCR -->|"读取片段 / 结构树 / 原文定位 / 本地草稿与缓存"| LWS
  IMP --> LWS
  PARSEWORKER --> LWS
  STRUCT --> LWS
  DETPKG --> LWS
  LWS --> SYNCCOORD
  CREDADP --> CREDSTORE

  CADP -->|"HTTPS 业务 API（受鉴权约束的业务通路，不属同步数据出域；Bearer JWT）"| AUTH
  SYNCCOORD -->|"HTTPS 同步变更集（仅同步开启时；EGRESS-SYNC 门控本地解析产物出域与云端依赖能力；复用同一会话凭据，无长期 API Key）"| AUTH
  AUTH --> ZOD
  ZOD --> M_SYNC & M_COURSE & M_DATASET & M_CONFIG & M_RET & M_QA & M_EVAL & M_EXP & M_REPORT

  HEALTH -.->|"只读探活：不调真实模型、不泄密钥"| DB

  M_SYNC -->|"落元数据 / 结构树 / 正文段落 / 片段文本（pendingIndex）"| DB
  M_SYNC -->|"触发索引"| M_INDEX
  M_INDEX -->|"确定性预分词 tsvector（同一分词器 + 锁定版本）"| FTS
  M_INDEX -->|"1024 维 + HNSW"| VEC
  M_INDEX -->|"embedding（批量）"| M_EMB
  M_INDEX -->|"记录 embedding 模型版本 / 分词器版本 → ready"| DB

  M_RET -->|"向量召回（pgvector HNSW）"| VEC
  M_RET -->|"全文召回（tsvector + GIN，与 Index 共用同一分词器及版本）"| FTS
  M_RET -->|"RRF 融合 + 综合排序（确定性）"| D_DET
  M_RET -->|"查询向量化"| M_EMB
  M_RET -->|"可选查询改写"| M_DS
  M_RET -->|"可选重排（模型，独立阶段）"| M_RR
  M_QA -->|"检索候选"| M_RET
  M_QA -->|"生成 / 结构化输出"| M_DS
  M_QA -->|"在线引用校验门控（仅确定性项）"| D_LOC
  M_QA -->|"问答记录 / 在线校验记录（定位校验结果 + outcome）/ trace"| DB
  M_EVAL --> D_LOC
  M_EVAL --> D_DET
  M_EVAL -->|"支持度初判 / 忠实度（写入评测批次校验记录，不参与在线门控）"| M_DS
  M_EVAL --> DB
  M_EXP -->|"批量回放同一问答链路"| M_QA
  M_EXP -->|"单题评估"| M_EVAL
  M_EXP --> DB
  M_REPORT -->|"聚合查询 / 下钻"| DB
  M_DATASET --> DB
  M_CONFIG --> DB
  M_COURSE --> DB

  VAULT -.->|"运行时读取凭据注入"| M_DS & M_EMB & M_RR
  M_DS & M_EMB & M_RR -.->|"EGRESS-MODEL 模型调用出域"| LLMAPI
  DETPKG -.->|"同一实现复用"| D_LOC
  DETPKG -.->|"同一实现复用"| D_DET
  DETPKG_ENG -.-> DETPKG
  DETPKG_ENG -.-> D_LOC
  DETPKG_ENG -.-> D_DET
  CONTRACTS -.-> ZOD
  CONTRACTS -.-> PRELOAD
```

## 2. 问答状态机 / 降级路径（子图）

图 4-2a（随图 4-2 排版的子图）。

```mermaid title="问答状态机 / 降级路径（子图）"
flowchart LR
  S0(["接收问题"]) --> S1["检索：混合召回 → RRF → 综合排序 → 可选重排 → top 5～8"]
  S1 -->|"R1 无召回（或查询改写后仍无召回）"| NC1["讲义未覆盖<br/>outcome=no_retrieval<br/>不调用答案生成模型<br/>（可选查询改写 / 查询 embedding 若发生记入 trace）"]
  S1 -->|"有召回"| G1["依据片段生成<br/>结构化输出 + Zod 校验"]
  G1 --> V1{"引用校验（在线门控：仅确定性项）<br/>结构化输出 Schema + 定位校验<br/>不调用模型做支持度初判"}
  V1 -->|"通过"| OK1["返回带引用回答<br/>outcome=answered<br/>regeneratedCount=0"]
  V1 -->|"不通过（R2）"| G2["带反馈重生成一次（仅一次）"]
  G2 --> V2{"再次引用校验（确定性）"}
  V2 -->|"通过"| OK2["返回带引用回答<br/>outcome=answered<br/>regeneratedCount=1"]
  V2 -->|"仍不通过"| DEL["按引用条目逐条删除不通过项"]
  DEL -->|"仍有通过项"| OK3["返回保留通过项的带引用回答<br/>outcome=answered（记录已删项）"]
  DEL -->|"删除后无任何通过项"| NC2["整答降级为「讲义未覆盖」响应<br/>outcome=citation_check_failed<br/>不返回无依据断言与无引用正文"]
  S1 -.->|"模型不可用 / 超时 / 限流"| ERR["统一错误码 ERR-RESP<br/>不产生无依据引用<br/>不落库半成品答案"]
  G1 -.->|"模型不可用 / 超时 / 限流"| ERR
  G2 -.->|"模型不可用 / 超时 / 限流"| ERR
  OK1 -.->|"写在线校验记录"| VREC["在线校验记录<br/>定位校验结果 + outcome（含重生成记录）"]
  OK2 -.-> VREC
  OK3 -.-> VREC
  NC1 -.->|"R1/R2 降级也写校验记录并记 outcome"| VREC
  NC2 -.-> VREC
  S1 -.->|"R3 同步关闭 / 离线：问答不可用<br/>同步开启但讲义未同步 / 索引未 ready：提示 HANDOUT_NOT_SYNCED / INDEX_NOT_READY，不静默跳过"| SYNCHINT["SYNC-HINT<br/>提示：需开启同步并联网 / 先同步该讲义"]
```

## 3. 节点一句话说明

| 简称 | 节点 | 一句话说明 | 所属层 |
|---|---|---|---|
| RENDERER | 渲染进程 | Electron 渲染进程：Next.js 静态导出 + Shadcn UI + ECharts，`sandbox`、无 Node / 文件系统权限，不直连 Supabase、不持模型密钥。 | 桌面端 |
| UI | 界面与图表层（界面层） | 渲染进程内唯一前端界面：讲义工作台、结构树校正、片段检查、问答与引用卡片、数据集与配置面板、评测面板、报告视图。 | 桌面端 · 渲染进程 |
| VIZ | 图表层（ECharts） | 只做图表渲染、下钻交互与导出（PNG/CSV 客户端导出；PDF 经主进程 `printToPDF` 另存），不重复实现指标口径与聚合。 | 桌面端 · 渲染进程 |
| CADP | 客户端适配层 | 桌面适配器走 `window.desktopAPI` 经受控 IPC 访问本地能力；云端适配器经 HTTPS 直连 NestJS 业务 API（Bearer JWT），这是受鉴权约束的业务通路、不属同步数据出域。 | 桌面端 · 渲染进程 |
| PRELOAD | Preload 受控桥 | `contextBridge` 只暴露领域级白名单方法（导入讲义、读结构树、保存校正、触发切分、读片段、同步、导出另存、凭据状态、按需获取 access token），入参/回参用共享 Zod 契约，不暴露 raw `ipcRenderer` / 通用 `fs` / 任意路径。 | 桌面端 |
| IPC | 受控 IPC | 主进程侧按域白名单分发、校验调用来源、统一封装结果（含错误码）并仅接受主窗口调用（图内 Mermaid id：`IPCR`）。 | 桌面端 · 主进程 |
| MAIN | Electron 主进程 | 唯一本地权限持有者：导入与文件服务、解析工作单元、结构建模与人工校正、共享确定性包（本地部分）、本地工作区、同步协调器、凭据适配器。 | 桌面端 · 主进程 |
| IMP | 导入与文件服务 | 通过系统文件对话框选择文件、校验类型/大小/内容哈希并复制入本地工作区，提供另存为；扫描版 PDF/损坏文件明确报错。 | 桌面端 · 主进程 |
| PARSE-WORKER | 解析工作单元 | `pdfjs-dist` / `mammoth` / `officeparser` 在独立工作单元中解析 PDF/PPTX/DOCX，产出结构树、规范化正文段落序列与页码/字符区间；对应业务环节 `PARSE`。 | 桌面端 · 主进程 |
| STRUCT | 结构建模与人工校正 | 生成课程—讲义—章—节—小节—段落结构树并保存人工校正（层级 / 合并误判节点 / 删除页眉页脚）与人工校正记录。 | 桌面端 · 主进程 |
| DET-PKG | 共享确定性包 | Turborepo 内共享 TS 包：结构建模、结构感知切分 + 固定长度基线切分（500/800/1000 字、重叠 100 字）、稳定编号，以及定位校验 + 指标统计/错误归因等离线可用确定性能力；桌面主进程执行本地部分，服务端确定性核心与评测链路复用同一实现（图内 Mermaid id：`DETPKG` / `DETPKG_ENG`）。 | 桌面端 · 主进程 / 服务端 · 确定性核心 |
| WORKSPACE | 本地工作区 | 主进程独占的本地存储：原始讲义、解析中间结果、规范化正文段落序列、结构树、文本片段、校正记录、导出产物、同步状态，以及评测集/配置本地草稿、已同步问答/校验/评测记录的本地缓存（支撑 R3 离线定位校验与统计；图内 Mermaid id：`LWS`）。 | 桌面端 · 主进程 |
| SYNC-COORD | 同步协调器 | 同步开关的权威状态（默认关闭、首次开启明示上传内容），维护待同步变更集并推送变更集到 NestJS，回执回写本地同步状态；开关关闭时不发起任何同步请求（图内 Mermaid id：`SYNCCOORD`）。 | 桌面端 · 主进程 |
| CRED-ADAPTER | 凭据适配器 | 主进程独占访问系统凭据库（只存本地凭据，如 refresh 凭据），渲染进程只能拿到「是否已配置」等非敏感状态（图内 Mermaid id：`CREDADP`）。 | 桌面端 · 主进程 |
| CRED-STORE | 系统凭据库 | 本机 OS 凭据库，位于信任域 A 内、非出域点；仅存本地凭据（refresh 凭据等）；Supabase 服务凭据与模型 API Key 只存 Supabase Vault / 服务端运行时，不进本地工作区、渲染进程、日志与代码。 | 桌面端 · 本地（信任域 A） |
| ACCESS | 接入层 | NestJS 横切层：请求级身份校验、Zod 校验、日志脱敏拦截器、统一错误/降级响应、服务状态检查、业务 trace。 | 服务端 · 接入层 |
| AUTH | 请求级身份校验 | 全局守卫只认 `Authorization: Bearer <JWT>`，校验签名/过期/issuer/audience 后解析 userId、可访问 workspace 与职责标签写入请求上下文；不信任客户端自报身份。 | 服务端 · 接入层 |
| ZOD | Zod 校验 | 在四处执行：API 入参、模型结构化输出、数据集导入、启动期配置；schema 与类型在共享 `packages/contracts` 中前后端同源（IPC 入出参亦复用）。 | 服务端 · 接入层 |
| LOG-MASK | 日志脱敏拦截器 | 运行日志只记脱敏元数据（requestId、userId、route、status、latency、错误码），禁止记录 Authorization、API Key、连接串、讲义正文、模型原始响应全文（图内 Mermaid id：`REDACT`）。 | 服务端 · 接入层 |
| ERR-RESP | 统一错误 / 降级响应 | 统一错误码与响应结构（枚举见 `contracts`），区分环境故障与业务降级；含 `HANDOUT_NOT_SYNCED`、`INDEX_NOT_READY`（图内 Mermaid id：`ERRF`）。 | 服务端 · 接入层 |
| HEALTH | 服务状态检查 | 轻量 readiness/status 节点：不触发真实模型调用、不泄露密钥/连接串/模型供应商配置，只返回组件名 + ok/degraded；客户端同步开关状态由渲染进程经受控 IPC 读取本地状态，不以云端健康检查为准。 | 服务端 · 接入层 |
| TRACE | 业务 trace | 记录配置快照 id、检索候选、生成结果、校验结果、重生成标记、outcome、批次 id 等可回放信息并入库（Supabase，受 RLS 约束，与运行日志分离）。 | 服务端 · 接入层（横切） |
| BIZ | 业务模块层 | NestJS 业务模块：Course、Dataset、Config、Sync、Index、Retrieval、Qa、Evaluation、Experiment、Report。 | 服务端 · 业务模块层 |
| Course | CourseModule | 课程、讲义、讲义版本、结构节点与文本片段元数据；片段文本由 `SyncModule` 落库（`pendingIndex`），索引列由 `IndexModule` 写入（`ready`）。 | 服务端 · 业务模块层 |
| Dataset | DatasetModule | 评测集版本、评测题项、金标证据、标注与裁决记录及 CSV/JSON 导入校验。 | 服务端 · 业务模块层 |
| Config | ConfigModule | 配置快照（不可变、append-only）、提示词版本、基线复制（复制为新版本行，不改旧行）。 | 服务端 · 业务模块层 |
| Sync | SyncModule | 同步接收：接收主进程变更集，鉴权、Zod 校验、幂等，写同步记录与状态，落元数据/结构树/正文段落/片段文本（状态 `pendingIndex`）。 | 服务端 · 业务模块层 |
| Index | IndexModule | 索引唯一写入方：确定性预分词生成 tsvector + BGE-M3 1024 维向量，记录 embedding 模型版本与分词器版本并置 `ready`；与 Retrieval 共用同一确定性分词器及锁定版本；片段变化触发重建/增量。 | 服务端 · 业务模块层 |
| Retrieval | RetrievalModule | 向量召回 ∥ 全文召回 → RRF 融合 → 综合排序（相似度 + 章节邻近性，确定性）→ 可选模型重排 → 取 top 5～8。 | 服务端 · 业务模块层 |
| Qa | QaModule | 问答编排状态机：提示词版本绑定、结构化输出 Zod 校验、确定性引用校验门控、重生成一次、逐条删引用/整答降级、问答记录与在线校验记录（定位校验结果 + outcome，含重生成记录）落库；不调用模型做支持度初判/忠实度。 | 服务端 · 业务模块层 |
| Evaluation | EvaluationModule | 评测批次评估：定位校验（确定性）+ 支持度初判/忠实度（模型，写入评测批次校验记录，不参与在线门控）+ 指标函数 + 错误归因；与在线问答共享同一确定性定位校验。 | 服务端 · 业务模块层 |
| Experiment | ExperimentModule | 评测批次调度：创建前校验讲义版本已同步且索引 ready，绑定评测集版本 + 配置快照，批量回放同一问答入口，聚合均值/置信区间与实验对比。 | 服务端 · 业务模块层 |
| Report | ReportModule | 按课程/讲义/章节/问题类型/评测批次聚合查询、下钻到问题与片段、支持导出数据。 | 服务端 · 业务模块层 |
| DET-CORE | 确定性核心 | 服务端自研 TS 领域服务：定位校验、RRF 融合、综合排序、指标统计、错误归因、配置快照比对；数据库召回查询本身也是确定性查询。 | 服务端 · 确定性核心 |
| D_LOC | 定位校验 | 确定性校验引用编号 ∈ 候选片段集合、引用原文逐字定位、页码一致；在线问答与批量评测共用；离线时桌面主进程用 `DET-PKG` 内同一实现。 | 服务端 · 确定性核心（共享包） |
| D_DET | 确定性领域服务 | RRF 融合、相似度 + 章节邻近性综合排序（确定性）、指标统计（引用精确率/召回率/F1/支持率/无依据引用率/检索命中率/MRR/忠实度）、错误归因、配置快照比对。 | 服务端 · 确定性核心 |
| MODEL-ADAPTER | 模型适配层 | 唯一模型调用处；LangChain.js 仅做模型调用与结构化输出解析。 | 服务端 · 模型适配层 |
| DeepSeek | DeepSeek | 默认 OpenAI 兼容接口（第三方 API，确定出域点）：答案生成、可选查询改写、评测批次的支持度初判 / 忠实度评判。 | 服务端 · 模型适配层 |
| BGE-M3 | BGE-M3 | 1024 维向量化：查询向量（在线）与片段向量（`IndexModule` 批量）；部署形态（自部署 vs 托管 API）留 DD，托管 API 同属第二出域点。 | 服务端 · 模型适配层 |
| RERANKER | bge-reranker-v2-m3 | 可选重排模型（模型阶段，与确定性综合排序分开）；部署形态留 DD。 | 服务端 · 模型适配层 |
| SUPA | Supabase PostgreSQL + pgvector | 信任域 B 内的受管云数据服务：业务表 + RLS、向量索引、全文索引、Vault。 | 数据层 · 云端 |
| DB | 业务表 + RLS | 业务数据表，按 workspace 启用 RLS；每请求事务内 `SET LOCAL role/claims` + 应用层显式 workspace 过滤兜底。 | 数据层 · 云端 |
| VEC | pgvector | HNSW 向量索引，存储 1024 维片段向量（图内 Mermaid id：`VEC`）。 | 数据层 · 云端 |
| FTS | 全文索引 | tsvector + GIN；入库与查询共用同一确定性预分词器及锁定版本（`simple` 字典 + ts_rank），分词器/词典版本进配置快照与索引元数据，变更重建 tsvector。 | 数据层 · 云端 |
| VAULT | Supabase Vault | 云端服务端密钥的运行时来源：Supabase 服务凭据与模型 API Key 只存此处/服务端运行时；不进渲染进程、日志、代码、本地工作区。 | 数据层 · 云端 |
| EGRESS-MODEL | 模型服务（模型调用出域） | 第二出域点：服务端模型适配层 → 模型服务，离开信任域 B；发送问题文本、提示词、检索候选（重排）、片段与结论/引用原文（支持度/忠实度评判）；DeepSeek 为第三方 API（确定出域点），BGE-M3/重排部署形态留 DD（图内 Mermaid id：`LLMAPI`）。 | 出域点（信任域 B 外） |
| ENG-DELIVERY | 工程与交付层 | 底栏/图注：全栈 TypeScript、Turborepo monorepo、`packages/contracts`、共享确定性包 `DET-PKG`、electron-builder；不占架构主层。 | 工程与交付层 |

## 4. 信任域、出域点与确定性 / 模型分界

### 4.1 信任域、出域点与密钥边界

- **信任域 A（本地）**：渲染进程（sandbox，无 Node）+ preload 受控桥 + Electron 主进程 + 本地工作区 + 本机系统凭据库。原始讲义文件本体、原始版面/坐标、解析临时文件、本地凭据与缓存不出本机；系统凭据库位于本机信任域 A 内，**不是出域点**。
- **同步开关（`EGRESS-SYNC`，同步层面的唯一出域通道）**：门控**本地解析产物（结构树、规范化正文段落序列、片段等）出域**以及**索引构建、检索问答、评测批次、报告生成等依赖云端的能力**；默认关闭，首次开启明示上传内容；仅开启时由主进程同步协调器推送变更集到 NestJS；同步关闭只停止新的数据出域，不删除云端已同步数据；本地解析/校正/切分/片段检查链路不触网；同步关闭时评测集/配置可在本地编辑草稿，云端提交与同步需开启同步。
- **业务通路**：渲染进程 → NestJS 业务 API（HTTPS + Bearer JWT）是受鉴权约束的业务通路，**不属于同步数据出域**；同步关闭时问答/评测入口禁用且不发请求。
- **信任域 B（云端）**：NestJS 服务端 + Supabase PostgreSQL/pgvector（信任域 B 内的**受管云数据服务**）+ Vault。渲染进程经 HTTPS 直连 NestJS，不直连 Supabase；主进程也不直连 Supabase，不持有 Supabase 凭据。
- **第二出域点（`EGRESS-MODEL`，模型调用出域）**：服务端模型适配层 → 模型服务，离开信任域 B；发送问题文本、提示词、检索候选（重排）、片段与结论/引用原文（支持度/忠实度评判）。DeepSeek 为第三方 API，属**确定出域点**；BGE-M3 / 重排的部署形态（信任域 B 内自部署 vs 托管 API）留 DD，走托管 API 同属第二出域点。
- **密钥边界**：系统凭据库仅存本地凭据（refresh 凭据等）；Supabase 服务凭据与模型 API Key 只存 Supabase Vault / 服务端运行时；任何密钥不进渲染进程、日志、代码与本地工作区。
- **业务 trace**：入 Supabase，受 RLS 约束，与运行日志分离。

### 4.2 同步对象清单（Q-11 更正定稿）

- **同步**：讲义元数据 + 结构树 + **规范化正文段落序列（段落文本 + 页码/字符区间 + 所属结构节点，已去页眉页脚）** + 文本片段 + 评测集版本 / 评测题项 / 金标证据 / 标注与裁决记录 + 配置快照 + 评测批次 / 结果 / 校验记录 + 问答记录 + 同步记录。
- **不上传**：原始讲义文件本体、原始版面/坐标、解析临时文件、本地凭据与缓存。
- **向量不由客户端上传**：由服务端 `IndexModule` 生成后写入 pgvector；同步只传结构元数据、规范化正文段落序列、片段文本与定位信息。

### 4.3 确定性 / 模型分界

- **桌面主进程全确定性**：导入、解析、结构建模与人工校正、结构感知切分、固定长度基线切分、稳定编号、页码/字符区间、前后片段指针、本地缓存；离线时用共享确定性包 `DET-PKG` 内同一实现执行定位校验与指标统计/错误归因。
- **服务端确定性**：定位校验、RRF 融合、综合排序（相似度 + 章节邻近性）、指标统计、错误归因、配置快照比对；数据库召回查询（pgvector HNSW / 全文检索，Index 与 Retrieval 共用同一确定性分词器及锁定版本）本身也是确定性查询。
- **在线引用校验门控只走确定性项**：结构化输出 Zod 校验 + 定位校验；在线问答（`QaModule`）**不调用模型做支持度初判 / 忠实度**，在线校验记录只含定位校验结果 + outcome（含重生成记录）。
- **支持度初判 / 忠实度评判**：在**评测批次的 `EvaluationModule`** 执行并写入评测批次校验记录（仍属模型调用五处之一，不新增第六处），**不参与在线门控、不决定删改引用**；「剩余项不支持整体结论」归评测侧处理；人工复核/裁决写入标注与裁决记录。如后续需在线显示支持度，另列 DD 评估（异步、非门控）。
- **唯一模型适配层**（LangChain.js 仅做模型调用与结构化输出解析，不承担状态机、RRF、重排打分、定位校验与统计）：模型调用五处 = 查询改写（可选）、embedding、重排（可选）、生成、评测批次的支持度初判 / 忠实度评判。

## 5. 主要数据流

1. **本地导入解析（主进程）**：用户选择讲义 → 导入与文件服务（类型/哈希校验）→ 解析工作单元（pdfjs-dist / mammoth / officeparser）→ 结构树 + 规范化正文段落序列 → 本地工作区；扫描版 PDF/损坏文件明确报错。
2. **人工校正与切分（主进程）**：结构树校正（层级 / 合并误判节点 / 删除页眉页脚）→ 校正记录 + 新结构树版本 → 共享确定性包 `DET-PKG` 切分引擎 → 文本片段（稳定编号、页码/字符区间、前后指针）→ 本地工作区；全程不依赖云端、不触网。
3. **按需同步（仅开启时，`EGRESS-SYNC`）**：主进程同步协调器 → HTTPS → NestJS 接入层（JWT 校验 → Zod）→ `SyncModule`（幂等落元数据/结构树/正文段落/片段文本，状态 `pendingIndex`）→ `IndexModule`（确定性预分词生成 tsvector + BGE-M3 生成 1024 维向量，记录 embedding 模型版本与分词器版本，置 `ready`）→ Supabase → 回执回写本地同步状态。
4. **检索问答**：渲染进程 → HTTPS 业务通路 → 接入层（JWT → Zod）→ `RetrievalModule`（可选查询改写 → 向量/全文召回 → RRF → 综合排序 → 可选重排 → top 5～8）→ `QaModule` 编排 → 模型适配层生成 → 结构化输出 Zod 校验 → 确定性定位校验（在线门控）→ 通过则返回带引用答案；不通过则重生成一次，仍不通过逐条删引用、删除后无任何通过项则整答降级为「讲义未覆盖」响应 → 问答记录、在线校验记录（定位校验结果 + outcome）与 trace 入库 → 返回带引用答案。在线问答不调用支持度初判/忠实度。
5. **评测批次 / 实验**：`ExperimentModule` 校验所需讲义版本已同步且索引 `ready`（否则拒绝并返回 `HANDOUT_NOT_SYNCED` / `INDEX_NOT_READY` 与缺失清单）→ 绑定评测集版本 + 配置快照 → 批量回放同一问答链路（服务端内调用 `QaModule` 同一入口）→ `EvaluationModule`（共享定位校验 + 模型支持度初判/忠实度写入评测批次校验记录 + 指标统计 + 错误归因）→ 评估结果/指标 → 报告；实验组织多个批次做对比/消融。
6. **报告查询与导出**：渲染进程 → NestJS `ReportModule` 聚合查询与下钻 → ECharts 渲染；PNG/CSV 客户端导出，PDF 经受控 IPC 由主进程 `printToPDF` 另存。
7. **鉴权**：统一 Bearer JWT；渲染进程 access token 短时有效、仅内存持有、经受控 IPC 按需获取；refresh 凭据只存主进程系统凭据库；401 经 IPC 请主进程刷新后重试一次；同步协调器复用同一会话凭据，不另设长期 API Key；服务端只认 JWT、不信任客户端自报 userId/workspaceId；CORS 仅桌面端应用源、仅 HTTPS；身份源（Supabase Auth 签发 vs NestJS 自签）与登录/刷新流程、workspace 成员/邀请留详细设计。

## 6. 横切：可观测性与可验证不变量（图注）

**可观测性锚点**：`requestId`、`workspaceId`、`datasetVersion`、`configSnapshotId`（含提示词版本、模型版本、embedding 版本、分词词典版本）、`batchId`（评测批次主标识 `batch_id`；`batchId` 为可观测锚点，`run_id` 为批次运行标识别名）、`outcome`、`regeneratedCount`、`syncState`、`errorCode`。

**校验记录粒度**：回答 1—1 校验记录（内含逐条结论—引用对明细；若详细设计拆明细表，则为校验记录 1 份主记录 + 1—N 校验明细）。在线校验记录 = 定位校验结果 + outcome（含重生成记录，不调用模型做支持度初判/忠实度）；评测批次校验记录 = 定位校验结果 + 支持度初判/忠实度结果 + 错误类型 + outcome。

**日志 vs 业务 trace**：运行日志只记脱敏元数据（requestId、userId、route、status、latency、错误码）；业务 trace（配置快照 id、检索候选、生成结果、校验结果、重生成标记、outcome、批次 id）入 Supabase 可回放（受 RLS 约束），不写入日志文件。

**可验证不变量**：

1. 同一输入 + 同一配置快照 → 结构树 / 切分片段编号与区间 / 定位校验 / 指标结果一致（确定性可复现）。
2. 无召回：答案生成模型调用次数 = 0（可选查询改写、查询 embedding 若发生记入 trace），返回「讲义未覆盖」，`outcome=no_retrieval`。
3. 校验不通过：重生成最多 1 次（生成调用计数可断言）；仍不通过按条删引用，删除后无任何通过项则整答降级为「讲义未覆盖」响应（不返回无引用正文），`outcome=citation_check_failed`。
4. 同步关闭/离线：本地解析/校正/切分/片段检查链路不触网；同步协调器在开关关闭时不发起任何同步请求；问答/评测入口禁用且不发请求。同步开启但讲义未同步/索引未 ready：问答不可用并提示 `HANDOUT_NOT_SYNCED` / `INDEX_NOT_READY`，不静默跳过；评测批次创建被拒绝并返回缺失清单。
5. 模型不可用/超时/限流：返回统一错误码，不产生无依据引用，不落库半成品答案；在线问答不因支持度初判/忠实度调用失败而受影响（在线不调用该模型环节）。
6. 日志与审计：无 Authorization、API Key、连接串、讲义原文与模型原始响应全文；校验失败时的提示词/片段只记引用编号或哈希。
7. RLS：非授权身份跨 workspace 读取 0 行；每张租户表启用 RLS；无 claims 连接查不到任何行。
8. 评测批次绑定 `datasetVersion + configSnapshotId`；报告含样本量、均值、置信区间、失败案例。

## 7. 工程与交付层（底栏 / 图注，不占架构主层）

- 全栈 TypeScript；Turborepo 管理 monorepo；`packages/contracts`（Zod schema 与类型单一事实来源：API 入参、模型结构化输出、数据集导入、IPC 入出参、启动期配置共用；统一错误/降级码枚举并入其中）；共享确定性包 `DET-PKG`（结构感知切分 + 固定长度基线切分 + 定位校验 + 指标统计/错误归因等离线可用确定性能力，桌面主进程与服务端确定性核心复用同一实现）；electron-builder 桌面打包。
- 服务端云端部署（不做本地 sidecar）；NestJS + Zod。

## 8. 关联记录

- 技术栈相关议题：Q-04（向量化/重排位置）、Q-05（索引构建）、Q-07（批次执行位置）、Q-08（RLS 生效方式）、Q-09（客户端云端访问与鉴权）、Q-10（NestJS 部署形态）、Q-11（同步对象范围）、Q-12（服务端模块划分）、Q-13（全文检索分词）、Q-14（支持度判定）、Q-15（未覆盖归类）、Q-16（删引用与无召回）、Q-17（角色与隔离粒度）、Q-19（术语）、Q-20（模型环节范围）、Q-21（客户端承载与出网）、Q-22（解析与切分归属）、Q-23（健康检查与可观测）、Q-25（批次创建前校验）、Q-26（工程与交付层与共享确定性包）、Q-27（同步开关语义限定与第二出域点）、Q-28（在线门控确定性边界与检索排序分层）。
- 留待详细设计：见 `deferred-design.md`。
