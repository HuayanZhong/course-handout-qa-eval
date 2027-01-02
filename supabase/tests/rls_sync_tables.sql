-- RLS / 约束校验：同步与索引表（handout / handout_version / structure_node / normalized_paragraph /
-- chunk / sync_record / idempotency_key）+ 方案 B handout_indexer 角色 / 列级 GRANT / RLS / 触发器（FOMA-37 T5）
--
-- 状态：待执行（本地无真实 Supabase 连接，未在真实库上运行）
-- 执行步骤：
--   1. 在 Supabase 测试项目（非生产）应用迁移：
--      `20270102000000_qa_records.sql` → `20270102010000_workspace_members_auth_hook.sql`
--      → `20270102020000_sync_index_tables.sql`（`supabase db push` 或 `supabase migration up`）；
--   2. 使用服务端数据库连接串执行：
--      `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_sync_tables.sql`；
--   3. 期望脚本无报错完成（所有断言通过）。脚本以 BEGIN 包裹、末尾 ROLLBACK，不残留任何合成数据。
-- 人工签字：待服务端与数据 / 架构师复核后在 PR 记录（日期 + 姓名）。
--
-- 覆盖用例：
--   ST-01 七张表均启用 RLS（relrowsecurity = true）；
--   ST-02 无 claims：租户表均 0 行；
--   ST-03 workspace A claims：只见 A 行（B 行 0 / 显式过滤 B 为 0 行）；
--   ST-04 本 workspace 可写（讲义链路 + sync_record）；
--   ST-05 写他 workspace 被拒（WITH CHECK）；
--   ST-06 复合外键拒绝跨 workspace 关联（handout_version / chunk）；
--   ST-07 append-only：sync_record UPDATE / DELETE 被拒；handout 无 DELETE；
--   ST-08 sync_record 幂等：同 (workspace, client_batch_key) 第二条 succeeded 被唯一索引拒绝，failed 历史可追加；
--   ST-09 page_spans 仅允许 {page,charStart,charEnd}（bbox 被 CHECK 拒绝）；
--   ST-10 authenticated 列级权限：索引列无 INSERT / UPDATE（含 INSERT 伪造 embedding / ready 被拒，A-6），
--         index_status 不得置 ready（触发器双保险），只能置 pendingIndex；新插入行默认 pendingIndex；
--   ST-11 idempotency_key 对 authenticated / anon 零权限；
--   ST-12 handout_indexer 角色属性（NOLOGIN / NOBYPASSRLS / NOINHERIT）与最小权限（无 INSERT / DELETE / 非索引列写）；
--   ST-13 handout_indexer 上下文 app.index_workspace_id：缺失 0 行；指定 A 只见 / 只写 A；跨 workspace 0 行；
--   	   可写索引列至 ready，不得改非索引列；
--   ST-14 has_column_privilege / has_table_privilege 静态断言；
--   ST-15 重切替换：partial unique（where is_active）允许同 chunk_id 新 active 行、拒绝重复 active；
--   ST-16 structure_node.payload / normalized_paragraph.page_segments 含版面坐标键被 CHECK 拒绝；
--   ST-17 authenticated 停用已 ready 旧片段（仅 is_active=false）允许，内容变更必须置 pendingIndex。
-- 数据均为合成 UUID / 合成文本，不包含真实讲义 / 用户信息。

begin;

-- 夹具（owner 写入，绕过 RLS；用于后续 RLS / 触发器 / 角色断言）
insert into public.handout (id, workspace_id, course_id, title, version)
values
  ('10000000-0000-4000-8000-000000000101', 'aaaaaaaa-0000-4000-8000-000000000001',
   '10000000-0000-4000-8000-000000000201', '合成讲义 A', '1'),
  ('10000000-0000-4000-8000-000000000102', 'bbbbbbbb-0000-4000-8000-000000000002',
   '10000000-0000-4000-8000-000000000202', '合成讲义 B', '1');

insert into public.handout_version (
  id, workspace_id, handout_id, structure_version, structure_content_hash, sync_state
)
values
  ('20000000-0000-4000-8000-000000000101', 'aaaaaaaa-0000-4000-8000-000000000001',
   '10000000-0000-4000-8000-000000000101', 1, repeat('a', 64), 'synced'),
  ('20000000-0000-4000-8000-000000000102', 'bbbbbbbb-0000-4000-8000-000000000002',
   '10000000-0000-4000-8000-000000000102', 1, repeat('b', 64), 'synced');

insert into public.structure_node (
  handout_version_id, id, workspace_id, parent_id, node_type, title, text,
  char_start, char_end, page_start, page_end, order_index
)
values
  ('20000000-0000-4000-8000-000000000101', 'node-p-1', 'aaaaaaaa-0000-4000-8000-000000000001',
   '20000000-0000-4000-8000-000000000101', 'paragraph', null, '合成段落', 0, 4, 1, 1, 0),
  ('20000000-0000-4000-8000-000000000102', 'node-p-1', 'bbbbbbbb-0000-4000-8000-000000000002',
   '20000000-0000-4000-8000-000000000102', 'paragraph', null, '合成段落', 0, 4, 1, 1, 0);

insert into public.normalized_paragraph (
  handout_version_id, id, workspace_id, text, char_start, char_end,
  page_start, page_end, page_segments, order_index, path_node_ids
)
values
  ('20000000-0000-4000-8000-000000000101', 'node-p-1', 'aaaaaaaa-0000-4000-8000-000000000001',
   '合成段落', 0, 4, 1, 1, '[{"page":1,"charStart":0,"charEnd":4}]'::jsonb, 0, '["node-p-1"]'::jsonb),
  ('20000000-0000-4000-8000-000000000102', 'node-p-1', 'bbbbbbbb-0000-4000-8000-000000000002',
   '合成段落', 0, 4, 1, 1, '[{"page":1,"charStart":0,"charEnd":4}]'::jsonb, 0, '["node-p-1"]'::jsonb);

insert into public.chunk (
  workspace_id, handout_version_id, chunk_id, order_index, text, char_start, char_end, char_count,
  chapter_boundary_kind, chapter_boundary_node_id, start_node_id, end_node_id,
  start_paragraph_id, end_paragraph_id, start_path, end_path, covered_node_ids,
  page_status, page_start, page_end, page_spans, page_unavailable_reason,
  oversized_split, short_chunk_reason, prev_chunk_id, next_chunk_id
)
values
  ('aaaaaaaa-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000101',
   'chk_0123456789abcdef', 1, '合成段落', 0, 4, 4,
   'node', 'ch-1', 'p-1', 'p-1', 'p-1', 'p-1',
   '[{"nodeId":"ch-1","nodeType":"chapter","title":"第一章"},{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
   '[{"nodeId":"ch-1","nodeType":"chapter","title":"第一章"},{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
   '["ch-1","p-1"]'::jsonb,
   'available', 1, 1, '[{"page":1,"charStart":0,"charEnd":4}]'::jsonb, null,
   false, 'SHORT_CHAPTER', null, null),
  ('bbbbbbbb-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000102',
   'chk_fedcba9876543210', 1, '合成段落', 0, 4, 4,
   'node', 'ch-1', 'p-1', 'p-1', 'p-1', 'p-1',
   '[{"nodeId":"ch-1","nodeType":"chapter","title":"第一章"},{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
   '[{"nodeId":"ch-1","nodeType":"chapter","title":"第一章"},{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
   '["ch-1","p-1"]'::jsonb,
   'available', 1, 1, '[{"page":1,"charStart":0,"charEnd":4}]'::jsonb, null,
   false, 'SHORT_CHAPTER', null, null);

insert into public.sync_record (
  workspace_id, client_batch_key, handout_version_id,
  status, error_code, object_counts, pending_index_count, index_task_enqueued, payload_hash, duration_ms
)
values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'batch-a-1', '20000000-0000-4000-8000-000000000101',
   'succeeded', null, '{"chunks":1}'::jsonb, 1, true, repeat('c', 64), 12),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'batch-b-1', '20000000-0000-4000-8000-000000000102',
   'failed', 'VALIDATION_ERROR', '{}'::jsonb, 0, false, null, 3);

-- ST-01：七张表均启用 RLS
do $$
declare
  v_table text;
  v_enabled boolean;
begin
  foreach v_table in array array[
    'public.handout',
    'public.handout_version',
    'public.structure_node',
    'public.normalized_paragraph',
    'public.chunk',
    'public.sync_record',
    'public.idempotency_key'
  ] loop
    select relrowsecurity into v_enabled from pg_class where oid = v_table::regclass;
    if v_enabled is distinct from true then
      raise exception 'ST-01 failed: RLS not enabled on %', v_table;
    end if;
  end loop;
end
$$;

-- ST-06：复合外键拒绝跨 workspace 关联
do $$
begin
  begin
    insert into public.handout_version (
      id, workspace_id, handout_id, structure_version, structure_content_hash
    )
    values (
      '20000000-0000-4000-8000-000000000199', 'bbbbbbbb-0000-4000-8000-000000000002',
      '10000000-0000-4000-8000-000000000101', 1, repeat('d', 64)
    );
    raise exception 'ST-06 failed: cross-workspace handout_version was NOT rejected';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.chunk (
      workspace_id, handout_version_id, chunk_id, order_index, text, char_start, char_end,
      char_count, chapter_boundary_kind, chapter_boundary_node_id, start_node_id, end_node_id,
      start_paragraph_id, end_paragraph_id, start_path, end_path, covered_node_ids,
      page_status, page_start, page_end, page_spans, page_unavailable_reason,
      oversized_split, short_chunk_reason
    )
    values (
      'bbbbbbbb-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000101',
      'chk_0000000000000001', 1, '合成段落', 0, 4, 4,
      'unattached', '__unattached__', 'p-1', 'p-1', 'p-1', 'p-1',
      '[{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
      '[{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
      '["p-1"]'::jsonb,
      'available', 1, 1, '[{"page":1,"charStart":0,"charEnd":4}]'::jsonb, null,
      false, 'SHORT_CHAPTER'
    );
    raise exception 'ST-06 failed: cross-workspace chunk was NOT rejected';
  exception when foreign_key_violation then null;
  end;
end
$$;

-- ST-09：page_spans 仅允许 {page,charStart,charEnd}（bbox 被 CHECK 拒绝）
do $$
begin
  begin
    insert into public.chunk (
      workspace_id, handout_version_id, chunk_id, order_index, text, char_start, char_end,
      char_count, chapter_boundary_kind, chapter_boundary_node_id, start_node_id, end_node_id,
      start_paragraph_id, end_paragraph_id, start_path, end_path, covered_node_ids,
      page_status, page_start, page_end, page_spans, page_unavailable_reason,
      oversized_split, short_chunk_reason
    )
    values (
      'aaaaaaaa-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000101',
      'chk_0000000000000002', 2, '合成段落', 0, 4, 4,
      'unattached', '__unattached__', 'p-1', 'p-1', 'p-1', 'p-1',
      '[{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
      '[{"nodeId":"p-1","nodeType":"paragraph","title":null}]'::jsonb,
      '["p-1"]'::jsonb,
      'available', 1, 1,
      '[{"page":1,"charStart":0,"charEnd":4,"bbox":[0,0,1,1]}]'::jsonb, null,
      false, 'SHORT_CHAPTER'
    );
    raise exception 'ST-09 failed: page_spans with bbox was NOT rejected';
  exception when check_violation then null;
  end;
end
$$;

-- ST-02：无 claims 租户表均 0 行
set local role authenticated;
select set_config('request.jwt.claims', '{}', true);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.handout;
  if v_count <> 0 then raise exception 'ST-02 failed: handout expected 0 rows, got %', v_count; end if;
  select count(*) into v_count from public.handout_version;
  if v_count <> 0 then raise exception 'ST-02 failed: handout_version expected 0 rows, got %', v_count; end if;
  select count(*) into v_count from public.structure_node;
  if v_count <> 0 then raise exception 'ST-02 failed: structure_node expected 0 rows, got %', v_count; end if;
  select count(*) into v_count from public.normalized_paragraph;
  if v_count <> 0 then raise exception 'ST-02 failed: normalized_paragraph expected 0 rows, got %', v_count; end if;
  select count(*) into v_count from public.chunk;
  if v_count <> 0 then raise exception 'ST-02 failed: chunk expected 0 rows, got %', v_count; end if;
  select count(*) into v_count from public.sync_record;
  if v_count <> 0 then raise exception 'ST-02 failed: sync_record expected 0 rows, got %', v_count; end if;
end
$$;

-- ST-03：仅 workspace A claims => 只见 A 行，B 行 0
select set_config(
  'request.jwt.claims',
  '{"workspace_ids":["aaaaaaaa-0000-4000-8000-000000000001"]}',
  true
);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.handout;
  if v_count <> 1 then raise exception 'ST-03 failed: handout expected 1 row, got %', v_count; end if;
  select count(*) into v_count from public.handout_version;
  if v_count <> 1 then raise exception 'ST-03 failed: handout_version expected 1 row, got %', v_count; end if;
  select count(*) into v_count from public.structure_node;
  if v_count <> 1 then raise exception 'ST-03 failed: structure_node expected 1 row, got %', v_count; end if;
  select count(*) into v_count from public.normalized_paragraph;
  if v_count <> 1 then raise exception 'ST-03 failed: normalized_paragraph expected 1 row, got %', v_count; end if;
  select count(*) into v_count from public.chunk;
  if v_count <> 1 then raise exception 'ST-03 failed: chunk expected 1 row, got %', v_count; end if;
  select count(*) into v_count
  from public.chunk
  where workspace_id = 'bbbbbbbb-0000-4000-8000-000000000002';
  if v_count <> 0 then raise exception 'ST-03 failed: chunk leaked cross-workspace rows: %', v_count; end if;
  select count(*) into v_count from public.sync_record;
  if v_count <> 1 then raise exception 'ST-03 failed: sync_record expected 1 row, got %', v_count; end if;
end
$$;

-- ST-04：本 workspace 可写（讲义链路 + sync_record）
do $$
begin
  insert into public.handout (id, workspace_id, title, version)
  values ('10000000-0000-4000-8000-000000000103', 'aaaaaaaa-0000-4000-8000-000000000001', '合成讲义 A2', '2');
  insert into public.handout_version (
    id, workspace_id, handout_id, structure_version, structure_content_hash
  )
  values (
    '20000000-0000-4000-8000-000000000103', 'aaaaaaaa-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000103', 1, repeat('e', 64)
  );
  insert into public.structure_node (
    handout_version_id, id, workspace_id, parent_id, node_type, title, text,
    char_start, char_end, page_start, page_end, order_index
  )
  values (
    '20000000-0000-4000-8000-000000000103', 'node-p-2', 'aaaaaaaa-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000103', 'paragraph', null, '合成段落二', 0, 5, 1, 1, 0
  );
  insert into public.normalized_paragraph (
    handout_version_id, id, workspace_id, text, char_start, char_end,
    page_start, page_end, page_segments, order_index, path_node_ids
  )
  values (
    '20000000-0000-4000-8000-000000000103', 'node-p-2', 'aaaaaaaa-0000-4000-8000-000000000001',
    '合成段落二', 0, 5, 1, 1, '[{"page":1,"charStart":0,"charEnd":5}]'::jsonb, 0, '["node-p-2"]'::jsonb
  );
  -- chunk 插入不含 index_status / 索引列：列级 GRANT 排除，默认 pendingIndex
  insert into public.chunk (
    workspace_id, handout_version_id, chunk_id, order_index, text, char_start, char_end,
    char_count, chapter_boundary_kind, chapter_boundary_node_id, start_node_id, end_node_id,
    start_paragraph_id, end_paragraph_id, start_path, end_path, covered_node_ids,
    page_status, page_start, page_end, page_spans, page_unavailable_reason,
    oversized_split, short_chunk_reason
  )
  values (
    'aaaaaaaa-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000103',
    'chk_0000000000000003', 1, '合成段落二', 0, 5, 5,
    'unattached', '__unattached__', 'p-2', 'p-2', 'p-2', 'p-2',
    '[{"nodeId":"p-2","nodeType":"paragraph","title":null}]'::jsonb,
    '[{"nodeId":"p-2","nodeType":"paragraph","title":null}]'::jsonb,
    '["p-2"]'::jsonb,
    'available', 1, 1, '[{"page":1,"charStart":0,"charEnd":5}]'::jsonb, null,
    false, 'SHORT_CHAPTER'
  );
  insert into public.sync_record (
    workspace_id, client_batch_key, handout_version_id,
    status, error_code, object_counts, pending_index_count, index_task_enqueued, payload_hash, duration_ms
  )
  values (
    'aaaaaaaa-0000-4000-8000-000000000001', 'batch-a-2',
    '20000000-0000-4000-8000-000000000103',
    'succeeded', null, '{"chunks":1}'::jsonb, 1, true, repeat('f', 64), 5
  );
exception
  when others then
    raise exception 'ST-04 failed: own-workspace insert rejected (%: %)', SQLSTATE, SQLERRM;
end
$$;

do $$
declare
  v_state text;
  v_tsvector text;
  v_embedding text;
begin
  select index_status, tsvector::text, embedding::text
  into v_state, v_tsvector, v_embedding
  from public.chunk
  where chunk_id = 'chk_0000000000000003';
  if v_state <> 'pendingIndex' then
    raise exception 'ST-04 failed: new chunk index_status must default to pendingIndex, got %', v_state;
  end if;
  if v_tsvector is not null or v_embedding is not null then
    raise exception 'ST-04 failed: new chunk index columns must be null';
  end if;
end
$$;

-- ST-05：写他 workspace 被拒（WITH CHECK）
do $$
begin
  begin
    insert into public.handout (id, workspace_id, title)
    values ('10000000-0000-4000-8000-000000000104', 'bbbbbbbb-0000-4000-8000-000000000002', '越权讲义');
    raise exception 'ST-05 failed: cross-workspace handout insert was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.handout_version (
      id, workspace_id, handout_id, structure_version, structure_content_hash
    )
    values (
      '20000000-0000-4000-8000-000000000104', 'bbbbbbbb-0000-4000-8000-000000000002',
      '10000000-0000-4000-8000-000000000102', 1, repeat('1', 64)
    );
    raise exception 'ST-05 failed: cross-workspace handout_version insert was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.sync_record (
      workspace_id, client_batch_key, status, error_code, object_counts
    )
    values (
      'bbbbbbbb-0000-4000-8000-000000000002', 'batch-a-cross', 'failed',
      'VALIDATION_ERROR', '{}'::jsonb
    );
    raise exception 'ST-05 failed: cross-workspace sync_record insert was NOT rejected';
  exception when insufficient_privilege then null;
  end;
end
$$;

-- ST-07：append-only（sync_record 无 UPDATE / DELETE；handout 无 DELETE）
do $$
begin
  begin
    update public.sync_record set duration_ms = 99 where client_batch_key = 'batch-a-1';
    raise exception 'ST-07 failed: sync_record UPDATE was NOT rejected';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.sync_record where client_batch_key = 'batch-a-1';
    raise exception 'ST-07 failed: sync_record DELETE was NOT rejected';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.handout where id = '10000000-0000-4000-8000-000000000103';
    raise exception 'ST-07 failed: handout DELETE was NOT rejected';
  exception when insufficient_privilege then null;
  end;
end
$$;

-- ST-08：sync_record 幂等部分唯一索引（succeeded 唯一；failed 历史可追加）
do $$
begin
  -- failed 记录与已存在 succeeded 同 key：允许追加
  insert into public.sync_record (
    workspace_id, client_batch_key, status, error_code, object_counts
  )
  values (
    'aaaaaaaa-0000-4000-8000-000000000001', 'batch-a-1', 'failed',
    'VALIDATION_ERROR', '{}'::jsonb
  );

  begin
    insert into public.sync_record (
      workspace_id, client_batch_key, status, object_counts, payload_hash
    )
    values (
      'aaaaaaaa-0000-4000-8000-000000000001', 'batch-a-1', 'succeeded',
      '{}'::jsonb, repeat('9', 64)
    );
    raise exception 'ST-08 failed: duplicate succeeded sync_record was NOT rejected';
  exception when unique_violation then null;
  end;
end
$$;

-- ST-10：authenticated 索引列写入被拒（列级 GRANT + 触发器）
do $$
begin
  -- 直接改 index_status='ready'：列级授权允许更新 index_status，但触发器拒绝
  begin
    update public.chunk set index_status = 'ready' where chunk_id = 'chk_0123456789abcdef';
    raise exception 'ST-10 failed: authenticated set index_status=ready was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  -- 改索引列：列级 GRANT 直接拒绝
  begin
    update public.chunk set tsvector = to_tsvector('simple', '合成段落')
    where chunk_id = 'chk_0123456789abcdef';
    raise exception 'ST-10 failed: authenticated tsvector update was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.chunk
    set embedding = ('[' || repeat('0,', 1023) || '0]')::extensions.vector(1024)
    where chunk_id = 'chk_0123456789abcdef';
    raise exception 'ST-10 failed: authenticated embedding update was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  -- 插入时显式带索引列 / ready：列级授权拒绝
  begin
    insert into public.chunk (
      workspace_id, handout_version_id, chunk_id, order_index, text, char_start, char_end,
      char_count, chapter_boundary_kind, chapter_boundary_node_id, start_node_id, end_node_id,
      start_paragraph_id, end_paragraph_id, start_path, end_path, covered_node_ids,
      page_status, page_start, page_end, page_spans, page_unavailable_reason,
      oversized_split, short_chunk_reason, index_status
    )
    values (
      'aaaaaaaa-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000103',
      'chk_0000000000000004', 2, '合成段落二', 0, 5, 5,
      'unattached', '__unattached__', 'p-2', 'p-2', 'p-2', 'p-2',
      '[{"nodeId":"p-2","nodeType":"paragraph","title":null}]'::jsonb,
      '[{"nodeId":"p-2","nodeType":"paragraph","title":null}]'::jsonb,
      '["p-2"]'::jsonb,
      'available', 1, 1, '[{"page":1,"charStart":0,"charEnd":5}]'::jsonb, null,
      false, 'SHORT_CHAPTER', 'ready'
    );
    raise exception 'ST-10 failed: authenticated insert with index_status was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  -- 插入时显式带 embedding / tsvector：列级授权拒绝（A-6 INSERT 封堵）
  begin
    insert into public.chunk (
      workspace_id, handout_version_id, chunk_id, order_index, text, char_start, char_end,
      char_count, chapter_boundary_kind, chapter_boundary_node_id, start_node_id, end_node_id,
      start_paragraph_id, end_paragraph_id, start_path, end_path, covered_node_ids,
      page_status, page_start, page_end, page_spans, page_unavailable_reason,
      oversized_split, short_chunk_reason, embedding
    )
    values (
      'aaaaaaaa-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000103',
      'chk_0000000000000005', 2, '合成段落二', 0, 5, 5,
      'unattached', '__unattached__', 'p-2', 'p-2', 'p-2', 'p-2',
      '[{"nodeId":"p-2","nodeType":"paragraph","title":null}]'::jsonb,
      '[{"nodeId":"p-2","nodeType":"paragraph","title":null}]'::jsonb,
      '["p-2"]'::jsonb,
      'available', 1, 1, '[{"page":1,"charStart":0,"charEnd":5}]'::jsonb, null,
      false, 'SHORT_CHAPTER',
      ('[' || repeat('0,', 1023) || '0]')::extensions.vector(1024)
    );
    raise exception 'ST-10 failed: authenticated insert with forged embedding was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  -- 允许：authenticated 更新非索引列并置 pendingIndex
  update public.chunk
  set text = '合成段落二改', char_end = 6, char_count = 6,
      page_spans = '[{"page":1,"charStart":0,"charEnd":6}]'::jsonb,
      index_status = 'pendingIndex'
  where chunk_id = 'chk_0000000000000003';
  if not found then
    raise exception 'ST-10 failed: authenticated allowed update did not affect row';
  end if;
end
$$;

-- ST-11 / ST-14：静态权限断言（authenticated / anon）
reset role;

do $$
begin
  if has_table_privilege('authenticated', 'public.idempotency_key', 'SELECT')
     or has_table_privilege('authenticated', 'public.idempotency_key', 'INSERT')
     or has_table_privilege('authenticated', 'public.idempotency_key', 'UPDATE')
     or has_table_privilege('authenticated', 'public.idempotency_key', 'DELETE') then
    raise exception 'ST-11 failed: authenticated must have no privilege on idempotency_key';
  end if;
  if has_table_privilege('anon', 'public.idempotency_key', 'SELECT')
     or has_table_privilege('anon', 'public.handout', 'SELECT')
     or has_table_privilege('anon', 'public.chunk', 'SELECT')
     or has_table_privilege('anon', 'public.sync_record', 'SELECT') then
    raise exception 'ST-11 failed: anon must have no privilege on tenant tables';
  end if;

  if has_column_privilege('authenticated', 'public.chunk', 'tsvector', 'UPDATE')
     or has_column_privilege('authenticated', 'public.chunk', 'embedding', 'INSERT')
     or has_column_privilege('authenticated', 'public.chunk', 'embedding_model_version', 'UPDATE')
     or has_column_privilege('authenticated', 'public.chunk', 'tokenizer_version', 'UPDATE')
     or has_column_privilege('authenticated', 'public.chunk', 'indexed_at', 'UPDATE')
     or has_column_privilege('authenticated', 'public.chunk', 'index_error_code', 'UPDATE') then
    raise exception 'ST-14 failed: authenticated must not have index column write privileges';
  end if;
  if not has_column_privilege('authenticated', 'public.chunk', 'text', 'UPDATE') then
    raise exception 'ST-14 failed: authenticated should have text column UPDATE';
  end if;
  if not has_any_column_privilege('authenticated', 'public.chunk', 'INSERT') then
    raise exception 'ST-14 failed: authenticated should have column-level INSERT on chunk';
  end if;
  if has_table_privilege('authenticated', 'public.sync_record', 'UPDATE')
     or has_table_privilege('authenticated', 'public.sync_record', 'DELETE')
     or has_table_privilege('authenticated', 'public.handout', 'DELETE') then
    raise exception 'ST-14 failed: append-only / no-delete privileges violated';
  end if;

  -- handout_indexer 角色属性与最小权限
  if not exists (
    select 1 from pg_roles
    where rolname = 'handout_indexer'
      and rolcanlogin = false
      and rolsuper = false
      and rolcreatedb = false
      and rolcreaterole = false
      and rolinherit = false
      and rolbypassrls = false
  ) then
    raise exception 'ST-12 failed: handout_indexer role attributes are not least-privilege';
  end if;
  if has_table_privilege('handout_indexer', 'public.chunk', 'INSERT')
     or has_table_privilege('handout_indexer', 'public.chunk', 'DELETE')
     or has_table_privilege('handout_indexer', 'public.idempotency_key', 'SELECT') then
    raise exception 'ST-12 failed: handout_indexer table-level privileges too broad';
  end if;
  if has_column_privilege('handout_indexer', 'public.chunk', 'text', 'UPDATE')
     or has_column_privilege('handout_indexer', 'public.chunk', 'is_active', 'UPDATE')
     or has_column_privilege('handout_indexer', 'public.chunk', 'workspace_id', 'UPDATE') then
    raise exception 'ST-12 failed: handout_indexer must not update non-index columns';
  end if;
  -- helper 函数权限：撤销 public / anon，定向授权 authenticated / handout_indexer
  if has_function_privilege('anon', 'public.page_spans_valid(jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.jsonb_layout_coordinates_free(jsonb)', 'EXECUTE') then
    raise exception 'ST-14 failed: anon must NOT execute helper validation functions';
  end if;
  if not has_function_privilege('authenticated', 'public.page_spans_valid(jsonb)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.jsonb_layout_coordinates_free(jsonb)', 'EXECUTE')
     or not has_function_privilege('handout_indexer', 'public.page_spans_valid(jsonb)', 'EXECUTE')
     or not has_function_privilege('handout_indexer', 'public.jsonb_layout_coordinates_free(jsonb)', 'EXECUTE') then
    raise exception 'ST-14 failed: authenticated / handout_indexer must execute helper validation functions';
  end if;
  if exists (
    select 1
    from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'public.page_spans_valid(jsonb)'::regprocedure and a.grantee = 0
  ) then
    raise exception 'ST-14 failed: PUBLIC must NOT execute page_spans_valid';
  end if;
  if not has_column_privilege('handout_indexer', 'public.chunk', 'embedding', 'UPDATE')
     or not has_column_privilege('handout_indexer', 'public.chunk', 'tsvector', 'UPDATE')
     or not has_column_privilege('handout_indexer', 'public.chunk', 'index_status', 'UPDATE')
     or not has_column_privilege('handout_indexer', 'public.chunk', 'index_error_code', 'UPDATE')
     or not has_column_privilege('handout_indexer', 'public.chunk', 'indexed_at', 'UPDATE') then
    raise exception 'ST-12 failed: handout_indexer missing index column UPDATE grants';
  end if;
end
$$;

-- ST-13：handout_indexer 事务内 SET LOCAL ROLE + app.index_workspace_id 上下文
set local role handout_indexer;

do $$
declare
  v_count integer;
begin
  -- 未设置 app.index_workspace_id → 0 行
  perform set_config('app.index_workspace_id', '', true);
  select count(*) into v_count from public.chunk;
  if v_count <> 0 then
    raise exception 'ST-13 failed: handout_indexer must see 0 rows without workspace context, got %', v_count;
  end if;
end
$$;

select set_config('app.index_workspace_id', 'aaaaaaaa-0000-4000-8000-000000000001', true);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.chunk;
  if v_count <> 2 then
    raise exception 'ST-13 failed: handout_indexer expected 2 chunks in workspace A, got %', v_count;
  end if;
  select count(*) into v_count
  from public.chunk
  where workspace_id = 'bbbbbbbb-0000-4000-8000-000000000002';
  if v_count <> 0 then
    raise exception 'ST-13 failed: handout_indexer leaked workspace B chunks: %', v_count;
  end if;

  -- 跨 workspace 更新：RLS 过滤 → 0 行受影响
  update public.chunk
  set index_status = 'ready',
      tsvector = to_tsvector('simple', '合成段落'),
      embedding = ('[' || repeat('0,', 1023) || '0]')::extensions.vector(1024),
      embedding_model_version = 'qwen3-embedding-8b',
      tokenizer_version = 'handout-fts-v1',
      indexed_at = now(),
      index_error_code = null
  where chunk_id = 'chk_fedcba9876543210';
  get diagnostics v_count = row_count;
  if v_count <> 0 then
    raise exception 'ST-13 failed: handout_indexer updated cross-workspace chunk (% rows)', v_count;
  end if;

  -- 本 workspace 写索引列至 ready
  update public.chunk
  set index_status = 'ready',
      tsvector = to_tsvector('simple', '合成段落'),
      embedding = ('[' || repeat('0,', 1023) || '0]')::extensions.vector(1024),
      embedding_model_version = 'qwen3-embedding-8b',
      tokenizer_version = 'handout-fts-v1',
      indexed_at = now(),
      index_error_code = null
  where workspace_id = 'aaaaaaaa-0000-4000-8000-000000000001'
    and chunk_id = 'chk_0123456789abcdef';
  get diagnostics v_count = row_count;
  if v_count <> 1 then
    raise exception 'ST-13 failed: handout_indexer expected to update 1 own chunk, got %', v_count;
  end if;

  -- 不得改非索引列（列级授权 / 触发器拒绝）
  begin
    update public.chunk set text = '篡改' where chunk_id = 'chk_0123456789abcdef';
    raise exception 'ST-13 failed: handout_indexer text update was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  -- 不得改 is_active（非索引列）
  begin
    update public.chunk set is_active = false where chunk_id = 'chk_0123456789abcdef';
    raise exception 'ST-13 failed: handout_indexer is_active update was NOT rejected';
  exception when insufficient_privilege then null;
  end;
end
$$;

reset role;
select set_config('app.index_workspace_id', '', true);

-- ST-15：重切替换 partial unique（旧行 is_active=false，新行复用同 chunk_id 允许；活跃集唯一）
reset role;
do $$
begin
  -- owner: 旧 chunk 置 is_active=false（模拟重切替换）
  update public.chunk
  set is_active = false
  where workspace_id = 'aaaaaaaa-0000-4000-8000-000000000001'
    and chunk_id = 'chk_0000000000000003';

  -- 新行复用同 chunk_id（active）：partial unique 允许
  insert into public.chunk (
    workspace_id, handout_version_id, chunk_id, order_index, text, char_start, char_end,
    char_count, chapter_boundary_kind, chapter_boundary_node_id, start_node_id, end_node_id,
    start_paragraph_id, end_paragraph_id, start_path, end_path, covered_node_ids,
    page_status, page_start, page_end, page_spans, page_unavailable_reason,
    oversized_split, short_chunk_reason, heading_path, chapter_id, section_id, subsection_id
  )
  values (
    'aaaaaaaa-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000103',
    'chk_0000000000000003', 1, '合成段落二', 0, 5, 5,
    'unattached', '__unattached__', 'p-2', 'p-2', 'p-2', 'p-2',
    '[{"nodeId":"p-2","nodeType":"paragraph","title":null}]'::jsonb,
    '[{"nodeId":"p-2","nodeType":"paragraph","title":null}]'::jsonb,
    '["p-2"]'::jsonb,
    'available', 1, 1, '[{"page":1,"charStart":0,"charEnd":5}]'::jsonb, null,
    false, 'SHORT_CHAPTER', '[]'::jsonb, null, null, null
  );

  -- 再插一条同 chunk_id 的 active 行：活跃集唯一冲突
  begin
    insert into public.chunk (
      workspace_id, handout_version_id, chunk_id, order_index, text, char_start, char_end,
      char_count, chapter_boundary_kind, chapter_boundary_node_id, start_node_id, end_node_id,
      start_paragraph_id, end_paragraph_id, start_path, end_path, covered_node_ids,
      page_status, page_start, page_end, page_spans, page_unavailable_reason,
      oversized_split, short_chunk_reason
    )
    values (
      'aaaaaaaa-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000103',
      'chk_0000000000000003', 2, '合成段落二', 0, 5, 5,
      'unattached', '__unattached__', 'p-2', 'p-2', 'p-2', 'p-2',
      '[{"nodeId":"p-2","nodeType":"paragraph","title":null}]'::jsonb,
      '[{"nodeId":"p-2","nodeType":"paragraph","title":null}]'::jsonb,
      '["p-2"]'::jsonb,
      'available', 1, 1, '[{"page":1,"charStart":0,"charEnd":5}]'::jsonb, null,
      false, 'SHORT_CHAPTER'
    );
    raise exception 'ST-15 failed: duplicate active chunk_id was NOT rejected';
  exception when unique_violation then null;
  end;
end
$$;

-- ST-16：版面坐标类键被 CHECK 拒绝（structure_node.payload / normalized_paragraph.page_segments）
do $$
begin
  begin
    insert into public.structure_node (
      handout_version_id, id, workspace_id, parent_id, node_type, title, text,
      char_start, char_end, page_start, page_end, order_index, payload
    )
    values (
      '20000000-0000-4000-8000-000000000101', 'node-bbox', 'aaaaaaaa-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000101', 'paragraph', null, '合成段落', 0, 4, 1, 1, 9,
      '{"bbox":[0,0,1,1]}'::jsonb
    );
    raise exception 'ST-16 failed: structure_node.payload with bbox was NOT rejected';
  exception when check_violation then null;
  end;

  begin
    insert into public.normalized_paragraph (
      handout_version_id, id, workspace_id, text, char_start, char_end,
      page_start, page_end, page_segments, order_index, path_node_ids
    )
    values (
      '20000000-0000-4000-8000-000000000101', 'node-bbox-p', 'aaaaaaaa-0000-4000-8000-000000000001',
      '合成段落', 0, 4, 1, 1, '[{"page":1,"charStart":0,"charEnd":4,"layout-coordinates":[0,0]}]'::jsonb,
      9, '["node-bbox-p"]'::jsonb
    );
    raise exception 'ST-16 failed: normalized_paragraph.page_segments with layout-coordinates was NOT rejected';
  exception when check_violation then null;
  end;
end
$$;

-- ST-17：authenticated 停用已 ready 的旧片段（重切标准操作：仅 is_active=false）必须允许；内容变更须置 pendingIndex
select set_config(
  'request.jwt.claims',
  '{"workspace_ids":["aaaaaaaa-0000-4000-8000-000000000001"]}',
  true
);
set local role authenticated;

do $$
declare
  v_count integer;
begin
  -- ST-13 已由 handout_indexer 将 chk_0123456789abcdef 置为 ready；
  -- 内容变更但不置 pendingIndex（保持 ready）→ 触发器拒绝
  begin
    update public.chunk
    set text = '合成段落改', char_end = 5, char_count = 5,
        page_spans = '[{"page":1,"charStart":0,"charEnd":5}]'::jsonb
    where workspace_id = 'aaaaaaaa-0000-4000-8000-000000000001'
      and chunk_id = 'chk_0123456789abcdef';
    raise exception 'ST-17 failed: content change without pendingIndex was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  -- authenticated 仅置 is_active=false 停用已 ready 旧片段（重切标准操作）应通过
  update public.chunk
  set is_active = false
  where workspace_id = 'aaaaaaaa-0000-4000-8000-000000000001'
    and chunk_id = 'chk_0123456789abcdef';
  get diagnostics v_count = row_count;
  if v_count <> 1 then
    raise exception 'ST-17 failed: authenticated deactivate ready chunk expected 1 row, got %', v_count;
  end if;
end
$$;

reset role;

-- 收尾：owner 核对远端 workspace B 的 chunk 未被 handout_indexer 改动
do $$
declare
  v_state text;
begin
  select index_status into v_state
  from public.chunk
  where chunk_id = 'chk_fedcba9876543210';
  if v_state <> 'pendingIndex' then
    raise exception 'post-check failed: workspace B chunk index_status changed to %', v_state;
  end if;
end
$$;

rollback;
