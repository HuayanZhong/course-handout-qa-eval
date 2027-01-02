-- RLS / 约束校验：workspace / workspace_members + 默认工作区触发器 + Custom Access Token Hook（FOMA-37 T4）
--
-- 状态：待执行（本地无真实 Supabase 连接，未在真实库上运行）
-- 执行步骤：
--   1. 在 Supabase 测试项目（非生产）应用迁移：
--      `20270102000000_qa_records.sql` → `20270102010000_workspace_members_auth_hook.sql`（`supabase db push` 或 `supabase migration up`）；
--   2. 使用服务端数据库连接串执行：
--      `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_workspace_members.sql`；
--   3. 期望脚本无报错完成（所有断言通过）。脚本以 BEGIN 包裹、末尾 ROLLBACK，不残留任何合成数据。
--   4. 若测试项目 auth.users 表对最小列插入有额外约束，由测试与质量在 T15 调整夹具字段并在联调记录留痕。
-- 人工签字：待服务端与数据 / 架构师复核后在 PR 记录（日期 + 姓名）。
--
-- 覆盖用例：
--   WM-01 workspace / workspace_members 已启用 RLS（relrowsecurity = true）；
--   WM-02 无 claims：两表均 0 行；
--   WM-03 workspace A claims：只见 A 行（workspace / workspace_members），B 行 0 行；
--   WM-04 authenticated 对两表无 INSERT / UPDATE / DELETE 权限（仅 SELECT）；
--   WM-05 默认工作区触发器：auth.users 新增用户自动生成 1 个 workspace + owner 成员；
--   WM-06 Custom Access Token Hook：workspace_ids 来自 workspace_members（排序确定）、primary_workspace_id 来自
--         raw_app_meta_data（∈ memberships 才用，否则回退最早 workspace）、roles 白名单去重、
--         user_metadata 伪造无效；
--   WM-07 Hook 函数 SECURITY DEFINER + 固定 search_path + 仅 supabase_auth_admin 可执行（public / anon / authenticated 撤销）；
--   WM-08 默认工作区触发器函数登记（SECURITY DEFINER + 固定 search_path + 无 public 执行权限）。
-- 数据均为合成 UUID，不包含真实用户信息。

begin;

insert into public.workspace (id, name, created_at)
values
  ('aaaaaaaa-0000-4000-8000-000000000001', '合成工作区 A', '2027-01-01T00:00:00Z'),
  ('bbbbbbbb-0000-4000-8000-000000000002', '合成工作区 B', '2027-01-02T00:00:00Z');

-- Hook 用户：raw_app_meta_data 指定 primary_workspace_id=B 与 roles 白名单外值；
-- raw_user_meta_data（user_metadata）伪造 workspace_ids / roles / primary_workspace_id，必须被忽略。
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
values (
  '11223344-0000-4000-8000-000000000001',
  'hook-user@example.test',
  '{"primary_workspace_id":"bbbbbbbb-0000-4000-8000-000000000002","roles":["teacher","free-text-role"]}'::jsonb,
  '{"workspace_ids":["cccccccc-0000-4000-8000-000000000009"],"roles":["admin"],"primary_workspace_id":"cccccccc-0000-4000-8000-000000000009","email":"forged@example.test"}'::jsonb
);

-- WM-05：默认工作区触发器（新用户自动获得 1 个 workspace + owner 成员）
do $$
declare
  v_workspace_count integer;
  v_member_count integer;
begin
  select count(*) into v_member_count
  from public.workspace_members
  where user_id = '11223344-0000-4000-8000-000000000001' and role = 'owner';
  if v_member_count <> 1 then
    raise exception 'WM-05 failed: expected 1 default owner membership, got %', v_member_count;
  end if;

  select count(*) into v_workspace_count
  from public.workspace w
  join public.workspace_members m on m.workspace_id = w.id
  where m.user_id = '11223344-0000-4000-8000-000000000001';
  if v_workspace_count <> 1 then
    raise exception 'WM-05 failed: expected 1 default workspace, got %', v_workspace_count;
  end if;
end
$$;

-- 清理触发器为 Hook 用户生成的默认 workspace（cascade 删除成员行），再写入受控夹具 A/B。
delete from public.workspace w
using public.workspace_members m
where m.workspace_id = w.id
  and m.user_id = '11223344-0000-4000-8000-000000000001';

insert into public.workspace_members (workspace_id, user_id, role)
values
  ('aaaaaaaa-0000-4000-8000-000000000001', '11223344-0000-4000-8000-000000000001', 'owner'),
  ('bbbbbbbb-0000-4000-8000-000000000002', '11223344-0000-4000-8000-000000000001', 'member');

-- WM-01：RLS 已启用
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.workspace'::regclass) then
    raise exception 'WM-01 failed: workspace RLS not enabled';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.workspace_members'::regclass) then
    raise exception 'WM-01 failed: workspace_members RLS not enabled';
  end if;
end
$$;

-- WM-02：无 claims 两表 0 行
set local role authenticated;
select set_config('request.jwt.claims', '{}', true);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.workspace;
  if v_count <> 0 then
    raise exception 'WM-02 failed: workspace expected 0 rows without claims, got %', v_count;
  end if;
  select count(*) into v_count from public.workspace_members;
  if v_count <> 0 then
    raise exception 'WM-02 failed: workspace_members expected 0 rows without claims, got %', v_count;
  end if;
end
$$;

-- WM-03：仅 A claims => 只见 A 行；B 行 0 行
select set_config(
  'request.jwt.claims',
  '{"workspace_ids":["aaaaaaaa-0000-4000-8000-000000000001"]}',
  true
);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.workspace;
  if v_count <> 1 then
    raise exception 'WM-03 failed: workspace expected 1 row for A, got %', v_count;
  end if;
  select count(*) into v_count
  from public.workspace
  where id = 'bbbbbbbb-0000-4000-8000-000000000002';
  if v_count <> 0 then
    raise exception 'WM-03 failed: workspace leaked B row: %', v_count;
  end if;
  select count(*) into v_count from public.workspace_members;
  if v_count <> 1 then
    raise exception 'WM-03 failed: workspace_members expected 1 row for A, got %', v_count;
  end if;
  select count(*) into v_count
  from public.workspace_members
  where workspace_id = 'bbbbbbbb-0000-4000-8000-000000000002';
  if v_count <> 0 then
    raise exception 'WM-03 failed: workspace_members leaked B row: %', v_count;
  end if;
end
$$;

-- WM-04：authenticated 无 INSERT / UPDATE / DELETE 权限
do $$
begin
  begin
    insert into public.workspace (id, name) values ('cccccccc-0000-4000-8000-000000000003', '越权');
    raise exception 'WM-04 failed: workspace insert was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.workspace set name = '篡改' where id = 'aaaaaaaa-0000-4000-8000-000000000001';
    raise exception 'WM-04 failed: workspace update was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.workspace where id = 'aaaaaaaa-0000-4000-8000-000000000001';
    raise exception 'WM-04 failed: workspace delete was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.workspace_members (workspace_id, user_id, role)
    values ('aaaaaaaa-0000-4000-8000-000000000001', '11223344-0000-4000-8000-000000000002', 'member');
    raise exception 'WM-04 failed: workspace_members insert was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.workspace_members set role = 'member'
    where workspace_id = 'aaaaaaaa-0000-4000-8000-000000000001'
      and user_id = '11223344-0000-4000-8000-000000000001';
    raise exception 'WM-04 failed: workspace_members update was NOT rejected';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.workspace_members
    where workspace_id = 'aaaaaaaa-0000-4000-8000-000000000001';
    raise exception 'WM-04 failed: workspace_members delete was NOT rejected';
  exception when insufficient_privilege then null;
  end;
end
$$;

reset role;

-- WM-06：Custom Access Token Hook 行为断言（以 owner 调用，验证函数输出）
do $$
declare
  v_event jsonb;
  v_out jsonb;
  v_claims jsonb;
  v_workspace_ids text[];
  v_roles text[];
begin
  v_event := jsonb_build_object(
    'user_id', '11223344-0000-4000-8000-000000000001',
    'claims', '{"sub":"11223344-0000-4000-8000-000000000001","role":"authenticated"}'::jsonb
  );
  v_out := public.custom_access_token_hook(v_event);
  v_claims := v_out -> 'claims';

  select array_agg(value) into v_workspace_ids
  from jsonb_array_elements_text(v_claims -> 'workspace_ids') as t(value);
  if v_workspace_ids is distinct from array[
    'aaaaaaaa-0000-4000-8000-000000000001',
    'bbbbbbbb-0000-4000-8000-000000000002'
  ] then
    raise exception 'WM-06 failed: unexpected workspace_ids %', v_workspace_ids;
  end if;

  if v_claims ->> 'primary_workspace_id' <> 'bbbbbbbb-0000-4000-8000-000000000002' then
    raise exception 'WM-06 failed: primary_workspace_id should honor raw_app_meta_data, got %',
      v_claims ->> 'primary_workspace_id';
  end if;

  select array_agg(value) into v_roles
  from jsonb_array_elements_text(v_claims -> 'roles') as t(value);
  if v_roles is distinct from array['member', 'owner', 'teacher'] then
    raise exception 'WM-06 failed: unexpected roles %', v_roles;
  end if;

  -- user_metadata 伪造值不得生效（admin / cccccc... 均不出现）
  if v_out::text like '%cccccccc-0000-4000-8000-000000000009%' then
    raise exception 'WM-06 failed: user_metadata workspace_ids leaked into claims';
  end if;
  if v_out::text like '%admin%' or v_out::text like '%free-text-role%' then
    raise exception 'WM-06 failed: non-whitelisted role leaked into claims';
  end if;

  -- raw_app_meta_data.primary_workspace_id 不在 memberships 内 → 回退最早创建的 workspace（A）
  update auth.users
  set raw_app_meta_data = '{"primary_workspace_id":"cccccccc-0000-4000-8000-000000000009","roles":["researcher"]}'::jsonb
  where id = '11223344-0000-4000-8000-000000000001';

  v_out := public.custom_access_token_hook(v_event);
  v_claims := v_out -> 'claims';
  if v_claims ->> 'primary_workspace_id' <> 'aaaaaaaa-0000-4000-8000-000000000001' then
    raise exception 'WM-06 failed: primary_workspace_id should fall back to earliest workspace, got %',
      v_claims ->> 'primary_workspace_id';
  end if;
end
$$;

-- WM-07：Hook / 触发器函数 SECURITY DEFINER + 固定 search_path + 权限断言
do $$
declare
  v_has_public_execute boolean;
begin
  if not (select prosecdef from pg_proc where oid = 'public.custom_access_token_hook(jsonb)'::regprocedure) then
    raise exception 'WM-07 failed: custom_access_token_hook must be SECURITY DEFINER';
  end if;
  if not exists (
    select 1
    from pg_proc p, unnest(coalesce(p.proconfig, array[]::text[])) as cfg
    where p.oid = 'public.custom_access_token_hook(jsonb)'::regprocedure
      and cfg like 'search_path=%'
  ) then
    raise exception 'WM-07 failed: custom_access_token_hook must fix search_path';
  end if;

  if not has_function_privilege('supabase_auth_admin', 'public.custom_access_token_hook(jsonb)', 'EXECUTE') then
    raise exception 'WM-07 failed: supabase_auth_admin must be able to execute hook';
  end if;
  if has_function_privilege('anon', 'public.custom_access_token_hook(jsonb)', 'EXECUTE') then
    raise exception 'WM-07 failed: anon must NOT execute hook';
  end if;
  if has_function_privilege('authenticated', 'public.custom_access_token_hook(jsonb)', 'EXECUTE') then
    raise exception 'WM-07 failed: authenticated must NOT execute hook';
  end if;

  select exists (
    select 1
    from pg_proc p,
         aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'public.custom_access_token_hook(jsonb)'::regprocedure
      and a.grantee = 0
  ) into v_has_public_execute;
  if v_has_public_execute then
    raise exception 'WM-07 failed: PUBLIC must NOT have execute on hook';
  end if;
end
$$;

-- WM-08：默认工作区触发器登记与断言
do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'on_auth_user_created_default_workspace'
      and tgrelid = 'auth.users'::regclass
  ) then
    raise exception 'WM-08 failed: default workspace trigger missing on auth.users';
  end if;
  if not (select prosecdef from pg_proc where oid = 'public.handle_new_user_default_workspace()'::regprocedure) then
    raise exception 'WM-08 failed: handle_new_user_default_workspace must be SECURITY DEFINER';
  end if;
  if not exists (
    select 1
    from pg_proc p, unnest(coalesce(p.proconfig, array[]::text[])) as cfg
    where p.oid = 'public.handle_new_user_default_workspace()'::regprocedure
      and cfg like 'search_path=%'
  ) then
    raise exception 'WM-08 failed: handle_new_user_default_workspace must fix search_path';
  end if;
  if has_function_privilege('anon', 'public.handle_new_user_default_workspace()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.handle_new_user_default_workspace()', 'EXECUTE') then
    raise exception 'WM-08 failed: trigger function must not be executable by anon/authenticated';
  end if;
end
$$;

rollback;
