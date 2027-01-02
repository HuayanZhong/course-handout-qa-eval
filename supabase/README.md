# supabase/（数据层迁移与校验）

归属：服务端与数据。本目录只放 SQL 迁移与校验脚本，不存放真实讲义、学生数据或密钥。

## 目录（按 `docs/conventions.md` §4.7 / `docs/code-map.md` §2.7）

| 路径                                           | 内容                                                                    | 状态               |
| ---------------------------------------------- | ----------------------------------------------------------------------- | ------------------ |
| `migrations/<YYYYMMDDHHMMSS>_<snake_case>.sql` | 表结构 + RLS 策略 + 索引 + 授权 + 触发器同 PR；时间戳命名、只前进不回改 | 已落地（见下表）   |
| `tests/rls_*.sql`                              | RLS / 权限 / 约束校验 SQL（合成数据；事务包裹并 `ROLLBACK`）            | 待执行（见下）     |
| `seed.sql`                                     | 仅合成 / 脱敏小样本                                                     | 待服务端与数据补充 |

### 迁移清单（只前进，不回改）

| 文件                                             | 内容                                                                                                                                                                                                                                                |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20270102000000_qa_records.sql`                  | 问答记录 / 在线校验记录 / 业务 trace 三表 + RLS + `current_workspace_ids()`（FOMA-32）                                                                                                                                                              |
| `20270102010000_workspace_members_auth_hook.sql` | `workspace` / `workspace_members` + RLS + 默认工作区触发器 + `custom_access_token_hook`                                                                                                                                                             |
| `20270102020000_sync_index_tables.sql`           | `handout` / `handout_version` / `structure_node` / `normalized_paragraph` / `chunk` / `sync_record` / `idempotency_key` + RLS + 方案 B 角色 / 触发器 / 索引；`index_status` 唯一规范名、partial unique（`where is_active`）、`sync_record` 一批一行 |
| `20270102025000_retrieval_rpc.sql`               | 检索候选召回 RPC `match_chunks_fts` / `match_chunks_vector`（A-3；SECURITY INVOKER + 固定 `search_path`，过滤 `index_status='ready'` 与 `is_active`）                                                                                               |
| `20270102030000_queue_cron.sql`                  | pgmq `index_rebuild` + `maintenance_policy`（90/30/30）+ 维护函数 + pg_cron 任务                                                                                                                                                                    |
| `20270102040000_storage_realtime_policies.sql`   | 私有桶 `report-exports` + `storage.objects` 策略 + `realtime.messages` 策略                                                                                                                                                                         |

### 校验脚本（状态：待执行）

本地 / CI 无真实 Supabase 连接，全部校验脚本状态为「**待执行**」；真实执行证据在 **T15 受控联调**（Supabase 测试项目，非生产）补录并在 PR / 验收记录留「日期 + 执行人 + 人工签字」。**不得在 PR 中声称已在真实库运行。**

| 脚本                              | 覆盖                                                                                                                                                                                                             | 执行依赖迁移                                     |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `tests/rls_qa_records.sql`        | 问答三表 RLS / append-only / 复合外键（FOMA-32）                                                                                                                                                                 | `20270102000000_qa_records.sql`                  |
| `tests/rls_workspace_members.sql` | workspace / workspace_members RLS、默认工作区触发器、Custom Access Token Hook 行为与权限                                                                                                                         | `…_qa_records` → `…_workspace_members_auth_hook` |
| `tests/rls_sync_tables.sql`       | 同步 / 索引表 RLS、复合外键、append-only、`page_spans` / 版面坐标校验、`authenticated` 索引列与 INSERT 伪造禁写（A-6）、partial unique 重切替换（A-7）、`handout_indexer` 策略 / 触发器 / `has_column_privilege` | 上述 + `…_sync_index_tables`                     |
| `tests/rls_retrieval_rpc.sql`     | 检索 RPC 属性 / 权限、FTS `ts_rank` 与排序 / 截断 / 空查询防御、向量 cosine 评分 / 阈值 / 排序、`ready + is_active` 与同等 workspace 过滤、跨 workspace 0 行（A-3）                                              | 上述 + `…_retrieval_rpc`                         |
| `tests/rls_pgmq_cron.sql`         | pgmq 权限与消息、`maintenance_policy`、清理边界、超时 `pendingIndex` 扫描、维护函数断言、cron 任务清单                                                                                                           | 上述 + `…_queue_cron`                            |
| `tests/rls_storage_realtime.sql`  | `report-exports` 私有桶、对象路径解析、storage.objects / realtime.messages 策略与权限                                                                                                                            | 上述 + `…_storage_realtime_policies`             |

执行步骤（T15，测试项目）：

1. `supabase db push` 或 `supabase migration up` 按时间戳顺序应用迁移；
2. `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_<name>.sql`（脚本以 `BEGIN` 包裹、末尾 `ROLLBACK`，不残留合成数据）；
3. 记录每份脚本的执行结果到验收记录，并由服务端与数据 / 架构师人工复核签字。

## Custom Access Token Hook 启用步骤（T15）

1. Supabase Dashboard → **Authentication → Hooks**（或 `supabase/config.toml` 的 `[auth.hook.custom_access_token]`）启用 **Customize Access Token (JWT) Claims**，函数选 `public.custom_access_token_hook`；
2. 确认函数执行权限只授予 `supabase_auth_admin`（迁移已撤销 `public` / `anon` / `authenticated`）；
3. 新签发 / 刷新的 JWT 将包含 `workspace_ids`（`workspace_members` 排序确定）、`primary_workspace_id`（`raw_app_meta_data` 优先，否则最早 workspace）与 `roles`（白名单去重）；
4. **不读取 `user_metadata`**（用户可自改）；在 `user_metadata` 伪造 `workspace_ids` / `roles` 不影响签发结果；
5. 存量用户补齐：在测试项目执行 `…_workspace_members_auth_hook.sql` 文末注释中的幂等 `DO` 块一次。

**P0 已知限制（R5）**：成员被移除 / 角色变化后，旧 access token 在其 TTL 内仍有效（新 claims 在刷新 / 重签后生效）。P0 依赖短 access token TTL + 前端刷新；即时吊销 refresh token 属 P1（F-38，使用 `SUPABASE_SECRET_KEY` 且仅服务端）。

## pgmq / pg_cron 说明（T15 待确认回写）

- **pgmq**：`20270102030000_queue_cron.sql` 以 `create extension if not exists pgmq` + `pgmq.create('index_rebuild')` 安装队列，并撤销 `public` / `anon` / `authenticated` 对 `pgmq` schema、表、序列、函数的全部权限（仅服务端数据库角色可访问）。Supabase 托管项目的扩展安装方式与 schema 名以 **T15 测试项目确认结果** 为准并回写迁移注释与 `rls_pgmq_cron.sql`。
- **消息结构**：`{ taskId, workspaceId, handoutVersionId, chunkIds?, reason }`；仅 `IndexModule` 消费；入队与同步写入同事务；在线问答与同步写入不走队列。
- **pg_cron**（UTC，仅库内 SQL、无外部 HTTP / 模型调用）：`handout_cleanup_biz_trace`（每日）、`handout_cleanup_idempotency`（每日）、`handout_scan_stale_pending_index`（每小时；超 30 分钟 `pendingIndex` 写 `index_error_code='MODEL_TIMEOUT'`，`index_status` 保持 `pendingIndex` → 契约派生 `failed`）；`handout_cleanup_export_artifacts` **不创建悬空 job**，随模块 5 导出表迁移再建。
- **pgvector**：`20270102020000_sync_index_tables.sql` 以 `create extension if not exists vector with schema extensions` 与 `extensions.vector(1024)` 建列 / HNSW 索引；`match_chunks_vector` 使用 `OPERATOR(extensions.<=>)`；T15 确认测试项目扩展 schema 与调用方 `$3::vector` 强转的 search_path。
- **Storage / Realtime**：`storage.objects` 仅 `authenticated` SELECT 本 workspace 前缀（服务端生成路径 + 扩展名白名单）；`realtime.messages` 仅 `authenticated` SELECT 本 workspace 严格 topic（无 INSERT 策略，仅服务端发布）；T15 确认 Realtime Authorization 表列与策略生效。

## 函数 / 触发器登记表

### SECURITY DEFINER

| 函数                                         | 用途                                                                                                                             | 固定 `search_path` | 执行授权                                                           | 复核人                |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------ | --------------------- |
| `public.handle_new_user_default_workspace()` | `auth.users` after insert 建默认 workspace + owner 成员（异常不阻塞注册）                                                        | `''`               | 仅触发器调用；撤销 `public` / `anon` / `authenticated`             | 服务端与数据 + 架构师 |
| `public.custom_access_token_hook(jsonb)`     | 签发 JWT 注入 `workspace_ids` / `primary_workspace_id` / `roles`                                                                 | `''`               | 仅 `supabase_auth_admin`；撤销 `public` / `anon` / `authenticated` | 服务端与数据 + 架构师 |
| `public.handout_cleanup_biz_trace()`         | 按 `maintenance_policy.trace_retention_days` 清理过期 `biz_trace`                                                                | `''`               | 仅 `postgres`（pg_cron）；撤销 `public` / `anon` / `authenticated` | 服务端与数据 + 架构师 |
| `public.handout_cleanup_idempotency()`       | 按 `idempotency_retention_days` 清理过期幂等键                                                                                   | `''`               | 同上                                                               | 服务端与数据 + 架构师 |
| `public.handout_scan_stale_pending_index()`  | 每小时扫描超 30 分钟 `pendingIndex` → 写 `index_error_code='MODEL_TIMEOUT'`（派生 `failed`，保持 `index_status='pendingIndex'`） | `''`               | 同上                                                               | 服务端与数据 + 架构师 |

### SECURITY INVOKER（纯函数 / RLS 辅助 / 触发器 / 校验）

| 函数                                          | 用途                                                                                      | 授权 / 说明                                                   | 复核人                |
| --------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------- |
| `public.current_workspace_ids()`              | 从 `request.jwt.claims.workspace_ids` 取当前请求 workspace 集合                           | `authenticated`（撤销 `public` / `anon`）                     | FOMA-32 已登记        |
| `public.current_index_workspace_id()`         | 读取事务内 `app.index_workspace_id`（缺失 / 非法 → null → 0 行）                          | `handout_indexer`（撤销 `public` / `anon`）                   | 服务端与数据 + 架构师 |
| `public.page_spans_valid(jsonb)`              | `chunk.page_spans` CHECK 校验（仅 `{page,charStart,charEnd}`）                            | `authenticated` + `handout_indexer`（撤销 `public` / `anon`） | 服务端与数据 + 架构师 |
| `public.jsonb_layout_coordinates_free(jsonb)` | `structure_node.payload` / `normalized_paragraph.page_segments` 拒绝版面坐标键（bbox 等） | `authenticated` + `handout_indexer`（撤销 `public` / `anon`） | 服务端与数据 + 架构师 |
| `public.guard_chunk_index_columns()`          | `chunk` BEFORE INSERT/UPDATE 按 `current_user` 校验可改列集合                             | 仅触发器调用；撤销 `public` / `anon` / `authenticated`        | 服务端与数据 + 架构师 |
| `public.storage_object_workspace_id(text)`    | 解析服务端对象路径 `workspace/<uuid>/exports/<uuid>/<file.(png\|csv\|pdf)>`               | `authenticated`（撤销 `public` / `anon`）                     | 服务端与数据 + 架构师 |
| `public.realtime_topic_workspace(text)`       | 解析 topic `^workspace:<uuid>:(sync\|eval)$`                                              | `authenticated`（撤销 `public` / `anon`）                     | 服务端与数据 + 架构师 |

### 角色

| 角色              | 属性                                                                                                                             | 权限                                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `authenticated`   | Supabase JWT 请求角色                                                                                                            | 租户表 RLS + 最小 GRANT；`chunk` 索引列零写权限；`idempotency_key` / `maintenance_policy` / `pgmq` 零权限 |
| `handout_indexer` | `NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`（非 owner）；条件性 `grant handout_indexer to authenticator` | 仅 `chunk` 索引列 + `index_status` / `index_error_code` / `indexed_at` 列级 UPDATE；无 INSERT / DELETE    |

### RPC 登记（A-3 裁决：随切片 2 落地）

| RPC                                                                                | 用途 / 评分口径                                                                                                                                                            | security                                   | 授权                                    | 复核人                             |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | --------------------------------------- | ---------------------------------- |
| `public.match_chunks_fts(uuid,uuid,text,integer)`                                  | 全文检索候选召回：`to_tsquery('simple')` + `ts_rank` 默认权重 / norm 0，过滤 `@@` 且 score > 0，`order by score desc, chunk_id asc`，空查询 / `p_match_count<=0` 返回 0 行 | `SECURITY INVOKER` + 固定 `search_path=''` | `authenticated`；撤销 `public` / `anon` | 服务端与数据 + 架构师 + RAG 与评测 |
| `public.match_chunks_vector(uuid,uuid,extensions.vector,integer,double precision)` | 向量候选召回：`score = 1 - (embedding OPERATOR(extensions.<=>) query)`，阈值 `score >= p_min_similarity`，`order by dist asc, chunk_id asc`                                | `SECURITY INVOKER` + 固定 `search_path=''` | `authenticated`；撤销 `public` / `anon` | 服务端与数据 + 架构师 + RAG 与评测 |

> 两 RPC 共同过滤 `workspace_id = p_workspace_id and handout_version_id = p_handout_version_id and index_status = 'ready' and is_active`；不写 RRF / 综合排序 / 重排。
>
> **向量排序说明**：`match_chunks_vector` 当前在过滤后用 `row_number() over (order by dist asc, chunk_id asc)` **精确排序**（结果确定、利于「同评测集同配置可复现」）；planner 不会走 HNSW ANN 排序（全量过滤 + Sort）。12～18 份讲义规模可接受；HNSW 索引留作后续 ANN 路径或 T15 `EXPLAIN` 留证，若改 ANN 需固定 `hnsw.ef_search` 并评估近似召回对复现性的影响。T8 须同步将 `DatabaseRetrievalDataSource.selectChunks` 加 `and is_active`、`mapChunkRow` 放宽页字段可空，`HandoutStatusPort.pendingIndexCount` 只计 `is_active and index_status='pendingIndex'`。
>
> T7 写入约定（A-7.3）：`chunk` / `structure_node` / `normalized_paragraph` 均为「代理 PK + `where is_active` 部分唯一索引」，重切/重同步正确流程是「先 `update … set is_active=false` 停用旧活跃集 → 再 `insert` 新活跃集」；**不要**用 `ON CONFLICT (业务键) DO UPDATE`（部分唯一索引不能作为 `ON CONFLICT` 推断目标，会报 no unique or exclusion constraint matching）。T7 `qa_record` / `validation_record` 处理器须强制 `payload.workspaceId === ctx.workspaceId`、身份字段不取 body（B-9）。`handout_indexer` 对 `handout` / `handout_version` / `sync_record` 的只读经同 workspace RLS 策略（`current_index_workspace_id()`）生效。
>
> 契约字段与 DB 映射（A-1）：`chunk.index_status` DB 只存 `pendingIndex | ready`，契约 `indexStatus` 取值 `absent | pendingIndex | ready | failed`（`absent` = 无活跃片段 / 未同步；`failed` = `pendingIndex` 且 `index_error_code is not null`）。`index_status` 与 `sync_record` 一批一行（`object_counts` / `pending_index_count` / `index_task_enqueued`；去 `object_type/object_id/action`）均为 A-7 定稿。

## 约束

- 每张新表默认 `ENABLE ROW LEVEL SECURITY` + 按 workspace 粒度的策略；迁移合入后前向修复，不改旧文件。
- 表结构 + RLS 策略 + 索引 + Hook / 密钥配置属高风险路径，需服务端与数据（跨模块时架构师会签）人工复核签字。
- `service_role` / `SUPABASE_SECRET_KEY` 仅服务端运行时环境变量使用，不进前端、日志、issue 评论明文与本目录 SQL。
- 本目录不配置部署 / 迁移发布流水线（不做 CD）。
