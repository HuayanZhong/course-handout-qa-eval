-- RLS / 权限校验：Storage 私有桶 report-exports + storage.objects 策略 + Realtime 私有频道策略（FOMA-37 T6 迁移 4）
--
-- 状态：待执行（本地无真实 Supabase 连接，未在真实库上运行）
-- 执行步骤：
--   1. 在 Supabase 测试项目（非生产）应用迁移（`supabase db push` 或 `supabase migration up`，含
--      `20270102040000_storage_realtime_policies.sql`）；确认项目已启用 Storage / Realtime 且
--      `realtime.messages` 表列与当前 Supabase Realtime Authorization 版本一致；
--   2. 使用服务端数据库连接串执行：
--      `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_storage_realtime.sql`；
--   3. 期望脚本无报错完成（所有断言通过）。脚本以 BEGIN 包裹、末尾 ROLLBACK，不残留合成对象 / 消息。
-- 人工签字：待服务端与数据 / 架构师复核后在 PR 记录（日期 + 姓名）。
--
-- 覆盖用例：
--   SR-01 report-exports 桶为私有（public=false）、大小上限 20 MiB、contentType 白名单；
--   SR-02 storage_object_workspace_id 严格解析服务端路径（含扩展名白名单），非法路径 / 路径穿越返回 null；
--   SR-03 storage.objects 策略仅 authenticated SELECT 本 workspace 前缀；无 INSERT / UPDATE / DELETE 策略；
--         authenticated 无 INSERT / UPDATE / DELETE 权限，anon 无任何权限；
--   SR-04 storage.objects 跨 workspace 不可见、本 workspace 可见；
--   SR-05 realtime_topic_workspace 严格匹配 ^workspace:<uuid>:(sync|eval)$；
--   SR-06 realtime.messages 仅 authenticated SELECT 本 workspace topic；无 INSERT 策略；authenticated 无写权限；
--   SR-07 realtime.messages 跨 workspace / 非法 topic 不可见、本 workspace 可见。
-- 数据均为合成 UUID / 合成路径，不包含真实报告或用户信息。

begin;

-- SR-01：桶配置
do $$
declare
  v_bucket record;
begin
  select * into v_bucket from storage.buckets where id = 'report-exports';
  if not found then
    raise exception 'SR-01 failed: report-exports bucket missing';
  end if;
  if v_bucket.public is distinct from false then
    raise exception 'SR-01 failed: report-exports must be private';
  end if;
  if v_bucket.file_size_limit is distinct from 20971520 then
    raise exception 'SR-01 failed: unexpected file_size_limit %', v_bucket.file_size_limit;
  end if;
  if v_bucket.allowed_mime_types is null
     or not (v_bucket.allowed_mime_types @> array['image/png', 'text/csv', 'application/pdf']) then
    raise exception 'SR-01 failed: allowed_mime_types missing whitelist entries';
  end if;
end
$$;

-- SR-02：storage_object_workspace_id 路径解析
do $$
begin
  if public.storage_object_workspace_id(
    'workspace/aaaaaaaa-0000-4000-8000-000000000001/exports/cccccccc-0000-4000-8000-000000000001/report.png'
  ) is distinct from 'aaaaaaaa-0000-4000-8000-000000000001'::uuid then
    raise exception 'SR-02 failed: valid object path not mapped to workspace';
  end if;
  if public.storage_object_workspace_id(
    'workspace/aaaaaaaa-0000-4000-8000-000000000001/exports/cccccccc-0000-4000-8000-000000000001/report.exe'
  ) is not null then
    raise exception 'SR-02 failed: disallowed extension must return null';
  end if;
  if public.storage_object_workspace_id(
    'workspace/aaaaaaaa-0000-4000-8000-000000000001/../bbbbbbbb-0000-4000-8000-000000000002/exports/cccccccc-0000-4000-8000-000000000001/report.png'
  ) is not null then
    raise exception 'SR-02 failed: path traversal must return null';
  end if;
  if public.storage_object_workspace_id('raw.pdf') is not null then
    raise exception 'SR-02 failed: non-workspace path must return null';
  end if;
end
$$;

-- SR-03：策略与权限静态断言
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'report_exports_select_workspace' and cmd = 'SELECT'
  ) then
    raise exception 'SR-03 failed: report_exports_select_workspace policy missing';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname like 'report_exports_%'
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  ) then
    raise exception 'SR-03 failed: client write policy on report-exports must not exist';
  end if;
  if not has_table_privilege('authenticated', 'storage.objects', 'SELECT') then
    raise exception 'SR-03 failed: authenticated should have SELECT on storage.objects';
  end if;
  if has_table_privilege('authenticated', 'storage.objects', 'INSERT')
     or has_table_privilege('authenticated', 'storage.objects', 'UPDATE')
     or has_table_privilege('authenticated', 'storage.objects', 'DELETE') then
    raise exception 'SR-03 failed: authenticated must not have write privileges on storage.objects';
  end if;
  if has_table_privilege('anon', 'storage.objects', 'SELECT')
     or has_table_privilege('anon', 'storage.objects', 'INSERT') then
    raise exception 'SR-03 failed: anon must have no privilege on storage.objects';
  end if;

  -- helper 函数撤销 public / anon，仅授 authenticated
  if has_function_privilege('anon', 'public.storage_object_workspace_id(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.realtime_topic_workspace(text)', 'EXECUTE') then
    raise exception 'SR-03 failed: anon must NOT execute helper functions';
  end if;
  if not has_function_privilege('authenticated', 'public.storage_object_workspace_id(text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.realtime_topic_workspace(text)', 'EXECUTE') then
    raise exception 'SR-03 failed: authenticated must execute helper functions';
  end if;
  if exists (
    select 1
    from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid in (
      'public.storage_object_workspace_id(text)'::regprocedure,
      'public.realtime_topic_workspace(text)'::regprocedure
    ) and a.grantee = 0
  ) then
    raise exception 'SR-03 failed: PUBLIC must NOT execute helper functions';
  end if;
end
$$;

-- SR-04：storage.objects 跨 workspace 不可见、本 workspace 可见
insert into storage.objects (id, bucket_id, name)
values
  ('eeeeeeee-0000-4000-8000-000000000001', 'report-exports',
   'workspace/aaaaaaaa-0000-4000-8000-000000000001/exports/cccccccc-0000-4000-8000-000000000001/report-a.png'),
  ('eeeeeeee-0000-4000-8000-000000000002', 'report-exports',
   'workspace/bbbbbbbb-0000-4000-8000-000000000002/exports/cccccccc-0000-4000-8000-000000000002/report-b.png'),
  ('eeeeeeee-0000-4000-8000-000000000003', 'report-exports',
   'workspace/aaaaaaaa-0000-4000-8000-000000000001/exports/cccccccc-0000-4000-8000-000000000001/../../raw.pdf');

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"workspace_ids":["aaaaaaaa-0000-4000-8000-000000000001"]}',
  true
);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from storage.objects
  where bucket_id = 'report-exports'
    and id in (
      'eeeeeeee-0000-4000-8000-000000000001',
      'eeeeeeee-0000-4000-8000-000000000002',
      'eeeeeeee-0000-4000-8000-000000000003'
    );
  if v_count <> 1 then
    raise exception 'SR-04 failed: authenticated expected 1 visible own-workspace object, got %', v_count;
  end if;
  select count(*) into v_count
  from storage.objects
  where id = 'eeeeeeee-0000-4000-8000-000000000002';
  if v_count <> 0 then
    raise exception 'SR-04 failed: cross-workspace storage object leaked';
  end if;
  select count(*) into v_count
  from storage.objects
  where id = 'eeeeeeee-0000-4000-8000-000000000003';
  if v_count <> 0 then
    raise exception 'SR-04 failed: malformed path object leaked';
  end if;

  begin
    insert into storage.objects (id, bucket_id, name)
    values (
      'eeeeeeee-0000-4000-8000-000000000004', 'report-exports',
      'workspace/aaaaaaaa-0000-4000-8000-000000000001/exports/cccccccc-0000-4000-8000-000000000001/client-write.png'
    );
    raise exception 'SR-04 failed: authenticated storage.objects insert was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  begin
    update storage.objects set name = name where id = 'eeeeeeee-0000-4000-8000-000000000001';
    raise exception 'SR-04 failed: authenticated storage.objects update was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from storage.objects where id = 'eeeeeeee-0000-4000-8000-000000000001';
    raise exception 'SR-04 failed: authenticated storage.objects delete was NOT rejected';
  exception when insufficient_privilege then null;
  end;
end
$$;

reset role;

-- SR-05：realtime topic 解析
do $$
begin
  if public.realtime_topic_workspace('workspace:aaaaaaaa-0000-4000-8000-000000000001:sync')
     is distinct from 'aaaaaaaa-0000-4000-8000-000000000001'::uuid then
    raise exception 'SR-05 failed: valid sync topic not mapped';
  end if;
  if public.realtime_topic_workspace('workspace:aaaaaaaa-0000-4000-8000-000000000001:eval')
     is distinct from 'aaaaaaaa-0000-4000-8000-000000000001'::uuid then
    raise exception 'SR-05 failed: valid eval topic not mapped';
  end if;
  if public.realtime_topic_workspace('workspace:aaaaaaaa-0000-4000-8000-000000000001:other') is not null then
    raise exception 'SR-05 failed: invalid channel must return null';
  end if;
  if public.realtime_topic_workspace('workspace:not-a-uuid:sync') is not null then
    raise exception 'SR-05 failed: invalid uuid topic must return null';
  end if;
end
$$;

-- SR-06：realtime 策略与权限静态断言
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'realtime' and tablename = 'messages'
      and policyname = 'realtime_messages_select_workspace' and cmd = 'SELECT'
  ) then
    raise exception 'SR-06 failed: realtime_messages_select_workspace policy missing';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'realtime' and tablename = 'messages'
      and policyname like 'realtime_%'
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  ) then
    raise exception 'SR-06 failed: client write policy on realtime.messages must not exist';
  end if;
  if not has_table_privilege('authenticated', 'realtime.messages', 'SELECT') then
    raise exception 'SR-06 failed: authenticated should have SELECT on realtime.messages';
  end if;
  if has_table_privilege('authenticated', 'realtime.messages', 'INSERT')
     or has_table_privilege('authenticated', 'realtime.messages', 'UPDATE')
     or has_table_privilege('authenticated', 'realtime.messages', 'DELETE') then
    raise exception 'SR-06 failed: authenticated must not have write privileges on realtime.messages';
  end if;
  if has_table_privilege('anon', 'realtime.messages', 'SELECT')
     or has_table_privilege('anon', 'realtime.messages', 'INSERT') then
    raise exception 'SR-06 failed: anon must have no privilege on realtime.messages';
  end if;
end
$$;

-- SR-07：realtime.messages 跨 workspace / 非法 topic 不可见、本 workspace 可见
insert into realtime.messages (topic, extension, payload, event, private)
values
  ('workspace:aaaaaaaa-0000-4000-8000-000000000001:sync', 'broadcast',
   '{"type":"sync_state"}'::jsonb, 'sync_state', true),
  ('workspace:bbbbbbbb-0000-4000-8000-000000000002:sync', 'broadcast',
   '{"type":"sync_state"}'::jsonb, 'sync_state', true),
  ('workspace:aaaaaaaa-0000-4000-8000-000000000001:other', 'broadcast',
   '{"type":"sync_state"}'::jsonb, 'sync_state', true);

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"workspace_ids":["aaaaaaaa-0000-4000-8000-000000000001"]}',
  true
);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from realtime.messages;
  if v_count <> 1 then
    raise exception 'SR-07 failed: authenticated expected 1 visible own-workspace topic, got %', v_count;
  end if;
  select count(*) into v_count
  from realtime.messages
  where topic like '%bbbbbbbb-0000-4000-8000-000000000002%';
  if v_count <> 0 then
    raise exception 'SR-07 failed: cross-workspace realtime message leaked';
  end if;
  select count(*) into v_count
  from realtime.messages
  where topic like '%:other';
  if v_count <> 0 then
    raise exception 'SR-07 failed: invalid channel topic visible';
  end if;

  begin
    insert into realtime.messages (topic, extension, payload, event, private)
    values (
      'workspace:aaaaaaaa-0000-4000-8000-000000000001:sync', 'broadcast',
      '{}'::jsonb, 'client_publish', true
    );
    raise exception 'SR-07 failed: authenticated realtime.messages insert was NOT rejected';
  exception when insufficient_privilege then null;
  end;
end
$$;

reset role;

rollback;
