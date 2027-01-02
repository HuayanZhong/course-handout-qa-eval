-- RLS / 约束校验：qa_record / validation_record / biz_trace（FOMA-32 T4a）
--
-- 状态：待执行（本地无真实 Supabase 连接，未在真实库上运行）
-- 执行步骤：
--   1. 在 Supabase 测试项目（非生产）应用迁移 `20270102000000_qa_records.sql`：
--      `supabase db push` 或 `supabase migration up`；
--   2. 使用服务端数据库连接串执行：
--      `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_qa_records.sql`；
--   3. 期望脚本无报错完成（所有断言通过）。脚本以 BEGIN 包裹、末尾 ROLLBACK，
--      不残留任何合成数据。
-- 人工签字：待服务端与数据 / 架构师复核后在 PR 记录（日期 + 姓名）。
--
-- 覆盖用例：
--   RLS-01 无 claims：三表均 0 行；
--   RLS-02 仅 workspace A claims：只见 A 行，B 行 0 行；
--   RLS-03 本 workspace 可读写：A 身份可 INSERT qa_record / validation_record / biz_trace；
--   RLS-04 写他 workspace 被拒：A 身份 INSERT B 行触发 insufficient_privilege；
--   RLS-05/06 UPDATE / DELETE 被拒（无策略且未授予权限）；
--   RLS-07 多 workspace claims：A + B 可见两 workspace 行（ANY 匹配）；
--   RLS-08 validation_record 跨 workspace 关联被复合外键拒绝；
--   RLS-09 biz_trace 跨 workspace 关联被复合外键拒绝。
-- 数据均为合成 UUID，不包含真实讲义 / 用户信息。

begin;

insert into public.qa_record (
  id,
  workspace_id,
  handout_version_id,
  config_snapshot_id,
  request_id,
  user_id,
  question,
  source,
  retrieval_result,
  outcome,
  answer,
  citations,
  regenerated_count,
  generation_call_count
)
values
  (
    '10000000-0000-4000-8000-000000000001',
    'aaaaaaaa-0000-4000-8000-000000000001',
    'cccccccc-0000-4000-8000-000000000001',
    'dddddddd-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001',
    'eeeeeeee-0000-4000-8000-000000000001',
    '合成问题 A',
    'online',
    '[]'::jsonb,
    'answered',
    '合成回答 A',
    '[{"claimId":"claim-a-1","claimText":"合成结论 A","citationId":"chunk-001","quotedText":"合成原文 A","citedPage":1,"rationale":"合成依据 A","handoutVersionId":"cccccccc-0000-4000-8000-000000000001","headingPath":["合成章节"],"pageRange":{"start":1,"end":1},"chunkCharRange":{"start":0,"end":4}}]'::jsonb,
    0,
    1
  ),
  (
    '10000000-0000-4000-8000-000000000002',
    'bbbbbbbb-0000-4000-8000-000000000002',
    'cccccccc-0000-4000-8000-000000000002',
    'dddddddd-0000-4000-8000-000000000002',
    '30000000-0000-4000-8000-000000000002',
    'eeeeeeee-0000-4000-8000-000000000002',
    '合成问题 B',
    'online',
    '[]'::jsonb,
    'answered',
    '合成回答 B',
    '[{"claimId":"claim-b-1","claimText":"合成结论 B","citationId":"chunk-002","quotedText":"合成原文 B","citedPage":2,"rationale":"合成依据 B","handoutVersionId":"cccccccc-0000-4000-8000-000000000002","headingPath":["合成章节"],"pageRange":{"start":2,"end":2},"chunkCharRange":{"start":0,"end":4}}]'::jsonb,
    0,
    1
  );

insert into public.validation_record (
  id,
  workspace_id,
  qa_record_id,
  outcome,
  regenerated_count,
  generation_call_count,
  schema_checks,
  citation_checks,
  dropped_items
)
values
  (
    '20000000-0000-4000-8000-000000000001',
    'aaaaaaaa-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    'answered',
    0,
    1,
    '[{"attempt":1,"schemaOk":true,"issues":[]}]'::jsonb,
    '[]'::jsonb,
    '[]'::jsonb
  ),
  (
    '20000000-0000-4000-8000-000000000002',
    'bbbbbbbb-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000002',
    'answered',
    0,
    1,
    '[{"attempt":1,"schemaOk":true,"issues":[]}]'::jsonb,
    '[]'::jsonb,
    '[]'::jsonb
  );

insert into public.biz_trace (
  id,
  request_id,
  workspace_id,
  user_id,
  qa_record_id,
  handout_version_id,
  config_snapshot_id,
  error_code,
  duration_ms,
  payload
)
values
  (
    '40000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001',
    'aaaaaaaa-0000-4000-8000-000000000001',
    'eeeeeeee-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    'cccccccc-0000-4000-8000-000000000001',
    'dddddddd-0000-4000-8000-000000000001',
    null,
    10,
    '{"stage":"smoke"}'::jsonb
  ),
  (
    '40000000-0000-4000-8000-000000000002',
    '30000000-0000-4000-8000-000000000002',
    'bbbbbbbb-0000-4000-8000-000000000002',
    'eeeeeeee-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000002',
    'cccccccc-0000-4000-8000-000000000002',
    'dddddddd-0000-4000-8000-000000000002',
    null,
    10,
    '{"stage":"smoke"}'::jsonb
  );

-- ---------------------------------------------------------------------------
-- RLS-01：无 claims 时三表均 0 行
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{}', true);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.qa_record;
  if v_count <> 0 then
    raise exception 'RLS-01 failed: qa_record expected 0 rows without claims, got %', v_count;
  end if;
  select count(*) into v_count from public.validation_record;
  if v_count <> 0 then
    raise exception 'RLS-01 failed: validation_record expected 0 rows without claims, got %', v_count;
  end if;
  select count(*) into v_count from public.biz_trace;
  if v_count <> 0 then
    raise exception 'RLS-01 failed: biz_trace expected 0 rows without claims, got %', v_count;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- RLS-02：仅 workspace A claims => 只读 A 行，B 行 0 行
-- ---------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  '{"workspace_ids":["aaaaaaaa-0000-4000-8000-000000000001"]}',
  true
);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.qa_record;
  if v_count <> 1 then
    raise exception 'RLS-02 failed: qa_record expected 1 row for workspace A, got %', v_count;
  end if;
  select count(*) into v_count
  from public.qa_record
  where workspace_id = 'bbbbbbbb-0000-4000-8000-000000000002';
  if v_count <> 0 then
    raise exception 'RLS-02 failed: qa_record leaked cross-workspace rows: %', v_count;
  end if;
  select count(*) into v_count from public.validation_record;
  if v_count <> 1 then
    raise exception 'RLS-02 failed: validation_record expected 1 row, got %', v_count;
  end if;
  select count(*) into v_count from public.biz_trace;
  if v_count <> 1 then
    raise exception 'RLS-02 failed: biz_trace expected 1 row, got %', v_count;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- RLS-03：本 workspace 可写（qa_record + validation_record + biz_trace）
-- ---------------------------------------------------------------------------
do $$
begin
  insert into public.qa_record (
    id,
    workspace_id,
    handout_version_id,
    config_snapshot_id,
    request_id,
    user_id,
    question,
    source,
    retrieval_result,
    outcome,
    answer,
    citations,
    regenerated_count,
    generation_call_count
  )
  values (
    '10000000-0000-4000-8000-000000000003',
    'aaaaaaaa-0000-4000-8000-000000000001',
    'cccccccc-0000-4000-8000-000000000001',
    'dddddddd-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000003',
    'eeeeeeee-0000-4000-8000-000000000001',
    '合成问题 A2',
    'online',
    '[]'::jsonb,
    'no_retrieval',
    null,
    '[]'::jsonb,
    0,
    0
  );

  insert into public.validation_record (
    id,
    workspace_id,
    qa_record_id,
    outcome,
    regenerated_count,
    generation_call_count,
    schema_checks,
    citation_checks,
    dropped_items
  )
  values (
    '20000000-0000-4000-8000-000000000003',
    'aaaaaaaa-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000003',
    'no_retrieval',
    0,
    0,
    '[]'::jsonb,
    '[]'::jsonb,
    '[]'::jsonb
  );

  insert into public.biz_trace (
    id,
    request_id,
    workspace_id,
    user_id,
    qa_record_id,
    handout_version_id,
    config_snapshot_id,
    error_code,
    duration_ms,
    payload
  )
  values (
    '40000000-0000-4000-8000-000000000003',
    '30000000-0000-4000-8000-000000000003',
    'aaaaaaaa-0000-4000-8000-000000000001',
    'eeeeeeee-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000003',
    'cccccccc-0000-4000-8000-000000000001',
    'dddddddd-0000-4000-8000-000000000001',
    null,
    5,
    '{"stage":"rls-03"}'::jsonb
  );
exception
  when others then
    raise exception 'RLS-03 failed: own-workspace insert rejected (%: %)', SQLSTATE, SQLERRM;
end
$$;

-- ---------------------------------------------------------------------------
-- RLS-04：写他 workspace 被拒（WITH CHECK）
-- ---------------------------------------------------------------------------
do $$
begin
  begin
    insert into public.qa_record (
      id,
      workspace_id,
      handout_version_id,
      config_snapshot_id,
      request_id,
      user_id,
      question,
      source,
      retrieval_result,
      outcome,
      answer,
      citations,
      regenerated_count,
      generation_call_count
    )
    values (
      '10000000-0000-4000-8000-000000000004',
      'bbbbbbbb-0000-4000-8000-000000000002',
      'cccccccc-0000-4000-8000-000000000002',
      'dddddddd-0000-4000-8000-000000000002',
      '30000000-0000-4000-8000-000000000004',
      'eeeeeeee-0000-4000-8000-000000000002',
      '合成越权问题',
      'online',
      '[]'::jsonb,
      'no_retrieval',
      null,
      '[]'::jsonb,
      0,
      0
    );
    raise exception 'RLS-04 failed: cross-workspace insert was NOT rejected';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    insert into public.biz_trace (
      id,
      request_id,
      workspace_id,
      user_id,
      qa_record_id,
      handout_version_id,
      config_snapshot_id,
      error_code,
      duration_ms,
      payload
    )
    values (
      '40000000-0000-4000-8000-000000000004',
      '30000000-0000-4000-8000-000000000004',
      'bbbbbbbb-0000-4000-8000-000000000002',
      null,
      null,
      null,
      null,
      null,
      1,
      '{"stage":"rls-04"}'::jsonb
    );
    raise exception 'RLS-04 failed: cross-workspace biz_trace insert was NOT rejected';
  exception
    when insufficient_privilege then
      null;
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- RLS-05 / RLS-06：UPDATE / DELETE 被拒（append-only，无策略且未授予权限）
-- ---------------------------------------------------------------------------
do $$
begin
  begin
    update public.qa_record
    set question = '合成篡改问题'
    where id = '10000000-0000-4000-8000-000000000001';
    raise exception 'RLS-05 failed: UPDATE was NOT rejected';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    delete from public.qa_record
    where id = '10000000-0000-4000-8000-000000000001';
    raise exception 'RLS-06 failed: DELETE was NOT rejected';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    update public.validation_record
    set outcome = 'citation_check_failed'
    where id = '20000000-0000-4000-8000-000000000001';
    raise exception 'RLS-05 failed: validation_record UPDATE was NOT rejected';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    delete from public.biz_trace
    where id = '40000000-0000-4000-8000-000000000001';
    raise exception 'RLS-06 failed: biz_trace DELETE was NOT rejected';
  exception
    when insufficient_privilege then
      null;
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- RLS-07：多 workspace claims（A + B）按 ANY 匹配可见两 workspace 行
-- ---------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  '{"workspace_ids":["aaaaaaaa-0000-4000-8000-000000000001","bbbbbbbb-0000-4000-8000-000000000002"]}',
  true
);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.qa_record;
  if v_count <> 3 then
    raise exception 'RLS-07 failed: expected 3 qa_record rows for workspaces A+B, got %', v_count;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- RLS-08：A 身份写 validation_record 关联 B 的 qa_record 被拒（复合外键 + RLS）
-- ---------------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  '{"workspace_ids":["aaaaaaaa-0000-4000-8000-000000000001"]}',
  true
);

do $$
begin
  begin
    insert into public.validation_record (
      id,
      workspace_id,
      qa_record_id,
      outcome,
      regenerated_count,
      generation_call_count,
      schema_checks,
      citation_checks,
      dropped_items
    )
    values (
      '20000000-0000-4000-8000-000000000004',
      'aaaaaaaa-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000002',
      'answered',
      0,
      1,
      '[{"attempt":1,"schemaOk":true,"issues":[]}]'::jsonb,
      '[]'::jsonb,
      '[]'::jsonb
    );
    raise exception 'RLS-08 failed: cross-workspace validation_record link was NOT rejected';
  exception
    when foreign_key_violation then
      null;
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- RLS-09：A 身份写 biz_trace 关联 B 的 qa_record 被拒（复合外键防跨 workspace 关联）
-- ---------------------------------------------------------------------------
do $$
begin
  begin
    insert into public.biz_trace (
      id,
      request_id,
      workspace_id,
      user_id,
      qa_record_id,
      handout_version_id,
      config_snapshot_id,
      error_code,
      duration_ms,
      payload
    )
    values (
      '40000000-0000-4000-8000-000000000005',
      '30000000-0000-4000-8000-000000000005',
      'aaaaaaaa-0000-4000-8000-000000000001',
      'eeeeeeee-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000002',
      'cccccccc-0000-4000-8000-000000000001',
      'dddddddd-0000-4000-8000-000000000001',
      null,
      1,
      '{"stage":"rls-09"}'::jsonb
    );
    raise exception 'RLS-09 failed: cross-workspace biz_trace link was NOT rejected';
  exception
    when foreign_key_violation then
      null;
  end;
end
$$;

reset role;

-- 作为所有者核对：越权 / 篡改 / 删除均未生效
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.qa_record where id = '10000000-0000-4000-8000-000000000004';
  if v_count <> 0 then
    raise exception 'post-check failed: cross-workspace row persisted';
  end if;
  select count(*) into v_count
  from public.qa_record
  where id = '10000000-0000-4000-8000-000000000001' and question = '合成篡改问题';
  if v_count <> 0 then
    raise exception 'post-check failed: question was modified';
  end if;
  select count(*) into v_count from public.biz_trace where id = '40000000-0000-4000-8000-000000000001';
  if v_count <> 1 then
    raise exception 'post-check failed: biz_trace row was deleted';
  end if;
end
$$;

rollback;
