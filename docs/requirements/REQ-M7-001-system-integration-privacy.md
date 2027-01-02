# 需求规格：模块 7 · 系统集成与隐私保护（REQ-M7-001）

- 需求编号：**REQ-M7-001**
- 名称：模块 7 · 系统集成与隐私保护（横切支撑域 B `PRIV`：本地工作区与出域边界 / 按需同步（可关闭）与索引触发 / Supabase Auth + 请求级 JWT 校验 + Custom Access Token Hook + RLS / 密钥与凭据边界 / 日志脱敏、统一错误与业务 trace / Supabase 服务边界（RPC / Storage / Realtime / pgmq + pg_cron）/ 启动期配置校验与迁移工程落地）
- 状态：**定稿**（2027-01-02；需求澄清 issue：FOMA-37；待 OpenSpec 负责人写变更计划细化接口、表结构与参数；P0 口径已在本文件锁定，无未决 P0 待确认项；P1 待确认项见 §6.4）
- 作者：产品经理
- 对应范围：核心模块 7「系统集成与隐私保护」（项目描述核心模块 7，横切支撑域 B `PRIV`）；不新增业务主链路，为模块 1–6 与前端提供统一的同步、身份 / 隔离、密钥、日志、云服务边界与工程落地约束
- 口径依据（单一事实来源，本需求不得推翻其已定约束）：`docs/architecture/glossary.md`、`docs/architecture/decisions.md`（Q-01、Q-04、Q-05、Q-08、Q-09、Q-11、Q-12、Q-17、Q-21、Q-22、Q-23、Q-25、Q-26、Q-27、Q-29、Q-31）、`docs/architecture/deferred-design.md`（DD-01、DD-02、DD-03、DD-04、DD-07、DD-11、DD-16、DD-18、DD-19、DD-20、DD-21、DD-22、DD-23、DD-25、DD-26、DD-27、DD-28、DD-29、DD-30、DD-31、DD-32）、`docs/architecture/tech-stack-architecture.md`（§4.1–§4.4 边界 / 同步对象 / 确定性分界 / Supabase 服务清单、§5 数据流、§6 可观测与可验证不变量）、`docs/architecture/business-architecture.md`（支撑能力「隐私与同步保护」与业务规则 3）、`docs/conventions.md`（§2–§8，尤其 §7 环境变量与配置约定）、`docs/review-checklist.md`（§5、§6.1–§6.4）、`packages/contracts` 统一契约（`errors/codes.ts`、`errors/app.ts`、`errors/outcome.ts`、`api/qa-records.ts`、`config/*`；FOMA-32 平台层 PR #29）与已合入的模块 2 / 模块 3 需求（`REQ-M2-001`、`REQ-M3-001`）
- 术语：严格遵循 `docs/architecture/glossary.md` 中文主名（按需同步（可关闭）、同步协调器、同步记录、同步状态 `syncState`、索引状态 `pendingIndex` / `ready`、规范化正文段落序列、文本片段 Chunk / 稳定片段编号 `chunkId`、人工校正、评测集版本、评测批次、实验、配置快照、配置基线、结果状态 `outcome`、讲义未覆盖、业务 trace、运行日志、系统凭据库、Supabase Vault、publishable key / secret key、Custom Access Token Hook、行级安全 RLS、请求级身份校验、定位校验、支持度判定、服务状态检查、信任域 A / B、出域点 `EGRESS-SYNC` / `EGRESS-MODEL`、本机 Next.js 服务 BFF、受控 IPC、Electron 主进程、渲染进程等）；本需求不新增术语；claims 字段名 `workspace_ids` / `primary_workspace_id` / `roles` 与现有接入层解析口径一致，最终以 `@handout/contracts` 与 OpenSpec 定稿为准。
- 模型来源口径（负责人已定事项 2027-01-01，OpenCode Go 套餐核验；沿用 `REQ-M3-001` F-31）：模型调用属第二出域点 `EGRESS-MODEL`；生成 `deepseek-v4.1-flash`、向量 `Qwen3-Embedding-8B`（`dimensions: 1024`）、可选重排 `bge-reranker-v2-m3`（默认关闭）均经托管 API；模型 API Key 暂不提供，开发 / CI / 单测 / 契约联调一律 mock / stub，真实联调 / 真实评测阶段由项目负责人私密注入运行环境 / Supabase Vault；本需求只定义密钥与出域边界，不重复定义模型调用行为。
- 同步口径：同步开关默认关闭、首次开启明示上传内容；只上传解析产物与非敏感业务记录，不上传原始讲义文件本体与原始版面 / 坐标；`EGRESS-SYNC` 是同步层面的唯一数据出域通道；本机 BFF → HTTPS REST API（Supabase JWT）→ NestJS 属受鉴权约束的业务通路，不属同步数据出域；向量只由服务端 `IndexModule` 生成，客户端不上传。

**结论先行**：模块 7 本期 P0 交付一套**横切全系统的集成与隐私保护能力**——① 原始讲义与解析中间结果只留本地工作区，默认不同步，同步开关关闭时本地确定性链路零触网、零上传、不删除云端已同步数据；② 开启同步后由主进程同步协调器经本机 BFF → NestJS `SyncModule` 增量推送 Q-11 白名单变更集（幂等、可断点续传、可追溯），`SyncModule` 只落文本与元数据（`pendingIndex`）并触发索引任务，`IndexModule` 是索引唯一写入方；③ 认证唯一入口为 Supabase Auth（BFF 服务端管理会话、publishable key），NestJS 经 JWKS / getClaims 做请求级 JWT 校验（只认 JWT、不信任客户端自报身份），Custom Access Token Hook 从 `workspace_members` / `raw_app_meta_data` 注入 workspace / 角色 claims，每请求事务 `SET LOCAL role authenticated` + `request.jwt.claims` 与 RLS 纵深防御 + 应用层显式 workspace 过滤；④ 密钥只存系统凭据库（仅本地凭据，如有）/ 服务端运行时 / Supabase Vault，secret key 与模型 API Key 绝不进渲染进程、BFF、主进程、日志、代码与本地工作区；⑤ 运行日志只记脱敏元数据，错误统一封套 `{ error: AppError }`，业务 trace 入 Supabase 受 RLS 约束并与日志分离；⑥ 明确 Supabase 各服务边界（RPC `SECURITY INVOKER` + 固定 `search_path`、Storage 私有桶与敏感内容禁令、Realtime 只推计数状态、pgmq 仅 NestJS 消费、pg_cron 仅库内维护、不采用 Edge Functions、不向前端暴露 PostgREST / Data API）；⑦ 工程落地 `.env.example`（只列变量名）、启动期配置 Zod 校验、迁移 / RLS / 校验 SQL 与人工复核规范。需求已定稿，无未决 P0 待确认项。

---

## 1. 用户与场景

### 1.1 目标用户

- **教师**（`ROLE-TEACHER`）：导入并处理讲义时，原始讲义默认留在本机、不出现在任何上传内容里；需要信任「没有开启同步就不会上传任何数据」；需要明确知道开启同步会上传什么；登录与会话由系统安全托管，界面与本地进程不暴露 token；分章节、片段等解析产物同步到云端后可用于检索问答，但失败、重复推送与重试都不破坏本地工作区。
- **教研人员**（`ROLE-RESEARCHER`）：在 workspace 内共享评测集、配置快照、评测批次与报告；需要确认跨 workspace 数据严格隔离、成员加入 / 移除后权限及时生效；需要按 `requestId` 回放业务 trace 排障，但运行日志、错误响应与 trace 不泄露讲义正文、问题 / 答案 / 引用原文、提示词或密钥。
- **运维 / 集成与开发角色（系统消费者）**：需要一套可检查、可测试、可复用的横切规则——统一的环境变量清单（`.env.example` 只列变量名）、启动期配置 fail-fast、迁移与 RLS 校验 SQL、统一错误码 / 日志脱敏 / 出域点登记；各业务模块按同一套规则接入，不各自另造鉴权、错误封套、日志格式或出域通道。
- **定位**：教学辅助与教研工具，不替代教师对讲义内容和教学结论的判断；本期不设管理员后台与多租户组织管理，默认一用户一 workspace 开箱即用。

### 1.2 典型使用场景

- **S1 首次开启同步（明示上传内容）**：全新安装后同步开关默认关闭；教师首次开启时，界面明示将上传的内容清单（讲义元数据、结构树、规范化正文段落序列、文本片段等）与不上传的内容（原始讲义文件本体、原始版面 / 坐标、解析临时文件、本地凭据与缓存）；教师取消则保持关闭；确认后才开启并允许同步协调器推送变更集。
- **S2 同步关闭 / 离线**：教师不开启同步或处于离线时，导入、解析、结构建模与人工校正、结构感知切分、片段检查、评测集 / 配置本地草稿编辑照常可用，全程零网络请求；问答、评测批次、报告入口禁用并提示「需开启同步并联网」，不发起请求；若绕过客户端直接调用同步 / 问答接口，返回统一错误封套（`SYNC_DISABLED` / `HANDOUT_NOT_SYNCED`），不静默跳过；关闭同步只停止新的数据出域，不删除云端已同步数据。
- **S3 增量重同步、失败重试与幂等**：教师开启同步后首次整包上传；此后修改一章并重新切分再同步，只推送变化对象，未受影响片段编号与云端记录不变；网络中断或服务端失败后重试 / 断点续传，不出现重复片段、重复记录或数据丢失；同步完成后同步状态与回执回写本地并在两端可追溯。
- **S4 登录、刷新与会话边界**：教师经本机 Next.js 服务（BFF）完成 Supabase Auth 登录；access / refresh token 由 BFF 服务端经 `@supabase/ssr` / `supabase-js`（publishable key）管理，不下发到渲染进程页面脚本、不写入页面可读存储与日志；BFF 转发业务请求携带 Supabase JWT；NestJS 经 JWKS / getClaims 验签并解析 `userId`、`workspace_ids`、角色 claims；无效 / 过期 JWT 返回 `UNAUTHENTICATED`；登出或切换 workspace 清理会话与本地缓存。
- **S5 越权访问与跨 workspace 隔离**：workspace A 的成员访问 workspace B 的资源或显式选择不属于自己的 workspace，返回 `FORBIDDEN` 且不暴露资源存在性；请求体 / 查询参数伪造 `userId` / `workspaceId` 无效；无 claims 连接查询任何租户表均为 0 行；RLS 跨 workspace 读取 0 行、写入被拒。
- **S6 成员变化与职责分离**：新用户首次登录自动获得默认 workspace；workspace 成员被移除后，其重新签发 / 刷新的 token 不再包含该 workspace，后续请求被拒；评测集标注与裁决满足「标注人 ≠ 裁决人、同一评测题项 ≥2 个独立标注身份」，违规由服务层拒绝。
- **S7 密钥与模型 Key 阶段注入**：开发、CI、单测与契约联调不配置任何真实密钥，模型调用一律经可注入 mock / stub；真实联调 / 真实评测阶段由项目负责人私密注入模型 API Key 与 Supabase 服务端凭据（运行时环境变量或 Supabase Vault），可吊销、可轮换；密钥不出现在代码、仓库、日志、错误响应、trace、fixture、截图与前端产物中。
- **S8 排障与可追溯**：出现异常时，运维 / 开发按 `requestId` 查看脱敏运行日志与业务 trace；日志只有 `requestId`、`userId`、`route`、`status`、`latency`、`errorCode` 等白名单元数据；业务 trace 入 Supabase、受 RLS 约束、与运行日志分离；失败路径同样有脱敏 trace，但不泄露正文、提示词、模型原始响应或密钥。
- **S9 云服务按边界使用**：报告导出产物上传 Supabase Storage 私有桶并通过短时签名 URL 下载（含引文的导出先由服务端脱敏）；评测批次 / 索引任务经 pgmq 队列由 NestJS 唯一消费；批次进度 / 同步状态经 Realtime 私有频道只推计数状态、由 BFF 服务端订阅转 SSE，不可用时降级轮询；pg_cron 只做库内定时维护；RPC 只做候选召回与 sum / count 聚合；不向前端暴露 PostgREST / Data API，不采用 Edge Functions。
- **S10 启动配置错误**：部署或本地启动时缺少必需环境变量（如 `DATABASE_URL`、`SUPABASE_URL`、`SUPABASE_PUBLISHABLE_KEY`）或取值非法（非 URL、端口越界、real 模式缺模型 Key）→ 进程 fail-fast，错误信息只指出变量名 / 字段路径，不回显变量值，不带着不安全默认值启动。
- **S11 新模块接入**：任一业务模块新增接口、租户表或外部调用时，默认继承全局 JWT 守卫、Zod 校验、统一错误封套、日志脱敏拦截器与请求上下文；新租户表同 PR 交付 ENABLE RLS + 策略 + `supabase/tests/rls_*.sql`；新出域点 / 新环境变量 / 新契约先在需求或 OpenSpec `design.md` 登记并经架构师确认。

### 1.3 模块边界与现有基线

- **本模块负责**：本地工作区隐私边界与出域点清单；按需同步（可关闭）开关、同步协议、同步协调器、`SyncModule` 接收、幂等 / 增量 / 断点续传 / 回执 / 同步记录与状态；同步后索引触发与 `IndexModule` 写入边界（`pendingIndex` → `ready`、pgmq 索引任务）；Supabase Auth 会话衔接与 BFF 转发边界、请求级 JWT 校验、Custom Access Token Hook、RLS 全局规则与请求级 RLS 上下文、服务层职责分离硬规则；密钥 / 凭据存放边界与模型 Key 阶段注入；运行日志脱敏、统一错误封套、健康检查、业务 trace 横切；Supabase 服务边界（RPC / Storage / Realtime / pgmq / pg_cron / Vault / PostgREST / Edge Functions）；`.env.example`、启动期配置 Zod 校验、迁移与 RLS 测试及人工复核工程规范；跨模块接入守则。
- **不归本模块**：讲义解析与结构建模业务（模块 1）、切分算法与稳定编号（`REQ-M2-001`）、检索候选召回 / RRF / 综合排序 / 问答状态机 / 引用校验 / 在线问答记录（`REQ-M3-001`）；评测指标、支持度判定协议与评测批次调度（模块 4）；报告图表与导出业务内容（模块 5）；评测集 / 配置快照业务（模块 6）；前端页面布局与交互（FOMA-33）；真实 CD / 部署上线。
- **与已完成需求的关系**：`REQ-M3-001` 已对问答链路给出逐条 AC（AC-01 未认证拒绝、AC-02 workspace 隔离、AC-04 未同步 / 索引未就绪、AC-05 同步关闭不触网、AC-28 日志与隐私、AC-31 错误与降级可区分、AC-37 模型来源、AC-38 模型凭据边界）；本需求把这些单模块口径推广为全系统横切规则并补齐同步、Hook、RLS 陷阱、密钥、云服务边界与工程落地。两者冲突时，问答业务行为以 `REQ-M3-001` 为准，横切接入规则以本需求为准，由 OpenSpec 计划阶段对齐。
- **现有基线（已合入，供计划阶段增量对齐、不重复造轮子）**：`apps/api/src/access/` 已有 Supabase JWT 守卫（`SupabaseAuthGuard`）、`SupabaseJwtVerifier`（`SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` + `getClaims`）、请求上下文（`request-context.ts`：`workspace_ids` / `primary_workspace_id` / `x-workspace-id` 选择与 `FORBIDDEN` / `UNAUTHENTICATED`）、日志脱敏访问日志（`access-log.ts` / `RedactedLoggingInterceptor`）、统一异常过滤器（`UnifiedExceptionFilter`）与 `/health` 白名单；`apps/api/src/database/pg-rls-transaction-runner.ts` 已有每请求事务 `SET LOCAL role authenticated` + `request.jwt.claims` 收敛为单 workspace；`supabase/migrations/20270102000000_qa_records.sql` 与 `supabase/tests/rls_qa_records.sql` 已落地问答记录 / 在线校验记录 / 业务 trace 三表与 RLS 校验（状态：待执行，未在真实库运行）；`apps/desktop` 已有 `contextIsolation` / `sandbox` / CSP / 导航拦截基线；`apps/api/src/config/` 为空、仓库根尚无 `.env.example`、同步 / Hook / Storage / Realtime / pgmq / pg_cron 尚无落地实现，均为本需求待计划与交付范围。

---

## 2. 要解决的问题

- **P-1 原始讲义与同步边界被突破**：同步开关默认开启、关闭后仍发起请求、或同步载荷夹带原始讲义文件本体 / 版面坐标 / 解析临时文件 / 客户端向量 / 本地凭据，导致「原始讲义不出本机」失守。
- **P-2 同步语义不清与不可靠**：全量 / 增量边界、幂等键、断点续传、失败重试、冲突策略、同步状态机与回执缺失，导致重复片段、重复记录、旧数据覆盖新校正结果、同步失败无迹可查。
- **P-3 同步关闭的语义被误解**：把「关闭同步」实现成删除云端已同步数据，或把离线不可用能力（问答 / 评测 / 报告）静默跳过而不是明确提示，或把业务 API 通路误当作同步出域通道。
- **P-4 身份可伪造与越权**：服务端信任客户端自报 `userId` / `workspaceId`、渲染进程或主进程直连 Supabase、无请求级 JWT 校验、缺失 workspace 选择校验，导致跨 workspace 读取或越权写入。
- **P-5 RLS 形同虚设**：迁移未启用 RLS、策略 `USING (true)` 或只校验 `auth.uid()` 不校验 workspace、视图未设 `security_invoker`、`SECURITY DEFINER` 函数未固定 `search_path` 且未撤销 PUBLIC / anon 执行权限、Supabase 默认 GRANT 过宽、请求链路用 secret key 或高权限连接绕过 RLS、pgmq schema 对 anon / authenticated 开放。
- **P-6 claims 来源被污染**：Custom Access Token Hook 从 `user_metadata` 读取 workspace / 角色（用户可自改），或 hook 函数执行权限过宽；成员被移除后旧 claims 仍长期有效。
- **P-7 密钥与凭据泄露**：secret key、模型 API Key、数据库连接串进入代码、仓库、`.env.example` 真实值、前端产物、主进程、日志、错误响应、trace、fixture、截图或本地工作区；开发 / CI 阶段被迫使用真实模型 Key，或把 key 写进仓库「方便联调」。
- **P-8 日志、错误与 trace 泄露内容**：运行日志打印问题 / 答案 / 引用原文、讲义正文、提示词、模型原始响应、Authorization / JWT、API Key、连接串、绝对本地路径或上游原始错误；错误封套不统一、透传上游 DB / 模型原始错误；health 端点泄露密钥 / 供应商配置或触发真实模型调用；业务 trace 写入日志文件或无 RLS 约束。
- **P-9 Supabase 服务边界失守**：Storage 存了原始讲义 / 片段原文 / 版面坐标、公共桶或永久公开 URL；Realtime 推送问题 / 答案 / 讲义原文；pgmq 消费者不唯一或队列消息与业务记录不在同一事务；pg_cron 调模型 / 发外部 HTTP / 隐式触发评测；RPC 内重写 RRF / 重排 / 指标 / 定位校验；向前端暴露 PostgREST / Data API 或使用 Edge Functions 承载业务。
- **P-10 配置与工程落地失范**：环境变量散落读取、无启动期 Zod 校验、缺 `.env.example` 或 `.env` 入库、无「只前进不回改」的迁移纪律、高风险路径缺人工复核与校验 SQL、测试依赖真实网络 / 数据库 / 模型 / 密钥或用真实讲义与个人信息，各模块各自另写鉴权 / 错误 / 日志 / 出域逻辑。

---

## 3. 功能清单

> 编号 F-xx 为功能项；优先级见第 6 节。接口契约、schema、错误码与枚举以 `@handout/contracts` 为单一事实来源；表结构与 RLS 策略以 `supabase/migrations/` 为单一事实来源；`.env.example` 与 `docs/conventions.md` §7 为环境变量名单的单一事实来源（归属运维 / 代码库管理员，本需求只提要求，不直接改他人归属目录）。

### A. 本地边界与出域点

- **F-01 本地工作区独占与原始讲义不出本机（P0）**：原始讲义文件本体、原始版面 / 坐标、解析临时文件、本地缓存只保存在本机本地工作区，由 Electron 主进程独占访问；所有工作区路径基于工作区根解析并做越界防护（防路径穿越）；原始讲义与解析中间结果不入仓库、不进日志、**绝不上传**（含同步与 Supabase Storage）；渲染进程保持 sandbox、无 Node / 文件权限，本地能力只经受控 IPC 白名单访问；本地解析 / 校正 / 切分 / 片段检查链路不触网。
- **F-02 出域点清单与业务通路区分（P0）**：全系统仅有两类数据出域点——`EGRESS-SYNC`（同步变更集，仅主进程同步协调器在同步开关开启时经本机 BFF → HTTPS REST API → NestJS 推送）与 `EGRESS-MODEL`（模型调用，仅 `apps/api/src/model/**` 模型适配层向 OpenCode Go 托管 API 发起）；界面 / 主进程经本机 BFF → HTTPS REST API（携带 Supabase JWT）→ NestJS 属受鉴权约束的业务通路，不属同步数据出域；运行时不接入未登记第三方（不接 LangSmith、Tavily、外部遥测 / 错误上报 / APM 等）；新增出域点须在 issue / OpenSpec 登记并经架构师确认。
- **F-03 出域最小化（P0）**：同步只发送 Q-11 清单内的对象；`EGRESS-MODEL` 只发送各模型环节必要输入（问题文本、提示词、最终 top K 片段及定位元数据、重排候选、支持度 / 忠实度评判输入），不发送原始讲义文件、原始版面 / 坐标、超出 top K 的片段、密钥或其它 workspace 数据；Storage 只存报告导出产物与非敏感共享文件；Realtime 只推计数状态（详见各模块需求与本需求 G 节）。

### B. 按需同步（可关闭）与索引触发

- **F-04 同步开关（P0）**：同步开关默认关闭；权威状态保存在本地主进程，由渲染进程经受控 IPC 读取，不以云端健康检查为准；首次开启必须明示上传内容清单与不上传清单并由用户确认（取消保持关闭）；关闭状态下同步协调器不发起任何同步请求、不上传 Storage、不删除云端已同步数据；本地解析 / 校正 / 切分 / 片段检查 / 评测集与配置本地草稿编辑照常可用；依赖云端的能力（索引构建、检索问答、评测批次、报告生成）入口禁用并提示「需开启同步并联网」，不发起请求。
- **F-05 同步对象清单与载荷契约（P0）**：同步对象严格限定为 Q-11 清单——讲义元数据、结构树、规范化正文段落序列（段落文本 + 页码 / 字符区间 + 所属结构节点）、文本片段（含稳定片段编号与定位元数据）、评测集版本 / 评测题项 / 金标证据 / 标注与裁决记录、配置快照、评测批次 / 结果 / 校验记录、问答记录、同步记录、索引任务元数据；**禁止**：原始讲义文件本体、原始版面 / 坐标、解析临时文件、本地凭据与缓存、客户端上传的向量、任何密钥；同步载荷 schema 进 `@handout/contracts`（strict，未知字段与禁止字段一律 `VALIDATION_ERROR` 拒绝，不落库任何禁止字段）。
- **F-06 同步协调器与同步协议（P0）**：仅主进程同步协调器在开关开启时发起同步，复用 BFF 会话凭据（不新增长期 API Key）；首次以讲义版本整包上传，后续按增量推送；幂等键 = 讲义版本 + Chunk ID / 结构节点 ID（评测集版本 / 评测批次 / 配置快照按各自业务主键幂等）；待同步队列本地持久化，支持失败重试（退避策略可配置）与断点续传，重启后不丢待同步项；同步状态机（建议取值：未同步 / 待同步 / 同步中 / 已同步 / 失败 / 已过期，最终枚举由 OpenSpec 定稿）与回执回写本地，同步状态可观测（`syncState`）；本地为权威源：人工校正或重切后以最新版本替换云端派生数据并触发索引重建，旧数据不覆盖新结果；同步记录（同步批次、对象类型 / 数量、状态、错误码、时间）本地与云端可追溯；错误码只取自 `ERROR_CODES`，不泄露原始错误。
- **F-07 同步接收 `SyncModule`（P0）**：`SyncModule` 只负责接收与落库——请求级 JWT 校验与 workspace 绑定、Zod 契约校验（strict）、幂等 upsert、写同步记录与状态、落元数据 / 结构树 / 规范化正文段落序列 / 片段文本并置索引状态 `pendingIndex`；不接受客户端上传向量；不提供原始讲义文件或版面 / 坐标字段；同步写入失败整体回滚，不落半成品；在线问答与同步写入不走队列；服务端同步接收被配置关闭时返回统一错误封套 `SYNC_DISABLED`（409，触发配置由 OpenSpec 设计，不改变 `REQ-M3-001` 的 `HANDOUT_NOT_SYNCED` 口径）。
- **F-08 索引触发与 `IndexModule` 边界（P0）**：`SyncModule` 落库后触发索引任务（经 pgmq 索引重建队列或等价异步机制，任务与数据落库同事务）；`IndexModule` 是索引列唯一写入方——确定性预分词生成 tsvector + 向量（Qwen3-Embedding-8B，1024 维，`dimensions: 1024`，模型调用只经模型适配层），记录 embedding 模型版本与分词器版本，置 `ready`；片段变化触发增量 / 重建，重切后旧片段不得与新片段混合残留；索引任务幂等（重复投递只处理一次）、失败不置 `ready` 且可重试、错误码可见；索引元数据版本与配置快照不一致时检索前返回 `INDEX_NOT_READY`（见 `REQ-M3-001` F-03）；本需求只定触发、状态、幂等与写入边界，检索与向量业务口径沿用 `REQ-M3-001`。
- **F-09 云端已同步数据按范围撤回（P1）**：提供按讲义版本 / 评测集版本 / 评测批次撤回（删除）已同步云端数据的能力；撤回前展示影响范围（含派生索引 / 向量 / 队列任务 / 导出产物）；仅手动发起、二次确认；本地工作区数据不受影响；撤回动作写同步记录与审计记录；同步关闭本身不触发任何删除。倾向本期提供（DD-28），是否纳入本期及删除范围见 §6.4 待确认项。

### C. 身份认证、claims 与 workspace 隔离

- **F-10 Supabase Auth 唯一认证入口与 BFF 会话管理（P0）**：认证唯一入口为 Supabase Auth；本机 Next.js 服务（BFF / 服务端域）经 `@supabase/ssr` + `supabase-js`（publishable key）完成登录、会话刷新与登出；access token / refresh token 不下发渲染进程页面脚本、不写 `localStorage` / `sessionStorage` / IndexedDB / 页面可读 cookie、不进日志；BFF 转发业务请求时携带 `Authorization: Bearer <Supabase JWT>`；登出或切换 workspace 时清理内存态与本地缓存并刷新会话；Electron 主进程不保存 / 不刷新 Supabase Auth 凭据；BFF 不持 secret key、不做模型调用、不直连 PostgreSQL / Storage / PostgREST；渲染进程不直连任何 Supabase 服务（数据库 / Storage / Auth / Realtime），不持任何 Supabase key。
- **F-11 请求级 JWT 校验与请求上下文（P0）**：NestJS 全局守卫覆盖全部业务路由，仅 `@Public()` 白名单（当前为 `/health`）放行且白名单须有书面理由；JWT 经 JWKS / getClaims 校验签名与过期，解析 `userId`（`sub`）、`workspace_ids`、`primary_workspace_id`、`roles` 等 claims；服务端只认已验证 JWT，不信任 body / query / header 中客户端自报的 `userId` / `workspaceId` / 角色；workspace 选择规则：单 workspace 直接选用；多 workspace 时 `x-workspace-id` 优先（必须 ∈ `workspace_ids`），否则取 `primary_workspace_id`（必须 ∈ `workspace_ids`）；缺失 / 空 `workspace_ids`、显式选择不属于 claims 的 workspace → `FORBIDDEN`（403，不暴露资源存在性）；未带 / 无效 / 过期 JWT → `UNAUTHENTICATED`（401）；请求上下文（`requestId`、`userId`、`workspaceId`、`workspaceIds`、`roles`、已验证 claims）供 RLS 事务与业务模块使用，`requestId` 由服务端生成，不信任客户端传入。
- **F-12 Custom Access Token Hook（P0）**：签发 JWT 时注入 `workspace_ids`（必有，uuid 数组）、`primary_workspace_id`（可选，多 workspace 默认选中）与 `roles`（可选，角色标签数组）等自定义 claims；claims 来源限 `workspace_members` / `raw_app_meta_data`，**不得读取 `user_metadata`**；hook 函数只授权 `supabase_auth_admin`，撤销 `public` / `anon` / `authenticated` 的执行权限；成员变更（加入 / 移除 / 角色变化）后通过刷新 / 吊销会话使新 claims 生效、旧 claims 失效（旧 access token 最长在有效期后失效）；claims 不含密钥与敏感个人信息。
- **F-13 workspace 隔离与默认工作区（P0）**：隔离粒度 workspace；默认一用户一 workspace 开箱即用（首次登录自动创建 / 绑定默认 workspace 与成员关系）；所有业务查询与写入限定在请求选定的单个 workspace 内；跨 workspace 访问返回 `FORBIDDEN` 且不暴露资源存在性；不设管理员后台 / 多租户组织管理。
- **F-14 服务层职责分离硬规则（P0）**：评测集标注与裁决满足「标注人 ≠ 裁决人」「同一评测题项 ≥2 个独立标注身份」；硬规则在服务层校验（`annotator_id` / `arbitrator_id` 等），**不进 RLS**；违规请求拒绝且不落库；与模块 6 评测集 / 标注与裁决记录口径对齐。

### D. RLS 与数据库访问

- **F-15 RLS 全局规则（P0）**：每张租户表默认 `ENABLE ROW LEVEL SECURITY` 并按 workspace 粒度配置策略（SELECT / INSERT / UPDATE / DELETE 按业务需要配置，`USING` 与 `WITH CHECK` 均校验 workspace）；每请求事务内 `SET LOCAL role authenticated` + `set_config('request.jwt.claims', <已验证 claims，且 workspace_ids 收敛为本次选定单 workspace>, true)`；仓储查询同时显式带 `workspace_id = ctx.workspaceId` 过滤（纵深防御）；无 claims 连接查不到任何行；跨 workspace 读取 0 行、写入被拒；用户数据请求链路不得用 secret key 或高权限连接绕过 RLS；连接角色 / 权限模型由 OpenSpec 详细设计。
- **F-16 RLS 陷阱防线（P0）**：视图使用 `security_invoker`；RPC 一律 `SECURITY INVOKER` + 固定 `search_path`；不新增 `SECURITY DEFINER` 函数（确需时固定 `search_path`、撤销 `public` / `anon` 执行权限、最小授权并人工复核）；回收 Supabase 默认过宽 GRANT，`anon` 对租户表与 pgmq schema 无权限，`authenticated` 仅最小必要权限（append-only 表不得授予 UPDATE / DELETE）；策略不得使用 `USING (true)` 或只校验 `auth.uid()` 不校验 workspace；新增租户表迁移必须在同一 PR 含 `ENABLE RLS` + 策略 + 校验 SQL，确不需 RLS 的须在 PR 写明理由。
- **F-17 RLS 校验 SQL 与人工复核（P0）**：每次新增 / 变更租户表或 RLS 策略，同 PR 在 `supabase/tests/rls_*.sql` 附校验 SQL（合成数据，事务包裹并回滚）：无 claims 查不到任何行、跨 workspace 读取 0 行、本 workspace 可读写、写他 workspace 被拒、多 workspace claims 在本请求内只可见选中 workspace、append-only 表 UPDATE / DELETE 被拒、跨 workspace 关联被复合外键拒绝；本地 / CI 无真实 Supabase 连接时如实标注「待执行」+ 执行步骤 + 人工签字，**不得声称已验证**；`supabase/migrations/**`、RLS、鉴权（JWT 守卫 / Custom Access Token Hook）、密钥 / 环境变量 PR 属高风险路径，须标红并经服务端与数据 / 架构师人工复核签字。
- **F-18 业务 trace 横切与 RLS（P0）**：业务 trace（`biz_trace`）入 Supabase 并受 RLS 约束，与运行日志分离、不写日志文件；可回放锚点统一命名（`requestId`、`workspaceId`、`configSnapshotId`、`batchId`、`outcome`、`regeneratedCount`、`syncState`、`errorCode`）；成功路径、业务降级路径与失败路径均写 trace（失败路径只记 `requestId` / 阶段 / `errorCode` / `durationMs` / 脱敏 `payload`）；问答记录的 trace 字段见 `REQ-M3-001` F-27；跨 workspace 不可读、无 claims 读不到。

### E. 密钥与凭据管理

- **F-19 密钥清单与存放边界（P0）**：密钥分类与可见范围——`SUPABASE_URL`、`SUPABASE_PUBLISHABLE_KEY`（公开值）仅 BFF 服务端用于 Supabase Auth 会话 / Realtime 订阅与 NestJS JWT 校验；`NEXT_PUBLIC_*` 只放非敏感公开配置（构建期内联，等同公开）；`SUPABASE_SECRET_KEY`、`DATABASE_URL`、模型 API Key（`OPENCODE_GO_API_KEY` 等）只存 Supabase Vault / 服务端运行时环境变量，仅 NestJS 服务端运行时读取；本地凭据（如有）只存本机系统凭据库并经主进程凭据适配器访问；**任何密钥**不进渲染进程、BFF、preload、Electron 主进程、`packages/contracts`、`packages/deterministic`、`eval/`、日志、错误响应、trace、fixture、截图、本地工作区与仓库；旧 `anon` / `service_role` key 不再使用。
- **F-20 模型 Key 阶段注入与 mock / stub（P0）**：模型 API Key 暂不提供；开发、CI、单测与契约联调一律使用可注入 mock / stub provider，不发起真实模型网络调用、不配置真实 Key；真实联调 / 真实评测阶段由项目负责人私密注入运行环境 / Supabase Vault（单独申请、设消费限额、可吊销）；启动期配置区分 mock / real 模式，real 模式缺 Key 启动失败，mock 模式不要求 Key 且不得真实出网；`x-opencode-session`、自定义 User-Agent、`Authorization` 等请求头只在模型适配层构造，不进日志 / trace / fixture / 错误响应；密钥可经替换环境变量或 Vault 条目轮换，无需改代码。
- **F-21 密钥轮换、扫描与泄漏处置（P1）**：提供密钥轮换与吊销步骤说明（模型 Key / Supabase secret key / 数据库凭据），以及泄漏应急流程（吊销、轮换、排查日志 / trace / 仓库与构建产物）；CI 引入密钥扫描（secret scanning / gitleaks 或等效）拦截真实密钥入库；扫描发现即阻断并通知维护者。
- **F-22 系统凭据库使用边界（P0）**：系统凭据库只存本地凭据（如有，例如用户另配置的本地导出路径相关非敏感凭据等），经主进程凭据适配器访问；当前 Supabase Auth 会话由 BFF 服务端管理，主进程不保存 refresh 凭据；Supabase secret key 与模型 API Key 不存系统凭据库；凭据不出现在受控 IPC 返回值、渲染端、日志与本地工作区文件中。

### F. 日志脱敏、错误响应与健康检查

- **F-23 运行日志脱敏白名单（P0）**：NestJS、BFF、Electron 主进程与渲染进程的运行日志只记录脱敏元数据（`requestId`、`userId`、`route`、`status`、`latency`、`errorCode` 等白名单字段）；**禁止**打印：`Authorization`、`apikey`、JWT / access token / refresh token、secret key、模型 API Key、连接串、讲义正文、规范化正文段落原文、片段原文、问题 / 答案 / 引用原文全文、提示词全文、模型原始响应全文、上游 DB / 模型原始错误、本机绝对路径与用户名、未脱敏栈信息；校验失败时只记引用编号或哈希；前端 `console` / 错误边界 / 错误上报同样不打印 token、正文与本地路径；日志级别与格式由接入层统一，业务模块不另写敏感字段。
- **F-24 统一错误封套与原始错误隔离（P0）**：NestJS 统一异常过滤器输出 `{ error: AppError }`（`errorEnvelopeSchema` strict）；错误码来自 `@handout/contracts` 的 `ERROR_CODES`（HTTP 状态、默认文案、`retryable` 映射为唯一来源）；所有 HTTP 错误带服务端生成的 `requestId`；`message` / `guidance` 为可读中文且不含讲义正文、绝对路径与密钥；`detail` 只允许分类码 / 字段路径 / 缺失清单，不含值；未预期异常兜底 `INTERNAL_ERROR`（500），上游 DB / 模型原始错误归一为对应错误码，不透传原始错误文本 / 栈 / 表名 / 连接信息；BFF 与桌面受控 IPC / 适配层将未知错误码归一为 `UNKNOWN_ERROR` 或契约错误码，不直接透传原始对象。
- **F-25 健康检查（P0）**：`/health` 经 `@Public()` 白名单放行；只返回组件名 + `ok` / `degraded`（或当前契约 `{ status, service }`）；不触发真实模型调用、不访问数据库 / 外部网络、不泄露密钥 / 连接串 / 模型供应商配置 / 环境变量值；客户端同步开关状态由渲染进程经受控 IPC 读取本地主进程状态，不以云端健康检查结果为准。
- **F-26 业务 trace 内容边界（P0）**：业务 trace 记录可回放所需的标识与脱敏摘要（配置快照 id、提示词 / 模型 / embedding / 重排 / 分词器版本、检索候选与名次、融合与排序、重排结果、最终 top K、生成次数、重生成标记、校验结果摘要、`outcome`、`errorCode` 等，详见 `REQ-M3-001` F-27）；**不含**问题 / 答案 / 引用原文全文、提示词全文、模型原始响应全文、密钥、JWT、连接串、本地绝对路径；评测批次相关 trace 沿用同一口径并受 RLS 约束。

### G. Supabase 服务边界

- **F-27 RPC 边界（P0）**：Postgres RPC / Database Functions 只用于混合检索候选召回（`match_chunks_vector` / `match_chunks_fts`）与评测 sum / count 聚合；一律 `SECURITY INVOKER` + 固定 `search_path`，执行权限最小化（撤销 `public` / `anon`）；不在 SQL 内实现 RRF、重排打分、指标统计或引用定位校验（确定性逻辑唯一实现在 `@handout/deterministic`）；仅服务端调用，不经 PostgREST / Data API 暴露；新增 RPC 须架构师 / 服务端人工复核并登记。
- **F-28 Storage 边界（P0）**：私有桶 + workspace 路径前缀 + Storage RLS；仅服务端（`ReportModule`）写入，不提供通用上传接口；签名 URL 短时有效、过期失效；只存报告导出产物（PNG / CSV / PDF）与用户主动导入、经服务端校验不含原始讲义本体的非敏感共享文件（评测集 CSV / JSON 原件）；含引文的导出产物由服务端先脱敏再上传；**绝不上传**原始讲义文件本体、原始版面 / 坐标、解析临时文件、片段原文；同步开关关闭时零上传；跨 workspace 读写被拒；不使用公共桶或永久公开 URL。
- **F-29 Realtime 边界（P0）**：只使用私有频道 Broadcast；只推送评测批次进度 / 同步状态计数（`batchId`、`state`、`processed/total`、`syncState` 等），不推送问题、答案、讲义原文、引用原文；`realtime.messages` 按 workspace + topic 写 RLS；仅 BFF 服务端以用户 JWT 订阅后转 SSE 给界面；不可用时降级轮询 / 手动刷新且不阻断核心查询；不承载问答流式输出。
- **F-30 pgmq 边界（P0）**：pgmq 用于评测批次与索引重建的持久队列（至少一次投递、可见性超时、归档）；NestJS `ExperimentModule` / `IndexModule` 为唯一消费者；批次记录 / 索引任务与入队在同一事务；幂等键 `(batch_id, item_id)` / 索引任务幂等键保证重复投递只处理一次；在线问答与同步写入不走队列；pgmq 相关 schema 不对 `anon` / `authenticated` 开放；队列 SQL / 函数本身不做模型调用。
- **F-31 pg_cron 边界（P0）**：pg_cron 只做库内定时维护——过期业务 trace / 导出产物 / 幂等键清理、超时 `pendingIndex` 扫描、汇总刷新等；不做业务评测调度、不隐式触发评测、不发外部 HTTP、不调模型；任务清单、调度周期与保留期由 OpenSpec / DD-20 定稿并文档化；维护任务失败不阻塞在线问答。
- **F-32 不采用 Edge Functions、不暴露 PostgREST / Data API（P0）**：本期不采用 Edge Functions 承载任何业务；不向前端或 BFF 暴露 PostgREST / Data API，业务表不经 Data API 开放；渲染进程、BFF、Electron 主进程均不直连 PostgreSQL / Storage / PostgREST；服务端数据访问统一经 `apps/api`（MikroORM / 受限 RPC / Storage / pgmq / Vault）。

### H. 工程落地与横切接入

- **F-33 `.env.example` 与变量登记（P0）**：仓库根提供 `.env.example`，只列变量名 + 占位值 / 说明（不写真实值）；至少覆盖：`SUPABASE_URL`、`SUPABASE_PUBLISHABLE_KEY`、`SUPABASE_SECRET_KEY`、`DATABASE_URL`、`OPENCODE_GO_API_KEY`、`OPENCODE_GO_BASE_URL`、`PORT`，以及非敏感构建期公开占位（如 `NEXT_PUBLIC_SUPABASE_URL`）与已登记的模型可选覆盖变量（`OPENCODE_SESSION_ID`、embedding / rerank 覆盖变量名等，最终名以 OpenSpec 与运维定稿为准）；任何新增环境变量同 PR 同步登记 `.env.example` 与 `docs/conventions.md` §7（该文件归代码库管理员，跨目录协作对齐）；`.env` / `.env.{local,development,production,...}` 保持被 `.gitignore` 忽略且不入库。
- **F-34 启动期配置 Zod 校验（P0）**：启动期配置 schema 放 `packages/contracts`（环境无关、不导出密钥值或密钥类型）；环境变量读取与校验在 `apps/api/src/config/`、`apps/desktop/src/main/` 与 BFF 服务端（`apps/web` 服务端域）实现；启动时按 schema 校验并在缺失 / 非法时 fail-fast：错误信息只列变量名 / 字段路径与原因，**不回显变量值**；区分必需与可选变量、区分运行模式（模型 mock / real；BFF 需 `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY`；NestJS 需 `DATABASE_URL` 等）；抽取层只取白名单变量名，配置对象按 strict schema 拒绝未知字段；不得以不安全的默认值静默启动（不默认开启同步、不默认放宽鉴权、不默认跳过校验）；单测覆盖合法 / 缺失 / 非法 / 未知字段各情形。
- **F-35 迁移、RLS 与测试工程规范（P0）**：迁移文件命名 `supabase/migrations/<YYYYMMDDHHMMSS>_<snake_case>.sql`，一次变更一文件、只前进不回改（已合入文件不得修改，前向修复）；表结构 + RLS 策略 + 索引在同一 PR；不直接改云端、不做 `db push` 类自动上线 / CD（Supabase CLI 仅本地开发栈、迁移生成、类型生成）；`supabase/tests/rls_*.sql` 与迁移同 PR；`seed.sql` 仅合成 / 脱敏小样本；无真实 Supabase 连接时校验 SQL 如实标注「待执行 + 执行步骤 + 人工签字」，不声称已验证；破坏性变更写明回滚 / 前向修复方式。
- **F-36 测试隔离与合成数据（P0）**：`pnpm test` 不依赖真实网络、真实数据库、真实模型、真实密钥；模型 provider、Supabase 服务、MikroORM / 数据库连接全部 mock / stub；测试断言无真实出网；fixture / seed / 评测样例仅用合成或脱敏小样本；仓库、`eval/`、日志、截图、issue 不含真实讲义原文、学生数据、个人信息与密钥；禁止通过跳过 / 禁用测试或降低断言「做绿」。
- **F-37 跨模块统一接入守则（P0）**：所有业务模块路由默认受全局 JWT 守卫、Zod 校验管道、日志脱敏拦截器、统一异常过滤器与请求上下文覆盖；`@Public()` 仅限白名单（`/health` 等）并说明理由；新租户表必须同 PR 交付 ENABLE RLS + 策略 + 校验 SQL；新出域点 / 新外部服务 / 新环境变量 / 新契约先在 issue 或 OpenSpec `design.md` 登记并经架构师确认；不得在模块内另写错误封套、鉴权、日志脱敏或出域调用；模型调用只允许在 `apps/api/src/model/**`；依赖边界检查（dependency-cruiser，折入 `pnpm lint`）必须通过。
- **F-38 workspace 成员与邀请（P1）**：workspace 成员可查看成员列表、发起邀请、接受邀请加入、被移除；邀请与成员变更写审计记录；移除成员后其重新签发 / 刷新的 token 不再包含该 workspace，后续请求被拒；非成员不能查看或邀请；不设管理员后台与多租户组织管理。
- **F-39 保留期、清理与审计（P1）**：业务 trace、导出产物、幂等键等保留期可配置并文档化（默认值由 DD-20 / OpenSpec 定稿）；pg_cron 按保留期清理过期数据（过期删除、未过期保留）；敏感操作（成员变更、云端数据撤回、密钥轮换）写审计记录并受 RLS 约束、可查询；审计不含讲义正文、问题 / 答案原文与密钥。

---

## 4. 验收标准（逐条可测）

> 验证方式：自动化单测 / 契约测试 / 集成测试（mock 模型 provider、mock Supabase / MikroORM / 数据库连接、本地网络打桩）为主；RLS / Hook / RPC / pgmq / pg_cron / Storage 的 SQL 与权限校验在 Supabase 测试项目（非生产）执行 `supabase/tests/rls_*.sql` 等脚本，无真实连接时如实标注「待执行 + 步骤 + 人工签字」，不得声称已验证；所有测试数据只用合成或脱敏小样本。P0 项必须通过，P1 项按排期验收。

### AC-01 [P0] 本地链路零触网与原始讲义不出本机

**验收条件**：同步开关关闭或离线状态下，导入（既有夹具）、解析、结构建模与人工校正、结构感知切分、片段检查可完整执行；全程零网络请求、零模型调用（对网络层 / 模型适配层打桩断言调用次数为 0）；原始讲义文件本体、原始版面 / 坐标、解析临时文件只存在于本地工作区，不出现在仓库、日志、同步载荷与 Supabase Storage；工作区路径越界 / 路径穿越请求被拒。

**验证**：离线 / 关闭开关下运行本地链路测试并对 `fetch` / `net` / 模型适配层打桩断言零调用；扫描临时工作区外无讲义副本；构造 `../` 路径穿越入参断言拒绝；捕获日志断言不含夹具正文标记串；静态扫描 `apps/desktop` 无 Supabase / 模型 SDK 依赖。

### AC-02 [P0] 出域点唯一性与业务通路区分

**验收条件**：静态依赖边界与运行期出域桩共同证明全系统仅有两类数据出域——`EGRESS-SYNC`（仅主进程同步协调器在开关开启时经本机 BFF → HTTPS REST API → NestJS）与 `EGRESS-MODEL`（仅 `apps/api/src/model/**` 模型适配层调用 OpenCode Go 托管 API）；渲染进程不直连 NestJS / 任何 Supabase 服务 / 模型；Electron 主进程不直连 Supabase / 模型；BFF 只做转发、Supabase Auth 会话与 Realtime SSE，不直连 PostgreSQL / Storage / PostgREST、不做模型调用；运行时不向 LangSmith、Tavily、外部遥测 / 错误上报 / APM 等未登记第三方发起请求。

**验证**：`pnpm lint`（含 dependency-cruiser 边界检查）通过并覆盖禁止边；运行期对各入口打桩断言出域调用仅出现在预期组件与预期场景；代码审查确认无未登记外部网络调用；BFF 转发请求携带 Bearer Supabase JWT。

### AC-03 [P0] 同步开关默认关闭与首次开启明示

**验收条件**：全新安装后同步开关状态为关闭；关闭状态下同步协调器零同步请求、零 Storage 上传；本地导入 / 解析 / 校正 / 切分 / 片段检查照常可用；首次开启时界面明示上传内容清单与不上传清单（原始讲义文件本体、版面 / 坐标、解析临时文件、本地凭据与缓存等），用户取消则保持关闭、确认后才开启并持久化；渲染进程经受控 IPC 读取开关权威状态；关闭时问答 / 评测 / 报告入口禁用并提示「需开启同步并联网」，不发起请求。

**验证**：模拟首次启动与首次开启 / 取消 / 确认流程的状态测试；对网络层打桩断言关闭时零出域；断言 IPC 契约与开关持久化；界面断言禁用态与提示文案（可复现命令或截图，见 FOMA-33）。

### AC-04 [P0] 同步关闭不删除云端数据、绕过客户端不静默

**验收条件**：已有同步数据后关闭同步开关 → 云端已同步数据保持完整不变、本地不再发起任何新同步请求；关闭期间本地新变更只进入本地待同步队列；绕过客户端直接调用同步写接口且服务端同步接收关闭时返回统一错误封套 `{ error: AppError }` 与 `SYNC_DISABLED`（409），未认证时返回 `UNAUTHENTICATED`（401），均不写数据；同步开启但目标讲义版本未同步时问答返回 `HANDOUT_NOT_SYNCED`（409），不返回「讲义未覆盖」冒充业务降级（与 `REQ-M3-001` AC-04 / AC-05 一致）。

**验证**：关闭开关前后对比云端记录快照；打桩断言关闭时零请求；直接调用接口断言错误封套与错误码 / HTTP 状态；复用 `REQ-M3-001` AC-04 / AC-05 用例。

### AC-05 [P0] 同步载荷白名单与禁止字段拒绝

**验收条件**：按 Q-11 清单构造完整同步变更集（讲义元数据、结构树、规范化正文段落序列、文本片段与定位元数据、评测集版本 / 题项 / 金标证据 / 标注与裁决记录、配置快照、评测批次 / 结果 / 校验记录、问答记录、同步记录、索引任务元数据）可被契约校验与 `SyncModule` 接收；构造包含原始讲义文件字节 / Base64、原始版面坐标、解析临时文件、本地凭据、客户端上传向量、密钥字段或未知字段的载荷 → 契约校验拒绝并返回 `VALIDATION_ERROR`（400），云端不落库任何禁止字段；落库表、同步记录与业务 trace 中不存在禁止字段。

**验证**：契约单测覆盖合法完整样例与逐类禁止字段 / 未知字段样例；集成测试断言拒绝后无任何行写入；数据库字段扫描断言无禁止列 / 值。

### AC-06 [P0] 全量 / 增量 / 幂等

**验收条件**：首次同步以讲义版本整包上传，云端记录与变更集逐项一致；重复推送同一变更集（重试 / 重复请求）不产生重复行、计数不变、结果一致；人工校正或重切后重推 → 仅受影响对象变化，未受影响片段 `chunkId` 与云端记录保持不变；幂等键（讲义版本 + Chunk ID / 结构节点 ID；评测集版本 / 评测批次 / 配置快照按各自业务主键）在数据库有唯一约束并生效；每次同步写同步记录（批次、对象类型与数量、状态、时间）并返回回执。

**验证**：契约与集成测试构造整包 → 重复推送 → 修改一章重推三组用例，断言行数 / 内容 / `chunkId` / 同步记录；数据库约束单测。

### AC-07 [P0] 同步状态机、断点续传与失败处理

**验收条件**：同步状态机转换确定且可观测（建议取值：未同步 / 待同步 / 同步中 / 已同步 / 失败 / 已过期），同步状态经本地 IPC / 云端接口可读；模拟网络中断或服务端 5xx / 校验失败 → 状态为失败并记录 `ERROR_CODES` 错误码，错误信息不含原始错误文本、讲义正文、绝对路径或密钥；本地数据不被破坏；待同步队列持久化（重启进程后仍可续传）；重试 / 断点续传成功后状态为已同步且无重复、无丢失；同步记录留存失败与成功回执。

**验证**：故障注入测试（断开网络、mock 5xx、mock 校验失败、进程重启）断言状态、错误码、队列持久化、重试后一致性与日志脱敏；状态机转换表单测。

### AC-08 [P0] `SyncModule` 只落文本、`IndexModule` 唯一写索引

**验收条件**：`SyncModule` 接收后写入元数据 / 结构树 / 规范化正文段落序列 / 片段文本并置 `pendingIndex`，不接受客户端向量；索引任务入队与同步落库同事务（落库失败时队列无消息）；`IndexModule` 是索引列唯一写入方，写入 tsvector + 1024 维向量并记录 embedding 模型版本与分词器版本后置 `ready`；索引任务幂等（重复投递只处理一次）；索引任务失败不置 `ready`、可重试并记录错误码；在线问答与同步写入不产生 pgmq 消息；重切后旧片段不与新片段混合残留。

**验证**：集成测试（mock 模型 provider）断言事务一致性、`pendingIndex` → `ready` 状态、唯一写入方（代码审查 + 边界检查）、幂等、失败重试与重切替换；复用 `REQ-M3-001` 索引版本不一致返回 `INDEX_NOT_READY` 用例。

### AC-09 [P1] 云端已同步数据按范围撤回

**验收条件**：可对讲义版本 / 评测集版本 / 评测批次发起撤回，撤回前展示影响范围并需二次确认；确认后对应云端数据（含派生索引 / 向量 / 队列任务 / 导出产物按范围）被删除，其他 workspace 与未在范围内的数据不受影响；本地工作区数据保留；撤回写同步记录与审计记录；同步关闭本身不触发任何删除。

**验证**：集成测试构造两 workspace 两类数据，撤回其一后断言范围内外差异、本地保留、记录留痕；关闭同步用例断言云端无删除。

### AC-10 [P0] BFF 会话管理与 token 隔离

**验收条件**：登录、会话刷新、登出由 BFF 服务端经 `@supabase/ssr` / `supabase-js`（publishable key）完成；access token / refresh token 不下发到渲染进程页面脚本，不出现在 `localStorage` / `sessionStorage` / IndexedDB / 页面可读 cookie / DOM / 日志；BFF 转发业务请求携带有效 `Authorization: Bearer <Supabase JWT>`；登出后旧会话不可用；切换 workspace 清理内存态与本地缓存并刷新会话；Electron 主进程不保存 refresh 凭据；BFF 源码与构建产物不出现 secret key；渲染进程域不出现 Supabase 客户端 / Node 内置模块。

**验证**：BFF 单元 / 集成测试（mock Supabase Auth）断言会话读写位置与转发头；构建产物扫描与边界检查；页面存储断言与日志捕获断言；登出 / 切换 workspace 用例。

### AC-11 [P0] 全局 JWT 校验与未认证拒绝

**验收条件**：除白名单 `/health` 外，全部业务路由不带 / 带无效 / 带过期 JWT 调用均返回统一错误封套 `{ error: AppError }` 与 `UNAUTHENTICATED`（HTTP 401，`retryable=false`，带服务端生成的 `requestId`），不触发 DB / 模型调用、不落库；`@Public()` 装饰器仅出现在白名单路由且清单有书面理由；路由清单遍历测试无漏网路由。

**验证**：遍历注册路由的集成测试（无 token / 畸形 token / 过期 token）；静态扫描 `@Public()` 使用位置与白名单对照；断言 DB / 模型调用次数为 0。

### AC-12 [P0] 服务端只认 JWT、workspace 选择与越权拒绝

**验收条件**：请求体 / 查询参数 / 其他头中伪造的 `userId` / `workspaceId` / claims 被忽略或返回 `VALIDATION_ERROR`；单 workspace token 自动选中该 workspace；多 workspace token 经 `x-workspace-id`（必须 ∈ `workspace_ids`）或 `primary_workspace_id`（必须 ∈ `workspace_ids`）选定；`x-workspace-id` 不属于 claims、或 `workspace_ids` 缺失 / 为空 → `FORBIDDEN`（403，不暴露资源存在性）；请求上下文中的 RLS claims 的 `workspace_ids` 收敛为本次选中单 workspace；跨 workspace 访问他人资源返回 `FORBIDDEN`。

**验证**：接入层单测覆盖单 / 多 workspace、非法选择、伪造字段、缺失 claims 各用例；集成测试 workspace A 身份请求 workspace B 资源返回 `FORBIDDEN` 且零敏感数据返回。

### AC-13 [P0] Custom Access Token Hook 的 claims 来源与最小权限

**验收条件**：签发 JWT 的 `workspace_ids` / `primary_workspace_id` / `roles` 来自 `workspace_members` / `raw_app_meta_data`；在 `user_metadata` 伪造 `workspace_ids` / `roles` 不影响签发结果；hook 函数执行权限仅授予 `supabase_auth_admin`，`public` / `anon` / `authenticated` 被撤销（权限查询断言）；claims 不含密钥或敏感个人信息；成员被移除后重新签发 / 刷新得到的 token 不再含该 workspace，后续请求被拒；旧 token 最长在 access token 有效期内有效后失效；NestJS 每次请求实时校验 JWT，不长期缓存 claims。

**验证**：Supabase 测试项目执行 Hook 函数与权限查询 SQL（无真实连接时标注待执行 + 步骤 + 签字）；集成测试 mock 签发结果验证解析与 `FORBIDDEN`；成员移除用例。

### AC-14 [P0] RLS 全局生效

**验收条件**：全部租户表 `ENABLE ROW LEVEL SECURITY` 且存在按 workspace 校验的策略（无表豁免，豁免须 PR 书面理由）；无 claims 连接查询全部租户表均为 0 行；workspace A 身份读取 workspace B 行 0 行；A 身份写入 B 行被拒；append-only 表（如 `qa_record`、`validation_record`、`biz_trace`）UPDATE / DELETE 被拒；多 workspace claims 在请求上下文收敛为单 workspace 后仅可见选中 workspace 行；`supabase/tests/rls_*.sql` 脚本在测试 Supabase 项目执行通过（无真实连接时如实标注「待执行」+ 步骤 + 人工签字）。

**验证**：SQL 校验脚本执行（现有 `rls_qa_records.sql` 与后续各表脚本）；迁移静态检查遍历 `pg_class.relrowsecurity` 与 `pg_policies`；集成测试断言跨 workspace 读写结果。

### AC-15 [P0] RLS 陷阱防线与权限最小化

**验收条件**：视图均为 `security_invoker`；全部 RPC 为 `SECURITY INVOKER` + 固定 `search_path`，无未授权 `SECURITY DEFINER` 函数（如存在须固定 `search_path` + 撤销 `public` / `anon` + 人工复核记录）；`anon` 对租户表与 pgmq schema 无任何权限（访问被拒）；`authenticated` 仅最小必要权限；策略不含 `USING (true)` 或仅校验 `auth.uid()` 不校验 workspace；新增租户表迁移同 PR 附带 RLS + 策略 + 校验 SQL；`supabase/migrations/**`、RLS、Auth、密钥 / 环境变量 PR 标红并有人工复核签字记录。

**验证**：SQL 权限查询与 `pg_policies` / `pg_proc` 静态检查脚本；迁移 PR 清单核对；人工复核签字记录检查。

### AC-16 [P0] 请求级 RLS 上下文与显式 workspace 过滤

**验收条件**：捕获业务请求事务 SQL 断言包含 `SET LOCAL role authenticated` 与 `set_config('request.jwt.claims', <已验证 claims>, true)`，claims 只含已验证 JWT 载荷且 `workspace_ids` 收敛为选中单 workspace；仓储查询显式带 `workspace_id` 过滤条件；多 workspace token 同一请求内读不到他选 workspace 行；异常回滚后连接不残留 RLS 上下文；用户数据读写不得用 secret key / 高权限连接绕过 RLS。

**验证**：`pg-rls-transaction-runner` 单测与集成测试（mock 连接 + 真实 SQL 夹具）断言设置语句、过滤条件、回滚与连接释放；代码审查确认请求链路无绕过连接。

### AC-17 [P0] 服务层职责分离硬规则

**验收条件**：标注人提交自己题项的裁决、或同一人扮演裁决人 → 请求被拒（`FORBIDDEN` / `VALIDATION_ERROR`）且不落库；同一评测题项仅 1 个独立标注身份即提交完成 / 裁决 → 被拒；≥2 个独立标注身份 + 另一独立裁决人 → 通过；该规则由服务层校验，RLS 策略不包含标注人身份判断（SQL 审查）。

**验证**：服务层单测与集成测试覆盖违规与合法用例；数据库策略审查确认不承载该规则。

### AC-18 [P0] 密钥边界与仓库卫生

**验收条件**：全仓（源码、测试、fixture、seed、文档、日志、错误响应、trace、`apps/web` 构建产物、`.env.example`）不包含真实密钥 / 连接串 / JWT / 未脱敏样本；`.env.example` 只有变量名与占位值 / 说明；`.env` / `.env.*` 被 `.gitignore` 忽略且不入库；CI 与单测不依赖真实密钥；`SUPABASE_SECRET_KEY`、`DATABASE_URL`、模型 API Key 不出现在渲染进程、BFF、preload、Electron 主进程、`packages/contracts`、`packages/deterministic`、`eval/` 与本地工作区。

**验证**：仓库扫描与构建产物扫描（正则 / secret scanner）；静态检查环境变量读取位置；测试断言配置读取来源；CI 日志检查。

### AC-19 [P0] 模型 Key 阶段注入与 mock / stub

**验收条件**：默认开发 / CI / 单测配置不配置模型 API Key，测试运行期对真实出网打桩断言 0 次真实模型调用；mock 模式不要求模型 Key 且可运行；real 模式缺 `OPENCODE_GO_API_KEY` 时启动失败并指出变量名（不打印值）；注入运行时 Key 后仅模型适配层读取；`x-opencode-session`、自定义非通用 User-Agent、`Authorization` 等请求头只在适配器内构造，不进日志 / trace / 错误响应 / fixture；轮换 Key 仅需更新运行环境或 Vault，无需改代码。

**验证**：配置校验单测（mock / real / 缺 Key / 缺 Base URL）；网络打桩断言零真实出网；模型请求头捕获测试复用 `REQ-M3-001` AC-37 / AC-38；日志与 trace 捕获断言。

### AC-20 [P0] 系统凭据库与本地凭据边界

**验收条件**：系统凭据库仅存本地凭据（如有）并经主进程凭据适配器访问；Electron 主进程不保存 Supabase Auth refresh 凭据；凭据适配器读写清单不含 Supabase secret key 与模型 API Key；受控 IPC 返回值不含任何凭据；渲染进程无法读取系统凭据库与密钥。

**验证**：凭据适配器单测（mock OS 凭据库）与 IPC 契约测试断言返回值字段；代码审查确认凭据清单。

### AC-21 [P0] 运行日志脱敏

**验收条件**：成功、业务降级（未覆盖 / 删引用）、模型异常、校验失败、未认证、未预期内部错误各路径的捕获日志（NestJS、BFF、主进程、渲染端 `console`）只含白名单元数据（`requestId`、`userId`、`route`、`status`、`latency`、`errorCode` 等）；不含夹具中嵌入的哨兵串（问题 / 答案 / 引用原文 / 片段原文 / 提示词 / 模型原始响应 / `Authorization` / JWT / API Key / 连接串 / 绝对本地路径 / 栈）；校验失败日志只记引用编号或哈希；前端错误边界只展示错误码与友好文案。

**验证**：在各路径夹具中嵌入唯一哨兵串，捕获全部日志通道断言哨兵不出现；错误响应与日志字段白名单单测；代码审查访问日志拦截器覆盖。

### AC-22 [P0] 统一错误封套与原始错误隔离

**验收条件**：所有 HTTP 错误响应通过 `errorEnvelopeSchema` strict 校验，含 `code`、`message`、`retryable` 与服务端生成的 `requestId`；错误码来自 `ERROR_CODES` 且 HTTP 状态与映射表一致；模拟 DB 抛出含连接串 / 表名的原始错误、模型返回原始上游响应体 → 客户端响应只出现归一错误码（如 `INTERNAL_ERROR` / `MODEL_UNAVAILABLE` 等），不含原始文本、栈、表名、路径或密钥；`detail` 只含分类码 / 字段路径 / 缺失清单，不含值；BFF 与桌面受控 IPC / 适配层把未知错误码归一为 `UNKNOWN_ERROR` 或契约错误码。

**验证**：统一异常过滤器单测与集成测试（注入原始异常夹具并断言响应不含哨兵串）；契约 schema 校验测试；BFF / IPC 错误透传测试。

### AC-23 [P0] 健康检查不泄密、不触达

**验收条件**：`/health` 无需 JWT 可访问，响应只含组件名 + `ok` / `degraded`（或当前契约 `{ status, service }`）；不触发真实模型调用、不访问数据库 / 外部网络（打桩断言 0 次）；响应不含密钥、连接串、模型供应商配置或环境变量值；客户端同步开关状态读取自本地 IPC，云端 `/health` 不可用时开关仍可读取。

**验证**：健康检查单测（打桩断言）与响应快照检查；IPC 读取开关测试。

### AC-24 [P0] 业务 trace 内容边界与日志分离

**验收条件**：成功、业务降级与失败路径均写业务 trace（`biz_trace`），含 `requestId`、`workspaceId`、`qaRecordId`（可空）、`handoutVersionId`（可空）、`configSnapshotId`（可空）、`errorCode`（可取 `ERROR_CODES` 或空）、`durationMs`、脱敏 `payload`（及 `REQ-M3-001` F-27 规定字段）；失败路径只记 `requestId` / 阶段 / `errorCode` / `durationMs` / 脱敏 `payload`；trace 不含问题 / 答案 / 引用原文 / 提示词 / 模型原始响应全文 / 密钥 / JWT / 连接串 / 绝对路径；trace 只入 Supabase 不写入日志文件；RLS 下跨 workspace 不可读、无 claims 读不到。

**验证**：在四类 `outcome` 与模型异常 / 预检失败路径捕获 trace 行与日志文件，断言字段与哨兵串；RLS 校验 SQL 复用 `rls_qa_records.sql` 用例。

### AC-25 [P0] RPC 边界

**验收条件**：全部 RPC 均为 `SECURITY INVOKER` + 固定 `search_path`，执行权限不在 `public` / `anon`；现有与新增 RPC 只做候选召回（`match_chunks_vector` / `match_chunks_fts`）与 sum / count 聚合；SQL 内无 RRF、重排打分、指标统计或定位校验实现（确定性实现仅在 `@handout/deterministic`）；仅服务端调用，不经 PostgREST / Data API 暴露；新增 RPC 有架构师 / 服务端复核记录并在文档登记。

**验证**：`pg_proc` / 权限静态检查脚本；RPC 定义代码审查；边界检查确认 RPC 调用只在 `apps/api` 服务端。

### AC-26 [P0] Storage 隐私边界

**验收条件**：Storage 桶为私有桶，对象路径按 workspace 前缀划分并配置 Storage RLS；仅 `ReportModule` 服务端写入，无通用上传接口；跨 workspace 读写被拒；签名 URL 短时有效、过期后不可访问；含引文的导出产物在上传前已由服务端脱敏（夹具检查）；不存在上传原始讲义文件本体、原始版面 / 坐标、解析临时文件或片段原文的代码路径，相关载荷被拒；同步开关关闭时零上传请求；无公共桶与永久公开 URL。

**验证**：Storage 集成测试（mock 或测试项目）覆盖私有访问、跨 workspace 拒绝、签名 URL 过期、脱敏夹具；代码审查上传路径白名单；关闭同步上传打桩断言零调用。

### AC-27 [P0] Realtime 边界与降级

**验收条件**：仅使用私有频道，推送载荷只含计数 / 状态字段（`batchId`、`state`、`processed/total`、`syncState` 等），断言不含问题、答案、讲义原文、引用原文；`realtime.messages` RLS 按 workspace + topic 隔离（跨 workspace 订阅收不到）；仅 BFF 服务端以用户 JWT 订阅并转 SSE 给界面；Realtime 不可用时降级轮询 / 手动刷新且核心查询仍可用；不用于问答流式输出。

**验证**：载荷契约测试、RLS 校验 SQL、BFF SSE 转发测试、Realtime 断开降级测试。

### AC-28 [P0] pgmq 边界

**验收条件**：pgmq 相关 schema 对 `anon` / `authenticated` 无权限；仅 NestJS（`ExperimentModule` / `IndexModule`）消费队列；评测批次记录 / 索引任务与入队在同一事务（事务回滚时无队列消息残留）；幂等键 `(batch_id, item_id)` / 索引任务幂等键保证重复投递只处理一次；在线问答与同步写入不产生队列消息；队列 SQL / 函数本身不做模型调用（模型调用只发生在 NestJS 模型适配层）。

**验证**：权限查询 SQL；事务回滚测试；重复投递幂等测试；队列消息产生路径断言（在线问答 / 同步写入为 0 条）；SQL 审查无模型 / 外部 HTTP 调用。

### AC-29 [P0] pg_cron 边界

**验收条件**：pg_cron 任务清单仅包含库内定时维护（过期业务 trace / 导出产物 / 幂等键清理、超时 `pendingIndex` 扫描、汇总刷新等）；任务定义不含外部 HTTP 调用、不含模型调用、不隐式触发评测批次；清理任务按保留期删除过期数据且保留未过期数据；定时维护失败不影响在线问答与同步请求。

**验证**：任务定义 SQL 审查与清单对照；测试项目执行清理任务断言过期删除 / 未过期保留；故障注入断言在线链路不受影响。

### AC-30 [P0] 不采用 Edge Functions、不暴露 PostgREST / Data API

**验收条件**：仓库与部署配置无 Edge Functions 业务实现；渲染进程、BFF、Electron 主进程代码不引用 PostgREST / Data API；业务表不经 Data API 开放（测试项目以 publishable key 直连 Data API 查询租户表不返回业务数据或被禁用）；服务端数据访问仅经 `apps/api`（MikroORM / 受限 RPC / Storage / pgmq / Vault）。

**验证**：代码与依赖扫描；测试项目 Data API 探测（无真实连接时标注待执行 + 步骤 + 签字）；代码审查数据访问入口。

### AC-31 [P0] `.env.example` 与变量登记

**验收条件**：仓库根存在 `.env.example`，列出变量名 + 占位值 / 说明（无真实值），至少覆盖 `SUPABASE_URL`、`SUPABASE_PUBLISHABLE_KEY`、`SUPABASE_SECRET_KEY`、`DATABASE_URL`、`OPENCODE_GO_API_KEY`、`OPENCODE_GO_BASE_URL`、`PORT`、非敏感 `NEXT_PUBLIC_*` 占位与已登记的模型可选覆盖变量；与 `docs/conventions.md` §7 变量表一致；新增环境变量在 `.env.example` 与 `docs/conventions.md` §7 同 PR 登记；`.env` / `.env.*` 不入库。

**验证**：文件存在性与内容审查（占位值模式检查）；PR 清单核对；`git check-ignore` 断言 `.env` 被忽略。

### AC-32 [P0] 启动期配置 Zod 校验

**验收条件**：启动期配置 schema 位于 `@handout/contracts`（环境无关、不导出密钥值）；`apps/api`、`apps/desktop` 主进程与 BFF 服务端在启动时读取并校验配置：合法配置正常启动；缺必需变量、非法 URL、非数字 / 越界 `PORT`、非法枚举、未知字段 → 启动失败，错误信息只列变量名 / 字段路径与原因（不回显值）；mock 模式不要求模型 Key；real 模式缺 Key 启动失败；校验失败不监听端口 / 不创建窗口；单测覆盖合法 / 缺失 / 非法 / 未知字段用例。

**验证**：`packages/contracts` schema 单测 + 各端启动校验单测（`process.env` 夹具）；断言错误信息不含哨兵密钥值；启动失败时端口 / 窗口断言。

### AC-33 [P0] 迁移与 RLS 交付规范

**验收条件**：新增迁移按 `<YYYYMMDDHHMMSS>_<snake_case>.sql` 命名、一次变更一文件、只前进不回改（已合入迁移文件无修改）；每个租户表迁移同 PR 含 `ENABLE RLS` + 策略 + 索引（如需要）与 `supabase/tests/rls_*.sql` 校验脚本；无真实 Supabase 连接时校验 SQL 标注「待执行 + 执行步骤 + 人工签字」，PR 不声称已验证；迁移 / RLS / 鉴权 / 密钥 / 环境变量 PR 标红并完成人工复核签字；破坏性变更写明回滚 / 前向修复方式。

**验证**：`git diff` 检查历史迁移未被修改；PR 模板与审查摘要核对高风险勾选与签字记录；迁移文件内容清单检查。

### AC-34 [P0] 测试隔离与合成数据

**验收条件**：`pnpm test` 断言无真实网络出网、无真实数据库连接、无真实模型调用、无真实密钥依赖；Supabase / MikroORM / 模型 provider 均 mock / stub；fixture / seed / 评测样例仅合成或脱敏小样本；仓库、`eval/`、日志、截图不含真实讲义原文、学生数据、个人信息与密钥；测试未被跳过 / 禁用或删除断言。

**验证**：网络与 DB 客户端打桩断言；全仓敏感数据 / 密钥扫描；测试报告检查无 skip 新增；`pnpm test` 通过。

### AC-35 [P0] 跨模块统一接入与边界检查

**验收条件**：全部业务路由受全局 JWT 守卫覆盖（无未说明的 `@Public`）、统一异常过滤器输出统一错误封套、日志脱敏拦截器与请求上下文覆盖所有 HTTP 请求；新租户表 / 新出域点 / 新外部服务 / 新环境变量有登记与复核；`pnpm lint`（含 dependency-cruiser 边界检查）通过并拦截禁止边（渲染端 ↔ BFF 互相 import、渲染端使用 Node 内置或 `@supabase/*`、`apps/web` 任何位置出现 `electron` 与模型 SDK、`apps/desktop` 直连任何 Supabase 服务或模型 SDK、模型 SDK 出现在 `apps/api/src/model/**` 之外、`@supabase/supabase-js` / `@mikro-orm/*` / `pg` 出现在 `apps/api/src/database/**` 与 `src/access/**` 之外、`next` / `react` / `electron` / `@supabase/ssr` 出现在 `apps/api` 任何位置、`packages/* → apps/*`、`apps/web → @handout/deterministic` 等）。

**验证**：路由遍历测试与 `@Public` 清单；依赖边界 lint 结果；登记表 / 需求文档核对；`pnpm lint` 通过。

### AC-36 [P1] workspace 成员与邀请

**验收条件**：workspace 成员可查看成员列表、发起邀请；受邀人接受邀请后成为成员，其新签发 token 的 `workspace_ids` 包含该 workspace 并可正常访问；成员被移除后其重新签发 / 刷新的 token 不再包含该 workspace，后续请求返回 `FORBIDDEN`；非成员无法查看成员或发起邀请；成员变更写入审计记录；无管理员后台 / 多租户组织管理入口。

**验证**：成员与邀请服务层单测 / 集成测试（mock Supabase Auth 签发结果）；移除成员后访问用例；审计记录查询。

### AC-37 [P1] 保留期、清理与审计

**验收条件**：业务 trace、导出产物、幂等键等保留期可配置并文档化；pg_cron 按保留期清理过期数据（过期删除、未过期保留）；敏感操作（成员变更、云端数据撤回、密钥轮换）写审计记录并受 RLS 约束、可按 workspace 查询；审计记录不含讲义正文、问题 / 答案 / 引用原文与密钥。

**验证**：保留期配置与清理任务测试（边界时间夹具）；审计记录写入与 RLS 查询测试；内容哨兵串断言。

---

## 5. 非目标（本期不做）

1. **部署 / CD / 自动化上线**：不做部署流水线与生产发布；Supabase CLI 仅用于本地开发栈、迁移生成与类型生成，不做 `db push` 类自动上线 / CD；不做域名、证书、监控告警平台建设。
2. **原始讲义上传云端**：即使开启同步也不上传原始讲义文件本体、原始版面 / 坐标、解析临时文件；不提供原文件可选上传能力。
3. **Edge Functions 承载业务**：本期不采用 Supabase Edge Functions；不向前端暴露 PostgREST / Data API。
4. **管理员后台与多租户组织管理**：不设管理员后台；不做组织 / 租户层级管理、计费、配额后台；默认一用户一 workspace。
5. **自建身份系统与高级身份能力**：不自研 IdP / Bearer JWT / 密码托管的旧方案；不做 SSO、SCIM、MFA 自研、细粒度 RBAC 权限矩阵（统一身份 + workspace 隔离 + 最小职责分离硬规则；角色只作职责标签）。
6. **本地检索兜底 / 离线问答**：同步关闭或离线时索引构建、检索问答、评测批次、报告生成不可用并提示「需开启同步并联网」（R3）；不做本地向量库或离线模型兜底。
7. **运行时第三方接入**：不接入 LangSmith、Tavily、外部 APM / 遥测 / 错误上报等第三方运行时服务（模型调用只走向项目配置的 OpenCode Go 托管 API）。
8. **自研密钥托管（KMS / HSM）与字段级 / 端到端加密**：依赖 Supabase Vault、系统凭据库与运行时环境变量；不做自建 KMS / HSM；不做字段级加密或应用层加解密体系（原始讲义留本地即满足约束）。
9. **合规认证与采购性安全评估**：不做等保 / ISO / 个人信息保护合规认证、不采购渗透测试；可做基础安全检查与依赖扫描，但不作为本期交付。
10. **通用文件上传与公共资源托管**：不做通用上传接口、公共桶、CDN 或永久公开 URL 分享。
11. **多区域容灾与备份恢复演练**：不做自建备份 / 容灾体系（Supabase 托管备份能力与运维另议）。
12. **问答流式输出、多轮会话**：沿用 `REQ-M3-001` 非目标；Realtime 不承载问答流式输出。
13. **扫描版 PDF OCR、手写批注、图片公式识别、学生端、移动端**：沿用项目整体非目标。
14. **生产真实密钥配置与真实评测执行**：模型 API Key 只在真实联调 / 真实评测阶段由负责人私密注入；本期不把真实 key 纳入仓库、CI 或自动化流程。

---

## 6. 优先级（P0/P1/P2）与待确认项

### 6.1 优先级

**P0（本期必须交付，验收阻塞项）**

- 本地边界与出域点：F-01、F-02、F-03
- 按需同步与索引触发：F-04、F-05、F-06、F-07、F-08
- 身份认证、claims 与隔离：F-10、F-11、F-12、F-13、F-14
- RLS 与数据库访问：F-15、F-16、F-17、F-18
- 密钥与凭据：F-19、F-20、F-22
- 日志、错误与健康检查：F-23、F-24、F-25、F-26
- Supabase 服务边界：F-27、F-28、F-29、F-30、F-31、F-32
- 工程落地与横切接入：F-33、F-34、F-35、F-36、F-37

**P1（本期建议交付，可与 P0 同批计划，不阻塞核心闭环验收）**

- F-09 云端已同步数据按范围撤回（DD-28，见 §6.4 Q-01）
- F-21 密钥轮换、扫描与泄漏处置
- F-38 workspace 成员与邀请
- F-39 保留期、清理与审计

**P2（后续阶段或另立需求，本期不做）**

- 多 workspace 管理体验与切换界面（前端交互，后续与 FOMA-33 对齐）
- 审计查询 / 导出界面与审计报表
- 身份能力扩展（SSO / MFA / 企业目录，基于 Supabase 托管能力另立需求）
- 密钥托管升级（云 KMS / HSM）、字段级加密
- 跨区域容灾与备份恢复演练

验收标准覆盖：AC-01～AC-35 覆盖 P0 功能；AC-09、AC-36、AC-37 覆盖 P1（F-09、F-38、F-39）；F-21 的轮换 / 扫描 / 应急由 AC-18、AC-19 的密钥卫生与阶段注入基线 + P1 扫描门禁共同验收（扫描门禁随 P1 落地）。

### 6.2 依赖

- **上游模块**：模块 1 本地工作区与解析（原始讲义落位与路径边界）；模块 2 切分（`REQ-M2-001` 稳定编号 / 页码 / 字符区间，供同步载荷）；模块 3 RAG 问答（`REQ-M3-001` 接入层守卫、模型适配层、问答 / 校验 / 业务 trace 记录与统一错误码，作为本需求横切基线的起点）；模块 4 评测（pgmq 评测批次、`EvaluationModule` 队列消费）；模块 5 报告（Storage 导出上传与脱敏、Realtime 进度）；模块 6 数据集与配置（评测集版本 / 配置快照同步载荷、标注与裁决硬规则）；前端页面（FOMA-33：登录 / 登出 / 同步开关 / BFF 会话与转发 / 受控 IPC 读取开关 / 降级提示）。
- **外部与平台**：Supabase 云项目（FOMA-28 已创建；Auth + Custom Access Token Hook + Vault + Storage + Realtime + pgmq + pg_cron + Advisors）、OpenCode Go 托管 API（真实阶段注入 Key）。
- **契约与工程**：`@handout/contracts`（同步载荷 schema、启动期配置 schema、错误码 / 错误封套、业务 trace 等）；`apps/api/src/access/`、`apps/api/src/database/`、`supabase/migrations/`、`supabase/tests/`；`.env.example`（与运维对齐落位）、`docs/conventions.md` §7（代码库管理员维护）、`docs/review-checklist.md`（文档与论文维护，审查口径已含密钥 / 日志 / RLS 清单）。
- **真实联调窗口**：RLS / Custom Access Token Hook / Storage / Realtime / pgmq / pg_cron 的最终验证依赖 Supabase 测试项目执行脚本与受控联调（见 §6.4 Q-04）。

### 6.3 风险与应对

- **R-01 同步协议跨端漂移（主进程同步协调器 / BFF 转发 / NestJS `SyncModule`）**：契约 schema 进 `@handout/contracts` 单一来源，三端共用；OpenSpec 设计先定稿载荷字段与幂等键；契约测试覆盖合法 / 禁止字段；同步改动走高风险契约复核。
- **R-02 RLS 配置错误或策略绕过**：高风险人工复核签字 + `supabase/tests/rls_*.sql` 校验脚本（无 claims 0 行、跨 workspace 0 行、写拒绝、append-only 拒绝、跨 workspace 关联拒绝）+ `security_invoker` / `SECURITY INVOKER` / GRANT 静态检查 + 多 workspace 收敛到单 workspace 的事务测试。
- **R-03 Custom Access Token Hook 来源被污染或权限过宽**：claims 只从 `workspace_members` / `raw_app_meta_data` 读取；测试在 `user_metadata` 伪造无效；hook 仅授权 `supabase_auth_admin` 的权限断言；成员移除后刷新 / 吊销用例。
- **R-04 密钥泄漏（日志 / 错误 / 前端产物 / 仓库）**：统一脱敏拦截器 + 统一错误封套归一原始错误 + 哨兵串日志断言 + 构建产物扫描 + 模型 Key 阶段注入 mock / stub + P1 密钥扫描门禁。
- **R-05 同步关闭语义被误实现（关闭仍出网或关闭即删云端）**：AC-01 / AC-03 / AC-04 回归用例 + 网络打桩零调用断言 + 关闭前后云端快照对比 + 首次开启明示清单测试。
- **R-06 现有实现基线（FOMA-32 接入层 / `qa_record` 迁移 / RLS runner / `model-config.ts` 环境变量读取）与启动期统一配置校验不一致、产生返工**：OpenSpec 计划阶段先盘点既有接入层并增量补齐（不重写已符合口径部分）；`apps/api/src/config/` 接入统一 schema 时兼容既有变量名（`SUPABASE_URL`、`SUPABASE_PUBLISHABLE_KEY`、`DATABASE_URL`、`OPENCODE_GO_API_KEY`、`OPENCODE_GO_BASE_URL` 等），别名与废弃策略由 OpenSpec 写明。
- **R-07 Supabase 真实服务（RLS / Hook / Storage / Realtime / pgmq / pg_cron）无法在 PR CI 验证**：SQL / RLS 脚本以「待执行 + 步骤 + 人工签字」交付，单测 mock / stub；安排阶段 3 受控联调并在测试项目留执行证据；不得以「无真实连接」为由声称已验证。
- **R-08 与并行需求（模块 4 / 5 / 6 / 前端 FOMA-33）边界重叠**：本需求只定横切规则与基础设施；业务细节引用各模块需求；OpenSpec 计划阶段由架构师对齐「待同步 / ready 校验与错误码归谁」「导出脱敏归模块 5 业务、Storage 边界归模块 7」「pgmq 基础设施归模块 7、批次调度语义归模块 4」等接口。
- **R-09 `.env.example` 与 `docs/conventions.md` §7 分属运维 / 代码库管理员，跨 owner 协作**：计划阶段先与运维 / 代码库管理员对齐落位与同步流程（issue / PR 评论），需求与计划不直接改他人归属目录；变量名最终以 `.env.example` 与运维定稿为准。
- **R-10 前端 / 主进程 / BFF 多层日志口径不一致**：统一白名单字段与脱敏工具约定，测试在各端夹具嵌入哨兵串并统一断言；审查清单覆盖。

### 6.4 待确认项（不阻塞 P0 定稿）

1. **Q-01 云端已同步数据按范围撤回（F-09 / AC-09，DD-28）**：产品建议本期以 P1 提供「按讲义版本 / 评测集版本 / 评测批次手动撤回并二次确认」；默认行为保持「同步关闭不删除云端数据」；撤回范围是否包含派生索引 / 向量 / 队列任务 / 导出产物、是否需要在撤回后保留同步记录，提请首领 / 项目负责人确认；不阻塞 P0 定稿。
2. **Q-02 保留期默认值（F-39 / F-31 / AC-37，DD-20）**：业务 trace、导出产物、幂等键的默认保留期在 DD-20 留详细设计；产品建议由 OpenSpec / 架构师在计划阶段给出可配置默认值（如 trace 90 天、导出产物 30 天、幂等键 30 天），如负责人有合规要求可覆盖；不阻塞 P0 定稿。
3. **Q-03 workspace 成员与邀请（F-38 / AC-36）是否阶段 3 交付**：产品建议排 P1（单用户默认一 workspace 的 P0 闭环不依赖邀请流程）；若阶段 3 需要多人共享评测协作，再提前排期；提请首领确认；不阻塞 P0 定稿。
4. **Q-04 真实 Supabase 项目受控联调窗口**：RLS / Hook / Storage / Realtime / pgmq / pg_cron 的最终验证需在阶段 3 安排一次受控联调（测试项目执行 `supabase/tests/rls_*.sql` 等脚本并留存证据，涉及服务端与数据 / 测试与质量 / 客户端开发）；提请首领排期，不阻塞需求定稿。

> 说明：同步对象清单、同步开关语义、出域点、Auth / Hook / JWT 校验 / RLS 规则、密钥与日志边界、Supabase 服务边界、`.env.example` 与启动期配置校验、迁移与测试规范均已在 `docs/architecture/`、`REQ-M2-001`、`REQ-M3-001` 与本文件中锁定为可测口径，不再作为待确认项；同步状态枚举取值、同步载荷字段级命名、Hook claims 字段、启动期配置 schema 字段清单、RPC / Storage / pgmq / pg_cron 详细设计、保留期默认值等属 OpenSpec / 架构师在计划阶段细化并回写 `@handout/contracts` 的事项。

---

## 附：需求追溯

- 项目描述核心模块 7（原始讲义与解析中间结果保存在本地工作区，按需同步 Supabase（可关闭）；Supabase RLS + 请求级身份校验；密钥存系统凭据库或 Supabase Vault；日志脱敏；工程落地 `.env.example`、启动期配置 Zod 校验、Supabase migrations / RLS / RPC / pgmq + pg_cron / Storage / Realtime）→ F-01、F-04～F-08、F-10～F-20、F-23～F-34；AC-01～AC-08、AC-10～AC-16、AC-18～AC-35。
- 项目描述关键约束（确定性环节与模型环节分离；密钥不进代码与日志；原始讲义不上云；日志脱敏）→ F-02、F-03、F-19、F-20、F-23、F-24、F-26、F-27、F-37；AC-02、AC-18～AC-25、AC-35。
- `decisions.md` Q-01（离线 / 同步关闭边界）、Q-27（同步开关语义与第二出域点）、Q-11（同步对象范围）→ F-01～F-06；AC-01～AC-06。
- `decisions.md` Q-08（RLS 生效方式）、Q-09（客户端云端访问与鉴权）、Q-17（角色与隔离粒度）→ F-10～F-17；AC-10～AC-17。
- `decisions.md` Q-21 / Q-22 / Q-23 / Q-25（客户端承载 / 解析归属 / 可观测 / 批次前校验）→ F-01、F-02、F-23～F-26；AC-01、AC-02、AC-21～AC-24。
- `decisions.md` Q-29（Supabase 服务采用范围与边界）、Q-31（模型来源与模型凭据）→ F-19、F-20、F-27～F-32；AC-18～AC-20、AC-25～AC-30。
- `deferred-design.md` DD-04 / DD-19 / DD-20 / DD-21 / DD-22 / DD-25 / DD-26 / DD-27 / DD-28 / DD-29 / DD-32 → F-04～F-09、F-10～F-18、F-23～F-39；AC-03～AC-09、AC-10～AC-17、AC-21～AC-37。
- `tech-stack-architecture.md` §4.1–§4.4（边界、同步对象、确定性分界、Supabase 服务清单）、§6 可验证不变量 → F-01～F-03、F-15～F-32；AC-01、AC-02、AC-14～AC-16、AC-25～AC-30、AC-35。
- `business-architecture.md` 支撑能力「隐私与同步保护」与业务规则 3 → F-01、F-04、F-19、F-23；AC-01、AC-03、AC-18、AC-21。
- `docs/conventions.md` §2–§8（包边界、环境变量与配置约定、隐私与出域、本地开发约定）→ F-19、F-33、F-34、F-37；AC-18、AC-31、AC-32、AC-35。
- `REQ-M3-001`（模块 3 统一契约、接入口径、业务 trace 与隐私基线）→ F-11、F-15、F-18、F-23～F-26；AC-11、AC-12、AC-16、AC-21～AC-24（复用 AC-01 / AC-02 / AC-04 / AC-05 / AC-28 / AC-31 / AC-37 / AC-38 口径）。
- 现状基线（FOMA-32 PR #29 / #39 与 FOMA-30 等已合入实现：`apps/api/src/access/*`、`pg-rls-transaction-runner.ts`、`20270102000000_qa_records.sql`、`rls_qa_records.sql`、Electron 安全基线）→ F-11、F-15～F-18、F-24、F-25、F-33、F-34、F-35。

## 交接说明

- 本需求定稿（`REQ-M7-001`）交 OpenSpec 负责人进入「计划中」编写变更计划（proposal / specs / design / tasks）；计划须引用本文件 F-01～F-39 与 AC-01～AC-37，以及 `REQ-M2-001`、`REQ-M3-001` 与 `docs/architecture/` 的 Q / DD 编号，不重新发明约束。
- OpenSpec 计划阶段需先盘点现有基线（接入层守卫 / 异常过滤器 / 日志拦截器 / RLS 事务运行器 / `qa_records` 迁移与校验 SQL / `model-config.ts` 环境变量读取 / 桌面安全基线），按「增量补齐、不重写已符合口径部分」产出任务拆分；同步、Hook、Storage、Realtime、pgmq、pg_cron、`.env.example` 与启动期配置校验为新增项。
- 需求变更由产品经理评估影响并更新本文件与验收标准，同步首领、OpenSpec 负责人、测试与质量、文档与论文。
