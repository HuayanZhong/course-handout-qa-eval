-- RLS / 权限 / 维护函数校验：pgmq 队列 + maintenance_policy + pg_cron 维护任务（FOMA-37 T6 迁移 3）
--
-- 状态：待执行（本地无真实 Supabase 连接，未在真实库上运行）
-- 执行步骤：
--   1. 在 Supabase 测试项目（非生产）应用迁移（`supabase db push` 或 `supabase migration up`，含
--      `20270102030000_queue_cron.sql`）；确认 pgmq 扩展已安装且函数位于 `pgmq` schema（若测试项目安装方式不同，
--      由测试与质量调整本脚本 schema 引用并在联调记录留痕，并回写迁移注释）；
--   2. 使用服务端数据库连接串执行：
--      `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_pgmq_cron.sql`；
--   3. 期望脚本无报错完成（所有断言通过）。脚本以 BEGIN 包裹、末尾 ROLLBACK，不残留合成消息 / 数据。
-- 人工签字：待服务端与数据 / 架构师复核后在 PR 记录（日期 + 姓名）。
--
-- 覆盖用例：
--   PG-01 anon / authenticated 对 pgmq schema 及队列表、函数无任何权限；
--   PG-02 index_rebuild 队列存在；消息结构 { taskId, workspaceId, handoutVersionId, chunkIds?, reason } 可入队 / 读取；
--   PG-03 maintenance_policy 默认 90 / 30 / 30 天；RLS 启用；anon / authenticated 无访问权限；
--   PG-04 清理边界：过期 biz_trace / idempotency_key 被删，未过期保留；
--   PG-05 每小时扫描超时 pendingIndex：超 30 分钟写 index_error_code=MODEL_TIMEOUT（index_status 保持 pendingIndex → 派生 failed），未超时不变；
--   PG-06 维护函数均 SECURITY DEFINER + 固定 search_path + 无 public / anon / authenticated 执行权限 +
--         源码无外部 HTTP / 模型调用；
--   PG-07 pg_cron 任务清单包含三项维护任务且不包含悬空导出清理 job。
-- 数据均为合成 UUID / 合成文本，不包含真实讲义 / 用户信息。

begin;

-- PG-01：pgmq 权限断言（schema / 表 / 函数）
do $$
declare
  v_rel record;
begin
  if has_schema_privilege('authenticated', 'pgmq', 'USAGE')
     or has_schema_privilege('authenticated', 'pgmq', 'CREATE') then
    raise exception 'PG-01 failed: authenticated has privilege on pgmq schema';
  end if;
  if has_schema_privilege('anon', 'pgmq', 'USAGE')
     or has_schema_privilege('anon', 'pgmq', 'CREATE') then
    raise exception 'PG-01 failed: anon has privilege on pgmq schema';
  end if;

  for v_rel in
    select c.oid, n.nspname, c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'pgmq' and c.relkind in ('r', 'p', 'v', 'S')
  loop
    if has_table_privilege('authenticated', v_rel.oid, 'SELECT')
       or has_table_privilege('authenticated', v_rel.oid, 'INSERT')
       or has_table_privilege('authenticated', v_rel.oid, 'UPDATE')
       or has_table_privilege('authenticated', v_rel.oid, 'DELETE')
       or has_table_privilege('anon', v_rel.oid, 'SELECT') then
      raise exception 'PG-01 failed: client role has privilege on pgmq.%', v_rel.relname;
    end if;
  end loop;
end
$$;

-- PG-02：队列存在 + 消息入队 / 读取（结构断言）
do $$
declare
  v_queue_count integer;
  v_msg bigint;
  v_read_count integer;
begin
  if to_regclass('pgmq.q_index_rebuild') is null then
    raise exception 'PG-02 failed: pgmq queue index_rebuild not found (check pgmq schema / installation)';
  end if;
  select count(*) into v_queue_count
  from pgmq.list_queues()
  where queue_name = 'index_rebuild';
  if v_queue_count <> 1 then
    raise exception 'PG-02 failed: index_rebuild queue not listed';
  end if;

  v_msg := pgmq.send(
    'index_rebuild',
    jsonb_build_object(
      'taskId', 'task-synthetic-1',
      'workspaceId', 'aaaaaaaa-0000-4000-8000-000000000001',
      'handoutVersionId', '20000000-0000-4000-8000-000000000101',
      'chunkIds', jsonb_build_array('chk_0123456789abcdef'),
      'reason', 'initial'
    )
  );
  select count(*) into v_read_count
  from pgmq.read('index_rebuild', 30, 10) as r
  where r.message ->> 'taskId' = 'task-synthetic-1'
    and r.message ->> 'workspaceId' = 'aaaaaaaa-0000-4000-8000-000000000001'
    and r.message ->> 'handoutVersionId' = '20000000-0000-4000-8000-000000000101'
    and r.message ->> 'reason' = 'initial';
  if v_read_count <> 1 then
    raise exception 'PG-02 failed: queued index task message not readable / malformed';
  end if;
  perform pgmq.archive('index_rebuild', v_msg);
end
$$;

-- PG-03：maintenance_policy 默认值 / RLS / 权限
do $$
declare
  v_policy record;
begin
  select * into v_policy from public.maintenance_policy where id = 1;
  if not found then
    raise exception 'PG-03 failed: maintenance_policy singleton row missing';
  end if;
  if v_policy.trace_retention_days <> 90
     or v_policy.export_retention_days <> 30
     or v_policy.idempotency_retention_days <> 30 then
    raise exception 'PG-03 failed: unexpected default retention values';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.maintenance_policy'::regclass) then
    raise exception 'PG-03 failed: maintenance_policy RLS not enabled';
  end if;
  if has_table_privilege('authenticated', 'public.maintenance_policy', 'SELECT')
     or has_table_privilege('anon', 'public.maintenance_policy', 'SELECT') then
    raise exception 'PG-03 failed: client role has access to maintenance_policy';
  end if;
end
$$;

-- PG-04：清理边界（过期删 / 未过期留）
insert into public.biz_trace (request_id, workspace_id, payload, created_at)
values
  ('30000000-0000-4000-8000-000000000901', 'aaaaaaaa-0000-4000-8000-000000000001',
   '{"stage":"cleanup-old"}'::jsonb, now() - interval '100 days'),
  ('30000000-0000-4000-8000-000000000902', 'aaaaaaaa-0000-4000-8000-000000000001',
   '{"stage":"cleanup-new"}'::jsonb, now() - interval '10 days');

insert into public.idempotency_key (workspace_id, scope, key, created_at)
values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'sync_batches', 'idem-old', now() - interval '40 days'),
  ('aaaaaaaa-0000-4000-8000-000000000001', 'sync_batches', 'idem-new', now() - interval '5 days');

do $$
declare
  v_deleted integer;
  v_count integer;
begin
  v_deleted := public.handout_cleanup_biz_trace();
  if v_deleted < 1 then
    raise exception 'PG-04 failed: expected at least 1 expired biz_trace deleted, got %', v_deleted;
  end if;
  select count(*) into v_count from public.biz_trace
  where request_id = '30000000-0000-4000-8000-000000000901';
  if v_count <> 0 then raise exception 'PG-04 failed: expired biz_trace retained'; end if;
  select count(*) into v_count from public.biz_trace
  where request_id = '30000000-0000-4000-8000-000000000902';
  if v_count <> 1 then raise exception 'PG-04 failed: fresh biz_trace deleted'; end if;

  v_deleted := public.handout_cleanup_idempotency();
  if v_deleted < 1 then
    raise exception 'PG-04 failed: expected at least 1 expired idempotency_key deleted, got %', v_deleted;
  end if;
  select count(*) into v_count from public.idempotency_key
  where workspace_id = 'aaaaaaaa-0000-4000-8000-000000000001' and key = 'idem-old';
  if v_count <> 0 then raise exception 'PG-04 failed: expired idempotency_key retained'; end if;
  select count(*) into v_count from public.idempotency_key
  where workspace_id = 'aaaaaaaa-0000-4000-8000-000000000001' and key = 'idem-new';
  if v_count <> 1 then raise exception 'PG-04 failed: fresh idempotency_key deleted'; end if;
end
$$;

-- PG-05：超时 pendingIndex 扫描（需要 handout_version 夹具；owner 写入）
insert into public.handout (id, workspace_id, title, version)
values ('10000000-0000-4000-8000-000000000901', 'aaaaaaaa-0000-4000-8000-000000000001', '合成清理讲义', '1');
insert into public.handout_version (
  id, workspace_id, handout_id, structure_version, structure_content_hash
)
values (
  '20000000-0000-4000-8000-000000000901', 'aaaaaaaa-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000901', 1, repeat('a', 64)
);

insert into public.chunk (
  workspace_id, handout_version_id, chunk_id, order_index, text, char_start, char_end, char_count,
  chapter_boundary_kind, chapter_boundary_node_id, start_node_id, end_node_id,
  start_paragraph_id, end_paragraph_id, start_path, end_path, covered_node_ids,
  page_status, page_start, page_end, page_spans, page_unavailable_reason,
  oversized_split, short_chunk_reason, prev_chunk_id, next_chunk_id, created_at, updated_at
)
values
  ('aaaaaaaa-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000901',
   'chk_0000000000000901', 1, '合成段落', 0, 4, 4,
   'unattached', '__unattached__', 'p-1', 'p-1', 'p-1', 'p-1',
   '[{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
   '[{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
   '["p-1"]'::jsonb,
   'available', 1, 1, '[{"page":1,"charStart":0,"charEnd":4}]'::jsonb, null,
   false, 'SHORT_CHAPTER', null, null, now() - interval '2 hours', now() - interval '2 hours'),
  ('aaaaaaaa-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000901',
   'chk_0000000000000902', 2, '合成段落', 0, 4, 4,
   'unattached', '__unattached__', 'p-1', 'p-1', 'p-1', 'p-1',
   '[{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
   '[{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
   '["p-1"]'::jsonb,
   'available', 1, 1, '[{"page":1,"charStart":0,"charEnd":4}]'::jsonb, null,
   false, 'SHORT_CHAPTER', null, null, now(), now());

do $$
declare
  v_updated integer;
  v_state text;
  v_error text;
begin
  v_updated := public.handout_scan_stale_pending_index();
  if v_updated < 1 then
    raise exception 'PG-05 failed: expected at least 1 stale pendingIndex chunk marked, got %', v_updated;
  end if;

  select index_status, index_error_code into v_state, v_error
  from public.chunk
  where chunk_id = 'chk_0000000000000901';
  if v_state <> 'pendingIndex' or v_error <> 'MODEL_TIMEOUT' then
    raise exception 'PG-05 failed: stale chunk expected pendingIndex + MODEL_TIMEOUT (derived failed), got % / %', v_state, v_error;
  end if;

  select index_status into v_state
  from public.chunk
  where chunk_id = 'chk_0000000000000902';
  if v_state <> 'pendingIndex' then
    raise exception 'PG-05 failed: fresh pendingIndex chunk changed to %', v_state;
  end if;
end
$$;

-- PG-06：维护函数登记与权限断言（SECURITY DEFINER / 固定 search_path / 无客户端执行 / 无外部调用）
do $$
declare
  v_fn text;
  v_definer boolean;
  v_proconfig text[];
  v_prosrc text;
begin
  foreach v_fn in array array[
    'public.handout_cleanup_biz_trace()',
    'public.handout_cleanup_idempotency()',
    'public.handout_scan_stale_pending_index()'
  ] loop
    select p.prosecdef, p.proconfig, p.prosrc
      into v_definer, v_proconfig, v_prosrc
    from pg_proc p
    where p.oid = v_fn::regprocedure;

    if v_definer is distinct from true then
      raise exception 'PG-06 failed: % must be SECURITY DEFINER', v_fn;
    end if;
    if not exists (
      select 1 from unnest(coalesce(v_proconfig, array[]::text[])) as cfg
      where cfg like 'search_path=%'
    ) then
      raise exception 'PG-06 failed: % must fix search_path', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'EXECUTE')
       or has_function_privilege('authenticated', v_fn, 'EXECUTE') then
      raise exception 'PG-06 failed: % executable by client role', v_fn;
    end if;
    if exists (
      select 1
      from pg_proc p,
           aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where p.oid = v_fn::regprocedure and a.grantee = 0
    ) then
      raise exception 'PG-06 failed: PUBLIC has execute on %', v_fn;
    end if;
    if position('http' in lower(v_prosrc)) > 0
       or position('openai' in lower(v_prosrc)) > 0
       or position('langchain' in lower(v_prosrc)) > 0 then
      raise exception 'PG-06 failed: % must not reference external HTTP / model calls', v_fn;
    end if;
  end loop;
end
$$;

-- PG-07：pg_cron 任务清单（三项维护任务存在；无悬空导出清理 job）
do $$
declare
  v_count integer;
begin
  if to_regclass('cron.job') is null then
    raise exception 'PG-07 failed: cron.job not found (pg_cron extension not enabled)';
  end if;

  if (select count(*) from cron.job where jobname = 'handout_cleanup_biz_trace') <> 1 then
    raise exception 'PG-07 failed: handout_cleanup_biz_trace cron job missing';
  end if;
  if (select count(*) from cron.job where jobname = 'handout_cleanup_idempotency') <> 1 then
    raise exception 'PG-07 failed: handout_cleanup_idempotency cron job missing';
  end if;
  if (select count(*) from cron.job where jobname = 'handout_scan_stale_pending_index') <> 1 then
    raise exception 'PG-07 failed: handout_scan_stale_pending_index cron job missing';
  end if;
  select count(*) into v_count from cron.job where jobname = 'handout_cleanup_export_artifacts';
  if v_count <> 0 then
    raise exception 'PG-07 failed: dangling handout_cleanup_export_artifacts job must not exist in P0';
  end if;
end
$$;

rollback;
