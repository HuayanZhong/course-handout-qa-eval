# 技术栈架构图 Tech Stack Architecture（可读版 v2 定稿）

- 状态：定稿 v2.0（**可读版**；FOMA-14 重做，按项目负责人确认的技术栈口径与「能看懂」确认推进；取代 v1.1 骨架版主图源）；2027-01-02 FOMA-29 仅做最小文字同步（v2.1：`UI` 说明补「知识库 / 结构视图」、4.1 边界说明补知识库视图只读口径），结构、分层、边界与密钥边界均不动；2027-01-02 同步项目负责人已定事项（v2.2：BGE-M3 / 可选重排走托管 API、模型凭据阶段注入、此前 mock / stub；DD-31 定稿），主图不改；2027-01-02 模型来源核验（v2.3：生成模型改 `deepseek-v4.1-flash`（OpenCode Go）、向量模型改 `Qwen3-Embedding-8B`（`dimensions: 1024`）替代 BGE-M3，主图文字同步）；2027-01-02 FOMA-37 数据访问层口径同步（v2.4：`API` 节点 / 图边 / 节点说明 / §4.1 / §4.4 / §5 由 MikroORM 改为 `pg` 参数化查询 + `PgRlsTransactionRunner`，Q-32 登记；分层、边界与密钥边界不变）
- 定稿：项目负责人确认口径（2027-01-01，经 Mika 12:19 / 12:21 转达 + Q1–Q3 答复）；小花颜（首领）归档；架构师绘制（FOMA-14）
- 关联：`decisions.md`（Q-01～Q-32）、`deferred-design.md`（DD 表）、`glossary.md`、`business-architecture.md`、OpenSpec change `define-architecture-skeleton`
- 定位：面向**项目负责人与非技术读者**也能一眼看懂的全栈分层图——每层写清「负责什么 + 用什么技术」，骨架级体现桌面端 / 前端 / 后端 / 数据 / 模型之间的调用与数据流；模块内部细节不堆进主图（模块与详细设计见 `glossary.md`、`deferred-design.md`）。
- 编号约定：阶段一律写「阶段N」、环节一律写「环节N」；图内不写论文图号（图号见 `README.md` 对照表）。
- 论文对应：第 2 章相关技术（选型依据）→ 第 4 章 图 4-2 技术栈架构图（子图 图 4-2a 随图 4-2 排版）。

## 1. 技术栈架构图（可读版 · 全栈分层 · 修订 v2 定稿）

```mermaid title="技术栈架构图（可读版 · 全栈分层 · 修订 v2 定稿）"
flowchart TB
  subgraph FE["① 前端层 · 界面与图表（Electron 渲染进程，沙箱、无文件权限）"]
    direction LR
    UI["Next.js 页面（App Router）+ Shadcn UI + Tailwind CSS<br/>负责：页面路由、组件与样式<br/>讲义工作台 / 结构校正 / 知识库 / 结构视图 / 问答 / 评测 / 报告"]
    ECH["ECharts<br/>负责：指标图表、下钻与导出展示"]
    UI --> ECH
  end

  subgraph DESK["② 桌面端 · Electron（本地边界，不单独部署；原始讲义不出本机）"]
    BFF["Next.js 本地服务 · Route Handlers（BFF 转发）<br/>负责：承载界面、统一转发界面与主进程的后端请求到 NestJS、管理 Supabase Auth 会话<br/>随 Electron 在本机运行（本机 Node 运行时）· supabase-js + @supabase/ssr（publishable key）"]
    IPC["受控 IPC（Preload 白名单桥）<br/>负责：界面访问本地能力的唯一通道"]
    MAIN["Electron 主进程<br/>负责：本地文件导入、解析调度、结构校正、切分与本地缓存<br/>确定性环节（不调用模型）"]
    PARSE["文档解析<br/>负责：把 PDF / DOCX / PPTX 讲义解析成结构树与段落<br/>pdfjs-dist（PDF）· mammoth（DOCX）· officeparser（PPTX）"]
    LWS[("本地工作区<br/>负责：在本机保存原始讲义、解析中间结果、结构树、片段与校正记录<br/>原始讲义不出本机")]
    IPC --> MAIN
    MAIN --> PARSE
    MAIN --> LWS
  end

  subgraph BE["③ 后端服务层 · NestJS（云端）"]
    API["NestJS + Zod + pg（PgRlsTransactionRunner）<br/>负责：HTTPS REST API、校验 Supabase JWT（JWKS / getClaims）、入参与结构化输出校验、业务数据持久化<br/>确定性业务编排：混合检索融合、引用定位校验、指标统计、评测批次、报告聚合"]
  end

  subgraph AI["④ AI / RAG 层 · 模型环节（仅服务端调用）"]
    LC["LangChain.js<br/>负责：统一模型调用与结构化输出解析（唯一模型调用出口）"]
    DS["deepseek-v4.1-flash（OpenCode Go · OpenAI 兼容，第三方 API）<br/>负责：答案生成；评测时的支持度判定"]
    EMB["Qwen3-Embedding-8B（1024 维，dimensions: 1024，OpenCode Go 托管 API）<br/>负责：讲义片段与问题向量化"]
    RR["bge-reranker-v2-m3（可选，托管 API）<br/>负责：检索结果重排"]
    LC --> DS
    LC --> EMB
    LC --> RR
  end

  subgraph DATA["⑤ 数据与云服务层 · Supabase（云端托管）"]
    AUTH["Supabase Auth<br/>负责：注册登录、签发 / 刷新 JWT；Custom Access Token Hook 注入 workspace / role claims<br/>客户端 publishable key · 服务端 secret key"]
    PG[("Supabase PostgreSQL + RLS<br/>负责：业务数据、评测结果与按工作空间行级隔离")]
    VEC[("pgvector · HNSW 向量索引<br/>负责：向量相似度召回")]
    FTS[("全文检索 · tsvector + GIN<br/>负责：关键词召回")]
    RPC["Postgres RPC / Database Functions<br/>负责：候选召回（match_chunks_vector / match_chunks_fts，SECURITY INVOKER + 固定 search_path）<br/>评测 sum / count 聚合；RRF 融合、重排、指标仍在 TS 确定性包"]
    STORAGE[("Supabase Storage<br/>负责：私有桶存报告导出产物（PNG / CSV / PDF）与非敏感共享文件<br/>RLS + 短时签名 URL；含引文的导出先脱敏；不存原始讲义")]
    RT["Supabase Realtime<br/>负责：评测批次进度 / 同步状态推送（只读通知，不承载问答流式输出）"]
    QUEUE["Supabase Queues（pgmq）+ Supabase Cron（pg_cron）<br/>负责：评测批次异步队列（断点续跑 / 重试）与定时维护（清理、汇总刷新）<br/>不做模型调用，不隐式触发评测"]
    VAULT[("Supabase Vault<br/>负责：模型 API Key 与服务端密钥存储")]
    PG --- VEC
    PG --- FTS
    PG --- RPC
  end

  subgraph ENG["⑥ 工程化与工具（贯穿各层，不占业务主链路）"]
    subgraph ENG1["基础与质量"]
      direction LR
      TS["TypeScript<br/>全栈语言"]
      NODE["Node.js 26<br/>按 .nvmrc 定稿"]
      PNPM["pnpm<br/>包管理"]
      TURBO["Turborepo<br/>多包仓库与任务编排"]
      OXC["oxc：oxlint + oxfmt<br/>Lint 与格式化"]
      TEST["Vitest（单元 / 集成测试）<br/>Playwright（E2E）"]
      CI["GitHub Actions CI<br/>lint / format / typecheck / test / build"]
    end
    subgraph ENG2["打包与平台工具"]
      direction LR
      FORGE["Electron Forge<br/>桌面应用打包"]
      CLI["Supabase CLI<br/>本地开发栈 / 迁移 / 类型生成（不做自动上线）"]
      OBS["Supabase Logs & Advisors<br/>Dashboard 日志排障 / RLS · 索引 · search_path 检查"]
    end
  end

  UI -->|"本地同源请求（界面操作）"| BFF
  UI -->|"受控 IPC：选择并导入讲义 / 触发解析切分 / 读取本地结构树与片段"| IPC
  MAIN -.->|"按需同步（同步开关默认关闭；仅上传结构树、片段等解析产物，不上传原始讲义）· 统一经本机 BFF 转发"| BFF
  BFF -->|"HTTPS REST API（携带 Supabase JWT）：提问 / 评测 / 报告查询 / 同步变更集"| API
  API -->|"返回带引用回答 / 评估结果 / 报告数据"| BFF
  BFF -->|"服务端登录 / 刷新会话（publishable key）"| AUTH
  API -.->|"校验 Supabase JWT（JWKS / getClaims）"| AUTH
  API -->|"模型调用：向量化 / 可选重排 / 答案生成"| LC
  API -->|"业务读写（pg 参数化查询 + PgRlsTransactionRunner RLS 上下文）；向量（HNSW）与全文（GIN）召回；受控 RPC 聚合"| PG
  API -->|"评测批次 / 索引任务入队与消费（pgmq）；Cron 触发定时维护"| QUEUE
  API -->|"报告导出产物上传 / 签名 URL 下载（不存原始讲义）"| STORAGE
  API -->|"批次进度与同步状态更新"| RT
  RT -.->|"私有频道订阅 → 转 SSE 推送（受 RLS 约束；不可用时降级轮询 / 手动刷新）"| BFF
  VAULT -.->|"运行时注入密钥（不进前端 / 日志 / 代码）"| API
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

## 3. 节点一句话说明（可读版 v2）

| 图内 id           | 节点                                              | 一句话说明（负责什么 + 用什么技术）                                                                                                                                                                                                                                        | 所属层           |
| ----------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| UI                | 界面（Next.js 页面 + Shadcn UI + Tailwind CSS）   | 负责页面路由、组件与样式：讲义工作台 / 结构校正 / 知识库 / 结构视图 / 问答 / 评测 / 报告；运行在 Electron 渲染进程（sandbox、无 Node / 文件权限），经本机同源请求调用 BFF，不直连任何 Supabase 服务。                                                                      | ① 前端层         |
| ECH               | ECharts                                           | 负责指标图表、下钻与导出展示；只做渲染与下钻，不重复实现指标口径与聚合。                                                                                                                                                                                                   | ① 前端层         |
| BFF               | Next.js 本地服务 · Route Handlers（BFF 转发）     | 随 Electron 在本机运行（本地边界、不单独部署）：承载界面、统一转发界面与主进程的后端请求到 NestJS、管理 Supabase Auth 会话（`supabase-js` + `@supabase/ssr`，publishable key）；订阅 Realtime 私有频道后转 SSE 给界面。                                                    | ② 桌面端         |
| IPC               | 受控 IPC（Preload 白名单桥）                      | `contextBridge` 领域级白名单方法 + Zod 契约：界面访问本地能力的唯一通道，不暴露 raw `ipcRenderer` / 通用 `fs` / 任意路径。                                                                                                                                                 | ② 桌面端         |
| MAIN              | Electron 主进程                                   | 本地权限持有者：本地文件导入、解析调度、结构校正、切分与本地缓存；确定性环节（不调用模型）；按需同步经本机 BFF 转发。                                                                                                                                                      | ② 桌面端         |
| PARSE             | 文档解析                                          | 把 PDF / DOCX / PPTX 讲义解析成结构树与段落：`pdfjs-dist`（PDF）/ `mammoth`（DOCX）/ `officeparser`（PPTX）；解析只在主进程，服务端不解析原始文件。                                                                                                                        | ② 桌面端         |
| LWS               | 本地工作区                                        | 在本机保存原始讲义、解析中间结果、结构树、片段与校正记录（以及评测集 / 配置本地草稿与已同步记录缓存）；原始讲义不出本机。                                                                                                                                                  | ② 桌面端         |
| API               | NestJS + Zod + pg（PgRlsTransactionRunner）       | 负责 HTTPS REST API、校验 Supabase JWT（JWKS / getClaims）、入参与结构化输出校验、业务数据持久化（`pg` 参数化查询 + `PgRlsTransactionRunner` 请求级 RLS 事务，Q-32）；确定性业务编排：混合检索融合、引用定位校验、指标统计、评测批次、报告聚合。                           | ③ 后端服务层     |
| LC                | LangChain.js                                      | 负责统一模型调用与结构化输出解析（唯一模型调用出口）；不承担状态机、RRF、重排打分、定位校验与统计。                                                                                                                                                                        | ④ AI / RAG 层    |
| DS                | deepseek-v4.1-flash（OpenCode Go）                | 生成模型（OpenAI 兼容 `base_url = https://opencode.ai/inference/go/openai/v1`，第三方 API）；chat 请求必须带 `x-opencode-session`（每会话稳定 ID）与自定义非通用 User-Agent；负责答案生成与评测时的支持度判定（支持度初判 / 忠实度只在评测批次，不参与在线门控）。         | ④ AI / RAG 层    |
| EMB               | Qwen3-Embedding-8B                                | 1024 维向量（请求带 `dimensions: 1024`）；负责讲义片段与问题向量化。**经 OpenCode Go 托管 API（不自部署，Q-31 / DD-31 定稿）**，替代原 BGE-M3 口径；基址与凭据经运行环境变量注入，不进仓库 / 日志 / 前端。                                                                 | ④ AI / RAG 层    |
| RR                | bge-reranker-v2-m3（可选）                        | 负责检索结果重排（模型阶段，与确定性综合排序分开）；默认关闭，启用时走**托管 API（不自部署，Q-31 / DD-31 定稿）**；Go 套餐未含该模型，真实来源待启用重排时确认（端点 / 模型版本可配置并进配置快照）。                                                                      | ④ AI / RAG 层    |
| AUTH              | Supabase Auth                                     | 唯一认证入口：注册登录、签发 / 刷新 JWT（非对称签名）；Custom Access Token Hook 注入 workspace / role claims；客户端 publishable key、服务端 secret key；旧 anon / service_role key 不再使用。                                                                             | ⑤ 数据与云服务层 |
| PG                | Supabase PostgreSQL + RLS                         | 云端托管主库：业务数据、评测结果与按工作空间行级隔离（RLS 纵深防御 + 应用层显式过滤）。                                                                                                                                                                                    | ⑤ 数据与云服务层 |
| VEC               | pgvector · HNSW                                   | 向量相似度召回（1024 维）。                                                                                                                                                                                                                                                | ⑤ 数据与云服务层 |
| FTS               | 全文检索 · tsvector + GIN                         | 预分词关键词召回，与向量召回并列。                                                                                                                                                                                                                                         | ⑤ 数据与云服务层 |
| RPC               | Postgres RPC / Database Functions                 | 混合检索候选召回（`match_chunks_vector` / `match_chunks_fts`）+ 评测 sum / count 聚合；一律 `SECURITY INVOKER` + 固定 `search_path`，不经 PostgREST 暴露；RRF 融合、重排打分、指标与定位校验仍在 `@handout/deterministic` TS 包。                                          | ⑤ 数据与云服务层 |
| STORAGE           | Supabase Storage                                  | 私有桶存报告导出产物（PNG / CSV / PDF）与用户主动导入的评测集 CSV / JSON 等非敏感共享文件；RLS + 短时签名 URL；含引文的导出先由服务端脱敏；不存原始讲义、原始版面 / 坐标、解析临时文件、片段原文；仅服务端写入。                                                           | ⑤ 数据与云服务层 |
| RT                | Supabase Realtime                                 | 只读通知通道：评测批次进度 / 同步状态推送（私有频道 Broadcast，只推计数状态，不推问题、答案与讲义原文）；由 BFF 服务端订阅后转 SSE 给界面；不可用时降级轮询 / 手动刷新。                                                                                                   | ⑤ 数据与云服务层 |
| QUEUE             | Supabase Queues（pgmq）+ Supabase Cron（pg_cron） | pgmq 管评测批次与索引重建队列（NestJS 为唯一消费者、批次记录与入队同事务、可断点续跑 / 重试）；pg_cron 只做库内定时维护（过期产物 / 临时数据 / 过期队列清理、汇总刷新）；不做模型调用、不隐式触发评测。                                                                    | ⑤ 数据与云服务层 |
| VAULT             | Supabase Vault                                    | 云端密钥运行时来源：模型 API Key、Supabase secret key 等服务端密钥；仅 NestJS 服务端运行时读取。                                                                                                                                                                           | ⑤ 数据与云服务层 |
| ENG / ENG1 / ENG2 | 工程化与工具                                      | TypeScript、Node.js 26（按 `.nvmrc`）、pnpm、Turborepo、oxc（oxlint + oxfmt）、Vitest（单元 / 集成）+ Playwright（E2E）、GitHub Actions CI（lint / format / typecheck / test / build）、Electron Forge、Supabase CLI、Supabase Logs & Advisors；贯穿各层，不占业务主链路。 | ⑥ 工程化与工具   |

## 4. 边界、密钥与确定性 / 模型分界

### 4.1 本地 / 云端边界、出域点与密钥边界

- **本地边界（信任域 A）**：界面渲染进程（sandbox、无 Node / 文件权限）+ 本机 Next.js 服务（App Router + Route Handlers BFF，本机 Node 运行时，随 Electron 运行、不单独部署）+ preload 受控桥 + Electron 主进程 + 本地工作区（+ 本机系统凭据库，如需保存本地凭据）。原始讲义文件本体、原始版面 / 坐标、解析临时文件、本地凭据与缓存不出本机。
- **云端边界（信任域 B）**：NestJS 服务端 + Supabase（云端托管 PostgreSQL + pgvector、Auth、Vault、Storage、Realtime、Queues、Cron、RPC 等，均为受管云服务）。
- **渲染进程不直连任何 Supabase 服务**：数据库、Storage、Auth、Realtime 均不由渲染进程直连——Auth 会话与 Realtime 订阅由本机 Next.js BFF 服务端对接（`supabase-js` + `@supabase/ssr` + publishable key）；Postgres（`pg` 参数化查询 + `PgRlsTransactionRunner` 请求级 RLS 事务，Q-32）、RPC、Storage 写入、pgmq 消费由 NestJS 服务端完成（secret key / 服务端凭据）。**不向前端暴露 PostgREST / Data API**。
- **同步开关（`EGRESS-SYNC`，同步层面的唯一出域通道）**：门控本地解析产物（结构树、规范化正文段落序列、片段等）出域以及索引构建、检索问答、评测批次、报告生成等依赖云端的能力；默认关闭，首次开启明示上传内容；仅开启时由主进程经**本机 BFF → HTTPS REST API（Supabase JWT）→ NestJS** 推送变更集；同步关闭只停止新的数据出域，不删除云端已同步数据；本地解析 / 校正 / 切分 / 片段检查链路不触网；同步关闭时评测集 / 配置可在本地编辑草稿，云端提交与同步需开启同步。
- **业务通路**：界面 / 主进程 → 本机 Next.js BFF（Route Handlers 转发）→ NestJS 业务 API（**HTTPS REST API + Supabase JWT**）是受鉴权约束的业务通路，不属于同步数据出域；同步关闭时问答 / 评测入口禁用且不发请求。
- **知识库 / 结构视图（只读）**：界面只读展示本地结构树（经受控 IPC 读本地工作区，与「校正结构」共用同一棵结构树）与云端同步 / 索引状态（经本机 BFF → HTTPS REST API → NestJS，同步状态经 Realtime → BFF SSE 推送）；视图本身不新增出域点、不改变本地 / 云端边界，编辑结构仍走「校正结构」。
- **第二出域点（`EGRESS-MODEL`，模型调用出域）**：NestJS 模型适配层 → 模型服务，离开信任域 B；发送问题文本、提示词、检索候选（重排）、片段与结论 / 引用原文（支持度 / 忠实度评判）。**模型来源 = OpenCode Go 套餐**（`https://opencode.ai/zen/go`，OpenAI 兼容 `base_url = https://opencode.ai/inference/go/openai/v1`）：生成模型 `deepseek-v4.1-flash` 属第三方 API 确定出域点（chat 请求必须带 `x-opencode-session` 与自定义非通用 User-Agent）；**向量模型 `Qwen3-Embedding-8B`（`dimensions: 1024`）与可选重排均走托管 API、不自部署（2027-01-01 项目负责人定稿、2027-01-02 模型来源核验，Q-31 / DD-31）**，同属第二出域点；原 BGE-M3 口径废止。基址与凭据经运行环境变量注入（变量名以 `.env.example` 定稿为准），不进仓库 / 日志 / 前端。
- **密钥边界**：Supabase Auth 客户端使用 publishable key，**secret key 仅服务端**；模型 API Key 与 Supabase secret key 只存 Supabase Vault / 服务端运行时；任何密钥不进渲染进程页面、日志、代码与本地工作区；Auth 会话由 BFF 服务端经 `@supabase/ssr` 管理，不下发至渲染进程页面脚本；日志只记脱敏元数据。旧 anon / service_role key 不再使用。模型 API Key 暂不提供（2027-01-01 项目负责人定稿，DD-31）：真实联调 / 真实评测阶段前，开发、CI、单测与契约联调一律 mock / stub，不真实调用模型；真实联调 / 评测阶段由项目负责人提供单独申请、设消费限额、可吊销的 key，仅注入运行环境 / Supabase Vault。
- **业务 trace**：入 Supabase，受 RLS 约束，与运行日志分离。

### 4.2 同步对象清单（Q-11 更正定稿）

- **同步**：讲义元数据 + 结构树 + **规范化正文段落序列（段落文本 + 页码/字符区间 + 所属结构节点，已去页眉页脚）** + 文本片段 + 评测集版本 / 评测题项 / 金标证据 / 标注与裁决记录 + 配置快照 + 评测批次 / 结果 / 校验记录 + 问答记录 + 同步记录。
- **不上传**：原始讲义文件本体、原始版面/坐标、解析临时文件、本地凭据与缓存。
- **向量不由客户端上传**：由服务端 `IndexModule` 生成后写入 pgvector；同步只传结构元数据、规范化正文段落序列、片段文本与定位信息。

### 4.3 确定性 / 模型分界

- **桌面主进程全确定性**：导入、解析、结构建模与人工校正、结构感知切分、固定长度基线切分、稳定编号、页码/字符区间、前后片段指针、本地缓存；离线时用共享确定性包 `@handout/deterministic`（DET-PKG）内同一实现执行定位校验与指标统计/错误归因。
- **服务端确定性**：定位校验、RRF 融合、综合排序（相似度 + 章节邻近性）、指标统计、错误归因、配置快照比对；数据库召回查询（pgvector HNSW / 全文检索，Index 与 Retrieval 共用同一确定性分词器及锁定版本）与 RPC 候选召回本身也是确定性查询。**确定性逻辑以 `@handout/deterministic` TS 包为唯一实现**，RPC 只做候选召回与 sum / count 聚合，不在 SQL 里再实现一份 RRF / 重排 / 指标。
- **在线引用校验门控只走确定性项**：结构化输出 Zod 校验 + 定位校验；在线问答（`QaModule`）**不调用模型做支持度初判 / 忠实度**，在线校验记录只含定位校验结果 + outcome（含重生成记录）。
- **支持度初判 / 忠实度评判**：在**评测批次的 `EvaluationModule`** 执行并写入评测批次校验记录（仍属模型调用五处之一，不新增第六处），**不参与在线门控、不决定删改引用**；「剩余项不支持整体结论」归评测侧处理；人工复核/裁决写入标注与裁决记录。
- **唯一模型适配层**：模型调用只在 NestJS 模型适配层（经 LangChain.js 做调用与结构化输出解析，不承担状态机、RRF、重排打分、定位校验与统计）；模型调用五处 = 查询改写（可选）、embedding、重排（可选）、生成、评测批次的支持度初判 / 忠实度评判。**pgmq / pg_cron / RPC 内不做模型调用**；BFF 不做模型调用。
- **不采用 Edge Functions 承载业务**：避免在 NestJS 主服务之外再出现第二个服务端业务入口（重复鉴权、密钥管理与确定性 / 模型边界）；轻量触发、队列与定时任务已由本机 BFF + Supabase Cron + pgmq 覆盖。

### 4.4 Supabase 云服务清单与边界

| Supabase 服务                             | 结论                 | 用途与边界                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL + RLS                          | 采用                 | 业务主库（课程、讲义元数据、结构节点、片段、会话、引用、评测结果、业务 trace 等）；workspace 粒度 RLS 纵深防御（每请求事务 `SET LOCAL role authenticated` + `request.jwt.claims`，应用层同时显式过滤）；NestJS 经 `pg` 参数化查询 + `PgRlsTransactionRunner` 直连（Q-32，原 MikroORM 口径废止）                                          |
| pgvector（HNSW）                          | 采用                 | 1024 维片段 / 问题向量相似度召回；向量由 `IndexModule` 唯一写入                                                                                                                                                                                                                                                                          |
| 全文检索（tsvector + GIN）                | 采用                 | 预分词关键词召回；与向量召回并列，RRF 在 TS 确定性包完成                                                                                                                                                                                                                                                                                 |
| Supabase Auth                             | 采用（认证唯一入口） | 注册登录、签发 / 刷新 JWT（非对称签名）；BFF 经 `@supabase/ssr` / `supabase-js` 管会话并转交 JWT；NestJS 以 JWKS / getClaims 校验；publishable key 客户端 / secret key 仅服务端；不使用旧 anon / service_role key                                                                                                                        |
| Custom Access Token Hook（自定义 claims） | 采用                 | 签发 JWT 时注入 `workspace_ids`、角色等 claims，供 RLS 与 NestJS 请求级校验共用；claims 来源限 `workspace_members` / `raw_app_meta_data`，**不得用 `user_metadata`**；hook 函数只授权 `supabase_auth_admin`，撤销 anon / authenticated / public 权限；成员变更后刷新 / 吊销会话                                                          |
| Supabase Vault                            | 采用                 | 模型 API Key、Supabase secret key 等云端密钥运行时来源；仅 NestJS 服务端运行时读取                                                                                                                                                                                                                                                       |
| Postgres RPC / Database Functions         | 采用（受限）         | 混合检索候选召回（`match_chunks_vector` / `match_chunks_fts`）+ 评测 sum / count 聚合；一律 `SECURITY INVOKER` + 固定 `search_path`，不经 PostgREST 暴露；RRF 融合、重排打分、指标统计、引用定位校验仍在 `@handout/deterministic` TS 包                                                                                                  |
| Supabase Storage                          | 采用（严格边界）     | 私有桶 + workspace 路径 / Storage RLS + 短时签名 URL；只存报告导出产物（PNG / CSV / PDF）与非敏感共享文件（含用户主动导入、经服务端校验不含原始讲义本体的评测集 CSV / JSON 原件）；仅服务端写入、不提供通用上传接口；含引文的导出先由服务端脱敏；**绝不上传原始讲义文件、原始版面 / 坐标、解析临时文件、片段原文**；同步开关关闭时零上传 |
| Supabase Realtime                         | 采用（非关键路径）   | 私有频道 Broadcast 推送评测批次进度 / 同步状态（`batchId`、`state`、`processed/total`）；只推计数状态，不推问题、答案、讲义原文；不承载问答流式输出；由 BFF 服务端以用户 JWT 订阅后转 SSE 给界面；`realtime.messages` 按 workspace + topic 写 RLS；不可用时降级轮询 / 手动刷新                                                           |
| Supabase Queues（pgmq）                   | 采用                 | 评测批次与索引重建的持久队列（至少一次投递、可见性超时、归档）；NestJS `ExperimentModule` / `IndexModule` 为唯一消费者；批次记录与入队同事务；幂等键 `(batch_id, item_id)`；在线问答 / 同步写入不走队列；pgmq 相关 schema 不对 anon / authenticated 开放                                                                                 |
| Supabase Cron（pg_cron）                  | 采用                 | 库内定时维护：过期业务 trace / 导出产物 / 幂等键清理、超时 `pendingIndex` 扫描、汇总刷新；不做业务评测调度、不隐式触发评测、不发外部 HTTP、不调模型                                                                                                                                                                                      |
| Supabase CLI                              | 采用（开发工具）     | 本地栈（`supabase start`）、迁移（`migration new` / `db reset` 本地）、类型生成（`gen types`）；仅本地开发与迁移管理，不做 `db push` 类自动上线 / CD；迁移走 `supabase/migrations/` 只前进不回改                                                                                                                                         |
| Supabase Logs / Advisors                  | 采用（开发 / 排障）  | Dashboard Logs（API / Postgres / Auth / Storage / Realtime）+ Advisors（RLS 开启、索引、函数 `search_path` 建议）；不替代应用脱敏日志；严禁讲义正文 / 提示词 / 密钥出现在 SQL 与日志中                                                                                                                                                   |
| Edge Functions                            | **本期不采用**       | 与 NestJS 主服务边界重叠（重复鉴权 / 密钥 / 确定性入口）；项目无入站 webhook 场景，定时与队列由 pg_cron / pgmq 覆盖；后续若出现真实 webhook 场景再由负责人指定后评估                                                                                                                                                                     |
| PostgREST / Data API                      | **不向前端暴露**     | 业务表不经 Data API 开放；NestJS 用 `pg` 直连 Postgres 并调用函数（Q-32）                                                                                                                                                                                                                                                                |

## 5. 主要数据流

1. **登录与会话**：BFF 服务端（`supabase-js` + `@supabase/ssr`，publishable key）对接 **Supabase Auth** 登录 / 刷新；Custom Access Token Hook 写入 workspace / role claims（来源限 `workspace_members` / `raw_app_meta_data`，不用 `user_metadata`）；BFF 转发业务请求时携带 Supabase JWT，NestJS 用 JWKS / getClaims 校验（secret key 仅服务端）。
2. **本地导入与解析**：界面 → 受控 IPC → Electron 主进程 → `pdfjs-dist` / `mammoth` / `officeparser` → 本地工作区；**原始讲义留在本机**。
3. **结构校正与切分**：在主进程内由确定性代码完成（结构树校正、按章节切分、稳定片段编号与定位），不触网、不调用模型。
4. **按需同步（默认关闭）**：主进程经 **本机 BFF → HTTPS REST API（Supabase JWT）** 到 NestJS → `pg` + `PgRlsTransactionRunner` 写入 Supabase PostgreSQL（Q-32）；索引任务经 Supabase Queues（pgmq）异步执行（确定性预分词 tsvector + Qwen3-Embedding-8B 向量，1024 维），进度与同步状态经 Realtime 推送（BFF 服务端订阅私有频道后转 SSE 给界面）；**原始讲义文件不上传**。
5. **检索问答**：BFF → HTTPS REST API → NestJS + Zod → 经 RPC 做向量（HNSW）与全文（GIN）候选召回 → **RRF 融合、章节邻近排序与引用定位校验在 TS 确定性包完成** → LangChain.js 调用 Qwen3-Embedding-8B 向量化与 deepseek-v4.1-flash 生成 → 返回带引用回答。
6. **评测批次**：NestJS 创建批次并经 Supabase Queues（pgmq）入队、worker 消费（可断点续跑 / 重试）；确定性定位校验与 sum / count 聚合 + 模型支持度判定（LangChain.js → deepseek-v4.1-flash）；进度经 Realtime 推送；Cron 只做定时维护（过期产物 / 临时数据 / 过期队列清理、汇总刷新），不隐式触发评测。
7. **报告与导出**：NestJS 经只读聚合 / RPC 查询 → 界面 ECharts 渲染 → 导出；导出产物由服务端上传 Supabase Storage 私有桶（RLS + 短时签名 URL，含引文先脱敏，**不存原始讲义**），也可本地另存。
8. **可观测与安全**：Supabase Logs（API / Postgres / Auth）与 Advisors（RLS、索引、search_path 建议）用于排障与安全检查；应用日志保持脱敏（不含讲义正文、提示词、密钥）。

## 6. 横切：可观测性与可验证不变量（图注）

**可观测性锚点**：`requestId`、`workspaceId`、`datasetVersion`、`configSnapshotId`（含提示词版本、模型版本、embedding 版本、分词词典版本）、`batchId`（评测批次主标识 `batch_id`；`batchId` 为可观测锚点，`run_id` 为批次运行标识别名）、`outcome`、`regeneratedCount`、`syncState`、`errorCode`。

**校验记录粒度**：回答 1—1 校验记录（内含逐条结论—引用对明细；若详细设计拆明细表，则为校验记录 1 份主记录 + 1—N 校验明细）。在线校验记录 = 定位校验结果 + outcome（含重生成记录，不调用模型做支持度初判/忠实度）；评测批次校验记录 = 定位校验结果 + 支持度初判/忠实度结果 + 错误类型 + outcome。

**日志 vs 业务 trace**：运行日志只记脱敏元数据（requestId、userId、route、status、latency、错误码）；业务 trace（配置快照 id、检索候选、生成结果、校验结果、重生成标记、outcome、批次 id）入 Supabase 可回放（受 RLS 约束），不写入日志文件。Supabase Logs / Advisors 仅用于排障与安全检查，不替代应用脱敏日志。

**可验证不变量**：

1. 同一输入 + 同一配置快照 → 结构树 / 切分片段编号与区间 / 定位校验 / 指标结果一致（确定性可复现）。
2. 无召回：答案生成模型调用次数 = 0（可选查询改写、查询 embedding 若发生记入 trace），返回「讲义未覆盖」，`outcome=no_retrieval`。
3. 校验不通过：重生成最多 1 次（生成调用计数可断言）；仍不通过按条删引用，删除后无任何通过项则整答降级为「讲义未覆盖」响应（不返回无引用正文），`outcome=citation_check_failed`。
4. 同步关闭/离线：本地解析/校正/切分/片段检查链路不触网；同步协调器在开关关闭时不发起任何同步请求；问答/评测入口禁用且不发请求。同步开启但讲义未同步/索引未 ready：问答不可用并提示 `HANDOUT_NOT_SYNCED` / `INDEX_NOT_READY`，不静默跳过；评测批次创建被拒绝并返回缺失清单。
5. 模型不可用/超时/限流：返回统一错误码，不产生无依据引用，不落库半成品答案；在线问答不因支持度初判/忠实度调用失败而受影响（在线不调用该模型环节）。
6. 日志与审计：无 Authorization、API Key、连接串、讲义原文与模型原始响应全文；校验失败时的提示词/片段只记引用编号或哈希。
7. RLS 与身份边界：非授权身份跨 workspace 读取 0 行；每张租户表启用 RLS；无 claims 连接查不到任何行；渲染进程不直连任何 Supabase 服务（数据库、Storage、Auth、Realtime 均由 BFF 服务端或 NestJS 对接）；secret key 仅服务端；`anon` / `authenticated` 无法访问 pgmq schema，也不经 PostgREST / Data API 暴露业务表。
8. 评测批次绑定 `datasetVersion + configSnapshotId`；报告含样本量、均值、置信区间、失败案例。

## 7. 工程与交付层（贯穿各层，不占架构主层）

- **语言与运行时**：全栈 TypeScript；Node.js 26（按 `.nvmrc`）；pnpm 包管理；Turborepo 管理 monorepo。
- **质量与测试**：oxc 工具链——`oxlint`（Lint）+ `oxfmt`（Format）；Vitest（单元 / 集成测试）+ Playwright（E2E）；GitHub Actions CI（lint / format / typecheck / test / build）。
- **打包与平台工具**：Electron Forge 桌面应用打包；Supabase CLI（本地开发栈 / 迁移 / 类型生成，不做自动上线）；Supabase Logs & Advisors（排障与安全检查）。
- **共享包**：`packages/contracts`（`@handout/contracts`，Zod schema 与类型单一事实来源：API 入参、模型结构化输出、数据集导入、IPC 入出参、启动期配置共用；统一错误/降级码枚举并入其中）；共享确定性包 `packages/deterministic`（`@handout/deterministic`，DET-PKG：结构感知切分 + 固定长度基线切分 + 定位校验 + 融合/指标统计/错误归因等离线可用确定性能力，桌面主进程与服务端确定性核心、评测链路复用同一实现）。
- **部署口径**：不做部署 / CD，不画部署形态；NestJS + Supabase 为云端服务（NestJS 云端部署、无本地 sidecar）；本机 Next.js BFF 随 Electron 运行、不单独部署。

## 8. 关联记录

- 业务架构图与可读版重做：Q-29（Supabase 服务采用范围与边界）、Q-30（可读版架构图与 FOMA-14 技术栈口径定稿）；业务侧 Q-01～Q-28 仍有效。
- 技术栈相关议题：Q-04（向量化/重排位置）、Q-05（索引构建）、Q-07（批次执行位置）、Q-08（RLS 生效方式）、Q-09（客户端云端访问与鉴权口径）、Q-10（NestJS 部署形态）、Q-11（同步对象范围）、Q-12（服务端模块划分）、Q-13（全文检索分词）、Q-14（支持度判定）、Q-15（未覆盖归类）、Q-16（删引用与无召回）、Q-17（角色与隔离粒度）、Q-19（术语）、Q-20（模型环节范围）、Q-21（客户端承载与出网）、Q-22（解析与切分归属）、Q-23（健康检查与可观测）、Q-25（批次创建前校验）、Q-26（工程与交付层与共享确定性包）、Q-27（同步开关语义限定与第二出域点）、Q-28（在线门控确定性边界与检索排序分层）、Q-31（模型部署形态与模型凭据）、Q-32（数据访问层 `pg` + `PgRlsTransactionRunner`，取代 MikroORM）。
- 留待详细设计：见 `deferred-design.md`（含 DD-32 Supabase 新采用服务的详细设计）。

## 9. 修订记录

| 版本        | 日期       | 修订人                                                       | 内容                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 来源                                                                                         |
| ----------- | ---------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| v1.0 / v1.1 | 2027-01-01 | 小花颜（定稿）；OpenSpec 负责人 / 架构师                     | 骨架版技术栈架构图（信任域 A/B、DET-PKG、出域点、问答状态机子图、可验证不变量）与图源复核修正                                                                                                                                                                                                                                                                                                                                                                                                                                          | FOMA-9 / `foma-9-review-fix`                                                                 |
| v2.0        | 2027-01-01 | 架构师（绘制）；小花颜（首领，归档）；项目负责人（口径确认） | 可读版重做：六层全栈（每层「负责什么 + 用什么技术」）+ Supabase 云服务清单；Next.js BFF 随 Electron 本地运行、界面 + 主进程统一经 BFF → HTTPS REST API → NestJS；认证改 Supabase Auth（取代自研 Bearer JWT / access token 仅内存 / refresh 仅主进程）；后端补 MikroORM；桌面打包改 Electron Forge；Node 26；oxlint + oxfmt；Supabase 服务清单（Auth + Custom Access Token Hook、Vault、RPC、Storage、Realtime、pgmq + pg_cron、Logs / Advisors、CLI；Edge Functions 本期不采用；不暴露 PostgREST / Data API）；状态机子图保留为图 4-2a | FOMA-14；负责人口径（经 Mika 12:19 / 12:21 转达 + Q1–Q3 答复）；首领 12:32 Supabase 汇总裁定 |
| v2.1        | 2027-01-02 | 架构师（绘制 / 落库）                                        | 最小文字同步（FOMA-29 补充需求）：前端层 `UI` 说明补「知识库 / 结构视图」；4.1 边界说明新增「知识库 / 结构视图（只读）」口径（只读展示本地结构树与云端同步 / 索引状态，不新增出域点）；结构、分层、边界与密钥边界均不动                                                                                                                                                                                                                                                                                                                | FOMA-29；负责人补充需求（知识库视图）                                                        |
| v2.2        | 2027-01-02 | 架构师（落库）                                               | 同步项目负责人已定事项（2027-01-01，经 Mika 转达）：EMB / RR 节点与 4.1 出域点改为「BGE-M3 与可选重排均走托管 API、不自部署（DD-31 定稿）」；4.1 密钥边界补「模型 API Key 暂不提供，真实联调 / 真实评测前一律 mock / stub，凭据仅注入运行环境 / Supabase Vault」；关联记录补 Q-31；主图结构与分层不变                                                                                                                                                                                                                                  | 项目负责人已定事项（2027-01-01）；FOMA-32 评论（Mika）                                       |
| v2.3        | 2027-01-02 | 架构师（落库）                                               | 模型来源核验（项目负责人 OpenCode Go 套餐，经 Mika 实测）：`DS` 节点与节点说明改为 `deepseek-v4.1-flash`（OpenAI 兼容 `base_url = https://opencode.ai/inference/go/openai/v1`，chat 须带 `x-opencode-session` + 自定义非通用 User-Agent）；`EMB` 节点与 4.1 出域点由 BGE-M3 改为 `Qwen3-Embedding-8B`（1024 维，`dimensions: 1024`，托管 API，原 BGE-M3 口径废止）；`RR` 保留可选托管 API 并标注 Go 套餐未含该模型、真实来源待启用时确认；§5 数据流同步模型名；主图结构与分层不变                                                      | FOMA-32 评论（Mika，模型来源已核验 2027-01-02）                                              |
| v2.4        | 2027-01-02 | 架构师（落库）                                               | 数据访问层口径同步（FOMA-37 / Q-32）：`API` 节点、API→PG 图边、§3 节点说明、§4.1 云端边界、§4.4 PG 与 PostgREST 行、§5 数据流 4 由 MikroORM 改为 `pg` 参数化查询 + `PgRlsTransactionRunner`（原 MikroORM 口径废止，不引入 `@mikro-orm/*`）；§8 关联记录补 Q-32；分层、边界与密钥边界不变                                                                                                                                                                                                                                               | FOMA-37 首领分派 `01a2d5c5`；架构师把关 `01a2d5be` 第 10 项；计划 v2 `01a2d5c0` §B-5         |
