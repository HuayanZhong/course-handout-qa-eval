-- FOMA-37 切片 2 / T5：同步与索引表（讲义 / 版本 / 结构节点 / 段落 / 片段 / 同步记录 / 幂等键）
-- 含方案 B（专用索引角色 handout_indexer + 列级 GRANT + RLS 显式策略 + BEFORE INSERT/UPDATE 触发器双保险）。
-- 口径（FOMA-37 架构师裁决 A-1/A-2/A-4/A-5/A-6/A-7）：
--   - 索引状态唯一规范名 DB 列 `chunk.index_status`（契约字段 `indexStatus`）；DB 只存 pendingIndex | ready；
--     absent（无活跃片段 / 未同步）与 failed（pendingIndex 且 index_error_code is not null）为派生值；
--   - `page_status` / `page_start` / `page_end` / `page_spans` 可空且同 null 或同非 null；
--   - 索引版本列 embedding_model_version / tokenizer_version 可空、不写 DB 默认字面量（T8 从 deterministic 写入）；
--   - tsvector 为普通可空列（非 generated column），仅由 handout_indexer 写入预分词结果；
--   - handout_version.id / handout.id 用 uuid；structure_node.id / normalized_paragraph.id 用 text；
--     chunk.id 代理键 uuid + chunk_id text 业务键；chapter_boundary_node_id text（unattached 为 __unattached__）；
--   - chunk 增加 heading_path / chapter_id / section_id / subsection_id（由 startPath 确定性派生，T7 写入）；
--   - 重切替换：旧行 is_active=false，新行复用确定性业务键 → chunk / structure_node / normalized_paragraph
--     使用 partial unique index（where is_active），表主键改为代理 row_id；
--   - sync_record 一批一行（去 object_type / object_id / action；落库 pending_index_count / index_task_enqueued），
--     succeeded partial unique + payload_hash 可空（succeeded 必填）；失败短写不占 key；
--   - DATABASE_URL 连接角色须为 authenticator / handout_indexer 成员或 superuser（本迁移条件性
--     grant handout_indexer to authenticator；T15 用真实角色留证 set local role handout_indexer）。
-- 只前进迁移（不可回改）。
-- 高风险路径：表结构 / RLS / 授权须按 docs/review-checklist.md §4.4 人工复核签字。
--
-- 状态：待执行（本地 / CI 无真实 Supabase 连接，未在真实库上运行；真实执行证据在 T15 受控联调补录）。
-- 执行步骤（T15，测试项目，非生产）：
--   1. `supabase db push` 应用迁移（依赖 20270102000000_qa_records.sql 的 current_workspace_ids() 与
--      20270102010000_workspace_members_auth_hook.sql；本迁移 `create extension if not exists vector with schema extensions`，
--      T15 需确认测试项目 pgvector 扩展所在 schema 与 `extensions.vector(1024)` 类型路径一致）；
--   2. `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_sync_tables.sql`（事务包裹、末尾 ROLLBACK）；
--   3. 断言通过后在 PR 记录「待执行 + 步骤 + 人工签字」。
--
-- 设计要点：
--   - `authenticated` 对 `chunk` 索引列（tsvector / embedding / embedding_model_version / tokenizer_version /
--     indexed_at / index_error_code）无任何写权限，且不得把 `index_status` 置为 `pendingIndex` 以外的值
--     （列级 GRANT + 触发器双保险）；新插入行默认 `pendingIndex`；
--   - `handout_indexer`（NOLOGIN / NOSUPERUSER / NOCREATEDB / NOCREATEROLE / NOINHERIT / NOBYPASSRLS，非表 owner）
--     仅可读取必要表并 UPDATE `chunk` 的索引列 + index_status / index_error_code / indexed_at；RLS 策略按事务内
--     `set_config('app.index_workspace_id', <task.workspaceId>, true)` 限定单 workspace，缺失 / 非法 → null → 0 行；
--   - `sync_record` 为 append-only（authenticated 仅 SELECT / INSERT，无 UPDATE / DELETE 策略与授权）；
--     幂等唯一性由 partial unique index（status = 'succeeded'）保证：失败记录 append-only 追加，重试不冲突；
--   - `idempotency_key` 仅服务端使用：启用 RLS 且无策略，撤销 anon / authenticated 全部权限。
--
-- SECURITY INVOKER / 触发器登记（同步登记于 supabase/README.md）：
--   - public.guard_chunk_index_columns()：chunk BEFORE INSERT OR UPDATE 触发器；固定 search_path=''；
--     按 current_user 校验可改列集合；复核人：服务端与数据 + 架构师。
--   - public.page_spans_valid(jsonb)：chunk.page_spans CHECK 约束用纯校验函数（仅允许 {page,charStart,charEnd}）。
--   - public.current_index_workspace_id()：读取事务内 app.index_workspace_id 设置（缺失 → null）。

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- handout：讲义（业务键唯一 workspace_id + course_id + title；id 为跨端稳定 uuid）
-- ---------------------------------------------------------------------------
create table public.handout (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  course_id uuid null,
  title text not null,
  version text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint handout_id_workspace_key unique (id, workspace_id),
  -- course_id 可空：NULLS NOT DISTINCT（PG15+）使同 workspace 下无课程归属的相同标题也只能有一条
  constraint handout_business_key unique nulls not distinct (workspace_id, course_id, title),
  constraint handout_title_chk check (length(btrim(title)) > 0 and length(title) <= 500),
  constraint handout_version_chk check (
    version is null or (length(btrim(version)) > 0 and length(version) <= 64)
  )
);

-- ---------------------------------------------------------------------------
-- handout_version：讲义版本（handoutVersionId）；保留 structure_content_hash 供重建判定
-- ---------------------------------------------------------------------------
create table public.handout_version (
  id uuid primary key,
  workspace_id uuid not null,
  handout_id uuid not null,
  structure_version integer not null,
  structure_content_hash text not null,
  chunking_algorithm_version text null,
  chunking_params jsonb null,
  sync_state text not null default 'not_synced',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint handout_version_id_workspace_key unique (id, workspace_id),
  constraint handout_version_handout_fk foreign key (handout_id, workspace_id)
    references public.handout (id, workspace_id) on delete restrict,
  constraint handout_version_structure_version_chk check (structure_version >= 1),
  constraint handout_version_content_hash_chk check (structure_content_hash ~ '^[0-9a-f]{64}$'),
  constraint handout_version_sync_state_chk check (
    sync_state in ('not_synced', 'pending', 'syncing', 'synced', 'failed', 'stale')
  ),
  constraint handout_version_chunking_params_chk check (
    chunking_params is null or jsonb_typeof(chunking_params) = 'object'
  )
);

create index handout_workspace_updated_at_idx on public.handout (workspace_id, updated_at desc);
create index handout_version_workspace_handout_idx
  on public.handout_version (workspace_id, handout_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 版面坐标拒绝辅助：structure_node.payload 与 normalized_paragraph.page_segments 不得含原始版面坐标键
-- （键名小写去 _ / - 后精确匹配 bbox / boundingBox / layoutCoordinates / ocrBoxes / polygon / rect 等）
-- ---------------------------------------------------------------------------
create or replace function public.jsonb_layout_coordinates_free(input jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_key text;
  v_child jsonb;
  v_normalized text;
begin
  if input is null then
    return true;
  end if;
  if pg_catalog.jsonb_typeof(input) = 'array' then
    for v_child in select e.value from pg_catalog.jsonb_array_elements(input) as e(value) loop
      if not public.jsonb_layout_coordinates_free(v_child) then
        return false;
      end if;
    end loop;
    return true;
  end if;
  if pg_catalog.jsonb_typeof(input) = 'object' then
    for v_key, v_child in select e.k, e.v from pg_catalog.jsonb_each(input) as e(k, v) loop
      v_normalized := pg_catalog.lower(pg_catalog.regexp_replace(v_key, '[_-]', '', 'g'));
      if v_normalized in (
        'bbox', 'boundingbox', 'layoutcoordinates', 'ocrboxes', 'polygon', 'rectangle', 'rect', 'coordinates'
      ) then
        return false;
      end if;
      if not public.jsonb_layout_coordinates_free(v_child) then
        return false;
      end if;
    end loop;
  end if;
  return true;
end;
$$;

revoke all on function public.jsonb_layout_coordinates_free(jsonb) from public, anon;
grant execute on function public.jsonb_layout_coordinates_free(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- structure_node：结构树节点（重切以 is_active=false 取代 DELETE）
-- ---------------------------------------------------------------------------
create table public.structure_node (
  row_id uuid primary key default gen_random_uuid(),
  handout_version_id uuid not null,
  id text not null,
  workspace_id uuid not null,
  parent_id text null,
  node_type text not null,
  title text null,
  text text null,
  char_start integer null,
  char_end integer null,
  page_start integer not null,
  page_end integer not null,
  order_index integer not null,
  payload jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint structure_node_version_fk foreign key (handout_version_id, workspace_id)
    references public.handout_version (id, workspace_id) on delete restrict,
  constraint structure_node_id_chk check (length(btrim(id)) > 0 and length(id) <= 256),
  constraint structure_node_type_chk check (node_type in ('chapter', 'section', 'subsection', 'paragraph')),
  constraint structure_node_order_index_chk check (order_index >= 0),
  constraint structure_node_page_chk check (page_start >= 1 and page_end >= page_start),
  constraint structure_node_char_chk check (
    (char_start is null and char_end is null)
    or (
      char_start is not null
      and char_end is not null
      and char_start >= 0
      and char_end > char_start
    )
  ),
  constraint structure_node_payload_chk check (
    jsonb_typeof(payload) = 'object' and public.jsonb_layout_coordinates_free(payload)
  )
);

create unique index structure_node_active_key_idx
  on public.structure_node (workspace_id, handout_version_id, id)
  where is_active;
create index structure_node_workspace_version_active_idx
  on public.structure_node (workspace_id, handout_version_id, is_active, order_index);

-- ---------------------------------------------------------------------------
-- normalized_paragraph：规范化正文段落（单行文本；页码 / 码点区间；重切 is_active=false）
-- ---------------------------------------------------------------------------
create table public.normalized_paragraph (
  row_id uuid primary key default gen_random_uuid(),
  handout_version_id uuid not null,
  id text not null,
  workspace_id uuid not null,
  text text not null,
  char_start integer not null,
  char_end integer not null,
  page_start integer null,
  page_end integer null,
  page_segments jsonb null,
  order_index integer not null,
  path_node_ids jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint normalized_paragraph_version_fk foreign key (handout_version_id, workspace_id)
    references public.handout_version (id, workspace_id) on delete restrict,
  constraint normalized_paragraph_id_chk check (length(btrim(id)) > 0 and length(id) <= 256),
  constraint normalized_paragraph_text_chk check (
    length(text) > 0 and position(chr(10) in text) = 0 and length(text) <= 200000
  ),
  constraint normalized_paragraph_char_chk check (char_start >= 0 and char_end > char_start),
  constraint normalized_paragraph_order_index_chk check (order_index >= 0),
  constraint normalized_paragraph_page_segments_chk check (
    page_segments is null
    or (
      jsonb_typeof(page_segments) = 'array'
      and page_segments <> '[]'::jsonb
      and public.jsonb_layout_coordinates_free(page_segments)
    )
  ),
  constraint normalized_paragraph_pages_chk check (
    (page_segments is null and page_start is null and page_end is null)
    or (
      page_segments is not null
      and page_start is not null
      and page_end is not null
      and page_start >= 1
      and page_end >= page_start
    )
  ),
  constraint normalized_paragraph_path_node_ids_chk check (jsonb_typeof(path_node_ids) = 'array')
);

create unique index normalized_paragraph_active_key_idx
  on public.normalized_paragraph (workspace_id, handout_version_id, id)
  where is_active;
create index normalized_paragraph_workspace_version_active_idx
  on public.normalized_paragraph (workspace_id, handout_version_id, is_active, order_index);

-- ---------------------------------------------------------------------------
-- page_spans 校验：仅允许 { page, charStart, charEnd } 对象数组（禁 bbox / 原始坐标）
-- ---------------------------------------------------------------------------
create or replace function public.page_spans_valid(value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when value is null then true
    when pg_catalog.jsonb_typeof(value) <> 'array' then false
    else coalesce(
      (
        select pg_catalog.bool_and(
          pg_catalog.jsonb_typeof(elem) = 'object'
          and (elem ? 'page')
          and (elem ? 'charStart')
          and (elem ? 'charEnd')
          and (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(elem)) = 3
          and pg_catalog.jsonb_typeof(elem -> 'page') = 'number'
          and pg_catalog.jsonb_typeof(elem -> 'charStart') = 'number'
          and pg_catalog.jsonb_typeof(elem -> 'charEnd') = 'number'
        )
        from pg_catalog.jsonb_array_elements(value) as t(elem)
      ),
      true
    )
  end;
$$;

revoke all on function public.page_spans_valid(jsonb) from public, anon;
grant execute on function public.page_spans_valid(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- chunk：文本片段（文本 + 定位元数据由 SyncModule 写；索引列仅 IndexModule 经 handout_indexer 写）
-- ---------------------------------------------------------------------------
create table public.chunk (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  handout_version_id uuid not null,
  chunk_id text not null,
  order_index integer not null,
  text text not null,
  char_start integer not null,
  char_end integer not null,
  char_count integer not null,
  chapter_boundary_kind text not null,
  chapter_boundary_node_id text not null,
  start_node_id text not null,
  end_node_id text not null,
  start_paragraph_id text not null,
  end_paragraph_id text not null,
  start_path jsonb not null,
  end_path jsonb not null,
  covered_node_ids jsonb not null,
  heading_path jsonb not null default '[]'::jsonb,
  chapter_id text null,
  section_id text null,
  subsection_id text null,
  page_status text not null,
  page_start integer null,
  page_end integer null,
  page_spans jsonb null,
  page_unavailable_reason text null,
  oversized_split boolean not null default false,
  short_chunk_reason text null,
  prev_chunk_id text null,
  next_chunk_id text null,
  -- 索引状态（契约字段 indexStatus；DB 只存 pendingIndex | ready；failed/absent 为派生值）
  index_status text not null default 'pendingIndex',
  is_active boolean not null default true,
  tsvector tsvector null,
  embedding extensions.vector(1024) null,
  embedding_model_version text null,
  tokenizer_version text null,
  indexed_at timestamptz null,
  index_error_code text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chunk_version_fk foreign key (handout_version_id, workspace_id)
    references public.handout_version (id, workspace_id) on delete restrict,
  constraint chunk_id_format_chk check (chunk_id ~ '^chk_[0-9a-f]{16}(_[0-9]+)?$'),
  constraint chunk_order_index_chk check (order_index >= 1),
  constraint chunk_text_chk check (length(text) > 0 and length(text) <= 200000),
  constraint chunk_char_chk check (char_start >= 0 and char_end > char_start),
  constraint chunk_char_count_chk check (char_count >= 1),
  constraint chunk_boundary_kind_chk check (chapter_boundary_kind in ('node', 'unattached')),
  constraint chunk_unattached_chk check (
    (chapter_boundary_kind = 'unattached' and chapter_boundary_node_id = '__unattached__')
    or (chapter_boundary_kind = 'node' and chapter_boundary_node_id <> '__unattached__')
  ),
  constraint chunk_start_path_chk check (
    jsonb_typeof(start_path) = 'array' and jsonb_array_length(start_path) >= 1
  ),
  constraint chunk_end_path_chk check (
    jsonb_typeof(end_path) = 'array' and jsonb_array_length(end_path) >= 1
  ),
  constraint chunk_covered_node_ids_chk check (
    jsonb_typeof(covered_node_ids) = 'array' and jsonb_array_length(covered_node_ids) >= 1
  ),
  constraint chunk_heading_path_chk check (jsonb_typeof(heading_path) = 'array'),
  constraint chunk_page_status_chk check (page_status in ('available', 'unavailable')),
  constraint chunk_page_fields_chk check (
    (
      page_status = 'unavailable'
      and page_start is null
      and page_end is null
      and page_spans is null
      and page_unavailable_reason = 'PAGE_INFO_UNAVAILABLE'
    )
    or (
      page_status = 'available'
      and page_start is not null
      and page_end is not null
      and page_start >= 1
      and page_end >= page_start
      and page_spans is not null
      and page_unavailable_reason is null
    )
  ),
  constraint chunk_page_spans_chk check (public.page_spans_valid(page_spans)),
  constraint chunk_short_reason_chk check (
    short_chunk_reason is null
    or short_chunk_reason in ('SHORT_CHAPTER', 'UNSPLITTABLE_SENTENCE', 'OVERSIZED_SENTENCE_SPLIT')
  ),
  constraint chunk_index_status_chk check (index_status in ('pendingIndex', 'ready')),
  constraint chunk_index_error_code_chk check (
    index_error_code is null
    or index_error_code in (
      'UNAUTHENTICATED', 'FORBIDDEN', 'VALIDATION_ERROR', 'SYNC_DISABLED', 'HANDOUT_NOT_SYNCED',
      'INDEX_NOT_READY', 'MODEL_UNAVAILABLE', 'MODEL_TIMEOUT', 'RATE_LIMITED', 'INTERNAL_ERROR',
      'IMPORT_REJECTED', 'PARSE_FAILED', 'PARSE_IN_PROGRESS', 'VERSION_NOT_PARSED',
      'VERSION_ALREADY_PARSED', 'CORRECTION_REJECTED', 'STALE_STRUCTURE_VERSION', 'NODE_NOT_FOUND',
      'COURSE_NOT_FOUND', 'HANDOUT_NOT_FOUND', 'HANDOUT_VERSION_NOT_FOUND',
      'WORKSPACE_ACCESS_DENIED', 'SOURCE_FILE_NOT_FOUND', 'EXPORT_FAILED', 'IPC_INVALID_ARGUMENT',
      'IPC_FORBIDDEN_CHANNEL', 'IPC_UNTRUSTED_SENDER', 'IPC_INTERNAL_ERROR', 'CONFLICT',
      'SERVICE_UNAVAILABLE', 'NETWORK_ERROR', 'INVALID_RESPONSE', 'NOT_IMPLEMENTED',
      'UNKNOWN_ERROR', 'SYNC_STATE_UNKNOWN', 'REPORT_NOT_READY', 'REPORT_NOT_FOUND',
      'EXPORT_UNAVAILABLE', 'IPC_UNAVAILABLE',
      'CHUNK_INPUT_INVALID', 'CHUNK_CONFIG_INVALID', 'CHUNK_OVERLAP_UNSUPPORTED',
      'CHUNK_JOB_IN_PROGRESS', 'CHUNK_STALE_INPUT', 'CHUNK_PERSIST_FAILED',
      'CHUNK_RESULT_NOT_FOUND', 'CHUNK_JOB_FAILED'
    )
  ),
  constraint chunk_index_ready_chk check (
    index_status <> 'ready'
    or (
      indexed_at is not null
      and embedding is not null
      and tsvector is not null
      and embedding_model_version is not null
      and tokenizer_version is not null
    )
  )
);

-- 索引版本列（embedding_model_version / tokenizer_version）无 DB 默认值，由 T8 从 @handout/deterministic 写入；
-- tsvector 为普通可空列（非 generated column），由 T8 以 to_tsvector('simple', buildTsvectorText(text)) 预分词后写入。
create unique index chunk_active_key_idx
  on public.chunk (workspace_id, handout_version_id, chunk_id)
  where is_active;
create index chunk_embedding_hnsw_idx
  on public.chunk using hnsw (embedding extensions.vector_cosine_ops);
create index chunk_tsvector_gin_idx on public.chunk using gin (tsvector);
create index chunk_workspace_version_active_idx
  on public.chunk (workspace_id, handout_version_id, is_active, order_index);
create index chunk_pending_index_idx
  on public.chunk (workspace_id, handout_version_id)
  where is_active and index_status = 'pendingIndex';

-- ---------------------------------------------------------------------------
-- sync_record：同步记录（append-only；粒度 = 一批一行，FOMA-37 A-7）
-- - 去掉 object_type / object_id / action；保留 object_counts；落库回执重放字段 pending_index_count / index_task_enqueued；
-- - payload_hash 可空：仅 succeeded 必须携带（失败可能在解析前发生）；
-- - 幂等唯一性：同 workspace + client_batch_key 仅允许一条 succeeded 记录（partial unique index），
--   失败短写不占 key、同 key 可重试（重放只查 status='succeeded' 行并按 payload_hash 判 replay / CONFLICT）。
-- ---------------------------------------------------------------------------
create table public.sync_record (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  client_batch_key text not null,
  handout_version_id uuid null,
  status text not null,
  error_code text null,
  object_counts jsonb not null default '{}'::jsonb,
  pending_index_count integer not null default 0,
  index_task_enqueued boolean not null default false,
  payload_hash text null,
  duration_ms integer null,
  created_at timestamptz not null default now(),
  constraint sync_record_batch_key_chk check (
    length(btrim(client_batch_key)) > 0 and length(client_batch_key) <= 128
  ),
  constraint sync_record_pending_index_count_chk check (pending_index_count >= 0),
  constraint sync_record_status_chk check (status in ('succeeded', 'failed')),
  constraint sync_record_error_code_chk check (
    error_code is null
    or error_code in (
      'UNAUTHENTICATED', 'FORBIDDEN', 'VALIDATION_ERROR', 'SYNC_DISABLED', 'HANDOUT_NOT_SYNCED',
      'INDEX_NOT_READY', 'MODEL_UNAVAILABLE', 'MODEL_TIMEOUT', 'RATE_LIMITED', 'INTERNAL_ERROR',
      'IMPORT_REJECTED', 'PARSE_FAILED', 'PARSE_IN_PROGRESS', 'VERSION_NOT_PARSED',
      'VERSION_ALREADY_PARSED', 'CORRECTION_REJECTED', 'STALE_STRUCTURE_VERSION', 'NODE_NOT_FOUND',
      'COURSE_NOT_FOUND', 'HANDOUT_NOT_FOUND', 'HANDOUT_VERSION_NOT_FOUND',
      'WORKSPACE_ACCESS_DENIED', 'SOURCE_FILE_NOT_FOUND', 'EXPORT_FAILED', 'IPC_INVALID_ARGUMENT',
      'IPC_FORBIDDEN_CHANNEL', 'IPC_UNTRUSTED_SENDER', 'IPC_INTERNAL_ERROR', 'CONFLICT',
      'SERVICE_UNAVAILABLE', 'NETWORK_ERROR', 'INVALID_RESPONSE', 'NOT_IMPLEMENTED',
      'UNKNOWN_ERROR', 'SYNC_STATE_UNKNOWN', 'REPORT_NOT_READY', 'REPORT_NOT_FOUND',
      'EXPORT_UNAVAILABLE', 'IPC_UNAVAILABLE',
      'CHUNK_INPUT_INVALID', 'CHUNK_CONFIG_INVALID', 'CHUNK_OVERLAP_UNSUPPORTED',
      'CHUNK_JOB_IN_PROGRESS', 'CHUNK_STALE_INPUT', 'CHUNK_PERSIST_FAILED',
      'CHUNK_RESULT_NOT_FOUND', 'CHUNK_JOB_FAILED'
    )
  ),
  constraint sync_record_object_counts_chk check (jsonb_typeof(object_counts) = 'object'),
  constraint sync_record_payload_hash_chk check (
    payload_hash is null or payload_hash ~ '^[0-9a-f]{64}$'
  ),
  constraint sync_record_succeeded_hash_chk check (status <> 'succeeded' or payload_hash is not null),
  constraint sync_record_failed_error_chk check (status <> 'failed' or error_code is not null),
  constraint sync_record_duration_ms_chk check (duration_ms is null or duration_ms >= 0)
);

create unique index sync_record_succeeded_batch_key_idx
  on public.sync_record (workspace_id, client_batch_key)
  where status = 'succeeded';
create index sync_record_workspace_created_at_idx
  on public.sync_record (workspace_id, created_at desc);
create index sync_record_workspace_handout_version_idx
  on public.sync_record (workspace_id, handout_version_id);

-- ---------------------------------------------------------------------------
-- idempotency_key：仅服务端使用（撤销 anon / authenticated 全部权限；RLS 启用且无策略）
-- ---------------------------------------------------------------------------
create table public.idempotency_key (
  workspace_id uuid not null,
  scope text not null,
  key text not null,
  created_at timestamptz not null default now(),
  constraint idempotency_key_pkey primary key (workspace_id, scope, key),
  constraint idempotency_key_scope_chk check (length(btrim(scope)) > 0),
  constraint idempotency_key_key_chk check (length(btrim(key)) > 0)
);

create index idempotency_key_created_at_idx on public.idempotency_key (created_at);

-- ---------------------------------------------------------------------------
-- 方案 B：专用索引角色 handout_indexer + 上下文函数
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'handout_indexer') then
    execute 'create role handout_indexer nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls';
  end if;
  -- A-6：连接角色（Supabase authenticator）须能 SET LOCAL ROLE handout_indexer；数据库连接角色为 superuser 时等效。
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticator') then
    execute 'grant handout_indexer to authenticator';
  end if;
  execute 'grant execute on function public.jsonb_layout_coordinates_free(jsonb) to handout_indexer';
  execute 'grant execute on function public.page_spans_valid(jsonb) to handout_indexer';
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.jsonb_layout_coordinates_free(jsonb), public.page_spans_valid(jsonb) to service_role';
  end if;
end
$$;

create or replace function public.current_index_workspace_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select case
    when pg_catalog.current_setting('app.index_workspace_id', true)
      ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then pg_catalog.current_setting('app.index_workspace_id', true)::uuid
    else null::uuid
  end;
$$;

revoke all on function public.current_index_workspace_id() from public, anon;
grant execute on function public.current_index_workspace_id() to handout_indexer;

-- ---------------------------------------------------------------------------
-- RLS：所有租户表 ENABLE ROW LEVEL SECURITY + workspace 粒度策略
-- ---------------------------------------------------------------------------
alter table public.handout enable row level security;
alter table public.handout_version enable row level security;
alter table public.structure_node enable row level security;
alter table public.normalized_paragraph enable row level security;
alter table public.chunk enable row level security;
alter table public.sync_record enable row level security;
alter table public.idempotency_key enable row level security;

create policy handout_select_workspace on public.handout
  for select to authenticated using (workspace_id = any (public.current_workspace_ids()));
create policy handout_insert_workspace on public.handout
  for insert to authenticated with check (workspace_id = any (public.current_workspace_ids()));
create policy handout_update_workspace on public.handout
  for update to authenticated
  using (workspace_id = any (public.current_workspace_ids()))
  with check (workspace_id = any (public.current_workspace_ids()));

create policy handout_version_select_workspace on public.handout_version
  for select to authenticated using (workspace_id = any (public.current_workspace_ids()));
create policy handout_version_insert_workspace on public.handout_version
  for insert to authenticated with check (workspace_id = any (public.current_workspace_ids()));
create policy handout_version_update_workspace on public.handout_version
  for update to authenticated
  using (workspace_id = any (public.current_workspace_ids()))
  with check (workspace_id = any (public.current_workspace_ids()));

create policy structure_node_select_workspace on public.structure_node
  for select to authenticated using (workspace_id = any (public.current_workspace_ids()));
create policy structure_node_insert_workspace on public.structure_node
  for insert to authenticated with check (workspace_id = any (public.current_workspace_ids()));
create policy structure_node_update_workspace on public.structure_node
  for update to authenticated
  using (workspace_id = any (public.current_workspace_ids()))
  with check (workspace_id = any (public.current_workspace_ids()));

create policy normalized_paragraph_select_workspace on public.normalized_paragraph
  for select to authenticated using (workspace_id = any (public.current_workspace_ids()));
create policy normalized_paragraph_insert_workspace on public.normalized_paragraph
  for insert to authenticated with check (workspace_id = any (public.current_workspace_ids()));
create policy normalized_paragraph_update_workspace on public.normalized_paragraph
  for update to authenticated
  using (workspace_id = any (public.current_workspace_ids()))
  with check (workspace_id = any (public.current_workspace_ids()));

create policy chunk_select_workspace on public.chunk
  for select to authenticated using (workspace_id = any (public.current_workspace_ids()));
create policy chunk_insert_workspace on public.chunk
  for insert to authenticated with check (workspace_id = any (public.current_workspace_ids()));
create policy chunk_update_workspace on public.chunk
  for update to authenticated
  using (workspace_id = any (public.current_workspace_ids()))
  with check (workspace_id = any (public.current_workspace_ids()));

-- 方案 B：handout_indexer 仅可见 / 可写事务内 app.index_workspace_id 指定的单 workspace（缺失 → null → 0 行）
create policy chunk_indexer_select_workspace on public.chunk
  for select to handout_indexer
  using (workspace_id = public.current_index_workspace_id());
create policy chunk_indexer_update_workspace on public.chunk
  for update to handout_indexer
  using (workspace_id = public.current_index_workspace_id())
  with check (workspace_id = public.current_index_workspace_id());

create policy sync_record_select_workspace on public.sync_record
  for select to authenticated using (workspace_id = any (public.current_workspace_ids()));
create policy sync_record_insert_workspace on public.sync_record
  for insert to authenticated with check (workspace_id = any (public.current_workspace_ids()));

-- handout_indexer 只读辅助表（切角色后仍需受 RLS 约束：仅事务内 app.index_workspace_id 指定 workspace）
create policy handout_select_indexer on public.handout
  for select to handout_indexer using (workspace_id = public.current_index_workspace_id());
create policy handout_version_select_indexer on public.handout_version
  for select to handout_indexer using (workspace_id = public.current_index_workspace_id());
create policy sync_record_select_indexer on public.sync_record
  for select to handout_indexer using (workspace_id = public.current_index_workspace_id());

-- idempotency_key：不创建任何策略，anon / authenticated 无权限（仅服务端连接使用）

-- ---------------------------------------------------------------------------
-- 授权：最小权限 + 列级 GRANT
-- ---------------------------------------------------------------------------
revoke all on table
  public.handout,
  public.handout_version,
  public.structure_node,
  public.normalized_paragraph,
  public.chunk,
  public.sync_record,
  public.idempotency_key
from public, anon, authenticated;

-- authenticated：可读写同步文本 / 元数据表（无 DELETE）；sync_record append-only；idempotency_key 无权限
grant select, insert, update on table
  public.handout,
  public.handout_version,
  public.structure_node,
  public.normalized_paragraph
to authenticated;
grant select, insert on table public.sync_record to authenticated;

-- chunk：authenticated 仅 SELECT 全表；INSERT / UPDATE 仅列级授权非索引列 + index_status（值由触发器限定为 pendingIndex）
grant select on table public.chunk to authenticated;
grant insert (
  workspace_id,
  handout_version_id,
  chunk_id,
  order_index,
  text,
  char_start,
  char_end,
  char_count,
  chapter_boundary_kind,
  chapter_boundary_node_id,
  start_node_id,
  end_node_id,
  start_paragraph_id,
  end_paragraph_id,
  start_path,
  end_path,
  covered_node_ids,
  heading_path,
  chapter_id,
  section_id,
  subsection_id,
  page_status,
  page_start,
  page_end,
  page_spans,
  page_unavailable_reason,
  oversized_split,
  short_chunk_reason,
  prev_chunk_id,
  next_chunk_id,
  is_active
) on table public.chunk to authenticated;
grant update (
  order_index,
  text,
  char_start,
  char_end,
  char_count,
  chapter_boundary_kind,
  chapter_boundary_node_id,
  start_node_id,
  end_node_id,
  start_paragraph_id,
  end_paragraph_id,
  start_path,
  end_path,
  covered_node_ids,
  heading_path,
  chapter_id,
  section_id,
  subsection_id,
  page_status,
  page_start,
  page_end,
  page_spans,
  page_unavailable_reason,
  oversized_split,
  short_chunk_reason,
  prev_chunk_id,
  next_chunk_id,
  is_active,
  index_status,
  updated_at
) on table public.chunk to authenticated;

-- handout_indexer：只读必要表 + 仅索引列 UPDATE（无 INSERT / DELETE / 其他列写权限）
grant select on table
  public.handout,
  public.handout_version,
  public.chunk,
  public.sync_record
to handout_indexer;
grant update (
  tsvector,
  embedding,
  embedding_model_version,
  tokenizer_version,
  indexed_at,
  index_status,
  index_error_code
) on table public.chunk to handout_indexer;

-- ---------------------------------------------------------------------------
-- 触发器双保险：按 current_user 校验 chunk 可改列集合（列级 GRANT 无法限制取值）
-- - authenticated：INSERT 只允许 pendingIndex + 索引列全空；UPDATE 不得改索引列，index_status 只能为 pendingIndex；
-- - handout_indexer：INSERT 无权限（不授予）；UPDATE 仅允许索引列 + index_status / index_error_code / indexed_at；
-- - 其他角色（表 owner / 服务端维护连接）：放行。
-- ---------------------------------------------------------------------------
create or replace function public.guard_chunk_index_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_current_user text := current_user;
begin
  if tg_op = 'INSERT' then
    if v_current_user = 'authenticated' then
      if new.index_status is distinct from 'pendingIndex'
         or new.tsvector is not null
         or new.embedding is not null
         or new.embedding_model_version is not null
         or new.tokenizer_version is not null
         or new.indexed_at is not null
         or new.index_error_code is not null
      then
        raise exception 'chunk index columns are not writable by authenticated role'
          using errcode = 'insufficient_privilege';
      end if;
    end if;
    return new;
  end if;

  if v_current_user = 'authenticated' then
    -- 索引列永不改；index_status 只允许「不变」或「置 pendingIndex」（永不 ready）。
    if new.tsvector::text is distinct from old.tsvector::text
       or new.embedding::text is distinct from old.embedding::text
       or new.embedding_model_version is distinct from old.embedding_model_version
       or new.tokenizer_version is distinct from old.tokenizer_version
       or new.indexed_at is distinct from old.indexed_at
       or new.index_error_code is distinct from old.index_error_code
    then
      raise exception 'chunk index columns are not writable by authenticated role'
        using errcode = 'insufficient_privilege';
    end if;
    if new.index_status is distinct from old.index_status
       and new.index_status is distinct from 'pendingIndex'
    then
      raise exception 'chunk index_status can only be set to pendingIndex by authenticated role'
        using errcode = 'insufficient_privilege';
    end if;
    -- 文本 / 定位 / 路径 / 页面等同步内容变更时强制回 pendingIndex（仅 is_active=false 停用旧行可保持原状态；
    -- T7 重切：旧行 is_active=false，新行新插入 pendingIndex）。
    if new.index_status is distinct from 'pendingIndex'
       and (
         new.order_index is distinct from old.order_index
         or new.text is distinct from old.text
         or new.char_start is distinct from old.char_start
         or new.char_end is distinct from old.char_end
         or new.char_count is distinct from old.char_count
         or new.chapter_boundary_kind is distinct from old.chapter_boundary_kind
         or new.chapter_boundary_node_id is distinct from old.chapter_boundary_node_id
         or new.start_node_id is distinct from old.start_node_id
         or new.end_node_id is distinct from old.end_node_id
         or new.start_paragraph_id is distinct from old.start_paragraph_id
         or new.end_paragraph_id is distinct from old.end_paragraph_id
         or new.start_path is distinct from old.start_path
         or new.end_path is distinct from old.end_path
         or new.covered_node_ids is distinct from old.covered_node_ids
         or new.heading_path is distinct from old.heading_path
         or new.chapter_id is distinct from old.chapter_id
         or new.section_id is distinct from old.section_id
         or new.subsection_id is distinct from old.subsection_id
         or new.page_status is distinct from old.page_status
         or new.page_start is distinct from old.page_start
         or new.page_end is distinct from old.page_end
         or new.page_spans is distinct from old.page_spans
         or new.page_unavailable_reason is distinct from old.page_unavailable_reason
         or new.oversized_split is distinct from old.oversized_split
         or new.short_chunk_reason is distinct from old.short_chunk_reason
         or new.prev_chunk_id is distinct from old.prev_chunk_id
         or new.next_chunk_id is distinct from old.next_chunk_id
       )
    then
      raise exception 'chunk content/metadata change requires index_status = pendingIndex'
        using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;

  if v_current_user = 'handout_indexer' then
    if new.id is distinct from old.id
       or new.workspace_id is distinct from old.workspace_id
       or new.handout_version_id is distinct from old.handout_version_id
       or new.chunk_id is distinct from old.chunk_id
       or new.order_index is distinct from old.order_index
       or new.text is distinct from old.text
       or new.char_start is distinct from old.char_start
       or new.char_end is distinct from old.char_end
       or new.char_count is distinct from old.char_count
       or new.chapter_boundary_kind is distinct from old.chapter_boundary_kind
       or new.chapter_boundary_node_id is distinct from old.chapter_boundary_node_id
       or new.start_node_id is distinct from old.start_node_id
       or new.end_node_id is distinct from old.end_node_id
       or new.start_paragraph_id is distinct from old.start_paragraph_id
       or new.end_paragraph_id is distinct from old.end_paragraph_id
       or new.start_path is distinct from old.start_path
       or new.end_path is distinct from old.end_path
       or new.covered_node_ids is distinct from old.covered_node_ids
       or new.heading_path is distinct from old.heading_path
       or new.chapter_id is distinct from old.chapter_id
       or new.section_id is distinct from old.section_id
       or new.subsection_id is distinct from old.subsection_id
       or new.page_status is distinct from old.page_status
       or new.page_start is distinct from old.page_start
       or new.page_end is distinct from old.page_end
       or new.page_spans is distinct from old.page_spans
       or new.page_unavailable_reason is distinct from old.page_unavailable_reason
       or new.oversized_split is distinct from old.oversized_split
       or new.short_chunk_reason is distinct from old.short_chunk_reason
       or new.prev_chunk_id is distinct from old.prev_chunk_id
       or new.next_chunk_id is distinct from old.next_chunk_id
       or new.is_active is distinct from old.is_active
       or new.created_at is distinct from old.created_at
       or new.updated_at is distinct from old.updated_at
    then
      raise exception 'chunk non-index columns are not writable by handout_indexer role'
        using errcode = 'insufficient_privilege';
    end if;
    return new;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_chunk_index_columns() from public, anon, authenticated;

drop trigger if exists chunk_guard_index_columns on public.chunk;
create trigger chunk_guard_index_columns
  before insert or update on public.chunk
  for each row execute function public.guard_chunk_index_columns();
