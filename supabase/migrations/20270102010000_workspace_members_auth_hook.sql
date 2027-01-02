-- FOMA-37 切片 2 / T4：workspace / workspace_members + RLS + 默认工作区触发器 + Custom Access Token Hook
-- 只前进迁移（不可回改）；三张既有记录表（20270102000000_qa_records.sql）不回改。
-- 高风险路径：表结构 / RLS / 鉴权（Custom Access Token Hook）须按 docs/review-checklist.md §4.4 人工复核签字。
--
-- 状态：待执行（本地 / CI 无真实 Supabase 连接，未在真实库上运行；真实执行证据在 T15 受控联调补录）。
-- 执行步骤（T15，测试项目，非生产）：
--   1. `supabase db push`（或 `supabase migration up`）应用本迁移（依赖 20270102000000_qa_records.sql 的
--      `public.current_workspace_ids()`）；
--   2. 使用服务端数据库连接串执行 `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_workspace_members.sql`；
--   3. Supabase Dashboard → Authentication → Hooks：启用 "Customize Access Token (JWT) Claims" 并选择
--      `public.custom_access_token_hook`（仅授权 supabase_auth_admin 执行）；
--   4. 存量用户补齐（见文末注释中的幂等 DO 块，由运维 / 服务端与数据在 T15 执行一次）。
--
-- P0 已知限制（R5）：成员被移除 / 角色变更后，旧 access token 在其 TTL 内仍有效（新 claims 在刷新 / 重签后生效）。
-- 靠短 access token TTL + 前端刷新 / 重签发收敛；即时吊销 refresh token 属 P1（F-38，使用 SUPABASE_SECRET_KEY，仅服务端）。
--
-- SECURITY DEFINER 登记（同步登记于 supabase/README.md）：
--   - public.handle_new_user_default_workspace()：auth.users after insert 建默认 workspace + owner 成员；
--     固定 search_path=''；撤销 public / anon / authenticated 执行；复核人：服务端与数据 + 架构师。
--   - public.custom_access_token_hook(jsonb)：签发 JWT 注入 workspace_ids / primary_workspace_id / roles；
--     固定 search_path=''；仅授予 supabase_auth_admin；不读取 user_metadata；复核人：服务端与数据 + 架构师。

-- ---------------------------------------------------------------------------
-- workspace / workspace_members（租户表：默认 ENABLE RLS + workspace 粒度策略）
-- ---------------------------------------------------------------------------
create table public.workspace (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now(),
  constraint workspace_name_chk check (length(btrim(name)) > 0 and length(name) <= 200)
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspace (id) on delete cascade,
  user_id uuid not null,
  role text not null,
  created_at timestamptz not null default now(),
  constraint workspace_members_pkey primary key (workspace_id, user_id),
  constraint workspace_members_role_chk check (role in ('owner', 'member'))
);

create index workspace_members_user_id_idx on public.workspace_members (user_id, workspace_id);

alter table public.workspace enable row level security;
alter table public.workspace_members enable row level security;

-- 仅成员可读本 workspace 行（workspace_ids 来自 Custom Access Token Hook 注入的已验证 claims）；
-- 无 INSERT / UPDATE / DELETE 策略：写入仅由触发器 / 服务端执行。
create policy workspace_select_member
  on public.workspace
  for select
  to authenticated
  using (id = any (public.current_workspace_ids()));

create policy workspace_members_select_member
  on public.workspace_members
  for select
  to authenticated
  using (workspace_id = any (public.current_workspace_ids()));

revoke all on table public.workspace, public.workspace_members from public, anon, authenticated;
grant select on table public.workspace, public.workspace_members to authenticated;

-- ---------------------------------------------------------------------------
-- 默认工作区触发器：auth.users after insert 建默认 workspace + owner 成员
-- - SECURITY DEFINER + 固定 search_path=''；异常捕获不阻塞注册（失败仅告警，可由 T15 补齐脚本修复）；
-- - 幂等：用户已存在任意成员关系时不再创建（重试 / 手工回填安全）。
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user_default_workspace()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_workspace_id uuid;
begin
  if exists (select 1 from public.workspace_members m where m.user_id = new.id) then
    return new;
  end if;
  v_workspace_id := pg_catalog.gen_random_uuid();
  insert into public.workspace (id, name) values (v_workspace_id, '默认工作区');
  insert into public.workspace_members (workspace_id, user_id, role)
  values (v_workspace_id, new.id, 'owner');
  return new;
exception
  when others then
    raise warning 'handle_new_user_default_workspace failed';
    return new;
end;
$$;

revoke all on function public.handle_new_user_default_workspace() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_default_workspace on auth.users;
create trigger on_auth_user_created_default_workspace
  after insert on auth.users
  for each row execute function public.handle_new_user_default_workspace();

-- ---------------------------------------------------------------------------
-- Custom Access Token Hook：public.custom_access_token_hook(event jsonb)
-- - workspace_ids 仅来自 public.workspace_members（按 workspace_id, role 排序去重，稳定确定）；
-- - primary_workspace_id 仅来自 auth.users.raw_app_meta_data（必须在 workspace_ids 内），否则回退到
--   最早创建的 workspace（order by created_at, id）；**不读取 user_metadata**；
-- - roles = workspace_members.role（owner|member）+ raw_app_meta_data.roles（白名单去重），不收自由文本；
-- - 不含密钥 / PII；SECURITY DEFINER + 固定 search_path=''；仅授权 supabase_auth_admin，撤销 public/anon/authenticated。
-- ---------------------------------------------------------------------------
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_claims jsonb;
  v_user_id uuid;
  v_raw_app_meta jsonb;
  v_workspace_ids uuid[];
  v_primary uuid;
  v_primary_claim text;
  v_roles text[];
begin
  v_claims := coalesce(event -> 'claims', '{}'::jsonb);
  begin
    v_user_id := nullif(event ->> 'user_id', '')::uuid;
  exception when others then
    v_user_id := null;
  end;

  if v_user_id is null then
    return event;
  end if;

  select coalesce(array_agg(m.workspace_id order by m.workspace_id, m.role), array[]::uuid[])
    into v_workspace_ids
  from public.workspace_members m
  where m.user_id = v_user_id;

  select coalesce(u.raw_app_meta_data, '{}'::jsonb)
    into v_raw_app_meta
  from auth.users u
  where u.id = v_user_id;
  v_raw_app_meta := coalesce(v_raw_app_meta, '{}'::jsonb);

  v_primary_claim := v_raw_app_meta ->> 'primary_workspace_id';
  v_primary := null;
  if v_primary_claim ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and v_primary_claim::uuid = any (v_workspace_ids) then
    v_primary := v_primary_claim::uuid;
  elsif pg_catalog.cardinality(v_workspace_ids) > 0 then
    select w.id
      into v_primary
    from public.workspace w
    where w.id = any (v_workspace_ids)
    order by w.created_at asc, w.id asc
    limit 1;
  end if;

  select coalesce(array_agg(distinct r.role order by r.role), array[]::text[])
    into v_roles
  from (
    select m.role as role
    from public.workspace_members m
    where m.user_id = v_user_id and m.role in ('owner', 'member')
    union all
    select t.value as role
    from pg_catalog.jsonb_array_elements_text(
      case
        when pg_catalog.jsonb_typeof(v_raw_app_meta -> 'roles') = 'array'
          then v_raw_app_meta -> 'roles'
        else '[]'::jsonb
      end
    ) as t(value)
    where t.value in ('owner', 'member', 'teacher', 'researcher', 'admin')
  ) as r;

  v_claims := pg_catalog.jsonb_set(v_claims, '{workspace_ids}', pg_catalog.to_jsonb(v_workspace_ids), true);
  if v_primary is not null then
    v_claims := pg_catalog.jsonb_set(v_claims, '{primary_workspace_id}', pg_catalog.to_jsonb(v_primary), true);
  else
    v_claims := v_claims - 'primary_workspace_id';
  end if;
  v_claims := pg_catalog.jsonb_set(v_claims, '{roles}', pg_catalog.to_jsonb(v_roles), true);

  return pg_catalog.jsonb_set(event, '{claims}', v_claims, true);
end;
$$;

revoke all on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;

-- ---------------------------------------------------------------------------
-- 存量用户幂等补齐（T15 在测试项目执行一次；迁移本身不回填，避免长事务锁 auth.users）：
--
-- do $$
-- declare
--   u record;
--   v_workspace_id uuid;
-- begin
--   for u in select id from auth.users order by id loop
--     if not exists (select 1 from public.workspace_members m where m.user_id = u.id) then
--       v_workspace_id := gen_random_uuid();
--       insert into public.workspace (id, name) values (v_workspace_id, '默认工作区');
--       insert into public.workspace_members (workspace_id, user_id, role)
--       values (v_workspace_id, u.id, 'owner');
--     end if;
--   end loop;
-- end
-- $$;
-- ---------------------------------------------------------------------------
