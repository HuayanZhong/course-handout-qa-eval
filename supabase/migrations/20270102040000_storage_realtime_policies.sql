-- FOMA-37 切片 2 / T6（迁移 4）：Storage 私有桶 report-exports + storage.objects RLS + Realtime 私有频道 RLS
-- 只前进迁移（不可回改）；高风险路径：Storage / Realtime 策略须人工复核签字。
--
-- 状态：待执行（本地 / CI 无真实 Supabase 连接，未在真实库上运行；真实执行证据在 T15 受控联调补录）。
-- 执行步骤（T15，测试项目，非生产）：
--   1. `supabase db push` 应用迁移（需项目已启用 Storage 与 Realtime；确认 `realtime.messages` 表存在且
--      列与 Supabase Realtime Authorization 当前版本一致）；
--   2. `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_storage_realtime.sql`（事务包裹、末尾 ROLLBACK）；
--   3. 记录执行证据 + 复核签字。
--
-- 边界：
--   - 对象键由服务端生成：`workspace/{workspaceId}/exports/{reportId}/{filename}`，filename 仅允许
--     `[a-z0-9][a-z0-9._-]{0,120}.(png|csv|pdf)`（禁止客户端 filename / 路径穿越）；contentType 白名单
--     `image/png` / `text/csv` / `application/pdf`，单文件上限 20 MiB（契约 `SYNC_MAX_EXPORT_BYTES`）；
--   - `storage.objects` 对 authenticated 仅 SELECT 本 workspace 前缀（无 INSERT / UPDATE / DELETE 策略，
--     并回收写权限）；anon 全无；写入仅服务端 `SUPABASE_SECRET_KEY`；签名 URL TTL ≤ 300s（服务端生成）；
--   - `realtime.messages` 仅 authenticated SELECT 且 topic 严格匹配 `^workspace:<uuid>:(sync|eval)$`
--     且 workspace ∈ current_workspace_ids()；**无 INSERT 策略**（仅服务端发布），回收客户端写权限；
--   - 不创建公共桶 / 永久 URL；不承载流式问答。

-- ---------------------------------------------------------------------------
-- 路径 / topic 解析辅助（immutable 纯函数；与 `@handout/contracts` 的实时 topic 正则同口径）
-- ---------------------------------------------------------------------------
create or replace function public.storage_object_workspace_id(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when object_name ~* '^workspace/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/exports/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9][a-z0-9._-]{0,120}\.(png|csv|pdf)$'
    then pg_catalog.split_part(object_name, '/', 2)::uuid
    else null::uuid
  end;
$$;

create or replace function public.realtime_topic_workspace(topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when topic ~* '^workspace:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:(sync|eval)$'
    then pg_catalog.split_part(topic, ':', 2)::uuid
    else null::uuid
  end;
$$;

revoke all on function public.storage_object_workspace_id(text) from public, anon;
revoke all on function public.realtime_topic_workspace(text) from public, anon;
grant execute on function public.storage_object_workspace_id(text) to authenticated;
grant execute on function public.realtime_topic_workspace(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage：私有桶 report-exports（public=false；大小上限 20 MiB；contentType 白名单）
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'report-exports',
  'report-exports',
  false,
  20971520,
  array['image/png', 'text/csv', 'application/pdf']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table storage.objects enable row level security;

drop policy if exists report_exports_select_workspace on storage.objects;
create policy report_exports_select_workspace
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'report-exports'
    and public.storage_object_workspace_id(name) = any (public.current_workspace_ids())
  );

-- 回收客户端写权限（无 INSERT / UPDATE / DELETE 策略，仅服务端 SUPABASE_SECRET_KEY 写入）；anon 全无
revoke all on table storage.objects from anon;
revoke insert, update, delete, truncate on table storage.objects from authenticated;
grant select on table storage.objects to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime：私有频道 workspace:<workspaceId>:(sync|eval)，仅 authenticated SELECT 本 workspace；
-- 无 INSERT 策略（仅服务端发布），回收客户端写权限；anon 全无。
-- ---------------------------------------------------------------------------
alter table realtime.messages enable row level security;

drop policy if exists realtime_messages_select_workspace on realtime.messages;
create policy realtime_messages_select_workspace
  on realtime.messages
  for select
  to authenticated
  using (public.realtime_topic_workspace(topic) = any (public.current_workspace_ids()));

revoke all on table realtime.messages from anon;
revoke insert, update, delete, truncate on table realtime.messages from authenticated;
grant select on table realtime.messages to authenticated;
