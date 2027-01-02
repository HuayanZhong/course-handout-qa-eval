-- FOMA-32 T4a：问答记录 / 在线校验记录 / 业务 trace 三张记录表 + RLS + 索引
-- 只前进迁移（不可回改）；三张表不依赖 chunk 表，可独立合入。
-- 高风险路径：表结构 / RLS 须按 docs/review-checklist.md §4.4 人工复核签字。

-- ---------------------------------------------------------------------------
-- 当前请求的 workspace 集合（Custom Access Token Hook 注入的 workspace_ids claim）
-- 无 claims / 非数组 / 缺失时返回空数组 => RLS 策略匹配 0 行。
-- ---------------------------------------------------------------------------
create or replace function public.current_workspace_ids()
returns uuid[]
language sql
stable
set search_path = ''
as $$
  select coalesce(
    array(
      select t.value::uuid
      from pg_catalog.jsonb_array_elements_text(
        case
          when pg_catalog.jsonb_typeof(claims -> 'workspace_ids') = 'array'
            then claims -> 'workspace_ids'
          else '[]'::jsonb
        end
      ) as t(value)
      where t.value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    ),
    array[]::uuid[]
  )
  from (
    select coalesce(
      nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb,
      '{}'::jsonb
    ) as claims
  ) as request_claims;
$$;

revoke all on function public.current_workspace_ids() from public, anon;
grant execute on function public.current_workspace_ids() to authenticated;

-- ---------------------------------------------------------------------------
-- qa_record：每次问答完成（四种 outcome 任一）落 1 条
-- ---------------------------------------------------------------------------
create table public.qa_record (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  handout_version_id uuid not null,
  config_snapshot_id uuid not null,
  request_id uuid not null,
  user_id uuid not null,
  question text not null,
  source text not null default 'online',
  batch_id uuid null,
  retrieval_result jsonb not null default '[]'::jsonb,
  outcome text not null,
  answer text null,
  citations jsonb not null default '[]'::jsonb,
  regenerated_count smallint not null,
  generation_call_count smallint not null,
  created_at timestamptz not null default now(),
  constraint qa_record_request_id_key unique (request_id),
  constraint qa_record_id_workspace_key unique (id, workspace_id),
  constraint qa_record_question_chk check (length(btrim(question)) > 0),
  constraint qa_record_source_chk check (source in ('online', 'replay')),
  constraint qa_record_retrieval_result_chk check (jsonb_typeof(retrieval_result) = 'array'),
  constraint qa_record_citations_chk check (jsonb_typeof(citations) = 'array'),
  constraint qa_record_outcome_chk check (
    outcome in ('answered', 'no_retrieval', 'citation_check_failed', 'model_judged_not_covered')
  ),
  constraint qa_record_counts_chk check (
    regenerated_count in (0, 1) and generation_call_count in (0, 1, 2)
  ),
  constraint qa_record_outcome_answer_chk check (
    (
      outcome = 'answered'
      and answer is not null
      and length(btrim(answer)) > 0
      and case
        when jsonb_typeof(citations) = 'array' then jsonb_array_length(citations)
        else 0
      end >= 1
    )
    or (
      outcome <> 'answered'
      and answer is null
      and case
        when jsonb_typeof(citations) = 'array' then jsonb_array_length(citations)
        else 0
      end = 0
    )
  ),
  constraint qa_record_no_retrieval_gen_chk check (
    (outcome = 'no_retrieval') = (generation_call_count = 0)
  ),
  constraint qa_record_regen_gen_chk check (
    (regenerated_count = 1) = (generation_call_count = 2)
  ),
  constraint qa_record_citation_failed_chk check (
    outcome <> 'citation_check_failed' or regenerated_count = 1
  )
);

create index qa_record_workspace_created_at_idx
  on public.qa_record (workspace_id, created_at desc);

create index qa_record_workspace_handout_version_idx
  on public.qa_record (workspace_id, handout_version_id);

create index qa_record_batch_id_idx
  on public.qa_record (batch_id);

-- ---------------------------------------------------------------------------
-- validation_record：与 qa_record 1—1；在线仅确定性校验（无支持度 / 忠实度字段）
-- ---------------------------------------------------------------------------
create table public.validation_record (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  qa_record_id uuid not null,
  outcome text not null,
  regenerated_count smallint not null,
  generation_call_count smallint not null,
  schema_checks jsonb not null default '[]'::jsonb,
  citation_checks jsonb not null default '[]'::jsonb,
  dropped_items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint validation_record_qa_record_id_key unique (qa_record_id),
  constraint validation_record_qa_record_fk foreign key (qa_record_id, workspace_id)
    references public.qa_record (id, workspace_id) on delete restrict,
  constraint validation_record_outcome_chk check (
    outcome in ('answered', 'no_retrieval', 'citation_check_failed', 'model_judged_not_covered')
  ),
  constraint validation_record_counts_chk check (
    regenerated_count in (0, 1) and generation_call_count in (0, 1, 2)
  ),
  constraint validation_record_schema_checks_chk check (jsonb_typeof(schema_checks) = 'array'),
  constraint validation_record_citation_checks_chk check (jsonb_typeof(citation_checks) = 'array'),
  constraint validation_record_dropped_items_chk check (jsonb_typeof(dropped_items) = 'array'),
  constraint validation_record_no_retrieval_gen_chk check (
    (outcome = 'no_retrieval') = (generation_call_count = 0)
  ),
  constraint validation_record_regen_gen_chk check (
    (regenerated_count = 1) = (generation_call_count = 2)
  ),
  constraint validation_record_citation_failed_chk check (
    outcome <> 'citation_check_failed' or regenerated_count = 1
  )
);

create index validation_record_workspace_created_at_idx
  on public.validation_record (workspace_id, created_at desc);

-- ---------------------------------------------------------------------------
-- biz_trace：业务 trace（可回放；失败路径仅写本表；payload 不含原文全文 / 提示词 / 原始响应）
-- ---------------------------------------------------------------------------
create table public.biz_trace (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  workspace_id uuid not null,
  user_id uuid null,
  qa_record_id uuid null,
  handout_version_id uuid null,
  config_snapshot_id uuid null,
  error_code text null,
  duration_ms integer null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint biz_trace_request_id_key unique (request_id),
  constraint biz_trace_qa_record_fk foreign key (qa_record_id, workspace_id)
    references public.qa_record (id, workspace_id) on delete set null (qa_record_id),
  constraint biz_trace_error_code_chk check (
    error_code is null
    or error_code in (
      'UNAUTHENTICATED',
      'FORBIDDEN',
      'VALIDATION_ERROR',
      'SYNC_DISABLED',
      'HANDOUT_NOT_SYNCED',
      'INDEX_NOT_READY',
      'MODEL_UNAVAILABLE',
      'MODEL_TIMEOUT',
      'RATE_LIMITED',
      'INTERNAL_ERROR',
      'IMPORT_REJECTED',
      'PARSE_FAILED',
      'PARSE_IN_PROGRESS',
      'VERSION_NOT_PARSED',
      'VERSION_ALREADY_PARSED',
      'CORRECTION_REJECTED',
      'STALE_STRUCTURE_VERSION',
      'NODE_NOT_FOUND',
      'COURSE_NOT_FOUND',
      'HANDOUT_NOT_FOUND',
      'HANDOUT_VERSION_NOT_FOUND',
      'WORKSPACE_ACCESS_DENIED',
      'SOURCE_FILE_NOT_FOUND',
      'EXPORT_FAILED',
      'IPC_INVALID_ARGUMENT',
      'IPC_FORBIDDEN_CHANNEL',
      'IPC_UNTRUSTED_SENDER',
      'IPC_INTERNAL_ERROR',
      'CONFLICT',
      'SERVICE_UNAVAILABLE',
      'NETWORK_ERROR',
      'INVALID_RESPONSE',
      'NOT_IMPLEMENTED',
      'UNKNOWN_ERROR',
      'SYNC_STATE_UNKNOWN',
      'REPORT_NOT_READY',
      'REPORT_NOT_FOUND',
      'EXPORT_UNAVAILABLE',
      'IPC_UNAVAILABLE'
    )
  ),
  constraint biz_trace_duration_ms_chk check (duration_ms is null or duration_ms >= 0),
  constraint biz_trace_payload_chk check (jsonb_typeof(payload) = 'object')
);

create index biz_trace_workspace_created_at_idx
  on public.biz_trace (workspace_id, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS：三表 append-only（仅 SELECT / INSERT 策略，按 workspace 匹配 claims）
-- ---------------------------------------------------------------------------
alter table public.qa_record enable row level security;
alter table public.validation_record enable row level security;
alter table public.biz_trace enable row level security;

create policy qa_record_select_workspace
  on public.qa_record
  for select
  to authenticated
  using (workspace_id = any (public.current_workspace_ids()));

create policy qa_record_insert_workspace
  on public.qa_record
  for insert
  to authenticated
  with check (workspace_id = any (public.current_workspace_ids()));

create policy validation_record_select_workspace
  on public.validation_record
  for select
  to authenticated
  using (workspace_id = any (public.current_workspace_ids()));

create policy validation_record_insert_workspace
  on public.validation_record
  for insert
  to authenticated
  with check (workspace_id = any (public.current_workspace_ids()));

create policy biz_trace_select_workspace
  on public.biz_trace
  for select
  to authenticated
  using (workspace_id = any (public.current_workspace_ids()));

create policy biz_trace_insert_workspace
  on public.biz_trace
  for insert
  to authenticated
  with check (workspace_id = any (public.current_workspace_ids()));

-- 回收默认权限，仅授予 authenticated 的 SELECT / INSERT（无 UPDATE / DELETE / ALL）
revoke all on table public.qa_record, public.validation_record, public.biz_trace
  from public, anon, authenticated;
grant select, insert on table public.qa_record, public.validation_record, public.biz_trace
  to authenticated;
